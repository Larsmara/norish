# Downstream fork notice

This is a downstream fork of [Norish](https://github.com/norish-recipes/norish) (AGPL-3.0), based on
upstream `v0.28.0-beta`. It adds an optional weekly dinner planning mode on the dashboard.

- Corresponding source for the running build: <https://github.com/Larsmara/norish> (tag = image tag).
- Licence and upstream copyright are unchanged; see `LICENSE`.
- Patch series: a new `weekly_menu_items` table, its own migration folder
  (`packages/db/src/migrations-weekly-menu`, journal table `__downstream_migrations`, applied after the
  upstream migrations), a `weeklyMenu` tRPC router and `apps/web/features/weekly-menu`. Upstream files
  touched are small wiring changes only.
- Weekly dinner portions: new and existing weekly entries default to two target servings. Use the portion controls on a dinner card to change its target without editing the recipe yield. The weekly API returns both `targetServings` and the original `servings`; the native calendar remains unchanged. The grocery list groups the generated rows (see dinner.4 below).
- Recipe origin: newly created editor recipes and normal URL imports receive the native `Manual` tag; explicitly identified AI URL imports receive `AI imported`. Existing and reused recipes are not relabelled. Origin tags are editable catalogue labels, not authorization or deletion evidence.
- Image imports: decode HTML-escaped signed query separators and try source-page image candidates when the structured parser yields no stored image. Existing image security and size limits remain in force.

## dinner.5

What changes for the household:

- **Norwegian descriptors.** A word after a comma that describes the food no longer becomes a second food: "Muskatnøtt, malt" is nutmeg, "Rømme, lett" is sour cream, "Pepper, sort" is black pepper, "Olje, raps" is rapeseed oil. This holds after any food name, for a list of words including "fet", "mager", "sur", "små", "malte" and "tint", several of which name a food in another language. Lists of foods are still read as lists. The words are the `descriptors` of the ingredient words configuration.
- **Added names.** Norwegian spellings of chicken and vegetable stock are one food each, and so are fresh coriander written "koriander frisk" or "koriander fersk" (either order). Plant-based cream is its own food, so cream in the Pantry no longer marks it.
- **Tablets** are a counted unit.
- **Grouping.** Rows of one food that differ only in being large or small, "extra virgin" or "med kvern" are shown as one item. Other qualifiers ("rød", "fersk", "medium") stay apart.
- **Tap water** is no longer added to the grocery list from a weekly menu. Water added by hand, and bought water such as coconut water, are unaffected.
- **Amounts** keep up to three decimals, without trailing zeros (0.25 no longer shows as 0.3). The web recipe ingredient lists write them in the reader's number format. Calculations are unchanged.
- **Grocery counts** show the items visible in the grouped view, and rows in the flat view.
- **Weekly grocery preview** lists every change with its recipe, says how many there are, and for a row it leaves alone shows what is on the list now beside what the recipes ask for. Applying is still explicit.
- **Editing an accepted week.** The accepted week has **Edit this week's dinners**, which opens the dinner editor on that week. The accepted proposal itself stays closed.
- **Icons.** Pepper shows peppercorns rather than a bell pepper, which now has that picture itself. A picture that fails to load shows the fallback icon.

Upgrading:

- No database migration. The upstream files edited for the screen changes are `format-amount.ts`, `unit-localization.ts`, `ingredient-icon.tsx`, `grouped-store-section.tsx` and the three recipe ingredient views.
- No stored recipe, ingredient link or grocery row is rewritten at startup.
- The added spellings and plant-based cream arrive with the catalogue refresh queued at startup (or the nightly one).
- An administrator who has edited the ingredient words or units keeps their version, and so gets neither the descriptors nor the tablet unit until they add them.
- Lines already stored with a wrong Ingredient stay wrong until repaired by hand: see [tooling/remediation](tooling/remediation/README.md).
- Rolling back the image to dinner.4 needs no database change. The added spellings stay in the catalogue; dinner.4's catalogue refresh removes plant-based cream if nothing uses it by then.

Known limits:

- Only listed words are descriptors. Another word that names a food in some language can still read as a second food.
- A word that is a food in the same language as the name before it still reads as a list: "Egg, malt" is egg and malt, because both are English too. "Pepper, malt", "Pepper, sort" and "Paprika, krydder" are spelled in the catalogue.
- "glass" is not a descriptor, because it is Swedish for ice cream: "Pesto, glass" can read as pesto and ice cream.
- The words apply whatever the recipe's language, so in rare lines a listed word that is a real item elsewhere is read as a description ("Mehl, malt" loses the malt).
- A household's own food, created by an earlier release, still wins over a spelling added here. A Pantry entry already made for such a food (such as "Koriander frisk") keeps its own food, which covers nothing else, until the household removes and re-adds the entry as "Koriander", or a server administrator merges that food into coriander on the Ingredients page; see [tooling/remediation](tooling/remediation/README.md).
- An instance that already ran an earlier dinner.5 build (the seed corrections already at version 6) does not receive the added spellings until its catalogue file changes; production is at version 5 and does.
- Other "herb frisk" spellings without a comma ("Basilikum frisk") are still unknown foods of their own.

## dinner.4

What changes for the household:

- **Norwegian ingredient names.** Words after a comma that only describe a food no longer become a second food ("Linser, røde, ferske" is lentils, no longer lentils and peach): a plural ending is only guessed there if the matched food's own language uses it. A later word that is a kind of the first food names that kind ("Pasta, spaghetti" is spaghetti, "Salt, havsalt" is sea salt, "fisk, laks" is salmon). Every other listed food is still read ("Salt, pepper" is both), as are joined foods ("Salt og pepper") and alternatives ("Smør eller olje"). Two spellings are added to the catalogue: "kraft, kylling" (chicken stock) and "kruspersille" (parsley). `pk` is a known unit.
- **One shopping workspace.** The accepted week has an **Update groceries** button that opens the grocery list with a preview of the changes; nothing is written until it is applied. The separate grocery list inside weekly planning is gone.
- **Corrections to bought, edited or removed rows are shown, not made.** Where a recipe change would affect such a row, the preview lists it under **Needs your attention**, with what changed, why Norish leaves it alone and what to do. Reordering the foods in a line changes nothing.
- **Pantry is advisory.** Every requirement goes on the list; a row whose food the Pantry keeps is marked **In pantry**. Exclusions made by earlier releases still hold.
- **Grouping.** Rows naming the same Ingredient are shown as one item with a total of what is still to buy, where their units convert. Each recipe's row stays underneath.
- **Candidates.** Removing a candidate hides it at once; an imported recipe nobody kept is still cleaned up only on acceptance, and adding it again brings it back. **Dinner** and **Save recipe** are checkboxes.
- **Readback.** `groceries.shoppingList` returns the same grouping the list shows; `norish-mcp` exposes it as `get_shopping_list`.

Upgrading:

- One additive migration, `0004_weekly_proposal_removed` (a `removed` column, default false). It runs at startup. No stored recipe, ingredient link or grocery row is rewritten.
- Deploy Norish before the `norish-mcp` image that calls `groceries.shoppingList`.
- The two added spellings arrive with the next nightly ingredient catalogue refresh after the upgrade, not at startup.
- Rolling back the image to dinner.3 needs no database change; candidates removed under dinner.4 would show again, unselected.
- Lines already stored with a wrong Ingredient stay wrong until repaired by hand: see [tooling/remediation](tooling/remediation/README.md).

Known limits:

- The ingredient catalogue has no Norwegian name for some foods ("røde linser"), so a line reads as the broader food (lentils) and keeps its written name.
- A household's own food, created by an earlier release, still wins over a spelling added here.
- A comma list that names a group and then a member ("fruit, apple") reads the member alone.

## Downstream releases (owner-approved local execution, 2026-12-09)

Run full verification, Docker build, migration/boot smoke tests and publication on the local development server. GHCR remains the registry; Komodo deploys digest-pinned images through reviewed infrastructure changes. Hosted workflows remain available as fallback, not required in addition. No new runner or authority is required.

One command (preflight, tag, then `local-release.sh`; every refusal happens before the immutable tag exists):

```bash
bash tooling/github/release.sh v0.28.0-beta-dinner.N <40-hex source sha on origin/main>
```

It refuses an unclean tree, a source not on `origin/main`, an existing local or remote tag, an existing registry image or a registry error, and asks you to type the tag before tagging. `local-release.sh` still performs every build, test, smoke and publish gate and its own publish confirmation. The manual steps below remain valid.

Create and push an immutable release tag on the reviewed source. Run from a clean checkout of that exact source tree with the installed Node/pnpm/uvx toolchain, Playwright host dependencies and existing owner Docker/GHCR access. Do not use a checkout with local production environment files. For future tags containing the script:

```bash
bash tooling/github/local-release.sh v0.28.0-beta-dinner.4
```

For dinner.3 only, source predates the script. Locally verified f6eb404 and merged 854c3ab have identical Git trees (a5d4141). Reuse is restricted to that exact tag, commit and tree, and still runs the full workspace build, Wrangler check and all image checks. From the clean original candidate checkout, fetch main and the tag:

```bash
git fetch origin main --tags
git show origin/main:tooling/github/local-release.sh > /tmp/norish-local-release.sh
bash /tmp/norish-local-release.sh v0.28.0-beta-dinner.3 reuse-dinner3
```

The script builds from tracked source, starts disposable isolated services, checks both migration journals before and after restart, and prompts before pushing the exact tested image. Existing registry authentication must be available to the owner Docker client; do not expose credentials. Never move published tags or overwrite existing image tags. Record digest and source SHA in the deployment PR. Full gates remain mandatory for subsequent releases; no generic skip option. A GitHub release record is not container publication.
