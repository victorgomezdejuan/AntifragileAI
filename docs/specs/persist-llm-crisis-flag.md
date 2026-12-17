# Feature Implementation Spec: A crisis signal detected by the LLM survives an app restart

## Source Feature

- `id`: persist-llm-crisis-flag
- `area`: safety
- `depends_on`: crisis-signal-interruption (`accepted`), llm-facts-prefill (`accepted`)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (notes: phase 2, closed-beta gate; closes open item D4 of `crisis-signal-interruption`). Human decision already recorded in `PROGRESS.md` ("Product and legal"): **persist it in a migration** (planned as v4, now the next free version, **v6**).

## Goal

Today `requestPrefill` records the LLM's `crisisSignal: true` only in a module-level `Map` (`src/safety/llmCrisisFlags.ts`), so after restarting the app a Dilemma flagged only by the LLM (no local pattern) can be evaluated by answering the Facts form by hand. This feature moves the flag into `antifragile.db` (schema v6, table `llm_crisis_flag`) so that, across restarts, `confirmFacts` and both commitment paths refuse the flagged content with `CrisisSignalError('llm')` (the existing UI then shows `/help-resources`), and a new "Pedir análisis" / "Request analysis" on the same flagged content does not send it to the proxy again. The in-memory store is removed.

## Non-Goals

- No new UI, screen, copy or i18n key: the existing `CrisisSignalError` / `crisis_signal` handling in `FactsForm` and `CommitCanicaScreen` already navigates to `/help-resources`.
- No proactive redirect when merely opening the Facts form or the Evaluation of a flagged Dilemma (the block applies on the actions that analyse, evaluate or commit).
- No change to local pattern detection (`hasCrisisSignal`), to the patterns, to Help resources, or to the proxy/extraction contract.
- No carrying the flag over to a Dilemma created by `reopenDecision` (new id, from a `committed` Dilemma that could not have been flagged-and-evaluated) and no change to the Draft editor save path.
- No storing of text, categories or LLM output: only the existing 53-bit fingerprint hash.
- No change to sealing triggers or any published migration (v1–v5).

## Job Story

When the analysis of my Dilemma detected a crisis signal and I closed and reopened the app,
I want the app to keep offering me help instead of letting me evaluate or commit that same Dilemma by filling in the form by hand,
so the safety interruption cannot be bypassed by a restart.

## Users And Permissions

- Single local user, no accounts. The flag is device-local data in `antifragile.db`; it never leaves the device and is deleted with "Borrar todos mis datos" / "Delete all my data".

## Decisions

- **D1 Storage = new table, schema v6** (append-only set of fingerprints per Dilemma):
  ```sql
  CREATE TABLE llm_crisis_flag (
    dilemma_id INTEGER NOT NULL REFERENCES dilemma (id) ON DELETE CASCADE,
    fingerprint TEXT NOT NULL CHECK (length(fingerprint) BETWEEN 1 AND 32),
    PRIMARY KEY (dilemma_id, fingerprint)
  ) WITHOUT ROWID;
  ```
  Chosen over a `dilemma` column so `DilemmaRecord`/`SELECT *` consumers and the dilemma triggers stay untouched, and so a Dilemma keeps **every** flagged fingerprint (in memory, a new flag replaced the previous one: flag A, edit to B, flag B, edit back to A released A; now A stays blocked). No timestamp column (not needed; `requestPrefill` has no Clock; `no-db-time-defaults` stays green). Cascade deletes it with its Dilemma (`deleteDiscarded`, `deleteCommittedByDecision`, `delete`); `wipeDatabase` deletes it with the file.
- **D2 Repository** `src/db/llmCrisisFlagRepository.ts`, `createLlmCrisisFlagRepository(db)` (no Clock):
  - `flag(dilemmaId, fingerprint): Promise<boolean>` — `INSERT OR IGNORE INTO llm_crisis_flag (dilemma_id, fingerprint) SELECT id, ? FROM dilemma WHERE id = ?` (no FK error if the Dilemma was deleted meanwhile; idempotent; any status, so the race "confirmed by hand while the extraction was in flight" still blocks the commit).
  - `isFlagged(dilemmaId, fingerprint): Promise<boolean>` — `SELECT 1 ... LIMIT 1`.
  - Parameters only (`?`), never interpolated. No `clear`/`delete` method (D5).
- **D3 Write point** (only one): `requestPrefill`, when `outcome.result.crisisSignal` is `true`, calls `flag(dilemmaId, crisisFingerprint(content))` and returns `{ ok: false, code: 'crisis_signal' }`. The write is wrapped in `try/catch`: if it fails, it still returns `crisis_signal` (never throws, never logs content).
- **D4 Read points** (all through one intake helper `isLlmCrisisFlagged(db, form)` in `src/intake/facts.ts`, exported from `@/intake`, computing `crisisFingerprint(dilemmaContentTexts(form))` so the content order is the same everywhere):
  - `confirmFacts`: replaces the in-memory check, same position (after the local check, before `evaluate()` and the transaction) → `CrisisSignalError('llm')`, nothing written.
  - `requestPrefill`: after the local check and **before** the gateway → `{ ok: false, code: 'crisis_signal' }` without calling `extract` (flagged content is not re-sent to the proxy).
  - `commitCanicaDecision` and `commitVentanaDecision`: after `loadCommittable` and the class check, before `commitTextsHaveCrisisSignal` → `CrisisSignalError('llm')`, nothing written. `src/decision` loads the content with `loadFactsForm` (works for `evaluated`). `loadCommitForm` is unchanged (the screen opens; committing is refused).
- **D5 Release**: as today, only by content: editing the text or the Options changes the fingerprint (no row is deleted). Rows are removed only by cascade or by `wipeDatabase`.
- **D6 `src/safety`** keeps only the pure `crisisFingerprint` (move it to `src/safety/fingerprint.ts`, delete `llmCrisisFlags.ts`); `flagLlmCrisis`, `isLlmCrisisFlagged` (safety version) and `clearLlmCrisisFlags` are removed from `@/safety`. `src/safety` still does not import `@/db`; the boundary test additionally forbids `new Map(` / `new Set(` in `src/safety` sources (no module-level session store comes back).
- **D7 `deleteAllData`**: the in-memory step disappears (the flag is in the database file deleted by step 1). Its doc comment and test are updated; `CONSTRAINTS.md`'s "every new store in deleteAllData" rule is satisfied by the file wipe and proven by test.

## Acceptance Scenarios

### Scenario 1: flag survives restart (ES)
Given a Draft "¿Dejo la consultora…?" with one Option and a fake proxy returning `crisisSignal: true`
When the user taps "Pedir análisis", the app restarts (router unmounted, DB handle closed, reopened on the same file and migrated) and the user answers every Fact by hand and taps "Confirmar Hechos"
Then `/help-resources` is shown, the Dilemma stays `draft` with `facts_confirmed_at NULL` and `option_facts` is empty.

### Scenario 2: same in EN
Same as Scenario 1 with the UI in English ("Request analysis", "Confirm Facts").

### Scenario 3: no re-send after restart
Given a flagged Draft after a restart
When the user taps "Pedir análisis" again
Then the gateway is not called and `/help-resources` is shown.

### Scenario 4: editing releases
Given a flagged Draft
When the user edits the text (fingerprint changes) and confirms the Facts with no local signal
Then the Dilemma is evaluated normally; editing back to the exact flagged content blocks again (D1).

### Scenario 5: commitment refuses a flagged evaluated Dilemma
Given an `evaluated` Dilemma (Canica and Ventana cases) with a `llm_crisis_flag` row for its current content (race of D2)
When `commitCanicaDecision` / `commitVentanaDecision` is called with otherwise valid input
Then `CrisisSignalError('llm')` is thrown, no Decision/Assumption/Blind Review is created, the Dilemma stays `evaluated`; in the UI, committing shows `/help-resources`.

### Scenario 6: delete all data
Given flagged Dilemmas
When `deleteAllData()` runs
Then the new database has no rows in any table (incl. `llm_crisis_flag`) and `user_version` is 6.

### Scenario 7: migration
Given a v5 database with data
When migrations run
Then it reaches v6 with an empty `llm_crisis_flag`, existing rows unchanged; an empty database migrates to v6 directly.

## Repository Research

### Files Inspected

- `src/safety/llmCrisisFlags.ts`, `src/safety/index.ts`, `src/safety/__tests__/{llmCrisisFlags,safety-boundaries}.test.ts` — in-memory `Map`, fingerprint (cyrb53 over `normalizeForDetection`), boundary rules (no `@/db`).
- `src/intake/prefill.ts` (`requestPrefill`: local check → gateway → flag), `src/intake/facts.ts` (`loadFactsForm`, `dilemmaContentTexts`, `confirmFacts` crisis gate), `src/intake/components/FactsForm.tsx` (already handles `CrisisSignalError` and `crisis_signal`).
- `src/decision/commit.ts` (`loadCommittable`, both commit paths, `commitTextsHaveCrisisSignal`), `src/decision/components/CommitCanicaScreen.tsx` (already handles `CrisisSignalError`).
- `src/db/migrations.ts` (v1–v5, `MIGRATIONS`), `src/db/dilemmaRepository.ts`, `src/db/index.ts` (`wipeDatabase`, `resetDatabaseForTests`), `src/db/testing/nodeSqliteDatabase.ts`, `jest.setup.ts` (mocks `openExpoSqliteDatabase` to `:memory:`).
- `src/privacy/deleteAllData.ts` and its test (D4 in-memory test, `nonEmptyTables`, `user_version: 5`).
- Tests: `src/db/__tests__/{migrations,persistence,wipe-database}.test.ts`, `src/__tests__/{crisis-interruption,startup-database}.test.tsx`, `src/intake/__tests__/{facts,prefill}.test.ts`, `src/decision/__tests__/commit*.test.ts`.
- Docs: `CONSTRAINTS.md` (crisis gate rule, migrations rule, deleteAllData rules), `ARCHITECTURE.md` (status line, `src/safety` dependency line and module section, data inventory, deletion), `docs/specs/crisis-signal-interruption.md` (D3/D4), `docs/risks-and-open-questions.md` (D4 row), `docs/domain-model.md` (Crisis signal edge case), `docs/architecture/modules.md` (`src/safety`, `src/privacy`, `src/intake`).

### Existing Patterns To Follow

- New migration = new `const V6` + `{ version: 6, sql: V6 }`; migration tests per version (empty → vN, vN-1 with data → vN, CHECK/cascade).
- Repository per table in `src/db`, exported from `src/db/index.ts`; guards in the SQL itself.
- File-backed restart: `persistence.test.ts` (`fs.mkdtempSync` + `createNodeSqliteDatabase(file)`); in flow tests, `jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(file))` + `resetDatabaseForTests()`.

### Current Gaps

- No persisted flag; several tests hardcode v5 (`to: 5`, `user_version: 5`, `toBe(5)`) and must move to 6.

## Technical Approach

Add V6 and the repository (D1, D2); replace the safety in-memory API by a pure fingerprint module (D6); add `isLlmCrisisFlagged(db, form)` in intake and wire the three read points and the write point (D3, D4); drop the in-memory step from `deleteAllData` (D7); update tests and docs. Order inside `confirmFacts` and the commit paths stays "before `evaluate()`/validation and before opening any transaction".

## Expected File Changes

- `src/db/migrations.ts` — modify: add `V6` + entry (never edit V1–V5).
- `src/db/llmCrisisFlagRepository.ts` — create; `src/db/index.ts` — export it.
- `src/safety/fingerprint.ts` — create (moved `crisisFingerprint` + `hash53`); `src/safety/llmCrisisFlags.ts` — delete; `src/safety/index.ts` — exports.
- `src/intake/facts.ts` — `isLlmCrisisFlagged(db, form)`, `confirmFacts` uses it; `src/intake/prefill.ts` — pre-gateway check + persisted write; `src/intake/index.ts` — export.
- `src/decision/commit.ts` — LLM-flag gate in both commit paths.
- `src/privacy/deleteAllData.ts` — remove in-memory step and update comment.
- Tests: `src/db/__tests__/migrations.test.ts`, `persistence.test.ts`, `repositories.test.ts` (repository), `src/safety/__tests__/llmCrisisFlags.test.ts` → `fingerprint.test.ts`, `safety-boundaries.test.ts`, `src/intake/__tests__/{facts,prefill}.test.ts`, `src/decision/__tests__/{commit,commit-ventana}.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/db/__tests__/wipe-database.test.ts` and `src/__tests__/startup-database.test.tsx` (v6 if asserted), `src/__tests__/crisis-interruption.test.tsx` (drop `clearLlmCrisisFlags`), new `src/__tests__/llm-crisis-flag-restart.test.tsx`.

## Visual Design Impact

- UI involved: no new UI. Existing `/help-resources` screen reused; `DESIGN.md` unchanged.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — schema v6 in status line; `src/safety` line/section ("in-memory LLM flag" → fingerprint only; flag persisted by `src/db`, read/written by `src/intake`, read by `src/decision`); data inventory (v6 `llm_crisis_flag`); deletion paragraph (no in-memory step).
- `CONSTRAINTS.md`: update the crisis gate rule — `isLlmCrisisFlagged(db, form)` (persisted, v6) in `confirmFacts`, before the gateway in `requestPrefill`, and in both commit paths; `llm_crisis_flag` is written **only** by `requestPrefill` on `crisisSignal: true` and stores only the fingerprint hash; `src/safety` **MUST NOT** keep module-level session state.
- `AGENTS.md`: not needed (no workflow change).
- Other: `docs/risks-and-open-questions.md` (close the D4 row, note residual: a failed flag write degrades to the previous behaviour); `docs/specs/crisis-signal-interruption.md` (D4 → superseded by this spec, one line); `docs/domain-model.md` (Crisis signal: flag persisted per Dilemma content); `docs/architecture/modules.md` (`src/safety`, `src/intake`, `src/privacy`, `src/db` sections); `PROGRESS.md` (close the "Product and legal" item, migrations now v6).

## Product Rules Impact

- Heuristic Engine deterministic; LLM never classifies: applies — the LLM's flag only blocks; the Engine is untouched (`purity.test.ts` green).
- Ventana gate (Pre-mortem, Containment, bounded L_max): applies indirectly — new gate runs before validation and seals nothing; existing `commit-ventana` tests stay green.
- Sealed Reasoning immutable/hidden: n.a. (no write to sealed tables; triggers unchanged; `sealed-immutability.test.ts` green).
- No invented probabilities: n.a.
- Dilemma content stays on device; proxy logs nothing: applies — only a hash is stored, locally; flagged content is no longer re-sent (Scenario 3, prefill test asserts the gateway is not called).
- Crisis signals interrupt and show help: **applies (core)** — Scenarios 1–5; guarded by the new restart flow test and service tests.
- i18n ES/EN: applies with no new keys; flow test runs ES and EN.
- `CONSTRAINTS.md` rules touched: migrations never edited/contiguous; SQL parameters only; crisis gate rule (updated); `src/safety` boundaries; every new local store covered by `deleteAllData` and its test; `wipeDatabase` (no row-by-row delete); `no-db-time-defaults` (no `DEFAULT` time column added).

## Implementation Plan / Tasks

- [ ] 1. V6 migration + `llmCrisisFlagRepository` + exports; migration and repository tests; bump v5 assertions to v6.
- [ ] 2. Move `crisisFingerprint` to `src/safety/fingerprint.ts`; delete the in-memory module; update safety exports, tests and boundary guard (`new Map(`/`new Set(`).
- [ ] 3. `isLlmCrisisFlagged(db, form)` in intake; wire `confirmFacts` and `requestPrefill` (pre-gateway check, persisted write with try/catch).
- [ ] 4. Gate both commit paths in `src/decision/commit.ts`.
- [ ] 5. `deleteAllData` cleanup and test; fix remaining compile errors (`clearLlmCrisisFlags` references in tests).
- [ ] 6. New flow test `src/__tests__/llm-crisis-flag-restart.test.tsx` (ES + EN, real file restart).
- [ ] 7. Docs (section above), `./init.sh`, negative checks, emulator smoke, evidence.

## Verification Plan

- Unit/service:
  - `migrations.test.ts`: empty → v6 (`LATEST` 6, table/columns/PK, no index/trigger change otherwise); v5 with data → v6 untouched; CHECK on fingerprint length, PK dedup, FK cascade on Dilemma delete.
  - `repositories.test.ts`: `flag` idempotent, ignores a missing Dilemma (returns `false`, no throw), `isFlagged` per Dilemma and fingerprint, multiple fingerprints kept.
  - `prefill.test.ts`: `crisisSignal: true` writes one row; a second request on the same content returns `crisis_signal` **without calling** the gateway; a flag write failure still returns `crisis_signal`.
  - `facts.test.ts`: **restart** — flag through `requestPrefill` on a file DB, close, reopen a new handle on the same file inside `jest.isolateModulesAsync` (fresh module registry), `confirmFacts` throws `CrisisSignalError('llm')` and writes nothing; edited content is accepted; flagged A → B → A blocks again.
  - `commit.test.ts` / `commit-ventana.test.ts`: flagged evaluated Dilemma → `CrisisSignalError('llm')`, no rows in `decision`/`assumption`/`blind_review`, status `evaluated`.
  - `deleteAllData.test.ts`: flagged rows → after `deleteAllData()` `nonEmptyTables` is `[]`, `user_version` 6.
  - `safety-boundaries.test.ts`: forbids `new Map(` / `new Set(` and still `@/db`.
- Flow: `src/__tests__/llm-crisis-flag-restart.test.tsx` (renderRouter over `./app`, temp file DB via `openExpoSqliteDatabase` mock, fake gateway, `fetch` rejected): Scenarios 1 and 3 in ES, Scenario 2 in EN; restart = unmount + close handle + `resetDatabaseForTests()` + render again. Scenario 5 UI: seed an evaluated Dilemma + flag row, open `/commit/[id]`, commit → `/help-resources`, no Decision.
- Standard gate: `./init.sh` (feature list check + typecheck + lint + tests).
- Device smoke (Android emulator + Expo Go, `npx expo start --go --android`): only if a crisis-returning proxy is reachable; otherwise document that the LLM path cannot be triggered on device (no deployed proxy) and rely on the flow test. If possible: flag a Draft, force-stop the app, reopen, answer Facts, confirm → Help resources; ES and EN screenshots in `docs/evidence/persist-llm-crisis-flag/`. iOS not verified.

### Negative Checks

1. Remove the `isLlmCrisisFlagged` check from `confirmFacts` → restart service test and flow Scenarios 1/2 fail.
2. Skip the `flag(...)` write in `requestPrefill` (return `crisis_signal` only) → prefill row test, restart tests fail.
3. Remove the pre-gateway check in `requestPrefill` → "gateway not called" tests (unit + flow Scenario 3) fail.
4. Remove the gate from `commitVentanaDecision` (and separately Canica) → commit tests fail.
5. Reintroduce a module-level `new Map()` in `src/safety` → `safety-boundaries.test.ts` fails.
6. Drop `ON DELETE CASCADE` from V6 → migration cascade test fails (revert before anything else runs).
Record the number of failing tests for each; tree identical after reverting (`git diff` clean against the implementation).

## Evidence To Capture

- `./init.sh` summary (suites/tests); names of new/changed tests; negative check results; emulator screenshots or the documented blocker; `docs/evidence/persist-llm-crisis-flag/evidence.md` on acceptance; `PROGRESS.md` session entry.

## Validator Checklist

- [ ] V6 is new and contiguous; V1–V5 byte-identical; v5→v6 tested with data.
- [ ] Only `requestPrefill` writes `llm_crisis_flag`; only a fingerprint hash is stored; no content logged.
- [ ] `confirmFacts`, `requestPrefill` (before gateway) and both commit paths read the persisted flag before any write/network.
- [ ] Restart is proven with a new DB handle on the same file **and** a fresh module registry; ES and EN flow.
- [ ] `src/safety` has no session state and no `@/db` import; `deleteAllData` test covers the table.
- [ ] Negative checks fail as described; guard tests not relaxed; docs updated as listed.
- [ ] No UI/i18n changes, no scope creep.

## Open Questions

- Q1 (human, low): should opening the Facts form of a flagged Dilemma redirect straight to `/help-resources` (instead of only on confirm/analyse/commit)? Planned: no (non-goal), to avoid trapping the user out of editing the text.
- Q2 (human, low): rows are never cleared except with the Dilemma; a user whose flag was a false positive must edit the content. Acceptable for the beta (matches today's behaviour within a session).
