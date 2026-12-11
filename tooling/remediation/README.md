# Repairing recipe lines read wrongly by earlier releases

Earlier releases could link a recipe line to the wrong Ingredient: before
`v0.28.0-beta-dinner.4`, "Linser, røde, ferske" read as lentils and peach; before
`v0.28.0-beta-dinner.5`, "Muskatnøtt, malt" read as nutmeg and malt, and
"Fløte, plantebasert" as dairy cream. A newer release reads new lines correctly,
but a stored line keeps its link while its text is unchanged.
`relink-recipe-lines.mjs` corrects chosen lines once. It is not part of the
application and nothing runs it automatically. Its behaviour is tested in
`packages/shared-server/__tests__/ingredients/relink-recipe-lines.test.ts`.

## Before running against production

- The owner has approved this run.
- The release being repaired to (dinner.5) is deployed, and there is a current
  verified backup recovery point.
- The ingredient catalogue has refreshed since that release first started. The
  spellings and foods a release adds arrive with a catalogue refresh, which is
  queued at startup and runs nightly, not during startup itself; until then a
  preview does not use them. The server logs `Ingredient catalogue seed applied`
  when it has.

## Running it

The script is piped into the running Norish container, which has the code and the
database settings it needs. `tee -a` appends everything to a log, so a later run
never overwrites an earlier undo record:

```sh
relink() {
  docker exec -i -w /app/apps/web <norish container> \
    node --import /app/compiled-workspace-hooks.mjs --input-type=module - "$@" \
    < tooling/remediation/relink-recipe-lines.mjs \
    | tee -a relink-dinner5.log
}
```

1. **Preview.** `relink preview <recipeId>...` writes nothing. A recipe's id is
   the last part of its page address. Each line that would change is listed as
   `CHANGE` with its Ingredients before and after. A line listed as `MANUAL` has
   text naming no food the catalogue knows: the tool leaves it alone, and a person
   matches it in the recipe editor. The last line of output is the `PLAN` record.
2. **Choose.** Pick the line ids that are wrong now and right afterwards. Leave
   out any line someone matched to an Ingredient on purpose.
3. **Apply.** `relink apply '<PLAN record>' <lineId>...` makes exactly the changes
   the preview showed, for the chosen lines only. It creates no Ingredient. It
   prints an `UNDO` record of those lines' links before and after, then
   `APPLIED`. Keep the log.

   If any chosen line's text, amount or links changed since the preview, or it now
   reads differently, nothing is written; run the preview again. The same holds if a
   spelling in the record was moved to another Ingredient (a merge or a split on the
   Ingredients page), whether it is one the line would keep or one it would lose.
   Renaming an Ingredient does not count: it is the same Ingredient. Running the
   same apply twice is refused the same way and prints no new `UNDO` record. An
   `UNDO` record with no `APPLIED` after it means the write may not have committed:
   preview again to see.

4. **Review the groceries.** On the accepted week, choose **Update groceries** and
   read the preview before applying it. Rows that are open and unedited follow the
   corrected lines. Rows already bought, edited or removed are never changed:
   each correction they block is listed under **Needs your attention** with the
   reason. Work through that list by hand:
   - _Not added_: add the item if it is still needed.
   - _No longer in the recipes_ (a wrong item such as peaches): remove it from
     the list if you do not need it.
   - _Changed in the recipes_: adjust the item, or add the difference.

## Undoing

`relink restore '<UNDO record>'` puts the old links back for every line in the
record; add line ids to restore only those. It is refused, writing nothing, if any
of those lines was changed since the repair, or a spelling in the record now means
another Ingredient, so a later manual correction is never overwritten. Then choose **Update groceries** again and review: the same grocery
rules apply in reverse. For anything more than that, restore from the recovery
point.

## What a repair does not change

Grocery rows, recurring groceries, pantry contents and recipe text are not
touched. The tool cannot tell a link someone chose on purpose from a wrong one, so
it writes only the lines you name. A relinked line no longer matches an estimated
nutrition share recorded for its old food (undo restores the match), and pages
already open show the change after a reload. An Ingredient that an older release created (such as a household's own
"Kraft", "Kruspersille" or "Grønnsakbuljong") stays in the catalogue; merge or
delete it on the Ingredients page if it is unwanted. A household's own spelling
wins over the catalogue's, so such a line keeps reading as that household's own
food until it is merged into the catalogue's. Merge first, then preview. Merging
into a catalogue food needs a server admin account.

A line's stored unit is part of its text as it was parsed. A line imported before
dinner.5 as "tablett Grønnsaksbuljong" with no unit keeps that name; edit it in
the recipe editor if it should count tablets.

## A Pantry entry that is its own food ("Koriander frisk")

Before dinner.5 the catalogue had no spelling for fresh coriander written without a comma, so
"Koriander frisk" became a food of the household's own with no parent, and the Pantry entry for it
did not cover a grocery "Koriander". The added spellings fix new entries only: a household's own food
wins over a catalogue spelling, so the existing entry keeps its own food. Nothing here changes it
automatically. Either correction touches only that food, and the grocery rows are not rewritten
(whether one is in the Pantry is worked out when the list is shown):

- **In the app, no administrator.** Remove the "Koriander frisk" entry from the Pantry and add
  "Koriander". The household's own food stays in the catalogue, unused.
- **Merge, by a server administrator.** On the Ingredients page merge the household's "Koriander
  frisk" into the catalogue's coriander. Its spellings, recipe lines and Pantry entry then mean
  coriander, and the household's own food is gone. If the Pantry already held "Koriander", the two
  entries become one. Only that spelling is merged: another own variant ("Frisk koriander") needs its
  own merge. A wrong merge is undone by moving the spelling back out into a new food of its own: the
  spelling, recipe lines and grocery rows go back, but a Pantry entry that was merged into an
  existing one does not.

Both are tested in `packages/shared-server/__tests__/ingredients/norwegian-lines.test.ts` (the
first only as far as a new entry goes). Other spellings such as "Basilikum frisk" are not added and
stay foods of their own.

## What needs no repair

- **Tap water** already on the list from a weekly menu leaves it at the next
  **Update groceries**, if the row is open and unedited; a bought or edited row
  stays and is listed under **Needs your attention**.
- **Grouping**, amount formatting and counts are computed when shown.
