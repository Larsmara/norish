// One-off repair for recipe lines stored with a wrong Ingredient by an earlier release's reading
// rules. Saving a recipe keeps the Ingredient of a line whose text is unchanged,
// so these links do not correct themselves. See README.md beside this file.
//
//   preview <recipeId>...        what would change, ending in a PLAN record (writes nothing)
//   apply '<plan>' <lineId>...   make the chosen lines' changes exactly as the plan shows them
//   restore '<undo>' [lineId]... put back what an apply changed
//
// apply and restore are all or nothing: if any chosen line no longer is as the record says, or any
// spelling in it now means another Ingredient, no line is written. Neither creates an Ingredient.
import { withTransaction } from "@norish/db/drizzle";
import {
  findIngredientNamesByIds,
  findRecipeLineAliases,
} from "@norish/db/repositories/ingredient-aliases";
import {
  findLinesNamingAFood,
  lockAliasFoodsTx,
  lockStoredLinesTx,
  repointLines,
} from "@norish/db/repositories/ingredient-cleanup";
import { knownLineFoods } from "@norish/shared-server/ingredients/resolver";
import { lineMeaning } from "@norish/shared/lib/ingredient-text";

const USAGE =
  "Usage: preview <recipeId>... | apply '<plan>' <lineId>... | restore '<undo>' [lineId]...";

/** What a line would be stored as if read now, or null where the catalogue lacks its food. */
async function readNow(line) {
  const text = lineMeaning({ text: line.name ?? "", amount: line.amount });
  const [read] = text ? await knownLineFoods([text], line.householdId) : [null];

  return read
    ? {
        aliasIds: read.foods.map((food) => food.aliasId),
        joined: read.joined,
        ingredientIds: read.foods.map((food) => food.ingredientId),
      }
    : null;
}

const sameLinks = (a, b) => a.joined === b.joined && a.aliasIds.join() === b.aliasIds.join();
const linksOf = ({ aliasIds, ingredientIds, joined }) => ({ aliasIds, ingredientIds, joined });
/** Whether each spelling still means the Ingredient the record names beside it. */
const sameFoods = ({ aliasIds, ingredientIds }, foods) =>
  aliasIds.every((id, at) => foods.has(id) && foods.get(id) === ingredientIds?.[at]);

async function namesOf(householdId, ingredientIds, joined) {
  const names = await findIngredientNamesByIds(householdId, ingredientIds);

  return ingredientIds
    .map((id) => names.get(id) ?? id)
    .join(joined === "alternatives" ? " | " : " + ");
}

export async function preview(recipeIds, log = console.log) {
  const lines = await findLinesNamingAFood();
  const stored = await findRecipeLineAliases(
    lines.map((line) => line.id),
    null
  );
  const plan = [];
  const manual = [];

  for (const recipeId of recipeIds) {
    const own = lines.filter((line) => stored.get(line.id)?.recipeId === recipeId);

    log(`\nRecipe ${recipeId}: ${own.length} lines naming a food`);

    for (const line of own) {
      const { foods, joined } = stored.get(line.id);
      const before = {
        aliasIds: foods.map((food) => food.aliasId),
        ingredientIds: foods.map((food) => food.ingredientId),
        joined,
      };
      const read = await readNow(line);
      const from = await namesOf(line.householdId, before.ingredientIds, joined);

      if (!read) {
        manual.push(line.id);
        log(`  MANUAL  ${line.id}  "${line.name}": ${from}  ->  not in the catalogue`);
      } else if (!sameLinks(before, read)) {
        const to = await namesOf(line.householdId, read.ingredientIds, read.joined);

        plan.push({
          id: line.id,
          name: line.name,
          amount: line.amount,
          before,
          after: linksOf(read),
          from,
          to,
        });
        log(`  CHANGE  ${line.id}  "${line.name}": ${from}  ->  ${to}`);
      }
    }
  }

  log(`\n${plan.length} lines can be changed, ${manual.length} need manual attention.`);
  log(`PLAN ${record({ lines: plan })}`);

  return { lines: plan, manual };
}

/** A record as printed, to be pasted inside single quotes: "baker's yeast" holds none. */
function record(value) {
  return JSON.stringify(value).replaceAll("'", "\\u0027");
}

/** The record's entries for the chosen ids, each once; every id must be in it. */
function chosen(record, lineIds) {
  const { lines } = JSON.parse(record.replace(/^\s*(PLAN|UNDO)\s+/, ""));
  const byId = new Map(lines.map((line) => [line.id, line]));
  const ids = [...new Set(lineIds.length > 0 ? lineIds : byId.keys())];
  const missing = ids.filter((id) => !byId.has(id));

  if (missing.length > 0) {
    throw new Error(`Not in this record: ${missing.join(", ")}. Nothing was changed.`);
  }

  return ids.map((id) => byId.get(id));
}

/**
 * In one transaction, with the lines and the record's spellings locked: check that each line still
 * has the text and the links the record expects, and each spelling its Ingredient, then write the
 * new links. `check` answers why a line may not be written, or null.
 */
async function rewrite(entries, expected, written, check, beforeCommit) {
  await withTransaction(async (tx) => {
    const stored = new Map(
      (
        await lockStoredLinesTx(
          tx,
          entries.map((entry) => entry.id)
        )
      ).map((line) => [line.id, line])
    );
    const foods = await lockAliasFoodsTx(
      tx,
      entries.flatMap(({ before, after }) => [...before.aliasIds, ...after.aliasIds])
    );
    const refused = [];

    for (const entry of entries) {
      const line = stored.get(entry.id);
      const why = !line
        ? "the line no longer exists"
        : line.name !== entry.name || Number(line.amount) !== Number(entry.amount)
          ? "its text or amount was edited"
          : !sameLinks(line, entry[expected])
            ? "its ingredients are not what the record expects"
            : !sameFoods(entry.before, foods) || !sameFoods(entry.after, foods)
              ? "an ingredient spelling in the record now means a different food"
              : await check(line, entry);

      if (why) refused.push(`  ${entry.id} "${entry.name}": ${why}`);
    }

    if (refused.length > 0) {
      throw new Error(`Refused; nothing was changed.\n${refused.join("\n")}`);
    }

    beforeCommit?.();
    await repointLines(
      tx,
      entries.map((entry) => ({ id: entry.id, ...entry[written] }))
    );
  });
}

export async function apply(plan, lineIds, log = console.log) {
  if (lineIds.length === 0) throw new Error(USAGE);
  const entries = chosen(plan, lineIds);
  const undo = {
    lines: entries.map(({ id, name, amount, before, after }) => ({
      id,
      name,
      amount,
      before,
      after,
    })),
  };

  await rewrite(
    entries,
    "before",
    "after",
    async (line, entry) => {
      const read = await readNow(line);

      return read && sameLinks(read, entry.after)
        ? null
        : "it now reads differently from the preview; run preview again";
    },
    // Printed before the write, so a run interrupted at the commit can still be undone.
    () => log(`UNDO ${record(undo)}`)
  );

  for (const entry of entries) log(`  "${entry.name}": ${entry.from}  ->  ${entry.to}`);
  log(`APPLIED ${entries.length} lines.`);

  return undo;
}

export async function restore(undo, lineIds = [], log = console.log) {
  const entries = chosen(undo, lineIds);

  await rewrite(entries, "after", "before", async () => null);
  log(`RESTORED ${entries.length} lines.`);
}

// Run when piped into node as the README does; imported (by its test), it only exports.
if (process.argv[1] === "-") {
  const [command, ...args] = process.argv.slice(2);

  try {
    if (command === "preview" && args.length > 0) await preview(args);
    else if (command === "apply" && args.length > 1) await apply(args[0], args.slice(1));
    else if (command === "restore" && args.length > 0) await restore(args[0], args.slice(1));
    else throw new Error(USAGE);
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
