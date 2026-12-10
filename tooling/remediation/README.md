# Repairing recipe lines read wrongly before dinner.4

Releases before `v0.28.0-beta-dinner.4` could link a recipe line to the wrong
Ingredient ("Linser, røde, ferske" read as lentils and peach). dinner.4 reads new
lines correctly, but a stored line keeps its link while its text is unchanged.
`relink-recipe-lines.mjs` corrects chosen lines once. It is not part of the
application and nothing runs it automatically.

Running it against production needs the owner's approval for that run, with
dinner.4 already deployed and a current verified backup recovery point.

The script is piped into the running Norish container, which has the code and the
database settings it needs:

```sh
relink() {
  docker exec -i -w /app/apps/web <norish container> \
    node --import /app/compiled-workspace-hooks.mjs --input-type=module - "$@" \
    < tooling/remediation/relink-recipe-lines.mjs
}
```

1. **Preview.** `relink preview <recipeId>...` lists each line of those recipes
   that would now read differently. It writes nothing. A recipe's id is the last
   part of its page address.
2. **Choose.** Pick the line ids that are wrong now and right afterwards. Leave
   out any line someone matched to an Ingredient on purpose.
3. **Apply.** `relink apply <lineId>...` reads those lines again, as if just
   typed, so a food the catalogue lacks is created. It first prints a `To undo`
   record. Save it.
4. **Review the groceries.** On the accepted week, choose **Update groceries** and
   read the preview before applying it. Rows that are open and unedited follow the
   corrected lines. Completed, edited and deleted rows are listed as kept and are
   not changed; a line whose number of foods changed keeps all its rows if any of
   them was acted on, so remove a leftover wrong row by hand.

## Undoing

`relink restore '<the To undo record>'` puts the old links back. Then choose
**Update groceries** again and review: the same rules apply in reverse. For
anything more than that, restore from the recovery point.

An Ingredient that `apply` created stays in the catalogue after an undo.
