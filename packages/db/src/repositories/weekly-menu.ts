import { and, asc, eq, sql } from "drizzle-orm";

import { db } from "@norish/db/drizzle";
import { plannedItems, recipes, weeklyMenuItems } from "@norish/db/schema";

import type { Transaction } from "./planned-items";
import type { RemovedShareLink } from "./share-link-helpers";
import { deletePlannedItem, insertLastTx, lockHousehold } from "./planned-items";
import { PRIMARY_IMAGE_SQL } from "./recipe-primary-image";
import { buildPolicyCondition } from "./recipes";

/** Downstream (weekly dinners): a household's weekly menu. See schema/weekly-menu.ts. */

type Row = typeof weeklyMenuItems.$inferSelect;

export type WeeklyMenuEntry = Row & {
  recipeName: string;
  recipeImage: string | null;
  servings: number | null;
};

export async function listWeeklyMenu(
  householdId: string,
  weekStart: string
): Promise<WeeklyMenuEntry[]> {
  // As the calendar does: a recipe the household may not view (any more) is not shown.
  const viewable = await buildPolicyCondition({ householdId }, recipes.householdId, "view");

  return db
    .select({
      ...tableColumns(),
      recipeName: recipes.name,
      recipeImage: PRIMARY_IMAGE_SQL,
      servings: recipes.servings,
    })
    .from(weeklyMenuItems)
    .innerJoin(recipes, eq(recipes.id, weeklyMenuItems.recipeId))
    .where(
      and(
        eq(weeklyMenuItems.householdId, householdId),
        eq(weeklyMenuItems.weekStart, weekStart),
        viewable
      )
    )
    .orderBy(asc(weeklyMenuItems.createdAt), asc(weeklyMenuItems.id));
}

function tableColumns() {
  return {
    id: weeklyMenuItems.id,
    householdId: weeklyMenuItems.householdId,
    weekStart: weeklyMenuItems.weekStart,
    recipeId: weeklyMenuItems.recipeId,
    addedBy: weeklyMenuItems.addedBy,
    targetServings: weeklyMenuItems.targetServings,
    cookedOn: weeklyMenuItems.cookedOn,
    cookedPlannedItemId: weeklyMenuItems.cookedPlannedItemId,
    createdAt: weeklyMenuItems.createdAt,
    updatedAt: weeklyMenuItems.updatedAt,
    version: weeklyMenuItems.version,
  };
}

/** Adds the recipe to the week; a second add (however close) leaves the first row. */
export async function addWeeklyMenuItem(input: {
  id?: string;
  householdId: string;
  weekStart: string;
  recipeId: string;
  addedBy: string;
  targetServings?: number;
}): Promise<Row> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, input.householdId);
    await tx
      .insert(weeklyMenuItems)
      .values(input)
      .onConflictDoNothing({
        target: [weeklyMenuItems.householdId, weeklyMenuItems.weekStart, weeklyMenuItems.recipeId],
      });

    const [row] = await tx
      .select()
      .from(weeklyMenuItems)
      .where(
        and(
          eq(weeklyMenuItems.householdId, input.householdId),
          eq(weeklyMenuItems.weekStart, input.weekStart),
          eq(weeklyMenuItems.recipeId, input.recipeId)
        )
      );

    if (!row) throw new Error("Failed to add weekly menu item");

    return row;
  });
}

/** Changes the planned portion count without changing the recipe or the cooked record. */
export async function updateWeeklyMenuServings(
  householdId: string,
  id: string,
  targetServings: number
): Promise<Row | null> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, householdId);
    const [row] = await tx
      .update(weeklyMenuItems)
      .set({
        targetServings,
        updatedAt: new Date(),
        version: sql`${weeklyMenuItems.version} + 1`,
      })
      .where(and(eq(weeklyMenuItems.householdId, householdId), eq(weeklyMenuItems.id, id)))
      .returning();

    return row ?? null;
  });
}

/** Removes the row; a calendar entry already made by "Mark as cooked" stays (it happened). */
export async function removeWeeklyMenuItem(householdId: string, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, householdId);
    const rows = await tx
      .delete(weeklyMenuItems)
      .where(and(eq(weeklyMenuItems.householdId, householdId), eq(weeklyMenuItems.id, id)))
      .returning({ id: weeklyMenuItems.id });

    return rows.length > 0;
  });
}

export type CookOutcome =
  | { status: "notFound" }
  | { status: "unchanged"; item: Row }
  | {
      status: "changed";
      item: Row;
      /** The calendar entry made (cook) or removed (undo), for the post-commit announcements. */
      createdPlannedItemId?: string;
      deleted?: {
        itemId: string;
        date: string;
        slot: "Breakfast" | "Lunch" | "Dinner" | "Snack";
        removedShareLinks: RemovedShareLink[];
      };
    };

/** Locks the household (as every calendar write does), then the row; null when not the household's. */
async function lockRow(trx: Transaction, householdId: string, id: string) {
  await lockHousehold(trx, householdId);
  const [row] = await trx
    .select()
    .from(weeklyMenuItems)
    .where(and(eq(weeklyMenuItems.householdId, householdId), eq(weeklyMenuItems.id, id)))
    .for("update");

  return row ?? null;
}

/**
 * Marks the row cooked on `cookedOn` and plans the recipe on that day's Dinner, in one
 * transaction: both happen or neither. Already cooked is a no-op, so a double press or two
 * household members at once make one calendar entry.
 */
export async function markWeeklyMenuItemCooked(input: {
  householdId: string;
  id: string;
  userId: string;
  cookedOn: string;
}): Promise<CookOutcome> {
  return db.transaction(async (trx) => {
    const row = await lockRow(trx, input.householdId, input.id);

    if (!row) return { status: "notFound" };
    if (row.cookedOn) return { status: "unchanged", item: row };

    const planned = await insertLastTx(trx, {
      householdId: input.householdId,
      userId: input.userId,
      date: input.cookedOn,
      slot: "Dinner",
      itemType: "recipe",
      recipeId: row.recipeId,
    });
    const [item] = await trx
      .update(weeklyMenuItems)
      .set({
        cookedOn: input.cookedOn,
        cookedPlannedItemId: planned.id,
        updatedAt: new Date(),
        version: sql`${weeklyMenuItems.version} + 1`,
      })
      .where(eq(weeklyMenuItems.id, row.id))
      .returning();

    return { status: "changed", item: item!, createdPlannedItemId: planned.id };
  });
}

/**
 * Clears the cooked state and removes only the calendar entry this row made (none when it
 * was already deleted by hand), in one transaction. Not cooked is a no-op.
 */
export async function undoWeeklyMenuItemCooked(input: {
  householdId: string;
  id: string;
}): Promise<CookOutcome> {
  return db.transaction(async (trx) => {
    const row = await lockRow(trx, input.householdId, input.id);

    if (!row) return { status: "notFound" };
    if (!row.cookedOn) return { status: "unchanged", item: row };

    let deleted: Extract<CookOutcome, { status: "changed" }>["deleted"];

    if (row.cookedPlannedItemId) {
      const [planned] = await trx
        .select({ date: plannedItems.date, slot: plannedItems.slot })
        .from(plannedItems)
        .where(eq(plannedItems.id, row.cookedPlannedItemId));
      const result = await deletePlannedItem(
        row.cookedPlannedItemId,
        input.householdId,
        undefined,
        trx
      );

      if (planned && !result.stale) {
        deleted = {
          itemId: row.cookedPlannedItemId,
          date: planned.date,
          slot: planned.slot,
          removedShareLinks: result.value?.removedShareLinks ?? [],
        };
      }
    }

    const [item] = await trx
      .update(weeklyMenuItems)
      .set({
        cookedOn: null,
        cookedPlannedItemId: null,
        updatedAt: new Date(),
        version: sql`${weeklyMenuItems.version} + 1`,
      })
      .where(eq(weeklyMenuItems.id, row.id))
      .returning();

    return { status: "changed", item: item!, deleted };
  });
}

/** The recipe of the household's row; null when not found there (another household's included). */
export async function getWeeklyMenuItemRecipeId(
  householdId: string,
  id: string
): Promise<string | null> {
  const [row] = await db
    .select({ recipeId: weeklyMenuItems.recipeId })
    .from(weeklyMenuItems)
    .where(and(eq(weeklyMenuItems.householdId, householdId), eq(weeklyMenuItems.id, id)));

  return row?.recipeId ?? null;
}
