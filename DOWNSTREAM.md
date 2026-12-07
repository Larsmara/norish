# Downstream fork notice

This is a downstream fork of [Norish](https://github.com/norish-recipes/norish) (AGPL-3.0), based on
upstream `v0.28.0-beta`. It adds an optional weekly dinner planning mode on the dashboard.

- Corresponding source for the running build: <https://github.com/Larsmara/norish> (tag = image tag).
- Licence and upstream copyright are unchanged; see `LICENSE`.
- Patch series: a new `weekly_menu_items` table, its own migration folder
  (`packages/db/src/migrations-weekly-menu`, journal table `__downstream_migrations`, applied after the
  upstream migrations), a `weeklyMenu` tRPC router and `apps/web/features/weekly-menu`. Upstream files
  touched are small wiring changes only.
- Releases: pushing a `v*` tag runs the compatibility check and publishes a linux/amd64 image to
  `ghcr.io/larsmara/norish`. Upstream releases are merged manually; nothing is rebased or deployed
  automatically. Upstream release workflows should be disabled in the fork's Actions settings.
