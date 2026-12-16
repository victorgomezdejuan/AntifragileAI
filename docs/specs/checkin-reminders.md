# Feature Implementation Spec: The app reminds the user of the Check-in every 14 days through a local notification

## Source Feature

- `id`: checkin-reminders
- `area`: tracking
- `depends_on`: assumption-checkin (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "Each Active Decision schedules a local Check-in notification every 14 days that opens its Check-in; if notifications are denied, Active shows the Check-ins due." Notes: "No remote push."

## Goal

Each `active` Decision without an Actual Outcome has a local Check-in reminder 14 days after its last Check-in (or after the commit if there was none), repeated every 14 days until it is done. Tapping the notification opens `/checkin/[id]`. To know when the last Check-in happened, the app records every completed Check-in, **also without changes** (today no trace remains). The Active tab marks Decisions with a Check-in due and, if notifications are denied, explains it. All scheduling goes through `src/notifications` with the first real adapter (`expo-notifications`), and "Delete all my data" cancels them.

## Non-Goals

- Remote push, device tokens or server (no network).
- The day-30 Review reminder (`review-reminder`) and the `active → pending_review` transition.
- Reevaluation alert / actions on Stale (`stale-reevaluation`).
- Configurable frequency, quiet hours, grouping notifications or app icon badge.
- Rescheduling on a hot language change (corrected on the next sync: startup, Active or Check-in).
- Notes or free text in the Check-in (no new crisis gate).
- A "Due" filter in Active or changing the list order.

## Job Story

When I have gone two weeks without looking at a committed decision,
I want my phone to remind me to review its Assumptions without revealing what it is about,
so I can detect in time whether it is becoming stale, even if I have denied notifications.

## Users And Permissions

- Single local user, with the disclaimer accepted. System notification permission: requested (if `undetermined`) only when at least one eligible Decision exists; denied never blocks anything.

## Planner decisions

Made in a non-interactive session following the recommended option; the **[human review]** ones should be confirmed in the PR.

- **D1 [human review] — Check-in record, migration v4.** New table `checkin` (`id`, `decision_id` FK `ON DELETE CASCADE`, `completed_at` INTEGER, `changed_count` INTEGER ≥ 0, index `(decision_id, completed_at)`, trigger `checkin_append_only` that aborts every `UPDATE`). `saveCheckin` inserts a row (`changed_count` = changes, same `changedAt`) in its transaction; new `recordUnchangedCheckin` inserts `changed_count = 0`. v4 backfills the history from `assumption_change` (`source = 'checkin'`, grouped by Decision and `changed_at`). Discarded: AsyncStorage (forbids domain entities) and deriving only from `assumption_change` (does not see "no changes"). If `blind-review-record` merges another v4 first, this branch renumbers to v5.
- **D2 — Anchor and schedule.** `anchor = max(checkin.completed_at)` of the Decision or, if there is none, `decision.committed_at`. `CHECKIN_INTERVAL_MS = 14 * DAY_MS` (fixed ms, like the 30-day Review). Due ⇔ `now ≥ anchor + 14 d`. Next fire = `anchor + k·14 d` with the smallest `k ≥ 1` such that it is `> now` (if ignored, it notifies again every 14 days). Pure functions in `src/tracking/checkinSchedule.ts`.
- **D3 [human review] — Eligible.** Only `active` Decisions without `blind_review.recorded_at`. `pending_review` gets neither a reminder nor a due mark (`review-reminder` will handle it), although it still accepts a Check-in (D2 of `assumption-checkin`).
- **D4 [human review] — Privacy on the lock screen.** Generic i18n template title and body, without Dilemma, Option, Assumptions text or class. `data` = `{ kind: 'checkin', decisionId }` (numeric id only). Identifier `checkin-<decisionId>`.
- **D5 — Extended `NotificationScheduler` interface** (`src/notifications/scheduler.ts`): `cancelAll`, `getPermission`, `requestPermission` (`'granted' | 'denied' | 'undetermined'`), `scheduleAt({ id, fireAt /*epoch ms*/, title, body, data, channel: { id, name } })` (replaces an existing id: cancel and schedule), `cancel(id)`, `listScheduledIds()`, `addResponseListener(fn) → unsubscribe`, `getLastResponseData()`. `noopNotificationScheduler`: permission `undetermined`, everything without effect, empty list. Real adapter `src/notifications/expoNotificationScheduler.ts`: the only import of `expo-notifications`; `cancelAll` = `cancelAllScheduledNotificationsAsync`; date-type trigger (`SchedulableTriggerInputTypes.DATE`); Android channel `checkin` (`setNotificationChannelAsync`, i18n name) before scheduling; `setNotificationHandler` to show in the foreground without sound; exports `registerExpoNotificationScheduler()` (calls `setNotificationScheduler`). The implementer checks the exact API names in the installed version.
- **D6 — Idempotent sync.** `syncCheckinReminders(db, clock, scheduler = getNotificationScheduler())` in `src/tracking/reminders.ts`: eligible ones → if there are none, cancels the `checkin-*` ones and finishes (without requesting permission); if permission is `undetermined`, requests it; if it is not `granted`, cancels the `checkin-*` ones and returns the permission; if `granted`, `scheduleAt` per eligible one and `cancel` of the leftover `checkin-*` ones. Never touches ids without the `checkin-` prefix (those of `review-reminder`). Serialized with a module-level queue. Never throws to the UI or logs content (in `__DEV__`, only a code). Invoked: at startup (database ready and disclaimer accepted, `app/_layout.tsx`), when Active gains focus, after saving a Check-in (with or without changes) and after committing (Canica or Ventana) in `CommitCanicaScreen` (new edge `src/decision/components → @/tracking`; `src/tracking` still does not import `src/decision`).
- **D7 — Open the Check-in on tap.** Hook `useCheckinReminderNavigation(enabled)` (`src/tracking/useCheckinReminderNavigation.ts`) used in `app/_layout.tsx` with `enabled = ready && dbState === 'ready' && accepted`: on activation it reads `getLastResponseData()` once (cold start) and subscribes with `addResponseListener`; `parseCheckinReminderData(data)` accepts only `kind === 'checkin'` and a safe integer `decisionId` > 0 (anything else is ignored) and runs `router.push({ pathname: '/checkin/[id]', params: { id } })`. A Decision that is no longer eligible shows the existing "unavailable" state.
- **D8 — Check-in without changes.** `CheckinScreen` adds `GhostButton` `checkin-confirm-unchanged` ("Todo sigue igual" / "Nothing has changed") visible only without pending changes; `checkin-save` keeps its behavior (disabled without changes). Success → `checkin-saved-unchanged` (`polite`). Errors with the `CheckinError` codes (`not_found`, `not_in_progress`).
- **D9 [human review] — Active.** `ActiveDecisionSummary` gains `checkinDue: boolean` (it is not Sealed Reasoning; requires updating the shield rule in `CONSTRAINTS.md` first). `listActiveDecisions(db, clock)` (clock required). Card with amber chip `active-decision-checkin-due-<id>` ("CHECK-IN PENDIENTE" / "CHECK-IN DUE"). If permission is `denied` and there is ≥ 1 due, card `active-decisions-reminders-off` above the filters with the number due and that they are reviewed here. The chip is always visible (with or without permission).
- **D10 — Adapter startup.** `app/_layout.tsx` calls `registerExpoNotificationScheduler()` in its mount effect. In Jest, `jest.setup.ts` mocks `@/notifications/expoNotificationScheduler` (like the SQLite adapter): tests register their fake scheduler.

## Acceptance Scenarios

### Scenario 1: scheduled on commit
Given permission `undetermined` and no Decision
When the user commits a Canica at T0
Then permission is requested and, once granted, there is a `checkin-<id>` notification at T0 + 14 d, with template title/body and `data = { kind: 'checkin', decisionId }`.

### Scenario 2: rescheduling after a Check-in (simulated clock)
Given a Decision committed at T0 with a reminder at T0 + 14 d
When a Check-in is saved at T0 + 10 d (with or without changes)
Then a `checkin` row is inserted and the reminder moves to T0 + 24 d.

### Scenario 3: an ignored reminder repeats
Given anchor T0 and no Check-in
When syncing at T0 + 15 d
Then the Decision is due and the next fire is T0 + 28 d.

### Scenario 4: Check-in due visible without permissions
Given permission `denied` and a Decision committed 15 days ago
When Active is opened
Then the card shows `active-decision-checkin-due-<id>`, `active-decisions-reminders-off` appears with "1" and nothing is scheduled.

### Scenario 5: tapping the notification opens the Check-in
Given the app with the disclaimer accepted and an eligible Decision
When the response to a notification with `{ kind: 'checkin', decisionId }` arrives
Then `checkin-screen` for that Decision is shown; with invalid data there is no navigation.

### Scenario 6: it is no longer reminded
Given reminders for two Decisions
When one gets an Actual Outcome (or stops being `active`) and a sync runs
Then its `checkin-<id>` is cancelled and the non-`checkin-*` ids stay scheduled.

### Scenario 7: "Delete all my data"
Given reminders scheduled by `syncCheckinReminders` and rows in `checkin`
When `deleteAllData` runs
Then no scheduled notification remains and the `checkin` table is empty.

### Scenario 8: privacy
Given a Dilemma with recognizable text and Option
When its reminder is scheduled
Then neither title, body nor `data` contains that text (ES and EN).

## Repository Research

### Files Inspected

- `src/notifications/{scheduler,index}.ts`, `testing/fakeNotificationScheduler.ts`, `__tests__/registry.test.ts` — interface with only `cancelAll`, registry and fake with `schedule(id)`/`scheduled()`.
- `src/privacy/deleteAllData.ts` and its tests (`src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/delete-all-data.test.tsx`) — already call `cancelAll` with the fake.
- `src/tracking/{checkin,activeDecisions,index}.ts`, `components/{CheckinScreen,ActiveDecisionsScreen,ActiveDecisionCard}.tsx` — `saveCheckin` throws `empty` without changes; `admitsCheckin`; closed DTO.
- `src/db/migrations.ts` (v1–v3, `assumption_change`, `blind_review`), `src/db/index.ts`, `records.ts` (`committedAt`).
- `src/decision/components/CommitCanicaScreen.tsx` — `commit-done` state after `commitCanicaDecision`/`commitVentanaDecision`.
- `app/_layout.tsx`, `jest.setup.ts`, `app.json`, `package.json` (without `expo-notifications`), `src/lib/clock.ts` (`DAY_MS`, `createFixedClock`).
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md` (notifications, tracking, privacy), `docs/domain-model.md` §Assumptions, `docs/technical-discovery.md`, `DESIGN.md`, `PROGRESS.md` (obligations), `docs/risks-and-open-questions.md`.
- Not inspected: the concrete `expo-notifications` API for SDK 58 (not installed).

### Existing Patterns To Follow

- Registrable gate with a fake in tests (`setNotificationScheduler`, `setExtractDilemma`); native adapter mocked in `jest.setup.ts` (SQLite).
- Write guarded in the `WHERE` + single transaction (`changeState`); errors with a code and no content.
- `renderRouter` flow with a `node:sqlite` database and `createFixedClock` (`src/__tests__/assumption-checkin.test.tsx`).

### Current Gaps

- No `expo-notifications`, no Check-in record, no notion of "due", no handling of notification responses.

## Technical Approach

1. `npx expo install expo-notifications` (adds the plugin to `app.json` if applicable; never `npm install`). `npx expo-doctor` must not get worse (currently 19/20).
2. v4 + `src/db/checkinRepository.ts`: guarded `insert({ decisionId, completedAt, changedCount })` (`INSERT … SELECT … WHERE` Decision `active`/`pending_review` and without `recorded_at`, returns whether it wrote) and `lastCompletedAt(decisionId): number | null`.
3. `src/tracking/checkinSchedule.ts` (pure, no `Date`): `CHECKIN_INTERVAL_MS`, `checkinAnchor`, `isCheckinDue`, `nextCheckinReminderAt`.
4. `checkin.ts`: `checkin` row inside the `saveCheckin` transaction (if it does not write → `state_conflict`, ROLLBACK) and `recordUnchangedCheckin(db, clock, id)` (`not_found`/`not_in_progress`).
5. `src/notifications`: D5 interface, noop, extended fake (keeps `schedule(id)`/`scheduled()`; adds `requests()`, `setPermission()`, `emitResponse(data)`, `setLastResponse(data)`), expo adapter.
6. `src/tracking/reminders.ts` (D6, D4) and `useCheckinReminderNavigation.ts` (D7).
7. UI: `CheckinScreen` (D8, and syncs after saving), `ActiveDecisionsScreen`/`ActiveDecisionCard` (D9, syncs on focus and reads the permission), `CommitCanicaScreen` (syncs after committing), `app/_layout.tsx` (D10, startup and hook).

## Expected File Changes

- `package.json`, `package-lock.json`, `app.json` — modify (via `npx expo install`).
- `src/db/migrations.ts` (V4), `src/db/checkinRepository.ts` (create), `src/db/index.ts`, `src/db/records.ts` — modify/create.
- `src/notifications/scheduler.ts`, `index.ts`, `testing/fakeNotificationScheduler.ts` — modify; `expoNotificationScheduler.ts` — create.
- `src/tracking/checkinSchedule.ts`, `reminders.ts`, `useCheckinReminderNavigation.ts` — create; `checkin.ts`, `activeDecisions.ts`, `index.ts`, `components/{CheckinScreen,ActiveDecisionsScreen,ActiveDecisionCard}.tsx` — modify.
- `src/decision/components/CommitCanicaScreen.tsx`, `app/_layout.tsx`, `jest.setup.ts` — modify.
- `src/i18n/locales/{es,en}.ts` — modify.
- Tests: `src/db/__tests__/{migrations,repositories}.test.ts`, `src/notifications/__tests__/{registry,expoNotificationScheduler,notifications-boundaries}.test.ts`, `src/tracking/__tests__/{checkinSchedule,reminders,checkin,activeDecisions}.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/checkin-reminders.test.tsx` (new), `src/__tests__/{assumption-checkin,active-decisions,delete-all-data}.test.tsx` — create/modify.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens; "few, sober notifications"; mockup `3_active_decisions_dashboard.png`: show Check-ins due).
- Chip `CHECK-IN PENDIENTE` (CHECK-IN DUE) with `heuristic` tone (amber = non-critical warning), JetBrains Mono from `Chip`; never coral. Card `active-decisions-reminders-off` with `Card` and `bodyMd` `onSurfaceVariant`, no coral. `checkin-confirm-unchanged` = `GhostButton`, height ≥ 44. No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — v4 schema (`checkin`) in the inventory; "Local notifications: `checkin-<id>` reminders"; `src/notifications` with a real adapter; edge `src/decision/components → @/tracking`; description of `src/tracking` (also writes `checkin`, schedules through `src/notifications`).
- `CONSTRAINTS.md`: update — (a) shield: `ActiveDecisionSummary` includes `checkinDue`; (b) the `src/notifications` rule: `expo-notifications` only in `expoNotificationScheduler.ts` (guarded by a test) and Check-in reminders only through `syncCheckinReminders`, with `checkin-*` ids and without touching other prefixes; (c) **new**: notification text is an i18n template without user content; `data` only `kind` and ids; (d) `saveCheckin`/`recordUnchangedCheckin` insert the `checkin` row in the same transaction (append-only).
- `AGENTS.md`: not needed.
- Others: `docs/architecture/modules.md` (notifications, tracking, db, `_layout`, test configuration), `docs/domain-model.md` (Check-in record and schedule; remove "there is no record without changes"), `docs/risks-and-open-questions.md` (D1–D10 under Decided; close the row about notifications outside `src/notifications`), `PROGRESS.md` (close the two `checkin-reminders` obligations; leave the `review-reminder` one with the interface already created).

## Product Rules Impact

- Deterministic Engine; the LLM does not classify: n/a (`src/engine` and `src/llm` are not touched).
- Ventana without Pre-mortem/Containment/bounded L_max: n/a (the commit only adds a later call to `syncCheckinReminders`; gate intact, `commit-ventana.test.tsx` green).
- Sealed Reasoning immutable and hidden: applies — `checkinDue` and the notification expose nothing sealed; `CheckinView` does not change. Guards: `activeDecisions.test.ts`, `reminders.test.ts`.
- No invented probabilities: applies — texts without `%` or confidence; the only number is `{{days}}` (14) or the integer count of due ones.
- Dilemma content does not leave the device: applies — local notifications without network; template text and `data` with an id (D4), visible on the lock screen. Guard: scenario 8 in `reminders.test.ts`.
- Crisis signals: n/a (no new free text).
- i18n ES/EN: applies — new keys: `reminders.checkin.title`, `reminders.checkin.body` (`{{days}}`), `reminders.channel.checkin`, `activeDecisions.card.checkinDue`, `activeDecisions.remindersOff.title`, `activeDecisions.remindersOff.body` (`{{count}}`), `checkin.confirmUnchanged`, `checkin.savedUnchanged`.
- `CONSTRAINTS.md` rules touched: injected `Clock`; `npx expo install`; new contiguous migration (do not edit v1–v3); no SQL time functions; `?` parameters; notifications only through `src/notifications`; every new store in `deleteAllData` and its test; anti-hindsight shield (`ActiveDecisionSummary`); `saveCheckin`/`changeState`; do not nest `withTransaction`; routes in `Stack.Protected` (no new route); `@/theme` tokens; restricted coral; i18n; do not log content; `await` with `renderRouter`/`fireEvent`.

## Implementation Plan

1. Dependency and v4 + repository (with migration, backfill and append-only tests).
2. Pure schedule and Check-in record in `checkin.ts`.
3. `src/notifications` interface, noop, fake and adapter; mock in `jest.setup.ts`.
4. `syncCheckinReminders`, `parseCheckinReminderData` and the hook.
5. UI (Check-in, Active, Commit, layout) and i18n.
6. Flow tests, negative checks, docs, emulator.

## Implementation Tasks

- [ ] `npx expo install expo-notifications`; review `app.json`; `npx expo-doctor`.
- [ ] V4 `checkin` + backfill + trigger; `checkinRepository` and export.
- [ ] `checkinSchedule.ts` with tests (edges: exactly 14 d, 15 d, 28 d, future anchor).
- [ ] `saveCheckin` inserts a row; `recordUnchangedCheckin`; rollback tests.
- [ ] D5 `NotificationScheduler`, noop, extended fake, adapter with a test mocking `expo-notifications`; `registerExpoNotificationScheduler`.
- [ ] Guard `notifications-boundaries.test.ts`: `expo-notifications` only in the adapter (scans `app/` and `src/`).
- [ ] `reminders.ts` (D6, D4) with simulated-clock tests; D7 hook.
- [ ] `listActiveDecisions(db, clock)` with `checkinDue`; chip and `active-decisions-reminders-off` card.
- [ ] `CheckinScreen` D8 + sync; `CommitCanicaScreen` sync; `app/_layout.tsx` D10 + hook.
- [ ] ES/EN i18n; `deleteAllData` tests with real reminders and the `checkin` table.
- [ ] `src/__tests__/checkin-reminders.test.tsx`; durable docs.

## Verification Plan

- `./init.sh` (feature_list + typecheck + lint + test) green.
- Focused: `npx jest src/tracking src/notifications src/db src/privacy src/__tests__/checkin-reminders.test.tsx src/__tests__/assumption-checkin.test.tsx src/__tests__/active-decisions.test.tsx src/__tests__/delete-all-data.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx`.
- Unit: scenarios 2, 3, 6, 8 in `reminders.test.ts` with `createFixedClock` and the fake (permission `undetermined` → requested once; `denied` → nothing scheduled; no eligible ones → not requested); `checkinSchedule.test.ts`; `migrations.test.ts` (v4 from a v3 database with `assumption_change` → backfilled rows; `UPDATE` aborts); adapter (`cancelAll` → `cancelAllScheduledNotificationsAsync`, date trigger with `fireAt`, identifier, channel).
- `renderRouter` flow (`src/__tests__/checkin-reminders.test.tsx`): (a) Canica commit → fake with `checkin-<id>` at +14 d; (b) "Todo sigue igual" (Nothing has changed) Check-in → rescheduled; (c) permission `denied` + Decision from 15 d ago → chip and `active-decisions-reminders-off`; (d) `emitResponse` → `checkin-screen`; invalid data → no navigation; (e) `setLastResponse` before mounting → opens the Check-in (cold start). `delete-all-data.test.tsx`: sync reminders cancelled.
- Greps: `rg "expo-notifications" app src` → only the adapter (and the `jest.setup.ts` mock, outside `src`); `rg "Date.now|new Date\(\)" src/tracking src/notifications` → nothing new.
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: commit a Canica → permission dialog (granted); 14 d cannot be simulated with the system clock: check in `adb shell dumpsys notification`/`dumpsys alarm` that an alarm is scheduled, or a temporary, NOT committed debug build with a short interval to see the notification on the lock screen without content and tap it → Check-in. Deny the permission (system Settings) → Active shows the warning. Screenshots in `docs/evidence/checkin-reminders/` (`es-01-permiso.png`, `es-02-activas-pendiente.png`, `en-…`, `notificacion-bloqueo.png` if achieved). If Expo Go does not allow local notifications on SDK 58, record it as a limitation (covered by tests). iOS not verified (no macOS).

### Negative Checks

1. `nextCheckinReminderAt` without the `k`-th jump (always `anchor + 14 d`) → scenario 3 fails in `checkinSchedule.test.ts`/`reminders.test.ts`.
2. Remove the `checkin` insertion from `saveCheckin` → the `saveCheckin` `checkin` row test (`checkin.test.ts`) and scenario 2 with changes (`reminders.test.ts`) fail.
3. Include `dilemmaText` in the notification body → scenario 8 fails.
4. `syncCheckinReminders` schedules even if the permission is `denied` → unit test and flow (c) fail.
5. `sync` cancels all ids (not only `checkin-*`) → scenario 6 fails.
6. `deleteAllData` without the notifications step → `deleteAllData.test.ts` and `delete-all-data.test.tsx` fail.
7. `parseCheckinReminderData` accepts a non-integer `decisionId` → invalid flow (d) fails.
8. Import `expo-notifications` in `reminders.ts` → `notifications-boundaries.test.ts` fails.
9. `checkinDue` computed for `pending_review` → `activeDecisions.test.ts` fails.

Note the number of failures for each and revert with an identical tree.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), focused runs, negative checks with number of failures, greps, `npx expo-doctor`, emulator screenshots; all in `feature_list.json` (and later `docs/evidence/checkin-reminders/evidence.md` on acceptance).

## Validator Checklist

- [ ] Scope: no remote push, no `review-reminder` or Reevaluation.
- [ ] Scenarios 1–8 covered by named tests.
- [ ] `expo-notifications` installed with `npx expo install` and imported only in the adapter; `cancelAll` = `cancelAllScheduledNotificationsAsync`; registered at startup.
- [ ] New contiguous v4, v1–v3 intact, no SQL time functions; `checkin` covered by the `deleteAllData` test.
- [ ] Notification without user content (ES/EN); `data` only `kind` + id.
- [ ] `Clock` injected in every computation; fixed 14-day ms.
- [ ] `renderRouter` added; negative checks run and reverted.
- [ ] Durable docs and `CONSTRAINTS.md` updated before extending `ActiveDecisionSummary`.
- [ ] Guards (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`) intact.
- [ ] `feature_list.json` and `PROGRESS.md` updated.
