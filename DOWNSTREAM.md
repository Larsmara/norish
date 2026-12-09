# Downstream fork notice

This is a downstream fork of [Norish](https://github.com/norish-recipes/norish) (AGPL-3.0), based on
upstream `v0.28.0-beta`. It adds an optional weekly dinner planning mode on the dashboard.

- Corresponding source for the running build: <https://github.com/Larsmara/norish> (tag = image tag).
- Licence and upstream copyright are unchanged; see `LICENSE`.
- Patch series: a new `weekly_menu_items` table, its own migration folder
  (`packages/db/src/migrations-weekly-menu`, journal table `__downstream_migrations`, applied after the
  upstream migrations), a `weeklyMenu` tRPC router and `apps/web/features/weekly-menu`. Upstream files
  touched are small wiring changes only.
- Weekly dinner portions: new and existing weekly entries default to two target servings. Use the portion controls on a dinner card to change its target without editing the recipe yield. The weekly API returns both `targetServings` and the original `servings`; the native calendar remains unchanged. Weekly grocery aggregation is a separate feature.
- Recipe origin: newly created editor recipes and normal URL imports receive the native `Manual` tag; explicitly identified AI URL imports receive `AI imported`. Existing and reused recipes are not relabelled. Origin tags are editable catalogue labels, not authorization or deletion evidence.
- Image imports: decode HTML-escaped signed query separators and try source-page image candidates when the structured parser yields no stored image. Existing image security and size limits remain in force.
- Releases: `v*-dinner.*` tags use full verification. Manual Downstream Release from `main` accepts an existing tag and defaults to full; uncheck Publish image for a verification-only run. Focused UI is opt-in and limited to the three existing weekly-menu UI components against immutable fully verified dinner.1 (run 47879154893); only exact reviewed release workflow/docs changes are also permitted. Any upstream, dependency, backend, migration, test or other change requires full verification. Refresh the pinned baseline and upstream-version guard explicitly after a fully verified upstream upgrade. Focused mode checks format/lint/types, weekly-menu unit tests and the weekly dinner browser spec; all modes build once, smoke-test the image, then optionally publish the tested image. Existing pnpm-store caching is reused. No automatic deployment.

For a focused release, avoid launching a redundant automatic full run: create the tag at the intended `[skip ci]` candidate and confirm that no full tag run started before dispatching focused mode from `main`. If a full release is already running, use its result instead. Do not move published tags. To exercise the new workflow safely, dispatch an existing tag with **Publish image** unchecked. The existing full run remains valid for its exact source, but the new workflow is not runtime-proven until a verification-only run succeeds.
