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

  it("does not merge unknown quantities, incompatible units or other dinner sources", () => {
    const other = { ...requirement, key: "other:line:food", amount: null, unit: null };
    expect(reconcileWeeklyGroceries([requirement, other], [], [row])).toEqual([
      { kind: "add", next: requirement },
      { kind: "add", next: other },
    ]);
  });
});
