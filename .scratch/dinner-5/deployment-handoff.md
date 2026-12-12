# dinner.5 deployment handoff

Prepared 2026-12-11 after PR #9 merged. Nothing here has been run: no tag, image, deployment or
production change exists yet. Each step below needs the owner's authorization.

## Release revision

- Source: `Larsmara/norish` `main` at `fe65b2b2efaa39846016cf63607f21651ea0efa9` (squash of PR #9, parent `fa10cd64e`, the dinner.4 release).
- Its tree is identical to the reviewed and tested branch head `f17607c8e`. Code was last changed in `00785312f`; everything after is documentation.
- Tag to create: `v0.28.0-beta-dinner.5` on exactly that commit. This note, if merged later, moves `main` past the release; tag `fe65b2b2e`, not `main`.
- `norish-mcp` (deployed `50189c3cc`) needs no change. Do not redeploy it.

## Build and publish (owner, local release)

Owner-operated release only, using the approved rootful Docker build context (not the production rootless runtime). Verify host, user, repository origin, toolchain and a clean checkout before running these commands. Use a separate shell, with `set -euo pipefail`; do not pipe the interactive release script through a heredoc. No production environment files.

```bash
git fetch origin --tags
# Stop if the local or remote release tag already exists; never move it.
! git show-ref --verify --quiet refs/tags/v0.28.0-beta-dinner.5 || exit 1
# Verify remote absence with git ls-remote --exit-code; only status 2 means no match.
if git ls-remote --exit-code origin refs/tags/v0.28.0-beta-dinner.5; then exit 1; else test "$?" -eq 2 || exit 1; fi
git checkout --detach fe65b2b2efaa39846016cf63607f21651ea0efa9
test -z "$(git status --porcelain)" || exit 1
# Check the registry using the same authenticated owner Docker context as the release script.
# Only a verified manifest-not-found result permits proceeding; auth/network errors are blockers.
if output=$(sudo docker manifest inspect ghcr.io/larsmara/norish:v0.28.0-beta-dinner.5 2>&1); then
  echo 'Release image already exists; stop.' >&2; exit 1
elif ! printf '%s\n' "$output" | grep -Eiq 'manifest unknown|no such manifest|manifest.*not found'; then
  printf '%s\n' "$output" >&2; exit 1
fi
git tag v0.28.0-beta-dinner.5 fe65b2b2efaa39846016cf63607f21651ea0efa9
git push origin v0.28.0-beta-dinner.5
bash tooling/github/local-release.sh v0.28.0-beta-dinner.5
```

The script runs the full gates (including both browser projects; do not bypass a failed gate or use the dinner.3 reuse mode), builds the image, checks both migration journals before and after a
restart, and prompts before pushing `ghcr.io/larsmara/norish:v0.28.0-beta-dinner.5`. Never move a
published tag. Record the digest and source SHA in the infrastructure change. Then pin the digest in
`platform/norish/compose.yaml` through a reviewed infrastructure PR and deploy the Norish stack only
through Komodo, as for dinner.4 (#206).

## Before deploying

1. Backup status OK and a recent Norish recovery point (infrastructure backup tooling). Do not restore onto production to test.
2. Note the current digest, which is the rollback target: the dinner.4 pin in `platform/norish/compose.yaml` (`v0.28.0-beta-dinner.4@sha256:159f87ee49e6aae6d2dfb9f73a4f7b8aa0c3154a5575f5744c29298209a1bfd3`).
3. Confirm weekly planning stays disabled.
4. Before deployment, verify dinner.4 can start and read a representative synthetic database upgraded by the exact dinner.5 image, including the catalogue refresh; check recipe, grocery and pantry references and migration journals. Exercise the downgrade and record its evidence. This compatibility test has not yet been performed. The release script's clean-install smoke test is not a downgrade test.

## Upgrade considerations

- No database migration; no stored recipe line, grocery row or Pantry entry is rewritten at startup. Resolver version stays 12 (no startup merge of household foods).
- The catalogue refresh at startup adds the new spellings (including fresh coriander) and plant-based cream; production is at seed corrections version 5 and receives them. The nightly refresh does the same.
- An administrator who edited the ingredient words or units keeps their version and gets neither the descriptors nor the tablet unit.
- Recipe lines already stored wrongly stay wrong until the owner runs the repair (`tooling/remediation/README.md`: preview, choose, apply, undo). Optional; leave out any line the household matched on purpose.
- The existing Pantry entry "Koriander frisk" keeps its own food. The owner removes and re-adds it as "Koriander", or a server administrator merges that food into coriander on the Ingredients page.
- Deploying does not touch the Oda cart, W51 data or scheduling.

## Rollback

Application rollback is distinct from complete database-state rollback. There is no new schema migration, but the catalogue refresh and seed correction state are persistent writes. The version gate uses inequality, so dinner.4 can rerun its version-5 corrections on a version-6 database; the existing correction moves are identical in the two source revisions, but that is not runtime proof of downgrade compatibility. Revert the Norish pin in `platform/norish/compose.yaml` to the dinner.4 digest through a reviewed infrastructure PR and redeploy that stack. Added spellings may persist and a later refresh may remove unused seeded foods; do not assume byte-for-byte restoration or claim a verified rollback before the isolated downgrade check. A repair that was applied is undone with the tool's restore step (its undo record), and a household food merged into coriander is undone by moving the spelling back out (a Pantry entry merged into an existing one is not restored). Do not automatically restore the database for an application rollback. If data integrity is affected, stop and use the separately authorized recovery procedure with the verified recovery point.

## W51 acceptance checklist (after deployment)

Do not reset W51, run the obsolete remediation plan, change the Oda cart or enable scheduling.

### Read-only baseline and post-deploy checks

- [ ] Capture baseline before deployment; app starts healthy and existing W51 grocery IDs, versions, quantities and manual/completed state match baseline.
- [ ] Both MCP integrations return the same native shopping-list groups and source rows; compare normalized output rather than ordering.
- [ ] Grocery group counts match visible groups in grouped mode and individual rows in ungrouped mode; amounts retain up to three locale-aware decimals (e.g. 0,25, not 0,3), without unnecessary zeros.
- [ ] Accepted week links to the correct finalized dinner editor; inspect without editing.
- [ ] Existing preview can be inspected without writes; confirm counts, recipe origins and actual current conflict quantities where applicable.

### Separately authorized temporary tests and corrections

Do not create recipes, pantry entries, edit servings, remove groceries or apply reconciliation without explicit owner approval. Use isolated fixtures where possible; do not change the accepted W51 proposal. Capture the baseline, identify the exact rows affected, review previews, restore intended servings, and verify the resulting state.

- [ ] "Muskatnøtt, malt" imports as nutmeg alone; "Tacomiks, krydder" and "Fløte, plantebasert" each read as one food (a new import or a test recipe, not a change to W51 recipes).
- [ ] "tablett Grønnsaksbuljong" shows 1 tablet, localized.
- [ ] Rows differing only in size or grade ("extra virgin" olive oil) show as one group, with their own names kept.
- [ ] Cream in the Pantry does not mark plant cream; salt does not mark sea salt.
- [ ] A weekly preview adds no tap water; manual water is untouched.
- [ ] With owner approval, repeat W51 cod 2→4→2 serving reconciliation; preview every operation, recipe and actual current conflict quantity, verify explicit apply, stable IDs, expected version increments only for automatic changed rows, and preservation of manual milk, rice, garlic and completed onions. Verify both MCP reads agree after each apply and a final no-op preview. Re-establish expected baseline after any approved correction first.
- [ ] Deliberate removal, candidate discard and stale preview rejection: use isolated fixtures, or a separately approved disposable production test; confirm removed rows stay protected and stale preview cannot apply.
- [ ] Pepper icon is peppercorns; a failing picture shows the fallback.
- [ ] Verify exact coriander spelling in an isolated new-entry fixture (existing household spelling can shadow the new alias). With owner approval remove only the existing "Koriander frisk" pantry entry and add "Koriander"; verify grocery presence and no unrelated changes. Prefer this narrow UI correction to a broader ingredient merge.
- [ ] Optional repair: preview lists only the wrong lines; apply only the chosen ones; re-preview is empty; **Update groceries** reviewed.
- [ ] Accepted as documented, not defects: Oda cooking time (W51-04, deferred), descriptor limits in `DOWNSTREAM.md`, intentional "specific covers generic" Pantry behaviour (W51-01, 05, 11).
- [ ] Owner records acceptance in the Mimir handover.
