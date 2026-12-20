# Evidence: calibration-by-exposure

Implementer self-verification (session 059, 2026-12-20). Spec: `docs/specs/calibration-by-exposure.md`. Branch `feature/calibration-by-exposure`. No migration (schema stays v11), no Engine change.

## Gate

- `./init.sh`: exit 0, `OK: feature_list.json, typed routes, typecheck, lint and test pass.` 130 suites / 2684 tests (baseline after `review-exposure-outcome`: 128 suites / 2657 tests).
- `npm run typecheck` and `npm run lint` (`--max-warnings=0`): clean.
- Focused command (spec list plus `src/review`, `review-exposure-outcome`, `blind-review-reveal`, `decision-history`, `decision-delete`): `npx jest src/calibration src/db/__tests__/repositories.test.ts src/__tests__/calibration-by-exposure.test.tsx src/__tests__/overconfidence-index.test.tsx src/__tests__/navigation.test.tsx src/__tests__/full-cycle.test.tsx src/i18n src/review src/__tests__/review-exposure-outcome.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/decision-history.test.tsx src/__tests__/decision-delete.test.tsx` -> 22 suites / 406 tests passed.

## New and changed tests

- `src/calibration/__tests__/exposure.test.ts` (new): empty summary with exact keys; Scenario 1 counts; legacy `null` samples as not recorded; threshold 4 vs 5 (with legacy samples not counting); unknown `downside` (including `toString`) and non-boolean benefit -> content-free `RangeError`; invariants asserted on every case.
- `src/calibration/__tests__/calibration.test.ts`: raw-SQL seeds with class, sealed L_max size (also malformed JSON and a missing Option), loss and benefit. Scenarios 1–7: counts from revealed only, per-class index (+45 / −40) with an overall index identical to the pre-feature computation (+2), Canica empty, provisional per group, malformed sealed Facts, deletion, and a v10 legacy row (migrated `MIGRATIONS.slice(0, 10)` -> v11). Exact keys at every level of the DTO and a sentinel/`lMax`/`magnitude`/`actualLoss` leak check. Pre-existing `toEqual` expectations were extended with `byClass` and `exposure`; none was loosened.
- `src/calibration/__tests__/overconfidence.test.ts`: the points-rounding tests now call `toClassIndexView`, the shared points logic of every index view (`toCalibrationView` now also takes `byClass` and `exposure`). Same inputs, same exact expectations.
- `src/db/__tests__/repositories.test.ts`: the reader test now expects the seven exact keys and values; a new test covers benefit `false` and malformed `sealed_facts_json` (`'{'`, raw INSERT) -> `sealedFacts: null` without throwing.
- `src/__tests__/calibration-by-exposure.test.tsx` (new, `renderRouter`, failing `fetch`, fake scheduler): ES Scenarios 1/2 (rows "2 de 4", "1 de 4", class rows, chips, Canica note, card order exposure -> indicator -> classes -> history link, neutral colours only), only-Ventana with 5 recorded (Canica empty row, no exposure chip), legacy (all-legacy empty note, then the "2 revisiones anteriores" note with one recorded), reveal-and-return recompute, empty overall without cards, and EN. Every case asserts no `%`, no sentinel and no unrevealed figure (`99`). Legacy rows are simulated by dropping `blind_review_exposure_shape_update` in that test database only.
- `src/__tests__/overconfidence-index.test.tsx`: unchanged and green.

## Negative checks

Each breakage was applied by a script, the named tests were run, and the file was restored byte for byte. Afterwards `git diff --stat` and `git status --short` were identical to the snapshots taken before.

| # | Breakage | Result |
| --- | --- | --- |
| N1 | `not_comparable` counted as `held` (`exposure.ts`) | 3 failed (unit Scenario 1, service Scenarios 1 and 7) |
| N2 | `compareLossWithLMax(loss, null)` in `loadCalibration` | 9 failed (service 1/3/4/6, flow 1/2, 3/5, 4, 6, EN) |
| N3 | Class groups computed over all samples | 12 failed (service 3/4/2/3/5/6/4, flow ×5) |
| N4 | `<=` for the exposure provisional threshold | 2 failed (unit Scenario 5, flow 3/5) |
| N5 | Legacy `null` samples counted as recorded | 4 failed (unit 4 and 5, service 4, flow 4) |
| N6 | `decisionIds` added to `exposure` | 3 failed (service exact keys and two `toEqual`) |
| N7 | Count rendered as `${n}%` | 5 failed (all flow cases with exposure rows) |
| N8 | `b.revealed_at IS NOT NULL` dropped from the reader | 9 failed (repository, service 3/1/2/6, flow ×4) |

## Device walkthrough (Android emulator, Expo Go)

Setup: AVD `Medium_Phone_API_36.1`, run with `npx expo start --go --android`. At first Expo Go showed a stale cached bundle whose form had no loss questions. It was force-stopped and reopened on `exp://<lan-ip>:8081`, which bundled this worktree.

The device had two scheduled Ventanas. Steps:

1. Set `auto_time 0` and moved the date forward 31 days with `cmd alarm set-time`.
2. Recorded "Avalar todo el prestamo" through the form: Parcial, loss Media, benefit Sí.
3. Revealed it.
4. Opened Calibración.

Restored afterwards: `auto_time 1` (date back to 2026-12-20) and `font_scale 1.0`. Metro and the emulator were stopped.

Screenshots:

- `es-01-exposure-card.png`: the EXPOSICIÓN card shows "1 de 1" within, "0 de 1" above, "0 de 1" not comparable and "1 de 1" benefit. It also shows the count, the PROVISIONAL chip and note, and the I_s +10 below.
- `es-02-class-breakdown.png`: the POR TIPO DE DECISIÓN card shows the empty CANICA row, then VENTANA with +10 puntos / Sobreconfianza / means / "1 revisión revelada" / PROVISIONAL. The Canica note and the history link follow.
- `en-03-class-breakdown.png`: EN class breakdown (MARBLE empty, WINDOW row, note).
- `en-05-font-scale-1.3-exposure.png`: EN exposure rows and I_s at `font_scale` 1.3. Rows fit and lines wrap.
- `en-06-font-scale-1.3-classes.png`: EN class breakdown at 1.3. The means line wraps and nothing is clipped. The "Calibra…" tab label truncation already existed before this feature.

Not captured on device:

- The EN exposure card at font scale 1.0 (the tab kept its scroll position; the EN rows are in `en-05` and in the flow test).
- A Canica row with data.
- The legacy note: there is no pre-v11 revealed row on the device. It is covered by the service and flow tests.

iOS: not verified (no macOS).

## Deviations

- The spec suggested "`indexPoints` format as the overall" and `toCalibrationView`'s point logic. The shared logic is now `toIndexPoints`, exposed as `toClassIndexView`. `toCalibrationView(index, { byClass, exposure })` reuses it, so the overall values are identical.
- D4 says the exposure applies if `actualLoss` is "a known value". The mapping only checks non-null loss and a boolean benefit, and the DB CHECK on `blind_review.actual_loss` guarantees a known value. No local copy of `isActualLoss` was added, because the D2 boundary allows only the two functions.
- `ExposureCard` adds an `outOf` key and an `a11y.exposureRow` label, on top of the suggested key names (the spec says final names may differ).

## Archived from feature_list.json

Verbatim copy of the `verification` list and `evidence` array, moved here on 2026-12-20 when the feature was accepted. The independent validation line stays in `feature_list.json`.

### Requested verification

- Spec with the domain rules updated first (docs/domain-model.md, CONTEXT.md, CONSTRAINTS.md as needed)
- Derived counts only from revealed records (never persisted, no % and no invented probabilities), provisional marks per group, empty states
- Flow tests in ES and EN; emulator walkthrough with screenshots
- ./init.sh passes

### Recorded evidence

- 2026-12-20 implementer (session 059): docs first (CONTEXT.md Exposure summary + per-class I_s, docs/domain-model.md, CONSTRAINTS.md shield/reader/Downside Check/presentation rules, ARCHITECTURE.md D2 boundary), then reader widening, pure src/calibration/exposure.ts, loadCalibration byClass/exposure, ExposureCard + ClassBreakdownCard, ES/EN keys; modules.md, DESIGN.md, risks Decided updated.
- Tests: new src/calibration/__tests__/exposure.test.ts and src/__tests__/calibration-by-exposure.test.tsx (ES/EN renderRouter); calibration.test.ts scenarios 1-7 incl. v10 legacy and malformed sealed Facts with exact keys; repositories.test.ts reader keys + malformed JSON; overconfidence.test.ts points tests retargeted to toClassIndexView with identical expectations; pre-existing toEqual extended, none loosened.
- Focused jest (spec list + src/review, review-exposure-outcome, blind-review-reveal, decision-history, decision-delete): 22 suites / 406 tests passed. npm run typecheck and lint clean. ./init.sh exit 0: 130 suites / 2684 tests.
- Negative checks N1-N8 all failed as expected (3, 9, 12, 2, 4, 3, 5, 9 failing tests) and were reverted by script; git diff --stat and git status identical to the pre-check snapshot.
- Android emulator (Expo Go, Medium_Phone_API_36.1): real record (Parcial, loss Media, benefit Si) + reveal of a Ventana after moving the date +31 d (auto_time restored), Calibration ES and EN, font_scale 1.3 (restored to 1.0); 5 screenshots in docs/evidence/calibration-by-exposure/. Not on device: EN exposure card at 1.0, Canica row with data, legacy note (covered by tests). iOS not verified.
- Details: docs/evidence/calibration-by-exposure/evidence.md. D2, D5, D6, D7 for human review in the PR.
- 2026-12-20 validator (independiente): accept. Re-ran ./init.sh exit 0 (130 suites / 2684 tests, feature list, typed routes, typecheck, lint clean); re-applied negatives N1, N2, N3, N7 (5, 9, 12, 5 failed) and restored (git status and diff md5 identical); code review against D1-D8 (reader keeps WHERE/ORDER BY, safe sealed Facts parse, pure exposure.ts, D2 import without cycle, closed DTO with exact keys, no sealed Facts/L_max exposed, no %, ES/EN through t(), neutral colours); overconfidence.test.ts change keeps identical expectations, no assertion loosened; 2 of 5 screenshots checked. Non-blocking: calibration.ts imports from the @/review index (not a narrower path); Actual Loss relies on the DB CHECK. Not re-run: emulator, iOS, N4/N5/N6/N8.
