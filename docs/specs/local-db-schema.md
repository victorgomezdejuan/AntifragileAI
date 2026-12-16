# Feature Implementation Spec: Domain entities are persisted in local SQLite with migrations

## Source Feature

- `id`: local-db-schema
- `area`: persistence
- `depends_on`: [`bootstrap-expo-app`] (accepted)
- `status`: not_started (at planning time, 2026-11-20; HEAD 869e659)
- `source`: `feature_list.json`

## Goal

Create the local persistence foundation: a SQLite file on the device (`expo-sqlite`), a versioned migration mechanism that creates/updates the schema at startup **before hiding the splash**, the v1 schema for Dilemma, Option, Decision, Assumption (with history) and Blind Review, and thin repositories to create, read and delete those five entities. The Sealed Reasoning and the recorded Actual Outcome are protected with triggers in the database itself. Everything is testable with `npm test` in Node, without a device.

## Decisions

- **On-device library**: `expo-sqlite` (SDK 58, included in Expo Go) with `npx expo install expo-sqlite`. File `antifragile.db` (constant `DATABASE_NAME`). No ORM.
- **`SqlDatabase` interface** (`src/db/types.ts`), the only gateway to SQL; no code outside `src/db/expoSqliteDatabase.ts` imports `expo-sqlite`:
  ```ts
  type SqlValue = string | number | null;
  interface RunResult { changes: number; lastInsertRowId: number }
  interface SqlDatabase {
    exec(sql: string): Promise<void>;                       // several statements, no parameters
    run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
    getFirst<T>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
    getAll<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
    close(): Promise<void>;
  }
  ```
  `withTransaction(db, fn)` (`src/db/transaction.ts`) is shared by both adapters: `exec('BEGIN IMMEDIATE')` → `fn()` → `COMMIT`, or `ROLLBACK` and rethrow.
- **Test adapter**: `node:sqlite` (`DatabaseSync`, built into Node ≥ 22.13, SQLite 3.51) in `src/db/testing/nodeSqliteDatabase.ts` (`createNodeSqliteDatabase(path = ':memory:')`). No new dependencies or native binaries. **Verified at planning time** (outside the repo): under the repo's `jest-expo` preset it opens the database, runs triggers with `RAISE(ABORT, …)` and reads `PRAGMA user_version`; `tsc --noEmit` and `eslint --max-warnings=0` accept `import { DatabaseSync } from 'node:sqlite'`. Node emits an `ExperimentalWarning` in the Jest output: accepted, it is not a failure. `better-sqlite3` (native compilation on Windows) and `sql.js` (WASM, extra dependency) are discarded; a mock would not test real SQL or triggers.
- **Screen Jest**: `jest.setup.ts` mocks `@/db/expoSqliteDatabase` so that `openExpoSqliteDatabase` returns `createNodeSqliteDatabase(':memory:')` (with `require` inside the factory). That way `app/_layout.tsx` runs the real migrations in the navigation tests.
- **Connection configuration** (`configureConnection(db)` in `src/db/connection.ts`, called by both adapters on open): `PRAGMA foreign_keys = ON;` and, only on device, `PRAGMA journal_mode = WAL;`.
- **Migrations**: `PRAGMA user_version` (no migrations table). `src/db/migrations.ts` exports `MIGRATIONS: readonly { version: number; sql: string }[]` (v1 = schema below). `runMigrations(db, migrations = MIGRATIONS): Promise<{ from: number; to: number }>`: validates that versions are contiguous from 1; reads `user_version`; if it is greater than the latest, throws `DatabaseVersionError` without touching anything (database from a future version); applies each pending migration **in its own transaction** together with `PRAGMA user_version = N` (it is transactional in SQLite): if one fails, it is rolled back and `user_version` stays at the last applied one. Idempotent: with an up-to-date database it runs nothing. Published migrations are never edited; changes go into a new version.
- **Startup**: `src/db/index.ts` exposes `initDatabase(): Promise<SqlDatabase>` (memoized: opens, configures and migrates only once) and `getDatabase(): SqlDatabase` (throws `DatabaseNotReadyError` if called before). `app/_layout.tsx` calls `initDatabase()` in parallel with fonts and the language preference; `ready = fontsReady && prefsLoaded && dbSettled`. In `__DEV__` it logs `console.info('[db] schema v<from> -> v<to>')` (never content). If `initDatabase` fails: the splash is hidden and `StartupErrorScreen` is shown (i18n text `startup.databaseError.title/body` in ES and EN, without retrying; the user restarts). It neither stays blank nor continues with the broken database.
- **Identifiers**: `INTEGER PRIMARY KEY AUTOINCREMENT` (no id reuse after deletion: future notifications store Decision ids). No UUID or `expo-crypto`.
- **Time**: `*_at` / `scheduled_for` columns as `INTEGER` (epoch ms) written by the repositories with `clock.now().getTime()`. **No** `DEFAULT CURRENT_TIMESTAMP`, `datetime()`, `strftime()`, `julianday()`, `unixepoch()` or `'now'` in the SQL; a test guards it.
- **Names**: tables/columns and TS in English `snake_case`/`camelCase`; stored enum codes are English except Taleb's proper names (`ventana`/`canica`). Booleans `INTEGER` with `CHECK (x IN (0,1))`.
- **Extracted Facts and Evaluation**: **no table in v1**. The Facts draft and the current Evaluation will be added by `facts-manual-form`/`evaluation-screen` as migration v2+, once their TS type exists (defined by `engine-reversibility-rule`). What gets sealed is copied to the Decision as JSON (`sealed_facts_json`, `sealed_evaluation_json`), so sealing does not depend on editable tables.
- **Validity, Review state and I_s**: derived; no columns are stored for them.
- **Language preference**: stays in AsyncStorage (`antifragile.languagePreference`); it is not migrated to SQLite. Dilemma content lives only in this local file.

## Schema v1

| Table | Columns (all `NOT NULL` unless noted) | Constraints and triggers |
| --- | --- | --- |
| `dilemma` | `id`, `text`, `archetype` (null), `language` `('es','en')`, `status` `('draft','evaluated','committed','discarded')`, `replaces_decision_id` (null, FK `decision` ON DELETE SET NULL), `created_at`, `updated_at` | Trigger: `status` does not leave `committed`/`discarded`; `text` does not change if `OLD.status = 'committed'`. |
| `option` | `id`, `dilemma_id` (FK CASCADE), `position`, `description`, `is_status_quo` (0/1), `hidden` (0/1), `created_at` | `UNIQUE(dilemma_id, position)`; partial unique index: one status quo Option per Dilemma. Trigger: no `UPDATE` if the Dilemma is `committed`. |
| `decision` | `id`, `dilemma_id` (UNIQUE, FK CASCADE), `chosen_option_id` (FK `option`, NO ACTION), `reversibility_class` `('ventana','canica')`, `success_criterion`, `initial_confidence` (integer 0–100), `l_max`, `pre_mortem` (null), `containment_plan` (null), `barbell_safe` (null), `barbell_bet` (null), `sealed_facts_json`, `sealed_evaluation_json`, `engine_version`, `committed_at`, `status` `('active','pending_review','reviewed','archived','reverted')`, `updated_at` | `CHECK`: if `ventana` → `pre_mortem` and `containment_plan` non-null and non-empty; `barbell_safe`/`barbell_bet` both null or both non-null. Trigger `BEFORE UPDATE OF <all except status, updated_at>` → `RAISE(ABORT, 'sealed_reasoning_immutable')`. |
| `assumption` | `id`, `decision_id` (FK CASCADE), `position`, `text`, `weight` `('key','secondary')`, `state` `('intact','weakened','broken')`, `created_at`, `updated_at` | `UNIQUE(decision_id, position)`. Trigger `BEFORE UPDATE OF decision_id, position, text, weight, created_at` → `RAISE(ABORT, 'sealed_reasoning_immutable')`. |
| `assumption_change` | `id`, `assumption_id` (FK CASCADE), `from_state`, `to_state` (same codes), `source` `('checkin','manual')`, `changed_at` | Insert-only: trigger that aborts any `UPDATE`. |
| `blind_review` | `id`, `decision_id` (UNIQUE, FK CASCADE), `scheduled_for`, `recorded_at` (null), `actual_outcome` (null), `fulfillment` (null, `('met','partial','not_met')`), `unforeseen_shocks_json` (null), `revealed_at` (null) | `CHECK`: `recorded_at`, `actual_outcome`, `fulfillment` all null or all non-null; `revealed_at IS NULL OR recorded_at IS NOT NULL`. Triggers: `scheduled_for` immutable; if `OLD.recorded_at IS NOT NULL`, `recorded_at`/`actual_outcome`/`fulfillment`/`unforeseen_shocks_json` do not change (`'actual_outcome_immutable'`); if `OLD.revealed_at IS NOT NULL`, `revealed_at` does not change. |

Indexes besides the implicit ones: `option(dilemma_id)`, `assumption(decision_id)`, `assumption_change(assumption_id)`, `decision(status)`, `blind_review(scheduled_for)`. `DELETE` always allowed (the user can delete; cascade to children). Count rules (2–4 Assumptions, ≥ 1 Key) belong to the commitment gate, not the database.

## Non-Goals

- Screens, capture/commitment/check-in/review flows, notifications.
- State update operations (Dilemma, Decision lifecycle, Assumption, Review recording/reveal): their features add them. This feature's repositories only create, read, list by parent and delete.
- Extracted Facts and Evaluation tables (see Decisions), Heuristic Engine, I_s computation.
- `delete-all-data`, JSON export, encryption, backup, sync.
- Moving the language preference to SQLite. On-device E2E (there is no E2E harness).

## Job Story

When I record Dilemmas and Decisions in AntifragileAI,
I want them to still be there when I close and reopen the app, without an account or server,
so I can review them blind after 30 days with my reasoning intact.

## Users And Permissions

- Single anonymous device user. No roles. Data does not leave the device.

## Acceptance Scenarios

### Scenario 1: Migration from an empty database
Given a new database (`user_version = 0`)
When `runMigrations` runs
Then it returns `{ from: 0, to: 1 }`, `user_version = 1` and `sqlite_master` contains the 6 tables, the indexes and the triggers of schema v1.

### Scenario 2: Idempotence and future version
Given a database already at v1 with data → `runMigrations` returns `{ from: 1, to: 1 }` and the data remains.
Given `user_version = 99` → throws `DatabaseVersionError` and does not modify the database.
Given a list of test migrations whose v2 has invalid SQL → throws, `user_version` stays at 1 and no partial v2 object remains.
Given a list with non-contiguous versions (1, 3) → throws before applying anything.

### Scenario 3: Repositories
Given a fixed clock and the migrated database
When I create a Dilemma with two Options (one status quo), a Decision, three Assumptions and its Blind Review
Then each `get…`/`list…` returns the same values (camelCase, `boolean` booleans, dates in ms from the fixed clock, parsed JSON)
And deleting the Dilemma removes in cascade its Options, Decision, Assumptions, changes and Review; deleting a Decision removes its Assumptions and Review.

### Scenario 4: Integrity
Then inserting an Option with a non-existent `dilemma_id` fails (FKs enabled); a second status quo Option in the same Dilemma fails; a `ventana` Decision without a Pre-mortem fails; `initial_confidence = 101` fails.

### Scenario 5: Sealed Reasoning immutable in the database
Given a committed Decision
When raw SQL `UPDATE decision SET pre_mortem = 'x'` runs (or `initial_confidence`, `sealed_evaluation_json`, `success_criterion`, …)
Then it fails with `sealed_reasoning_immutable` and the value does not change
And `UPDATE decision SET status = 'reverted', updated_at = ?` works
And `UPDATE assumption SET text = …` fails, `SET state = 'broken'` works; `UPDATE assumption_change` fails
And in `blind_review`: setting `revealed_at` without `recorded_at` fails; after recording, changing `actual_outcome` or `fulfillment` fails; recording with all three fields at once works. The repositories expose no function that edits these fields.

### Scenario 6: Persistence across opens
Given a database in a temporary file (`os.tmpdir()`) with a Dilemma created
When it is closed, reopened with `createNodeSqliteDatabase(path)` and migrated
Then `runMigrations` returns `{ from: 1, to: 1 }` and the Dilemma reads the same. The file is deleted in `afterEach`.

### Scenario 7: Startup
Given the app starts (`renderRouter` test with the mocked adapter)
Then the first screen appears only after `initDatabase()` and the existing navigation/language tests stay green.
Given `openExpoSqliteDatabase` rejects → the `startup.databaseError.title` text is shown in ES (and EN with English language), not the tabs.

## Repository Research

### Files Inspected
- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`, `CONTEXT.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md`, `docs/specs/i18n-es-en.md`.
- `app/_layout.tsx` — splash gated by fonts + preference; the database is added here.
- `src/lib/clock.ts` — `Clock`, `createFixedClock`, `DAY_MS`.
- `jest.setup.ts`, `package.json` (jest-expo, `setupFiles`), `tsconfig.json` (`@/*`, `types: ["jest"]`), `eslint.config.js`, `init.sh`.
- `node_modules/jest-expo/src/preset/withTypescriptMapping.js` — maps `@/*` in Jest, so `jest.mock('@/db/…')` resolves.
- `npm view expo-sqlite@58` — 58.0.x exists for the SDK. Local Node: v22.23.1.

### Existing Patterns To Follow
- `app/` only routes; code and tests in `src/` with the `@/` alias. Tests in `src/**/__tests__/` (do not put helpers there: Jest would treat them as tests; that is why the adapter goes in `src/db/testing/`).
- Dependencies with `npx expo install`. Time only via `Clock`. UI text only via `t()` with a key in `es.ts` and `en.ts`; the `no-hardcoded-ui-strings` and `no-hardcoded-colors` guards scan `src/` (avoid `title:`/`label:` literals with text in `src/db/` code).

### Current Gaps
- There is no `expo-sqlite`, no `src/db/`, no domain types. There is no E2E harness.

## Technical Approach

`src/db/` is the persistence layer; it does not import React. Repositories as factories `create<X>Repository(db: SqlDatabase, clock: Clock)` with functions `create`, `getById`, `listBy<Parent>` and `delete`; inputs and outputs are types from `src/db/records.ts` (`DilemmaRecord`, `NewDilemma`, …) with numeric `id`/dates and `boolean` booleans. Row ↔ record mapping inside each repository; JSON with `JSON.stringify`/`JSON.parse` (the JSON content is opaque to this layer). `createDecision` receives the Decision and inserts it; inserting Decision + Assumptions + Review atomically will be orchestrated by `commit-canica-decision` with `withTransaction`. All statements with `?` parameters, never value interpolation.

## Expected File Changes

- `package.json`, `package-lock.json` — modify; `expo-sqlite` via `npx expo install`; `"engines": { "node": ">=22.13" }` (requirement of `node:sqlite`).
- `app.json` — modify only if `expo install` adds the plugin.
- `src/db/{types.ts,connection.ts,transaction.ts,migrations.ts,expoSqliteDatabase.ts,index.ts,records.ts,errors.ts}` — create.
- `src/db/{dilemmaRepository,optionRepository,decisionRepository,assumptionRepository,blindReviewRepository}.ts` — create (`assumptionRepository` also reads `assumption_change` per Assumption; it does not write changes).
- `src/db/testing/nodeSqliteDatabase.ts` — create.
- `src/db/__tests__/{migrations.test.ts,repositories.test.ts,sealed-immutability.test.ts,persistence.test.ts,no-db-time-defaults.test.ts}` — create.
- `jest.setup.ts` — modify (mock of `@/db/expoSqliteDatabase`).
- `app/_layout.tsx` — modify (splash gate + error screen).
- `src/components/StartupErrorScreen.tsx` — create; `src/i18n/locales/{es,en}.ts` — modify (`startup.databaseError.{title,body}`).
- `src/__tests__/startup-database.test.tsx` — create (scenario 7).

## Visual Design Impact

- UI: only `StartupErrorScreen` (failure state). Source `DESIGN.md`: `background` background, `headlineSm`/`bodyLg` in `onSurface`/`onSurfaceVariant`, margin 16, no coral, no new artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/db/` section (`SqlDatabase` interface, adapters, `user_version` migrations, `initDatabase` in the splash gate, mock in `jest.setup.ts`, `antifragile.db` file as the only entity store).
- `CONSTRAINTS.md`: update — MUST NOT import `expo-sqlite` outside `src/db/expoSqliteDatabase.ts`; MUST NOT edit a published migration (add a new version); MUST NOT use SQLite time defaults (dates from `Clock`); MUST use `?` parameters; MUST NOT relax the sealing triggers without changing `docs/domain-model.md`.
- `AGENTS.md`: not needed — workflow unchanged.
- `docs/risks-and-open-questions.md`: update — in Decided: SQLite with `user_version`, autoincrement ids, Facts/Evaluation deferred to v2+ with sealing by JSON in the Decision.

## Implementation Plan

1. `npx expo install expo-sqlite`; `npx expo-doctor`.
2. Interface, `connection.ts`, `transaction.ts`, `node:sqlite` adapter (TDD with a minimal test).
3. `migrations.ts` + `migrations.test.ts` (scenarios 1–2) and time-defaults guard.
4. `records.ts` + five repositories + tests (scenarios 3–4, 6).
5. Triggers/CHECK + `sealed-immutability.test.ts` (scenario 5).
6. Expo adapter, `index.ts`, mock in `jest.setup.ts`, gate in `app/_layout.tsx`, `StartupErrorScreen` + i18n keys + test (scenario 7).
7. Durable documentation, `./init.sh`, emulator test, evidence.

## Verification Plan

- `./init.sh` (typecheck, lint, test) exit 0; the 90 previous tests keep passing.
- Negative guard 1: temporarily add `DEFAULT CURRENT_TIMESTAMP` to a v1 column → `no-db-time-defaults.test.ts` fails citing the migration; revert.
- Negative guard 2: temporarily comment out the `decision` trigger → `sealed-immutability.test.ts` fails; revert.
- `npx expo-doctor` without new problems.
- Manual on Android emulator with Expo Go (`npx expo start`): the first start shows `[db] schema v0 -> v1` in Metro and the app reaches the tabs; force close and reopen → `[db] schema v1 -> v1`, no errors. Entity persistence on device is not observable without UI yet; it is covered by `persistence.test.ts` (same SQL) and will be verified end to end with `dilemma-draft-capture`.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), names of the new tests, result of the two negative guards, `expo-doctor` output, `[db]` log lines from the two emulator starts. Record in `feature_list.json` (`evidence`) and `PROGRESS.md`.

## Validator Checklist

- [ ] Only `src/db/expoSqliteDatabase.ts` imports `expo-sqlite`; tests use real `node:sqlite`, not an SQL mock.
- [ ] Migration v1 applied in a transaction with `user_version`; idempotent; future version and partial failure covered.
- [ ] No time defaults in SQL; repositories use `Clock`.
- [ ] Schema triggers and CHECKs present and tested with raw SQL; repositories without editing of sealed fields.
- [ ] Splash waits for the database; failure shows the i18n ES/EN `StartupErrorScreen`.
- [ ] No screens or operations from later features; no Facts/Evaluation tables.
- [ ] Durable docs updated; evidence recorded; `./init.sh` green.
