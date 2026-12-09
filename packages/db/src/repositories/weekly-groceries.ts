import { createHash } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";

import type { DbTransaction } from "@norish/db/drizzle";
import type { GroceryInsertDto } from "@norish/shared/contracts/dto/groceries";
import type { WeeklyRequirement } from "@norish/shared/lib/weekly-grocery-reconciliation";
import { db } from "@norish/db/drizzle";
import {
  groceries,
  ingredientAliases,
  recipeIngredientFoods,
  recipeIngredients,
  recipes,
  weeklyGroceryContributions,
  weeklyMenuItems,
  weeklyProposals,
} from "@norish/db/schema";
import { linkedRecipeIds } from "@norish/shared/lib/recipe-links";
import { reconcileWeeklyGroceries } from "@norish/shared/lib/weekly-grocery-reconciliation";

import { deleteGroceriesAt } from "./archived-groceries";
import { createGroceries, lockGroceryList, updateGroceries } from "./groceries";
import { lockHousehold } from "./planned-items";
import { buildPolicyCondition } from "./recipes";
import { findBestIngredientStorePreference } from "./stores";

export type PreparedRequirement = WeeklyRequirement & {
  recipeIngredientId: string;
  ingredientId: string | null;
  ingredientAliasId: string | null;
  pantry: boolean;
};

export type WeekScope = { householdId: string; weekStart: string };

export async function readWeeklyGrocerySource(scope: WeekScope, tx: DbTransaction) {
  const [proposal] = await tx
    .select()
    .from(weeklyProposals)
    .where(
      and(
        eq(weeklyProposals.householdId, scope.householdId),
        eq(weeklyProposals.weekStart, scope.weekStart)
      )
    );
  if (proposal?.status !== "accepted") return null;
  const menu = await tx
    .select()
    .from(weeklyMenuItems)
    .where(
      and(
        eq(weeklyMenuItems.householdId, scope.householdId),
        eq(weeklyMenuItems.weekStart, scope.weekStart)
      )
    )
    .orderBy(asc(weeklyMenuItems.id));
  const ids = [...new Set(menu.map((row) => row.recipeId))];
  const policy = await buildPolicyCondition(
    { householdId: scope.householdId },
    recipes.householdId,
    "use",
    tx
  );
  let recipeRows = ids.length
    ? await tx
        .select()
        .from(recipes)
        .where(and(inArray(recipes.id, ids), policy))
        .orderBy(asc(recipes.id))
    : [];
  if (recipeRows.length !== ids.length) return null;
  let lines = ids.length
    ? await tx
        .select()
        .from(recipeIngredients)
        .where(inArray(recipeIngredients.recipeId, ids))
        .orderBy(asc(recipeIngredients.id))
    : [];
  const linked = linkedRecipeIds(
    recipeRows.flatMap((recipe) => {
      const own = lines.filter((line) => line.recipeId === recipe.id);
      const selected = own.filter((line) => line.systemUsed === recipe.systemUsed);
      return (
        selected.length ? selected : own.filter((line) => line.systemUsed === own[0]?.systemUsed)
      ).map((line) => line.name);
    })
  ).filter((id) => !ids.includes(id));
  if (linked.length) {
    const extra = await tx
      .select()
      .from(recipes)
      .where(and(inArray(recipes.id, linked), policy))
      .orderBy(asc(recipes.id));
    if (extra.length !== linked.length) return null;
    recipeRows = [...recipeRows, ...extra];
    lines = [
      ...lines,
      ...(await tx
        .select()
        .from(recipeIngredients)
        .where(inArray(recipeIngredients.recipeId, linked))
        .orderBy(asc(recipeIngredients.id))),
    ];
  }
  const foods = lines.length
    ? await tx
        .select({
          lineId: recipeIngredientFoods.recipeIngredientId,
          position: recipeIngredientFoods.position,
          ingredientId: ingredientAliases.ingredientId,
          aliasId: ingredientAliases.id,
          name: ingredientAliases.text,
        })
        .from(recipeIngredientFoods)
        .innerJoin(
          ingredientAliases,
          eq(ingredientAliases.id, recipeIngredientFoods.ingredientAliasId)
        )
        .where(
          inArray(
            recipeIngredientFoods.recipeIngredientId,
            lines.map((line) => line.id)
          )
        )
        .orderBy(asc(recipeIngredientFoods.recipeIngredientId), asc(recipeIngredientFoods.position))
    : [];
  return { menu, recipes: recipeRows, lines, foods };
}

export function sourceToken(
  source: NonNullable<Awaited<ReturnType<typeof readWeeklyGrocerySource>>>
) {
  return createHash("sha256").update(JSON.stringify(source)).digest("hex");
}

const contributionScope = (scope: WeekScope) =>
  and(
    eq(weeklyGroceryContributions.householdId, scope.householdId),
    eq(weeklyGroceryContributions.weekStart, scope.weekStart)
  );

/** Ordinary recipe adds must not accumulate into a generated contribution. */
export async function weeklyGroceryIds(
  householdId: string,
  tx: DbTransaction
): Promise<Set<string>> {
  const rows = await tx
    .select({ id: weeklyGroceryContributions.groceryId })
    .from(weeklyGroceryContributions)
    .where(eq(weeklyGroceryContributions.householdId, householdId));
  return new Set(rows.flatMap((row) => (row.id ? [row.id] : [])));
}

export async function weeklyGroceryPlan(
  scope: WeekScope,
  desired: PreparedRequirement[],
  tx: DbTransaction
) {
  const stored = await tx
    .select()
    .from(weeklyGroceryContributions)
    .where(contributionScope(scope))
    .orderBy(asc(weeklyGroceryContributions.key));
  const ids = stored.flatMap((row) => (row.groceryId ? [row.groceryId] : []));
  const current = ids.length
    ? await tx
        .select()
        .from(groceries)
        .where(and(eq(groceries.householdId, scope.householdId), inArray(groceries.id, ids)))
        .orderBy(asc(groceries.id))
        .for("update")
    : [];
  const applied = stored.map((row) => ({
    requirement: {
      key: row.key,
      name: row.name,
      unit: row.unit,
      amount: row.amount === null ? null : Number(row.amount),
    },
    groceryId: row.groceryId,
    version: row.version,
  }));
  const changes = reconcileWeeklyGroceries(desired, applied, current);
  const token = createHash("sha256")
    .update(
      JSON.stringify({
        desired,
        applied,
        current: current.map(({ id, version, isDone }) => ({ id, version, isDone })),
      })
    )
    .digest("hex");
  return { changes, token };
}

export async function withWeeklyGroceryLock<T>(
  scope: WeekScope,
  work: (tx: DbTransaction) => Promise<T>
) {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, scope.householdId);
    await lockGroceryList(tx, scope.householdId);
    return work(tx);
  });
}

export async function applyWeeklyGroceryPlan(
  scope: WeekScope,
  userId: string,
  desired: PreparedRequirement[],
  token: string,
  excluded: string[],
  tx: DbTransaction
) {
  const plan = await weeklyGroceryPlan(scope, desired, tx);
  if (plan.token !== token) return null;
  const byKey = new Map(desired.map((row) => [row.key, row]));
  const skipped = new Set(excluded);
  const additions: { id: string; groceries: GroceryInsertDto }[] = [];
  const pending: { requirement: PreparedRequirement; id: string | null }[] = [];
  const updated: Awaited<ReturnType<typeof updateGroceries>> = [];
  const deletedIds: string[] = [];
  async function record(
    requirement: WeeklyRequirement,
    groceryId: string | null,
    version: number | null
  ) {
    const values = {
      ...scope,
      key: requirement.key,
      name: requirement.name,
      unit: requirement.unit,
      amount: requirement.amount === null ? null : String(requirement.amount),
      groceryId,
      version,
    };
    await tx
      .insert(weeklyGroceryContributions)
      .values(values)
      .onConflictDoUpdate({
        target: [
          weeklyGroceryContributions.householdId,
          weeklyGroceryContributions.weekStart,
          weeklyGroceryContributions.key,
        ],
        set: values,
      });
  }
  for (const change of plan.changes) {
    if (change.kind === "add") {
      const requirement = byKey.get(change.next.key)!;
      const id = skipped.has(requirement.key) && requirement.pantry ? null : crypto.randomUUID();
      pending.push({ requirement, id });
      const store =
        id && requirement.ingredientId
          ? await findBestIngredientStorePreference(
              scope.householdId,
              { id: requirement.ingredientId, name: requirement.name },
              tx
            )
          : null;
      if (id)
        additions.push({
          id,
          groceries: {
            householdId: scope.householdId,
            userId,
            name: requirement.name,
            amount: requirement.amount,
            unit: requirement.unit,
            ingredientId: requirement.ingredientId,
            ingredientAliasId: requirement.ingredientAliasId,
            recipeIngredientId: requirement.recipeIngredientId,
            recurringGroceryId: null,
            isDone: false,
            sortOrder: 0,
            storeId: store?.preference.storeId ?? null,
          },
        });
    } else if (change.kind === "update") {
      const requirement = byKey.get(change.next.key)!;
      const [row] = await updateGroceries(
        [
          {
            id: change.previous.groceryId!,
            version: change.previous.version!,
            name: requirement.name,
            amount: requirement.amount,
            unit: requirement.unit,
            ingredientId: requirement.ingredientId,
            ingredientAliasId: requirement.ingredientAliasId,
          },
        ],
        scope.householdId,
        tx
      );
      if (!row) throw new Error("Weekly grocery changed during reconciliation");
      updated.push(row);
      await record(requirement, row.id, row.version);
    } else if (change.kind === "remove") {
      const result = await deleteGroceriesAt(
        tx,
        scope.householdId,
        [{ id: change.previous.groceryId!, version: change.previous.version! }],
        { remember: false }
      );
      if (result.staleIds.length) throw new Error("Weekly grocery changed during reconciliation");
      deletedIds.push(...result.deletedIds);
      await tx
        .delete(weeklyGroceryContributions)
        .where(
          and(
            contributionScope(scope),
            eq(weeklyGroceryContributions.key, change.previous.requirement.key)
          )
        );
    }
    // Protected changes stay visible until the household resolves them manually.
  }
  const made = await createGroceries(additions, scope.householdId, tx);
  const created = new Map(made.created.map((row) => [row.id, row]));
  for (const { requirement, id } of pending) {
    await record(requirement, id, id ? created.get(id)!.version : null);
  }
  const finalUpdates = new Map([...updated, ...made.shifted].map((row) => [row.id, row]));
  return { created: made.created, updated: [...finalUpdates.values()], deletedIds };
}
