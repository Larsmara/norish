import type { UnitsMap } from "@norish/config/zod/server-config";
import type { GroceryDto } from "@norish/shared/contracts";

import type { UnitId } from "./units";
import { foldName } from "./fold-name";
import { stripBracketed } from "./helpers";
import { storedUnit } from "./ingredient-line";
import { foldUnitWord } from "./unit-localization";
import { resolveUnit } from "./units";

/**
 * Grocery grouping for combining one food's lines, which the store view and the
 * server's shopping list share. A group is one food measured in units that add
 * up, within one store and one aisle, so the amounts under it always add up to
 * something the shopper asked for.
 */

/**
 * Normalize ingredient name: lowercase, strip qualifiers like (diced), [optional].
 */
/** Lines in the order the list shows them, a missing sort order first. */
export const bySortOrder = (a: { sortOrder?: number | null }, b: { sortOrder?: number | null }) =>
  (a.sortOrder ?? 0) - (b.sortOrder ?? 0);

export function normalizeIngredientNameForGrouping(name: string | null): string {
  if (!name) return "";

  return stripBracketed(name, "roundSquareOrCurly").replace(/\s+/g, " ").trim().toLowerCase();
}

/** A unit as groups compare it: its units-map id, else the word folded ("Packs" is "packs"). */
export function normalizeUnitForGrouping(unit: string | null, customUnits: UnitsMap = {}): string {
  const id = storedUnit(unit, customUnits);

  if (!id) return "";

  return Object.hasOwn(customUnits, id) ? id : foldUnitWord(id);
}

/**
 * The units whose amounts add up across each other: metric weights, and metric
 * volumes with the spoons. Cups, ounces and counts only add to their own unit.
 */
const CONVERTIBLE: ReadonlySet<UnitId> = new Set([
  "milligram",
  "gram",
  "kilogram",
  "milliliter",
  "centiliter",
  "deciliter",
  "liter",
  "teaspoon",
  "tablespoon",
]);

function convertible(normalizedUnit: string) {
  // A lone "t" may have been a "T", a tablespoon, before it was folded.
  const unit = normalizedUnit === "t" ? null : resolveUnit(normalizedUnit);

  return unit && CONVERTIBLE.has(unit.id) ? unit : null;
}

/**
 * Amounts in one family of units as one total: in their own unit where they
 * share it, else in grams or millilitres, kilograms or litres from a thousand.
 */
function totalOf(parts: ReadonlyArray<{ amount: number; unit: string }>): {
  amount: number;
  unit: string;
} {
  const rounded = (amount: number) => Number(amount.toFixed(3));
  const first = parts[0]!.unit;

  if (parts.every((part) => part.unit === first)) {
    return { amount: rounded(parts.reduce((sum, part) => sum + part.amount, 0)), unit: first };
  }
  const base = parts.reduce(
    (sum, part) => sum + part.amount * convertible(part.unit)!.magnitude,
    0
  );
  const mass = convertible(first)!.family === "mass";

  if (base >= 1000) return { amount: rounded(base / 1000), unit: mass ? "kilogram" : "liter" };

  return { amount: rounded(base), unit: mass ? "gram" : "milliliter" };
}

/**
 * What follows a comma without changing what is bought ("olivenolje, liten"). Listed here rather
 * than taken from every language's size words, where "medium" is a salsa's strength.
 */
const SAME_PRODUCT: ReadonlySet<string> = new Set(
  ["extra virgin", "med kvern", "stor", "store", "liten", "små", "large", "small", "big"].map(
    foldName
  )
);

/** Whether a name says after a comma which variant of its food to buy ("linser, røde"). */
function namesVariant(name: string): boolean {
  return name
    .split(",")
    .slice(1)
    .map(foldName)
    .some((piece) => piece && !SAME_PRODUCT.has(piece));
}

/**
 * Which food each line is, as groups compare it: its Ingredient, so two
 * spellings of one food are one group. A name qualified after a comma ("linser,
 * røde") is a variant its Ingredient may not tell apart, and is only grouped
 * with the same words, unless every qualifier leaves the product the same. A
 * line with no Ingredient yet joins the one its name has, where the name has
 * only one.
 */
function foodKeys(groceries: readonly GroceryDto[]): (grocery: GroceryDto) => string {
  const idsByName = new Map<string, Set<string>>();

  for (const { name, ingredientId } of groceries) {
    const normalized = normalizeIngredientNameForGrouping(name);

    if (!ingredientId) continue;
    idsByName.set(normalized, (idsByName.get(normalized) ?? new Set()).add(ingredientId));
  }

  return ({ name, ingredientId }) => {
    const normalized = normalizeIngredientNameForGrouping(name);

    if (namesVariant(normalized)) return `name:${normalized}`;
    if (ingredientId) return `food:${ingredientId}`;
    const ids = idsByName.get(normalized);

    return ids?.size === 1 ? `food:${[...ids][0]}` : `name:${normalized}`;
  };
}

/**
 * The amount a row shows for a grocery. A line that states no unit is a count
 * of things to buy, so the Purchase Amount the shopper chose is that count
 * (ADR-0030); a measure stays the requirement, and its purchase shows beside
 * the price.
 */
export function shownAmount(
  grocery: Pick<GroceryDto, "amount" | "unit" | "purchaseAmount">
): number | null | undefined {
  return grocery.unit ? grocery.amount : (grocery.purchaseAmount ?? grocery.amount);
}

export interface GroupedGrocerySource {
  grocery: GroceryDto;
  recipeName: string | null;
}

export interface GroceryGroup {
  groupKey: string;
  displayName: string;
  normalizedName: string;
  /** The canonical unit every source is measured in; "" when they are measured in none. */
  normalizedUnit: string;
  storeId: string | null;
  /** The aisle its Store files the group's name under, or null: groups are per aisle per Store (ADR-0031). */
  aisleId: string | null;
  /** What its open sources still ask for; with none open, what they all asked for. */
  totalAmount: number;
  /** An unspecified recipe quantity is not a numerical count. */
  hasUnknownAmount?: boolean;
  displayUnit: string | null;
  sources: GroupedGrocerySource[];
  allDone: boolean;
  anyDone: boolean;
  primaryId: string;
}

const noAisle = (): string | null => null;

/**
 * Group groceries by food (`foodKeys`) and unit within each store — and within
 * each aisle: a group never straddles aisles, so "kip" filed in Vlees and "kip
 * (diepvries)" filed in Diepvries are two groups (ADR-0031). `aisleOf` answers
 * with the aisle a Store files a grocery's food under, or null.
 *
 * The unit is part of what makes a group because a group states one total:
 * 300 g heavy cream and a heavy cream with no measure are two things to buy,
 * and "301 g" is a quantity neither line asked for. Units that convert into
 * each other are one measure: 500 g and 1 kg are 1.5 kg.
 */
export function groupGroceriesByIngredient(
  groceries: GroceryDto[],
  getRecipeNameForGrocery: (grocery: GroceryDto) => string | null,
  customUnits?: UnitsMap,
  aisleOf: (grocery: GroceryDto) => string | null = noAisle
): Map<string | null, GroceryGroup[]> {
  const storeGroceries = new Map<string | null, GroceryDto[]>();

  for (const grocery of groceries) {
    const storeId = grocery.storeId ?? null;

    if (!storeGroceries.has(storeId)) {
      storeGroceries.set(storeId, []);
    }
    storeGroceries.get(storeId)!.push(grocery);
  }

  const result = new Map<string | null, GroceryGroup[]>();

  for (const [storeId, storeItems] of storeGroceries) {
    // Group by food and measure, per aisle
    const foodKeyOf = foodKeys(storeItems);
    const nameGroups = new Map<
      string,
      {
        aisleId: string | null;
        food: string;
        measure: string;
        items: GroceryDto[];
      }
    >();

    for (const grocery of storeItems) {
      const normalizedName = normalizeIngredientNameForGrouping(grocery.name);

      if (!normalizedName) continue;
      const aisleId = aisleOf(grocery);
      // Grams and gram are one measure, so they still group; grams and
      // nothing at all are not.
      const normalizedUnit = normalizeUnitForGrouping(grocery.unit, customUnits);
      const unknown = grocery.recipeIngredientId != null && shownAmount(grocery) == null;
      const food = foodKeyOf(grocery);
      const measure = convertible(normalizedUnit)?.family ?? normalizedUnit;
      const key = `${aisleId ?? ""}|${food}|${measure}${unknown ? "|unknown" : ""}`;

      if (!nameGroups.has(key)) {
        nameGroups.set(key, { aisleId, food, measure, items: [] });
      }
      nameGroups.get(key)!.items.push(grocery);
    }

    const groups: GroceryGroup[] = [];

    for (const { aisleId, food, measure, items } of nameGroups.values()) {
      const sortedItems = [...items].sort(bySortOrder);

      // One measure, so one total; a line that states no amount stands for one
      // of whatever its group counts. The total is what is still to buy, or,
      // once all of it is bought, what was.
      const hasUnknownAmount = sortedItems.some(
        (g) => g.recipeIngredientId != null && shownAmount(g) == null
      );
      const open = sortedItems.filter((g) => !g.isDone);
      const { amount: totalAmount, unit: normalizedUnit } = totalOf(
        (open.length > 0 ? open : sortedItems).map((g) => ({
          amount: shownAmount(g) ?? (hasUnknownAmount ? 0 : 1),
          unit: normalizeUnitForGrouping(g.unit, customUnits),
        }))
      );
      const displayUnit = normalizedUnit || null;

      const sources: GroupedGrocerySource[] = sortedItems.map((grocery) => ({
        grocery,
        recipeName: getRecipeNameForGrocery(grocery),
      }));

      const firstItem = sortedItems[0];

      if (!firstItem) {
        continue;
      }

      const displayName = getDisplayName(firstItem.name);
      const normalizedName = normalizeIngredientNameForGrouping(firstItem.name);

      const allDone = sortedItems.every((g) => g.isDone);
      const anyDone = sortedItems.some((g) => g.isDone);

      const groupKey = `${storeId ?? "unsorted"}|${aisleId ?? ""}|${food}|${measure || "count"}${hasUnknownAmount ? "|unknown" : ""}`;

      groups.push({
        groupKey,
        displayName,
        normalizedName,
        normalizedUnit,
        storeId,
        aisleId,
        totalAmount,
        hasUnknownAmount,
        displayUnit,
        sources,
        allDone,
        anyDone,
        primaryId: firstItem.id,
      });
    }

    groups.sort((a, b) => {
      const aOrder = a.sources[0]?.grocery.sortOrder ?? 0;
      const bOrder = b.sources[0]?.grocery.sortOrder ?? 0;

      return aOrder - bOrder;
    });

    result.set(storeId, groups);
  }

  return result;
}

function getDisplayName(name: string | null): string {
  if (!name) return "Unknown item";

  return stripBracketed(name).replace(/\s+/g, " ").trim() || "Unknown item";
}

/** Inline sources with amounts: "Recipe A (300g), Recipe B"; lines added by hand are named once,
 * amounts together ("Manual Items (2×, 1×)"), a line with no amount as the total counts it. */
export function formatInlineSourceBreakdown(
  sources: GroupedGrocerySource[],
  formatFn: (amount: number | null | undefined, unit: string | null | undefined) => string,
  manualLabel: string
): string {
  const named = (name: string, amounts: string[]) =>
    amounts.length > 0 ? `${name} (${amounts.join(", ")})` : name;
  const amountOf = (source: GroupedGrocerySource) =>
    formatFn(shownAmount(source.grocery), source.grocery.unit);
  const manual = sources.filter((source) => !source.recipeName);
  const entries = sources.flatMap((source) =>
    source.recipeName ? [named(source.recipeName, [amountOf(source)].filter(Boolean))] : []
  );

  if (manual.length > 0) {
    const amounts = manual.map((source) =>
      formatFn(shownAmount(source.grocery) ?? 1, source.grocery.unit)
    );

    entries.push(named(manualLabel, amounts.filter(Boolean)));
  }

  return entries.join(", ");
}
