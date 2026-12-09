import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { users } from "./auth";
import { households } from "./households";
import { plannedItems } from "./planned-items";
import { recipes } from "./recipes";
import { mutableRowColumns } from "./shared";

/**
 * Downstream addition (not in upstream Norish): a household's weekly dinner menu.
 * One row per recipe per ISO week (`weekStart` is that week's Monday). Marking a row
 * cooked records the day in `cookedOn` and links the calendar entry it created, so undo
 * removes only that entry. Migrated by packages/db/src/migrations-weekly-menu.
 */
export const weeklyMenuItems = pgTable(
  "weekly_menu_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    addedBy: text("added_by").references(() => users.id, { onDelete: "set null" }),
    targetServings: integer("target_servings").notNull().default(2),
    cookedOn: date("cooked_on"),
    /** The calendar entry made by "Mark as cooked"; null once that entry is deleted. */
    cookedPlannedItemId: uuid("cooked_planned_item_id").references(() => plannedItems.id, {
      onDelete: "set null",
    }),
    ...mutableRowColumns,
  },
  (t) => [
    unique("weekly_menu_items_household_week_recipe_key").on(
      t.householdId,
      t.weekStart,
      t.recipeId
    ),
    check("weekly_menu_items_target_servings_positive", sql`${t.targetServings} > 0`),
    index("idx_weekly_menu_items_household_week").on(t.householdId, t.weekStart),
  ]
);

export type WeeklyMenuItem = typeof weeklyMenuItems.$inferSelect;
