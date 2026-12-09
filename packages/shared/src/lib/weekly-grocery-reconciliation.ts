/** Each generated row belongs to one dinner and one resolved recipe-line food.
 * The applied requirement survives grocery deletion: absence is not permission to recreate it.
 */
export interface WeeklyRequirement {
  key: string;
  name: string;
  unit: string | null;
  amount: number | null;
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
}

export type ReconciliationChange =
  | { kind: "add"; next: WeeklyRequirement }
  | { kind: "update"; previous: AppliedRequirement; next: WeeklyRequirement }
  | { kind: "remove"; previous: AppliedRequirement }
  | { kind: "preserve"; previous: AppliedRequirement; next: WeeklyRequirement | null };

function same(a: WeeklyRequirement, b: WeeklyRequirement) {
  return a.name === b.name && a.unit === b.unit && a.amount === b.amount;
}

/** No automatic changes to completed, deleted or edited rows. Report changed
 * requirements for those rows explicitly rather than guessing what was purchased.
 * Unchanged requirements are no-ops even if their groceries have disappeared.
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

  for (const next of desired) {
    const previous = previousByKey.get(next.key);
    if (!previous) changes.push({ kind: "add", next });
    else if (!same(previous.requirement, next)) {
      const row = previous.groceryId && currentById.get(previous.groceryId);
      if (row && !row.isDone && row.version === previous.version)
        changes.push({ kind: "update", previous, next });
      else changes.push({ kind: "preserve", previous, next });
    }
  }

  for (const previous of applied) {
    if (nextByKey.has(previous.requirement.key)) continue;
    const row = previous.groceryId && currentById.get(previous.groceryId);
    if (row && !row.isDone && row.version === previous.version)
      changes.push({ kind: "remove", previous });
    else changes.push({ kind: "preserve", previous, next: null });
  }

  return changes;
}
