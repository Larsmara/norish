import { describe, expect, it } from "vitest";

import { scaleIngredients } from "@norish/shared/lib/scale-ingredients";
import { reconcileWeeklyGroceries } from "@norish/shared/lib/weekly-grocery-reconciliation";

const requirement = { key: "dinner:line:food", name: "Flour", unit: "g", amount: 100 };
const applied = { requirement, groceryId: "grocery", version: 1 };
const row = { id: "grocery", version: 1, isDone: false };
const changed = { ...requirement, amount: 200 };

describe("weekly grocery reconciliation", () => {
  it("scales original yield once and retains unknown amounts", () => {
    expect(scaleIngredients([{ amount: 400 }, { amount: null }], 4, 2)).toEqual([
      { amount: 200 },
      { amount: null },
    ]);
  });

  it("adds new contributions and does not replay unchanged ones", () => {
    expect(reconcileWeeklyGroceries([requirement], [], [])).toEqual([
      { kind: "add", next: requirement },
    ]);
    expect(reconcileWeeklyGroceries([requirement], [applied], [row])).toEqual([]);
    expect(reconcileWeeklyGroceries([requirement], [applied], [])).toEqual([]);
  });

  it("updates or removes only unchanged open generated rows", () => {
    expect(reconcileWeeklyGroceries([changed], [applied], [row])).toEqual([
      { kind: "update", previous: applied, next: changed },
    ]);
    expect(reconcileWeeklyGroceries([], [applied], [row])).toEqual([
      { kind: "remove", previous: applied },
    ]);
  });

  it("preserves completed, edited and deleted rows on menu changes", () => {
    for (const rows of [[{ ...row, isDone: true }], [{ ...row, version: 2 }], []]) {
      expect(reconcileWeeklyGroceries([changed], [applied], rows)).toEqual([
        { kind: "preserve", previous: applied, next: changed },
      ]);
      expect(reconcileWeeklyGroceries([], [applied], rows)).toEqual([
        { kind: "preserve", previous: applied, next: null },
      ]);
    }
  });

  describe("a line that comes to name other foods", () => {
    // "Pasta, spaghetti" was read as pasta and spaghetti, and is now read as spaghetti alone.
    const pasta = { key: "dinner:line", name: "pasta", unit: "g", amount: 400 };
    const spaghetti = { key: "dinner:line:1", name: "spaghetti", unit: "g", amount: 400 };
    const corrected = { ...pasta, name: "Pasta, spaghetti" };
    const both = [
      { requirement: pasta, groceryId: "a", version: 1 },
      { requirement: spaghetti, groceryId: "b", version: 1 },
    ];
    const open = [
      { id: "a", version: 1, isDone: false },
      { id: "b", version: 1, isDone: false },
    ];

    it("corrects untouched rows into one", () => {
      expect(reconcileWeeklyGroceries([corrected], both, open)).toEqual([
        { kind: "update", previous: both[0], next: corrected },
        { kind: "remove", previous: both[1] },
      ]);
    });

    it.each([
      ["bought", [open[0]!, { ...open[1]!, isDone: true }]],
      ["removed", [open[0]!]],
      ["edited", [open[0]!, { ...open[1]!, version: 2 }]],
    ])("changes none of its rows once one is %s", (_, rows) => {
      expect(reconcileWeeklyGroceries([corrected], both, rows)).toEqual([
        { kind: "preserve", previous: both[0], next: corrected },
        { kind: "preserve", previous: both[1], next: null },
      ]);
    });

    it("keeps what is left to buy when the row it would keep was removed", () => {
      expect(reconcileWeeklyGroceries([corrected], both, [open[1]!])).toEqual([
        { kind: "preserve", previous: both[0], next: corrected },
        { kind: "preserve", previous: both[1], next: null },
      ]);
    });

    it("adds no food under a new key beside a row already bought", () => {
      const bought = [{ ...open[0]!, isDone: true }];

      expect(reconcileWeeklyGroceries([pasta, spaghetti], [both[0]!], bought)).toEqual([
        { kind: "preserve", previous: both[0], next: spaghetti },
      ]);
    });

    it("leaves other lines to change as usual", () => {
      const flour = { key: "dinner:other", name: "flour", unit: "g", amount: 100 };

      expect(reconcileWeeklyGroceries([corrected, flour], both, [open[0]!])).toContainEqual({
        kind: "add",
        next: flour,
      });
    });
  });

  it("moves only an untouched row to the Ingredient its line now names", () => {
    const wrong = { ...row, ingredientId: "peach" };
    const right = { ...requirement, ingredientId: "parsley" };

    expect(reconcileWeeklyGroceries([right], [applied], [wrong])).toEqual([
      { kind: "update", previous: applied, next: right },
    ]);
    for (const rows of [[{ ...wrong, isDone: true }], [{ ...wrong, version: 2 }], []]) {
      expect(reconcileWeeklyGroceries([right], [applied], rows)).toEqual([]);
    }
  });

  it("does not merge unknown quantities, incompatible units or other dinner sources", () => {
    const other = { ...requirement, key: "other:line:food", amount: null, unit: null };
    expect(reconcileWeeklyGroceries([requirement, other], [], [row])).toEqual([
      { kind: "add", next: requirement },
      { kind: "add", next: other },
    ]);
  });
});
