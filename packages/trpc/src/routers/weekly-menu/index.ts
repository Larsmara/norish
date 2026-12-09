import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { getPlannedItemWithRecipeById } from "@norish/db/repositories/planned-items";
import {
  addWeeklyMenuItem,
  getWeeklyMenuItemRecipeId as listOwnRecipeId,
  listWeeklyMenu,
  markWeeklyMenuItemCooked,
  removeWeeklyMenuItem,
  undoWeeklyMenuItemCooked,
  updateWeeklyMenuServings,
} from "@norish/db/repositories/weekly-menu";
import { publishCalendarItemEvent } from "@norish/shared-server/realtime/calendar-items";
import { announceRemovedShareLinks } from "@norish/shared-server/realtime/share-link-events";

import { authedProcedure } from "../../middleware";
import { router } from "../../trpc";
import { buildPlannedItemPayload } from "../calendar/planned-items-helpers";
import { assertRecipeAccess } from "../recipes/helpers";

// Downstream (weekly dinners). Household-scoped through ctx.householdId, like the calendar.

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Invalid date");
/** An ISO week's Monday. */
const mondayString = dateString.refine(
  (s) => new Date(`${s}T00:00:00Z`).getUTCDay() === 1,
  "weekStart must be a Monday"
);

const targetServings = z.number().int().positive().max(2147483647);

const notFound = () => new TRPCError({ code: "NOT_FOUND", message: "Weekly menu item not found" });

/** Tells the household about the calendar change, after the transaction committed. */
async function announceCreated(householdId: string, plannedItemId: string) {
  const item = await getPlannedItemWithRecipeById(plannedItemId, householdId);

  if (!item) return;
  await publishCalendarItemEvent(
    "itemCreated",
    {
      item: buildPlannedItemPayload({
        id: item.id,
        householdId: item.householdId,
        joinedHouseholdId: item.joinedHouseholdId,
        date: item.date,
        slot: item.slot,
        sortOrder: item.sortOrder,
        itemType: item.itemType,
        recipeId: item.recipeId,
        title: item.title,
        userId: item.userId,
        version: item.version,
        recipeName: item.recipeName,
        recipeImage: item.recipeImage,
        servings: item.servings,
        calories: item.calories,
      }),
    },
    householdId
  );
}

export const weeklyMenuRouter = router({
  list: authedProcedure
    .input(z.object({ weekStart: mondayString }))
    .query(({ ctx, input }) => listWeeklyMenu(ctx.householdId, input.weekStart)),

  add: authedProcedure
    .input(
      z.object({
        id: z.uuid().optional(),
        weekStart: mondayString,
        recipeId: z.uuid(),
        targetServings: targetServings.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      await assertRecipeAccess(ctx, input.recipeId, "use");

      return addWeeklyMenuItem({
        id: input.id,
        householdId: ctx.householdId,
        weekStart: input.weekStart,
        recipeId: input.recipeId,
        addedBy: ctx.user.id,
        targetServings: input.targetServings,
      });
    }),

  updateServings: authedProcedure
    .input(z.object({ id: z.uuid(), targetServings }))
    .mutation(async ({ ctx, input }) => {
      const found = await listOwnRecipeId(ctx.householdId, input.id);

      if (!found) throw notFound();
      await assertRecipeAccess(ctx, found, "use");
      const row = await updateWeeklyMenuServings(ctx.householdId, input.id, input.targetServings);

      if (!row) throw notFound();

      return row;
    }),

  remove: authedProcedure.input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
    await removeWeeklyMenuItem(ctx.householdId, input.id);

    return { success: true };
  }),

  markCooked: authedProcedure
    .input(z.object({ id: z.uuid(), cookedOn: dateString }))
    .mutation(async ({ ctx, input }) => {
      const found = await listOwnRecipeId(ctx.householdId, input.id);

      if (!found) throw notFound();
      await assertRecipeAccess(ctx, found, "use");

      const outcome = await markWeeklyMenuItemCooked({
        householdId: ctx.householdId,
        id: input.id,
        userId: ctx.user.id,
        cookedOn: input.cookedOn,
      });

      if (outcome.status === "notFound") throw notFound();
      if (outcome.status === "changed" && outcome.createdPlannedItemId)
        await announceCreated(ctx.householdId, outcome.createdPlannedItemId);

      return outcome.item;
    }),

  undoCooked: authedProcedure.input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
    const outcome = await undoWeeklyMenuItemCooked({ householdId: ctx.householdId, id: input.id });

    if (outcome.status === "notFound") throw notFound();
    if (outcome.status === "changed" && outcome.deleted) {
      const { itemId, date, slot, removedShareLinks } = outcome.deleted;

      await publishCalendarItemEvent("itemDeleted", { itemId, date, slot }, ctx.householdId);
      await announceRemovedShareLinks(removedShareLinks);
    }

    return outcome.item;
  }),
});
