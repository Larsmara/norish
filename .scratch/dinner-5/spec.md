# dinner.5 — correctness and usability

Scope: owner-approved Explore decisions Q1–Q16 (Mimir `d7b78e8601674854ad0a2220a243eb78`), from the
dinner.4 W51 acceptance round. Base: `fa10cd64e`.

## Preserve (regression)

Native import, images and tags; proposal acceptance, save-only and cleanup; recipe yield separate from
target servings; grocery reconciliation with stable row ids and version increments; manual, edited,
done and removed rows protected; stale preview tokens refused; preview writes nothing; both MCPs read
the same list. No new service, no second ingredient or aggregation engine, no proposal reopening.

## Root causes

Reproduced on `fa10cd64e` with the Open Food Facts taxonomy and the exact ingredient lines of the
seven W51 recipes (public Oda pages).

| Finding | Status | Cause |
| --- | --- | --- |
| W51-03 "tablett Grønnsaksbuljong" has no unit | confirmed | the units map has no tablet |
| W51-06 "Muskatnøtt, malt" is nutmeg and malt | confirmed | a comma piece meaning "ground" is also a food |
| W51-07 "Tacomiks, krydder" is two items | confirmed | first food unknown, "krydder" (spice) is a food |
| new: "Rømme, lett" is sour cream and milk | confirmed | same, through a guessed plural |
| new: "Pepper, sort" is pepper and beer | confirmed | same |
| new: "Olje, raps" is oil and rapeseed | confirmed | the catalogue lacks the spelling |
| W51-08 two olive oil rows | confirmed | grouping compares any comma name by its words, not its Ingredient |
| W51-09 plant cream "in pantry" from dairy cream | confirmed | "Fløte, plantebasert" reads as cream; the catalogue has no plant cream |
| W51-02 chicken stock mismatch | confirmed | only "kraft, kylling" is spelled; "kyllingkraft"/"kyllingbuljong" are unknown. Same for vegetable stock |
| W51-11 salt does not cover sea salt | intended (Q3) | a generic food never covers a specific one |
| W51-01, W51-05 | intended | a specific food covers the generic one |
| W51-04 time differs from Oda's search | **deferred** | Oda publishes two different times; Norish imports the structured one. Evidence below |
| W51-10 fresh coriander not "in pantry" | **unverified** | depends on the household's pantry entry. One possible cause reproduced, see below |
| W51-16 water on the list | confirmed, change approved (Q6) | water is an ordinary requirement |
| W51-14, W51-12, W51-13, W51-15, W51-17–20 | see ticket 02 | UI |

## Acceptance criteria

### Ingredient reading (Q1, Q10, Q11)
1. "Muskatnøtt, malt", "Tacomiks, krydder", "Rømme, lett", "Pepper, sort" and "Olje, raps" each name
   one food. The line's text is stored unchanged.
2. "Salt, pepper", "Salt og pepper", "Smør eller olje", "Pasta, spaghetti" and "Salt, havsalt" read
   as before. A listed descriptor is ignored after any first food, unless the word is a food in the
   same language as that name ("chocolate, malt").
3. "Fløte, plantebasert" is a plant cream, not cream or a kind of it.
4. "Kraft, kylling", "kyllingkraft" and "kyllingbuljong" are one food; so are "grønnsaksbuljong" and
   "grønnsakbuljong".
5. "1 tablett Grønnsaksbuljong" has amount 1 and a localized, count-based tablet unit.

### Grouping (Q2)
6. Rows of one Ingredient whose comma pieces only say size or grade ("extra virgin", "liten",
   "med kvern") are one group, per store, aisle and convertible unit.
7. Any other comma qualifier ("Linser, røde", "Paprika, rød", "Basilikum, fersk") stays apart.
8. Rows keep their own ids and names.

### Pantry (Q3)
9. Cream in the pantry does not mark plant cream; salt does not mark sea salt; sea salt marks salt.
   Advisory only: every requirement is still listed.

### Water (Q6, Q13)
10. Weekly generation adds no ordinary tap water ("Vann", "Vann, varmt", "kaldt vann", "water").
    Coconut water and other purchasable waters are listed.
11. A manually added water, and the pantry, are unaffected. An existing generated water row that is
    open and unedited is removed through the normal preview; a protected one is kept and reported.

### Display and workflow (Q4, Q5, Q7, Q12, Q14): ticket 02

## Existing household data (Q9)

Nothing is rewritten at upgrade. Stored lines are corrected only by the owner-run
`tooling/remediation/relink-recipe-lines.mjs` (preview, choose, apply, undo), then reviewed through
**Update groceries**. No W51 reset.

## Verification (Q15)

`pnpm lint`, `pnpm typecheck`, `pnpm test:run`, `pnpm build`, E2E; synthetic fixtures for removal,
discard, stale preview and manual protection; independent review. After an authorized deployment:
non-destructive owner acceptance on W51.

### Results, 2026-12-11

Implemented on `feat/dinner-5` from `fa10cd64e`, pull request #9. Not merged, not deployed.

| Work | Implemented | Tested | Independently reviewed |
| --- | --- | --- | --- |
| Ingredient reading, grouping, water, display and weekly preview | yes | yes | yes, two reviews |
| Descriptor handling after any food name, and its two follow-up fixes | yes | yes | yes |
| Repair tool for stored recipe lines | yes | yes, also run in a locally built image | yes (the image run came after) |
| Review fixes to conflict display, week link and repair records | yes | yes | yes |

Verification on `0ef7e1247`, the last code change: `format:check`, `lint`, `typecheck`, `test:run`
and `build` passed. E2E: 346 passed, 2 failed and 1 did not run because of one of them; those three
then passed three times each. The two failures (a phone picker, a recipe card menu) are in screens
this change does not edit and are taken to be intermittent. All 349 had passed on `a0db192f8`. The
repository reports no CI checks on the pull request.

The repair tool, run as its README says against an image built from `0ef7e1247` and a synthetic
database: the preview listed the two wrong lines, apply changed them, a second preview found
nothing, a second apply was refused, and restore brought both back. The image was built with Podman,
which needed two Dockerfile instructions rewritten (`COPY --parents`, a `RUN` heredoc), and the
command used `podman exec` for `docker exec`.

Found by review and fixed: raising the resolver's rung version would have re-run the startup pass
that can merge a household's own foods; a descriptor was lost once an unknown food had been learnt
from an English app; the descriptor list could drop a real item ("glass", a household food);
bracketed "sparkling" water counted as tap water; "medium" and "lite" counted as sizes; the
catalogue export gave Norish's own food as an Open Food Facts id; an apostrophe broke the pasted
repair record; a conflict hid the earlier amount once its row was gone.

Outstanding:

- Owner approval to merge, then separately to deploy.
- After deployment: owner acceptance on W51, and optionally the repair, run by the owner.
- Fresh coriander and the Pantry (W51-10): needs the production evidence listed below.
- Oda cooking time (W51-04): deferred, below.

`norish-mcp` needs no change.

## Descriptor coverage, 2026-12-11

The first version listed only the words seen in W51 and applied them only after a Norwegian,
Danish, Swedish or unknown first food. Measured against the full Open Food Facts taxonomy, 83
common food names each followed by one of 40 Norwegian words (3,320 lines):

| | lines read as two or more foods |
| --- | --- |
| first version | 385 |
| now | 14 (13 are "…, malt" after an English name, kept as a list; 1 is "paprika, sur") |

Two causes: the catalogue files many Norwegian food names only as English ("yoghurt", "egg",
"salt"), so the words never applied there; and ordinary adjectives and packaging words are foods in
other languages ("mager", "fin", "sur", "ekstra", "små" → butter, "ren" → reindeer). Both are handled in the existing mechanism: a longer word list, and a language test that
asks about both words. A wider run (174 words, 14,442 lines) left 97: 76 are "…, salt", a real
second food. The list was built from these runs, so its coverage of unseen words is unmeasured; the
reviewer's own sample found "malte", "kvast" and "neve" unlisted, now added.

A review of this change found two ways it dropped a real item from a list, both fixed: "glass" is
Swedish for ice cream, so it is no longer a descriptor ("Pesto, glass" can read as two foods); and a
food the household created under a listed word is kept after a name in another language. Accepted
limit: the words apply whatever the recipe's language ("Mehl, malt" loses the malt).

## Deferred: Oda cooking time (W51-04)

Deferred, not fixed. The seven recipe pages were fetched on 2026-12-11. `totalTime` is the
schema.org value in the page's JSON-LD, which Norish's import reads; "page" is the time printed under
the title.

| Oda recipe | `totalTime` | page |
| --- | --- | --- |
| 2674 pulled pork taco | 35 | 30 |
| 2835 blomkålsuppe med kikerter | 30 | 25 |
| 2951 piccata med reker | 40 | 25 |
| 3042 ovnsbakt torsk med pesto | 60 | 40 |
| 4823 BBQ-laks | 20 | 20 |
| 4840 kremet sitronkylling | 20 | 20 |
| 5066 alt-i-ett vegetarlasagne | 45 | 45 |

The two disagree for exactly four recipes, the number the acceptance round reported. The difference
is in what Oda publishes, so Norish imports what the page's structured data says. Preferring the
printed text would need an Oda-specific scraper, which Q8 (a concrete, proportionate fix only) does
not justify. Not established: which of the two Oda considers right, or that the household compared
against the printed value rather than Oda's search listing.

## Open: fresh coriander and the Pantry (W51-10)

Both W51 recipes that use it write plain "Koriander", which reads as coriander. Against the full
taxonomy, a Pantry entry typed as "Koriander", "Fersk koriander", "Koriander, fersk", "Frisk
koriander", "Korianderblader", "Fresh coriander" or "cilantro" covers that line. **"Koriander
fersk"** (no comma) does not: it becomes a new food with no parent. That is one way to get the
observed miss, not shown to be what happened, so nothing is changed.

Needed, read-only, from the Norish connector: `list_pantry` (the coriander entry's name,
`ingredientId` and `ancestorIds`) and `get_shopping_list` (name and `ingredientId` of the coriander
row). If the ids are equal, or the row's id is among the entry's ancestors, the fault is in the
screen; otherwise it is in how one of the two names was read.

