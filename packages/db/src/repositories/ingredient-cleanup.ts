import type { SQL } from "drizzle-orm";
import { and, asc, eq, inArray, isNull, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { Db, DbTransaction } from "@norish/db/drizzle";
import type { LineJoin } from "@norish/shared/lib/line-foods";
import { db } from "@norish/db/drizzle";
import {
  groceries,
  ingredientAliases,
  ingredients,
  recipeIngredientFoods,
  recipeIngredients,
  recipes,
  recurringGroceries,
} from "@norish/db/schema";

import { isAnyOf } from "./array-params";
import { lockRecipeHouseholdsTx } from "./household-rows";
import { inCatalogue } from "./household-scope";
import {
  findGroceryRows,
  ingredientIsListed,
  nameIsFree,
  rowsNaming,
} from "./ingredient-catalogue";
import { writeRecipeLineFoodsTx } from "./ingredients";

/**
 * The first-start cleanup's reads and writes (ADR-0037): spellings cleaned in place, and the rows
 * a removed spelling or a deleted food named pointed at what their own text resolves to.
 */

/** One spelling as the cleanup reads it, with the household it is read in (the seed's: null). */
export interface CleanupSpelling {
  id: string;
  householdId: string | null;
  text: string;
  fold: string;
  seeded: boolean;
  ingredientId: string;
  /** Its food is an own one whose parent no person chose: the cleanup may merge it away. */
  cleanable: boolean;
}

/** Every spelling, oldest first, so the oldest of several with one clean name keeps it. */
export async function listSpellingsForCleanup(): Promise<CleanupSpelling[]> {
  return await db
    .select({
      id: ingredientAliases.id,
      householdId: ingredientAliases.householdId,
      text: ingredientAliases.text,
      fold: ingredientAliases.fold,
      seeded: ingredientAliases.seeded,
      ingredientId: ingredientAliases.ingredientId,
      cleanable: and(isNull(ingredients.offId), eq(ingredients.parentChosen, false))!.mapWith(
        Boolean
      ),
    })
    .from(ingredientAliases)
    .innerJoin(ingredients, eq(ingredients.id, ingredientAliases.ingredientId))
    .orderBy(asc(ingredientAliases.createdAt), asc(ingredientAliases.id));
}

/**
 * Give a spelling another text and fold, where its household's catalogue (the seed's, for a seeded
 * spelling) has no other spelling of the fold: an automatic rewrite never shadows the seed's.
 */
export async function rewriteSpelling(
  id: string,
  { text, fold }: { text: string; fold: string }
): Promise<boolean> {
  const self = alias(ingredientAliases, "self");
  const others = db
    .select({ id: ingredientAliases.id })
    .from(ingredientAliases)
    .innerJoin(self, eq(self.id, id))
    .where(
      and(
        eq(ingredientAliases.fold, fold),
        ne(ingredientAliases.id, id),
        inCatalogue(ingredientAliases.householdId, self.householdId)
      )
    );
  const rewritten = await db
    .update(ingredientAliases)
    .set({ text, fold, version: sql`${ingredientAliases.version} + 1`, updatedAt: new Date() })
    .where(and(eq(ingredientAliases.id, id), notExists(others)))
    .returning({ id: ingredientAliases.id });

  return rewritten.length > 0;
}

/** A row a spelling named, with its own text and the household it is read in. */
export interface NamingRow {
  id: string;
  name: string | null;
  householdId: string;
}

/** The rows that name something: the recipe lines, Groceries and recurring groceries. */
export interface NamingRows {
  lines: Array<NamingRow & { amount: string | null }>;
  groceries: NamingRow[];
  recurring: NamingRow[];
}

/** The recipe lines, Groceries and recurring groceries naming any of these spellings. */
export async function findRowsNamingSpellings(
  tx: DbTransaction,
  aliasIds: readonly string[]
): Promise<NamingRows> {
  if (aliasIds.length === 0) return { lines: [], groceries: [], recurring: [] };

  return await findNamingRows(tx, {
    lineFoods: inArray(recipeIngredientFoods.ingredientAliasId, [...aliasIds]),
    groceries: inArray(groceries.ingredientAliasId, [...aliasIds]),
    recurringGroceries: inArray(recurringGroceries.ingredientAliasId, [...aliasIds]),
  });
}

/** The recipe lines, Groceries and recurring groceries naming a food (`rowsNaming`). */
export async function findRowsNamingFood(
  tx: DbTransaction,
  ingredientId: string
): Promise<NamingRows> {
  return await findNamingRows(tx, rowsNaming(ingredientId));
}

async function findNamingRows(
  tx: DbTransaction,
  where: {
    lineFoods: SQL | undefined;
    groceries: SQL | undefined;
    recurringGroceries: SQL | undefined;
  }
): Promise<NamingRows> {
  const lines = await findLines(tx, where.lineFoods);
  const named = await findGroceryRows(tx, {
    groceries: where.groceries,
    recurring: where.recurringGroceries,
  });

  return { lines, ...named };
}

/** The household each line's recipe is in now, read again after a move may have taken it. */
export async function findLineHouseholds(lineIds: readonly string[]): Promise<Map<string, string>> {
  if (lineIds.length === 0) return new Map();
  const rows = await db
    .select({ id: recipeIngredients.id, householdId: recipes.householdId })
    .from(recipeIngredients)
    .innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
    .where(isAnyOf(recipeIngredients.id, lineIds, "uuid"));

  return new Map(rows.map((row) => [row.id, row.householdId]));
}

/** Every recipe line naming a food, so the cleanup can read each line's own text again. */
export async function findLinesNamingAFood(): Promise<NamingRows["lines"]> {
  return await findLines(db, undefined);
}

async function findLines(tx: Db, lineFoods: SQL | undefined): Promise<NamingRows["lines"]> {
  return await tx
    .selectDistinct({
      id: recipeIngredients.id,
      name: recipeIngredients.name,
      amount: recipeIngredients.amount,
      householdId: recipes.householdId,
    })
    .from(recipeIngredientFoods)
    .innerJoin(
      recipeIngredients,
      eq(recipeIngredients.id, recipeIngredientFoods.recipeIngredientId)
    )
    .innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
    .where(lineFoods);
}

/** A recipe line's text and the spellings it is stored under, in order. */
export interface StoredLine {
  id: string;
  name: string | null;
  amount: string | null;
  householdId: string;
  aliasIds: string[];
  joined: LineJoin | null;
}

/**
 * These recipe lines as stored, their households, recipes and rows held until the commit, so a
 * repair writes over what it compared. A line that is gone is left out.
 */
export async function lockStoredLinesTx(
  tx: DbTransaction,
  lineIds: readonly string[]
): Promise<StoredLine[]> {
  if (lineIds.length === 0) return [];
  await lockRecipeHouseholdsTx(tx, { lineIds });
  const lines = await tx
    .select({
      id: recipeIngredients.id,
      name: recipeIngredients.name,
      amount: recipeIngredients.amount,
      householdId: recipes.householdId,
      joined: recipeIngredients.joined,
    })
    .from(recipeIngredients)
    .innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
    .where(isAnyOf(recipeIngredients.id, lineIds, "uuid"))
    .orderBy(recipes.id, recipeIngredients.id)
    .for("update");
  const foods = await tx
    .select({
      lineId: recipeIngredientFoods.recipeIngredientId,
      aliasId: recipeIngredientFoods.ingredientAliasId,
    })
    .from(recipeIngredientFoods)
    .where(isAnyOf(recipeIngredientFoods.recipeIngredientId, lineIds, "uuid"))
    .orderBy(asc(recipeIngredientFoods.position));

  return lines.map((line) => ({
    ...line,
    aliasIds: foods.filter((food) => food.lineId === line.id).map((food) => food.aliasId),
  }));
}

/**
 * The food each of these spellings means now, the spellings held until the commit: a merge or an
 * unmerge moves a spelling to another food under the same id. A spelling that is gone is left out.
 */
export async function lockAliasFoodsTx(
  tx: DbTransaction,
  aliasIds: readonly string[]
): Promise<Map<string, string>> {
  if (aliasIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: ingredientAliases.id, ingredientId: ingredientAliases.ingredientId })
    .from(ingredientAliases)
    .where(isAnyOf(ingredientAliases.id, aliasIds, "uuid"))
    .orderBy(ingredientAliases.id)
    .for("share");

  return new Map(rows.map((row) => [row.id, row.ingredientId]));
}

/** Point recipe lines at the foods their text resolved to, over the ones they had. */
export async function repointLines(
  tx: DbTransaction,
  lines: ReadonlyArray<{ id: string; aliasIds: readonly string[]; joined: LineJoin | null }>
): Promise<void> {
  await writeRecipeLineFoodsTx(tx, lines);
  for (const line of lines) {
    await tx
      .update(recipeIngredients)
      .set({ joined: line.joined, version: sql`${recipeIngredients.version} + 1` })
      .where(eq(recipeIngredients.id, line.id));
  }
}

/** Every household's listed own Ingredients (a recipe line names it), oldest first. */
export async function listOwnFoods(): Promise<
  Array<{ id: string; name: string; householdId: string }>
> {
  const rows = await db
    .select({ id: ingredients.id, name: ingredients.name, householdId: ingredients.householdId })
    .from(ingredients)
    .where(and(isNull(ingredients.offId), ingredientIsListed()))
    .orderBy(asc(ingredients.createdAt), asc(ingredients.id));

  return rows.flatMap(({ householdId, ...food }) =>
    householdId ? [{ ...food, householdId }] : []
  );
}

/** Rename an own food to the clean name its name reduces to, unless a person named it or the name is taken. */
export async function renameFood(id: string, name: string): Promise<boolean> {
  const renamed = await db
    .update(ingredients)
    .set({ name, version: sql`${ingredients.version} + 1` })
    .where(and(eq(ingredients.id, id), eq(ingredients.nameChosen, false), nameIsFree(id, name)))
    .returning({ id: ingredients.id });

  return renamed.length > 0;
}
