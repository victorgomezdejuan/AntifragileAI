# Feature Implementation Spec: The user can delete a single Decision consistently

## Source Feature

- `id`: decision-delete
- `area`: decision
- `depends_on`: decision-history (`accepted`)
- `status`: not_started (at planning time)
- `source`: `feature_list.json`

## Goal

From the read-only Decision detail (`/history/[id]`, added by `decision-history`) the user can delete one Decision after a confirmation dialog. Deletion is a hard delete of the Decision **and its Dilemma** in one transaction (D1), so nothing is left orphaned: no `committed` Dilemma without a Decision. After it, the Decision's Check-in and Review reminders are cancelled, it disappears from the history, Active and Review tabs, and it stops counting in Calibration (recomputed on focus). This closes the open item "Deleting a Decision leaves its Dilemma `committed` without a Decision" (PROGRESS.md, `docs/risks-and-open-questions.md` risk table).

## Non-Goals

- No `committed -> discarded` transition and no change to `dilemma_status_final` or any sealing trigger; **no migration** (D1).
- No deletion from other screens (Active card, Review tab, Check-in, Reevaluation): only the history detail (D7).
- No undo, trash or soft delete; no bulk delete (that is `delete-all-data`).
- No `PRAGMA secure_delete`/`VACUUM` (D9); no new beta event; no crisis gate (no new user text).
- No change to Calibration's formula or to `archiveDecision`.

## Job Story

When I look back at a Decision I no longer want on my device (a test entry, a duplicate, something private),
I want to delete it and everything tied to it after an explicit confirmation,
so I can keep my history and my calibration limited to the Decisions I actually want to track.

## Users And Permissions

- Single local user (no accounts). Any Decision in any status (`active`, `pending_review`, `reverted`, `reviewed`, `archived`; revealed or not) can be deleted (D3).

## Decisions

- **D1 (user decision, 2026-12-17)**: deleting a Decision also deletes its Dilemma (Options, `option_facts`, `evaluation_explanation`) in the **same transaction**, so nothing is left orphaned. The `dilemma_status_final` trigger stays unchanged (no `committed -> discarded`, no migration). Implemented as **one** guarded statement: `DELETE FROM dilemma WHERE status = 'committed' AND id = (SELECT dilemma_id FROM decision WHERE id = ?)`; FK cascades remove `option` → `option_facts`, `decision` → `assumption` → `assumption_change`, `blind_review`, `checkin`, `reevaluation` (`decision_id`), and `evaluation_explanation`. Already proven possible by `sealed-immutability.test.ts` ("deleting the whole committed Dilemma ... still cascades": the `option_facts_sealed_delete` trigger does not abort a cascade from the Dilemma).
- **D2**: new repository method `dilemmaRepository.deleteCommittedByDecision(decisionId): Promise<boolean>` (status guard in the `WHERE`, `?` parameter). The generic `dilemmas.delete`/`decisions.delete` stay test/maintenance-only and are not called from app code.
- **D3**: every status is deletable, including in-progress Decisions and unrevealed recorded Reviews. Deleting a revealed Decision removes it from the I_s (already stated in `docs/domain-model.md`, Edge cases "Deletion"). Accepted risk: a user can delete bad outcomes to flatter the index (recorded in risks; not mitigated in the MVP).
- **D4 (reopen, Decision X has a replacement Dilemma R, `R.replaces_decision_id = X`)**: deleting X does **not** delete R (it is new user work). `ON DELETE SET NULL` nulls `R.replaces_decision_id`; R becomes a standalone Dilemma (its editor no longer shows the "replaces" note) and, if R is committed, its Decision Y is untouched. X's own `reevaluation` rows go by cascade.
- **D5 (reopen, the deleted Decision Y belongs to a replacement Dilemma R of X)**: deleting R nulls `reevaluation.dilemma_id` of X's `reopen` row through `ON DELETE SET NULL`. That is exactly the shape the `reevaluation_append_only` trigger already lets through: the trigger is **not** widened; only the CONSTRAINTS wording ("when a discarded linked Dilemma is deleted") is extended to "or a committed one with its Decision". X then has no active replacement (the partial unique index `dilemma_one_active_replacement` frees the slot) and, if still eligible, can be reopened again; its Reevaluation screen shows `lastAction = 'reopen'` with `linkedDilemma = null` (the same path as a discarded-and-deleted replacement). X's `revert` row (if any) is untouched, so `isRevertedDecision` is unaffected.
- **D6 (reminders)**: after the transaction commits, `deleteDecision` cancels `checkin-<id>` and `review-<id>` directly with `scheduler.cancel(...)` (via `checkinReminderId`/`reviewReminderId` from `@/tracking`/`@/review` and `getNotificationScheduler()`, injectable for tests). It does **not** run the full syncs (they can request permission). Cancellation is best effort: a failure is swallowed (in `__DEV__` only `[history] reminder_cancel_failed`), because the next `syncCheckinReminders`/`syncReviewReminders` (startup, Active/Review focus) already cancels ids of non-eligible or nonexistent Decisions, and tapping a stale notification shows the target screen's "not available" state.
- **D7 (UI)**: `HistoryDetailScreen` shows a neutral `GhostButton` "Borrar Decisión" / "Delete Decision" (`history-delete-button`) with a short note, in both branches: unrevealed (inside the scroll, after the shield/go-to-review) and revealed (inside the `BlindReviewReveal` `footer`, below the archive action or the Archived chip). It opens an `Alert` Cancel / Delete (confirm with `style: 'destructive'`). No coral (precedent: `dilemma-discard` D7; coral stays for Ventana/Ruin/Stale). The dialog shows no user or sealed content.
- **D8 (navigation/errors)**: on success `router.dismissTo('/history')` (the list reloads on focus). Errors keep the user on the detail with `history-detail-error-message` (alert) from new keys `history.deleteErrors.<not_found|state_conflict|generic>`; the existing `history.errors.*` stay archive-only. `HistoryErrorCode` gains `state_conflict` (Decision exists but the guarded `DELETE` did not write). Non-safe-integer or missing id → `not_found`. Errors carry only code and id.
- **D9 (privacy)**: deleted rows may persist in SQLite free pages/WAL until overwritten; the content never left the device, and the "nothing remains" promise belongs to `delete-all-data` (`wipeDatabase`). Copy must say "deleted", never "no trace". Recorded as a risk.

## Acceptance Scenarios

### Scenario 1: delete an in-progress Decision (ES)
Given an `active` Decision with Assumptions, a Check-in and scheduled `checkin-<id>` and `review-<id>` reminders
When the user opens `/history/<id>`, taps "Borrar Decisión" and confirms "Borrar"
Then the app returns to the history, the Decision is gone from history and Active, no row of its Dilemma/Options/Facts/Decision/Assumptions/changes/Check-ins/Review/reevaluation remains, and both reminders are cancelled (other ids untouched).

### Scenario 2: delete a revealed Decision updates Calibration (EN)
Given two revealed Decisions (Calibration n = 2)
When the user deletes one from its revealed detail
Then Calibration shows n = 1 with the remaining Review's values on focus, and the history no longer lists it.

### Scenario 3: cancel
Given the confirmation dialog is open
When the user taps Cancel
Then nothing is deleted and the detail stays.

### Scenario 4: unrevealed detail never leaks sealed content
Given a recorded but unrevealed Decision
When the user deletes it
Then no `SEALED_SENTINELS` string is rendered at any point (detail, dialog, after deletion).

### Scenario 5: reopened Decisions (service level)
Given Decision X reopened into Dilemma R
When X is deleted, Then R survives with `replacesDecisionId = null`.
Given R committed as Decision Y
When Y is deleted, Then X survives, its `reopen` row has `dilemma_id = NULL`, `getActiveReplacement(X)` is `null` and `reopenDecision(X)` succeeds again if X is still eligible.

### Scenario 6: errors
Given an id that does not exist (or is not a safe integer) → `HistoryError('not_found')`, nothing written. Given a DB failure inside the transaction → ROLLBACK, the Decision and Dilemma remain, the screen shows `history.deleteErrors.generic`. A reminder-cancel failure does not fail the deletion.

## Repository Research

### Files Inspected

- `src/db/migrations.ts` — FK actions (`ON DELETE CASCADE`/`SET NULL`), `dilemma_status_final`, sealing triggers, `reevaluation_append_only`, `dilemma_one_active_replacement`.
- `src/db/dilemmaRepository.ts`, `src/db/decisionRepository.ts` — existing `delete`, `deleteDiscarded`, `getActiveReplacement`.
- `src/db/__tests__/repositories.test.ts` (repository API key list, cascade tests), `src/db/__tests__/sealed-immutability.test.ts` (committed cascade with Facts).
- `src/db/connection.ts`, `src/db/transaction.ts` — `foreign_keys = ON`, non-nesting `withTransaction`.
- `src/history/{archive,errors,index,history}.ts`, `src/history/components/HistoryDetailScreen.tsx`, `src/history/testing/seedHistory.ts`, `app/history/[id].tsx`, `src/__tests__/decision-history.test.tsx`.
- `src/tracking/reminders.ts`, `src/review/reminders.ts`, `src/notifications/scheduler.ts`, `src/navigation/useReminderNavigation.ts`.
- `src/tracking/reevaluation.ts` (`reopenDecision`), `src/intake/discard.ts`, `src/intake/components/DiscardedList.tsx`, `src/privacy/deleteAllData.ts`.
- `src/calibration/calibration.ts` (`loadCalibration` from revealed samples).
- `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/architecture/modules.md` (history), `docs/risks-and-open-questions.md`, `PROGRESS.md`, `src/i18n/locales/{es,en}.ts` (`history.*`).

### Existing Patterns To Follow

- Service without React in the feature module, one `withTransaction`, guard in the `WHERE`, error class with code + id (`archiveDecision`).
- Confirmation `Alert` with Cancel/confirm and `style: 'destructive'` (`DiscardedList`).
- Flow tests with `renderRouter`, fake notification scheduler, `Alert.alert` spy pressing the button, ES and EN.

### Current Gaps

- No app writer deletes Decisions; no guarded "delete committed Dilemma by Decision" method.

## Technical Approach

1. `dilemmaRepository.deleteCommittedByDecision(decisionId)` (D1/D2).
2. `src/history/delete.ts`: `deleteDecision(db, clock, decisionId, scheduler = getNotificationScheduler()): Promise<void>` — non-safe-integer → `not_found`; `withTransaction`: `decisions.getById` (missing → `not_found`), `dilemmas.deleteCommittedByDecision` (false → `state_conflict`); after commit, best-effort cancel of both reminder ids (D6). Export from `src/history/index.ts`.
3. `HistoryDetailScreen`: delete button + note + dialog in both branches, separate `busy`, error state tagged by action (archive vs delete), `router.dismissTo('/history')` on success.
4. i18n keys in `es.ts` and `en.ts`.

## Expected File Changes

- `src/db/dilemmaRepository.ts` — modify; add `deleteCommittedByDecision`.
- `src/db/__tests__/repositories.test.ts` — modify; API key list + cascade/guard tests (draft/evaluated/discarded Dilemma never deleted by it; unknown id → false; all child tables empty; other Dilemmas untouched; `replaces_decision_id` and `reevaluation.dilemma_id` nulled).
- `src/history/delete.ts` — create; `deleteDecision`.
- `src/history/errors.ts`, `src/history/index.ts` — modify; `state_conflict`, export.
- `src/history/__tests__/delete.test.ts` — create; service tests incl. Calibration, reminders, reopen (Scenario 5), rollback.
- `src/history/components/HistoryDetailScreen.tsx` — modify; D7/D8.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — modify; new keys.
- `src/__tests__/decision-delete.test.tsx` — create; flow test ES + EN.
- Docs listed below; `feature_list.json`, `PROGRESS.md`, `docs/evidence/decision-delete/`.

## Visual Design Impact

- UI involved: yes. Design source: `DESIGN.md` (ghost button, `on-surface-variant` note, `error` text for failures; no coral, D7).
- States: unrevealed detail and revealed detail (footer) with the delete action; busy (button disabled); error message; dialog.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — status line/module list mention single-Decision deletion in `src/history`.
- `CONSTRAINTS.md`: update — (a) the dilemma-delete rule (line on `discard`/`deleteDiscarded`): the UI may also delete a `committed` Dilemma **only** together with its Decision through `deleteDecision` → `deleteCommittedByDecision` (status guard in the `WHERE`, one transaction, from the history detail); (b) the `reevaluation_append_only` sentence: the `SET NULL` also happens when a committed linked Dilemma is deleted with its Decision; the trigger stays unwidened.
- `AGENTS.md`: not needed (no workflow change).
- `docs/domain-model.md`: update — Dilemma lifecycle ("Committed ... terminal; deleted only together with its Decision") and Decision lifecycle (deletion, D1/D3–D5).
- `docs/architecture/modules.md`: update — `src/history` section (`delete.ts`, imports `@/tracking`/`@/notifications`, new testIDs).
- `docs/risks-and-open-questions.md`: update — close the "Deleting a Decision leaves its Dilemma committed" row; add the decision entry (D1–D9) and the risks of D3 (calibration gaming) and D9 (free-page remnants).
- `PROGRESS.md`: remove the open item "Deleting a Decision leaves its Dilemma `committed` without a Decision"; update the `decision.status`/`reevaluation` obligation note to mention that deletion removes the log only together with its Decision.

## Product Rules Impact

- Heuristic Engine deterministic; LLM never classifies: n.a. (no Engine or LLM change).
- No Ventana without Pre-mortem/Containment/L_max: n.a.
- Sealed Reasoning immutable and hidden until the Actual Outcome: **applies** — deletion removes, never edits; no sealing trigger changes (guarded by `sealed-immutability.test.ts`, unchanged); the unrevealed detail and dialog render no sealed content (Scenario 4 in the flow test with `SEALED_SENTINELS`).
- No invented probabilities: applies trivially — no figures in new copy; Calibration keeps "N out of 100"/points.
- Dilemma content on device; proxy never logs bodies: **applies** — errors carry code + id only, no `console` with content, route param stays the numeric id; no network (`fetchMock` not called).
- Crisis signals: n.a. (no new user text).
- All UI text via i18n ES/EN: **applies** — new keys: `history.detail.delete`, `history.detail.deleteNote`, `history.deleteDialog.{title,body,cancel,confirm}`, `history.deleteErrors.{not_found,state_conflict,generic}` (guarded by `catalogs.test.ts`, `no-hardcoded-ui-strings`).

`CONSTRAINTS.md` rules touched: discard/delete-only-`discarded` rule (amended), sealing triggers MUST NOT be relaxed (respected), `decision.status` writers and `reevaluation_append_only` exception MUST NOT be widened (respected, wording extended), `MUST NOT nest withTransaction`, SQL `?` parameters, notifications only through `src/notifications`, coral usage, i18n, `Clock` (repositories built with the injected clock; no `Date.now()`), no migration edits (none needed), `deleteAllData` (no new store).

## Implementation Plan

1. Repository method + DB tests (cascade, guard, SET NULL interplay).
2. `deleteDecision` service + unit tests (reminders, Calibration, reopen, rollback, errors).
3. Detail screen UI + i18n.
4. Flow test ES/EN.
5. Docs, negative checks, `./init.sh`, emulator smoke, evidence.

## Implementation Tasks

- [ ] Add `deleteCommittedByDecision` and update the repository API key list with a comment naming `decision-delete`.
- [ ] Repository tests: full cascade over `option`, `option_facts`, `evaluation_explanation`, `decision`, `assumption`, `assumption_change`, `checkin`, `blind_review`, `reevaluation`; returns false for unknown ids and leaves non-committed Dilemmas alone.
- [ ] `src/history/delete.ts` + `state_conflict` code + export.
- [ ] Service tests: reminders `checkin-<id>`/`review-<id>` cancelled, other ids (`checkin-<other>`) kept; scheduler `cancel` throwing does not fail; `loadCalibration` n drops by one for a revealed Decision; archived Decision deletable; Scenario 5 (both directions); ROLLBACK when the statement fails (e.g. spy on `db.run` throwing) leaves all rows.
- [ ] `HistoryDetailScreen`: button `history-delete-button`, note `history-detail-delete-note`, dialog, busy, errors, `dismissTo('/history')`.
- [ ] i18n ES/EN keys.
- [ ] Flow test `src/__tests__/decision-delete.test.tsx`.
- [ ] Docs per "Durable Documentation Impact"; `feature_list.json`, `PROGRESS.md`, evidence.

## Verification Plan

- `npx jest src/db src/history src/__tests__/decision-delete.test.tsx src/__tests__/decision-history.test.tsx src/__tests__/overconfidence-index.test.tsx src/__tests__/stale-reevaluation.test.tsx`.
- Standard gate: `./init.sh` (feature list check, typed routes, `npm run typecheck`, `npm run lint`, `npm test`); must not start Metro/emulators.
- Flow coverage (`src/__tests__/decision-delete.test.tsx`, `renderRouter` over `./app`, fake scheduler `granted`, `Alert.alert` spy): ES — active Decision with scheduled reminders: Calibration → history → detail → delete → confirm → history without the item, Active tab without its card, both reminder ids cancelled; cancel path keeps it; unrevealed recorded Decision: no `SEALED_SENTINELS` rendered. EN — revealed Decision: Calibration n before/after (focus recompute), revealed-detail footer delete, history updated. Error path: DB failure → `history-detail-error-message` with the generic text and the Decision still listed.
- Device smoke (Android emulator, `npx expo start --go --android`, ES and EN): delete one in-progress and one revealed Decision from the history detail; screenshots of the detail with the button, the dialog, the history after deletion and Calibration after deletion in `docs/evidence/decision-delete/`. iOS not verified (no macOS).

### Negative Checks

Apply, run, see fail, revert (record failing test counts):

1. Remove `status = 'committed' AND` from the `deleteCommittedByDecision` `WHERE` → the repository guard test (non-committed Dilemma not deleted) fails.
2. In `deleteDecision`, delete only the Decision (`decisions.delete`) instead of the Dilemma → cascade/no-orphan tests (service + repository) fail.
3. Remove the reminder cancellation → the service reminder test and the flow test fail.
4. Swallow the `state_conflict`/`not_found` path (return silently) → service error tests fail.
5. Render `view.reveal?.original.successCriterion` (or any sealed field) in the unrevealed branch → the flow test's sentinel check fails.
6. Remove `history.deleteDialog.confirm` from `en.ts` → `catalogs.test.ts` fails.
7. Hard-code the button label as a literal → `no-hardcoded-ui-strings` fails.

## Evidence To Capture

- Jest output of the targeted suites and `./init.sh` (suite/test counts); negative checks with failing counts and clean `git status` after revert; emulator screenshots ES/EN; validation line in `feature_list.json`, detail in `docs/evidence/decision-delete/evidence.md`.

## Validator Checklist

- [ ] One transaction deletes Decision + Dilemma with all dependent rows; no `committed` Dilemma without Decision remains; no migration, no trigger changed.
- [ ] Reopen interplay (D4/D5) tested in both directions; `reevaluation_append_only` not widened.
- [ ] Reminders cancelled (only that Decision's ids); cancel failure non-fatal.
- [ ] Calibration excludes the deleted revealed Review on focus.
- [ ] No sealed content in the unrevealed detail or dialog; no coral; i18n ES/EN.
- [ ] Flow test ES + EN added; negative checks fail as described and the tree is identical after reverting.
- [ ] Guard tests not relaxed; `CONSTRAINTS.md`, domain model, modules, risks, PROGRESS open item updated.
- [ ] Scope respected (no deletion elsewhere, no secure_delete, no beta event).
