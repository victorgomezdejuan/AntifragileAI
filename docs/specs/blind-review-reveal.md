# Feature Implementation Spec: After recording, the user sees their original reasoning side by side

## Source Feature

- `id`: blind-review-reveal
- `area`: review
- `depends_on`: blind-review-record (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "After recording the Actual Outcome, the user reveals and compares Initial Confidence, Pre-mortem and Evaluation with what happened; the Actual Outcome can no longer be edited." Verification: "State machine tests: Recorded → Revealed; not revealed without recording; not edited after revealing".

## Goal

Close the Blind Review: a **Recorded** Review can be **Revealed** (only once, `blind_review.revealed_at` = Clock) from `/blind-review/[id]`, right after recording or later from the Recorded section of the Review tab. Once revealed, the same route shows the **comparison**: "What you thought (day 0)" — Success Criterion, Initial Confidence, Pre-mortem and Containment Plan (if sealed, Ventana) and the sealed Evaluation of the chosen Option — next to "What happened (day N)" — Actual Outcome, Fulfillment and shocks —, all read-only. Revealed ones move to their own section of the list so they can be consulted again. `src/review` (service, repository, screens) from `blind-review-record` is reused; there is no migration.

## Non-Goals

- Overconfidence Index (I_s), deltas, "gap", metrics or the Calibration tab (`overconfidence-index`); `revision_revelada` event (`beta-anonymous-events`); day-30 notification (`review-reminder`).
- Showing Assumptions (text/state), sealed L_max, Barbell parts (or Bar), sealed Facts, Engine reasons, `engineVersion` or the keep justification: outside the reveal DTO (extending it requires changing `CONSTRAINTS.md` first).
- Editing, "un-revealing", archiving (`archived`) or deleting Decisions; changing `decision.status` (revealing does not touch it).
- Schema migration (columns and triggers exist since v1) or new store.
- Recomputing the Evaluation with the current Engine: the **sealed** one is shown.

## Job Story

When I have already recorded what happened with my decision,
I want to see side by side what confidence, what risks and what evaluation I had when I committed,
so I can measure honestly where I was wrong and calibrate my future confidence.

## Users And Permissions

- Single local user with the disclaimer accepted (route inside `Stack.Protected`, unchanged).

## Planner decisions

Non-interactive session: recommended option; the **[human review]** ones should be confirmed in the PR.

- **D1 — Revealing is a guarded, idempotent write.** `revealBlindReview(db, clock, decisionId)`: `assertId` (`not_found`); in **one** transaction: existing Decision (`not_found`); `blindReviewRepository.markRevealed(decisionId, now)` = `UPDATE blind_review SET revealed_at = ? WHERE decision_id = ? AND recorded_at IS NOT NULL AND revealed_at IS NULL AND EXISTS (SELECT 1 FROM decision d WHERE d.id = blind_review.decision_id AND d.status IN ('reviewed','reverted'))`. If it does not write, it rereads: no Review → `not_eligible`; `recorded_at IS NULL` → `not_recorded` (new code); already revealed → **success without writing** (idempotent, `revealed_at` intact); any other case → `state_conflict`. Does not change `decision.status`. No crisis gate (there is no new text).
- **D2 [human review] — No confirmation dialog to reveal.** The irreversible step (recording) was already confirmed; revealing does not alter what was recorded. `PrimaryButton` "Revelar mi razonamiento original" (Reveal my original reasoning) with the note "El Resultado Real queda fijado: no podrás cambiarlo" (The Actual Outcome is locked: you will not be able to change it).
- **D3 — Read only after revealing.** `loadRevealedReview(db, decisionId)` → `not_found | not_eligible | not_recorded | not_revealed | ready { view: BlindReviewRevealView }`; **only** `ready` carries sealed content, and only if `revealed_at IS NOT NULL` (in addition to `recorded_at`). `loadBlindReview` (blind form) does **not** change except to distinguish `recorded` from `revealed` (new state without content) so the screen knows what to load.
- **D4 [human review] — Closed DTO `BlindReviewRevealView`** (`src/review/reveal.ts`): `{ decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, isReverted, recordedDayNumber, original: { successCriterion, initialConfidence, preMortem: string | null, containmentPlan: string | null, evaluation: SealedEvaluationSummary | null }, outcome: { actualOutcome, fulfillment, unforeseenShocks: string[] } }`. `recordedDayNumber = dayNumber(committedAt, recordedAt)`. Exact-keys test (all nested ones). Never Assumptions, L_max, Barbell/`hasBarbell`, Facts, `engineVersion`, raw `sealedEvaluation`, keep justification or absolute dates.
- **D5 — Summarized, defensive sealed Evaluation.** `summarizeSealedEvaluation(sealed: unknown, chosenOptionId): SealedEvaluationSummary | null` (pure, `src/review/sealedEvaluation.ts`) = `{ optionClass, classByDoubt, profile, profileByDoubt, concaveWarning: boolean, warningByDoubt: boolean, signals: { code, byDoubt }[] }` of the **chosen Option**: validates with local closed lists (`'canica'|'ventana'`, `'convex'|'linear'|'concave'`, `SIGNAL_CODES` R3→R6 in the order of `src/intake/evaluation.ts`, firm ones first) typed with `satisfies` against `@/engine` types imported **only with `import type`** (no runtime import of `src/engine` or `src/intake`). `reversibility.options`/`asymmetry.options` without the Option or with unknown values → `null`; absent Signal sections (old Engine versions) = no Signals; present but malformed → `null`. With `null` the UI shows `review.reveal.evaluationUnavailable` (the `canicaDecision` fixture seals invalid JSON: it is the real test case). No reasons or template bodies: only chips with the existing keys `evaluation.class.<c>.chip`, `evaluation.profile.<p>`, `evaluation.signals.<code>.title`, `evaluation.byDoubtChip`.
- **D6 [human review] — Initial Confidence as "87 de 100" (87 out of 100)**, without `%`: it is the figure the user wrote (not a system probability), labelled "Tu Confianza Inicial (la escribiste tú)" (Your Initial Confidence (you wrote it)). `%` is avoided so it is not confused with system figures and so the Review "no %" tests are not relaxed. Fulfillment only as a label (Met/Partial/Not met), never 1/0.5/0; no I_s or deltas.
- **D7 [human review] — "Side by side" on mobile = two stacked blocks** (`blind-review-reveal-original` on top, `blind-review-reveal-outcome` below) with headings "Lo que pensabas · Día 0" (What you thought · Day 0) and "Lo que ocurrió · Día {{day}}" (What happened · Day {{day}}); no layout by screen width.
- **D8 — List: new "Revealed" section.** `BlindReviewAvailability` gains `'revealed'`; `listBlindReviews` includes revealed ones (`reviewed`/`reverted`, `revealed_at DESC, id DESC`) after Recorded. `BlindReviewSummary` gains no fields. Revealed card pressable → `/blind-review/[id]` with the note `review.list.revealedNote`. Recorded are still only the unrevealed ones (`PROGRESS.md` obligation).
- **D9 — UI in `BlindReviewScreen`** (same route `/blind-review/[id]`, no new route): the `blind-review-recorded` state (after recording) and `blind-review-already-recorded` (opening a Recorded one) add `PrimaryButton` `blind-review-reveal-button` → `revealBlindReview` → `loadRevealedReview` → state `blind-review-reveal` (new component `BlindReviewReveal`). Opening a Revealed one loads `blind-review-reveal` directly. Reveal error → `blind-review-error-message` (alert) by code. In the reveal: header (class/status quo/`REVERTIDA` chips, Option as header, Dilemma), original block (`blind-review-reveal-criterion`, `-confidence`, `-premortem`, `-containment` only if not `null`, `-evaluation` or `-evaluation-unavailable`), what-happened block (`-outcome-text`, `-fulfillment`, `-shocks` or "Sin shocks imprevistos" (No unforeseen shocks)), note `blind-review-reveal-locked` ("El Resultado Real es definitivo y ya no se puede editar" (The Actual Outcome is final and can no longer be edited)) and `GhostButton` `blind-review-back-to-list`. No editable fields. Coral only on the Ventana class chip and on the concave profile chip (`ruin`, as in Evaluation).

## Acceptance Scenarios

### Scenario 1: Recorded → Revealed (state machine)
Given a recorded, unrevealed Review (Decision `reviewed`)
When `revealBlindReview` is called with the Clock at T
Then `revealed_at = T`, `decision.status` stays `reviewed`, `loadRevealedReview` → `ready` and the list moves it from Recorded to Revealed. A second call at T+1 does not write and `revealed_at` stays T.

### Scenario 2: not revealed without recording
Given a Scheduled or Available Review that is not recorded (Decision `active`/`pending_review`/`reverted`)
When `revealBlindReview` is called
Then `BlindReviewError('not_recorded')`, `revealed_at` stays `NULL`; `loadRevealedReview` → `not_recorded` without content. Nonexistent Decision or non-integer id → `not_found`.

### Scenario 3: not edited after revealing
Given a revealed Review
Then `recordBlindReview` → `already_recorded` without changes; a direct `UPDATE` of `actual_outcome`/`fulfillment`/`unforeseen_shocks_json`/`recorded_at` aborts (`actual_outcome_immutable`) and one of `revealed_at` (another value or `NULL`) aborts (`revealed_at_immutable`); there is no repository function that edits them; the revealed UI has no editable fields.

### Scenario 4: sealed content only appears after revealing
Given a Ventana Decision with Criterion, Confidence 87, Pre-mortem, Containment and sentinels in L_max, Assumptions, Barbell parts, Facts and keep justification
When the form, the recorded state and the already-recorded state (before revealing) are rendered
Then neither "87", Pre-mortem, Containment nor any sentinel appears (except the Criterion in the form, D1 of `blind-review-record`).
When the user presses "Revelar" (Reveal)
Then Criterion, "87 de 100" (87 out of 100), Pre-mortem, Containment, Actual Outcome, Fulfillment and shocks appear; the L_max, Assumptions, Barbell, Facts and justification sentinels still do not appear, nor `%`.

### Scenario 5: Reverted and Canica
Given a recorded `reverted` Decision → it can be revealed and stays `reverted`. Given a Canica (without Pre-mortem or Containment) → those blocks are not rendered.

### Scenario 6: sealed Evaluation
Given a valid sealed Evaluation with the chosen Option concave by doubt and a firm Lindy Signal → class chips, concave profile + "by doubt", Warning and Lindy title. Given invalid JSON (fixture) → `blind-review-reveal-evaluation-unavailable` and the rest is shown.

### Scenario 7: ES/EN and list
Given EN as the language → button, headings, labels and the "Revealed" section in English. Opening a Revealed one from the list shows the comparison directly.

## Repository Research

### Files Inspected

- `src/review/{blindReview,errors,schedule,index}.ts` — `blind-review-record` service (closed DTOs, `headerOf`, `loadBlindReview`, `listBlindReviews` already filters `revealed_at IS NULL`).
- `src/review/components/{BlindReviewScreen,BlindReviewCard,BlindReviewListScreen}.tsx` — `recorded`/`alreadyRecorded` states, cards, sections.
- `src/db/blindReviewRepository.ts` (guarded `record`; comment anticipates the reveal), `src/db/decisionRepository.ts` (parsed sealed fields), `src/db/records.ts`, `src/db/migrations.ts` (CHECK `revealed_at IS NULL OR recorded_at IS NOT NULL`, triggers `blind_review_outcome_immutable`, `blind_review_revealed_immutable`), `src/db/testing/fixtures.ts` (invalid `sealedEvaluation`).
- `src/intake/evaluation.ts` (`SIGNAL_CODES`, firm/doubt order), `src/intake/components/EvaluationScreen.tsx` (chip keys and tones), `src/engine/{evaluate,asymmetry,reversibility}.ts` (types).
- `src/i18n/locales/es.ts` (`review.*`, `decision.confidence.suffix '%'`), `src/__tests__/blind-review-record.test.tsx` (seeding with sentinels, `allText`), `src/review/__tests__/blindReview.test.ts` (already writes `revealed_at` through direct SQL).
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `CONTEXT.md`, `PROGRESS.md`, `docs/specs/blind-review-record.md`, `docs/design/source/stitch/4_blind_retrospective_audit.{png,html}`.

### Existing Patterns To Follow

- Service without React with the write guarded in the `WHERE` inside `withTransaction` (not nested), reread for the code and `BlindReviewError` without content.
- Exact-keys DTO tests and sentinel tests through `allText()`; seeding with `committed_at` relative to the real time; `fetch` that fails if called.

### Current Gaps

- No writer of `revealed_at`, no reveal DTO, no `not_recorded` code, no safe reader of the sealed Evaluation (JSON `unknown`, possible old Engine versions).

## Technical Approach

`src/db/blindReviewRepository.ts` gains `markRevealed` (D1). `src/review/sealedEvaluation.ts` (pure, D5) and `src/review/reveal.ts` (`revealBlindReview`, `loadRevealedReview`, D4 DTO; reuses `headerOf` —export it from `blindReview.ts` or move it to an internal helper— and `dayNumber`). `errors.ts` adds `not_recorded`. `blindReview.ts`: `'revealed'` in the list (D8) and `loadBlindReview` → `revealed`. UI: `BlindReviewScreen` adds the button and the revealed state; new component `BlindReviewReveal`; `BlindReviewCard`/`BlindReviewListScreen` with the Revealed section. No changes in `app/` (the route already exists).

## Expected File Changes

- `src/db/blindReviewRepository.ts` — modify; guarded `markRevealed(decisionId, now)`; comment.
- `src/db/__tests__/repositories.test.ts` — modify; `markRevealed` guards (not recorded, already revealed, ineligible state) and triggers after revealing.
- `src/review/errors.ts`, `src/review/blindReview.ts`, `src/review/index.ts` — modify.
- `src/review/sealedEvaluation.ts`, `src/review/reveal.ts` — create.
- `src/review/__tests__/{sealedEvaluation,reveal}.test.ts` — create; `src/review/__tests__/blindReview.test.ts` — modify (Revealed section, `loadBlindReview` → `revealed`).
- `src/review/components/BlindReviewScreen.tsx`, `BlindReviewCard.tsx`, `BlindReviewListScreen.tsx` — modify; `src/review/components/BlindReviewReveal.tsx` — create.
- `src/i18n/locales/es.ts`, `en.ts` — new keys (see Product Rules Impact).
- `src/__tests__/blind-review-reveal.test.tsx` — create (`renderRouter`); `src/__tests__/blind-review-record.test.tsx` — modify only if a selector changes (it should not).

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens) and the bottom half of `4_blind_retrospective_audit.png` (illustrative: revealed block after the shield). **Not** taken from the mockup: Δ/gap/%, I_s, "MODERATE BIAS", "8.5/10" scores, "Epistemic Reality Check"/"Convexity Lesson" text, encrypted archive/sync/export.
- Existing components: `Card`, `Chip`, `PrimaryButton`, `GhostButton`; typography and colors from `@/theme` (no hex, no `fontWeight`, ≥ 11 px). Dimmed shield in the reveal (optional, without "disabled" text).
- States: Reveal button in recorded/already recorded; revealed; error by code; evaluation unavailable. No new design artifact.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update **before the code** — (a) shield rule: add `BlindReviewRevealView` (D4 fields), visible **only** with non-null `revealed_at`, and the `revealed` section of `BlindReviewSummary`; (b) new rule: `revealed_at` is written only with `revealBlindReview` → `blindReviewRepository.markRevealed` with `recorded_at IS NOT NULL AND revealed_at IS NULL` and the Decision `reviewed`/`reverted` in the `WHERE`; revealing does not change `decision.status`; (c) Evaluation rule: the sealed one in Review only as template chips via `summarizeSealedEvaluation`, without `%`.
- `ARCHITECTURE.md`: update — `src/review` also writes `blind_review.revealed_at`; `import type` from `@/engine` allowed only in `sealedEvaluation.ts`; data inventory (`revealed_at`, no migration).
- `docs/architecture/modules.md`: update (`src/review` section, `BlindReviewScreen` states). `docs/domain-model.md`: update (specifics of `Revealed`: what is shown, idempotency, no change of Decision status, I_s deferred). `docs/risks-and-open-questions.md`: entry D1–D9. `AGENTS.md`, `CONTEXT.md`: not needed.

## Product Rules Impact

- Deterministic Engine / LLM does not classify: **applies in part** — neither the Engine nor the LLM runs; the sealed output is shown with templates; no network (test with a `fetch` that fails).
- Ventana without Pre-mortem/Containment/L_max: n/a (nothing is committed).
- Sealed Reasoning immutable and hidden until recording: **applies** — revealing requires `recorded_at` (service + CHECK); content only comes out of `loadRevealedReview` with `revealed_at`; `decision_sealed`/`blind_review_*` triggers intact; tests for Scenarios 2–4 and exact keys.
- No invented probabilities: **applies** — the user's own Confidence as "N out of 100" without `%` (D6), Fulfillment without numeric values, no I_s or deltas; no-`%` test.
- Content off the device: **applies** — everything local; errors and logs only with code and id.
- Crisis signals: n/a — there is no new user text (the Actual Outcome already went through the gate when recorded).
- i18n ES/EN: **applies** — `review.list.sections.revealed`, `review.list.revealedNote`, `review.form.revealAction`, `review.form.revealNote`, `review.reveal.{originalTitle,outcomeTitle,criterionLabel,confidenceLabel,confidenceValue,preMortemLabel,containmentLabel,evaluationLabel,evaluationUnavailable,outcomeLabel,fulfillmentLabel,shocksLabel,noShocks,locked}`, `review.errors.not_recorded` (the implementer fixes the final list; same keys and placeholders in ES and EN; reuses `review.form.fulfillment.*` and `evaluation.*`).

`CONSTRAINTS.md` rules touched: injected `Clock`; SQL with `?`; no SQLite time functions; `blind_review_*` triggers not relaxed and no editing functions; anti-hindsight shield; `decision.status` writers (no changes: revealing does not write); Evaluation only with templates and without `%`; do not nest `withTransaction`; `deleteAllData` (no new store); nothing in `app/` except routes; tokens and coral; i18n.

## Implementation Plan

1. `CONSTRAINTS.md` and `docs/domain-model.md`.
2. `markRevealed` + repository tests.
3. `sealedEvaluation.ts`, `reveal.ts`, `errors.ts`, changes in `blindReview.ts` + unit tests.
4. UI (`BlindReviewReveal`, screen, card, list) and i18n.
5. `renderRouter`, negative checks, remaining docs, emulator and evidence.

## Implementation Tasks

- [ ] Update `CONSTRAINTS.md` (a–c) and `docs/domain-model.md`.
- [ ] `blindReviewRepository.markRevealed` + `repositories.test.ts`.
- [ ] `summarizeSealedEvaluation` + tests (valid, concave by doubt, firm Signals before by-doubt ones, absent sections, malformed, absent Option).
- [ ] `revealBlindReview`, `loadRevealedReview`, `not_recorded`, `'revealed'` in the list and in `loadBlindReview` + tests (Scenarios 1–5, exact keys, idempotency, fixed clock).
- [ ] `BlindReviewReveal`, button in `BlindReviewScreen`, Revealed section and card, ES/EN i18n.
- [ ] `src/__tests__/blind-review-reveal.test.tsx`.
- [ ] `ARCHITECTURE.md`, `modules.md`, `risks-and-open-questions.md`; `PROGRESS.md` (close the `blind-review-reveal` obligation; leave for `overconfidence-index` that it reads only Reviews with `revealed_at`) and `feature_list.json` (only this entry).

## Verification Plan

- Unit (`src/review/__tests__/{reveal,sealedEvaluation,blindReview}.test.ts`, `src/db/__tests__/repositories.test.ts`) with `createFixedClock`: Scenarios 1–3, 5, 6; exact keys of `BlindReviewRevealView` (and nested ones) and of `SealedEvaluationSummary`; `loadRevealedReview` without content in every non-`ready` state; `decision.status` unchanged when revealing.
- Integration `src/__tests__/blind-review-reveal.test.tsx` (`renderRouter`, `fetch` that fails, fake scheduler): record → Reveal button → comparison (Scenario 4 with sentinels, "87 de 100", no `%`); open a Recorded one from the list → Reveal; a Revealed one appears under "Reveladas" (Revealed) and opens the comparison directly; Canica without Pre-mortem; Reverted; evaluation unavailable with the fixture; EN.
- `blind-review-record.test.tsx` and `navigation.test.tsx` stay green without relaxing.
- Gate: `./init.sh` (feature_list check + typecheck + lint + test).
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: with a recorded Review (from `blind-review-record` or forcing the day with `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>`, restore `auto_time 1`) press Reveal; screenshots in `docs/evidence/blind-review-reveal/`: recorded state with button, Ventana comparison (top and bottom), list with Revealed, EN of the comparison. iOS not verified. If the emulator schema is from another branch: `adb shell pm clear host.exp.exponent`.

### Negative Checks

1. Remove `recorded_at IS NOT NULL` from the `WHERE` of `markRevealed` → "not revealed without recording" fails (repository; the CHECK would fail with an SQL error instead of `not_recorded`).
2. Remove the `revealed_at IS NOT NULL` condition from `loadRevealedReview` → the "no content before revealing" tests fail.
3. Add `lMax` (or `assumptions`) to `BlindReviewRevealView` and render it → exact keys and sentinels fail.
4. Remove `revealed_at IS NULL` from the `WHERE` of `markRevealed` → idempotency fails (the trigger aborts the second call).
5. Show Confidence with `decision.confidence.suffix` (`%`) → the no-`%` test fails.
6. Make `summarizeSealedEvaluation` throw on invalid JSON instead of returning `null` → the "evaluation unavailable" scenario fails.
7. Go back to filtering `revealed_at IS NULL` without a Revealed section in `listBlindReviews` → the list test fails.

Record how many tests fail for each and check the tree is identical after reverting.

## Evidence To Capture

- `./init.sh` exit 0 with number of suites/tests; result of N1–N7; ES/EN screenshots; note that iOS is not verified. Details in `docs/evidence/blind-review-reveal/evidence.md`; validation line in `feature_list.json`; brief session in `PROGRESS.md`.

## Validator Checklist

- [ ] Scope: no I_s, no events, no notification, no migration, no change of `decision.status`.
- [ ] Recorded → Revealed guarded, idempotent and with the Clock; not revealed without recording; nothing editable after revealing (triggers intact, no editing functions).
- [ ] Sealed content only after revealing and only the D4 fields; no Assumptions, L_max, Barbell, Facts, `engineVersion` or justification.
- [ ] Sealed Evaluation only as template chips; invalid JSON does not break the screen; `src/review` without runtime import of `src/engine`/`src/intake`.
- [ ] No `%`, no figures except "N out of 100" and days; ES/EN i18n and guards (`catalogs`, `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `no-db-time-defaults`) green and not relaxed.
- [ ] `CONSTRAINTS.md` updated before the code; `renderRouter` added; negative checks run and reverted; docs and evidence; [human review] decisions (D2, D4, D6, D7) listed in the PR.
