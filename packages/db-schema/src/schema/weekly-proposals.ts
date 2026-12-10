import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./auth";
import { households } from "./households";
import { recipes } from "./recipes";
import { mutableRowColumns } from "./shared";

export const weeklyProposals = pgTable(
  "weekly_proposals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    status: text("status", { enum: ["proposed", "accepted"] })
      .notNull()
      .default("proposed"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: text("accepted_by").references(() => users.id, { onDelete: "set null" }),
    ...mutableRowColumns,
  },
  (t) => [
    unique("weekly_proposals_household_week_key").on(t.householdId, t.weekStart),
    check("weekly_proposals_status_check", sql`${t.status} in ('proposed', 'accepted')`),
    check(
      "weekly_proposals_acceptance_check",
      sql`(${t.status} = 'accepted') = (${t.acceptedAt} is not null)`
    ),
  ]
);

export const weeklyProposalItems = pgTable(
  "weekly_proposal_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    proposalId: uuid("proposal_id")
      .notNull()
      .references(() => weeklyProposals.id, { onDelete: "cascade" }),
    recipeId: uuid("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    importedForProposal: boolean("imported_for_proposal").notNull().default(false),
    selected: boolean("selected").notNull().default(false),
    saveRecipe: boolean("save_recipe").notNull().default(false),
    /** An import the household took off the proposal, kept so acceptance can clean it up. */
    removed: boolean("removed").notNull().default(false),
    targetServings: integer("target_servings").notNull().default(2),
    planningNote: text("planning_note"),
    ...mutableRowColumns,
  },
  (t) => [
    unique("weekly_proposal_items_recipe_key").on(t.proposalId, t.recipeId),
    check("weekly_proposal_items_target_positive", sql`${t.targetServings} > 0`),
  ]
);
