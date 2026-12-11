import { groupBy } from "./group-by";

/** Each generated row belongs to one dinner and one resolved recipe-line food.
 * The applied requirement survives grocery deletion: absence is not permission to recreate it.
 */
export interface WeeklyRequirement {
  key: string;
  name: string;
  unit: string | null;
  amount: number | null;
  /** The recipe line's Ingredient, on a requirement read from the recipes. */
  ingredientId?: string | null;
}

export interface AppliedRequirement {
  requirement: WeeklyRequirement;
  groceryId: string | null;
  version: number | null;
}

export interface CurrentWeeklyGrocery {
  id: string;
  version: number;
  isDone: boolean;
  ingredientId?: string | null;
}

/** Why a row is left as it is: what the household did to it, or to another from its recipe line. */
export type ConflictCause = "bought" | "edited" | "removed";

/**
 * Something the recipes now ask for that the list does not say, and that only the household can
 * settle: a requirement not added, a row on the list the recipes no longer ask for, or a row whose
 * requirement changed.
 */
export type ReconciliationConflict = {
  kind: "conflict";
  cause: ConflictCause;
  /** The row the household acted on, which is why nothing was changed. */
  blockedBy: AppliedRequirement;
} & (
  | { issue: "not_added"; previous: null; next: WeeklyRequirement }
  | { issue: "no_longer_needed"; previous: AppliedRequirement; next: null }
  | { issue: "changed"; previous: AppliedRequirement; next: WeeklyRequirement }
);

export type ReconciliationChange =
  | { kind: "add"; next: WeeklyRequirement }
  | { kind: "update"; previous: AppliedRequirement; next: WeeklyRequirement }
  | { kind: "remove"; previous: AppliedRequirement }
  | ReconciliationConflict;

function same(a: WeeklyRequirement, b: WeeklyRequirement) {
  return a.name === b.name && a.unit === b.unit && a.amount === b.amount;
}

/** The dinner's recipe line a requirement comes from: its key without the food's position. */
function lineOf(key: string) {
  return key.split(":", 2).join(":");
}

const folded = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * No automatic changes to completed, deleted or edited rows. Where the recipes now ask for
 * something such a row does not say, that is reported as a conflict rather than guessed at.
 * Unchanged requirements are no-ops even if their groceries have disappeared.
 * A line found to name another Ingredient under the same words moves its
 * untouched row to it; on any other row that is nothing for the household to act on.
 *
 * A line may come to name its foods in another order, or other foods, than when it was
 * applied, which moves its requirements between keys. Where the household has acted on any
 * of them, none of that line's rows is changed and its rows are compared food by food
 * instead of key by key: a new key must not bring back what was bought or removed under an
 * old one. Foods that only changed places ask for nothing.
 */
export function reconcileWeeklyGroceries(
  desired: readonly WeeklyRequirement[],
  applied: readonly AppliedRequirement[],
  groceries: readonly CurrentWeeklyGrocery[]
): ReconciliationChange[] {
  const previousByKey = new Map(applied.map((row) => [row.requirement.key, row]));
  const nextByKey = new Map(desired.map((row) => [row.key, row]));
  const currentById = new Map(groceries.map((row) => [row.id, row]));
  const changes: ReconciliationChange[] = [];
  const rowOf = (previous: AppliedRequirement) =>
    previous.groceryId ? currentById.get(previous.groceryId) : undefined;
  /** What the household did to a row, or null while it is as Norish left it. */
  const actedOn = (previous: AppliedRequirement): ConflictCause | null => {
    const row = rowOf(previous);

    if (!row) return "removed";
    if (row.isDone) return "bought";

    return row.version === previous.version ? null : "edited";
  };
  const sameFood = (previous: AppliedRequirement, next: WeeklyRequirement) => {
    const was = rowOf(previous)?.ingredientId;

    return (
      folded(previous.requirement.name) === folded(next.name) ||
      Boolean(was && was === next.ingredientId)
    );
  };
  const relinked = (previous: AppliedRequirement, next: WeeklyRequirement) => {
    const was = rowOf(previous)?.ingredientId;

    return Boolean(was && next.ingredientId && was !== next.ingredientId);
  };
  const conflict = (
    blockedBy: AppliedRequirement,
    found:
      | { issue: "not_added"; previous: null; next: WeeklyRequirement }
      | { issue: "no_longer_needed"; previous: AppliedRequirement; next: null }
      | { issue: "changed"; previous: AppliedRequirement; next: WeeklyRequirement }
  ) => changes.push({ kind: "conflict", cause: actedOn(blockedBy)!, blockedBy, ...found });
  const notAdded = (blockedBy: AppliedRequirement, next: WeeklyRequirement) =>
    conflict(blockedBy, { issue: "not_added", previous: null, next });
  /** Only a row still on the list can be in the way; a removed one already is not. */
  const noLongerNeeded = (blockedBy: AppliedRequirement, previous: AppliedRequirement) => {
    if (rowOf(previous)) {
      conflict(blockedBy, { issue: "no_longer_needed", previous, next: null });
    }
  };

  const appliedByLine = groupBy(applied, (row) => lineOf(row.requirement.key));
  const desiredByLine = groupBy(desired, (row) => lineOf(row.key));
  // Lines still wanted whose foods moved between keys after the household acted on one.
  const held = new Map<string, AppliedRequirement>();

  for (const [line, wanted] of desiredByLine) {
    const had = appliedByLine.get(line);
    const holding = had?.find((previous) => actedOn(previous));

    if (!had || !holding) continue;

    const keysMoved =
      had.length !== wanted.length || wanted.some((next) => !previousByKey.has(next.key));
    const foodsMoved = wanted.some((next) => {
      const here = previousByKey.get(next.key);

      return (
        here !== undefined &&
        !sameFood(here, next) &&
        had.some((other) => other !== here && sameFood(other, next))
      );
    });

    if (keysMoved || foodsMoved) held.set(line, holding);
  }

  for (const [line, holding] of held) {
    const left = new Set(appliedByLine.get(line));
    const pairs = new Map<WeeklyRequirement, AppliedRequirement>();
    const pair = (next: WeeklyRequirement, previous: AppliedRequirement | undefined) => {
      if (!previous || !left.has(previous) || !sameFood(previous, next)) return;
      pairs.set(next, previous);
      left.delete(previous);
    };
    const wanted = desiredByLine.get(line)!;

    // A food that stayed in its place keeps its row before another takes it.
    for (const next of wanted) pair(next, previousByKey.get(next.key));
    for (const next of wanted) {
      if (!pairs.has(next)) {
        pair(
          next,
          [...left].find((previous) => sameFood(previous, next))
        );
      }
    }
    for (const next of wanted) {
      const previous = pairs.get(next);

      if (!previous) notAdded(holding, next);
      else if (!same(previous.requirement, next)) {
        conflict(actedOn(previous) ? previous : holding, { issue: "changed", previous, next });
      }
    }
    for (const previous of left) {
      noLongerNeeded(actedOn(previous) ? previous : holding, previous);
    }
  }

  for (const next of desired) {
    if (held.has(lineOf(next.key))) continue;
    const previous = previousByKey.get(next.key);

    if (!previous) changes.push({ kind: "add", next });
    else if (!same(previous.requirement, next)) {
      if (!actedOn(previous)) changes.push({ kind: "update", previous, next });
      else if (sameFood(previous, next)) {
        conflict(previous, { issue: "changed", previous, next });
      } else {
        notAdded(previous, next);
        noLongerNeeded(previous, previous);
      }
    } else if (!actedOn(previous) && relinked(previous, next)) {
      changes.push({ kind: "update", previous, next });
    }
  }

  for (const previous of applied) {
    const { key } = previous.requirement;

    if (nextByKey.has(key) || held.has(lineOf(key))) continue;
    if (!actedOn(previous)) changes.push({ kind: "remove", previous });
    else noLongerNeeded(previous, previous);
  }

  return changes;
}
