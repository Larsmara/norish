// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { recipeEntryNames } from "@norish/db/repositories/list-entries";
import { createRecipeWithRefs, deleteRecipesByIds } from "@norish/db/repositories/recipes";
import { addWeeklyMenuItem, listWeeklyMenu } from "@norish/db/repositories/weekly-menu";
import {
  acceptWeeklyProposal,
  clearAcceptedCandidateTags,
  createWeeklyProposal,
  editWeeklyProposal,
  getWeeklyProposal,
} from "@norish/db/repositories/weekly-proposals";
import { recipeFavorites, recipes, weeklyProposalItems } from "@norish/db/schema";

import {
  createTestRecipe,
  createTestUser,
  getTestDb,
  testHouseholdOf,
} from "../helpers/db-test-helpers";
import { RepositoryTestBase } from "../helpers/repository-test-base";

const testBase = new RepositoryTestBase("weekly_proposals");
const weekStart = "2026-12-07";
let userId: string;
let householdId: string;
let otherUserId: string;
let otherHouseholdId: string;
let recipeId: string;
let secondRecipeId: string;

beforeAll(async () => await testBase.setup());
afterAll(async () => await testBase.teardown());
beforeEach(async () => {
  const [user, recipe] = await testBase.beforeEachTest();

  userId = user.id;
  householdId = testHouseholdOf(userId);
  recipeId = recipe.id;
  secondRecipeId = (await createTestRecipe(userId, { name: "Second recipe" })).id;
  otherUserId = (await createTestUser({ name: "Other household" })).id;
  otherHouseholdId = testHouseholdOf(otherUserId);
});

const create = (recipeIds = [recipeId, secondRecipeId]) =>
  createWeeklyProposal({ householdId, weekStart, recipeIds });
const read = () => getWeeklyProposal(householdId, weekStart);
const accept = (version: number) =>
  acceptWeeklyProposal({ householdId, weekStart, version, userId });

async function selectRecipe(id: string, selected: boolean, saveRecipe = false) {
  const proposal = (await read())!;
  const item = proposal.items.find((candidate) => candidate.recipeId === id)!;

  return editWeeklyProposal({
    householdId,
    weekStart,
    version: proposal.version,
    edit: {
      kind: "update",
      itemId: item.id,
      selected,
      saveRecipe,
      targetServings: 3,
      planningNote: "Cook early in the week",
    },
  });
}

describe("weekly proposals", () => {
  it("grants cleanup authority to only the first concurrent acceptance", async () => {
    await create();
    const version = (await read())!.version;
    const results = await Promise.all([accept(version), accept(version)]);
    expect(results.every((result) => result.status === "ok")).toBe(true);
    expect(results.filter((result) => result.status === "ok" && result.newlyAccepted)).toHaveLength(
      1
    );
    expect(await accept(version)).not.toHaveProperty("newlyAccepted");
  });
  it("creates one proposal per week and deduplicates recipe IDs", async () => {
    const results = await Promise.all([create([recipeId, recipeId]), create([recipeId])]);

    expect(results.map((result) => result.status).sort()).toEqual(["conflict", "ok"]);
    expect((await read())?.items).toHaveLength(1);
    expect((await read())?.items[0]).toMatchObject({ selected: false, targetServings: 2 });
  });

  it("accepts selected dinners only; save-only recipes stay in the catalogue", async () => {
    await create();
    await selectRecipe(recipeId, true);
    await selectRecipe(secondRecipeId, false, true);
    const proposal = (await read())!;

    expect(await accept(proposal.version)).toMatchObject({
      status: "ok",
      proposal: { status: "accepted", acceptedBy: userId },
    });
    expect(await listWeeklyMenu(householdId, weekStart)).toMatchObject([
      { recipeId, targetServings: 3 },
    ]);
    expect(
      await getTestDb().select().from(recipes).where(eq(recipes.id, secondRecipeId))
    ).toHaveLength(1);
    expect(await accept(proposal.version)).toMatchObject({ status: "ok" });
    expect(await listWeeklyMenu(householdId, weekStart)).toHaveLength(1);
    expect(await create()).toMatchObject({ status: "conflict" });
    expect(await selectRecipe(recipeId, false)).toMatchObject({ status: "conflict" });
  });

  it("does not overwrite a manually planned dinner", async () => {
    await addWeeklyMenuItem({
      householdId,
      weekStart,
      recipeId,
      addedBy: userId,
      targetServings: 5,
    });
    await create([recipeId]);
    await selectRecipe(recipeId, true);
    await accept((await read())!.version);

    expect(await listWeeklyMenu(householdId, weekStart)).toMatchObject([
      { recipeId, targetServings: 5 },
    ]);
  });

  it("rejects stale edits and stale acceptance", async () => {
    await create();
    const proposal = (await read())!;

    await selectRecipe(recipeId, true);
    expect(await accept(proposal.version)).toMatchObject({ status: "conflict" });
    expect(
      await editWeeklyProposal({
        householdId,
        weekStart,
        version: proposal.version,
        edit: { kind: "remove", itemId: proposal.items[0]!.id },
      })
    ).toMatchObject({ status: "conflict" });
    expect(await listWeeklyMenu(householdId, weekStart)).toEqual([]);
  });

  it("isolates proposals from other households", async () => {
    await create();
    const proposal = (await read())!;

    expect(await getWeeklyProposal(otherHouseholdId, weekStart)).toBeNull();
    expect(
      await acceptWeeklyProposal({
        householdId: otherHouseholdId,
        weekStart,
        version: proposal.version,
        userId: otherUserId,
      })
    ).toMatchObject({ status: "notFound" });
    expect(
      await editWeeklyProposal({
        householdId: otherHouseholdId,
        weekStart,
        version: proposal.version,
        edit: { kind: "remove", itemId: proposal.items[0]!.id },
      })
    ).toMatchObject({ status: "notFound" });
  });

  it("preserves proposal history if the referenced recipe is deleted", async () => {
    await create([recipeId]);
    await selectRecipe(recipeId, true);
    await getTestDb().delete(recipes).where(eq(recipes.id, recipeId));
    const proposal = (await read())!;

    expect(proposal.items).toMatchObject([{ recipeId: null, selected: true }]);
    expect(await accept(proposal.version)).toMatchObject({ status: "unavailable" });
    expect(await listWeeklyMenu(householdId, weekStart)).toEqual([]);
  });
});

describe("proposal import provenance and cleanup", () => {
  const payload = {
    name: "Candidate",
    systemUsed: "metric" as const,
    recipeIngredients: [],
    ingredientResolutions: new Map(),
    tags: [],
    cuisines: [],
    categories: [],
    steps: [],
    images: [],
    videos: [],
  };

  async function importCandidate(proposalId: string, id = crypto.randomUUID()) {
    await createRecipeWithRefs(id, userId, payload, {}, undefined, "AI imported", {
      proposalId,
      householdId,
    });
    return id;
  }

  it("records only new inserts and retains late imports", async () => {
    await create([recipeId]);
    const proposal = (await read())!;
    const id = await importCandidate(proposal.id);
    await importCandidate(proposal.id, recipeId);
    await importCandidate(proposal.id, id);
    const items = await getTestDb()
      .select()
      .from(weeklyProposalItems)
      .where(eq(weeklyProposalItems.proposalId, proposal.id));
    expect(items).toHaveLength(2);
    expect(items.find((item) => item.recipeId === id)?.importedForProposal).toBe(true);
    expect(items.find((item) => item.recipeId === recipeId)?.importedForProposal).toBe(false);
    expect(await recipeEntryNames("tag", id)).toEqual(["AI imported", "Weekly candidate"]);
    expect((await read())?.version).toBe(proposal.version + 1);
    await accept((await read())!.version);
    const late = await importCandidate(proposal.id);
    expect(await recipeEntryNames("tag", late)).toEqual(["AI imported"]);
    expect((await read())?.items).toHaveLength(2);
  });

  it("deletes only rejected pristine imports and preserves proposal history", async () => {
    await create([recipeId]);
    const proposal = (await read())!;
    const rejected = await importCandidate(proposal.id);
    const selected = await importCandidate(proposal.id);
    const saved = await importCandidate(proposal.id);
    const edited = await importCandidate(proposal.id);
    const favorite = await importCandidate(proposal.id);
    const planned = await importCandidate(proposal.id);
    await selectRecipe(selected, true);
    await selectRecipe(saved, false, true);
    await getTestDb().update(recipes).set({ version: 2 }).where(eq(recipes.id, edited));
    await getTestDb().insert(recipeFavorites).values({ userId, recipeId: favorite });
    await addWeeklyMenuItem({ householdId, weekStart, recipeId: planned, addedBy: userId });
    await accept((await read())!.version);
    const ids = await clearAcceptedCandidateTags(householdId, proposal.id);
    expect(ids).toHaveLength(6);
    const result = await deleteRecipesByIds(
      [...ids, recipeId].map((id) => ({ id, version: 1 })),
      { householdId, proposalId: proposal.id }
    );
    expect(result.deletedIds).toEqual([rejected]);
    expect(result.staleIds.sort()).toEqual(
      [recipeId, selected, saved, edited, favorite, planned].sort()
    );
    expect(await recipeEntryNames("tag", selected)).toEqual(["AI imported"]);
    expect((await read())?.status).toBe("accepted");
    expect((await read())?.items).toHaveLength(7);
    expect((await read())?.items.some((item) => item.recipeId === null)).toBe(true);
  });

  const edit = async (
    change: { kind: "add"; recipeId: string } | { kind: "remove"; itemId: string }
  ) =>
    editWeeklyProposal({ householdId, weekStart, version: (await read())!.version, edit: change });
  const itemFor = async (id: string) => (await read())!.items.find((item) => item.recipeId === id);

  it("hides a removed import at once, and deletes its recipe only on acceptance", async () => {
    await create([recipeId]);
    const proposal = (await read())!;
    const imported = await importCandidate(proposal.id);
    const item = (await itemFor(imported))!;

    await selectRecipe(imported, true, true);
    await edit({ kind: "remove", itemId: item.id });

    expect((await read())!.items.map((row) => row.recipeId)).toEqual([recipeId]);
    expect(await getTestDb().select().from(recipes).where(eq(recipes.id, imported))).toHaveLength(
      1
    );

    await accept((await read())!.version);
    expect(await listWeeklyMenu(householdId, weekStart)).toEqual([]);
    const ids = await clearAcceptedCandidateTags(householdId, proposal.id);
    const cleanup = () =>
      deleteRecipesByIds(
        ids.map((id) => ({ id, version: 1 })),
        { householdId, proposalId: proposal.id }
      );

    expect((await cleanup()).deletedIds).toEqual([imported]);
    expect(await getTestDb().select().from(recipes).where(eq(recipes.id, imported))).toEqual([]);
    // Replaying it finds the recipe gone and deletes nothing else.
    expect((await cleanup()).staleIds).toEqual([]);
    expect(await getTestDb().select().from(recipes).where(eq(recipes.id, recipeId))).toHaveLength(
      1
    );
    expect((await read())!.items.map((row) => row.recipeId)).toEqual([recipeId]);
  });

  it("restores a re-added import with its provenance", async () => {
    await create([]);
    const proposal = (await read())!;
    const imported = await importCandidate(proposal.id);
    const item = (await itemFor(imported))!;

    await edit({ kind: "remove", itemId: item.id });
    await edit({ kind: "add", recipeId: imported });

    expect(await itemFor(imported)).toMatchObject({
      id: item.id,
      selected: false,
      saveRecipe: false,
    });
    const [row] = await getTestDb()
      .select()
      .from(weeklyProposalItems)
      .where(eq(weeklyProposalItems.id, item.id));

    expect(row).toMatchObject({ removed: false, importedForProposal: true });
  });

  it("does not let an edit select a removed candidate", async () => {
    await create([]);
    const imported = await importCandidate((await read())!.id);
    const item = (await itemFor(imported))!;
    const staleVersion = (await read())!.version;

    await edit({ kind: "remove", itemId: item.id });
    const select = (version: number) =>
      editWeeklyProposal({
        householdId,
        weekStart,
        version,
        edit: {
          kind: "update",
          itemId: item.id,
          selected: true,
          saveRecipe: true,
          targetServings: 2,
          planningNote: null,
        },
      });

    expect(await select(staleVersion)).toMatchObject({ status: "conflict" });
    expect(await select((await read())!.version)).toMatchObject({ status: "notFound" });
  });
});
