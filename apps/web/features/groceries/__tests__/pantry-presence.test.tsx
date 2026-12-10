/**
 * A row says the Pantry keeps its food while it is still to buy, and nothing else changes:
 * the Pantry holds no amounts.
 */
import { PantryMark, PantryPresence } from "@/features/groceries/components/list/pantry-presence";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GroceryDto } from "@norish/shared/contracts";

import "@testing-library/jest-dom";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@norish/shared-react/groceries", () => ({
  usePantryQuery: () => ({
    isRead: true,
    items: [{ id: "kept", name: "salt", ingredientId: "salt", ancestorIds: [] }],
  }),
}));

const grocery = (values: Partial<GroceryDto>) =>
  ({ id: "1", name: "salt", ingredientId: "salt", isDone: false, ...values }) as GroceryDto;

const marked = (groceries: GroceryDto[]) => {
  render(
    <PantryPresence>
      <PantryMark groceries={groceries} />
    </PantryPresence>
  );

  return screen.queryByTestId("grocery-in-pantry");
};

describe("PantryMark", () => {
  it("marks a food the Pantry keeps", () => {
    expect(marked([grocery({})])).toHaveTextContent("inPantry");
  });

  it("says nothing of a food it does not keep", () => {
    expect(marked([grocery({ name: "flour", ingredientId: "flour" })])).toBeNull();
  });

  it("says nothing once the food is bought", () => {
    expect(marked([grocery({ isDone: true })])).toBeNull();
  });
});
