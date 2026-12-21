# Feature Implementation Spec: The user can export all their data as a local file

## Source Feature

- `id`: local-data-export
- `area`: privacy
- `depends_on`: [`delete-all-data`, `blind-review-reveal`] (both `accepted`; checked with `node scripts/features.mjs show local-data-export`, HEAD 09ee298)
- `status`: not_started (at planning time, 2026-12-21)
- `source`: `feature_list.json`. Required verification: (1) decision recorded on whether the Sealed Reasoning of unrevealed Reviews is included; (2) versioned export schema with tests covering every table and AsyncStorage key in `deleteAllData`; (3) device check of the share sheet in ES and EN, no network call (test); (4) `./init.sh` passes.
- Selection note: on 2026-12-21 the user chose this feature, skipping the earlier ready features `device-verification-pass`, `llm-proxy-deployment`, `help-resources-review`, `crisis-patterns-review` and `privacy-policy-disclaimer` because they need human steps (EAS/iOS device, cloud account and secrets, expert/legal reviews). Branch `feature/local-data-export`.

## Goal

Settings offers "Exportar mis datos" / "Export my data". A confirmation screen explains what the file contains, that it is plain readable text, that the app does not upload it anywhere, and that the sealed reasoning of Decisions not yet revealed is withheld. Pressing "Exportar" builds a versioned JSON document with all Dilemmas, Options, Facts, Decisions, Assumptions, Blind Reviews and logs (plus the user's preferences), writes it to a file in the app cache and opens the system share sheet. No network is used by the app; where the file goes afterwards is the user's explicit choice in the share sheet.

## Decisions (non-interactive planning session; flagged items need human review in the PR)

- **D1. Unrevealed Sealed Reasoning is withheld (FLAG: human review).** For every Decision whose Blind Review has `revealed_at IS NULL` (or has no Blind Review row) the export omits: the `decision` sealed columns (`success_criterion`, `initial_confidence`, `l_max`, `pre_mortem`, `containment_plan`, `barbell_safe`, `barbell_bet`, `experiment_learning`, `experiment_cost_cap`, `experiment_stop_rule`, `sealed_facts_json`, `sealed_evaluation_json`, `engine_version`), all `option_facts` rows of its Dilemma (they are the sealed Facts, incl. `l_max_text`) and the `reevaluation.justification` of its rows (never shown, `CONSTRAINTS.md`). The row carries `"sealedReasoning": "withheld_until_reveal"`; the document header carries `withheldDecisionCount`. Threshold is the reveal, not the recording (stricter than "Actual Outcome recorded", same as every pre-reveal DTO). Reason: the file is opened by the user, so including it would break the blindness that the Overconfidence Index depends on. Cost: the export is not a full backup for in-progress Decisions; a device loss loses their sealed reasoning. Discarded: (a) include everything (breaks blindness); (b) obfuscate (base64/opaque encoding: still readable, false sense of protection); (c) an opt-in switch "include sealed reasoning (you will see it)" — reasonable follow-up if the owner prefers backup completeness, not in this slice.
- **D2. Assumptions and their logs are exported for every Decision (FLAG: human review).** `assumption` (text, weight, state), `assumption_change` and `checkin` are already visible before the reveal through `CheckinView`; withholding them would make the logs meaningless. The Success Criterion, though shown in the recording form (D1 of `blind-review-record`), is withheld with the other sealed columns (simpler single rule).
- **D3. Raw rows per table with explicit column allowlists, versioned.** `EXPORT_FORMAT_VERSION = 1`. Document: `{ format: 'antifragileai-export', formatVersion: 1, dbSchemaVersion: <PRAGMA user_version>, exportedAt: <Clock ISO>, withheldDecisionCount, settings: {...}, tables: { dilemma: [...], option: [...], option_facts: [...], decision: [...], assumption: [...], assumption_change: [...], blind_review: [...], checkin: [...], reevaluation: [...], process_reflection: [...] } }`. Rows keep DB column names and raw values (epoch ms, `*_json` columns as stored strings): lossless and trivially mapped to the schema version. Each table has an explicit classification in `src/db/exportRepository.ts`: exported columns, sealed columns (D1) and excluded columns; a test compares it against `PRAGMA table_info` of every table in `sqlite_master`, so a future migration fails the gate until its columns are classified and `EXPORT_FORMAT_VERSION` is reviewed. `SELECT *` is not used. Reads run inside one `withTransaction` for a consistent snapshot.
- **D4. Excluded stores.** Tables `evaluation_explanation` (derived LLM text cache, not user data; may paraphrase the unrevealed Evaluation) and `llm_crisis_flag` (content hashes for the safety gate) are excluded. AsyncStorage: exported raw (`string | null`) `antifragile.languagePreference`, `antifragile.disclaimerAcceptance`, `antifragile.betaEventsConsent`; excluded `antifragile.installationToken` and `antifragile.betaEventsId` (technical pseudonymous identifiers; putting them in a shareable file would let it be linked to proxy/beta traffic). A text guard test lists every `'antifragile.` key literal in `src/` production code and requires each to be in exactly one of the two lists.
- **D5. New dependencies `expo-sharing` and `expo-file-system` via `npx expo install` (justified).** React Native's `Share.share` cannot share a file on Android (only `message` text; large text also risks the Binder size limit). `expo-sharing` opens the system share sheet for a file URI (FileProvider handled; included in Expo Go). `expo-file-system` is already present transitively through `expo` (58.0.18) but must be a direct dependency to be imported. Both are imported only by the adapter `src/privacy/expoExportSink.ts`. No other dependency.
- **D6. Temporary file lifecycle (FLAG: human review).** File `Paths.cache/antifragile-export/antifragileai-export-<YYYY-MM-DD>.json` (UTC date from the Clock; no user content in the name). The directory is emptied before each export and by `deleteAllData` (new step `exports`, right after `database`). It is **not** deleted right after `shareAsync` resolves, because Android receivers (Drive, mail) may read the content URI after the chooser returns. Residual: the last export stays in the app's private cache until the next export, Delete all my data or an OS cache purge.
- **D7. Dedicated confirmation screen `/export-data`**, mirroring `/delete-data`: intro, what is included, plain-text warning, withheld note (only when `withheldDecisionCount > 0`), `PrimaryButton` "Exportar" (not coral: exporting is not irreversible) and `GhostButton` "Cancelar". States `idle | exporting | error`; after the share sheet returns the screen shows a neutral "Listo" status line and stays (it cannot know whether the user saved the file). Errors: `ExportDataError` with `code: 'share_unavailable' | 'export_failed'`, no content.
- **D8. No telemetry, no LLM, no crisis gate.** Exporting emits no beta event (adding one requires changing `CONSTRAINTS.md` first) and analyses no text.

## Non-Goals

- Importing/restoring an export, merging, or any backup restore flow (future feature; record as follow-up).
- Encrypted or password-protected exports, cloud backup, sync, automatic/scheduled exports.
- CSV/PDF or human-readable report formats; partial/selective exports.
- An opt-in to include unrevealed sealed reasoning (D1 (c), follow-up).
- Changing the schema, migrations, triggers, the disclaimer text or `DISCLAIMER_VERSION`.
- Any network upload performed by the app.

## Job Story

When I worry about losing my phone or want my decision history outside the app,
I want to save all my data as one file through the system share sheet,
so I keep a copy I control without the app sending anything to a server.

## Users And Permissions

- Single local user. Only with the disclaimer accepted (`Stack.Protected guard={accepted}`).

## Acceptance Scenarios

### Scenario 1: export with mixed Decisions
Given an accepted disclaimer, language `en`, a Draft, an evaluated Dilemma with Facts, a committed Decision **revealed** (with Process Reflection) and a committed Decision **not revealed** (active, with an Assumption, a Check-in and a `maintain` reevaluation with justification)
When the user opens Settings → "Export my data" and presses "Export"
Then the sink receives exactly one file `antifragileai-export-2030-01-15.json` (FixedClock) with `mimeType: 'application/json'`, whose JSON has `format`, `formatVersion: 1`, `dbSchemaVersion` = `MIGRATIONS.length`, `exportedAt` = the Clock's ISO, `withheldDecisionCount: 1`, every Dilemma text and Option, the revealed Decision's criterion/pre-mortem/sealed JSON and reflection, and for the unrevealed one `sealedReasoning: 'withheld_until_reveal'`, no criterion/L_max/pre-mortem/containment/experiment/barbell text, no `option_facts` rows for its Dilemma and `justification: null` in its reevaluation row; `settings.languagePreference` present; no installation token or beta id; and `global.fetch` was never called.

### Scenario 2: withheld note
Given scenario 1's data
When `/export-data` opens
Then it shows the withheld note with the count (1); with zero unrevealed Decisions the note is absent.

### Scenario 3: share unavailable
Given the sink reports sharing unavailable
When the user presses "Export"
Then the screen shows "Sharing is not available on this device." with `accessibilityLiveRegion`, nothing is written, the button is enabled again.

### Scenario 4: failure while writing/sharing
Given the sink throws
When the user presses "Export"
Then the generic error is shown and neither the `ExportDataError` message nor any `__DEV__` warning contains seeded text.

### Scenario 5: empty database
Given no Dilemmas
When exporting
Then the file is still produced with every table key present as an empty array and `withheldDecisionCount: 0`.

### Scenario 6: Delete all my data removes export files
Given a previous export left a file in the export directory
When `deleteAllData()` runs
Then the sink's `clear()` ran after the database step and before notifications; a failure there throws `DeleteAllDataError` with `step: 'exports'`.

### Scenario 7: deep link without acceptance
Given no acceptance, When `/export-data` is opened, Then it redirects to `/onboarding`.

### Scenario 8: ES and EN
The screen, button, notes and share-sheet dialog title render from `t()` in ES and in EN.

## Repository Research

### Files Inspected

- `feature_list.json` entry (via `scripts/features.mjs`), `PROGRESS.md`, `AGENTS.md`, `CONSTRAINTS.md` (content-outside-db, sealed-reasoning shield, AsyncStorage keys, new-store-in-`deleteAllData`, route guard, `expo install`, Clock, `fetch(` only in `src/llm/client.ts`), `ARCHITECTURE.md` (layers, data inventory), `docs/architecture/modules.md` (Settings, `src/privacy`).
- `docs/specs/delete-all-data.md`, `src/privacy/{deleteAllData.ts,errors.ts,index.ts,components/DeleteAllDataScreen.tsx,testing/seedUserData.ts}` — pattern to mirror and the store to extend.
- `app/settings.tsx`, `app/_layout.tsx` (`Stack.Protected`, `delete-data` declared at line 116).
- `src/db/migrations.ts` (v1–v12 tables/columns listed in D1/D3), `src/db/types.ts` (`SqlDatabase.getAll`), `src/db/index.ts` (`withTransaction`, `MIGRATIONS`).
- `src/notifications/index.ts` + `jest.setup.ts` (registry + adapter-mock pattern), `src/lib/clock.ts`.
- `package.json` (no `expo-sharing`, no direct `expo-file-system`), `node_modules/expo-file-system` 58.0.18 (`File`, `Directory`, `Paths.cache`; has `ios/PrivacyInfo.xcprivacy`), `node_modules/expo/package.json` (depends on `expo-file-system ~58.0.18`).
- `src/i18n/locales/{es,en}.ts` (`settings.*`, `deleteData.*`, plural `_one/_other` supported), key constants `LANGUAGE_PREFERENCE_KEY`, `DISCLAIMER_ACCEPTANCE_KEY`, `BETA_EVENTS_CONSENT_KEY`.
- `docs/risks-and-open-questions.md` lines 11, 138 (export as data-loss mitigation, undecided), SR-22 (no store rule requires export).
- Not inspected: `expo-sharing` source (not installed); its Expo Go availability and Android FileProvider behaviour are taken from Expo docs knowledge and must be confirmed on the emulator.

### Existing Patterns To Follow

- React-free service + `components/` + thin route; registry for a native adapter with a Jest mock in `jest.setup.ts` (`src/notifications`).
- SQL only in `src/db/` repositories with `?` params; errors with codes; `__DEV__` warnings without content.
- Flow tests with `await renderRouter('./app', …)`; fixed Clock; seed helpers in `src/privacy/testing/`.

### Current Gaps

- No file writing or sharing module; no export repository; no export directory in `deleteAllData`.

## Technical Approach

1. **Deps**: `npx expo install expo-sharing expo-file-system`. If it adds `plugins` entries to `app.json`, keep them only if required to build; run `scripts/__tests__/release-config.test.ts` and add any privacy-manifest pairs it names. `npx expo-doctor` clean.
2. **`src/db/exportRepository.ts`** (exported from `@/db`): `EXPORT_TABLES` classification `{ table, orderBy, exported: [...], sealed?: [...], excluded?: [...] }` for the ten exported tables, `EXCLUDED_TABLES = ['evaluation_explanation', 'llm_crisis_flag']`; `readExportSnapshot(db)` → `{ dbSchemaVersion, rows: Record<Table, Row[]>, revealedDecisionIds: number[] }` with explicit column lists, inside `withTransaction`.
3. **`src/privacy/exportData.ts`** (no React): pure `buildExportDocument(snapshot, settings, now)` applying D1 (decision row reduced + marker; `option_facts` filtered by the Dilemma of unrevealed Decisions via `option.dilemma_id`; justification nulled) and returning the typed `ExportDocumentV1`; `exportFileName(now)`; `loadExportPreview(db)` → `{ withheldDecisionCount }`; `exportAllData({ db, clock, sink, dialogTitle })`: `sink.isAvailable()` → else `ExportDataError('share_unavailable')`; snapshot + settings (`AsyncStorage.multiGet` of the three exported keys) → `JSON.stringify(doc, null, 2)` → `sink.clear()` → `sink.share({ fileName, contents, mimeType: 'application/json', dialogTitle })`; any other failure → `ExportDataError('export_failed')`.
4. **`src/privacy/exportSink.ts`**: `ExportSink { isAvailable(); share(file); clear() }`, `getExportSink`/`setExportSink`; default = `expoExportSink`. **`src/privacy/expoExportSink.ts`**: only importer of `expo-file-system` and `expo-sharing`; `Directory(Paths.cache, 'antifragile-export')`, create if missing, `File.write`, `Sharing.shareAsync(uri, { mimeType, UTI: 'public.json', dialogTitle })`; `clear()` deletes the directory if it exists. Never uses download/upload APIs. **`src/privacy/testing/fakeExportSink.ts`**: in-memory `{ shared: [], cleared: n, available }`; `jest.setup.ts` mocks `@/privacy/expoExportSink` with it.
5. **`deleteAllData`**: add step `exports` (`getExportSink().clear()`) after `database`; `DeleteAllDataStep` gains `'exports'`.
6. **UI**: `src/privacy/components/ExportDataScreen.tsx` (D7; loads the preview on mount with `getDatabase()`/`systemClock` as other screens do), thin `app/export-data.tsx`, declared in `_layout.tsx` inside `Stack.Protected guard={accepted}` with `title: t('exportData.title')`; Settings row `settings.exportDataLink` (`testID="settings-export-data-link"`) above "Borrar todos mis datos".

## Expected File Changes

- `package.json`, `package-lock.json` — modify (via `npx expo install` only); `app.json` — only if the install/guard requires it.
- `src/db/exportRepository.ts` — create; `src/db/index.ts` — export it.
- `src/privacy/exportData.ts`, `exportSink.ts`, `expoExportSink.ts`, `testing/fakeExportSink.ts`, `components/ExportDataScreen.tsx` — create; `src/privacy/errors.ts`, `index.ts`, `deleteAllData.ts`, `components/DeleteAllDataScreen.tsx` (new item) — modify.
- `app/export-data.tsx` — create; `app/settings.tsx`, `app/_layout.tsx` — modify.
- `src/i18n/locales/es.ts`, `en.ts` — new keys.
- `jest.setup.ts` — mock of the adapter.
- Tests: `src/db/__tests__/export-repository.test.ts`, `src/privacy/__tests__/exportData.test.ts`, `src/privacy/__tests__/export-boundaries.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts` (modify), `src/__tests__/local-data-export.test.tsx`, `src/__tests__/delete-all-data.test.tsx` (adjust if it asserts the item list).
- Not changed: `src/db/migrations.ts`, triggers, `src/engine/`, disclaimer copy.

## Visual Design Impact

- UI: yes. Source `DESIGN.md` (primary action at the bottom, 8 px buttons, ≥ 44 pt, text ≥ 11 px, coral only for irreversible actions — not used here). No Stitch mockup; reuse `DeleteAllDataScreen` layout, `PrimaryButton`, `GhostButton`. States: Settings new row; `/export-data` idle (with/without withheld note), exporting ("Exportando…", disabled), done, error.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update — (a) content-outside-db rule gains the exception "`exportAllData` (`src/privacy/exportData.ts`) writes the export only on the user's explicit action, to `Paths.cache/antifragile-export/`, and hands it to the system share sheet; the app never sends it over the network"; (b) sealed-reasoning rule: the export **MUST** withhold the D1 columns/rows of unrevealed Decisions and any new sealed column must be classified as sealed in `exportRepository`; (c) **MUST** import `expo-file-system`/`expo-sharing` only in `src/privacy/expoExportSink.ts`; (d) new-store rule names the export directory as covered by `deleteAllData`.
- `ARCHITECTURE.md`: update — `src/privacy` description, data inventory (export directory, lifecycle D6), deletion step order.
- `docs/architecture/modules.md`: update — Settings row, `app/export-data.tsx`, `src/privacy` export files, `exportRepository`, Jest mock, export format v1 (table list, withheld marker, excluded stores).
- `docs/risks-and-open-questions.md`: update — line 11 "Local export" decided (D1–D6); risk row line 138 mitigation updated; new open question: import/restore and opt-in sealed export.
- `AGENTS.md`, `CONTEXT.md`, `docs/domain-model.md`, `DESIGN.md`: not needed (no new domain term, entity or token).

## Product Rules Impact

- Deterministic Heuristic Engine: n/a (no Engine call; `src/engine` untouched).
- Ventana gate (Pre-mortem/Containment/L_max): n/a.
- Immutable Sealed Reasoning, hidden until the Actual Outcome: **applies** — D1 withholds it until the reveal; no writes at all (read-only snapshot). Guards: scenario 1 assertions, coverage test (new sealed columns must be classified), negative checks 1–2.
- No invented probabilities: **applies** lightly — no figures shown in UI except the withheld count; `initial_confidence` is exported only as the stored integer for revealed Decisions, never with `%`.
- Dilemma content only on device: **applies** — the app writes a local file and opens the OS share sheet only on explicit user action; no `fetch`/XHR, no `@/llm`/`@/telemetry` import, errors/logs carry only codes. Guards: flow test `fetch` spy, `export-boundaries.test.ts`, `llm-boundaries.test.ts` unchanged, negative 4.
- Crisis interruption: n/a (no text analysed or sent).
- i18n ES/EN: **applies** — keys `settings.exportDataLink`, `exportData.{title,intro,items.content,items.logs,items.preferences,plainText,withheld_one,withheld_other,confirm,confirmHint,exporting,done,cancel,shareDialogTitle,errorUnavailable,error}`, `deleteData.items.exports`.
  - ES: "Exportar mis datos"; "Exportar mis datos"; "Se creará un archivo JSON con lo que AntifragileAI guarda en este dispositivo:"; "Tus Dilemas, Opciones, Hechos, Decisiones, Supuestos y Revisiones."; "Tus Check-ins, cambios de Supuestos y Reevaluaciones."; "Tu idioma, la aceptación del aviso y tu elección sobre los eventos anónimos."; "El archivo es texto legible y sin cifrar. La app no lo sube a ningún sitio: tú eliges dónde guardarlo o con quién compartirlo."; "{{count}} Decisión aún no revelada: su razonamiento sellado no se incluye para no romper la Revisión a ciegas." / "{{count}} Decisiones aún no reveladas: su razonamiento sellado no se incluye para no romper la Revisión a ciegas."; "Exportar"; "Crea el archivo y abre el menú para compartir"; "Exportando…"; "Listo. Si lo guardaste, el archivo está donde elegiste."; "Cancelar"; "Exportar mis datos de AntifragileAI"; "Compartir no está disponible en este dispositivo."; "No se pudo exportar. Inténtalo de nuevo."; "La última exportación que la app guarda temporalmente (no las copias que ya guardaste fuera)."
  - EN: "Export my data"; "Export my data"; "A JSON file will be created with what AntifragileAI keeps on this device:"; "Your Dilemmas, Options, Facts, Decisions, Assumptions and Reviews."; "Your Check-ins, Assumption changes and Reevaluations."; "Your language, the notice acceptance and your choice about anonymous events."; "The file is readable, unencrypted text. The app does not upload it anywhere: you choose where to save it or who to share it with."; "{{count}} Decision not revealed yet: its sealed reasoning is not included so the Blind Review stays blind." / "{{count}} Decisions not revealed yet: their sealed reasoning is not included so the Blind Review stays blind."; "Export"; "Creates the file and opens the share menu"; "Exporting…"; "Done. If you saved it, the file is where you chose."; "Cancel"; "Export my AntifragileAI data"; "Sharing is not available on this device."; "Could not export. Try again."; "The last export the app keeps temporarily (not copies you already saved elsewhere)."

`CONSTRAINTS.md` rules touched (by name): Clock injection (`exportedAt`, file name); `?` parameters; `expo-sqlite` only in its adapter; no `src/db/testing` from app code (fake sink in `src/privacy/testing/`); content outside `antifragile.db` (new exception); Sealed Reasoning shield; AsyncStorage `antifragile.` keys (read only); every new local store covered by `deleteAllData`; route inside `Stack.Protected`; colors from `@/theme`, coral only for irreversible actions; no `fontWeight` with Inter; text ≥ 11 px; all UI text via `t()`; `npx expo install`; iOS privacy manifest coverage (`release-config.test.ts`); `fetch(` only in `src/llm/client.ts`; beta events rule (no new event); `await` with `renderRouter`/`fireEvent`.

## Implementation Plan

1. Install deps; confirm `expo-doctor` and `release-config.test.ts`.
2. `exportRepository` + coverage test (D3/D4).
3. `exportData` service, sink registry, fake, adapter, `jest.setup.ts` mock; unit tests (D1, D4, D6, errors, Clock).
4. `deleteAllData` `exports` step + tests.
5. i18n, screen, route, Settings row; flow test ES/EN.
6. Negative checks, `./init.sh`, emulator walkthrough, docs, `feature_list.json` (this entry), `PROGRESS.md`.

## Implementation Tasks

- [ ] `npx expo install expo-sharing expo-file-system`; `npx expo-doctor`.
- [ ] `src/db/exportRepository.ts` and `export-repository.test.ts`: for every table in `sqlite_master` (excluding `sqlite_%`), the table is exported or in `EXCLUDED_TABLES`; for exported ones, `exported ∪ sealed ∪ excluded` equals `PRAGMA table_info` exactly with no overlap; `dbSchemaVersion` equals `MIGRATIONS.length`.
- [ ] `exportData.ts` + `exportData.test.ts`: scenarios 1, 3, 4, 5 at service level; storage-key guard (scan `src/**` non-test files for `'antifragile.` literals; each in exported or excluded list); JSON round-trips; no seeded text in errors.
- [ ] `exportSink.ts`, `expoExportSink.ts`, `testing/fakeExportSink.ts`, `jest.setup.ts` mock; `export-boundaries.test.ts` (`expo-file-system`/`expo-sharing` imported only in the adapter; no `fetch(`, `XMLHttpRequest`, `downloadFileAsync`, `createUploadTask`, `@/llm`, `@/telemetry` in `src/privacy` production files).
- [ ] `deleteAllData` `exports` step; update `deleteAllData.test.ts` (scenario 6, order, failure).
- [ ] i18n keys, `ExportDataScreen`, `app/export-data.tsx`, `_layout.tsx`, Settings row, `deleteData.items.exports`.
- [ ] `src/__tests__/local-data-export.test.tsx`: scenarios 1–3, 7, 8 with FixedClock-seeded data (record + reveal one Decision through the real services), `global.fetch = jest.fn()` asserted not called, fake sink reset in `afterEach`.
- [ ] Docs, evidence, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/db/__tests__/export-repository.test.ts src/privacy src/__tests__/local-data-export.test.tsx src/__tests__/delete-all-data.test.tsx scripts/__tests__/release-config.test.ts`.
- Gate: `./init.sh` (feature-list check, typed routes, typecheck, lint, test); guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `sealed-immutability`, `llm-boundaries`, `notifications-boundaries`, `telemetry-boundaries`, `release-config` green without relaxing them.
- `npx expo-doctor` clean; `npx expo export --platform android` exit 0 (native modules resolve).
- Device (Android emulator + Expo Go, `npx expo start --go --android`; if Expo Go shows `DatabaseVersionError` from another branch's schema, `adb shell pm clear host.exp.exponent`, see `PROGRESS.md` "Emulator"): create a Draft and commit one Decision; Settings → "Exportar mis datos" (ES, `01-export-screen-es.png`, withheld note visible); "Exportar" → Android share sheet (`02-share-sheet-es.png`); save to Files/Downloads and open it (or `adb pull` from the target) to confirm `formatVersion`, Dilemma text present and `withheld_until_reveal` (`03-export-file-excerpt.png` or text excerpt in evidence); switch to EN and repeat (`04-export-screen-en.png`, `05-share-sheet-en.png`); with airplane mode on, export still works (`06-offline-share.png`). Screenshots in `docs/evidence/local-data-export/`. iOS not verified (no macOS).

### Negative Checks

Apply, run, see it fail, revert (record failing counts; `git diff` identical afterwards):

1. Export the full `decision` row for unrevealed Decisions (skip D1 reduction) → `exportData.test.ts` and the flow test fail (criterion text found).
2. Remove `experiment_stop_rule` from the `decision` classification → `export-repository.test.ts` fails.
3. Stop filtering `option_facts` of unrevealed Dilemmas → service test fails (`l_max_text` found).
4. Add `void globalThis.fetch?.('https://example.invalid')` in `exportAllData` → flow test (fetch spy) and boundaries test fail.
5. Import `expo-sharing` directly in `ExportDataScreen` → `export-boundaries.test.ts` fails.
6. Remove the `exports` step from `deleteAllData` → `deleteAllData.test.ts` fails.
7. Move `export-data` out of `Stack.Protected guard={accepted}` → scenario 7 fails.
8. Use `new Date()` instead of the Clock for `exportedAt` → service test fails.
9. Include the Dilemma text in the `ExportDataError` message → privacy test fails.
10. Remove `exportData.confirm` from `en.ts` → `catalogs.test.ts` and typecheck fail.

`./init.sh` stays a non-blocking gate; it starts no Metro or emulator.

## Evidence To Capture

- `./init.sh` output (suites/tests), `expo-doctor`, `expo export` exit code, negative-check results, installed versions of `expo-sharing`/`expo-file-system`, screenshots and a redacted excerpt of an exported file in `docs/evidence/local-data-export/`.

## Open Risks

- D1/D2/D6 are product choices flagged for human review; the export is not a complete backup for in-progress Decisions and there is no import yet.
- Android receivers reading the content URI late: mitigated by not deleting immediately (D6); a stale file remains in private cache.
- `expo-sharing` may add config/privacy-manifest requirements; the release-config guard will name them. Not verified in a development build or on iOS.
- The disclaimer/privacy text does not mention exports; `privacy-policy-disclaimer` should cover "the file leaves the app only where you send it" (do not change `disclaimer.*` here).
- The shared emulator's Expo Go may hold a database at another schema version; clear it before the walkthrough.
- Large histories: whole document built in memory; acceptable for expected sizes, unmeasured.

## Validator Checklist

- [ ] Only this feature; dependencies added only via `npx expo install` (`expo-sharing`, `expo-file-system`), no schema/trigger/Engine change.
- [ ] Scenarios 1–8 covered and green; `./init.sh` exit 0; `expo-doctor` clean.
- [ ] D1 enforced in the pure builder and asserted on seeded text; coverage test walks `sqlite_master` + `PRAGMA table_info`; storage-key guard present.
- [ ] No network path (fetch spy + boundaries test); adapter is the only importer of the two Expo modules.
- [ ] `deleteAllData` clears the export directory; `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, risks doc updated.
- [ ] Negatives 1–10 run and reverted; screenshots ES/EN of the share sheet in `docs/evidence/local-data-export/`.
- [ ] `feature_list.json` (this entry only) and `PROGRESS.md` updated; D1, D2, D6 flagged for human review in the PR.
