# Feature Implementation Spec: The app notifies on day 30 about the Blind Review

## Source Feature

- `id`: review-reminder
- `area`: review
- `depends_on`: blind-review-record (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "When a Decision is committed, a local notification is scheduled for day 30 that opens its Review." Verification: "Test with a simulated clock of the notification scheduling".

## Goal

Every Decision with an unrecorded Blind Review (`active`, `pending_review` or `reverted`, `REVIEWABLE_STATUSES`) has a local notification `review-<decisionId>` scheduled at its `blind_review.scheduled_for` (commitment + 30 days in fixed ms). Committing schedules it; recording the Actual Outcome cancels it; tapping it opens `/blind-review/[id]`. Everything goes through `src/notifications` with a content-free i18n template, and "Borrar todos mis datos" (Delete all my data) cancels it (`cancelAll` already does; a test is added). No migration, no new screens.

## Non-Goals

- Remote push, tokens or network.
- Repeating the notification if ignored, or notifying about already-due Reviews on sync (see D3).
- "Notifications disabled" notice in the Review tab (the list already shows Available ones, see D6).
- Changing the Review schedule (`scheduled_for`), `promoteDueReviews`, recording or reveal.
- Check-in reminders (`checkin-reminders`): only its navigation hook is touched (D5), without changing its behavior.
- Configurable time of day or quiet hours; live rescheduling on language change (it is corrected on the next sync).
- Archiving Decisions, Calibration (`overconfidence-index`).

## Job Story

When 30 days have passed since I committed a decision and I no longer remember it,
I want my phone to notify me, without revealing what it is about, that the Blind Review is due,
so I record what happened before seeing what I thought and do not skip the measurement.

## Users And Permissions

- Single local user with the disclaimer accepted. System permission: requested (if `undetermined`) only when there is at least one **future** Review to schedule; denied never blocks anything.

## Planner decisions (human review)

Non-interactive session: the recommended option is taken; those marked **[human review]** should be confirmed in the PR.

- **D1 — Identity and content.** Id `review-<decisionId>` (prefix `review-`, already used as a foreign id in `deleteAllData.test.ts` and `reminders.test.ts`). `data` = `{ kind: 'review', decisionId }`. i18n template title/body without Dilemma, Option or class text (lock screen). Android channel `review` with an i18n name.
- **D2 [human review] — Fire time = exact `scheduled_for`.** Same boundary as `isReviewAvailable` (it never notifies before the Review is available). Consequence: it rings at the same time of day the commitment was made (e.g. 01:30 if committed in the early hours). Alternative discarded for now: shifting to a fixed local time (it requires the device time zone, and bringing it forward would open a Review not yet available).
- **D3 [human review] — Eligible and due Reviews.** Eligible ⇔ `blind_review.recorded_at IS NULL` and `decision.status ∈ REVIEWABLE_STATUSES` (includes Reverted). It is **scheduled** only if `scheduled_for > now`. An eligible one already due (`now ≥ scheduled_for`) is **not rescheduled** (no insisting) but its id **is kept** if still scheduled (Android delivers with inexact delay; a sync right after day 30 must not delete the not-yet-delivered notification). Only `review-*` ids of non-eligible or non-existent Decisions are canceled.
- **D4 — Service `syncReviewReminders(db, clock, scheduler?)`** in `src/review/reminders.ts`, modeled on `syncCheckinReminders`: idempotent, serialized with its own queue, never throws (returns the permission or `null`, in `__DEV__` only `'[review] reminder_sync_failed'`), never touches ids without the `review-` prefix. Without future eligible ones it does not request permission. With a non-`granted` permission it cancels the `review-*` ones. Call sites: startup (`app/_layout.tsx`, chained **after** `promoteDueReviews` and `syncCheckinReminders`), after committing (`CommitCanicaScreen`, chained after `syncCheckinReminders` so as not to request permission twice at once), after recording (`BlindReviewScreen`) and when focusing the Review tab (after `promoteDueReviews`).
- **D5 [human review] — Unified navigation.** `getLastResponseData()` is consumed only once, so two independent hooks would clash on a cold start. `useCheckinReminderNavigation` is replaced by `useReminderNavigation(enabled)` in `src/navigation/useReminderNavigation.ts`, which dispatches by `kind`: `parseCheckinReminderData` → `/checkin/[id]`, `parseReviewReminderData` → `/blind-review/[id]`; invalid data is ignored. `src/navigation` now imports `@/tracking` and `@/review` (only those two parsers). `src/tracking/useCheckinReminderNavigation.ts` and its export are removed.
- **D6 — No denied-permission notice in Review.** The domain ("Notifications denied: the dashboard shows … pending Reviews") is already satisfied by the Available section of the Review tab.
- **D7 [human review] — New dependency `src/decision/components → @/review`** only for `syncReviewReminders` (same as today towards `@/tracking`). `src/tracking` still does not import `src/review`; `src/review` does not import `src/decision`.

## Acceptance Scenarios

### Scenario 1: committing schedules day 30 (simulated clock)
Given a Decision committed at `T` with `scheduled_for = T + 30·DAY_MS` and `granted` permission
When `syncReviewReminders` runs with the fixed clock at `T`, `T + 29 d` and `T + 30 d − 1 ms`
Then there is a request `review-<id>` with `fireAt = T + 30·DAY_MS`, `data = { kind: 'review', decisionId }` and channel `review`.

### Scenario 2: day-30 boundary and due ones
Given the same Decision, clock at `T + 30 d` (or `+31 d`)
When syncing without a scheduled `review-<id>`
Then nothing is scheduled; if it was already scheduled, it is kept (D3).

### Scenario 3: recording cancels
Given a recorded Review (non-null `recorded_at`; Decision `reviewed` or `reverted`)
When syncing
Then `review-<id>` disappears; `checkin-*` and other foreign ids remain.

### Scenario 4: Reverted still notifies
Given a `reverted` Decision without an Actual Outcome with a future `scheduled_for`
Then it has `review-<id>`.

### Scenario 5: permission
Given no future eligible one → permission is not requested. Given `undetermined` with a future eligible one → requested once; if `denied` → nothing is scheduled and the `review-*` ones are canceled.

### Scenario 6: privacy
Given sentinel texts in the Dilemma, Option, Criterion and Assumptions
Then the notification title, body and `data` (ES and EN) contain none of them; `data` only has `kind` and `decisionId`.

### Scenario 7: tapping opens the Review (warm and cold)
Given the app open, When `emitResponse({ kind: 'review', decisionId })` Then pathname `/blind-review/<id>`. Given `setLastResponse(...)` before mounting Then it opens `/blind-review/<id>`. Invalid data (unknown `kind`, non-integer id, ≤ 0, text) does not navigate. Check-in flows (`kind: 'checkin'`) still open `/checkin/<id>`.

### Scenario 8: full flow and deletion
Given committing a Canica from the UI → `checkin-<id>` and `review-<id>` exist. When the Review is recorded from `/blind-review/[id]` (system clock simulated +30 d) Then `review-<id>` is canceled. When "Delete all my data" Then no scheduled id remains.

## Repository Research

### Files Inspected

- `src/notifications/{scheduler,index,expoNotificationScheduler}.ts`, `testing/fakeNotificationScheduler.ts`, `__tests__/notifications-boundaries.test.ts` — `scheduleAt`/`cancel`/`listScheduledIds` interface, generic channel (`ensureChannel` works for `review` without changes), fake with `requests()`, `emitResponse`, `setLastResponse`.
- `src/tracking/reminders.ts`, `useCheckinReminderNavigation.ts`, `__tests__/reminders.test.ts` — pattern to copy (queue, permissions, prefix, parser).
- `src/review/{schedule,blindReview,index}.ts` — `isReviewAvailable`, `REVIEWABLE_STATUSES`, `promoteDueReviews`, `loadBlindReview` (states `scheduled`/`recorded`/`not_found` already handle late opens).
- `src/review/components/{BlindReviewScreen,BlindReviewListScreen}.tsx`, `src/decision/components/CommitCanicaScreen.tsx`, `app/_layout.tsx` — current sync points.
- `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/checkin-reminders.test.tsx` — test patterns and the already-anticipated `review-` prefix.
- `src/i18n/locales/{es,en}.ts` (`reminders.*`), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md` (`review-reminder` obligation).
- Not inspected in detail: `docs/architecture/modules.md` (only the `src/review` and `src/notifications` sections are updated), `DESIGN.md` (no new UI).

### Existing Patterns To Follow

- React-free service with injectable `db`, `Clock` and `scheduler`; `READ_ONLY_CLOCK` for read-only repositories; fixed ms with `DAY_MS`.
- Unit tests with `createFixedClock` + `advanceBy` and `createFakeNotificationScheduler`; flows with `renderRouter('./app')`.

### Current Gaps

- No `review-*` is scheduled; `blindReviewRepository` has no listing of unrecorded Reviews with their Decision: use `decisionRepository.listByStatus(REVIEWABLE_STATUSES)` + `blindReviewRepository.getByDecision` (like `isReminderEligible`), without new SQL unless needed.

## Technical Approach

`src/review/reminders.ts` exports `REVIEW_REMINDER_PREFIX = 'review-'`, `REVIEW_CHANNEL_ID = 'review'`, `reviewReminderId`, `buildReviewReminder(decisionId, fireAt)` (template `reminders.review.title`/`body` with `{{days}} = 30`, channel `reminders.channel.review`), `parseReviewReminderData` (only `kind === 'review'` and a safe integer id > 0) and `syncReviewReminders` (D3/D4): read eligible ones; `future = eligible ones with scheduledFor > now`; if `future` is empty → cancel `review-*` not in `keep = ids of eligible ones` and return `getPermission()` without requesting; otherwise, request permission if `undetermined`; without `granted` cancel all `review-*`; with `granted` `scheduleAt` each `future` one and cancel the `review-*` outside `keep`. Export from `src/review/index.ts`. Wiring per D4/D5. The `fireAt` computation is `review.scheduledFor` (already sealed), without recomputing from `committed_at`.

## Expected File Changes

- `src/review/reminders.ts` — create.
- `src/review/index.ts` — export the new API.
- `src/review/__tests__/reminders.test.ts` — create (scenarios 1–6, simulated clock).
- `src/navigation/useReminderNavigation.ts` — create (D5).
- `src/tracking/useCheckinReminderNavigation.ts` — delete; `src/tracking/index.ts` — remove export.
- `app/_layout.tsx` — chain `syncReviewReminders`; use `useReminderNavigation`.
- `src/decision/components/CommitCanicaScreen.tsx` — chain after `syncCheckinReminders`.
- `src/review/components/BlindReviewScreen.tsx` — sync after recording.
- `src/review/components/BlindReviewListScreen.tsx` — sync on focus after `promoteDueReviews`.
- `src/i18n/locales/{es,en}.ts` — new keys.
- `src/__tests__/review-reminder.test.tsx` — create (scenarios 7–8).
- `src/privacy/__tests__/deleteAllData.test.ts` — new case with `syncReviewReminders`.
- Docs: see below. No migration or new dependencies.

## Visual Design Impact

- UI involved: only the text of the system notification (no new screens or styles). `DESIGN.md` does not apply.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `_layout` (Review sync, `useReminderNavigation`), dependencies (`src/decision/components → @/review`, `src/navigation → @/tracking, @/review`), `src/review` schedules through `src/notifications`, notification inventory (`review-<decisionId>`), `review` channel.
- `CONSTRAINTS.md`: update **before the code** — the notifications rule (line "MUST schedule and cancel local notifications…"): Review reminders are scheduled only with `syncReviewReminders` with ids `review-<decisionId>` at `scheduled_for`, without content, and **MUST NOT** touch ids with another prefix; guarded by `src/review/__tests__/reminders.test.ts`.
- `AGENTS.md`: not needed.
- `docs/architecture/modules.md`: update sections `src/review`, `src/notifications`, `src/navigation`.
- `docs/domain-model.md`: update the state machine line (day 30: notification at `scheduled_for`, no repeat; Reverted too).
- `docs/risks-and-open-questions.md`: D1–D7 in Decided; extend the "open on tap" risk to the Review; close the row "`review-reminder` must schedule through the same gateway".
- `PROGRESS.md`: remove the `review-reminder` obligation from Open items and risks when done.

## Product Rules Impact

- Deterministic Engine / LLM does not classify: n/a (neither Engine nor LLM is used).
- Ventana without Pre-mortem/Containment/L_max: n/a.
- Hidden Sealed Reasoning: **applies** — the notification shows nothing sealed nor from the Dilemma (scenario 6); it opens `/blind-review/[id]`, which already respects the shield.
- No invented probabilities: applies weakly — the body carries no `%` or figures except the 30 days (catalog test).
- Dilemma content does not leave the device: **applies** — content-free template, `data` only `kind`/id, no `console` with content, no network (`notifications-boundaries`).
- Crisis signals: n/a (no new text is analyzed).
- i18n ES/EN: **applies** — new keys `reminders.review.title`, `reminders.review.body`, `reminders.channel.review` (ES: "Revisión a Ciegas" / "Han pasado {{days}} días: registra qué ocurrió antes de ver lo que pensabas." / "Recordatorios de Revisión"; EN equivalents with the app's term for the Blind Review). `catalogs` guard.

`CONSTRAINTS.md` rules touched: injected `Clock` (no `Date.now()`/`new Date()`), notifications only through `src/notifications` with their own prefix, `deleteAllData` covers every store, content outside `antifragile.db` forbidden (logs/`data`), availability derived from `scheduled_for` (not from `decision.status`), route parameters only ids.

## Implementation Plan

1. Update `CONSTRAINTS.md` (notifications rule).
2. `src/review/reminders.ts` + unit tests with a simulated clock.
3. `useReminderNavigation` and removal of the Check-in hook; `_layout` wired.
4. Call sites (commitment, recording, Review focus).
5. ES/EN i18n; flow test and `deleteAllData` test.
6. Durable docs, negatives, emulator, `feature_list.json`/`PROGRESS.md`.

## Implementation Tasks

- [ ] `CONSTRAINTS.md` updated.
- [ ] `reminders.ts` (prefix, builder, parser, serialized sync) and export.
- [ ] `reminders.test.ts`: scenarios 1–6, concurrency (two syncs do not interleave), scheduler failure → `null` without throwing, ES/EN.
- [ ] `useReminderNavigation` + `_layout`; checkin-reminders.test.tsx stays green without assertion changes.
- [ ] Calls in `CommitCanicaScreen`, `BlindReviewScreen`, `BlindReviewListScreen`.
- [ ] i18n keys.
- [ ] `review-reminder.test.tsx` and case in `deleteAllData.test.ts`.
- [ ] Docs.

## Verification Plan

- Focused: `npx jest src/review/__tests__/reminders.test.ts src/__tests__/review-reminder.test.tsx src/__tests__/checkin-reminders.test.tsx src/privacy src/notifications`.
- **Simulated clock (required verification)**: `reminders.test.ts` with `createFixedClock(T)` + `advanceBy` at `T`, `T+29 d`, `T+30 d − 1 ms`, `T+30 d`, `T+31 d`, checking the exact `fireAt` and the keep/no-scheduling after day 30.
- `renderRouter` flow (`src/__tests__/review-reminder.test.tsx`): (a) commit a Canica via the UI → `review-<id>` with `fireAt = scheduled_for` read from the database; (b) `emitResponse` and `setLastResponse` → `/blind-review/<id>`; invalid ones do not navigate; (c) record the Review with the Decision seeded at −31 d → `review-<id>` canceled, foreign `checkin-*` intact; (d) EN: body in English.
- Greps: `rg "expo-notifications" app src` → only the adapter; `rg "Date.now|new Date\(\)" src/review src/navigation` → nothing new.
- Standard gate: `./init.sh` exit 0.
- **Emulator evidence: required (light).** Android + Expo Go (`npx expo start --android`), ES: commit a test Canica → permission granted → `adb shell dumpsys alarm | grep -i exponent` (or `dumpsys notification`) shows the alarm; move the system clock forward (`adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <scheduled_for + 1 min>`), see the notification in the tray with the content-free template and take a screenshot; restore `auto_time 1`. Repeat the notification in EN with another Decision (language changed in Settings before committing). Screenshots in `docs/evidence/review-reminder/` (`es-01-notificacion.png`, `en-01-notificacion.png`, `dumpsys` output in `evidence.md`). **Tapping** the notification is not verifiable in Expo Go (it closes the app, a known limitation from `checkin-reminders`): it is covered by `renderRouter` and pending a development build. If the emulator is not available, record it as an evidence blocker (not accepted without the validator's justification). iOS unverified (no macOS).

### Negative Checks

1. `fireAt` = `scheduledFor − 1` (or `committedAt + 29 d`) → scenario 1 fails.
2. Also schedule the due ones (remove `scheduledFor > now`) → scenario 2 fails.
3. Cancel `review-*` of due eligible ones (keep = only future ones) → scenario 2 fails (keeping).
4. Exclude `reverted` from the eligible ones → scenario 4 fails.
5. Cancel ids without the `review-` prefix → scenario 3 fails (foreign `checkin-*`).
6. Include `dilemmaText` in the body → scenario 6 fails.
7. `parseReviewReminderData` accepts a non-integer id → flow (b) invalid fails.
8. Go back to two independent hooks (or do not dispatch `review`) → flow (b) cold fails.
9. Remove the call after committing in `CommitCanicaScreen` → flow (a) fails.

Note the number of failures for each one and revert to an identical tree (hash).

## Evidence To Capture

- Output of `./init.sh` (suites/tests), focused tests, negatives with number of failures, greps, screenshots and emulator `dumpsys`; in `feature_list.json` and, on acceptance, `docs/evidence/review-reminder/evidence.md`.

## Validator Checklist

- [ ] Scope: no migration, no new screens, no changes in recording/reveal nor in the Check-in schedule.
- [ ] Scenarios 1–8 covered by named tests; simulated clock in the scheduling.
- [ ] Only `src/notifications`; `review-` prefix; never touches other prefixes.
- [ ] Content-free notification (ES/EN); `data` only `kind` + id.
- [ ] `checkin-reminders.test.tsx` green without relaxing assertions.
- [ ] `CONSTRAINTS.md` and `ARCHITECTURE.md` updated (dependencies D5/D7).
- [ ] Guards (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `notifications-boundaries`) intact.
- [ ] Emulator evidence or justified blocker.
- [ ] `feature_list.json` and `PROGRESS.md` updated; D1–D7 recorded.
