// One-off repair for recipe lines stored with a wrong Ingredient by the reading rules before
// v0.28.0-beta-dinner.4. Saving a recipe keeps the Ingredient of a line whose text is unchanged,
// so these links do not correct themselves. See README.md beside this file.
//
//   preview <recipeId>...    what each line points at, and what it would read as now (writes nothing)
//   apply <lineId>...        read the named lines again, as if just typed
//   restore '<json>'         put back the links an `apply` printed
import { withTransaction } from "@norish/db/drizzle";
import {
  findIngredientNamesByIds,
  findRecipeLineAliases,
} from "@norish/db/repositories/ingredient-aliases";
import { findLinesNamingAFood, repointLines } from "@norish/db/repositories/ingredient-cleanup";
import { resolveAgain } from "@norish/shared-server/ingredients/resolve-again";
import { knownLineFoods } from "@norish/shared-server/ingredients/resolver";
import { lineMeaning } from "@norish/shared/lib/ingredient-text";

const [command, ...args] = process.argv.slice(2);

const textOf = (line) => lineMeaning({ text: line.name ?? "", amount: line.amount });
const linksOf = async (ids) => await findRecipeLineAliases(ids, null);

async function namesOf(householdId, foods) {
  const ids = foods.map((food) => food.ingredientId);
  const names = await findIngredientNamesByIds(householdId, ids);

  return ids.map((id) => names.get(id) ?? id);
}

async function describe(line, link) {
  return (await namesOf(line.householdId, link?.foods ?? [])).join(
    link?.joined === "alternatives" ? " | " : " + "
  );
}

async function preview(recipeIds) {
  const lines = await findLinesNamingAFood();
  const links = await linksOf(lines.map((line) => line.id));

  for (const recipeId of recipeIds) {
    const own = lines.filter((line) => links.get(line.id)?.recipeId === recipeId);

    console.log(`\nRecipe ${recipeId}: ${own.length} lines naming a food`);

    for (const line of own) {
      const link = links.get(line.id);
      const [read] = await knownLineFoods(
        [{ text: textOf(line), measured: line.amount != null }],
        line.householdId
      );
      const same =
        read &&
        read.joined === link.joined &&
        read.foods.map((food) => food.ingredientId).join() ===
          link.foods.map((food) => food.ingredientId).join();

      if (same) continue;

      const now = read ? await describe(line, read) : "(a food the catalogue does not have yet)";

      console.log(`  ${line.id}  "${line.name}": ${await describe(line, link)}  ->  ${now}`);
    }
  }
}

async function apply(lineIds) {
  const wanted = new Set(lineIds);
  const lines = (await findLinesNamingAFood()).filter((line) => wanted.has(line.id));

  if (lines.length !== wanted.size) {
    throw new Error(`Found ${lines.length} of ${wanted.size} lines; nothing was changed.`);
  }

  const before = await linksOf(lineIds);
  const undo = lines.map((line) => ({
    id: line.id,
    aliasIds: before.get(line.id).foods.map((food) => food.aliasId),
    joined: before.get(line.id).joined,
  }));

  // Printed before the write, so an interrupted run can still be undone.
  console.log(`To undo:\n${JSON.stringify(undo)}\n`);

  const written = await resolveAgain({ lines, groceries: [], recurring: [] }, "person", {
    refine: true,
  });
  const after = await linksOf(lineIds);

  for (const line of lines) {
    console.log(
      `  "${line.name}": ${await describe(line, before.get(line.id))}  ->  ${await describe(line, after.get(line.id))}`
    );
  }
  console.log(`\n${written} of ${lines.length} lines changed.`);
}

async function restore(json) {
  const undo = JSON.parse(json);

  await withTransaction((tx) => repointLines(tx, undo));
  console.log(`${undo.length} lines restored.`);
}

try {
  if (command === "preview" && args.length > 0) await preview(args);
  else if (command === "apply" && args.length > 0) await apply(args);
  else if (command === "restore" && args.length === 1) await restore(args[0]);
  else throw new Error("Usage: preview <recipeId>... | apply <lineId>... | restore '<json>'");
  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
