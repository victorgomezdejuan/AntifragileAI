# Feature Implementation Spec: Calibration separates hit rate from exposure and Canicas from Ventanas

## Source Feature

- `id`: calibration-by-exposure
- `area`: calibration
- `depends_on`: review-exposure-outcome (accepted), overconfidence-index (accepted). Base: `5373a8e` (`main` with `review-exposure-outcome` merged; schema **v11**, `ENGINE_VERSION = '0.10.0'`).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment). Verification: (1) spec with the domain rules updated first (`docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`); (2) derived counts only from revealed records (never persisted, no `%`, no invented probabilities), provisional marks per group, empty states; (3) flow tests ES and EN, emulator walkthrough with screenshots; (4) `./init.sh` passes.
- Branch `feature/calibration-by-exposure`. Spec in English (repository document language per `AGENTS.md`; only `es.ts` and ES test expectations hold Spanish).

## Goal

A single Overconfidence Index over binary success criteria rewards being right; Taleb argues the target for convex strategies is magnitude, not frequency. The Calibration tab now also shows, derived on every focus from the **revealed** Blind Reviews only: (a) an **Exposure** summary — of the revealed Reviews that recorded the Actual Loss, how many kept the loss within the sealed L_max (Downside Check `held`), how many exceeded it, how many are not comparable, and how many had an unexpected benefit, as "N de M" counts; and (b) the Overconfidence Index **per class** (Canica, Ventana), each with its own `n` and PROVISIONAL mark, with a fixed note explaining that failing often on small, bounded Canicas is not a defect. The overall I_s stays exactly as today. No migration, no persistence, no Engine change.

## Non-Goals

- R_c, V_a, Brier score, time series, trends, thresholds or verdicts ("good/bad calibration") — `convexity-learning-metrics` (post-beta).
- Any `%`, ratio, rate, average loss or weighting of loss sizes; any per-Decision list, id, text or date in Calibration.
- Changing the Downside Check rule (`src/review/exposure.ts`), the reveal, the recording form, the overall I_s formula or presentation.
- Back-filling exposure of Reviews recorded before v11 (they are counted as "not recorded").
- Process reflection (`review-process-reflection`), confidence input changes (`commit-confidence-no-percent`), telemetry, LLM, proxy, migrations.

## Job Story

When I look at my calibration after several revealed Blind Reviews,
I want to see whether my losses stayed within what I promised myself, and my overconfidence split between Canicas and Ventanas,
so I judge my small convex bets by their bounded downside rather than by how often they "worked".

## Users And Permissions

- Local user with the disclaimer accepted; the Calibration tab is already inside `Stack.Protected`. No accounts, no network, read-only.

## Planner Decisions

Non-interactive planning: the recommended option is what gets implemented; **[human review]** ones are listed in the PR.

- **D1 — One widened reader.** `blindReviewRepository.listRevealedCalibrationSamples()` keeps its `WHERE` (`revealed_at IS NOT NULL AND recorded_at IS NOT NULL AND fulfillment IS NOT NULL`) and `ORDER BY b.decision_id`, and additionally selects `d.reversibility_class`, `d.chosen_option_id`, `d.sealed_facts_json`, `b.actual_loss`, `b.unexpected_gain`. Each sample: `{ initialConfidence, fulfillment, reversibilityClass: ReversibilityClass, chosenOptionId: number, sealedFacts: unknown, actualLoss: ActualLoss | null, unexpectedGain: boolean | null }`; `sealedFacts` parsed with a local safe parse (malformed JSON → `null`, never throws); `unexpected_gain` 0/1 → boolean, `NULL` → `null`. Still no text columns other than the sealed Facts JSON, which never leaves `loadCalibration` (D4). Rejected: SQL `json_extract`/`json_each` (would duplicate `sealedLMaxMagnitude`, which `CONSTRAINTS.md` makes mandatory, and throws on malformed JSON); a second reader (two sources of the same revealed set).
- **D2 [human review] — Boundary change: `src/calibration` may import from `@/review` only `compareLossWithLMax`, `sealedLMaxMagnitude` and the types `DownsideCheck`/`SealedLMaxMagnitude`.** The Downside Check rule has a single implementation (`CONSTRAINTS.md`: "MUST derive … with `compareLossWithLMax` and `sealedLMaxMagnitude`"). `@/review` does not import `@/calibration` (no cycle). Rejected: copying the rule; moving `exposure.ts` (churn in an accepted module).
- **D3 — Pure counting (`src/calibration/exposure.ts`, no `@/db`, Clock, `Date` or React; `import type` only from `@/review`).** `ExposureSample = { downside: DownsideCheck; unexpectedGain: boolean } | null` (`null` = recorded before v11). `computeExposureSummary(samples: readonly ExposureSample[]): ExposureSummary` = `{ recordedCount, notRecordedCount, held, exceeded, notComparable, unexpectedGain, provisional }` with `provisional = recordedCount < PROVISIONAL_THRESHOLD` (reuse the constant, 5). Unknown `downside` or non-boolean `unexpectedGain` → content-free `RangeError` (`invalid_downside`, `invalid_unexpected_gain`). Invariants: `held + exceeded + notComparable = recordedCount`; `unexpectedGain ≤ recordedCount`; `recordedCount + notRecordedCount = samples.length`.
- **D4 — Mapping in `loadCalibration` (impure side).** For each sample: exposure = `actualLoss !== null && typeof unexpectedGain === 'boolean'` (and `actualLoss` a known value) ? `{ downside: compareLossWithLMax(actualLoss, sealedLMaxMagnitude(sealedFacts, chosenOptionId)), unexpectedGain }` : `null`. Class groups: `computeOverconfidenceIndex` over the `canica` subset and over the `ventana` subset (same function, same rounding via `toCalibrationView`'s point logic). The sealed Facts are reduced to the size immediately and are never stored, returned or logged. Nothing cached between calls.
- **D5 [human review] — Closed DTO.** `CalibrationView` stays `{ status: 'empty' }` (n = 0) or `{ status: 'ready', reviewCount, provisional, confidencePoints, fulfillmentPoints, indexPoints, direction, byClass, exposure }`, where `byClass: { canica: ClassIndexView; ventana: ClassIndexView }`, `ClassIndexView = { status: 'empty' } | { status: 'ready'; reviewCount; provisional; confidencePoints; fulfillmentPoints; indexPoints; direction }` (extract the shared shape as `IndexPointsView` and reuse it for the overall fields), and `exposure: ExposureSummary` (D3 keys exactly). Invariants: `byClass.canica.reviewCount + byClass.ventana.reviewCount = reviewCount` (empty counts as 0); `exposure.recordedCount + exposure.notRecordedCount = reviewCount`. Overall fields unchanged in value. Exact-keys tests at every level.
- **D6 [human review] — Presentation: counts, never rates.** Each count as "{{count}} de {{total}}" / "{{count}} of {{total}}" where `total = exposure.recordedCount`: "Pérdida dentro de tu L_max" / "Loss within your L_max" (`held`), "Pérdida por encima de tu L_max" / "Loss above your L_max" (`exceeded`), "Sin tamaño de L_max para comparar" / "No L_max size to compare" (`notComparable`), "Con un beneficio inesperado" / "With an unexpected benefit" (`unexpectedGain`). Count line "Basado en {{count}} revisión(es) con la pérdida registrada" (plurals `_one/_other`), PROVISIONAL chip + note if `exposure.provisional`. If `notRecordedCount > 0`: note "{{count}} revisión(es) anterior(es) no registraron la pérdida" (`calibration-exposure-not-recorded`). If `recordedCount = 0` (all legacy): rows replaced by `calibration-exposure-empty` note. No `%`, no bars for exposure (bars would imply a rate), no ratios.
- **D7 [human review] — Layout and framing.** `CalibrationScreen` order with data: heading, explainer (unchanged), **`ExposureCard`** (`calibration-exposure`, title "EXPOSICIÓN"/"EXPOSURE", fixed one-line body "Lo que cuenta es cuánto pierdes, no cuántas veces aciertas." / "What counts is how much you lose, not how often you are right."), existing `OverconfidenceIndicator` (unchanged), **`ClassBreakdownCard`** (`calibration-by-class`, title "POR TIPO DE DECISIÓN"/"BY DECISION TYPE") with one row per class (`calibration-class-canica`, `calibration-class-ventana`): class label (plain text from `evaluation.class.<c>.chip`, not a coloured chip), signed I_s (`-index-value`, same `indexPoints` format as the overall), direction (`-direction`), compact means line "Confianza N de 100 · Cumplimiento N de 100" (`-means`), count (`-count`), PROVISIONAL chip (`-provisional`) if provisional; or `-empty` "Aún no has revelado ninguna Canica/Ventana". Fixed note `calibration-canica-note` always visible in the card: "En una Canica es normal fallar a menudo: es una apuesta pequeña con la pérdida acotada. Fallar muchas Canicas no es un defecto si la pérdida queda dentro de tu L_max." Then the history link. Empty overall (`n = 0`): unchanged (only `calibration-empty`, no exposure or class cards).
- **D8 — Tones.** Neutral only (`Card`, `Chip` neutral, `@/theme`): no coral (reserved for Ventana/Ruin/Stale; a Ventana row is not a warning), no emerald, no amber for `exceeded` (aggregate, the colour does not judge). JetBrains Mono for figures, tabular; ≥ 44pt not needed (no controls added).

## Acceptance Scenarios

1. **Counts from revealed only.** Given revealed Reviews: Ventana sealed `low` + loss `medium` (exceeded, gain yes), Ventana sealed `medium` + loss `small` (held), Canica sealed size `null` + loss `small` (not comparable, gain yes), Canica + loss `none` (held), and one recorded-but-unrevealed Review with loss `unrecoverable` → `exposure = { recordedCount: 4, notRecordedCount: 0, held: 2, exceeded: 1, notComparable: 1, unexpectedGain: 2, provisional: true }`; the unrevealed one counts nowhere.
2. **Per class.** Same data with confidences Canica 80/60 (`not_met`, `partial`) and Ventana 70/50 (`met`, `met`) → `byClass.canica` ready, `reviewCount 2`, `confidencePoints 70`, `fulfillmentPoints 25`, `indexPoints +45`, `over`, provisional; `byClass.ventana` `60`, `100`, `−40`, `under`; overall equals today's computation over all four.
3. **Empty group.** Only Ventanas revealed → `byClass.canica = { status: 'empty' }`, UI shows `calibration-class-canica-empty` and still the Canica note.
4. **Legacy.** A Review recorded at v10 (exposure `NULL`) and revealed → counts in I_s and in its class, `exposure.notRecordedCount = 1`, not in held/exceeded; all-legacy → `calibration-exposure-empty`.
5. **Provisional per group.** 5 recorded-exposure Reviews → no exposure chip; 4 → chip. Class with 5 → no chip, with 4 → chip, independently of the other class and of the overall.
6. **Deletion and recompute.** Deleting a revealed Decision removes it from every count; revealing a Review in `/blind-review/[id]` and returning to the tab updates the counts without restart.
7. **Malformed sealed Facts.** A sample whose `sealed_facts_json` is not valid JSON (or has no matching Option) → size `null` → `not_comparable` (or `held`/`exceeded` for `none`/`unrecoverable`); never throws.
8. **ES/EN and privacy.** All copy in both languages; rendered text has no `%`, no sentinel (Dilemma, Option, Criterion, Outcome, L_max, Pre-mortem, Containment, Assumption, Barbell, Experiment); no network; nothing new in `console.*`, AsyncStorage or route params.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md` (shield rule l.45 incl. `CalibrationView`; reveal/I_s reader rule l.51; Downside Check l.52; I_s presentation l.53), `ARCHITECTURE.md` (l.19 `src/calibration` boundary: "does not import src/review"; l.42), `CONTEXT.md` (Downside Check, Overconfidence Index), `docs/domain-model.md` (Downside Check l.165, Overconfidence Index l.177–180), `DESIGN.md` (I_s indicator l.129, coral role), `docs/architecture/modules.md` (l.60 `src/calibration`), `docs/risks-and-open-questions.md` (Decided entries, gaming risk l.147).
- `src/calibration/{overconfidence,calibration,index}.ts`, `components/{CalibrationScreen,OverconfidenceIndicator}.tsx`, `__tests__/{overconfidence,calibration}.test.ts`.
- `src/review/exposure.ts` (`compareLossWithLMax`, `sealedLMaxMagnitude`, `isActualLoss`), `src/review/reveal.ts` (mapping pattern), `src/review/index.ts` (exports both).
- `src/db/blindReviewRepository.ts` (reader l.115, row mapping of `actual_loss`/`unexpected_gain`), `src/db/decisionRepository.ts` (`JSON.parse` of sealed JSON), `src/db/migrations.ts` (`decision.reversibility_class` CHECK, no `json_valid` CHECK on `sealed_facts_json`), `src/db/records.ts` (`ActualLoss`), `src/db/testing/fixtures.ts` (`canicaDecision` sealed Facts without `lMax`).
- `src/__tests__/overconfidence-index.test.tsx` (seed helper, sentinels, `allText`), `src/__tests__/review-exposure-outcome.test.tsx`, `src/i18n/locales/{es,en}.ts` (`calibration.*`, `evaluation.class.<c>.chip`).
- Not inspected in detail: `src/__tests__/navigation.test.tsx`, `full-cycle.test.tsx` (only need to stay green).

### Existing Patterns To Follow

- React-free service + closed DTO with exact-keys tests; pure computation module with content-free `RangeError`; `useFocusEffect` reload; `renderRouter` flow tests with sentinels and failing `fetch`; `node:sqlite` service tests with `migratedDatabase()` and raw-SQL seeds.

### Current Gaps

- The reader returns only confidence + fulfilment; no class split, no exposure aggregation; `src/calibration` cannot import `src/review` per `ARCHITECTURE.md`.

## Expected File Changes

- `src/db/blindReviewRepository.ts` — widen `listRevealedCalibrationSamples` (D1) + safe parse; `src/db/index.ts` if a sample type is exported.
- `src/calibration/exposure.ts` (create, D3); `src/calibration/calibration.ts` (D4, D5); `src/calibration/index.ts` (exports).
- `src/calibration/components/{ExposureCard,ClassBreakdownCard}.tsx` (create, D6–D8); `CalibrationScreen.tsx` (wire, order D7). `OverconfidenceIndicator.tsx` unchanged (may consume `IndexPointsView`).
- `src/i18n/locales/es.ts`, `en.ts` — `calibration.exposure.*`, `calibration.byClass.*` (keys below).
- Tests: `src/calibration/__tests__/exposure.test.ts` (create), `calibration.test.ts` (seeds with class, loss, gain and sealed sizes; exact keys; invariants; legacy; malformed JSON; deletion), `src/db/__tests__/repositories.test.ts` (reader keys and values, legacy `null`s, malformed JSON → `sealedFacts: null`), `src/__tests__/calibration-by-exposure.test.tsx` (create, `renderRouter`), `src/__tests__/overconfidence-index.test.tsx` (only if a text assertion needs the new cards; assertions not relaxed).
- Docs (first): see below; `docs/evidence/calibration-by-exposure/`.

## Visual Design Impact

- UI: yes. Tokens from `@/theme` only; `Card`, neutral `Chip`; text rows, no new bars or rings, no new dependency. ES ~30% longer: rows wrap; check at 360dp and `font_scale` 1.3. States: overall empty; ready with exposure (provisional / not), all-legacy exposure, some legacy note; class ready / empty / provisional. Mockups are reference only (`4_blind_retrospective_audit.png`); "%" and "GAP" are not taken.

## Durable Documentation Impact (update **first**, before code)

- `CONTEXT.md`: **update** Overconfidence Index ("… shown overall and per class, Canica and Ventana; a Canica that fails often with its loss within L_max is not a defect"); **add** `### Exposure summary`: "Calibration counts, over revealed Reviews that recorded the Actual Loss, how many held, exceeded or could not be compared with the sealed L_max (Downside Check) and how many had an unexpected benefit. Counts only, never rates; derived, never stored."
- `docs/domain-model.md`: Overconfidence Index section — per-class index (same formula, own `n` and provisional), exposure counts (source, legacy handling, invariants, provisional < 5 recorded), presentation "N of M" without `%`; derived entity row updated.
- `CONSTRAINTS.md`: (a) l.45 shield: widen `CalibrationView` exactly per D5; still no ids, texts, dates or per-Decision data; (b) l.51: `listRevealedCalibrationSamples` also returns class, chosen Option id, sealed Facts (reduced to the L_max size inside `loadCalibration` with `sealedLMaxMagnitude`, never returned or logged), Actual Loss and unexpected benefit; per-class I_s and exposure derived on every read, never persisted or cached; (c) l.52: the Downside Check is also derived in `loadCalibration` with the same two functions; (d) l.53: exposure as "N de M" counts with `n` and PROVISIONAL if recorded < 5; per-class I_s with its own `n` and PROVISIONAL; MUST NOT show rates, `%` or thresholds. Guards listed: new tests.
- `ARCHITECTURE.md`: **update** l.19/l.42 — `src/calibration` imports from `@/review` only `compareLossWithLMax`, `sealedLMaxMagnitude` and their types (D2); new `exposure.ts` (pure) and components. Data inventory unchanged.
- `docs/architecture/modules.md`: **update** `src/calibration` section. `DESIGN.md`: **update** I_s indicator line (exposure card and class breakdown, neutral tones). `docs/risks-and-open-questions.md`: **add** D1–D8 under Decided. `AGENTS.md`, `docs/build-brief.md`: not needed (no workflow or goal change; goal 4 already covers calibration).

## Product Rules Impact

- Deterministic Engine / LLM never classifies: **applies (untouched)** — no Engine or LLM call; `exposure.ts` pure; engine `purity` test green.
- Ventana gate: **n/a** — commit unchanged.
- Sealed Reasoning immutable and hidden until the Actual Outcome is recorded: **applies** — only revealed Reviews (stricter than recorded) are read; only aggregates shown; sealed Facts reduced to a size in memory and never displayed; no writes.
- No invented probabilities: **applies** — counts of the user's own records with `n` always visible; no `%`, rates, ratios or thresholds (flow test asserts no `%`).
- Dilemma content on device: **applies** — local reads only; errors not logged.
- Crisis interruption: **n/a** — no new free text.
- i18n ES/EN: **applies** — keys `calibration.exposure.{title, body, held, exceeded, notComparable, unexpectedGain, count_one, count_other, notRecorded_one, notRecorded_other, empty, provisionalNote}`, `calibration.byClass.{title, means, count_one, count_other, empty.{canica,ventana}, canicaNote}`, `calibration.a11y.{classIndex}`; `{{count}}`/`{{total}}` placeholders identical in ES and EN; reuse `calibration.provisionalChip`, `calibration.indexPoints_*`, `calibration.direction.*`, `evaluation.class.<c>.chip`. Final names may differ.
- `CONSTRAINTS.md` rules touched: anti-hindsight shield (`CalibrationView`); `revealed_at` single writer and I_s reader; Downside Check derivation; I_s presentation; SQL with `?`/no interpolation; no SQLite time defaults; do not persist derived data; nothing but the route in `app/`; tokens, no hex, reserved coral, no `fontWeight`, ≥ 11px; i18n via `t()`; no user content in logs; `deleteAllData` (no new store); migrations (none, stays v11).

## Implementation Plan

1. Docs first (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`).
2. Reader widening + repository tests.
3. `exposure.ts` + unit tests; `calibration.ts` grouping and DTO + service tests.
4. `ExposureCard`, `ClassBreakdownCard`, screen wiring, i18n ES/EN.
5. Flow test; regression suites; remaining docs; negative checks; emulator; evidence; `./init.sh`.

## Implementation Tasks

- [ ] Doc updates listed above (before code).
- [ ] Widen `listRevealedCalibrationSamples` (D1) with safe JSON parse.
- [ ] `computeExposureSummary` (D3) with invariants and `RangeError`s.
- [ ] `loadCalibration` mapping (D4) and `CalibrationView` widening (D5); shared `IndexPointsView`.
- [ ] Components and testIDs (D6–D8); ES/EN keys.
- [ ] Tests (unit, service, repository, flow); negative checks; evidence; `feature_list.json` (this entry only) and `PROGRESS.md`.

## Verification Plan

- Unit `src/calibration/__tests__/exposure.test.ts`: empty → all zeros, provisional; mixed counts; legacy `null`s; threshold 4 vs 5; invalid downside / gain → `RangeError`; invariants.
- Service `calibration.test.ts`: Scenarios 1–7 on `node:sqlite` (Ventana seeds with `sealedFacts: { options: [{ optionId: <chosen>, lMax: { boundedness: 'bounded', magnitude: 'low' } }] }`; raw `INSERT`/`UPDATE` for v10-style `NULL` exposure is not possible post-v11 on `recorded_at` → seed legacy by migrating `MIGRATIONS.slice(0, 10)`, recording via raw v10 SQL, then migrating to 11, as in `reveal.test.ts`); exact keys of `ready`, `byClass.*`, `exposure`; overall figures identical to the pre-feature computation.
- Repository: reader returns the new keys, `unexpectedGain` boolean, legacy `null`s, malformed JSON → `sealedFacts: null` (raw `INSERT` of a decision with `'{'` — no `json_valid` CHECK exists).
- Flow `src/__tests__/calibration-by-exposure.test.tsx` (`renderRouter`, failing `fetch`, fake scheduler, seeds relative to real time like `overconfidence-index.test.tsx`), ES and EN: Scenario 1/2 data → exposure rows "2 de 4"/"2 of 4", class rows, chips, Canica note; only-Ventana → Canica empty row; legacy note; reveal-and-return recompute; no `%`, no sentinels.
- No regression: `overconfidence-index`, `navigation`, `decision-history`, `decision-delete`, `full-cycle`, `review-exposure-outcome`, `blind-review-reveal`; guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, i18n `catalogs`, engine `purity`, `no-db-time-defaults`.
- Focused: `npx jest src/calibration src/db/__tests__/repositories.test.ts src/__tests__/calibration-by-exposure.test.tsx src/__tests__/overconfidence-index.test.tsx src/__tests__/navigation.test.tsx src/__tests__/full-cycle.test.tsx src/i18n`.
- Gate: `./init.sh`.
- Emulator (Android, Expo Go): `npx expo start --go --android` in background; reach revealed Reviews with existing device data or by moving the device date (`adb shell settings put global auto_time 0`, `adb shell cmd alarm set-time <ms>`, restore `auto_time 1`); **never** `adb shell pm clear`. Screenshots via `adb exec-out screencap -p` to `docs/evidence/calibration-by-exposure/{es,en}-NN-*.png`: (01) Calibration with exposure card, (02) class breakdown with Canica note and PROVISIONAL, (03) EN equivalent, (04) `font_scale` 1.3. If revealed data cannot be produced on device, record it as a pending device step and rely on the flow test. Stop only processes the agent started. iOS not verified.

### Negative Checks

1. Count `not_comparable` as `held` in `computeExposureSummary` → unit and Scenario 1 fail.
2. Call `compareLossWithLMax(loss, null)` (ignore sealed size) in `loadCalibration` → Scenario 1 and flow counts fail.
3. Compute both class groups over all samples → invariant and Scenario 2 tests fail.
4. Use `<=` for the per-group provisional threshold → Scenario 5 fails.
5. Count legacy (`null`) samples as recorded → Scenario 4 fails.
6. Add `decisionIds` to `exposure` → exact-keys test fails.
7. Render a count as `${n}%` → "no `%`" flow assertion fails.
8. Drop `b.revealed_at IS NOT NULL` from the reader → repository, Scenario 1 and flow tests fail.

Record the failing count per check; revert leaving `git diff --stat` identical.

## Evidence To Capture

- `./init.sh` summary, focused jest output, N1–N8 table, ES/EN screenshots (or documented device blocker) in `docs/evidence/calibration-by-exposure/evidence.md`; `feature_list.json` evidence line; `PROGRESS.md` session entry.

## Validator Checklist

- [ ] Docs (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`) updated first and consistent with code.
- [ ] Only revealed Reviews read; Downside Check derived with the `@/review` functions only; nothing persisted or cached; no migration.
- [ ] `CalibrationView` exactly per D5; invariants hold; overall I_s unchanged in value and presentation.
- [ ] Counts as "N de M", `n` visible, PROVISIONAL per group (< 5), empty and legacy states; no `%`, rates, thresholds, coral, emerald or amber.
- [ ] Canica note present; ES/EN keys symmetric; guards green; negative checks executed and reverted; `./init.sh` passes.
- [ ] `feature_list.json`, `PROGRESS.md`, evidence updated; D2, D5, D6, D7 listed for human review in the PR.
