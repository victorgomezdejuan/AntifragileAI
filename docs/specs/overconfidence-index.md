# Feature Implementation Spec: The Calibration tab shows the Overconfidence Index

## Source Feature

- `id`: overconfidence-index
- `area`: calibration
- `depends_on`: blind-review-reveal (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "The user sees their cumulative I_s (mean confidence − mean fulfillment), the number of reviews and the 'provisional' label if n < 5; with 0 reviews they see an empty state." Verification: "Unit tests of the I_s computation with met=1, partial=0.5, not met=0" and "Test: deleting a revealed Decision excludes it from the computation". Notes: replaces Stitch's "Convexity" tab; R_c and V_a out of the MVP.

## Goal

The **Calibration** tab (`app/(tabs)/calibration.tsx`, today a `PlaceholderScreen`) shows the cumulative **Overconfidence Index**: I_s = mean(Initial Confidence / 100) − mean(Fulfillment) (`docs/domain-model.md`), computed **only** over **Revealed** Blind Reviews (`blind_review.revealed_at IS NOT NULL`), together with the mean Confidence, the mean Fulfillment, the number of reviews `n` and the "provisional" label if `n < 5`. With `n = 0`, empty state. The index is derived every time the tab is focused (never persisted), so deleting a Decision (cascade to its `blind_review`) removes it from the computation. No migration (stays v5).

## Non-Goals

- I_s history/time series, Brier score, R_c, V_a, assistant recalibration, severity thresholds ("MODERATE BIAS") or any evaluative message beyond the sign.
- Per-Decision list or detail in Calibration (no texts, ids or dates): the per-Decision comparison already lives in `/blind-review/[id]`. I_s, deltas or "gap" are **not** added to the `blind-review-reveal` comparison.
- UI to delete Decisions (it does not exist; the test uses `repos.decisions.delete`). Archiving (`archived`) still has no writer.
- The mockup's SVG ring / new dependency (`react-native-svg`): see D6.
- Migration, new table or store; `revision_revelada` event (`beta-anonymous-events`).
- Showing the keep justification (`reevaluation.justification`) or any other Sealed Reasoning.

## Job Story

When I have already revealed several Blind Reviews,
I want to see at a glance whether my confidence when deciding exceeds what I actually achieve,
so I can correct my overconfidence (or underconfidence) in upcoming decisions.

## Users And Permissions

- Single local user with the disclaimer accepted (the tab is already inside `Stack.Protected`; no new routes).

## Planner decisions

Non-interactive session: recommended option; those marked **[human review]** should be confirmed in the PR.

- **D1 — New module `src/calibration`** (only reads `src/db`; no React in the service). Pure `overconfidence.ts` (no `@/db`, no Clock, no `Date`), `calibration.ts` (read + DTO) and `components/`. It does not go in `src/engine`: I_s is not a Heuristic Engine rule and does not change `ENGINE_VERSION`.
- **D2 [human review] — Data source: only revealed Reviews, without filtering by Decision status.** New read-only method `blindReviewRepository.listRevealedCalibrationSamples()`: `SELECT d.initial_confidence AS initial_confidence, b.fulfillment AS fulfillment FROM blind_review b JOIN decision d ON d.id = b.decision_id WHERE b.revealed_at IS NOT NULL AND b.recorded_at IS NOT NULL AND b.fulfillment IS NOT NULL ORDER BY b.decision_id` → `{ initialConfidence: number; fulfillment: Fulfillment }[]`. Reverted ones count (`docs/domain-model.md`) and a future `archived` one would count (archiving is not deleting); deleting the Decision excludes it via `ON DELETE CASCADE`. `revealed_at` is only written by `revealBlindReview` (`CONSTRAINTS.md`), so nothing unrevealed is read. It returns only those two columns (no text).
- **D3 — Pure computation in integer arithmetic.** `FULFILLMENT_SCORE = { met: 1, partial: 0.5, not_met: 0 } as const satisfies Record<Fulfillment, number>`; `PROVISIONAL_THRESHOLD = 5`. `computeOverconfidenceIndex(samples: readonly CalibrationSample[]): OverconfidenceIndex | null` (`null` if empty) = `{ reviewCount, meanConfidence, meanFulfillment, index, provisional }` with `meanConfidence = Σconf / (100·n)`, `meanFulfillment = Σ(score·100) / (100·n)` (integer sums: conf 0–100, score·100 ∈ {100, 50, 0}), `index = meanConfidence − meanFulfillment` ∈ [−1, 1], `provisional = n < 5`. Validates the input: integer confidence 0–100 and a known `fulfillment`; an invalid sample throws a content-free `RangeError` (the database CHECK prevents it; the service does not silently filter it).
- **D4 [human review] — Presentation in "points out of 100", without `%`.** Consistent with D6 of `blind-review-reveal` ("87 de 100" / "87 out of 100"): mean Confidence "72 de 100", mean Fulfillment "58 de 100", I_s "+14 puntos" / "−8 puntos" / "0 puntos" (EN "+14 points" …). `toCalibrationView` rounds each mean with `Math.round(x·100)` and shows `indexPoints = confidencePoints − fulfillmentPoints` (the visible subtraction adds up; it differs from the exact value by at most 1 point); normalizes `-0` to `0`. Direction only by the sign of `indexPoints`: `over` (> 0, "Sobreconfianza"/"Overconfidence"), `under` (< 0, "Infraconfianza"/underconfidence), `none` (= 0, "Sin desviación"/no deviation); no thresholds or severity adjectives.
- **D5 [human review] — Closed DTO `CalibrationView`** (`src/calibration/calibration.ts`): `{ status: 'empty' } | { status: 'ready'; reviewCount: number; provisional: boolean; confidencePoints: number; fulfillmentPoints: number; indexPoints: number; direction: 'over' | 'under' | 'none' }`. `loadCalibration(db): Promise<CalibrationView>`. Exact-keys test. Never ids, texts, dates, per-Decision Fulfillment or any individual sealed field.
- **D6 [human review] — Indicator without a new dependency.** The "ring" of `DESIGN.md` would require `react-native-svg`; it is replaced by `OverconfidenceIndicator`: large signed I_s figure (JetBrains Mono, tabular) + two flat bars (`DESIGN.md`, Shapes: "flat progress bars") of width `points%` over a `surfaceContainerHigh` track: "Confianza media" (mean confidence, `onSurfaceVariant`) and "Cumplimiento medio" (mean fulfillment, `primary`), each with its "N de 100". No coral (it is not Ventana/Ruin/Stale) nor amber. Bars with an i18n `accessibilityLabel` that repeats the figure (color is never the only signal). Replacing them with the ring remains a follow-up.
- **D7 — Provisional and n.** Line `calibration-count` "Basado en {{count}} revisión/revisiones reveladas" (Based on {{count}} revealed review(s); plurals `_one`/`_other`). With `provisional`: neutral chip `calibration-provisional` "PROVISIONAL" + note "Con menos de 5 revisiones el índice es orientativo" (with fewer than 5 reviews the index is indicative). Without `provisional` they are not rendered.
- **D8 — Empty state (`n = 0`).** Card `calibration-empty` with title and body ("Revela tu primera Revisión a Ciegas para ver tu calibración" — reveal your first Blind Review to see your calibration); no figures, no bars, no chip. No navigation button (there is no direct action).
- **D9 — Load on focus.** `CalibrationScreen` uses `useFocusEffect` + `getDatabase()` (pattern from `BlindReviewListScreen`), states `loading | error | ready`; error → `calibration-load-error` (`accessibilityRole="alert"`) without logging the error. It does not call `promoteDueReviews` nor reminders (it writes nothing). Heading `accessibilityRole="header"` with `t(TAB_TITLE_KEYS.calibration)` (required by `navigation.test.tsx`) and a fixed explanation `calibration.explainer` (what I_s is and what the sign means).
- **D10 — Retire the placeholder.** Calibration was the last consumer of `src/components/PlaceholderScreen.tsx`: it is deleted together with the `placeholder.*` keys (ES/EN), and `navigation.test.tsx` stops looking for "PRÓXIMAMENTE"/`placeholder-*` (see Expected File Changes). The sample `"<Text>{t('placeholder.body')}</Text>"` in `no-hardcoded-ui-strings.test.ts` is a test literal of the guard: it is not touched.

## Acceptance Scenarios

### Scenario 1: computation with weights 1 / 0.5 / 0
Given samples (80, met), (60, partial), (40, not_met)
Then `meanConfidence = 0.6`, `meanFulfillment = 0.5`, `index ≈ 0.1`, `reviewCount = 3`, `provisional = true`; the view: "60 de 100", "50 de 100", "+10 puntos", `direction: 'over'`.

### Scenario 2: sign and edges
Given (100, met) → `index = 0`, `none`; (0, met) → `−100 puntos`, `under`; (100, not_met) → `+100`, `over`; 5 samples → `provisional = false`; 4 → `true`; empty → `null` / `{ status: 'empty' }`; confidence 101, −1, 50.5 or unknown `fulfillment` → `RangeError`. Consistent rounding: (10, met), (10, partial), (10, not_met), (11, not_met) → view "10 de 100", "38 de 100", `indexPoints = −28`.

### Scenario 3: only Revealed ones count
Given Decisions with a Review scheduled, available, recorded but not revealed (Confidence 99, `not_met`) and two revealed (one `reviewed` and one `reverted`)
When `loadCalibration`
Then `reviewCount = 2` and the means only use the two revealed ones; the Reverted one counts.

### Scenario 4: deleting a revealed Decision excludes it
Given two revealed Reviews
When a Decision is deleted with `repos.decisions.delete(id)` (cascade to `blind_review`)
Then `loadCalibration` returns `reviewCount = 1` with the figures of the remaining one; deleting the other gives `{ status: 'empty' }`.

### Scenario 5: Calibration tab
Given 0 revealed → `calibration-empty`, no `%`, no I_s figures. Given 3 revealed → signed I_s, two bars with "N de 100", `calibration-count` "Basado en 3 revisiones reveladas", "PROVISIONAL" chip; with 5 → no chip. Screen text without `%`, without Dilemma/Criterion/Actual Outcome text nor sealed sentinels (Pre-mortem, Containment, L_max, Assumptions, Barbell, justification).

### Scenario 6: recomputed when returning to the tab
Given the empty Calibration tab and a recorded Review
When the user reveals it in `/blind-review/[id]` and returns to Calibration
Then they see `reviewCount = 1` without restarting the app.

### Scenario 7: EN
Given EN language → "Calibration", "Overconfidence", "PROVISIONAL", "Based on 1 revealed review", "+10 points", "60 out of 100".

## Repository Research

### Files Inspected

- `app/(tabs)/calibration.tsx` (uses `PlaceholderScreen`), `app/(tabs)/review.tsx`/`active.tsx` (pattern: the route only renders a component from `src/<module>/components`), `src/navigation/tabs.ts`.
- `src/components/PlaceholderScreen.tsx` (only remaining consumer: Calibration), `src/__tests__/navigation.test.tsx` (uses `/calibration` as the placeholder in 5 tests), `src/__tests__/onboarding.test.tsx` (deep link `/calibration` without accepting: still valid).
- `src/review/{blindReview,reveal}.ts` (`FULFILLMENT_VALUES`, `RECORDED_STATUSES`, `READ_ONLY_CLOCK`, `loadRevealedReview`), `src/review/components/BlindReviewListScreen.tsx` (`useFocusEffect`, loading states, `Card`).
- `src/db/blindReviewRepository.ts` (`markRevealed`, no aggregate reader), `src/db/decisionRepository.ts` (cascading `delete`), `src/db/migrations.ts` (`initial_confidence` CHECK integer 0–100, `fulfillment IN ('met','partial','not_met')`, CHECK `revealed_at → recorded_at`, `ON DELETE CASCADE`), `src/db/types.ts` (`getAll`).
- `src/__tests__/blind-review-reveal.test.tsx` (seeds with sentinels and `committed_at` relative to the real time, failing `fetch`, fake scheduler).
- `src/theme/tokens.ts`, `src/components/ui/Chip.tsx`, `src/i18n/locales/es.ts` (`_one`/`_other` plurals).
- `CONTEXT.md`, `docs/domain-model.md` (I_s, deletion), `DESIGN.md` (I_s Indicator, Do's and Don'ts), `docs/design/source/stitch/4_blind_retrospective_audit.html` (I_s card: ring, "GAP −27%", "MODERATE BIAS" — not taken), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `PROGRESS.md`, `docs/specs/blind-review-reveal.md`.

### Existing Patterns To Follow

- React-free service + closed DTO with an exact-keys test; screens with `useFocusEffect`, errors not logged; `renderRouter` tests with `allText()`/sentinels; SQL with `?` (here without parameters).

### Current Gaps

- No aggregate reader of revealed Reviews, no I_s computation, tab still a placeholder, no `react-native-svg`.

## Technical Approach

Repository: `listRevealedCalibrationSamples` (D2). `src/calibration/overconfidence.ts`: types `CalibrationSample`, `OverconfidenceIndex`, `FULFILLMENT_SCORE`, `PROVISIONAL_THRESHOLD`, `computeOverconfidenceIndex` (D3). `src/calibration/calibration.ts`: `toCalibrationView(index | null)` (D4/D5) and `loadCalibration(db)`. `src/calibration/index.ts` exports the public API. UI: `CalibrationScreen` (D9) + `OverconfidenceIndicator` (D6/D7) + empty state (D8); `app/(tabs)/calibration.tsx` only renders `CalibrationScreen`. Delete `PlaceholderScreen` and `placeholder.*` (D10).

## Expected File Changes

- `src/db/blindReviewRepository.ts` — modify; `listRevealedCalibrationSamples()` and comment (read only).
- `src/db/__tests__/repositories.test.ts` — modify; the reader only returns revealed ones, only those two keys, and excludes after `decisions.delete`.
- `src/calibration/{overconfidence,calibration,index}.ts` — create.
- `src/calibration/__tests__/overconfidence.test.ts` — create (Scenarios 1–2, weights, rounding, `-0`).
- `src/calibration/__tests__/calibration.test.ts` — create (Scenarios 3–4 on `node:sqlite` with fixtures; exact keys of `CalibrationView`).
- `src/calibration/components/{CalibrationScreen,OverconfidenceIndicator}.tsx` — create.
- `app/(tabs)/calibration.tsx` — modify; renders `CalibrationScreen`.
- `src/components/PlaceholderScreen.tsx` — delete; `src/i18n/locales/{es,en}.ts` — remove `placeholder.*`, add `calibration.*`.
- `src/__tests__/navigation.test.tsx` — modify: the locale tests (chips `it.each` and the en-US one) check the title of the Calibration empty state in ES/EN; the theme one checks `calibration-screen` with `colors.background` and `calibration-empty`; the "placeholder without primary button" one becomes "Calibration shows its heading and the empty state". Same number of cases, without relaxing tab assertions.
- `src/__tests__/overconfidence-index.test.tsx` — create (`renderRouter`, Scenarios 5–7).

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens, I_s Indicator, Do: "I_s with n"; Don't: invented probabilities, gamification) and, only as inspiration, the I_s card of `4_blind_retrospective_audit.png`. **Not** taken: `%`, "GAP", "MODERATE BIAS", "Calibration Output Generated", ring (D6).
- Components: `Card`, `Chip` (neutral tone), `@/theme` (no hex, no `fontWeight`, ≥ 11 px; figure in JetBrains Mono). States: loading (nothing or the heading), error, empty, with data provisional / non-provisional. No new design artifact; the empty-state illustration remains open in `DESIGN.md`.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update **before the code** — (a) shield rule: add `CalibrationView` (D5) as the only thing Calibration shows, only aggregates of Reviews with non-null `revealed_at`, never per-Decision data; extending it requires changing the rule first; (b) in the `revealed_at` rule, replace "Calibration will read" with the current rule: I_s is read only with `listRevealedCalibrationSamples` and derived when shown (MUST NOT persist it); (c) figures: I_s and means in "points"/"N out of 100", without `%`.
- `ARCHITECTURE.md`: update — module `src/calibration` (dependencies: only `@/db`; pure `overconfidence.ts`), real Calibration tab; data inventory unchanged (no migration).
- `docs/architecture/modules.md`: update (new section `src/calibration`; remove `PlaceholderScreen`). `docs/domain-model.md`: update (Overconfidence Index: source, not persisted, Reverted ones count, presentation in points without `%`, no thresholds). `docs/risks-and-open-questions.md`: D1–D10 entry in Decided. `DESIGN.md`: minimal update of "I_s Indicator" (bars in MVP; ring deferred). `AGENTS.md`, `CONTEXT.md`: not needed.

## Product Rules Impact

- Deterministic Engine / LLM does not classify: **n/a** — neither the Engine nor the LLM runs; no network (test with failing `fetch`).
- Ventana with Pre-mortem/Containment/L_max: n/a.
- Sealed Reasoning immutable and hidden until recorded: **applies** — only the Initial Confidence of **revealed** Reviews (after recording) is aggregated; nothing per Decision; no writes (Scenario 3, keys test, Scenario 5 sentinels).
- No invented probabilities: **applies** — I_s is derived from the user's figures and records, with `n` always visible and "provisional" if n < 5; no `%`, no thresholds or probabilities ("no %" tests).
- Content off the device: **applies** — everything local; errors neither logged nor with content.
- Crisis signals: n/a — there is no new user text.
- i18n ES/EN: **applies** — keys `calibration.{explainer, confidenceLabel, fulfillmentLabel, pointsOutOf100, indexLabel, indexPoints_one, indexPoints_other, direction.{over,under,none}, count_one, count_other, provisionalChip, provisionalNote, empty.{title,body}, loadError, a11y.{confidenceBar,fulfillmentBar}}` (the final list is set by the implementer; same keys and placeholders ES/EN). `placeholder.{comingSoon,body}` are removed.

`CONSTRAINTS.md` rules touched: anti-hindsight shield (new closed DTO); single writer of `revealed_at` (only read); SQL with `?`/no interpolation; no SQLite time functions; do not persist derived data; nothing in `app/` except the route; tokens, no hex, reserved coral, ≥ 11 px, no `fontWeight`; i18n in `t()`; `deleteAllData` (no new store); migrations (none: stays v5); `Clock` (not used: the computation does not depend on time).

## Implementation Plan

1. `CONSTRAINTS.md` (a–c) and `docs/domain-model.md`.
2. `listRevealedCalibrationSamples` + repository tests.
3. `overconfidence.ts`, `calibration.ts` + unit tests (including deletion).
4. UI (`CalibrationScreen`, `OverconfidenceIndicator`), route, i18n, retire `PlaceholderScreen`, update `navigation.test.tsx`.
5. `renderRouter`, negatives, remaining docs, emulator and evidence.

## Implementation Tasks

- [ ] Update `CONSTRAINTS.md` and `docs/domain-model.md`.
- [ ] Repository + `repositories.test.ts`.
- [ ] `computeOverconfidenceIndex` + `toCalibrationView` + `loadCalibration` with tests (Scenarios 1–4, exact keys).
- [ ] Screen, indicator, empty state, ES/EN i18n; delete `PlaceholderScreen` and `placeholder.*`.
- [ ] Adapted `navigation.test.tsx`; `src/__tests__/overconfidence-index.test.tsx`.
- [ ] `ARCHITECTURE.md`, `modules.md`, `DESIGN.md`, `risks-and-open-questions.md`; `PROGRESS.md` (close the `overconfidence-index` obligation) and `feature_list.json` (this entry only).

## Verification Plan

- Unit: `npx jest src/calibration src/db/__tests__/repositories.test.ts` — Scenarios 1–4 (includes "deleting a revealed Decision excludes it from the computation"), weights 1/0.5/0, consistent rounding, `-0`, threshold 5, exact keys.
- Integration `src/__tests__/overconfidence-index.test.tsx` (`renderRouter`, failing `fetch`, fake scheduler, seeding with `committed_at` relative to the real time like `blind-review-reveal.test.tsx`): empty; 3 revealed (provisional) with figures; 5 revealed without chip; recorded but not revealed does not count; revealing in `/blind-review/[id]` and returning to the tab updates (Scenario 6); EN; no `%` or sentinels in the text.
- `navigation.test.tsx`, `onboarding.test.tsx`, `blind-review-*.test.tsx` and guards (`catalogs`, `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `no-db-time-defaults`) green without relaxing.
- Gate: `./init.sh`.
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: empty Calibration tab; after revealing a Review (force the day with `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>`, restore `auto_time 1`), I_s with "PROVISIONAL". Screenshots in `docs/evidence/overconfidence-index/` (empty ES, with data ES, with data EN). With `font_scale` 1.3 check that the bars and the figure are not truncated. If the emulator schema comes from another branch: `adb shell pm clear host.exp.exponent`. iOS not verified.

### Negative Checks

1. Remove `b.revealed_at IS NOT NULL` from the reader's `WHERE` → Scenario 3 (repository and `calibration.test.ts`) and the integration "recorded but not revealed does not count" fail.
2. Change `partial` to `1` (or `0`) in `FULFILLMENT_SCORE` → the weights tests fail.
3. Change the threshold to `n <= 5` → "5 reviews without provisional" fails.
4. Persist/cache the result in module memory between calls (`let cache`) → Scenario 4 (deletion) or Scenario 6 fails.
5. Add `decisionIds` (or `dilemmaTexts`) to `CalibrationView` → the exact-keys test fails.
6. Format the figure with `%` → the "no %" tests fail.
7. Show `indexPoints` as `Math.round(index·100)` instead of the subtraction → the consistent-rounding case fails (sample where they differ: confidences 10, 10, 10, 11 with `met, partial, not_met, not_met` → means 10.25 and 37.5 → "10 de 100", "38 de 100", displayed I_s −28; `Math.round(−27.25)` would give −27).

Record how many tests fail for each one and check the identical tree after reverting.

## Evidence To Capture

- `./init.sh` exit 0 with suites/tests; N1–N7 with number of failures; ES/EN screenshots; note that iOS is unverified. Detail in `docs/evidence/overconfidence-index/evidence.md`; validation line in `feature_list.json`; short session in `PROGRESS.md`.

## Validator Checklist

- [ ] Scope: no history, Brier, thresholds, dependencies, migration, writes or changes in `/blind-review/[id]`.
- [ ] Only Reviews with `revealed_at` count (Reverted included); deleting a Decision excludes it; nothing is persisted.
- [ ] Weights 1/0.5/0, n visible, "provisional" if n < 5, empty state with n = 0.
- [ ] Closed `CalibrationView`; no per-Decision data nor individual sealed data; no `%`; no keep justification.
- [ ] `PlaceholderScreen` retired without relaxing the tab assertions; guards green.
- [ ] `CONSTRAINTS.md` updated before the code; `renderRouter` added; negatives run and reverted; docs and evidence; [human review] decisions (D2, D4, D5, D6) listed in the PR.
