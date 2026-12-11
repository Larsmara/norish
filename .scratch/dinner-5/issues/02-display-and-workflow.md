# 02 — display and workflow

Status: resolved

See `../spec.md`. Owner-approved behaviour; source observations are at `fa10cd64e`.

## Amounts (Q12, W51-14: 0.25 shown as 0.3)
- One shared locale-aware formatter: up to 3 decimals, no trailing zeros, decimal mark by locale.
  `unit-localization`/`format-amount` use `toFixed(1)`/`toFixed(2)` today.
- Display only: no stored value, total or calculation changes. Fraction display mode keeps working.

## Counts (Q14, W51-12)
- The grocery header counts visible groups in the grouped view and rows in the ungrouped view.

## Icons (Q7, W51-13, W51-15)
- Consistent fallback icon, including when an icon image fails to load. Reproduce the cause first:
  grouped groceries appear to request a placeholder and the shared icon component has no
  image-error fallback; the observed cause is not confirmed.
- Pepper (the spice) must not show a bell-pepper icon. Reproduce first.
- A manual grocery with no quantity keeps today's behaviour (null shows as 1).

## Preview (Q5, W51-18, W51-19, W51-20)
- Show the full number of changes and every operation (a screenshot showed 8 of 12: all were applied,
  the list is a scroll container).
- Each change names its source recipe, so lines that look alike can be told apart.
- A conflict shows the row's actual current quantity beside what the recipes now ask for.
- Preview stays read-only; apply stays explicit; stale tokens and protections unchanged.

## Editing an accepted week (Q4, W51-17)
- The accepted proposal stays immutable.
- From it, a discoverable control opens the existing finalized weekly-dinners editor with that week
  selected.

## Acceptance
- Unit tests for the formatter, counts, icon fallback and preview data.
- E2E for the preview, the header count and the edit navigation.
- New strings in every locale (`pnpm test:run` checks keys), Norwegian written properly.

## Comments

2026-12-11: implemented and verified by the gates recorded in `../spec.md`. The web recipe lists
still round grams and millilitres of 10 or more to whole numbers (upstream behaviour). Mobile
recipe views and servings counters pass no locale to the formatter.
