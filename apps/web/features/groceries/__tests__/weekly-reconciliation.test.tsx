/**
 * The preview of a week's grocery changes: how many there are, every one of them, the recipe
 * each comes from, and what the list says now where Norish will not change it.
 */
import { WeeklyReconciliation } from "@/features/groceries/components/weekly/weekly-reconciliation";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@testing-library/jest-dom";

const flour = (recipeId: string, amount: number) => ({
  key: `${recipeId}:line`,
  name: "flour",
  amount,
  unit: "g",
});
const applied = { requirement: flour("cake", 200), groceryId: "row-1", version: 1 };
const added = Array.from({ length: 12 }, (_, index) => ({
  kind: "add" as const,
  next: flour(index % 2 ? "bread" : "gone", 100 + index),
}));
const apply = vi.fn();
let listRows: Record<string, { name: string; amount: number; unit: string }> = {};

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join()}` : key,
  useLocale: () => "en",
}));
vi.mock("@/hooks/use-unit-formatter", () => ({
  useUnitFormatter: () => ({
    formatAmountUnit: (amount: number, unit: string | null) => `${amount} ${unit ?? ""}`.trim(),
  }),
}));
vi.mock("@norish/shared-react/weekly-menu", () => ({
  useWeeklyGroceries: () => ({
    preview: {
      data: {
        token: "t",
        pantryKeys: [],
        recipeNames: { bread: "Bread", cake: "Cake" },
        listRows,
        changes: [
          ...added,
          {
            kind: "conflict",
            issue: "changed",
            cause: "edited",
            blockedBy: applied,
            previous: applied,
            next: flour("cake", 600),
          },
        ],
      },
      isFetching: false,
      isLoading: false,
      isError: false,
    },
    apply: { mutate: apply, isPending: false, isError: false, isSuccess: false },
  }),
}));

describe("weekly grocery preview", () => {
  beforeEach(() => {
    listRows = { "row-1": { name: "flour", amount: 250, unit: "g" } };
  });

  it("counts and lists every change, none held back in a scrolling box", () => {
    render(<WeeklyReconciliation weekStart="2027-03-01" onClose={vi.fn()} />);
    const list = screen.getByTestId("weekly-changes");

    expect(screen.getByText("count:12")).toBeInTheDocument();
    expect(within(list).getAllByRole("listitem")).toHaveLength(12);
    expect(list.className).not.toMatch(/max-h|overflow/);
  });

  it("names each change's recipe, and says so where it is gone", () => {
    render(<WeeklyReconciliation weekStart="2027-03-01" onClose={vi.fn()} />);
    const [first, second] = within(screen.getByTestId("weekly-changes")).getAllByRole("listitem");

    expect(first).toHaveTextContent("recipeUnavailable");
    expect(second).toHaveTextContent("recipe:Bread");
  });

  it("shows a conflict's current row beside what the recipes ask for, and applies nothing", () => {
    render(<WeeklyReconciliation weekStart="2027-03-01" onClose={vi.fn()} />);
    const conflicts = within(screen.getByTestId("weekly-conflicts"));

    expect(conflicts.getByText("onList:250 g flour")).toBeInTheDocument();
    expect(conflicts.getByText("recipesAsk:600 g flour")).toBeInTheDocument();
    expect(conflicts.getByText("recipe:Cake")).toBeInTheDocument();
    // What was once added is not shown as what the list says.
    expect(conflicts.queryByText(/200 g/)).not.toBeInTheDocument();
    expect(apply).not.toHaveBeenCalled();
  });

  it("says what was once added where the row is no longer on the list", () => {
    listRows = {};
    render(<WeeklyReconciliation weekStart="2027-03-01" onClose={vi.fn()} />);
    const conflicts = within(screen.getByTestId("weekly-conflicts"));

    expect(conflicts.getByRole("listitem")).toHaveTextContent("200 g flour");
    expect(conflicts.getByText("recipesAsk:600 g flour")).toBeInTheDocument();
  });
});
