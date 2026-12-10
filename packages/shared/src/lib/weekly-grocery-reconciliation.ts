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

export type ReconciliationChange =
  | { kind: "add"; next: WeeklyRequirement }
  | { kind: "update"; previous: AppliedRequirement; next: WeeklyRequirement }
  | { kind: "remove"; previous: AppliedRequirement }
  | { kind: "preserve"; previous: AppliedRequirement; next: WeeklyRequirement | null };

function same(a: WeeklyRequirement, b: WeeklyRequirement) {
  return a.name === b.name && a.unit === b.unit && a.amount === b.amount;
}

/** The dinner's recipe line a requirement comes from: its key without the food's position. */
function lineOf(key: string) {
  return key.split(":", 2).join(":");
}

/** No automatic changes to completed, deleted or edited rows. Report changed
 * requirements for those rows explicitly rather than guessing what was purchased.
 * Unchanged requirements are no-ops even if their groceries have disappeared.
 * A line found to name another Ingredient under the same words moves its
 * untouched row to it; on any other row that is nothing for the household to act on.
 *
 * A line may come to name other foods than when it was applied, which moves its
 * requirements between keys. Where the household has acted on any of them, none
 * of that line's rows is changed: a new key must not bring back what was bought
 * or removed under an old one, nor may the rest be dropped.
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
  const untouched = (previous: AppliedRequirement) => {
    const row = previous.groceryId && currentById.get(previous.groceryId);

    return Boolean(row && !row.isDone && row.version === previous.version);
  };
  const relinked = (previous: AppliedRequirement, next: WeeklyRequirement) => {
    const was = currentById.get(previous.groceryId!)?.ingredientId;

    return Boolean(was && next.ingredientId && was !== next.ingredientId);
  };
  const desiredLines = new Set(desired.map((row) => lineOf(row.key)));
  // Lines still wanted whose keys moved, by the first of their rows the household acted on.
  const moved = new Set(
    [
      ...desired.filter((row) => !previousByKey.has(row.key)).map((row) => row.key),
      ...applied
        .map((row) => row.requirement.key)
        .filter((key) => !nextByKey.has(key) && desiredLines.has(lineOf(key))),
    ].map(lineOf)
  );
  const held = new Map<string, AppliedRequirement>();

  for (const previous of applied) {
    const line = lineOf(previous.requirement.key);

    if (moved.has(line) && !held.has(line) && !untouched(previous)) held.set(line, previous);
  }

  for (const next of desired) {
    const previous = previousByKey.get(next.key);
    const holding = held.get(lineOf(next.key));

    if (!previous) {
      if (holding) changes.push({ kind: "preserve", previous: holding, next });
      else changes.push({ kind: "add", next });
    } else if (!same(previous.requirement, next)) {
      if (!holding && untouched(previous)) changes.push({ kind: "update", previous, next });
      else changes.push({ kind: "preserve", previous, next });
    } else if (!holding && untouched(previous) && relinked(previous, next)) {
      changes.push({ kind: "update", previous, next });
    }
  }

  for (const previous of applied) {
    const { key } = previous.requirement;

    if (nextByKey.has(key)) continue;
    if (!held.has(lineOf(key)) && untouched(previous)) changes.push({ kind: "remove", previous });
    else changes.push({ kind: "preserve", previous, next: null });
  }

  return changes;
}
