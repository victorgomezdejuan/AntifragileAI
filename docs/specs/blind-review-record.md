# Feature Implementation Spec: On day 30 the user records the Actual Outcome without seeing their reasoning

## Source Feature

- `id`: blind-review-record
- `area`: review
- `depends_on`: commit-canica-decision (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "From day 30 the Decision becomes Pending review; the user records the Actual Outcome, Fulfillment and unforeseen shocks while the Sealed Reasoning stays hidden." Verification: "Test with a simulated clock: not available on day 29, available on day 30" and "Test: the Sealed Reasoning is not rendered before recording". Notes: "Visual reference: 4_blind_retrospective_audit.png. Also applies to Reverted Decisions. Late review always available."

## Goal

The **Review** tab stops being a placeholder: it lists the **Available** Blind Reviews (from `scheduled_for`, day 30 in fixed ms, with no later limit), the **Scheduled** ones (with the days remaining) and the **Recorded** ones (pending reveal). From an Available one, the `/blind-review/[id]` screen lets the user record, only once and irreversibly, the **Actual Outcome** (text), the **Fulfillment** of the Success Criterion (met / partial / not met) and the **unforeseen shocks** (0–3 texts), without showing the Sealed Reasoning. It applies equally to `active`, `pending_review` and `reverted` Decisions. On recording, an ongoing Decision moves to `reviewed`; a Reverted one stays `reverted`. The `active → pending_review` transition is written with a guarded update at startup and when opening Review, but all logic derives availability from `scheduled_for` and the Clock (never from the stored status).

## Non-Goals

- Revealing the Sealed Reasoning or comparing it with the Actual Outcome, editing the Actual Outcome (covered by `blind-review-reveal`; here the record is already immutable by trigger).
- Day-30 notification (`review-reminder`), Review-pending mark in Active or denied-notifications warning for Reviews.
- Overconfidence Index, Calibration tab, beta events.
- Archiving Decisions (`archived`), deleting Decisions, 60/90-day Reviews.
- Schema migration (see D5) or new store.

## Job Story

When 30 days (or more) have passed since I committed a decision,
I want to record what actually happened and whether I met my criterion before seeing what confidence and reasoning I had,
so my memory does not rewrite what I thought and my calibration is measured honestly.

## Users And Permissions

- Single local user with the disclaimer accepted (routes inside `Stack.Protected`).

## Planner decisions

Non-interactive session: recommended option; the **[human review]** ones should be confirmed in the PR.

- **D1 [human review] — The Success Criterion IS shown in the recording form.** Fulfillment is "of the Success Criterion" (`CONTEXT.md`); without seeing it the user would judge against what they now believe success was (moving the goalposts = hindsight bias). `CONTEXT.md` defines Sealed Reasoning as Evaluation, Facts, Pre-mortem and Initial Confidence (the Criterion is not there), but the shield rule in `CONSTRAINTS.md` lists it: the implementer **MUST** first update that rule with the `BlindReviewView.successCriterion` exception. **Never** shown: Initial Confidence, Assumptions (text, weight or state), L_max, Pre-mortem, Containment Plan, Barbell parts, sealed Facts or Evaluation, `engineVersion` or the keep justification. Alternative if the PR rejects it: remove the field from the DTO and its render (a local change) and revert the exception.
- **D2 [human review] — No Barbell Bar in Review** (closes D5 of `decision-barbell-structure` for Review): the blind form shows the minimum needed to recognize the Decision; `hasBarbell` does not enter any `src/review` DTO.
- **D3 — Derived availability.** Available ⇔ `blind_review.recorded_at IS NULL` and `now >= scheduled_for` (`scheduled_for = committed_at + 30·DAY_MS`, already sealed) and Decision `active`/`pending_review`/`reverted`. No upper limit (late review). Day 29 (or `scheduled_for − 1 ms`) not available; exact day 30 available. Pure function `isReviewAvailable(scheduledFor, recordedAt, now)` and `daysUntilAvailable(scheduledFor, now) = ceil((scheduledFor − now)/DAY_MS)`.
- **D4 [human review] — Who writes `pending_review`.** `promoteDueReviews(db, clock)` (`src/review`) runs **one** guarded `UPDATE` `decisionRepository.markPendingReviewDue(now)`: `SET status='pending_review', updated_at=? WHERE status='active' AND EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = decision.id AND r.recorded_at IS NULL AND r.scheduled_for <= ?)` (returns the number of rows). It is called at startup (`app/_layout.tsx`, before `syncCheckinReminders`, under the same conditions) and when the Review tab gains focus; it never throws (in development only a code). It never touches `reverted`. Since the logic is derived (D3), the stored status is informational and an `UPDATE` failure does not block recording.
- **D5 — No migration (v6 is not used).** The `blind_review` columns, CHECK and triggers exist since v1 (`blind_review_outcome_immutable` already prevents editing the Actual Outcome). New writers check the state in the `WHERE` of their own write and inside a transaction.
- **D6 — Recording (`recordBlindReview(db, clock, decisionId, input)`).** Order: (1) `assertId`; (2) crisis gate `hasCrisisSignal([actualOutcome, ...shocks])` **before** validating and opening the transaction → `CrisisSignalError('local')`, nothing is written; (3) pure validation `validateBlindReviewInput`: `actualOutcome` 1–1000 after `trim` (`invalid_outcome`), `fulfillment ∈ {met, partial, not_met}` with no default value (`invalid_fulfillment`), `shocks`: trimmed, empty ones discarded, at most 3 (`too_many_shocks`) and each ≤ 160 (`shock_too_long`); (4) in **one** transaction: existing Decision (`not_found`), `blindReviewRepository.record(decisionId, { recordedAt: now, actualOutcome, fulfillment, unforeseenShocks }, now)` = `UPDATE blind_review SET recorded_at, actual_outcome, fulfillment, unforeseen_shocks_json WHERE decision_id = ? AND recorded_at IS NULL AND scheduled_for <= ? AND EXISTS (decision d with d.id = blind_review.decision_id AND d.status IN ('active','pending_review','reverted'))`; if it does not write, it rereads to return `already_recorded` / `not_available` / `not_eligible` and ROLLBACK; (5) if the Decision was `active`/`pending_review`, `decisionRepository.markReviewed(id)` (`SET status='reviewed', updated_at WHERE id = ? AND status IN ('active','pending_review') AND EXISTS (recorded review)`; `false` → `state_conflict` and ROLLBACK). A `reverted` one does not change status. Shocks as JSON `string[]` (`[]` = "none"; never `NULL` after recording). `recorded_at` = Clock (actual date, also when late). `BlindReviewError` with code and id, no content.
- **D7 [human review] — Check-in reminders.** `isReminderEligible(db, decision, now)` (`src/tracking/reminders.ts`) adds `now < review.scheduledFor`: a Decision with an overdue Review is already "Pending review" even if its `status` is still `active`, so it stops having a Check-in reminder and the `checkinDue` chip (consistent with D3 of `checkin-reminders`) without depending on D4. After recording, the screen calls `syncCheckinReminders` (as after reverting). No new notification is scheduled (`review-reminder`).
- **D8 [human review] — Closed DTOs (`src/review/blindReview.ts`).** `BlindReviewSummary = { decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, isReverted, availability: 'available' | 'scheduled' | 'recorded', daysUntilAvailable: number | null }` (only `scheduled` carries days). `BlindReviewView = { decisionId, dilemmaText, chosenOption, reversibilityClass, isReverted, dayNumber, successCriterion }` (`dayNumber = floor((now − committedAt)/DAY_MS)`, integer). `loadBlindReview` → `not_found | scheduled { daysUntilAvailable } | recorded | not_eligible | ready { view }`; non-`ready` states carry no content. Exact-keys tests.
- **D9 — List (`listBlindReviews(db, clock)`).** Includes `active`/`pending_review`/`reverted` Decisions without an Actual Outcome (Available by `scheduled_for ASC`; Scheduled by `scheduled_for ASC`) and recorded, unrevealed ones (`revealed_at IS NULL`, Decision `reviewed`/`reverted`, by `recorded_at DESC`). Excludes `archived`. Reverted ones carry a neutral `REVERTIDA` (REVERTED) chip.
- **D10 — UI.** Tab `app/(tabs)/review.tsx` → `BlindReviewListScreen` (`review-screen`, header `Revisión` (Review) with `accessibilityRole="header"`, `useFocusEffect`: `promoteDueReviews` and then `listBlindReviews`): sections `review-section-available|scheduled|recorded`, cards `review-item-<decisionId>` (class chip, `STATU QUO` when applicable, Option, Dilemma in 2 lines, `REVERTIDA` chip; Available and Recorded pressable → `/blind-review/[id]`; Scheduled not pressable with "Disponible en {{count}} días" (Available in {{count}} days)), empty `review-empty`, error `review-load-error`. New route `app/blind-review/[id].tsx` → `BlindReviewScreen` (`blind-review-screen`): header (class, Option, Dilemma, "Día {{day}}" (Day {{day}}), `REVERTIDA` chip), shield block `blind-review-shield` ("Tu razonamiento original está oculto hasta que registres lo que ocurrió" (Your original reasoning stays hidden until you record what happened), no hash or figures), Criterion `blind-review-criterion` (D1), `TextField` `blind-review-outcome` with counter, selector `blind-review-fulfillment-met|partial|not_met` (`accessibilityRole="radio"`, `accessibilityState.checked`, no numeric values, no coral on "No cumplido" (Not met)), shocks `blind-review-shock-<i>` (up to 3, `GhostButton` `blind-review-add-shock`, remove `blind-review-remove-shock-<i>`), `PrimaryButton` `blind-review-submit` → validation and crisis check on screen (crisis → `router.push('/help-resources')` without writing) → confirmation `Alert` ("Registrar es definitivo" (Recording is final), Cancelar / Registrar (Cancel / Record)) → `recordBlindReview` → `syncCheckinReminders` → state `blind-review-recorded` (polite: "Resultado Real registrado; podrás compararlo con tu razonamiento original más adelante" (Actual Outcome recorded; you will be able to compare it with your original reasoning later) + `GhostButton` "Volver a Revisión" (Back to Review)). States `blind-review-loading`, `blind-review-scheduled` (with days), `blind-review-already-recorded`, `blind-review-unavailable`, `blind-review-error` (alert, by code). Coral forbidden here except for the Ventana class chip.

## Acceptance Scenarios

### Scenario 1: day 29 no, day 30 yes (simulated clock)
Given a Decision committed at T (Review `scheduled_for = T + 30 d`)
When the Clock reads T + 29 d (and T + 30 d − 1 ms)
Then `listBlindReviews` gives it as `scheduled` (1 day), `loadBlindReview` → `scheduled`, `recordBlindReview` → `not_available` without writing and `promoteDueReviews` changes nothing.
When the Clock reads exactly T + 30 d
Then it is `available`, it can be recorded and `promoteDueReviews` moves it to `pending_review`.

### Scenario 2: happy-path recording of an ongoing Decision
Given an Available Review
When the user writes the Actual Outcome, chooses "Parcial" (Partial), adds a shock, presses Record and confirms the dialog
Then `blind_review` ends up with `recorded_at` = Clock, trimmed text, `fulfillment='partial'`, `["shock"]`; the Decision moves to `reviewed`, leaves Active, `checkin-<id>` is cancelled and the list shows it under Recorded.

### Scenario 3: Reverted and late review
Given a `reverted` Decision whose Review has been overdue for 200 days
Then it appears under Available with the `REVERTIDA` chip; on recording it stays `reverted` and its `blind_review` is recorded. `promoteDueReviews` never touches it.

### Scenario 4: Sealed Reasoning hidden (sentinels)
Given a Decision with sentinels in L_max, Pre-mortem, Containment, Barbell parts, Assumptions, the L_max/Upside texts of the Facts, keep justification and Initial Confidence 87
When the list, the form, the dialog and the recorded state are rendered
Then no sentinel appears, nor "87", nor `%`, nor the Barbell Bar; the Option, the Dilemma and the Criterion (D1) do appear.

### Scenario 5: crisis
Given the form
When the Actual Outcome or a shock contains a crisis signal
Then the app navigates to `/help-resources`, the dialog is not shown and nothing is written (and the service throws `CrisisSignalError` if called directly).

### Scenario 6: validation and double recording
Given the form
When the text is empty, Fulfillment is missing, there are 4 shocks or one is > 160
Then error by code without writing. Given an already recorded Review, `recordBlindReview` → `already_recorded` without changes (and the trigger still aborts any direct `UPDATE`).

### Scenario 7: ES/EN and deep link
Given EN as the language
Then list and form in English; `/blind-review/abc` or a nonexistent id shows `blind-review-unavailable`.

## Repository Research

### Files Inspected

- `src/db/migrations.ts` — `blind_review` v1 (all-or-nothing CHECK, triggers `blind_review_schedule_immutable`, `blind_review_outcome_immutable`, `blind_review_revealed_immutable`), `decision.status` CHECK includes `pending_review`/`reviewed`.
- `src/db/blindReviewRepository.ts` — only `create/getById/getByDecision/delete`; `unforeseenShocks` is already parsed from JSON.
- `src/db/decisionRepository.ts` — `listByStatus`, `markReverted` (guarded `UPDATE` pattern with `NOT EXISTS` on `blind_review`).
- `src/db/records.ts`, `src/db/testing/fixtures.ts` (`canicaDecision`, `committedDecision`, `FIXED_NOW`).
- `src/tracking/reminders.ts` (`isReminderEligible`, `syncCheckinReminders`), `src/tracking/activeDecisions.ts` (uses `isReminderEligible` for `checkinDue`), `src/tracking/reevaluation.ts` and `components/ReevaluationScreen.tsx` (pattern of service + errors by code + crisis gate + `Alert` + sync), `src/tracking/index.ts`.
- `app/(tabs)/review.tsx` (placeholder), `app/_layout.tsx` (protected routes, sync at startup), `app/reevaluation/[id].tsx` (`parseId`).
- `src/__tests__/navigation.test.tsx` (the Review tab must keep showing the "Revisión" header), `src/__tests__/stale-reevaluation.test.tsx` (sentinels, fake scheduler, `Alert` spy, fetch mock).
- `src/lib/clock.ts` (`DAY_MS`, `createFixedClock`), `src/safety/index.ts` (`hasCrisisSignal`, `CrisisSignalError`), `src/privacy/deleteAllData.ts`.
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/domain-model.md` (Decision and Review state machines), `CONTEXT.md`, `PROGRESS.md` (obligations), `docs/design/source/stitch/4_blind_retrospective_audit.png`.

### Existing Patterns To Follow

- Service without React + writes guarded in the `WHERE` inside `withTransaction` (not nested) and a domain error with a code (`ReevaluationError`).
- Screens with `getDatabase()` + `systemClock`; integration tests seed with `createFixedClock` at dates relative to the real time (e.g. `Date.now() − 31·DAY_MS`) or with `jest.setSystemTime` if the implementer prefers (justify it).
- `parseId` in the route; `loading/unavailable/error` states; `Alert` spied on in tests.

### Current Gaps

- There is no `src/review` module, nor writers of `recorded_at`, `pending_review` or `reviewed`.
- Integration: screens use `systemClock` (not injectable in `renderRouter`); the day 29/30 test is done with a fixed clock in unit tests and with relative seeded dates in integration.

## Technical Approach

New module `src/review` (imports `@/db`, `@/lib`, `@/safety`; its components import `@/tracking` only for `syncCheckinReminders`; `src/review` does not import `src/decision`, `src/intake`, `src/llm` or `src/engine`; `src/tracking` does not import `src/review`). Pure `schedule.ts` (D3), `blindReview.ts` (list, load, `promoteDueReviews`, `validateBlindReviewInput`, `recordBlindReview`), `errors.ts` (`BlindReviewError`). Repositories: `blindReviewRepository.record`, `decisionRepository.markPendingReviewDue` and `markReviewed`. UI per D10. Adjustment in `isReminderEligible` (D7).

## Expected File Changes

- `src/db/blindReviewRepository.ts` — modify; guarded `record(...)` (D6); comment updated.
- `src/db/decisionRepository.ts` — modify; `markPendingReviewDue(now)`, `markReviewed(id)`.
- `src/db/__tests__/repositories.test.ts` — modify; guards for the three writes (day 29/30, reverted, already recorded, trigger).
- `src/review/{schedule,blindReview,errors,index}.ts` — create.
- `src/review/__tests__/{schedule,blindReview}.test.ts` — create (simulated clock, exact-keys DTOs, transaction, crisis, Reverted, late).
- `src/review/components/{BlindReviewListScreen,BlindReviewCard,BlindReviewScreen,FulfillmentSelector}.tsx` — create.
- `app/(tabs)/review.tsx` — modify (uses `BlindReviewListScreen`); `app/blind-review/[id].tsx` — create; `app/_layout.tsx` — modify (route `blind-review/[id]` in `Stack.Protected`, title `review.form.title`; `promoteDueReviews` at startup).
- `src/tracking/reminders.ts`, `src/tracking/activeDecisions.ts`, `src/tracking/__tests__/reminders.test.ts` (and `activeDecisions.test.ts` if applicable) — modify (D7).
- `src/i18n/locales/es.ts`, `en.ts` — `review.*` block.
- `src/__tests__/blind-review-record.test.tsx` — create (`renderRouter`).
- `src/__tests__/navigation.test.tsx` — only if the Review header changes (it should not).

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens) and `4_blind_retrospective_audit.png` (illustrative: Decision card, anti-hindsight shield, 01 Actual Outcome, 02 Fulfillment, 03 shocks). **Not** taken from the mockup: "ENCRYPTED_PAYLOAD" hash, red on "worse", predefined shock category chips, "Reveal" button, I_s, anything from the bottom half.
- Existing components: `Card`, `Chip`, `TextField`, `PrimaryButton`, `GhostButton`. Segmented Fulfillment selector like the Check-in one (neutral/primary). Text ≥ 11px, fonts without `fontWeight`.
- No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/review` module and its dependency direction; route `blind-review/[id]` and Review tab; data inventory (writers of `blind_review.recorded_*`, `decision.status` `pending_review`/`reviewed`, no migration).
- `CONSTRAINTS.md`: update — (a) shield rule: add closed `BlindReviewSummary`/`BlindReviewView` with the Criterion exception (D1) and no Barbell (D2), tests that guard it; (b) `decision.status` rule: allowed writers `markReverted`, `markPendingReviewDue` (only from `promoteDueReviews`) and `markReviewed` (only inside `recordBlindReview`); (c) new rule: the Actual Outcome is recorded only with `recordBlindReview` → `blindReviewRepository.record` with the D6 guards in the `WHERE` and in a transaction; (d) crisis gate rule: add Actual Outcome and shocks.
- `AGENTS.md`: not needed.
- `docs/architecture/modules.md`: update (`src/review` section, routes). `docs/domain-model.md`: update (Review specifics: derived availability, D4, D6, D1). `docs/risks-and-open-questions.md`: add an entry for decisions D1–D10. `CONTEXT.md`: not needed.

## Product Rules Impact

- Deterministic Engine / LLM does not classify: n/a (neither Engine nor LLM is used; no network: the test fails if `fetch` is called).
- Ventana without Pre-mortem/Containment/L_max: n/a (nothing is committed).
- Sealed Reasoning immutable and hidden: **applies** — closed DTOs with exact keys, sentinel test on list/form/recorded (Scenario 4), no editing functions; `blind_review` and `decision_sealed` triggers intact. Explicit D1 exception (Criterion) in `CONSTRAINTS.md`.
- No invented probabilities: **applies** — no `%` or confidence figures; Fulfillment without 1/0.5/0 in the UI; only integer days.
- Content off the device: **applies** — everything in `antifragile.db`; errors and `console` only with codes; route only with numeric id; no network.
- Crisis signals: **applies** — Actual Outcome and shocks through `hasCrisisSignal` in service and screen before writing (Scenario 5).
- i18n ES/EN: **applies** — new keys under `review.*`: `list.{sections.available,sections.scheduled,sections.recorded,empty.title,empty.body,availableIn,loadError,recordedNote}`, `card.{reverted,statusQuo}`, `form.{title,day,shieldTitle,shieldBody,criterionLabel,outcomeLabel,outcomeHint,fulfillmentLabel,fulfillment.met,fulfillment.partial,fulfillment.not_met,shocksLabel,shocksHint,addShock,removeShock,submit,confirmTitle,confirmBody,confirmCancel,confirmRecord,recorded,backToList,scheduled,alreadyRecorded,unavailable,loadError}`, `errors.<code>` (the implementer fixes the final list; same keys and placeholders in ES and EN).

`CONSTRAINTS.md` rules touched: injected `Clock`; SQL with `?`; no SQLite time functions; migrations (no new one); `blind_review_*` sealing triggers (not relaxed); anti-hindsight shield; `decision.status` writers; crisis gate; notifications only through `src/notifications` and without touching other prefixes; `deleteAllData` (no new store: covered by `wipeDatabase`); do not nest `withTransaction`; routes in `Stack.Protected`; nothing in `app/` except routes; tokens and coral; i18n; content not outside `antifragile.db`.

## Implementation Plan

1. Update `CONSTRAINTS.md` (shield with D1/D2, `status` writers, recording, gate) and `docs/domain-model.md`.
2. Repositories + guard tests.
3. `src/review` (pure + service + errors) with simulated-clock, DTO, transaction and crisis tests.
4. D7 in `src/tracking` with its tests.
5. UI, routes, i18n, `promoteDueReviews` at startup.
6. `renderRouter` test, negative checks, remaining docs, emulator and evidence.

## Implementation Tasks

- [ ] `CONSTRAINTS.md` and `docs/domain-model.md` (before the code).
- [ ] `blindReviewRepository.record`, `decisionRepository.markPendingReviewDue`/`markReviewed` + `repositories.test.ts`.
- [ ] `src/review/schedule.ts` (`isReviewAvailable`, `daysUntilAvailable`, `dayNumber`) + day 29/30/late tests.
- [ ] `src/review/blindReview.ts` (`listBlindReviews`, `loadBlindReview`, `promoteDueReviews`, `validateBlindReviewInput`, `recordBlindReview`) + `errors.ts` + tests.
- [ ] `isReminderEligible(db, decision, now)` and its calls; reminder tests with an overdue Review.
- [ ] Components, `app/(tabs)/review.tsx`, `app/blind-review/[id].tsx`, `_layout.tsx`, ES/EN i18n.
- [ ] `src/__tests__/blind-review-record.test.tsx`.
- [ ] `ARCHITECTURE.md`, `modules.md`, `risks-and-open-questions.md`; `PROGRESS.md` (close the `blind-review-record` obligations; leave the `review-reminder` one) and `feature_list.json` (only this entry).

## Verification Plan

- Unit (`src/review/__tests__`, `src/db/__tests__/repositories.test.ts`, `src/tracking/__tests__/reminders.test.ts`) with `createFixedClock`: Scenario 1 (T+29 d, T+30 d−1 ms, T+30 d, T+400 d), Scenarios 2, 3, 5, 6; exact keys of `BlindReviewSummary`/`BlindReviewView`; `promoteDueReviews` does not touch `reverted`/`reviewed` or future Reviews; ROLLBACK if `markReviewed` fails (simulated); `isReminderEligible` false with an overdue Review.
- Integration `src/__tests__/blind-review-record.test.tsx` (`renderRouter`, fake scheduler, `fetch` that fails if called, spied `Alert`): list with the three sections (seeded with `committed_at` relative to the real time: −31 d, −29 d, Reverted −230 d, recorded); happy-path recording with dialog → recorded state, `reviewed`, `checkin-<id>` cancelled, leaves Active; Cancel in the dialog does not write; sentinels (Scenario 4) in list, form and recorded, no `%` or "87"; crisis → `/help-resources` without writing; deep link to a Scheduled one → `blind-review-scheduled`; EN.
- `navigation.test.tsx` stays green ("Revisión" header).
- Gate: `./init.sh` (feature_list check + typecheck + lint + test).
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: commit a Canica and force day 30 (`adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>`; restore `auto_time 1`) or seed; screenshots in `docs/evidence/blind-review-record/`: list with Available/Scheduled, form with shield (no Confidence), dialog, recorded state, Active without the Decision; EN for the list and the form. iOS not verified. If the emulator schema is from another branch: `adb shell pm clear host.exp.exponent`.

### Negative Checks

1. Remove `scheduled_for <= ?` from the `WHERE` of `blindReviewRepository.record` → the day 29 tests fail (repository and service).
2. Add `initialConfidence` (or `preMortem`) to `BlindReviewView` and render it → exact keys and sentinels fail.
3. Remove the crisis gate from `recordBlindReview` → the service crisis test fails (and the screen one if it is also removed there).
4. Do not call `markReviewed` → `reviewed` status and "leaves Active" fail.
5. Remove `now < scheduledFor` from `isReminderEligible` → the reminder test with an overdue Review fails.
6. Change `status='active'` to `status IN ('active','reverted')` in `markPendingReviewDue` → "Reverted stays reverted" fails.
7. Use `>` instead of `>=` in `isReviewAvailable` → "available on exact day 30" fails.

Record how many tests fail for each and check the tree is identical after reverting.

## Evidence To Capture

- `./init.sh` exit 0 with number of suites/tests; result of N1–N7; ES/EN emulator screenshots; note that iOS is not verified. Details in `docs/evidence/blind-review-record/evidence.md`; validation line in `feature_list.json`; brief session in `PROGRESS.md`.

## Validator Checklist

- [ ] Scope: no reveal, no day-30 notification, no I_s, no migration.
- [ ] Day 29 no / day 30 yes with a simulated clock; late and Reverted ones available.
- [ ] No sealed data (except the Criterion, D1) in list, form, dialog or recorded state; DTOs with exact keys; no Barbell Bar; no keep justification.
- [ ] Writes guarded in the `WHERE`, in one transaction; triggers intact; `CONSTRAINTS.md` updated before the code.
- [ ] Crisis gate in service and screen; no network; no content in errors/logs.
- [ ] Consistent Check-in reminders (D7); `syncCheckinReminders` after recording; no id with another prefix touched.
- [ ] ES/EN i18n and guards (`catalogs`, `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `no-db-time-defaults`) green and not relaxed.
- [ ] `renderRouter` test added; negative checks run and reverted; evidence and docs updated; [human review] decisions listed in the PR.
