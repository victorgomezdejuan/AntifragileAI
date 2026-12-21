# Evidence: review-process-reflection

Implementer self-verification (session 060, 2026-12-21). Spec: `docs/specs/review-process-reflection.md`. Branch `feature/review-process-reflection`. Migration v12 (`process_reflection` table, two triggers). No Engine change (`ENGINE_VERSION` stays `0.10.0`).

## Docs first

Updated before any code: `CONTEXT.md` (new term Process Reflection; Learning Velocity notes its precursor), `docs/domain-model.md` (entity row, relation Decision 1 — 0..1, Blind Review state machine paragraph with D2–D5, v12 table and triggers, not in any metric), `CONSTRAINTS.md` (new write rule; shield rule gains `ProcessReflectionView`; Calibration reader and presentation rules forbid using it; crisis rule covers both texts; `process_reflection_*` triggers listed among the ones that must not be relaxed). After the code: `ARCHITECTURE.md` (schema v12, `src/review` writes, data inventory), `docs/architecture/modules.md` (`src/db` v12 + repository, `src/review` service and components), `docs/risks-and-open-questions.md` (Decided: D1–D9).

## Gate

- `./init.sh`: exit 0. 132 suites / 2728 tests (baseline 130 / 2684). Feature list check, typed routes, typecheck and lint (`--max-warnings=0`) clean.
- Focused command from the spec: `npx jest src/review src/db src/privacy src/history src/calibration src/i18n src/__tests__/review-process-reflection.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/review-exposure-outcome.test.tsx src/__tests__/decision-history.test.tsx src/__tests__/decision-delete.test.tsx src/__tests__/startup-database.test.tsx src/__tests__/dilemma-draft.test.tsx` gave 32 suites / 597 tests passed.

## New and changed tests

- `src/review/__tests__/reflection.test.ts` (new, 27 tests). Covers:
  - The validation table: empty, whitespace only, 500/501 and 300/301, unknown attribution, the order of codes, and each single answer valid.
  - Saving once on a revealed `reviewed` Decision with the Clock instant. It never touches `blind_review` or `decision`. A second save gives `already_saved`.
  - Saving on a revealed `reverted` Decision.
  - Recorded-unrevealed and active Decisions give `not_revealed`; an archived one gives `not_eligible`. Missing, NaN and 1.5 ids give `not_found`. Validation errors write nothing.
  - A crisis phrase in either text throws `CrisisSignalError` before validating, even when the input is otherwise invalid, and writes nothing.
  - `loadProcessReflection` states, including archived with and without a reflection, and exact keys `alternatives`, `attribution`, `nextTime`.
  - D9 source grep: `src/calibration`, `src/telemetry`, `src/llm` and `src/notifications` do not mention `process_reflection`, `ProcessReflection` or the reflection exports.
  - Errors carry no user content.
- `src/db/__tests__/migrations.test.ts`:
  - New v12 latest test: table, two triggers and exact columns.
  - New v11 -> v12 test on a revealed Review: rows kept, no reflection, insert works afterwards.
  - The former "latest (v11)" tests now migrate `MIGRATIONS.slice(0, 11)` with the same assertions.
  - The idempotency and rollback tests expect the v12 table list.
- `src/db/__tests__/sealed-immutability.test.ts` (new `Process Reflection (v12)` block, raw SQL):
  - Inserts are blocked with `process_reflection_not_revealed` without a Review, before the reveal, on an active Decision and on an archived one.
  - One row per Decision is allowed for `reviewed` and `reverted`; a duplicate violates the PK.
  - Any `UPDATE`, including a no-op, aborts with `process_reflection_immutable`.
  - The CHECKs reject all-NULL, blank text, `luck` and `50%`.
  - Deleting the Decision cascades.
- `src/db/__tests__/repositories.test.ts`: the guarded `insert` writes once on reviewed and reverted Decisions. It returns `false` for unrevealed, active, archived and missing Decisions. The repository has only `getByDecision` and `insert`.
- `src/calibration/__tests__/calibration.test.ts`: `loadCalibration` deep-equals with and without four reflections (D9).
- `src/history/__tests__/delete.test.ts`: deleting a revealed Decision and an archived one cascades to their reflections. Another Decision's reflection is kept.
- `src/privacy/__tests__/deleteAllData.test.ts`: a dedicated case seeds a revealed Review with a reflection. After `deleteAllData` the fresh database has no rows and is at v12.
- `src/__tests__/review-process-reflection.test.tsx` (new, `renderRouter`, failing `fetch`, fake scheduler):
  - ES scenarios 1/2/3/5/7:
    - Nothing appears in the form or the recorded state.
    - The card is collapsed after the outcome card and before the locked note.
    - Leaving writes nothing and the card is offered again.
    - No radio is preselected, and tapping the checked one clears it.
    - An empty save shows an error with no dialog.
    - A crisis phrase goes to `/help-resources` with no dialog and no row.
    - A valid save goes through the Cancel/Save dialog and lands on `process-reflection-saved` with only the answered fields. Reopening shows it saved.
    - No `%`, nothing in `console.*` or AsyncStorage, and the route carries only the id.
  - ES scenarios 4/6:
    - Nothing appears in the Active tab, the Check-in, the Review list, the already-recorded screen or unrevealed history details.
    - The revealed history detail shows the card, and a reflection is saved there.
    - After archiving, the saved reflection stays read-only. An archived Decision without one shows nothing.
  - EN scenario 8: copy, radios, a11y label, error and saved card come from the EN catalog, and user text is untranslated.
- Schema pins bumped from 11 to 12 without loosening any assertion: `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/startup-database.test.tsx`, `src/__tests__/dilemma-draft.test.tsx` (`[db] schema v0 -> v12`, `v12 -> v12`), `src/db/__tests__/persistence.test.ts` and `src/intake/__tests__/facts.test.ts`. The last two were not in the spec list; they were found by the full run and the re-grep.

## Negative checks

Each breakage was applied to a backup-restored file, the named tests were run, and the file was restored. Afterwards `git diff --stat` was identical to the pre-check snapshot and `cmp` against each backup showed no difference.

| # | Breakage | Tests run | Result |
|---|---|---|---|
| N1 | Remove the `process_reflection_immutable` trigger from V12 | sealed-immutability + migrations | 2 failed |
| N2 | Drop `revealed_at IS NOT NULL` from the repository guard and the trigger | reflection + sealed-immutability + repositories | 3 failed |
| N3 | Remove the crisis check from `saveProcessReflection` | reflection | 3 failed |
| N4 | `alternativesMax` 500 -> 600 | reflection + flow | 2 failed |
| N5 | Render `ProcessReflectionPanel` in the `recorded` state of `BlindReviewScreen` | flow | **0 failed** (see below) |
| N5b | N5 plus dropping the `revealedAt === null` check in `loadProcessReflection` | flow | 1 failed |
| N5c | Only dropping that load check | reflection + flow | 1 failed |
| N6 | `loadCalibration` reads `COUNT(*) FROM process_reflection` and passes it on | calibration + reflection | 1 failed (D9 grep guard) |
| N7 | Preselect `mixed` in `AttributionSelector` | flow | 1 failed |
| N8 | Remove `ON DELETE CASCADE` from V12 | history delete + sealed-immutability | 2 failed |

N5 did not fail as the spec predicted. The panel is guarded twice: wiring it into a pre-reveal screen still renders nothing, because `loadProcessReflection` returns `unavailable` before the reveal. The UI assertion catches a leak only when that service guard is also broken (N5b), and the service guard alone is caught by its own test (N5c). In N6 the deep-equal stays green, because `toCalibrationView` drops the unknown key; the grep guard is what catches it.

## Device walkthrough (Android emulator, Expo Go)

Setup:

- AVD `Medium_Phone_API_36.1`, started with `-no-snapshot-save`. Ran `npx expo start --go --android`, then opened `exp://10.0.2.2:8081`.
- The device's Expo Go database was at **v6**, older than PROGRESS session 059 suggested: the quickboot snapshot was older. Metro logged `[db] schema v6 -> v12`, a real on-device migration without wiping data (no `pm clear`).
- The two scheduled Ventanas were not due yet, so `auto_time 0` was set and the date moved +31 days with `cmd alarm set-time`. `auto_time 1` was restored afterwards.

Steps:

1. ES, "Avalar todo el prestamo":
   - Recorded through the form (Parcial, loss Media, benefit Sí). The recorded state has no `process-reflection*` node (uiautomator dump).
   - Revealed it: the collapsed card appeared.
   - Expanded it; the attribution radios wrap to two rows at this width with none checked. An empty save showed the error.
   - Wrote the alternatives, picked "Sobre todo el azar", saved through the dialog ("¿Guardar tu reflexión?" / "Una vez guardada no se puede editar.").
   - The read-only card shows only the two answered fields.
   - The revealed history detail (Calibración → Historial de decisiones) shows the same saved card.
2. Switched the language to English in Settings. EN, "Co-sign the full loan":
   - Recorded (Met, None, No) and revealed. The collapsed EN card appeared.
   - Expanded it and got the empty-save error.
   - "I want to end my life" in the next-time field opened Help resources with no dialog.
   - Went back, replaced the text, filled all three answers ("Mostly my decision") and saved. The read-only card shows all three.
3. The Metro log contains none of the typed texts. Metro (its PID) and the emulator (`adb emu kill`) were stopped afterwards.

Screenshots in this folder:

- `es-01-collapsed-panel.png`: the collapsed panel below the outcome card, above the locked note.
- `es-02-expanded-form.png`: the expanded form, counters 0/500 and 0/300, four neutral radios in two rows.
- `es-03-empty-save-error.png`: "Responde al menos una de las preguntas."
- `es-04-saved-read-only.png`: "TU REFLEXIÓN SOBRE EL PROCESO" with alternatives and "Sobre todo el azar" plus the saved note.
- `es-05-revealed-history-detail.png`: the same saved card in the revealed history detail, above the archive and delete actions.
- `en-01-collapsed-panel.png`, `en-02-expanded-form.png` (EN radios wrap as 3 + 1), `en-03-empty-save-error.png`.
- `en-04-crisis-help-resources.png`: Help resources after a crisis phrase.
- `en-05-saved-read-only.png`: all three answers.

Not captured on device:

- Archiving on device: covered by the flow test.
- iOS: not verified (no macOS).
- Because the emulator was started with `-no-snapshot-save`, its next quickboot may restore the older snapshot (v6 data) rather than this session's state.

## Deviations from the spec

- i18n: added `review.reflection.savedTitle` (title of the saved card), which is not in the spec key list.
- The too-long errors do not interpolate `{{max}}`, following the spec rule "no digits in templates other than counters". The counters show the limits.
- `ProcessReflectionPanel` also has a `process-reflection-load-error` state (a load failure shows an alert text). It is not in D7, but it follows the screens' pattern of never logging.
- `HistoryDetailScreen` gives the panel a `key` derived from `isArchived`, so archiving remounts it. An archived Decision without a reflection then stops offering the form (D5).
- N5 behaved differently than predicted (see Negative checks).

## Archived from feature_list.json

Verbatim copy of the `verification` list and `evidence` array, moved here on 2026-12-21 when the feature was accepted. The independent validation line stays in `feature_list.json`.

### Requested verification

- Spec with the domain rules updated first (docs/domain-model.md, CONTEXT.md, CONSTRAINTS.md as needed)
- Service tests: optional, once only, only after the reveal, length limits and crisis gate, migration with the next schema version, deleteAllData covers it; not used in any metric
- Flow tests in ES and EN; emulator walkthrough with screenshots
- ./init.sh passes

### Recorded evidence

- 2026-12-21 implementer (session 060): docs first (CONTEXT.md, docs/domain-model.md, CONSTRAINTS.md), then migration v12 (process_reflection + triggers process_reflection_after_reveal/_immutable), processReflectionRepository (guarded insert, getByDecision), src/review/reflection.ts (validate, crisis gate, saveProcessReflection, loadProcessReflection, closed ProcessReflectionView), AttributionSelector + ProcessReflectionPanel via the new BlindReviewReveal reflection slot in BlindReviewScreen and HistoryDetailScreen, ES/EN copy.
- ./init.sh exit 0: 132 suites / 2728 tests (feature list, typed routes, typecheck, lint clean). Focused spec command: 32 suites / 597 tests passed. Schema pins 11 -> 12 in deleteAllData, startup-database, dilemma-draft, persistence and intake facts tests (no assertion loosened).
- Negatives (applied and restored, git diff --stat identical): N1 2 failed, N2 3, N3 3, N4 2, N5 0 failed as designed (panel renders nothing before the reveal because loadProcessReflection returns unavailable; N5b with that guard dropped too: 1 failed; N5c guard only: 1 failed), N6 1 (D9 grep guard), N7 1, N8 2.
- Android emulator (Expo Go, Medium_Phone_API_36.1): real on-device migration v6 -> v12 without wiping; date +31 d (auto_time restored); ES record -> reveal -> collapsed panel -> expanded -> empty-save error -> save (dialog) -> read-only, also in the revealed history detail; EN collapsed/expanded/error, crisis phrase -> Help resources without dialog, save with three answers. 10 screenshots. iOS not verified. Details in docs/evidence/review-process-reflection/evidence.md.
- 2026-12-21 validator (independiente): accept. Re-ran ./init.sh exit 0 (132 suites / 2728 tests, feature list, typed routes, typecheck, lint clean); re-applied negatives N1, N2, N3, N6, N7 (2, 3, 3, 1, 1 failed) and restored (md5 and git diff --stat identical); code review against D1-D9 (V12 SQL per D1, V1-V11 untouched, guarded parameterized INSERT ... SELECT, no update/delete, crisis gate before validation, closed ProcessReflectionView with exact keys, BlindReviewRevealView not widened, panel in the reveal slot collapsed, no %, ES/EN through t(), no network/telemetry/LLM); schema pins 11 -> 12 with v11 assertions on MIGRATIONS.slice(0, 11), none loosened; 2 of 10 screenshots checked. Accepted deviations: review.reflection.savedTitle key, load-error state, history detail remount on archive. Not re-run: emulator, iOS, N4/N5/N8. D1, D3, D5, D7 for human review in the PR.
