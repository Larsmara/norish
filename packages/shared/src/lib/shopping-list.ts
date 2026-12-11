import type { UnitsMap } from "@norish/config/zod/server-config";
import type {
  AisleLinkDto,
  GroceryDto,
  PantryIngredientDto,
  StoreDto,
} from "@norish/shared/contracts";

import { groupGroceriesByIngredient } from "./grocery-grouping";
import { pantryIngredientFor } from "./pantry";
import { aisleLinkKey } from "./store-link-key";

/** One grocery behind a shopping list item, as it stands on the list. */
export interface ShoppingListLine {
  groceryId: string;
  version: number;
  name: string | null;
  amount: number | null;
  unit: string | null;
  recipeName: string | null;
}

/** One thing to buy: the open groceries the grouped list shows as one row. */
export interface ShoppingListItem {
  name: string;
  /** Null where a line asks for an unstated quantity. */
  amount: number | null;
  unit: string | null;
  aisle: string | null;
  /** The Pantry has this food. Advisory only: presence says nothing about how much. */
  inPantry: boolean;
  lines: ShoppingListLine[];
}

export interface ShoppingListStore {
  storeId: string | null;
  store: string | null;
  items: ShoppingListItem[];
}

/**
 * Whether the Pantry keeps the food of any of these groceries. Presence only: the Pantry holds no
 * amounts, so this never says there is enough.
 */
export function inPantry(
  pantry: readonly PantryIngredientDto[],
  groceries: readonly { name?: string | null; ingredientId?: string | null }[]
): boolean {
  return groceries.some(
    (grocery) =>
      pantryIngredientFor(pantry, {
        ingredientId: grocery.ingredientId,
        ingredientName: grocery.name,
      }) !== null
  );
}

/**
 * The open groceries as the grouped list shows them, Store by Store in the household's order with
 * unsorted lines last, so every reader of the list buys the same quantities.
 */
export function buildShoppingList({
  groceries,
  stores,
  aisleLinks,
  pantry,
  recipeNameOf,
  units,
}: {
  groceries: readonly GroceryDto[];
  stores: readonly StoreDto[];
  aisleLinks: readonly AisleLinkDto[];
  pantry: readonly PantryIngredientDto[];
  recipeNameOf: (grocery: GroceryDto) => string | null;
  units: UnitsMap;
}): ShoppingListStore[] {
  const filed = new Map(
    aisleLinks.map((link) => [aisleLinkKey(link.storeId, link.ingredientId), link.aisleId])
  );
  const aisleIdOf = ({ storeId, ingredientId }: GroceryDto) =>
    storeId && ingredientId ? (filed.get(aisleLinkKey(storeId, ingredientId)) ?? null) : null;
  const aisleNames = new Map(
    stores.flatMap((store) => store.aisles.map((aisle) => [aisle.id, aisle.name] as const))
  );
  const grouped = groupGroceriesByIngredient(
    groceries.filter((grocery) => !grocery.isDone),
    recipeNameOf,
    units,
    (grocery) => {
      const aisleId = aisleIdOf(grocery);

      return aisleId && aisleNames.has(aisleId) ? aisleId : null;
    }
  );

  return [...stores, null].flatMap((store) => {
    const groups = grouped.get(store?.id ?? null) ?? [];

    if (groups.length === 0) return [];

    return [
      {
        storeId: store?.id ?? null,
        store: store?.name ?? null,
        items: groups.map((group) => ({
          name: group.displayName,
          amount: group.hasUnknownAmount ? null : group.totalAmount,
          unit: group.displayUnit,
          aisle: group.aisleId ? (aisleNames.get(group.aisleId) ?? null) : null,
          inPantry: inPantry(
            pantry,
            group.sources.map(({ grocery }) => grocery)
          ),
          lines: group.sources.map(({ grocery, recipeName }) => ({
            groceryId: grocery.id,
            version: grocery.version,
            name: grocery.name,
            amount: grocery.amount,
            unit: grocery.unit,
            recipeName,
          })),
        })),
      },
    ];
  });
}
