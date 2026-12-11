import { TRPCError } from "@trpc/server";

import type { PreparedRequirement, WeekScope } from "@norish/db/repositories/weekly-groceries";
import { listPantryIngredientsByHousehold } from "@norish/db/repositories/pantry";
import {
  applyWeeklyGroceryPlan,
  readWeeklyGrocerySource,
  readWeeklyPreviewContext,
  sourceToken,
  weeklyGroceryPlan,
  withWeeklyGroceryLock,
} from "@norish/db/repositories/weekly-groceries";
import { getUnits } from "@norish/shared-server/config/server-config-loader";
import { resolveGroceryNames } from "@norish/shared-server/ingredients/groceries";
import { lineReadingsOf } from "@norish/shared-server/ingredients/line-readings";
import { writeResolved } from "@norish/shared-server/ingredients/resolver";
import { groceries } from "@norish/shared-server/realtime/groceries";
import { storedUnit } from "@norish/shared/lib/ingredient-line";
import { lineNamesNoFood } from "@norish/shared/lib/ingredient-text";
import { foodsToBuy, linesAsRead } from "@norish/shared/lib/line-foods";
import { pantryIngredientFor } from "@norish/shared/lib/pantry";
import { linkedRecipeIds } from "@norish/shared/lib/recipe-links";
import { scaleIngredients } from "@norish/shared/lib/scale-ingredients";
import { isTapWater } from "@norish/shared/lib/tap-water";

import { afterCommit } from "../../after-commit";
import { noticeGroceries } from "../stores/pricing";

type Actor = { householdId: string; user: { id: string } };
const conflict = () =>
  new TRPCError({ code: "CONFLICT", message: "Weekly groceries changed. Refresh the preview." });

async function prepare(scope: WeekScope) {
  const source = await withWeeklyGroceryLock(scope, (tx) => readWeeklyGrocerySource(scope, tx));
  if (!source) throw conflict();
  const [readings, pantry, units] = await Promise.all([
    lineReadingsOf(scope.householdId, { of: "lines", ids: source.lines.map((line) => line.id) }),
    listPantryIngredientsByHousehold(scope.householdId),
    getUnits(),
  ]);
  const select = (recipeId: string, preferred: string) => {
    const lines = source.lines.filter((line) => line.recipeId === recipeId);
    const recipe = source.recipes.find((row) => row.id === recipeId);
    for (const system of [preferred, recipe?.systemUsed, lines[0]?.systemUsed]) {
      const matches = lines.filter((line) => line.systemUsed === system);
      if (matches.length) return matches;
    }
    return [];
  };
  const desired = source.menu
    .flatMap((dinner) => {
      const recipe = source.recipes.find((row) => row.id === dinner.recipeId)!;
      const base = select(recipe.id, recipe.systemUsed);
      const linked = linkedRecipeIds(base.map((line) => line.name)).filter(
        (id) => id !== recipe.id
      );
      const lines = [...base, ...linked.flatMap((id) => select(id, recipe.systemUsed))].map(
        (line) => {
          const foods = source.foods.filter((food) => food.lineId === line.id);
          return {
            ...line,
            ingredientName: line.name,
            ingredientId: foods[0]?.ingredientId ?? null,
            foods,
            amount: line.amount === null ? null : Number(line.amount),
            amountMax: line.amountMax === null ? null : Number(line.amountMax),
          };
        }
      );
      const read = linesAsRead(lines, readings);
      const buy = foodsToBuy(
        read.filter(
          (line) =>
            line.name.trim() &&
            !lineNamesNoFood({ text: line.name, amount: line.amount }) &&
            !line.name.includes("(id:")
        )
      ).filter((line) => !isTapWater(line.ingredientName));
      return scaleIngredients(buy, recipe.servings, dinner.targetServings).map((line) => {
        const amount = line.amountMax ?? line.amount;
        const rounded = amount === null ? null : Math.round(amount * 1000) / 1000;
        if (rounded !== null && (!Number.isFinite(rounded) || Math.abs(rounded) >= 10000000))
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Grocery quantity exceeds supported range",
          });
        const food = source.foods.find(
          (food) => food.lineId === line.lineId && food.ingredientId === line.ingredientId
        );
        return {
          key: dinner.recipeId + ":" + line.id,
          name: line.ingredientName,
          unit: storedUnit(line.unit, units),
          amount: rounded,
          recipeIngredientId: line.lineId,
          ingredientId: line.ingredientId,
          ingredientAliasId: food?.aliasId ?? null,
          pantry: pantryIngredientFor(pantry, line) !== null,
        } satisfies PreparedRequirement;
      });
    })
    .sort((a, b) => a.key.localeCompare(b.key));
  return { source, desired };
}

export async function previewWeeklyGroceries(ctx: Actor, weekStart: string) {
  const scope = { householdId: ctx.householdId, weekStart };
  const { source, desired } = await prepare(scope);
  return withWeeklyGroceryLock(scope, async (tx) => {
    const latest = await readWeeklyGrocerySource(scope, tx);
    if (!latest || sourceToken(latest) !== sourceToken(source)) throw conflict();
    const plan = await weeklyGroceryPlan(scope, desired, tx);
    return {
      ...plan,
      ...(await readWeeklyPreviewContext(scope, plan.changes, tx)),
      pantryKeys: desired.filter((row) => row.pantry).map((row) => row.key),
    };
  });
}

export async function reconcileWeeklyGroceriesData(ctx: Actor, weekStart: string, token: string) {
  const scope = { householdId: ctx.householdId, weekStart };
  const { source, desired } = await prepare(scope);
  const result = await writeResolved(
    () =>
      resolveGroceryNames(
        desired.map((row) => ({
          name: row.name,
          recipeIngredientId: row.recipeIngredientId,
          lineFoodId: row.ingredientId,
        })),
        { householdId: ctx.householdId, userId: ctx.user.id }
      ),
    (aliases) =>
      withWeeklyGroceryLock(scope, async (tx) => {
        const latest = await readWeeklyGrocerySource(scope, tx);
        if (!latest || sourceToken(latest) !== sourceToken(source)) throw conflict();
        const plan = await weeklyGroceryPlan(scope, desired, tx);
        if (plan.token !== token) throw conflict();
        const resolved = desired.map((row, i) => ({
          ...row,
          ingredientId: aliases[i]?.ingredientId ?? null,
          ingredientAliasId: aliases[i]?.aliasId ?? null,
        }));
        const resolvedPlan = await weeklyGroceryPlan(scope, resolved, tx);
        return applyWeeklyGroceryPlan(scope, ctx.user.id, resolved, resolvedPlan.token, tx);
      })
  );
  if (!result) throw conflict();
  const audience = { householdId: ctx.householdId };
  if (result.created.length)
    void groceries.publish("created", { groceries: result.created }, audience);
  if (result.updated.length)
    void groceries.publish("updated", { changedGroceries: result.updated }, audience);
  if (result.deletedIds.length)
    void groceries.publish("deleted", { groceryIds: result.deletedIds }, audience);
  await afterCommit(ctx, "pricing weekly groceries", () =>
    noticeGroceries(ctx, [...result.created, ...result.updated])
  );
  return { success: true };
}
