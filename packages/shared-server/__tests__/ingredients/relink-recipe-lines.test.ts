// @vitest-environment node
/**
 * The one-off repair in tooling/remediation, against a real database: it changes only what its
 * preview showed, and refuses where anything moved since.
 */
import { copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createRecipeWithRefs, getRecipeFull } from "@norish/db";
import {
  inRepositoryTransaction,
  listTestIngredientIds,
  mintTestFood,
  testHouseholdOf,
} from "@norish/db/__tests__/helpers/db-test-helpers";
import { RepositoryTestBase } from "@norish/db/__tests__/helpers/repository-test-base";
import { db } from "@norish/db/drizzle";
import { repointLines } from "@norish/db/repositories/ingredient-cleanup";
import { moveCatalogueAlias } from "@norish/db/repositories/ingredient-relocation";
import { recipeIngredients } from "@norish/db/schema";
import { withResolvedIngredients } from "@norish/shared-server/ingredients/recipe-lines";
import { forgetSpellingRules } from "@norish/shared-server/ingredients/resolver";

type Record = { lines: Array<{ id: string }> };
interface Tool {
  preview(recipeIds: string[], log: Log): Promise<Record & { manual: string[] }>;
  apply(plan: string, lineIds: string[], log: Log): Promise<Record>;
  restore(undo: string, lineIds: string[], log: Log): Promise<void>;
}
type Log = (line: string) => void;

// The script lives outside every package and resolves @norish/* where Norish runs it, so the test
// imports a copy from inside this one.
const copy = join(__dirname, ".relink-recipe-lines.copy.mjs");

describe("the dinner.4 recipe line repair", () => {
  const testBase = new RepositoryTestBase("test_relink_recipe_lines");

  let tool: Tool;
  let userId: string;
  let recipeId: string;
  let output: string[];
  const log: Log = (line) => output.push(line);

  beforeAll(async () => {
    copyFileSync(join(__dirname, "../../../../tooling/remediation/relink-recipe-lines.mjs"), copy);
    tool = (await import(/* @vite-ignore */ copy)) as Tool;
    await testBase.setup();
  });

  beforeEach(async () => {
    const [user] = await testBase.beforeEachTest();

    forgetSpellingRules();
    userId = user.id;
    recipeId = crypto.randomUUID();
    output = [];
  });

  afterAll(async () => {
    rmSync(copy, { force: true });
    await testBase.teardown();
  });

  const lines = async () => (await getRecipeFull(recipeId))!.recipeIngredients;
  const foodsOf = async () =>
    (await lines()).map((line) => (line.foods ?? []).map((food) => food.ingredientId));

  /**
   * Two lines as dinner.3 stored them, each also pointing at peach; one rightly linked; and one
   * whose text no food in the catalogue answers to.
   */
  async function wronglyStored() {
    const householdId = testHouseholdOf(userId);
    const food = async (text: string) => await mintTestFood(householdId, text, { locale: "nb" });
    const lentils = await food("linser");
    const parsley = await food("persille");
    const peach = await food("fersken");
    const salt = await food("salt");
    const texts = ["Linser, røde, ferske", "Persille, fersk", "salt", "persille"];

    await createRecipeWithRefs(
      recipeId,
      userId,
      await withResolvedIngredients(
        {
          name: "Gryte",
          systemUsed: "metric" as const,
          recipeIngredients: texts.map((ingredientName, order) => ({
            ingredientId: null,
            ingredientName,
            amount: 200,
            unit: "g",
            order,
          })),
        },
        { userId, householdId }
      )
    );

    const [red, fresh, right, unknown] = await lines();

    await inRepositoryTransaction((tx) =>
      repointLines(tx, [
        { id: red!.id!, aliasIds: [lentils.aliasId, peach.aliasId], joined: "together" },
        { id: fresh!.id!, aliasIds: [parsley.aliasId, peach.aliasId], joined: "together" },
      ])
    );
    await db
      .update(recipeIngredients)
      .set({ name: "xylofonrot" })
      .where(eq(recipeIngredients.id, unknown!.id!));

    return {
      red: red!.id!,
      fresh: fresh!.id!,
      right: right!.id!,
      unknown: unknown!.id!,
      ids: { lentils, parsley, peach, salt },
    };
  }

  async function previewed() {
    const plan = await tool.preview([recipeId], log);

    return { plan, record: output.at(-1)! };
  }

  it("previews the changes and what needs a person, writing and creating nothing", async () => {
    const { red, fresh, unknown } = await wronglyStored();
    const before = await lines();
    const ingredientsBefore = await listTestIngredientIds();
    const { plan, record } = await previewed();

    expect(plan.lines.map((line) => line.id).sort()).toEqual([red, fresh].sort());
    expect(plan.manual).toEqual([unknown]);
    expect(record).toMatch(/^PLAN \{/);
    expect(output.join("\n")).toContain('"Linser, røde, ferske": linser + fersken  ->  linser');
    expect(await lines()).toEqual(before);
    expect(await listTestIngredientIds()).toEqual(ingredientsBefore);
  });

  it("does exactly what it previewed, finds nothing left to do, and undoes it all", async () => {
    const { red, fresh } = await wronglyStored();
    // Everything a line holds but its version, which every write raises.
    const held = async () => (await lines()).map(({ version: _version, ...line }) => line);
    const original = await held();
    const ingredients = await listTestIngredientIds();
    const { plan, record } = await previewed();
    const undo = await tool.apply(record, [red, fresh], log);
    const applied = new Map((await lines()).map((line) => [line.id, line]));

    for (const change of plan.lines as Array<{ id: string; after: { ingredientIds: string[] } }>) {
      expect(applied.get(change.id)!.foods!.map((food) => food.ingredientId)).toEqual(
        change.after.ingredientIds
      );
    }
    expect((await tool.preview([recipeId], log)).lines).toEqual([]);

    await tool.restore(JSON.stringify(undo), [], log);
    expect(await held()).toEqual(original);
    expect(await listTestIngredientIds()).toEqual(ingredients);
  });

  it("prints records that can be pasted inside single quotes", async () => {
    const { red } = await wronglyStored();
    const name = "Persille, fersk (baker's)";

    await db.update(recipeIngredients).set({ name }).where(eq(recipeIngredients.id, red));
    const { record } = await previewed();

    output = [];
    await tool.apply(record, [red], log);
    const undo = output.find((line) => line.startsWith("UNDO "))!;

    expect(record).not.toContain("'");
    expect(undo).not.toContain("'");
    await tool.restore(undo, [], log);
  });

  it("applies only the chosen lines, and records what they were and became", async () => {
    const { red, fresh, ids } = await wronglyStored();
    const { record } = await previewed();
    const undo = await tool.apply(record, [red], log);

    expect(await foodsOf()).toMatchObject([
      [ids.lentils.ingredientId],
      [ids.parsley.ingredientId, ids.peach.ingredientId],
      [ids.salt.ingredientId],
      [ids.parsley.ingredientId],
    ]);
    expect(undo.lines).toMatchObject([
      {
        id: red,
        before: { aliasIds: [ids.lentils.aliasId, ids.peach.aliasId], joined: "together" },
        after: { aliasIds: [ids.lentils.aliasId], joined: null },
      },
    ]);
    expect(undo.lines.map((line) => line.id)).not.toContain(fresh);
    expect(output.filter((line) => line.startsWith("UNDO "))).toHaveLength(1);
  });

  it("refuses a second apply, printing no undo record that could replace the first", async () => {
    const { red } = await wronglyStored();
    const { record } = await previewed();

    await tool.apply(record, [red], log);
    const after = await lines();

    output = [];
    await expect(tool.apply(record, [red], log)).rejects.toThrow("nothing was changed");
    expect(output).toEqual([]);
    expect(await lines()).toEqual(after);
  });

  it("refuses the whole apply where one line changed since the preview", async () => {
    const { red, fresh, ids } = await wronglyStored();
    const { record } = await previewed();

    await inRepositoryTransaction((tx) =>
      repointLines(tx, [{ id: fresh, aliasIds: [ids.salt.aliasId], joined: null }])
    );
    const changed = await lines();

    await expect(tool.apply(record, [red, fresh], log)).rejects.toThrow(
      "its ingredients are not what the record expects"
    );
    expect(await lines()).toEqual(changed);
  });

  it("refuses a line whose text was edited, and one it was never shown", async () => {
    const { red, right } = await wronglyStored();
    const { record } = await previewed();

    await expect(tool.apply(record, [right], log)).rejects.toThrow("Not in this record");
    await db
      .update(recipeIngredients)
      .set({ name: "Linser, grønne" })
      .where(eq(recipeIngredients.id, red));
    await expect(tool.apply(record, [red], log)).rejects.toThrow("its text or amount was edited");
  });

  it("refuses where the catalogue now reads a line differently from the preview", async () => {
    const { red } = await wronglyStored();
    const { record } = await previewed();
    const before = await lines();

    await mintTestFood(testHouseholdOf(userId), "Linser, røde, ferske", { locale: "nb" });
    forgetSpellingRules();

    await expect(tool.apply(record, [red], log)).rejects.toThrow(
      "it now reads differently from the preview"
    );
    expect(await lines()).toEqual(before);
  });

  it("lets one of two applies at once through", async () => {
    const { red } = await wronglyStored();
    const { record } = await previewed();
    const results = await Promise.allSettled([
      tool.apply(record, [red], log),
      tool.apply(record, [red], log),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(output.filter((line) => line.startsWith("UNDO "))).toHaveLength(1);
  });

  it("undoes an apply, once", async () => {
    const { red, fresh } = await wronglyStored();
    const original = await foodsOf();
    const { record } = await previewed();
    const undo = `UNDO ${JSON.stringify(await tool.apply(record, [red, fresh], log))}`;

    await tool.restore(undo, [], log);
    expect(await foodsOf()).toEqual(original);
    await expect(tool.restore(undo, [], log)).rejects.toThrow("nothing was changed");
  });

  it("refuses to undo over a change a person made since the repair", async () => {
    const { red, fresh, ids } = await wronglyStored();
    const { record } = await previewed();
    const undo = JSON.stringify(await tool.apply(record, [red, fresh], log));

    await inRepositoryTransaction((tx) =>
      repointLines(tx, [{ id: fresh, aliasIds: [ids.salt.aliasId], joined: null }])
    );
    const manual = await lines();

    await expect(tool.restore(undo, [], log)).rejects.toThrow("nothing was changed");
    expect(await lines()).toEqual(manual);

    // The untouched line can still be put back on its own.
    await tool.restore(undo, [red], log);
    expect((await foodsOf())[0]).toEqual([ids.lentils.ingredientId, ids.peach.ingredientId]);
    expect((await foodsOf())[1]).toEqual([ids.salt.ingredientId]);
  });

  /** A person's unmerge: the spelling keeps its id and now means another food. */
  const moveSpelling = async (spelling: { aliasId: string }, to: { ingredientId: string }) =>
    await inRepositoryTransaction((tx) =>
      moveCatalogueAlias(tx, spelling.aliasId, to.ingredientId)
    );

  it.each(["lentils", "peach"] as const)(
    "refuses to apply where the %s spelling came to mean another food since the preview",
    async (moved) => {
      const { red, ids } = await wronglyStored();
      const { record } = await previewed();

      await moveSpelling(ids[moved], ids.salt);
      const after = await lines();

      await expect(tool.apply(record, [red], log)).rejects.toThrow("now means a different food");
      expect(await lines()).toEqual(after);
      expect(output.filter((line) => line.startsWith("UNDO "))).toHaveLength(0);
    }
  );

  it.each(["lentils", "peach"] as const)(
    "refuses to undo where the %s spelling came to mean another food since the repair",
    async (moved) => {
      const { red, ids } = await wronglyStored();
      const { record } = await previewed();
      const undo = JSON.stringify(await tool.apply(record, [red], log));

      await moveSpelling(ids[moved], ids.salt);
      const after = await lines();

      await expect(tool.restore(undo, [], log)).rejects.toThrow("now means a different food");
      expect(await lines()).toEqual(after);
    }
  );

  it("waits for a spelling being moved while it applies, and then refuses", async () => {
    const { red, ids } = await wronglyStored();
    const { record } = await previewed();
    let commit = () => {};
    const held = new Promise<void>((resolve) => (commit = resolve));
    let moved = () => {};
    const written = new Promise<void>((resolve) => (moved = resolve));
    const move = inRepositoryTransaction(async (tx) => {
      await moveCatalogueAlias(tx, ids.lentils.aliasId, ids.salt.ingredientId);
      moved();
      await held;
    });

    await written;
    const applied = expect(tool.apply(record, [red], log)).rejects.toThrow(
      "now means a different food"
    );

    await new Promise((resolve) => setTimeout(resolve, 500));
    commit();
    await Promise.all([move, applied]);
  });
});
