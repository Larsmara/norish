// @vitest-environment node
/**
 * An accepted week through its routers, with the real guard, resolver and repositories: what goes
 * on the grocery list, what a later reconciliation leaves alone, and what the shopping list reads.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { User } from "@norish/shared/contracts";
import { RepositoryTestBase } from "@norish/db/__tests__/helpers/repository-test-base";

vi.mock("@norish/shared-server/realtime/groceries", () => import("./mocks/realtime/groceries"));
vi.mock("@norish/shared-server/realtime/pantry", () => import("./mocks/realtime/pantry"));
vi.mock("../src/routers/stores/pricing", () => ({ noticeGroceries: vi.fn() }));

const WEEK = "2027-03-01";

describe("an accepted week's groceries", () => {
  const testBase = new RepositoryTestBase("test_weekly_grocery_routers");
  let helpers: typeof import("@norish/db/__tests__/helpers/db-test-helpers");
  let weekly: typeof import("../src/routers/weekly-proposals").weeklyProposalsRouter;
  let menu: typeof import("../src/routers/weekly-menu").weeklyMenuRouter;
  let groceries: typeof import("../src/routers/groceries").groceriesRouter;
  let pantry: typeof import("../src/routers/pantry").pantryRouter;
  let repository: typeof import("@norish/db/repositories/groceries");
  let households: typeof import("@norish/db/repositories/households");
  let cook: User;
  let stranger: User;

  beforeAll(async () => {
    await testBase.setup();
    helpers = await import("@norish/db/__tests__/helpers/db-test-helpers");
    weekly = (await import("../src/routers/weekly-proposals")).weeklyProposalsRouter;
    menu = (await import("../src/routers/weekly-menu")).weeklyMenuRouter;
    groceries = (await import("../src/routers/groceries")).groceriesRouter;
    pantry = (await import("../src/routers/pantry")).pantryRouter;
    repository = await import("@norish/db/repositories/groceries");
    households = await import("@norish/db/repositories/households");
  });

  beforeEach(async () => {
    const [stored] = await testBase.beforeEachTest();
    const asUser = (row: { id: string; name: string | null }) =>
      ({ ...row, isServerAdmin: false }) as User;

    cook = asUser(stored);
    stranger = asUser(await helpers.createTestUser());
  });

  afterAll(async () => {
    await testBase.teardown();
  });

  async function as<R extends { createCaller: (ctx: never) => unknown }>(router: R, user: User) {
    const household = await households.getHouseholdForUser(user.id);

    return router.createCaller({
      user,
      household: household && {
        id: household.id,
        name: household.name,
        users: household.users.map(({ id, name }) => ({ id, name: name ?? "" })),
      },
      connectionId: null,
      operationId: null,
    } as never) as ReturnType<R["createCaller"]>;
  }

  async function recipe(
    name: string,
    servings: number,
    lines: [name: string, amount: number | null, unit: string | null][]
  ) {
    const made = await helpers.createTestRecipe(cook.id, { name, servings });

    for (const [order, [text, amount, unit]] of lines.entries()) {
      await helpers.insertTestRecipeLine({
        recipeId: made.id,
        name: text,
        amount: amount === null ? null : String(amount),
        unit,
        order: String(order),
        systemUsed: made.systemUsed,
      });
    }

    return made.id;
  }

  /** A week accepted with two dinners at other than their recipes' yields, and one recipe kept. */
  async function acceptedWeek() {
    const bread = await recipe("Bread", 4, [
      ["flour", 400, "gram"],
      ["salt", null, null],
    ]);
    const cake = await recipe("Cake", 2, [
      ["flour", 0.5, "kilogram"],
      ["eggs", 2, null],
    ]);
    const kept = await recipe("Risotto", 2, [["saffron", 1, "gram"]]);
    const proposals = await as(weekly, cook);
    const read = async () => (await proposals.get({ weekStart: WEEK }))!;

    await proposals.create({ weekStart: WEEK, recipeIds: [bread, cake, kept] });
    for (const [recipeId, selected, targetServings] of [
      [bread, true, 2],
      [cake, true, 4],
      [kept, false, 2],
    ] as const) {
      const proposal = await read();

      await proposals.edit({
        weekStart: WEEK,
        version: proposal.version,
        edit: {
          kind: "update",
          itemId: proposal.items.find((item) => item.recipeId === recipeId)!.id,
          selected,
          saveRecipe: !selected,
          targetServings,
          planningNote: null,
        },
      });
    }
    await proposals.accept({ weekStart: WEEK, version: (await read()).version });

    return { bread, cake, kept };
  }

  const preview = async () => (await as(weekly, cook)).groceryPreview({ weekStart: WEEK });
  const apply = async (token: string) =>
    (await as(weekly, cook)).groceryApply({ weekStart: WEEK, token });
  const reconcile = async () => apply((await preview()).token);
  const list = async () => (await (await as(groceries, cook)).list()).groceries;
  const rows = async () =>
    (await list()).map((row) => `${row.name} ${row.amount ?? "?"} ${row.unit ?? ""}`.trim()).sort();
  const row = async (name: string, unit: string | null = null) =>
    (await list()).find((it) => it.name === name && (unit === null || it.unit === unit))!;
  const householdId = async () => (await households.getHouseholdForUser(cook.id))!.id;
  const servingsOf = async (recipeId: string) =>
    (await (await import("@norish/db/repositories/recipes")).getRecipeFull(recipeId))!.servings;

  async function setServings(recipeId: string, targetServings: number) {
    const dinners = await as(menu, cook);
    const dinner = (await dinners.list({ weekStart: WEEK })).find(
      (it) => it.recipeId === recipeId
    )!;

    await dinners.updateServings({ id: dinner.id, targetServings });
  }

  it("scales each dinner once to its target and leaves the recipes' yields alone", async () => {
    const { bread, cake } = await acceptedWeek();

    await reconcile();

    expect(await rows()).toEqual(["eggs 4", "flour 1 kilogram", "flour 200 gram", "salt ?"]);
    expect([await servingsOf(bread), await servingsOf(cake)]).toEqual([4, 2]);
    expect((await preview()).changes).toEqual([]);
  });

  it("applies a preview once, however often it is sent", async () => {
    await acceptedWeek();
    const { token } = await preview();

    const results = await Promise.allSettled([apply(token), apply(token)]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await expect(apply(token)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await rows()).toHaveLength(4);
  });

  it("reads one shopping item per food, beside what was typed by hand and what the Pantry keeps", async () => {
    await acceptedWeek();
    await (await as(pantry, cook)).add({ name: "salt" });
    await repository.createGroceries(
      [
        {
          id: crypto.randomUUID(),
          groceries: {
            householdId: await householdId(),
            userId: cook.id,
            name: "flour",
            amount: 100,
            unit: "gram",
            isDone: false,
            sortOrder: 0,
            storeId: null,
            recipeIngredientId: null,
            recurringGroceryId: null,
            ingredientId: null,
            ingredientAliasId: null,
          },
        },
      ],
      await householdId()
    );

    await reconcile();
    const [unsorted] = await (await as(groceries, cook)).shoppingList();
    const items = Object.fromEntries(unsorted!.items.map((item) => [item.name, item]));

    expect(items.flour).toMatchObject({ amount: 1.3, unit: "kilogram", inPantry: false });
    expect(items.flour!.lines).toHaveLength(3);
    expect(items.salt).toMatchObject({ amount: null, inPantry: true });
    expect(items.eggs).toMatchObject({ amount: 4 });
    expect(Object.keys(items).sort()).toEqual(["eggs", "flour", "salt"]);
  });

  it("leaves edited, completed and removed groceries as the household made them", async () => {
    const { bread, cake } = await acceptedWeek();

    await reconcile();
    const id = await householdId();
    const flour = await row("flour", "gram");
    const eggs = await row("eggs");
    const salt = await row("salt");

    await repository.updateGroceries([{ id: flour.id, version: flour.version, amount: 250 }], id);
    await repository.updateGroceries([{ id: eggs.id, version: eggs.version, isDone: true }], id);
    await repository.deleteGroceryByIds([{ id: salt.id, version: salt.version }], id);
    await setServings(bread, 6);
    await setServings(cake, 6);

    await reconcile();

    expect(await rows()).toEqual(["eggs 4", "flour 1.5 kilogram", "flour 250 gram"]);
    expect((await row("eggs")).isDone).toBe(true);
    // Reconciling again changes nothing more.
    await reconcile();
    expect(await rows()).toEqual(["eggs 4", "flour 1.5 kilogram", "flour 250 gram"]);
  });

  it("refuses a preview the week has moved on from, writing nothing", async () => {
    const { bread } = await acceptedWeek();
    const { token } = await preview();

    await setServings(bread, 8);

    await expect(apply(token)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await list()).toEqual([]);
    await reconcile();
    expect(await rows()).toContain("flour 800 gram");
  });

  it("shows another household neither the week nor its groceries", async () => {
    await acceptedWeek();
    await reconcile();

    await expect(
      (await as(weekly, stranger)).groceryPreview({ weekStart: WEEK })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await (await as(weekly, stranger)).get({ weekStart: WEEK })).toBeNull();
    expect(await (await as(groceries, stranger)).shoppingList()).toEqual([]);
  });

  it("names each change's recipe and what the list says now on a row in conflict", async () => {
    const { bread, cake } = await acceptedWeek();
    const first = await preview();

    expect(first.recipeNames).toEqual({ [bread]: "Bread", [cake]: "Cake" });
    expect(first.listRows).toEqual({});
    await apply(first.token);

    const flour = await row("flour", "gram");

    await repository.updateGroceries(
      [{ id: flour.id, version: flour.version, amount: 250 }],
      await householdId()
    );
    await setServings(bread, 6);

    const next = await preview();
    const conflict = next.changes.find(
      (change) => change.kind === "conflict" && change.next?.name === "flour"
    );

    // 600 g is what the recipes ask for, 200 g what was added, 250 g what the list says.
    expect(conflict).toMatchObject({ next: { amount: 600 }, previous: { groceryId: flour.id } });
    expect(next.listRows[flour.id]).toEqual({ name: "flour", amount: 250, unit: "gram" });
    expect(next.recipeNames[bread]).toBe("Bread");
    // Reading it changed nothing, and the same preview reads the same token.
    expect((await row("flour", "gram")).amount).toBe(250);
    expect((await preview()).token).toBe(next.token);
  });

  it("still names the recipe of a dinner taken out of the week", async () => {
    const { bread } = await acceptedWeek();

    await reconcile();
    const dinners = await as(menu, cook);
    const dinner = (await dinners.list({ weekStart: WEEK })).find((it) => it.recipeId === bread)!;

    await dinners.remove({ id: dinner.id });
    const { changes, recipeNames } = await preview();

    expect(changes.map((change) => change.kind)).toEqual(["remove", "remove"]);
    expect(recipeNames).toEqual({ [bread]: "Bread" });
  });

  it("moves a row to the Ingredient its recipe line was repaired to name", async () => {
    const owner = await helpers.testHouseholdOf(cook.id);
    const peach = await helpers.mintTestFood(owner, "peach");
    const parsley = await helpers.mintTestFood(owner, "parsley");
    const soup = await helpers.createTestRecipe(cook.id, { name: "Soup", servings: 2 });
    const line = await helpers.insertTestRecipeLine(
      { recipeId: soup.id, name: "persille, fersk", amount: "1", systemUsed: soup.systemUsed },
      [peach.aliasId]
    );
    const dinners = await as(weekly, cook);

    await dinners.create({ weekStart: WEEK, recipeIds: [soup.id] });
    const proposal = (await dinners.get({ weekStart: WEEK }))!;

    await dinners.edit({
      weekStart: WEEK,
      version: proposal.version,
      edit: {
        kind: "update",
        itemId: proposal.items[0]!.id,
        selected: true,
        saveRecipe: false,
        targetServings: 2,
        planningNote: null,
      },
    });
    await dinners.accept({
      weekStart: WEEK,
      version: (await dinners.get({ weekStart: WEEK }))!.version,
    });
    await reconcile();
    expect((await list())[0]!.ingredientId).toBe(peach.ingredientId);

    const { repointLines } = await import("@norish/db/repositories/ingredient-cleanup");
    const { withTransaction } = await import("@norish/db/drizzle");

    await withTransaction((tx) =>
      repointLines(tx, [{ id: line.id, aliasIds: [parsley.aliasId], joined: null }])
    );

    expect((await preview()).changes.map((change) => change.kind)).toEqual(["update"]);
    await reconcile();
    expect((await list()).map((it) => it.ingredientId)).toEqual([parsley.ingredientId]);
    expect((await preview()).changes).toEqual([]);
  });

  async function acceptOne(recipeId: string) {
    const proposals = await as(weekly, cook);
    const read = async () => (await proposals.get({ weekStart: WEEK }))!;

    await proposals.create({ weekStart: WEEK, recipeIds: [recipeId] });
    const proposal = await read();

    await proposals.edit({
      weekStart: WEEK,
      version: proposal.version,
      edit: {
        kind: "update",
        itemId: proposal.items[0]!.id,
        selected: true,
        saveRecipe: false,
        targetServings: 2,
        planningNote: null,
      },
    });
    await proposals.accept({ weekStart: WEEK, version: (await read()).version });
  }

  it("adds no tap water, and leaves water typed by hand on the list", async () => {
    const soup = await recipe("Soup", 2, [
      ["Vann", 2, "deciliter"],
      ["Vann, varmt", 1, "deciliter"],
      ["kaldt vann", 1, "deciliter"],
      ["coconut water", 3, "deciliter"],
    ]);

    await acceptOne(soup);
    await (
      await as(groceries, cook)
    ).create([{ name: "water", amount: 1, unit: "liter", isDone: false, storeId: null }]);
    await reconcile();

    expect(await rows()).toEqual(["coconut water 3 deciliter", "water 1 liter"]);
  });

  it.each([
    ["removes an untouched", false, []],
    ["keeps and reports an edited", true, ["Vann 5 deciliter"]],
  ])("%s water row an earlier release generated", async (_, edited, left) => {
    const soup = await recipe("Soup", 2, []);
    const line = await helpers.insertTestRecipeLine({
      recipeId: soup,
      name: "Vann",
      amount: "2",
      unit: "deciliter",
      systemUsed: "metric",
    });

    await acceptOne(soup);
    // As an earlier release applied it, with the water among the requirements.
    const { applyWeeklyGroceryPlan, weeklyGroceryPlan, withWeeklyGroceryLock } =
      await import("@norish/db/repositories/weekly-groceries");
    const scope = { householdId: await householdId(), weekStart: WEEK };
    const desired = [
      {
        key: `${soup}:${line.id}`,
        name: "Vann",
        amount: 2,
        unit: "deciliter",
        recipeIngredientId: line.id,
        ingredientId: null,
        ingredientAliasId: null,
        pantry: false,
      },
    ];

    await withWeeklyGroceryLock(scope, async (tx) => {
      const { token } = await weeklyGroceryPlan(scope, desired, tx);

      await applyWeeklyGroceryPlan(scope, cook.id, desired, token, tx);
    });
    if (edited) {
      const water = await row("Vann");

      await repository.updateGroceries(
        [{ id: water.id, version: water.version, amount: 5 }],
        scope.householdId
      );
    }

    expect((await preview()).changes.map((change) => change.kind)).toEqual([
      edited ? "conflict" : "remove",
    ]);
    await reconcile();
    expect(await rows()).toEqual(left);
  });
});
