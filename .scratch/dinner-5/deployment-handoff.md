# dinner.5 deployment handoff

Prepared 2026-12-11 after PR #9 merged. Nothing here has been run: no tag, image, deployment or
production change exists yet. Each step below needs the owner's authorization.

## Release revision

- Source: `Larsmara/norish` `main` at `fe65b2b2efaa39846016cf63607f21651ea0efa9` (squash of PR #9, parent `fa10cd64e`, the dinner.4 release).
- Its tree is identical to the reviewed and tested branch head `f17607c8e`. Code was last changed in `00785312f`; everything after is documentation.
- Tag to create: `v0.28.0-beta-dinner.5` on exactly that commit. This note, if merged later, moves `main` past the release; tag `fe65b2b2e`, not `main`.
- `norish-mcp` (deployed `50189c3cc`) needs no change. Do not redeploy it.

## Build and publish (owner, local release)

From a clean checkout of exactly that commit, with no production environment files:

```bash
git fetch origin && git checkout --detach fe65b2b2efaa39846016cf63607f21651ea0efa9
git tag v0.28.0-beta-dinner.5 fe65b2b2efaa39846016cf63607f21651ea0efa9
git push origin v0.28.0-beta-dinner.5
bash tooling/github/local-release.sh v0.28.0-beta-dinner.5
```

The script runs the full gates, builds the image, checks both migration journals before and after a
restart, and prompts before pushing `ghcr.io/larsmara/norish:v0.28.0-beta-dinner.5`. Never move a
published tag. Record the digest and source SHA in the infrastructure change. Then pin the digest in
`platform/norish/compose.yaml` through a reviewed infrastructure PR and deploy the Norish stack only
through Komodo, as for dinner.4 (#206).

## Before deploying

1. Backup status OK and a recent Norish recovery point (infrastructure backup tooling). Do not restore onto production to test.
2. Note the current digest, which is the rollback target: the dinner.4 pin in `platform/norish/compose.yaml` (`v0.28.0-beta-dinner.4@sha256:159f87ee49e6aae6d2dfb9f73a4f7b8aa0c3154a5575f5744c29298209a1bfd3`).
3. Confirm weekly planning stays disabled.

## Upgrade considerations

- No database migration; no stored recipe line, grocery row or Pantry entry is rewritten at startup. Resolver version stays 12 (no startup merge of household foods).
- The catalogue refresh at startup adds the new spellings (including fresh coriander) and plant-based cream; production is at seed corrections version 5 and receives them. The nightly refresh does the same.
- An administrator who edited the ingredient words or units keeps their version and gets neither the descriptors nor the tablet unit.
- Recipe lines already stored wrongly stay wrong until the owner runs the repair (`tooling/remediation/README.md`: preview, choose, apply, undo). Optional; leave out any line the household matched on purpose.
- The existing Pantry entry "Koriander frisk" keeps its own food. The owner removes and re-adds it as "Koriander", or a server administrator merges that food into coriander on the Ingredients page.
- Deploying does not touch the Oda cart, W51 data or scheduling.

## Rollback

No database change to undo. Revert the Norish pin in `platform/norish/compose.yaml` to the dinner.4 digest through a reviewed infrastructure PR and redeploy that stack. The added spellings stay in the catalogue; dinner.4's refresh removes plant-based cream if nothing uses it. A repair that was applied is undone with the tool's restore step (its undo record), and a household food merged into coriander is undone by moving the spelling back out (a Pantry entry merged into an existing one is not restored). Do not restore the database for a rollback of this release.

## W51 acceptance checklist (after deployment; read-only unless the owner chooses a repair)

Do not reset W51, run the obsolete remediation plan, change the Oda cart or enable scheduling.

- [ ] App starts healthy; existing W51 grocery rows keep their ids, versions and manual edits.
- [ ] "Muskatnøtt, malt" imports as nutmeg alone; "Tacomiks, krydder" and "Fløte, plantebasert" each read as one food (a new import or a test recipe, not a change to W51 recipes).
- [ ] "tablett Grønnsaksbuljong" shows 1 tablet, localized.
- [ ] Rows differing only in size or grade ("extra virgin" olive oil) show as one group, with their own names kept.
- [ ] Cream in the Pantry does not mark plant cream; salt does not mark sea salt.
- [ ] A weekly preview adds no tap water; manual water is untouched.
- [ ] The weekly preview lists every change with recipe and quantity; an accepted week links to its dinner editor.
- [ ] Pepper icon is peppercorns; a failing picture shows the fallback.
- [ ] New Pantry entry "Koriander frisk" (test) reads as coriander; the existing entry is corrected by the owner as above, then coriander shows "In pantry".
- [ ] Optional repair: preview lists only the wrong lines; apply only the chosen ones; re-preview is empty; **Update groceries** reviewed.
- [ ] Accepted as documented, not defects: Oda cooking time (W51-04, deferred), descriptor limits in `DOWNSTREAM.md`, intentional "specific covers generic" Pantry behaviour (W51-01, 05, 11).
- [ ] Owner records acceptance in the Mimir handover.
