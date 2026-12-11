/**
 * A section's heading counts what the reader sees under it: one per group in the grouped
 * view, however many groceries the group holds.
 */
import type { ReactNode } from "react";
import { GroupedStoreSection } from "@/features/groceries/components/list/grouped-store-section";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import "@testing-library/jest-dom";

import type { GroceryDto } from "@norish/shared/contracts";
import { groupGroceriesByIngredient } from "@norish/shared/lib/grocery-grouping";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: { count?: number }) =>
    values ? `${key}:${values.count}` : key,
  useLocale: () => "en",
}));
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => <div>{children}</div> },
}));
vi.mock("@norish/shared-react/groceries", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useStoreTotal: () => null,
}));
vi.mock("@/features/groceries/components/list/dnd/dnd-grouped-grocery-provider", () => ({
  useDndGroupedGroceryContext: () => ({ activeId: null, overContainerId: null, arrangement: null }),
}));
vi.mock("@/features/groceries/components/list/dnd/sortable-store-container", () => ({
  SortableStoreContainer: ({ header }: { header: ReactNode }) => header,
}));

const row = (id: string, name: string, isDone = false) =>
  ({ id, name, amount: 1, unit: null, isDone, storeId: null, sortOrder: 0 }) as GroceryDto;

function draw(groceries: GroceryDto[]) {
  render(
    <GroupedStoreSection
      groceries={groceries}
      groups={groupGroceriesByIngredient(groceries, () => null).get(null) ?? []}
      recurringGroceries={[]}
      store={null}
      onDelete={vi.fn()}
      onEdit={vi.fn()}
      onToggle={vi.fn()}
      onToggleGroup={vi.fn()}
    />
  );

  return screen.getByTestId("store-meta");
}

describe("grouped section heading", () => {
  it("counts the open groups, not the groceries under them", () => {
    expect(draw([row("a", "onion"), row("b", "onion"), row("c", "milk")])).toHaveTextContent(
      "items:2"
    );
  });

  it("counts a group with anything left to buy, and not one that is all bought", () => {
    expect(
      draw([row("a", "onion"), row("b", "onion", true), row("c", "milk", true)])
    ).toHaveTextContent("items:1");
  });

  it("reads all done once every group is bought", () => {
    expect(draw([row("a", "onion", true), row("b", "onion", true)])).toHaveTextContent("allDone");
  });
});
