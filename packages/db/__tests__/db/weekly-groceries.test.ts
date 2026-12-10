// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { PreparedRequirement, WeekScope } from "@norish/db/repositories/weekly-groceries";
import {
  createGroceries,
  deleteGroceryByIds,
  getGroceriesByIds,
  updateGroceries,
} from "@norish/db/repositories/groceries";
import {
  applyWeeklyGroceryPlan,
  weeklyGroceryPlan,
  withWeeklyGroceryLock,
} from "@norish/db/repositories/weekly-groceries";
import { groceries, weeklyGroceryContributions } from "@norish/db/schema";

import {
  createTestUser,
  getTestDb,
  insertTestRecipeLine,
  testHouseholdOf,
} from "../helpers/db-test-helpers";
import { RepositoryTestBase } from "../helpers/repository-test-base";

const base = new RepositoryTestBase("weekly_groceries");
let scope: WeekScope;
let userId: string;
let requirement: PreparedRequirement;

beforeAll(async () => base.setup());
afterAll(async () => base.teardown());
beforeEach(async () => {
  const [user, recipe] = await base.beforeEachTest();
  userId = user.id;
  scope = { householdId: testHouseholdOf(userId), weekStart: "2026-12-07" };
  const line = await insertTestRecipeLine({
    recipeId: recipe.id,
    name: "flour",
    amount: "400",
    unit: "g",
  });
  requirement = {
    key: recipe.id + ":" + line.id,
    name: "flour",
    amount: 200,
    unit: "g",
    recipeIngredientId: line.id,
    ingredientId: null,
    ingredientAliasId: null,
    pantry: false,
  };
});

const preview = (desired: PreparedRequirement[], week = scope) =>
  withWeeklyGroceryLock(week, (tx) => weeklyGroceryPlan(week, desired, tx));
const apply = (desired: PreparedRequirement[], token: string, week = scope) =>
  withWeeklyGroceryLock(week, (tx) => applyWeeklyGroceryPlan(week, userId, desired, token, tx));

describe("weekly grocery persistence", () => {
  it("creates native rows once, even with simultaneous apply requests", async () => {
    const desired = [requirement];
    const plan = await preview(desired);
    const results = await Promise.all([apply(desired, plan.token), apply(desired, plan.token)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await preview(desired)).changes).toEqual([]);
    expect(
      await getTestDb().select().from(groceries).where(eq(groceries.householdId, scope.householdId))
    ).toHaveLength(1);
  });

  it("reconciles an untouched generated row without affecting manual or other-week rows", async () => {
    const manual = crypto.randomUUID();
    await createGroceries(
      [
        {
          id: manual,
          groceries: {
            householdId: scope.householdId,
            userId,
            name: "flour",
            amount: 50,
            unit: "g",
            isDone: false,
            sortOrder: 0,
            recurringGroceryId: null,
            recipeIngredientId: null,
          },
        },
      ],
      scope.householdId
    );
    const otherWeek = { ...scope, weekStart: "2026-12-14" };
    const other = await apply(
      [requirement],
      (await preview([requirement], otherWeek)).token,
      otherWeek
    );
    const first = await apply([requirement], (await preview([requirement])).token);
    const changed = [{ ...requirement, amount: 300 }];
    await apply(changed, (await preview(changed)).token);
    expect(await getGroceriesByIds([first!.created[0]!.id], scope.householdId)).toMatchObject([
      { amount: 300 },
    ]);
    await apply([], (await preview([])).token);
    expect(await getGroceriesByIds([first!.created[0]!.id], scope.householdId)).toEqual([]);
    expect(
      await getGroceriesByIds([manual, other!.created[0]!.id], scope.householdId)
    ).toHaveLength(2);
  });

  it("rejects stale previews and preserves edited and completed rows", async () => {
    const first = await apply([requirement], (await preview([requirement])).token);
    const row = first!.created[0]!;
    const changed = [{ ...requirement, amount: 300 }];
    const stale = await preview(changed);
    await updateGroceries(
      [{ id: row.id, version: row.version, amount: 123, isDone: true }],
      scope.householdId
    );
    expect(await apply(changed, stale.token)).toBeNull();
    const fresh = await preview(changed);
    expect(fresh.changes.map((change) => change.kind)).toEqual(["conflict"]);
    await apply(changed, fresh.token);
    expect(await getGroceriesByIds([row.id], scope.householdId)).toMatchObject([
      { amount: 123, isDone: true },
    ]);
  });

  it("puts a requirement on the list although the Pantry keeps its food", async () => {
    const desired = [{ ...requirement, pantry: true }];
    const result = await apply(desired, (await preview(desired)).token);
    expect(result!.created).toMatchObject([{ amount: 200, isDone: false }]);
  });

  it("does not resurrect deleted groceries or earlier pantry exclusions", async () => {
    const unknown = {
      ...requirement,
      key: "another-recipe:another-line",
      amount: null,
      pantry: true,
    };
    const desired = [requirement, unknown];
    // An exclusion as dinner.3 recorded it: a contribution that never had a grocery.
    await getTestDb()
      .insert(weeklyGroceryContributions)
      .values({
        ...scope,
        key: unknown.key,
        name: unknown.name,
        unit: unknown.unit,
        amount: null,
        groceryId: null,
        version: null,
      });
    const first = await apply(desired, (await preview(desired)).token);
    expect(first!.created).toHaveLength(1);
    const row = first!.created[0]!;
    await deleteGroceryByIds([{ id: row.id, version: row.version }], scope.householdId);
    expect((await preview(desired)).changes).toEqual([]);
  });

  it("stores unknown quantities and separates incompatible units", async () => {
    const desired = [
      requirement,
      { ...requirement, key: requirement.key + ":unknown", amount: null, unit: null },
    ];
    const result = await apply(desired, (await preview(desired)).token);
    expect(result!.created.map((row) => row.amount)).toEqual([200, null]);
  });

  it("does not read contributions from another household", async () => {
    await apply([requirement], (await preview([requirement])).token);
    const other = await createTestUser();
    const otherScope = { ...scope, householdId: testHouseholdOf(other.id) };
    expect((await preview([], otherScope)).changes).toEqual([]);
    expect((await preview([requirement], otherScope)).changes.map((change) => change.kind)).toEqual(
      ["add"]
    );
  });
});
