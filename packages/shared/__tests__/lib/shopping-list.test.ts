import { describe, expect, it } from "vitest";

import type { GroceryDto, PantryIngredientDto, StoreDto } from "@norish/shared/contracts";
import defaultUnits from "@norish/config/units.default.json";
import { groupGroceriesByIngredient } from "@norish/shared/lib/grocery-grouping";
import { parseIngredientLine } from "@norish/shared/lib/ingredient-line";
import { buildShoppingList } from "@norish/shared/lib/shopping-list";

let order = 0;
const grocery = (name: string, over: Partial<GroceryDto> = {}) =>
  ({
    id: `grocery-${(order += 1)}`,
    version: 1,
    name,
    amount: null,
    unit: null,
    isDone: false,
    storeId: null,
    ingredientId: null,
    recipeIngredientId: null,
    sortOrder: order,
    ...over,
  }) as GroceryDto;
const store = {
  id: "store",
  name: "Oda",
  aisles: [{ id: "dairy", name: "Dairy" }],
} as unknown as StoreDto;
const pantry = [{ ingredientId: "salt", ancestorIds: [] }] as unknown as PantryIngredientDto[];

const listOf = (groceries: GroceryDto[]) =>
  buildShoppingList({
    groceries,
    stores: [store],
    aisleLinks: [{ storeId: "store", ingredientId: "milk", aisleId: "dairy" }],
    pantry,
    recipeNameOf: (one) => (one.recipeIngredientId ? "Soup" : null),
    units: defaultUnits,
  });

describe("the shopping list", () => {
  it("totals open lines by Store, keeping each line behind its item", () => {
    const [oda, unsorted] = listOf([
      grocery("melk", {
        ingredientId: "milk",
        storeId: "store",
        amount: 5,
        unit: "dl",
        recipeIngredientId: "line",
      }),
      grocery("melk", { ingredientId: "milk", storeId: "store", amount: 1, unit: "liter" }),
      grocery("melk", { ingredientId: "milk", storeId: "store", isDone: true, amount: 9 }),
      grocery("salt", { ingredientId: "salt", recipeIngredientId: "line-2" }),
    ]);

    expect(oda).toMatchObject({
      store: "Oda",
      items: [{ name: "melk", amount: 1.5, unit: "liter", aisle: "Dairy", inPantry: false }],
    });
    expect(oda!.items[0]!.lines.map((line) => [line.amount, line.unit, line.recipeName])).toEqual([
      [5, "dl", "Soup"],
      [1, "liter", null],
    ]);
    // Presence in the Pantry is said, never subtracted; an unstated quantity stays unstated.
    expect(unsorted).toMatchObject({
      storeId: null,
      items: [{ name: "salt", amount: null, inPantry: true }],
    });
  });

  it("asks only for what is still to buy, as the grocery page's row does", () => {
    const flour = (amount: number, isDone: boolean, unit = "g") =>
      grocery("flour", { ingredientId: "flour", amount, unit, isDone });
    const rowOf = (groceries: GroceryDto[]) =>
      groupGroceriesByIngredient(groceries, () => null, defaultUnits).get(null)![0]!;
    const partly = [flour(300, true), flour(200, false)];

    expect(rowOf(partly)).toMatchObject({ totalAmount: 200, anyDone: true, allDone: false });
    expect(rowOf(partly).sources).toHaveLength(2);
    expect(listOf(partly)[0]!.items).toMatchObject([
      { amount: 200, unit: rowOf(partly).displayUnit },
    ]);
    // Units still convert among the open rows, and a finished row still says what was bought.
    expect(rowOf([flour(1, true, "kg"), flour(200, false), flour(100, false)])).toMatchObject({
      totalAmount: 300,
    });
    expect(rowOf([flour(300, true), flour(200, true)])).toMatchObject({ totalAmount: 500 });
  });

  it("answers nothing for a list with everything bought", () => {
    expect(listOf([grocery("melk", { isDone: true })])).toEqual([]);
  });
});

it('reads Norwegian "pk" as a pack, as it reads "pk."', () => {
  expect(parseIngredientLine("1 pk Grønne erter", defaultUnits)).toMatchObject({
    amount: 1,
    unit: "pack",
    name: "Grønne erter",
  });
});
