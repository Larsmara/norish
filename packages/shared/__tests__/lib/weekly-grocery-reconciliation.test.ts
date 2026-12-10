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

  it.each([
    ["bought", [{ ...row, isDone: true }]],
    ["edited", [{ ...row, version: 2 }]],
  ] as const)("reports what a %s row no longer says instead of changing it", (cause, rows) => {
    expect(reconcileWeeklyGroceries([changed], [applied], rows)).toEqual([
      {
        kind: "conflict",
        issue: "changed",
        cause,
        blockedBy: applied,
        previous: applied,
        next: changed,
      },
    ]);
    expect(reconcileWeeklyGroceries([], [applied], rows)).toEqual([
      {
        kind: "conflict",
        issue: "no_longer_needed",
        cause,
        blockedBy: applied,
        previous: applied,
        next: null,
      },
    ]);
  });

  it("asks nothing about a removed row the recipes dropped too", () => {
    expect(reconcileWeeklyGroceries([], [applied], [])).toEqual([]);
    expect(reconcileWeeklyGroceries([changed], [applied], [])).toMatchObject([
      { kind: "conflict", issue: "changed", cause: "removed" },
    ]);
  });

  it("reports another food in a bought row's place as not added", () => {
    const butter = { key: "dinner:line", name: "butter", unit: "g", amount: 100 };
    const oil = { ...butter, name: "olive oil" };
    const had = { requirement: butter, groceryId: "grocery", version: 1 };

    expect(reconcileWeeklyGroceries([oil], [had], [{ ...row, isDone: true }])).toMatchObject([
      { issue: "not_added", cause: "bought", next: oil },
      { issue: "no_longer_needed", cause: "bought", previous: had },
    ]);
  });

  describe("a line whose foods changed places", () => {
    const salt = { key: "dinner:line", name: "salt", unit: "g", amount: 5 };
    const pepper = { key: "dinner:line:1", name: "pepper", unit: "g", amount: 5 };
    const swapped = [
      { ...pepper, key: salt.key },
      { ...salt, key: pepper.key },
    ];
    const had = [
      { requirement: salt, groceryId: "a", version: 1 },
      { requirement: pepper, groceryId: "b", version: 1 },
    ];
    const open = { id: "b", version: 1, isDone: false };

    it.each([
      ["bought", [{ id: "a", version: 1, isDone: true }, open]],
      ["edited", [{ id: "a", version: 2, isDone: false }, open]],
      ["removed", [open]],
    ])("asks for nothing again when one was %s", (_, rows) => {
      expect(reconcileWeeklyGroceries(swapped, had, rows)).toEqual([]);
    });

    it("still reports a new amount for a food that moved", () => {
      const more = swapped.map((next) => ({ ...next, amount: 10 }));
      const rows = [{ id: "a", version: 1, isDone: true }, open];

      expect(reconcileWeeklyGroceries(more, had, rows)).toMatchObject([
        { issue: "changed", next: { name: "pepper" }, previous: had[1], blockedBy: had[0] },
        { issue: "changed", next: { name: "salt" }, previous: had[0], blockedBy: had[0] },
      ]);
    });

    it("knows a moved food by its Ingredient when its words changed", () => {
      const renamed = [
        { ...swapped[0]!, name: "black pepper", ingredientId: "pepper" },
        { ...swapped[1]!, name: "sea salt", ingredientId: "salt" },
      ];
      const rows = [
        { id: "a", version: 1, isDone: true, ingredientId: "salt" },
        { ...open, ingredientId: "pepper" },
      ];

      expect(reconcileWeeklyGroceries(renamed, had, rows)).toMatchObject([
        { issue: "changed", previous: had[1] },
        { issue: "changed", previous: had[0] },
      ]);
    });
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
      ["edited", [open[0]!, { ...open[1]!, version: 2 }]],
    ])("changes none of its rows once one is %s, and says what is wrong", (cause, rows) => {
      expect(reconcileWeeklyGroceries([corrected], both, rows)).toMatchObject([
        { kind: "conflict", issue: "not_added", cause, next: corrected, blockedBy: both[1] },
        { kind: "conflict", issue: "no_longer_needed", previous: both[0] },
        { kind: "conflict", issue: "no_longer_needed", previous: both[1] },
      ]);
    });

    it("names the row left on the list when the other was removed", () => {
      expect(reconcileWeeklyGroceries([corrected], both, [open[1]!])).toMatchObject([
        { issue: "not_added", cause: "removed", next: corrected },
        { issue: "no_longer_needed", cause: "removed", previous: both[1] },
      ]);
    });

    it("reports the wrong food left to buy beside the right one already bought", () => {
      const lentils = { key: "dinner:line", name: "linser", unit: "g", amount: 200 };
      const peach = { key: "dinner:line:1", name: "fersken", unit: "g", amount: 200 };
      const right = { ...lentils, name: "Linser, røde, ferske", ingredientId: "lentils" };
      const had = [
        { requirement: lentils, groceryId: "a", version: 1 },
        { requirement: peach, groceryId: "b", version: 1 },
      ];
      const rows = [
        { id: "a", version: 1, isDone: true, ingredientId: "lentils" },
        { id: "b", version: 1, isDone: false, ingredientId: "peach" },
      ];

      expect(reconcileWeeklyGroceries([right], had, rows)).toMatchObject([
        { issue: "changed", cause: "bought", previous: had[0] },
        { issue: "no_longer_needed", cause: "bought", previous: had[1], blockedBy: had[0] },
      ]);
    });

    it("reports a new food it will not add beside a row already bought", () => {
      const bought = [{ ...open[0]!, isDone: true }];

      expect(reconcileWeeklyGroceries([pasta, spaghetti], [both[0]!], bought)).toEqual([
        {
          kind: "conflict",
          issue: "not_added",
          cause: "bought",
          blockedBy: both[0],
          previous: null,
          next: spaghetti,
        },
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
