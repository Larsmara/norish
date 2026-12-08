import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type { ProposalOutcome } from "@norish/db/repositories/weekly-proposals";
import { deleteRecipesByIds, RecipeImportInputSchema } from "@norish/db";
import {
  acceptWeeklyProposal,
  clearAcceptedCandidateTags,
  createWeeklyProposal,
  editWeeklyProposal,
  getWeeklyProposal,
} from "@norish/db/repositories/weekly-proposals";
import { trpcLogger as log } from "@norish/shared-server/logger";
import { deleteRecipeImagesDir } from "@norish/shared-server/media/storage";
import { acrossShares, policyAudience } from "@norish/shared-server/realtime/audience";
import { announceListsChanged } from "@norish/shared-server/realtime/list-changes";
import { recipes } from "@norish/shared-server/realtime/recipes";

import { authedProcedure } from "../../middleware";
import { router } from "../../trpc";
import { recipeAccess } from "../recipes/helpers";
import { enqueueRecipeUrl } from "../recipes/recipes";
import { previewWeeklyGroceries, reconcileWeeklyGroceriesData } from "./weekly-groceries";

const weekStart = z.iso
  .date()
  .refine(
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
  groceryPreview: authedProcedure
    .input(z.object({ weekStart }))
    .query(({ ctx, input }) => previewWeeklyGroceries(ctx, input.weekStart)),
  groceryApply: authedProcedure
    .input(
      z.object({
        weekStart,
        token: z.string().length(64),
        excluded: z.array(z.string()).max(10000),
      })
    )
    .mutation(({ ctx, input }) =>
      reconcileWeeklyGroceriesData(ctx, input.weekStart, input.token, input.excluded)
    ),
  get: authedProcedure
    .input(z.object({ weekStart }))
    .query(({ ctx, input }) => getWeeklyProposal(ctx.householdId, input.weekStart)),

  create: authedProcedure
    .input(z.object({ weekStart, recipeIds: z.array(z.uuid()).max(7) }))
    .mutation(async ({ ctx, input }) =>
      requireSuccess(await createWeeklyProposal({ ...input, householdId: ctx.householdId }))
    ),

  importRecipe: authedProcedure
    .input(RecipeImportInputSchema.extend({ weekStart }))
    .mutation(async ({ ctx, input }) => {
      const proposal = await getWeeklyProposal(ctx.householdId, input.weekStart);

      if (!proposal || proposal.status !== "proposed") {
        throw new TRPCError({ code: "CONFLICT", message: "An open proposal is required" });
      }

      const result = await enqueueRecipeUrl(ctx, {
        url: input.url,
        origin: "ai",
        proposalId: proposal.id,
      });

      // Existing recipes are ordinary references, never newly imported candidates.
      // The caller adds them using edit after verifying the returned recipe.
      return result;
    }),

  edit: authedProcedure
    .input(z.object({ weekStart, version, edit }))
    .mutation(async ({ ctx, input }) =>
      requireSuccess(await editWeeklyProposal({ ...input, householdId: ctx.householdId }))
    ),

  accept: authedProcedure
    .input(z.object({ weekStart, version }))
    .mutation(async ({ ctx, input }) => {
      const outcome = await acceptWeeklyProposal({
        ...input,
        householdId: ctx.householdId,
        userId: ctx.user.id,
      });
      const proposal = requireSuccess(outcome);
      // A replay must never reconsider a candidate previously retained for safety.
      if (outcome.status !== "ok" || !outcome.newlyAccepted)
        return { ...proposal, cleanupFailed: false };
      let cleanupFailed = false;
      try {
        const ids = await clearAcceptedCandidateTags(ctx.householdId, proposal.id);
        const access = await recipeAccess(ctx, ids, "delete");
        const result = await deleteRecipesByIds(
          ids.filter((id) => access.get(id) === true).map((id) => ({ id, version: 1 })),
          { householdId: ctx.householdId, proposalId: proposal.id }
        );
        await Promise.all(result.deletedIds.map((id) => deleteRecipeImagesDir(id)));
        if (result.deletedIds.length) {
          void recipes.publish(
            "deleted",
            { ids: result.deletedIds },
            await acrossShares(await policyAudience(ctx.householdId))
          );
        }
        if (ids.length) await announceListsChanged(ctx.householdId);
      } catch (err) {
        cleanupFailed = true;
        log.error(
          { err, proposalId: proposal.id },
          "Accepted weekly proposal; candidate cleanup failed"
        );
      }
      return { ...proposal, cleanupFailed };
    }),
});
