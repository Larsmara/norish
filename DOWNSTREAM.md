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
