import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type { ProposalOutcome } from "@norish/db/repositories/weekly-proposals";
import {
  acceptWeeklyProposal,
  createWeeklyProposal,
  editWeeklyProposal,
  getWeeklyProposal,
} from "@norish/db/repositories/weekly-proposals";

import { authedProcedure } from "../../middleware";
import { router } from "../../trpc";

const weekStart = z.iso.date().refine(
  (value) => new Date(`${value}T00:00:00Z`).getUTCDay() === 1,
  "weekStart must be a Monday"
);
const version = z.number().int().positive().max(2147483647);
const targetServings = z.number().int().positive().max(2147483647);
const edit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), recipeId: z.uuid() }),
  z.object({ kind: z.literal("remove"), itemId: z.uuid() }),
  z.object({
    kind: z.literal("update"),
    itemId: z.uuid(),
    selected: z.boolean(),
    saveRecipe: z.boolean(),
    targetServings,
    planningNote: z.string().trim().max(2000).nullable(),
  }),
]);

function requireSuccess(outcome: ProposalOutcome) {
  if (outcome.status === "ok") return outcome.proposal;
  if (outcome.status === "conflict") {
    throw new TRPCError({ code: "CONFLICT", message: "Proposal changed; refresh and try again" });
  }
  if (outcome.status === "unavailable") {
    throw new TRPCError({ code: "NOT_FOUND", message: "A recipe is no longer available" });
  }
  throw new TRPCError({ code: "NOT_FOUND", message: "Proposal not found" });
}

// Household context comes from authentication, never from the request body.
// No client-supplied import provenance or deletion authority.
export const weeklyProposalsRouter = router({
  get: authedProcedure
    .input(z.object({ weekStart }))
    .query(({ ctx, input }) => getWeeklyProposal(ctx.householdId, input.weekStart)),

  create: authedProcedure
    .input(z.object({ weekStart, recipeIds: z.array(z.uuid()).max(7) }))
    .mutation(async ({ ctx, input }) =>
      requireSuccess(await createWeeklyProposal({ ...input, householdId: ctx.householdId }))
    ),

  edit: authedProcedure
    .input(z.object({ weekStart, version, edit }))
    .mutation(async ({ ctx, input }) =>
      requireSuccess(await editWeeklyProposal({ ...input, householdId: ctx.householdId }))
    ),

  accept: authedProcedure
    .input(z.object({ weekStart, version }))
    .mutation(async ({ ctx, input }) =>
      requireSuccess(
        await acceptWeeklyProposal({ ...input, householdId: ctx.householdId, userId: ctx.user.id })
      )
    ),
});
