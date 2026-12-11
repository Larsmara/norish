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
| W51-04 time differs from Oda's search | intended | Oda's page shows one time and its structured data another, for exactly those four recipes; Norish imports the structured value. No fix (Q8) |
| W51-10 fresh coriander not "in pantry" | **unverified** | both recipe lines read as coriander; depends on the household's pantry entry. No fix without it |
| W51-16 water on the list | confirmed, change approved (Q6) | water is an ordinary requirement |
| W51-14, W51-12, W51-13, W51-15, W51-17–20 | see ticket 02 | UI |

## Acceptance criteria

### Ingredient reading (Q1, Q10, Q11)
1. "Muskatnøtt, malt", "Tacomiks, krydder", "Rømme, lett", "Pepper, sort" and "Olje, raps" each name
   one food. The line's text is stored unchanged.
2. "Salt, pepper", "Salt og pepper", "Smør eller olje", "Pasta, spaghetti" and "Salt, havsalt" read
   as before. A descriptor is ignored only after a Norwegian or unknown first food.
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

Implemented on `feat/dinner-5` from `fa10cd64e`. `format:check`, `lint`, `typecheck`, `test:run`,
`build` and all 349 E2E tests passed.

Independent review found one serious problem, fixed before that run: raising the resolver's rung
version would have re-run the startup pass that can merge a household's own foods. Also fixed: a
descriptor was lost once an unknown food had been learnt from an English app; bracketed "sparkling"
water counted as tap water; "medium" and "lite" counted as sizes when grouping; the catalogue
export gave Norish's own food as an Open Food Facts id. The fixes have tests but had no second
review.

Not deployed. Not verified: the owner acceptance on W51, and why fresh coriander was not matched by
the Pantry (it depends on the household's own pantry entry, which was not read), so nothing was
changed for it. Recipe time from Oda differs because Oda's structured data differs from its page;
nothing was changed for it either. `norish-mcp` needs no change.
