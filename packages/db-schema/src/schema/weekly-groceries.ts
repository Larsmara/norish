import { date, integer, numeric, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";

import { households } from "./households";

export const weeklyGroceryContributions = pgTable(
  "weekly_grocery_contributions",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    unit: text("unit"),
    amount: numeric("amount", { precision: 10, scale: 3 }),
    // Deliberately no grocery FK: a deleted row remains an acknowledged contribution.
    groceryId: uuid("grocery_id"),
    version: integer("version"),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.weekStart, t.key] })]
);
