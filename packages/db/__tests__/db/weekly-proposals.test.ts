// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { addWeeklyMenuItem, listWeeklyMenu } from "@norish/db/repositories/weekly-menu";
import {
  acceptWeeklyProposal,
  createWeeklyProposal,
  editWeeklyProposal,
  getWeeklyProposal,
} from "@norish/db/repositories/weekly-proposals";
import { recipes } from "@norish/db/schema";

import { createTestRecipe, createTestUser, getTestDb, testHouseholdOf } from "../helpers/db-test-helpers";
import { RepositoryTestBase } from "../helpers/repository-test-base";

const testBase = new RepositoryTestBase("weekly_proposals");
const weekStart = "2026-12-07";
let userId: string;
let householdId: string;
let otherUserId: string;
let otherHouseholdId: string;
let recipeId: string;
let secondRecipeId: string;

beforeAll(async () => await testBase.setup());
afterAll(async () => await testBase.teardown());
beforeEach(async () => {
  const [user, recipe] = await testBase.beforeEachTest();

  userId = user.id;
  householdId = testHouseholdOf(userId);
  recipeId = recipe.id;
  secondRecipeId = (await createTestRecipe(userId, { name: "Second recipe" })).id;
  otherUserId = (await createTestUser({ name: "Other household" })).id;
  otherHouseholdId = testHouseholdOf(otherUserId);
});

const create = (recipeIds = [recipeId, secondRecipeId]) =>
  createWeeklyProposal({ householdId, weekStart, recipeIds });
const read = () => getWeeklyProposal(householdId, weekStart);
const accept = (version: number) =>
  acceptWeeklyProposal({ householdId, weekStart, version, userId });

async function selectRecipe(id: string, selected: boolean, saveRecipe = false) {
  const proposal = (await read())!;
  const item = proposal.items.find((candidate) => candidate.recipeId === id)!;

  return editWeeklyProposal({
    householdId,
    weekStart,
    version: proposal.version,
    edit: {
      kind: "update",
      itemId: item.id,
      selected,
      saveRecipe,
      targetServings: 3,
      planningNote: "Cook early in the week",
    },
  });
}

describe("weekly proposals", () => {
  it("creates one proposal per week and deduplicates recipe IDs", async () => {
    const results = await Promise.all([create([recipeId, recipeId]), create([recipeId])]);

    expect(results.map((result) => result.status).sort()).toEqual(["conflict", "ok"]);
    expect((await read())?.items).toHaveLength(1);
    expect((await read())?.items[0]).toMatchObject({ selected: false, targetServings: 2 });
  });

  it("accepts selected dinners only; save-only recipes stay in the catalogue", async () => {
    await create();
    await selectRecipe(recipeId, true);
    await selectRecipe(secondRecipeId, false, true);
    const proposal = (await read())!;

    expect(await accept(proposal.version)).toMatchObject({
      status: "ok",
      proposal: { status: "accepted", acceptedBy: userId },
    });
    expect(await listWeeklyMenu(householdId, weekStart)).toMatchObject([
      { recipeId, targetServings: 3 },
    ]);
    expect(await getTestDb().select().from(recipes).where(eq(recipes.id, secondRecipeId)))
      .toHaveLength(1);
    expect(await accept(proposal.version)).toMatchObject({ status: "ok" });
    expect(await listWeeklyMenu(householdId, weekStart)).toHaveLength(1);
    expect(await create()).toMatchObject({ status: "conflict" });
    expect(await selectRecipe(recipeId, false)).toMatchObject({ status: "conflict" });
  });

  it("does not overwrite a manually planned dinner", async () => {
    await addWeeklyMenuItem({
      householdId,
      weekStart,
      recipeId,
      addedBy: userId,
      targetServings: 5,
    });
    await create([recipeId]);
    await selectRecipe(recipeId, true);
    await accept((await read())!.version);

    expect(await listWeeklyMenu(householdId, weekStart)).toMatchObject([
      { recipeId, targetServings: 5 },
    ]);
  });

  it("rejects stale edits and stale acceptance", async () => {
    await create();
    const proposal = (await read())!;

    await selectRecipe(recipeId, true);
    expect(await accept(proposal.version)).toMatchObject({ status: "conflict" });
    expect(await editWeeklyProposal({
      householdId,
      weekStart,
      version: proposal.version,
      edit: { kind: "remove", itemId: proposal.items[0]!.id },
    })).toMatchObject({ status: "conflict" });
    expect(await listWeeklyMenu(householdId, weekStart)).toEqual([]);
  });

  it("isolates proposals from other households", async () => {
    await create();
    const proposal = (await read())!;

    expect(await getWeeklyProposal(otherHouseholdId, weekStart)).toBeNull();
    expect(await acceptWeeklyProposal({
      householdId: otherHouseholdId,
      weekStart,
      version: proposal.version,
      userId: otherUserId,
    })).toMatchObject({ status: "notFound" });
    expect(await editWeeklyProposal({
      householdId: otherHouseholdId,
      weekStart,
      version: proposal.version,
      edit: { kind: "remove", itemId: proposal.items[0]!.id },
    })).toMatchObject({ status: "notFound" });
  });

  it("preserves proposal history if the referenced recipe is deleted", async () => {
    await create([recipeId]);
    await selectRecipe(recipeId, true);
    await getTestDb().delete(recipes).where(eq(recipes.id, recipeId));
    const proposal = (await read())!;

    expect(proposal.items).toMatchObject([{ recipeId: null, selected: true }]);
    expect(await accept(proposal.version)).toMatchObject({ status: "unavailable" });
    expect(await listWeeklyMenu(householdId, weekStart)).toEqual([]);
  });
});
