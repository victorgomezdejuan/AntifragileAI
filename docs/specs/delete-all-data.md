# Feature Implementation Spec: The user deletes all their data from settings

## Source Feature

- `id`: delete-all-data
- `area`: privacy
- `depends_on`: [`local-db-schema`, `onboarding-disclaimer`] (both `accepted`; checked with `node scripts/features.mjs show delete-all-data`, HEAD 9f394d2)
- `status`: not_started (at planning time, 2026-12-08)
- `source`: `feature_list.json`. Required verification: "Test: after deletion, the database is empty and no scheduled notifications remain".
- GitHub issue #13, branch `feature/delete-all-data` (own worktree; other features progress in parallel).

## Goal

From Settings, the user opens "Borrar todos mis datos" ("Delete all my data"), sees what is deleted and that it cannot be undone, and confirms with an explicit button. The app deletes the `antifragile.db` file (all domain entities, including Drafts and Facts, and its WAL) and recreates it empty and migrated, cancels all scheduled local notifications and deletes all `antifragile.*` AsyncStorage keys (language and disclaimer acceptance). Afterwards the app is as on first launch: onboarding in the system language; on accepting, an empty Intake.

## Decisions (made in a non-interactive session; also recorded in `docs/risks-and-open-questions.md`, "Decided")

- **D1. Delete the file, not the rows.** `wipeDatabase()` closes the connection, deletes `antifragile.db` with `expo-sqlite`'s `deleteDatabaseAsync` (on Android it also deletes `-wal`, `-shm`, `-journal`; it requires the connection to be closed) and calls `initDatabase()` again (new empty v2 database). Reason: `DELETE FROM` clashes with the sealing triggers (`option_facts_sealed_delete` aborts on `committed` Dilemmas; the triggers are untouchable per `CONSTRAINTS.md`) and would leave content in free pages/WAL. Discarded: `DELETE` + `VACUUM` and `PRAGMA secure_delete`.
- **D2. Notifications behind an abstraction, without installing `expo-notifications`.** Today no feature schedules notifications and the dependency is not installed. `src/notifications/` is created with the interface `NotificationScheduler { cancelAll(): Promise<void> }`, a default no-op adapter (nothing is scheduled) and a registry (`getNotificationScheduler`/`setNotificationScheduler`). `checkin-reminders`/`review-reminder` will provide the real adapter (`cancelAllScheduledNotificationsAsync`) and must schedule only through this module (new rule in `CONSTRAINTS.md`). Reason: do not add an unused native dependency nor touch `package.json`/`package-lock.json`, shared with other features in parallel. Discarded: `npx expo install expo-notifications` now.
- **D3. AsyncStorage by prefix.** All keys starting with `antifragile.` are deleted (`getAllKeys` + `multiRemove`), not a fixed list; keys outside the prefix are not touched. Reason: `CONSTRAINTS.md` already requires keys to be prefixed and documented; the sweep covers keys added by parallel features. The two current keys are named in the test.
- **D4. Language also goes back to "system".** "First-launch state" includes the language preference; after deletion, onboarding appears in the system language.
- **D5. Explicit confirmation = dedicated screen.** Row in Settings -> protected route `/delete-data` with the list of what is deleted, the irreversibility warning, "Cancelar" (ghost) and "Borrar todo" (coral border and text, token `components.buttonVentana`, simple press). Two deliberate steps, testable with `renderRouter`. Discarded: `Alert.alert` (hard to test and without `DESIGN.md` styling), typing a word (friction and i18n problems) and a 1.2 s long press (reserved for the Ventana Button and less accessible).
- **D6. Order and failures.** 1) database, 2) notifications, 3) AsyncStorage, 4) in-memory state (`restoreLanguagePreference()` and then `restoreDisclaimerAcceptance()`, which never throw and leave `accepted = false`; `Stack.Protected` redirects to `/onboarding`). It stops at the first failure and throws `DeleteAllDataError` with `step` (`database` | `notifications` | `storage`), without content. The database goes first because it holds the sensitive content; if it fails, nothing else changes. The acceptance is deleted last: the user only leaves the app if everything went well. Retrying is idempotent. If `wipeDatabase` fails after closing, it tries `initDatabase()` so the app keeps working, and rethrows.

## Non-Goals

- Installing `expo-notifications`, requesting permissions or scheduling notifications (`checkin-reminders`, `review-reminder`).
- Data export/backup, selective deletion of a Dilemma or Decision (`dilemma-discard` or others).
- Deleting data off the device (there is none: no account or server; the proxy stores nothing).
- Changing the schema or migrations, or relaxing sealing triggers.
- Redesigning Settings (only a row is added).
- Deletion telemetry (`beta-anonymous-events`).

## Job Story

When I want to stop using AntifragileAI or start from scratch,
I want to delete everything the app keeps about me with a clear confirmation,
so I am sure nothing of my Dilemmas remains on the device.

## Users And Permissions

- Single local user (no account). Only with the disclaimer accepted can they reach Settings and `/delete-data` (`Stack.Protected` gate).

## Acceptance Scenarios

### Scenario 1: full deletion
Given disclaimer accepted, language `en` saved, a Draft with confirmed Facts, a `committed` Dilemma with Decision, Assumption and Blind Review, and 2 scheduled notifications (fake scheduler)
When they open Settings -> "Borrar todos mis datos" and press "Borrar todo"
Then all user tables in `antifragile.db` have 0 rows, `PRAGMA user_version` is the latest of `MIGRATIONS`, no scheduled notifications remain, no `antifragile.*` key remains in AsyncStorage, and the app shows `/onboarding` in the system language (es-ES in Jest).

### Scenario 2: after deletion, the app works again
Given scenario 1 finished
When they accept the disclaimer
Then they reach `/` and Intake shows "Aún no tienes borradores…"; creating a Draft works on the new database.

### Scenario 3: cancelling deletes nothing
Given data and keys as in scenario 1
When they open `/delete-data` and press "Cancelar"
Then they return to `/settings` and the database, keys and notifications remain intact.

### Scenario 4: failure deleting the database
Given `deleteExpoSqliteDatabase` fails
When they press "Borrar todo"
Then they stay on `/delete-data` with the error "No se pudieron borrar todos los datos. Inténtalo de nuevo." (`accessibilityLiveRegion`), the button is re-enabled, the keys and notifications remain intact, the database stays open and usable (the Draft appears in Intake) and the error contains no user text.

### Scenario 5: failure in notifications or AsyncStorage
Given `cancelAll` (or `multiRemove`) fails
When they press "Borrar todo"
Then the same error is shown and the app does not exit to onboarding (the acceptance remains); a successful retry completes the deletion.

### Scenario 6: deep link without accepted disclaimer
Given no acceptance
When `/delete-data` is opened
Then it redirects to `/onboarding`.

## Repository Research

### Files Inspected

- `app/_layout.tsx` — `Stack.Protected` gate, startup (`initDatabase`, `restoreLanguagePreference`, `restoreDisclaimerAcceptance`).
- `app/settings.tsx`, `src/components/SettingsLinkRow.tsx`, `src/components/SettingsHeaderButton.tsx` — Settings already exists (language + "Aviso y privacidad").
- `src/db/index.ts` (memoized `initDatabase`, `getDatabase`, `resetDatabaseForTests`), `src/db/expoSqliteDatabase.ts` (only import of `expo-sqlite`), `src/db/connection.ts` (`DATABASE_NAME`), `src/db/migrations.ts` (sealing triggers; `option_facts_sealed_delete`), `src/db/transaction.ts`, `src/db/testing/*`.
- `node_modules/expo-sqlite/build/SQLiteDatabase.d.ts` (`deleteDatabaseAsync(name, directory?)`) and `android/.../SQLiteModule.kt`/`SQLiteHelpers.kt` (requires a closed connection: `DeleteDatabaseException`; deletes `-wal/-shm/-journal`; `DatabaseNotFoundException` if it does not exist).
- `src/onboarding/index.ts`, `src/onboarding/disclaimerStorage.ts`, `src/i18n/index.ts`, `src/i18n/preferenceStorage.ts` — module stores and keys.
- `jest.setup.ts` — mock of `@/db/expoSqliteDatabase` and AsyncStorage.
- `src/__tests__/settings-language.test.tsx`, `src/__tests__/dilemma-draft.test.tsx` (temporary-file database and "restart" pattern).
- `src/components/ui/*`, `src/theme/tokens.ts` (`components.buttonVentana`, `colors.tertiary`), `DESIGN.md` (coral = irreversible actions).
- `package.json` — `expo-notifications` **not** installed. `feature_list.json`: `checkin-reminders` and `review-reminder` will schedule notifications.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`.

### Existing Patterns To Follow

- React-free service in `src/<feature>/` + component in `src/<feature>/components/` + thin route in `app/` (reference `src/intake/`).
- Errors with a code and without content (`DraftValidationError`).
- Module store + `useSyncExternalStore` (disclaimer and language): `restore*()` rereads and notifies.
- Flow tests with `await renderRouter('./app', …)` and `await fireEvent.*`.

### Current Gaps

- There is no notifications module or dependency; there is no way to close and delete the database; `jest.setup.ts` does not mock a deletion.

## Technical Approach

1. **`src/db/expoSqliteDatabase.ts`**: `deleteExpoSqliteDatabase(name = DATABASE_NAME)` -> `deleteDatabaseAsync(name)`.
2. **`src/db/index.ts`**: `wipeDatabase(): Promise<SqlDatabase>`: awaits `initPromise` if it exists; if there is a database, `PRAGMA wal_checkpoint(TRUNCATE)` (best effort), sets `database = null` and `initPromise = null` **before** `close()` (nobody uses the closed connection), `close()`, `deleteExpoSqliteDatabase(DATABASE_NAME)`, `return initDatabase()`. If `close`/deletion fails: `await initDatabase().catch(() => undefined)` and rethrows the original error.
3. **`src/notifications/`**: `scheduler.ts` (interface + `noopNotificationScheduler`), `index.ts` (registry `getNotificationScheduler`, `setNotificationScheduler`), `testing/fakeNotificationScheduler.ts` (`createFakeNotificationScheduler()` with `schedule(id)`, `scheduled()`, `cancelAll()`; tests only). No React.
4. **`src/privacy/deleteAllData.ts`**: `deleteAllData(): Promise<void>` with the D6 order; `src/privacy/errors.ts`: `DeleteAllDataError` (`code: 'delete_failed'`, `step`); the message only names the step. `APP_STORAGE_PREFIX = 'antifragile.'`. `console.warn` only in `__DEV__` and only with the step.
5. **`src/privacy/components/DeleteAllDataScreen.tsx`**: `ScrollView` with intro, 3-item list, irreversibility warning (coral only on the button), fixed footer with `GhostButton` "Cancelar" (`router.back()`) and destructive button "Borrar todo" (`accessibilityRole="button"`, `accessibilityHint`, height >= 44, `components.buttonVentana`). State `idle | deleting | error`; during deletion the button is disabled and says "Borrando…". On success it does not navigate: the guard does (fallback only if `renderRouter` does not redirect: `router.replace('/onboarding')`, document in `PROGRESS.md`).
6. **Routes**: thin `app/delete-data.tsx`; declared in `app/_layout.tsx` inside `Stack.Protected guard={accepted}` with `title: t('deleteData.title')`. `app/settings.tsx`: `SettingsLinkRow` `settings.deleteDataLink` -> `/delete-data`, `testID="settings-delete-data-link"`, below "Aviso y privacidad".
7. **`jest.setup.ts`**: add `deleteExpoSqliteDatabase: jest.fn(async () => undefined)` to the existing mock (one line; with `:memory:`, reopening already yields a new database).

## Expected File Changes

- `src/db/expoSqliteDatabase.ts`, `src/db/index.ts` — modify (deletion and `wipeDatabase`).
- `src/notifications/scheduler.ts`, `src/notifications/index.ts`, `src/notifications/testing/fakeNotificationScheduler.ts` — create.
- `src/privacy/deleteAllData.ts`, `src/privacy/errors.ts`, `src/privacy/index.ts`, `src/privacy/components/DeleteAllDataScreen.tsx` — create.
- `app/delete-data.tsx` — create; `app/settings.tsx`, `app/_layout.tsx` — modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — modify (new keys only).
- `jest.setup.ts` — modify (one line in the mock).
- Tests: `src/db/__tests__/wipe-database.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/delete-all-data.test.tsx` — create.
- Docs: see "Durable Documentation Impact"; `feature_list.json` (this entry only) and `PROGRESS.md`.
- **Not** changed: `package.json`, `package-lock.json`, `src/db/migrations.ts`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (coral `tertiary` = irreversible actions; 8 px buttons; primary action at the bottom; minimum 44 pt; text >= 11 px). No specific Stitch mockup; no new artifact needed.
- States: Settings with a new row; `/delete-data` idle, deleting and error. Colors only from `@/theme`.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — status line; `src/privacy/` and `src/notifications/` in layers; local data inventory: deletion by prefix, notifications via `NotificationScheduler`.
- `CONSTRAINTS.md`: update — (a) **MUST** schedule and cancel local notifications only through `src/notifications` (`NotificationScheduler`); `expo-notifications` will be imported only in its adapter; (b) **MUST** have every new local store (key, file, database, SecureStore) covered by `deleteAllData` and its test; adjust the AsyncStorage rule to say that `delete-all-data` deletes all `antifragile.*` keys.
- `AGENTS.md`: not needed (the agent workflow does not change).
- `docs/architecture/modules.md`: update — routes `settings`/`delete-data`, `src/privacy/`, `src/notifications/`, `wipeDatabase`/`deleteExpoSqliteDatabase`, mock in "Test configuration".
- `docs/risks-and-open-questions.md`: update (done by the planner: D1–D6 and risks).
- `docs/domain-model.md`, `CONTEXT.md`, `docs/technical-discovery.md`: not needed.

## Product Rules Impact

- Deterministic Heuristic Engine: n/a (`src/engine/` is not touched).
- Ventana without Pre-mortem/Containment Plan/L_max: n/a.
- Immutable Sealed Reasoning: **applies** — no triggers are relaxed and no `UPDATE`/`DELETE` of sealed rows is added; the deletion is of the whole file (D1). Guard: `sealed-immutability.test.ts` stays green unchanged.
- No invented probabilities: n/a (no figures are shown).
- Dilemma content only on the device: **applies** — the deletion removes the file and its WAL; `DeleteAllDataError` and logs carry only the step. Guard: test that the error message/JSON does not contain the seeded text.
- Crisis: n/a.
- i18n ES/EN: **applies** — new keys: `settings.deleteDataLink`, `deleteData.title`, `deleteData.intro`, `deleteData.items.content`, `deleteData.items.preferences`, `deleteData.items.reminders`, `deleteData.irreversible`, `deleteData.confirm`, `deleteData.confirmHint`, `deleteData.deleting`, `deleteData.cancel`, `deleteData.error`. Guards: `catalogs.test.ts`, `no-hardcoded-ui-strings.test.ts`, typecheck.
  - ES: "Borrar todos mis datos"; "Se borrará todo lo que AntifragileAI guarda en este dispositivo:"; "Tus Dilemas, Borradores, Hechos, Decisiones, Supuestos y Revisiones."; "Tu preferencia de idioma y la aceptación del aviso."; "Los recordatorios programados."; "No se puede deshacer: no hay ninguna copia en un servidor. La app volverá a la pantalla de bienvenida."; "Borrar todo"; "Borra todos tus datos de este dispositivo para siempre"; "Borrando…"; "Cancelar"; "No se pudieron borrar todos los datos. Inténtalo de nuevo."
  - EN: "Delete all my data"; "Everything AntifragileAI keeps on this device will be deleted:"; "Your Dilemmas, Drafts, Facts, Decisions, Assumptions and Reviews."; "Your language preference and the acceptance of the notice."; "Scheduled reminders."; "This can't be undone: there is no copy on any server. The app will go back to the welcome screen."; "Delete everything"; "Permanently deletes all your data from this device"; "Deleting…"; "Cancel"; "Not all data could be deleted. Try again."

`CONSTRAINTS.md` rules touched: `expo-sqlite` only in `expoSqliteDatabase.ts`; do not import `src/db/testing/` from the app (the fake scheduler lives in `src/notifications/testing/`, same rule); sealing triggers intact; published migrations intact; AsyncStorage with `antifragile.` prefix; every new route inside `Stack.Protected guard={accepted}`; colors from `@/theme` and coral only on the irreversible action; no `fontWeight` with Inter; text >= 11 px; all text through `t()`; Dilemma content kept out of logs/errors; `await` with `renderRouter`/`fireEvent`; dependencies with `npx expo install` (none is added).

## Implementation Plan

1. Database: `deleteExpoSqliteDatabase` + `wipeDatabase` + mock in `jest.setup.ts` + `wipe-database.test.ts`.
2. `src/notifications/` (interface, noop, registry, fake).
3. `src/privacy/` service + error + unit tests.
4. UI: i18n keys, screen, route, Settings row, `_layout.tsx`; flow test.
5. Negatives, `./init.sh`, emulator, docs, `feature_list.json` (this entry only) and `PROGRESS.md` (remove the `delete-all-data` obligation from "Open items"; add the one for `checkin-reminders`/`review-reminder`: `expo-notifications` adapter for `NotificationScheduler`).

## Implementation Tasks

- [ ] `deleteExpoSqliteDatabase` and `wipeDatabase` (order: checkpoint, forget memo, close, delete, init; recovery on failure).
- [ ] `wipe-database.test.ts`: with `openExpoSqliteDatabase` on a temporary file (`dilemma-draft.test.tsx` pattern) and `deleteExpoSqliteDatabase` mocked to `fs.rmSync` of the file and its `-wal/-shm`: after `wipeDatabase` the new database is empty and at the latest version; `close` happens before deletion; `getDatabase()` returns the new connection; if deletion fails, it rethrows and `getDatabase()` stays usable with the data.
- [ ] `src/notifications/*` and a minimal registry test (noop by default; `setNotificationScheduler` replaces it).
- [ ] `deleteAllData` + `DeleteAllDataError`; `deleteAllData.test.ts` (scenarios 1, 4, 5 at service level, foreign key `third.party` intact, no table with rows by walking `sqlite_master` without `sqlite_%`, error without seeded content, `restoreDisclaimerAcceptance()` -> `false`, language `system`).
- [ ] ES/EN keys, `DeleteAllDataScreen`, `app/delete-data.tsx`, Settings row, `_layout.tsx`.
- [ ] `src/__tests__/delete-all-data.test.tsx` with scenarios 1–6 (fake scheduler via `setNotificationScheduler`, restored in `afterEach`).
- [ ] Durable docs, evidence, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/db/__tests__/wipe-database.test.ts src/privacy src/__tests__/delete-all-data.test.tsx` green.
- Gate: `./init.sh` (`feature_list.json` check + `npm run typecheck` + `npm run lint` + `npm test`); guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults` and `sealed-immutability` green without touching them.
- Flow: `src/__tests__/delete-all-data.test.tsx` (`renderRouter`) covers the feature's verification ("after deletion, the database is empty and no scheduled notifications remain").
- Device (Android emulator + Expo Go, `npx expo start --android`): create a Draft with Facts; Settings -> "Borrar todos mis datos" (ES screenshot `01-confirm-es.png`); switch to EN and repeat (`02-confirm-en.png`); "Cancelar" returns to Settings; "Delete everything" -> onboarding in the system language (`03-onboarding-after-delete.png`); accept -> empty Intake (`04-intake-empty.png`); close Expo Go and reopen the project: still empty and without onboarding (the new acceptance persists). Screenshots in `docs/evidence/delete-all-data/`. iOS not verified (no macOS). Real notifications cannot be verified (none are scheduled until `checkin-reminders`).

### Negative Checks

Apply, run, see it fail, revert (note the number of failing tests) and check that `git diff` is identical:

1. Remove the `cancelAll()` call in `deleteAllData` -> the service test and the flow test fail ("no notifications remain").
2. Remove `deleteExpoSqliteDatabase` from `wipeDatabase` -> `wipe-database.test.ts` fails (the data remains in the file).
3. Call the deletion before `close()` -> the order test fails.
4. Filter only `antifragile.languagePreference` instead of the prefix -> service and flow fail (it does not return to `/onboarding`).
5. Run the AsyncStorage step before the database (with the database failing) -> scenario 4 fails (keys deleted).
6. Take `delete-data` out of `Stack.Protected guard={accepted}` -> scenario 6 fails.
7. Remove `deleteData.confirm` from `en.ts` -> `catalogs.test.ts` and the typecheck fail.
8. Include the Dilemma text in the `DeleteAllDataError` message -> the error privacy test fails.

`./init.sh` remains a non-blocking gate and does not start Metro or emulators.

## Evidence To Capture

- `./init.sh` output (suites/tests), results of the 8 negatives, screenshots in `docs/evidence/delete-all-data/`, and in `PROGRESS.md` the session with the residual risk of real notifications.

## Open Risks

- Without `expo-notifications`, "cancel notifications" is only verified against the abstraction; if `checkin-reminders` schedules without `src/notifications`, the deletion would not cancel them (mitigated with the `CONSTRAINTS.md` rule).
- iOS: `deleteDatabaseAsync` not reviewed in iOS native code (WAL sidecars); the prior `TRUNCATE` checkpoint mitigates it. Unverified for lack of macOS.
- Partial deletion if an intermediate step fails (D6): error message and idempotent retry.
- Screens mounted under Settings (Intake in the tabs) do not use the database during deletion: they have no focus; on returning from onboarding they remount. If a future feature writes in the background, it must tolerate `DatabaseNotReadyError` during `wipeDatabase`.
- Future stores outside AsyncStorage/SQLite (e.g. the anonymous token of `llm-proxy-extraction` in SecureStore) must be added to `deleteAllData` (new rule in `CONSTRAINTS.md`).

## Validator Checklist

- [ ] This feature only; no `expo-notifications` nor changes to `package*.json`, schema or triggers.
- [ ] Scenarios 1–6 covered by tests and green; `./init.sh` exit 0.
- [ ] `wipe-database.test.ts` uses a real file and tests the deletion and the close -> delete -> init order.
- [ ] Negatives 1–8 run and reverted, identical tree.
- [ ] Route in `Stack.Protected`, texts through `t()` ES/EN, coral only on "Borrar todo", colors from `@/theme`.
- [ ] Errors and logs without user content.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md` updated; screenshots in `docs/evidence/delete-all-data/`.
- [ ] `feature_list.json` (this entry only) and `PROGRESS.md` correct; guards not relaxed.
