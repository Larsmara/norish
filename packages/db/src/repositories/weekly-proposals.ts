import { and, asc, eq, inArray, sql } from "drizzle-orm";

import type { DbTransaction } from "@norish/db/drizzle";
import { db } from "@norish/db/drizzle";
import {
  recipes,
  recipeTags,
  tags,
  weeklyMenuItems,
  weeklyProposalItems,
  weeklyProposals,
} from "@norish/db/schema";
import { entryFold } from "@norish/shared/lib/fold-name";

import { lockHousehold } from "./planned-items";
import { PRIMARY_IMAGE_SQL } from "./recipe-primary-image";
import { buildPolicyCondition } from "./recipes";

type Proposal = typeof weeklyProposals.$inferSelect;

export type ProposalOutcome =
  | { status: "notFound" | "conflict" | "unavailable" }
  | { status: "ok"; proposal: Proposal; newlyAccepted?: boolean };

const scope = (householdId: string, weekStart: string) =>
  and(eq(weeklyProposals.householdId, householdId), eq(weeklyProposals.weekStart, weekStart));

async function current(tx: DbTransaction, householdId: string, weekStart: string) {
  const [proposal] = await tx.select().from(weeklyProposals).where(scope(householdId, weekStart));

  return proposal ?? null;
}

async function bump(tx: DbTransaction, proposal: Proposal) {
  const [updated] = await tx
    .update(weeklyProposals)
    .set({ version: sql`${weeklyProposals.version} + 1`, updatedAt: new Date() })
    .where(eq(weeklyProposals.id, proposal.id))
    .returning();

  return updated!;
}

async function usable(tx: DbTransaction, householdId: string, ids: string[]) {
  if (!ids.length) return true;
  const condition = await buildPolicyCondition({ householdId }, recipes.householdId, "use", tx);
  const rows = await tx
    .select({ id: recipes.id })
    .from(recipes)
    .where(and(inArray(recipes.id, ids), condition));

  return rows.length === new Set(ids).size;
}

export async function getWeeklyProposal(householdId: string, weekStart: string) {
  const [proposal] = await db.select().from(weeklyProposals).where(scope(householdId, weekStart));

  if (!proposal) return null;
  const view = await buildPolicyCondition({ householdId }, recipes.householdId, "view");
  const items = await db
    .select({
      id: weeklyProposalItems.id,
      recipeId: recipes.id,
      recipeName: recipes.name,
      recipeImage: PRIMARY_IMAGE_SQL,
      selected: weeklyProposalItems.selected,
      saveRecipe: weeklyProposalItems.saveRecipe,
      targetServings: weeklyProposalItems.targetServings,
      planningNote: weeklyProposalItems.planningNote,
    })
    .from(weeklyProposalItems)
    .leftJoin(recipes, and(eq(recipes.id, weeklyProposalItems.recipeId), view))
    .where(
      and(eq(weeklyProposalItems.proposalId, proposal.id), eq(weeklyProposalItems.removed, false))
    )
    .orderBy(asc(weeklyProposalItems.createdAt), asc(weeklyProposalItems.id));

  return { ...proposal, items };
}

/** Create once. An existing proposal, accepted or not, is never replaced. */
export async function createWeeklyProposal(input: {
  householdId: string;
  weekStart: string;
  recipeIds: string[];
}): Promise<ProposalOutcome> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, input.householdId);
    if (await current(tx, input.householdId, input.weekStart)) return { status: "conflict" };
    const ids = [...new Set(input.recipeIds)];

    if (!(await usable(tx, input.householdId, ids))) return { status: "unavailable" };
    const [proposal] = await tx
      .insert(weeklyProposals)
      .values({ householdId: input.householdId, weekStart: input.weekStart })
      .returning();

    if (ids.length) {
      await tx
        .insert(weeklyProposalItems)
        .values(ids.map((recipeId) => ({ proposalId: proposal!.id, recipeId })));
    }

    return { status: "ok", proposal: proposal! };
  });
}

export type ProposalEdit =
  | { kind: "add"; recipeId: string }
  | { kind: "remove"; itemId: string }
  | {
      kind: "update";
      itemId: string;
      selected: boolean;
      saveRecipe: boolean;
      targetServings: number;
      planningNote: string | null;
    };

/** Version protects the entire shared proposal, including its membership. */
export async function editWeeklyProposal(input: {
  householdId: string;
  weekStart: string;
  version: number;
  edit: ProposalEdit;
}): Promise<ProposalOutcome> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, input.householdId);
    const proposal = await current(tx, input.householdId, input.weekStart);

    if (!proposal) return { status: "notFound" };
    if (proposal.status !== "proposed" || proposal.version !== input.version)
      return { status: "conflict" };

    const edit = input.edit;

    if (edit.kind === "add") {
      if (!(await usable(tx, input.householdId, [edit.recipeId]))) return { status: "unavailable" };
      await tx
        .insert(weeklyProposalItems)
        .values({ proposalId: proposal.id, recipeId: edit.recipeId })
        // A removed import comes back as the same item, so it keeps its provenance.
        .onConflictDoUpdate({
          target: [weeklyProposalItems.proposalId, weeklyProposalItems.recipeId],
          set: {
            removed: false,
            version: sql`${weeklyProposalItems.version} + 1`,
            updatedAt: new Date(),
          },
          setWhere: eq(weeklyProposalItems.removed, true),
        });
    } else {
      const condition = and(
        eq(weeklyProposalItems.proposalId, proposal.id),
        eq(weeklyProposalItems.id, edit.itemId)
      );
      const [item] = await tx
        .select()
        .from(weeklyProposalItems)
        .where(and(condition, eq(weeklyProposalItems.removed, false)));

      if (!item) return { status: "notFound" };
      if (edit.kind === "remove") {
        // Keep proposal-created imports recorded for eventual conservative cleanup.
        if (item.importedForProposal) {
          await tx
            .update(weeklyProposalItems)
            .set({
              removed: true,
              selected: false,
              saveRecipe: false,
              version: sql`${weeklyProposalItems.version} + 1`,
              updatedAt: new Date(),
            })
            .where(condition);
        } else {
          await tx.delete(weeklyProposalItems).where(condition);
        }
      } else {
        if (
          (edit.selected || edit.saveRecipe) &&
          (!item.recipeId || !(await usable(tx, input.householdId, [item.recipeId])))
        )
          return { status: "unavailable" };
        await tx
          .update(weeklyProposalItems)
          .set({
            selected: edit.selected,
            saveRecipe: edit.saveRecipe,
            targetServings: edit.targetServings,
            planningNote: edit.planningNote,
            version: sql`${weeklyProposalItems.version} + 1`,
            updatedAt: new Date(),
          })
          .where(condition);
      }
    }

    return { status: "ok", proposal: await bump(tx, proposal) };
  });
}

/** Accept once, without changing an already existing dinner or any recipe yield. */
export async function acceptWeeklyProposal(input: {
  householdId: string;
  weekStart: string;
  version: number;
  userId: string;
}): Promise<ProposalOutcome> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, input.householdId);
    const proposal = await current(tx, input.householdId, input.weekStart);

    if (!proposal) return { status: "notFound" };
    if (proposal.status === "accepted") return { status: "ok", proposal };
    if (proposal.version !== input.version) return { status: "conflict" };
    const items = await tx
      .select()
      .from(weeklyProposalItems)
      .where(eq(weeklyProposalItems.proposalId, proposal.id));
    const retained = items.filter((item) => item.selected || item.saveRecipe);
    const ids = retained.flatMap((item) => item.recipeId ?? []);

    if (ids.length !== retained.length || !(await usable(tx, input.householdId, ids)))
      return { status: "unavailable" };

    for (const item of items) {
      if (!item.selected || !item.recipeId) continue;
      await tx
        .insert(weeklyMenuItems)
        .values({
          householdId: input.householdId,
          weekStart: input.weekStart,
          recipeId: item.recipeId,
          addedBy: input.userId,
          targetServings: item.targetServings,
        })
        .onConflictDoNothing();
    }

    const [accepted] = await tx
      .update(weeklyProposals)
      .set({
        status: "accepted",
        acceptedAt: new Date(),
        acceptedBy: input.userId,
        version: sql`${weeklyProposals.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(weeklyProposals.id, proposal.id))
      .returning();

    return { status: "ok", proposal: accepted!, newlyAccepted: true };
  });
}

/** Remove the presentation tag only from recipes actually created for this accepted proposal. */
export async function clearAcceptedCandidateTags(householdId: string, proposalId: string) {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, householdId);
    const candidates = await tx
      .select({ id: recipes.id })
      .from(weeklyProposalItems)
      .innerJoin(weeklyProposals, eq(weeklyProposals.id, weeklyProposalItems.proposalId))
      .innerJoin(recipes, eq(recipes.id, weeklyProposalItems.recipeId))
      .where(
        and(
          eq(weeklyProposals.id, proposalId),
          eq(weeklyProposals.householdId, householdId),
          eq(weeklyProposals.status, "accepted"),
          eq(weeklyProposalItems.importedForProposal, true),
          eq(recipes.householdId, householdId)
        )
      );
    const ids = candidates.map((row) => row.id);
    if (!ids.length) return [];
    await tx.delete(recipeTags).where(
      and(
        inArray(recipeTags.recipeId, ids),
        inArray(
          recipeTags.tagId,
          tx
            .select({ id: tags.id })
            .from(tags)
            .where(eq(tags.nameFold, entryFold("Weekly candidate")))
        )
      )
    );
    return ids;
  });
}
