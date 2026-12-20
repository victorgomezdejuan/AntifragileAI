# Evidence: review-exposure-outcome

Implementer self-verification (session 058, 2026-12-20). Spec: `docs/specs/review-exposure-outcome.md`. Branch `feature/review-exposure-outcome`.

## Gate

- `./init.sh`: exit 0, prints `OK: feature_list.json, typed routes, typecheck, lint and test pass.` Results: 128 suites and 2657 tests, against a baseline of 126 suites and 2588 tests.
- `npm run typecheck`: clean. `npm run lint` (`--max-warnings=0`): clean.
- Focused command from the spec: `npx jest src/review src/db src/privacy src/__tests__/review-exposure-outcome.test.tsx src/__tests__/blind-review-record.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/decision-history.test.tsx src/__tests__/full-cycle.test.tsx src/i18n`. Result: 23 suites and 457 tests passed.

## New tests

- `src/review/__tests__/exposure.test.ts` covers:
  - the full 5 x 4 Downside Check table: 10 held, 7 exceeded and 3 not_comparable;
  - defensive `sealedLMaxMagnitude` reads: missing option, missing `lMax`, a non-object payload, an unknown magnitude, and an unbounded L_max returning `null`.
- `src/__tests__/review-exposure-outcome.test.tsx` has 8 `renderRouter` / render tests:
  - the full ES flow: the blind form, the error order, recording `large` and yes, and the reveal showing exceeded with the amber chip and the order of the fields. It also checks privacy: console output, AsyncStorage and the path.
  - D7: the form is identical for a low and a high sealed magnitude.
  - held, with a medium magnitude and a small loss.
  - unrecoverable loss with a null magnitude gives exceeded, and the chip is not coral.
  - A Canica with a null or empty L_max gives not_comparable. The history detail is checked both revealed and unrevealed.
  - the EN flow.
  - legacy rows with null exposure, rendered in ES and EN.
- Migration and immutability: the v10 -> v11 test covers these cases:
  - a legacy row stays NULL;
  - a back-fill is rejected;
  - the legacy row is still revealable;
  - an unrecorded row needs both values.

  `sealed-immutability.test.ts` adds a v11 block covering these cases:
  - shape errors on INSERT and UPDATE;
  - CHECK errors;
  - editing or nulling a value is rejected;
  - writing the same value is a no-op.
- Service tests: `blindReview.test.ts` covers these cases:
  - required fields and validation order;
  - the values are stored only once;
  - direct UPDATEs are rejected.

  `reveal.test.ts` covers these cases:
  - the exact DTO keys, including `lMax` and `exposure`;
  - 7 cases crossing L_max size and actual loss;
  - no `downside` column exists;
  - a blank or Canica L_max gives null;
  - the legacy v10 -> v11 row.

## Edits to existing tests (seeds and pins only, no assertion loosened)

- Raw `UPDATE blind_review` seeds gain only `actual_loss = 'none', unexpected_gain = 0`. Affected files:
  - calibration, repositories, sealed-immutability and review reminders;
  - tracking: activeDecisions, checkin, reevaluation and reminders;
  - the flow tests assumption-checkin, beta-anonymous-events, blind-review-record, blind-review-reveal, fragility-test, iatrogenics-signal, optionality-signal, overconfidence-index, stale-reevaluation and upside-magnitude.
- Flow tests that record a review now press a loss value and a gain value after Fulfillment: review-reminder, commit-experiment and full-cycle.
- Schema pins changed from 10 to 11 in deleteAllData, persistence, intake facts, startup-database and dilemma-draft.
- `migrations.test.ts`: the old "latest" test became a v10 test using `MIGRATIONS.slice(0, 10)`. A new v11 "latest" test was added.
- Change required by D6: `SENTINEL-LMAX` left the never-shown list after the reveal only. It is still hidden before the reveal and on the form. The history and reveal tests now assert positively that it is shown after the reveal.

## Negative checks (break, see fail, revert)

Each break was applied, its tests run and the change reverted. The tree was confirmed unchanged with `git diff --stat` and `git status --porcelain` before and after.

| # | Break | Result |
| --- | --- | --- |
| N1 | Remove the `blind_review_exposure_immutable` trigger from V11 | 5 failed / 375 (migrations latest and v10->v11, sealed-immutability v11, blindReview already-recorded, reveal legacy) |
| N2 | Remove the `invalid_actual_loss` check | 6 failed / 42 |
| N3 | Null sealed magnitude returns `held` | 7 failed / 70 |
| N4 | Remove the `unrecoverable` => exceeded rule | 4 failed / 70 |
| N5 | Leak `decision.lMax` into `loadBlindReview` (`successCriterion`) | 7 failed / 56 |
| N6 | Omit `exposure` from the reveal DTO | 15 failed / 34 |
| N7 | `LossSelector` preselects `none` | 4 failed / 17 |

## Device walkthrough (Android emulator, Expo Go, SDK 58)

- AVD `Medium_Phone_API_36.1`, started with `npx expo start --go --android`.
- The existing on-device database migrated in place, with no data wipe. Metro log: `[db] schema v6 -> v11`.
- To reach day 30, the emulator date was moved to 2027-01-21 through the Settings UI. Automatic time was restored afterwards: `auto_time` = 1, and the device date is back to 2026-12-20.

ES walkthrough on the Ventana "Avalar todo el prestamo" (sealed L_max size Grande):

- `es-01-form-loss-benefit.png`: groups 03 (loss, 5 options) and 04 (benefit), with nothing preselected. Nothing sealed besides the Success Criterion is shown.
- `es-02-missing-loss-error.png`: "Elige cuánto perdiste de verdad."
- Recorded Partial, Grande and Sí. The confirm body lists the actual loss and the unexpected benefit.
- `es-03-reveal-lmax.png`: the original card shows "TU L_MAX (PÉRDIDA MÁXIMA)" with the sealed text and "TAMAÑO DE TU L_MAX: Grande".
- `es-04-reveal-downside-held.png`: shows Pérdida real Grande, Beneficio inesperado "Sí apareció" and the neutral chip "DENTRO DE TU L_MAX" (large <= high).

EN walkthrough on the Ventana "Co-sign the full loan" (language switched in Settings):

- `en-01-form-loss-benefit.png`: shows the 03, 04 and 05 labels.
- `en-02-missing-benefit-error.png`: "Choose whether a benefit you did not expect appeared."
- Recorded Met, Unrecoverable and No. The confirm body is in EN.
- `en-03-reveal-lmax.png`: shows L_max text and size Large.
- `en-04-reveal-downside-exceeded.png`: shows the amber (heuristic, not coral) chip "EXCEEDED YOUR L_MAX", because an unrecoverable loss is always exceeded.

Not verified on device:

- iOS (no macOS).
- The legacy NULL-exposure rendering, because the device had no revealed v10 row. It is covered by `review-exposure-outcome.test.tsx` and `reveal.test.ts`.

Device state after the walkthrough:

- Expo Go is left in English.
- Both walkthrough Ventanas are recorded and revealed.
- Metro and the emulator were stopped.

## Archived from feature_list.json

Verbatim copy of the `verification` list and `evidence` array, moved here on 2026-12-20 when the feature was accepted. The independent validation line stays in `feature_list.json`.

### Requested verification

- Spec with the domain rules updated first (docs/domain-model.md, CONTEXT.md, CONSTRAINTS.md as needed)
- Service tests: new mandatory answers recorded once with the Outcome, derived "downside held / exceeded" comparison against the sealed L_max magnitude (Canica without magnitude handled), migration with the next schema version
- Recording form still shows nothing sealed besides the Success Criterion; reveal shows the comparison and the sealed L_max; flow tests in ES and EN; emulator walkthrough
- ./init.sh passes

### Recorded evidence

- 2026-12-20 implementer (session 058): ./init.sh exit 0 (128 suites / 2657 tests, baseline 126 / 2588); focused spec command 23 suites / 457 tests; typecheck and lint clean. Docs first (CONTEXT.md, docs/domain-model.md, CONSTRAINTS.md), then migration v11 (blind_review.actual_loss + unexpected_gain, CHECKs, triggers blind_review_exposure_shape_insert/_update and blind_review_exposure_immutable), repository, service validation (invalid_actual_loss, invalid_unexpected_gain), src/review/exposure.ts (compareLossWithLMax, sealedLMaxMagnitude; Downside Check derived on read, never persisted), reveal DTO original.lMax + outcome.exposure, LossSelector/GainSelector, reveal fields and chip (held/not_comparable neutral, exceeded amber), ES/EN copy. New tests src/review/__tests__/exposure.test.ts and src/__tests__/review-exposure-outcome.test.tsx; existing tests changed only by seed columns, schema pins 10->11, pressing the two new answers in flows, and the D6 move of SENTINEL-LMAX to shown-after-reveal (still hidden before the reveal and on the form). Negatives N1-N7 failed as expected (5/375, 6/42, 7/70, 4/70, 7/56, 15/34, 4/17) and were reverted (tree unchanged). Android emulator (Expo Go) ES/EN walkthrough with the on-device v6 -> v11 migration and two real reveals (held ES, exceeded EN), 8 screenshots; iOS not verified. Deviations: exposure.ts uses a local low/medium/high type instead of import type from @/engine (src/review boundary guard allows @/engine only in sealedEvaluation.ts); legacy UI case tested by rendering the component directly. Details in docs/evidence/review-exposure-outcome/evidence.md.
- 2026-12-20 validator (independiente): accept. Re-ran ./init.sh exit 0 (128 suites / 2657 tests, feature list, typecheck, lint clean); re-applied negatives N1, N2, N3, N4, N7 (5/375, 4/34, 5/44, 2/36, 4/17 failed) and restored (md5 and git status identical); code review against D1-D8 (V11 additive, guarded UPDATE, validation order, pure exposure.ts, L_max/exposure only in revealed DTO, neutral unselected selectors, amber not coral); edited tests only add seeds/pins/new answers and the D6 SENTINEL-LMAX move, no assertion loosened; three declared deviations justified; 3 of 8 screenshots checked. Low findings fixed by the orchestrator before commit: domain-model Downside Check table row merged with the next paragraph, reveal.ts header comment now names the sealed L_max text and size. Not re-run: emulator, iOS, N5/N6.
