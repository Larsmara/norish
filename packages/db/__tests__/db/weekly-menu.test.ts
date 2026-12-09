// @vitest-environment node
/** The weekly menu: household-scoped, one row per recipe per week, and a cook/undo that is atomic. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createPlannedItem,
  deletePlannedItem,
  deletePlannedItemsBefore,
  listPlannedItemsBySlot,
} from "@norish/db/repositories/planned-items";
import {
  addWeeklyMenuItem,
  listWeeklyMenu,
  markWeeklyMenuItemCooked,
  removeWeeklyMenuItem,
  undoWeeklyMenuItemCooked,
  updateWeeklyMenuServings,
} from "@norish/db/repositories/weekly-menu";
import { weeklyMenuItems } from "@norish/db/schema";

import {
  createTestRecipe,
  createTestUser,
  getTestDb,
  testHouseholdOf,
} from "../helpers/db-test-helpers";
import { RepositoryTestBase } from "../helpers/repository-test-base";

const testBase = new RepositoryTestBase("weekly_menu");
const week = "2026-12-07"; // a Monday
const cookedOn = "2026-12-09";

let userId: string;
let otherUserId: string;
let recipeId: string;

beforeAll(async () => {
  await testBase.setup();
});
afterAll(async () => await testBase.teardown());
beforeEach(async () => {
  await testBase.beforeEachTest();
  userId = (await createTestUser({ name: "Ada" })).id;
  otherUserId = (await createTestUser({ name: "Bo" })).id;
  recipeId = (await createTestRecipe(userId)).id;
});

const household = () => testHouseholdOf(userId);
const add = () =>
  addWeeklyMenuItem({ householdId: household(), weekStart: week, recipeId, addedBy: userId });
const dinners = () => listPlannedItemsBySlot(household(), cookedOn, "Dinner");

describe("the menu", () => {
  it("holds a recipe once per week, however many adds", async () => {
    const [a, b] = await Promise.all([add(), add()]);

    expect(a.id).toBe(b.id);
    expect(await listWeeklyMenu(household(), week)).toHaveLength(1);
  });

  it("stores and adjusts target servings independently of recipe yield", async () => {
    const item = await add();
    const [original] = await listWeeklyMenu(household(), week);

    expect(item.targetServings).toBe(2);
    expect(await updateWeeklyMenuServings(household(), item.id, 3)).toMatchObject({
      targetServings: 3,
    });
    expect(await listWeeklyMenu(household(), week)).toMatchObject([
      { targetServings: 3, servings: original!.servings },
    ]);
    expect(await add()).toMatchObject({ targetServings: 3 });
    expect(await updateWeeklyMenuServings(testHouseholdOf(otherUserId), item.id, 4)).toBeNull();
  });

  it("is the household's own: another household neither sees, cooks nor undoes it", async () => {
    const { id } = await add();
    const other = testHouseholdOf(otherUserId);

    expect(await listWeeklyMenu(other, week)).toEqual([]);
    expect(
      (await markWeeklyMenuItemCooked({ householdId: other, id, userId: otherUserId, cookedOn }))
        .status
    ).toBe("notFound");
    expect((await undoWeeklyMenuItemCooked({ householdId: other, id })).status).toBe("notFound");
    expect(await removeWeeklyMenuItem(other, id)).toBe(false);
    expect(await listWeeklyMenu(household(), week)).toHaveLength(1);
  });
});

describe("mark as cooked and undo", () => {
  it("plans one Dinner on the day and records it on the row", async () => {
    const { id } = await add();
    const outcome = await markWeeklyMenuItemCooked({
      householdId: household(),
      id,
      userId,
      cookedOn,
    });

    expect(outcome.status).toBe("changed");
    const planned = await dinners();

    expect(planned).toHaveLength(1);
    expect(planned[0]).toMatchObject({ recipeId, userId });
    expect(await listWeeklyMenu(household(), week)).toMatchObject([
      { cookedOn, cookedPlannedItemId: planned[0]!.id },
    ]);
  });

  it("makes one calendar entry when pressed twice at once", async () => {
    const { id } = await add();
    const results = await Promise.all([
      markWeeklyMenuItemCooked({ householdId: household(), id, userId, cookedOn }),
      markWeeklyMenuItemCooked({ householdId: household(), id, userId: userId, cookedOn }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["changed", "unchanged"]);
    expect(await dinners()).toHaveLength(1);
  });

  it("undo removes only the entry it made, and a repeat undo is a no-op", async () => {
    const unrelated = await createPlannedItem({
      householdId: household(),
      userId,
      date: cookedOn,
      slot: "Dinner",
      itemType: "recipe",
      recipeId,
    });
    const { id } = await add();

    await markWeeklyMenuItemCooked({ householdId: household(), id, userId, cookedOn });
    expect(await dinners()).toHaveLength(2);

    expect((await undoWeeklyMenuItemCooked({ householdId: household(), id })).status).toBe(
      "changed"
    );
    expect((await dinners()).map((i) => i.id)).toEqual([unrelated.id]);
    expect(await listWeeklyMenu(household(), week)).toMatchObject([
      { cookedOn: null, cookedPlannedItemId: null },
    ]);
    expect((await undoWeeklyMenuItemCooked({ householdId: household(), id })).status).toBe(
      "unchanged"
    );
    expect(await dinners()).toHaveLength(1);
  });

  it("undoes cleanly after the calendar entry was deleted by hand", async () => {
    const { id } = await add();

    await markWeeklyMenuItemCooked({ householdId: household(), id, userId, cookedOn });
    await deletePlannedItem((await dinners())[0]!.id, household());

    expect((await undoWeeklyMenuItemCooked({ householdId: household(), id })).status).toBe(
      "changed"
    );
    expect(await listWeeklyMenu(household(), week)).toMatchObject([{ cookedOn: null }]);
  });

  it("keeps the cooked day when the calendar's retention job purges the entry", async () => {
    const { id } = await add();

    await markWeeklyMenuItemCooked({ householdId: household(), id, userId, cookedOn });
    await deletePlannedItemsBefore("2026-12-31");

    const [row] = await getTestDb()
      .select()
      .from(weeklyMenuItems)
      .where(eq(weeklyMenuItems.id, id));

    expect(row).toMatchObject({ cookedOn, cookedPlannedItemId: null });
  });

  it("removing a cooked row leaves the calendar entry: the dinner happened", async () => {
    const { id } = await add();

    await markWeeklyMenuItemCooked({ householdId: household(), id, userId, cookedOn });
    await removeWeeklyMenuItem(household(), id);

    expect(await dinners()).toHaveLength(1);
  });
});
