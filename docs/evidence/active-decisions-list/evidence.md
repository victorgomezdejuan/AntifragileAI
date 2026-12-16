# Evidence: active-decisions-list

The Active tab lists the Decisions with class and Validity. Status: `accepted`. Spec: `docs/specs/active-decisions-list.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-11 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. Emulator screenshots are in this same folder.

## Requested verification

- Component test with Decisions in the three Validity states
- Screenshot

## Recorded evidence

- 2026-12-11 implementer: ./init.sh exit 0 — feature_list OK, typecheck, lint (--max-warnings=0) and jest 80 suites / 1535 tests green (base 77 / 1504; +31 new tests).
- Focused Jest: npx jest src/tracking src/db -> 9 suites / 121 tests green; npx jest src/__tests__/navigation.test.tsx src/__tests__/active-decisions.test.tsx -> 2 suites / 24 tests green.
- feature_list verification (component test with Decisions in the three Validity states): src/__tests__/active-decisions.test.tsx (renderRouter, real node:sqlite database, watched fetch with no calls, 10 tests: scenarios 1 FRESH/AGING/STALE with committed_at DESC order, class chips and 3px semantic.convex/semantic.ruin bands and sealed sentinels and % absent; 2 broken Secondary -> AGING; 3 filters with count, selected and height >= 44; 4 empty filter; 5 empty state with reviewed/archived/reverted and uncommitted Dilemma -> /dilemma/new; pending_review included; 6 template Barbell Bar without the parts' text; 7 real commit through /commit/[id] and refresh on focus; 8 EN; load error with alert and no console). Unit: src/tracking/__tests__/validity.test.ts (11), src/tracking/__tests__/activeDecisions.test.ts (7: states, order, exact DTO keys, sentinels, status quo, read-only, countByValidity), src/db/__tests__/repositories.test.ts (+3 listByStatus: filter/order, [] without SQL, ? parameters; function inventory with listByStatus).
- Spec negatives (each one applied, run and reverted from a copy; sha1 hash of git diff + untracked files ca8faa7e identical before and after): N1 secondary broken -> stale: 3 fail (table x2 + scenario 2); N2 successCriterion in the DTO and in the card: 3 fail (exact keys, service sentinels, scenario 1); N3 without pending_review: 3 fail; N4 Canica band with semantic.ruin: 1 fails (scenario 1); N5 literal 'Opción elegida' in ActiveDecisionCard: no-hardcoded-ui-strings fails; N6 filter ignored: 3 fail (scenarios 3, 4 and 8).
- Android emulator (Medium_Phone_API_36.1 + Expo Go, cold start, pm clear of Expo Go, Metro 8081 via adb reverse): disclaimer accepted in ES -> empty Active -> 'Plantear un Dilema' from the empty state -> Draft + 20 Facts (Canica) -> Evaluation -> commit -> Back to Intake -> Active with CANICA/FRESH card, emerald band, Option and Dilemma -> Stale filter (0) with message -> EN from Settings (filter kept when refocusing) -> All (1) with MARBLE/FRESH. Screenshots docs/evidence/active-decisions-list/{activas-empty-es,activas-list-es,activas-filter-empty-es,activas-list-en}.png. Ventana (coral band), Aging/Stale and Barbell only through tests (Aging/Stale cannot be produced on the device until assumption-checkin). Metro, emulator and adb server stopped. iOS unverified.
- No migration (v3), no new store (in-memory filter), no network or LLM; Engine untouched. Modified existing tests: navigation.test.tsx (D11: placeholder /active -> /calibration) and the function inventory of repositories.test.ts (+listByStatus, read-only).
- 2026-12-11 validator (independent): accept — ./init.sh exit 0 (80 suites / 1535 tests); negatives N1, N2, N3, N4 and N6 re-run (3/5/3/1/3 failures) and reverted with identical tree; anti-hindsight shield (closed DTO, sentinels), no %, i18n ES/EN, Validity derived and not persisted, no network or migration; 4 ES/EN screenshots reviewed, emulator not re-run; D3 and D4 for human review in the PR.
