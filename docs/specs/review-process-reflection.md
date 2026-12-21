# Feature Implementation Spec: After the reveal the user separates decision quality from luck

## Source Feature

- `id`: review-process-reflection
- `area`: review
- `depends_on`: blind-review-reveal (accepted). Base: `78a28e7` (`main` with `calibration-by-exposure` merged; schema **v11**, `ENGINE_VERSION = '0.10.0'`).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment). Verification: (1) spec with the domain rules updated first (`docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md` as needed); (2) service tests: optional, once only, only after the reveal, length limits and crisis gate, migration with the next schema version, `deleteAllData` covers it; not used in any metric; (3) flow tests ES and EN; emulator walkthrough with screenshots; (4) `./init.sh` passes.
- Branch `feature/review-process-reflection`. Spec in English: `AGENTS.md` makes English the repository document language (only `es.ts` and ES test expectations hold Spanish), so the planner prompt's "Spanish" was not followed.

## Goal

Taleb (*Fooled by Randomness*): judge a decision by the alternative histories, not by the one that happened; "resulting" rewards lucky fools. Today the reveal shows the comparison but asks nothing about process. After revealing a Blind Review the user can now, **optionally and once**, write a **Process Reflection**: (a) how else it could plausibly have turned out (alternative histories, free text), (b) whether the outcome was mostly due to their decision or to chance (qualitative choice, no figures) and (c) what they would change next time (free text). It is stored on the device in a new table (migration **v12**), immutable once saved, never shown before the reveal, never sent anywhere and **never used in any metric** (Calibration, I_s, exposure counts, beta events). It is the qualitative first step towards Learning Velocity (V_a, post-beta), which stays out of scope.

## Non-Goals

- Any metric, count, score or aggregate over reflections (V_a, "luck ratio", Calibration cards). `loadCalibration`, `listRevealedCalibrationSamples` and `CalibrationView` stay byte-identical.
- Editing or deleting a saved reflection (only cascade with the Decision and `deleteAllData`).
- Prompting the reflection anywhere else (list cards, notifications, reminders, Check-in, Active, Calibration); persisting a "skipped" state.
- LLM drafting or analysis of the reflection; proxy, Engine or `ENGINE_VERSION` changes; new beta events.
- Reflecting on an `archived` Decision that has none (D5); reflecting before the reveal.
- Changing the Blind Review recording form, the reveal DTO `BlindReviewRevealView` or the Downside Check.

## Job Story

When I have just seen what I thought on day 0 next to what actually happened,
I want to note how else it could have gone, how much was my decision versus chance, and what I would do differently,
so I learn from the process instead of judging myself only by the outcome.

## Users And Permissions

- Local user with the disclaimer accepted (routes already in `Stack.Protected`). No accounts, no network.

## Planner Decisions

Non-interactive planning (user unavailable): the most conservative option consistent with the `AGENTS.md` product rules is implemented; **[human review]** ones go in the PR.

- **D1 [human review] — Storage: own table in v12, not `blind_review` columns.** Keeps the Calibration reader structurally blind to it and needs no change to `blind_review` triggers. SQL (pre-checked by the planner in `node:sqlite` 22: guarded insert writes once, second insert / unrevealed / archived → 0 changes; raw insert unrevealed/active/archived → `process_reflection_not_revealed`; duplicate → UNIQUE; any `UPDATE`, even a no-op → `process_reflection_immutable`; all-NULL, blank text or unknown attribution → CHECK; deleting the Decision cascades):
  ```sql
  CREATE TABLE process_reflection (
    decision_id INTEGER PRIMARY KEY REFERENCES decision (id) ON DELETE CASCADE,
    alternatives TEXT CHECK (alternatives IS NULL OR trim(alternatives) <> ''),
    attribution TEXT CHECK (attribution IN ('mostly_decision', 'mixed', 'mostly_chance', 'unclear')),
    next_time TEXT CHECK (next_time IS NULL OR trim(next_time) <> ''),
    created_at INTEGER NOT NULL,
    CHECK (alternatives IS NOT NULL OR attribution IS NOT NULL OR next_time IS NOT NULL)
  );
  CREATE TRIGGER process_reflection_after_reveal BEFORE INSERT ON process_reflection
  WHEN NOT EXISTS (
    SELECT 1 FROM blind_review b JOIN decision d ON d.id = b.decision_id
    WHERE b.decision_id = NEW.decision_id AND b.revealed_at IS NOT NULL AND d.status IN ('reviewed', 'reverted')
  )
  BEGIN SELECT RAISE(ABORT, 'process_reflection_not_revealed'); END;
  CREATE TRIGGER process_reflection_immutable BEFORE UPDATE ON process_reflection
  BEGIN SELECT RAISE(ABORT, 'process_reflection_immutable'); END;
  ```
  No `DELETE` trigger (it would block the `decision-delete` cascade). `created_at` from the Clock (no SQLite time defaults). V1–V11 untouched. If another branch merges a v12 first, renumber this one to the next free version.
- **D2 — Optional answers, at least one.** Each of the three answers is optional; saving needs at least one (`reflection_empty`). Text answers trimmed, `''` → `null`; limits after `trim`: `alternatives` ≤ 500, `nextTime` ≤ 300 (`REFLECTION_LIMITS`). Codes and validation order: `reflection_empty` → `alternatives_too_long` → `invalid_attribution` → `next_time_too_long`. Lengths are validated in the service (JS `length`), the DB only rejects blank text.
- **D3 [human review] — Attribution scale (qualitative, no figures).** `mostly_decision` ("Sobre todo mi decisión" / "Mostly my decision"), `mixed` ("Ambas cosas" / "Both"), `mostly_chance` ("Sobre todo el azar" / "Mostly chance"), `unclear` ("No sabría decirlo" / "I can't tell"). `unclear` is a real answer (Taleb: often you cannot separate them), distinct from not answering. No slider, no percentages, no default; tapping the selected radio clears it (optional).
- **D4 — Once only, after the reveal.** `saveProcessReflection(db, clock, decisionId, input)`: non-safe-integer → `not_found`; crisis gate on `alternatives` + `nextTime` **before** validating (`CrisisSignalError('local')`, nothing written); validation; one `withTransaction`: Decision exists (`not_found`), `processReflectionRepository.insert` = guarded `INSERT ... SELECT ... WHERE NOT EXISTS (reflection) AND EXISTS (revealed review with Decision reviewed|reverted)`; 0 changes → re-read: reflection exists → `already_saved`; no Review or not revealed → `not_revealed`; Decision not `reviewed|reverted` → `not_eligible`; else `state_conflict`. Never touches `blind_review` or `decision`. Errors carry code + id only (`ProcessReflectionError` in `src/review/errors.ts`).
- **D5 [human review] — Archived Decisions.** Writing is allowed only for `reviewed`/`reverted` (same statuses as `markRevealed`). An archived Decision shows its saved reflection read-only; if it has none, nothing is shown (archiving is terminal; fewer write paths).
- **D6 — Read DTO, separate from the reveal DTO.** `loadProcessReflection(db, decisionId)` → `{ status: 'unavailable' }` (invalid id, missing Decision/Review, not revealed, or archived without reflection) | `{ status: 'open' }` (revealed, `reviewed|reverted`, none saved) | `{ status: 'saved', reflection: ProcessReflectionView }` with `ProcessReflectionView = { alternatives: string | null; attribution: Attribution | null; nextTime: string | null }` (exact keys; no dates, ids or sealed data). `BlindReviewRevealView` is **not** widened.
- **D7 [human review] — UI placement and collapse.** New container `src/review/components/ProcessReflectionPanel.tsx` (`{ decisionId }`, loads with `getDatabase()`/`systemClock` like the screens) rendered through a new optional `reflection?: ReactNode` slot of `BlindReviewReveal`, placed after the outcome card and before `blind-review-reveal-locked`. Passed by `BlindReviewScreen` (revealed state, also right after revealing) and `HistoryDetailScreen` (revealed branch). States: `unavailable` → renders nothing; `open` → card `process-reflection` with title, one-line template intro and a `GhostButton` `process-reflection-start` ("Reflexionar sobre el proceso" / "Reflect on the process"), **collapsed by default** (no nagging, optional); expanded → `process-reflection-form` with `process-reflection-alternatives` (multiline, `maxLength` 500, counter), `AttributionSelector` (`radiogroup` `process-reflection-attribution`, radios `process-reflection-attribution-<code>`, neutral like `FulfillmentSelector`), `process-reflection-next-time` (multiline, `maxLength` 300, counter), error `process-reflection-error` (alert, by code), `PrimaryButton` `process-reflection-save`; `saved` → read-only `process-reflection-saved` with `-alternatives`, `-attribution`, `-next-time` only for answered fields, plus a "saved, cannot be edited" note.
- **D8 — Save flow.** Screen order: crisis gate (`processReflectionHasCrisisSignal`) → `router.push('/help-resources')` without writing or dialog; validation → error; `Alert` Cancel/Save ("Guardar reflexión" / "Save reflection"; body says it cannot be edited) → `saveProcessReflection` → reload to `saved` (`accessibilityLiveRegion="polite"`). No beta event, no reminder sync, no LLM.
- **D9 — Not a metric (guard).** `src/calibration` and `src/telemetry` MUST NOT reference `process_reflection`/`@/review` reflection exports; test asserts `loadCalibration` deep-equals with and without reflection rows and a source-grep guard on `src/calibration`, `src/telemetry`, `src/llm`, `src/notifications`.

## Acceptance Scenarios

1. **Optional, collapsed.** Given a just-revealed Review, the comparison shows `process-reflection` collapsed below the outcome card; leaving without reflecting writes nothing and the panel is offered again next time.
2. **Save once.** Given the expanded form, when the user writes alternatives, picks "Sobre todo el azar" and confirms, then one `process_reflection` row exists with `attribution='mostly_chance'`, `next_time NULL`; the panel shows `process-reflection-saved` without inputs; a second save → `already_saved`; any SQL `UPDATE` aborts with `process_reflection_immutable`.
3. **At least one answer / limits.** Empty submit → `reflection.errors.reflection_empty`; 501-char alternatives (after trim) → `alternatives_too_long`; 301-char next time → `next_time_too_long`; nothing written.
4. **Only after the reveal.** Service on a recorded-unrevealed, scheduled or active Decision → `not_revealed`/`not_eligible`; DB raw insert → `process_reflection_not_revealed`; the recording form, recorded/already-recorded states, Active, Check-in, list cards and unrevealed history detail never render `process-reflection*`.
5. **Crisis gate.** A crisis phrase in either text → `/help-resources`, no dialog, no row (service throws `CrisisSignalError` too).
6. **History and archive.** The revealed history detail shows the same panel; after archiving, a saved reflection is read-only and an archived Decision without one shows nothing.
7. **Not a metric; privacy.** Calibration view identical with/without reflections; no network call, no `console.*` content, nothing in AsyncStorage or route params; deleting the Decision or all data removes the row.
8. **ES/EN.** All copy, labels and a11y labels in both catalogs; user text never translated; no `%` or digits in templates (other than counters).

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (v12 is the next schema version; open obligations), `CONSTRAINTS.md` (l.29 migrations, l.32 sealing triggers, l.45 shield, l.50 recording, l.51 reveal + Calibration reader, l.52 Downside Check, l.53 presentation, l.62 `deleteAllData`, l.70 crisis gate, l.71 beta events), `CONTEXT.md` (Blind Review, Actual Outcome, Learning Velocity), `docs/domain-model.md` (Blind Review entity l.15, reveal l.164), `docs/risks-and-open-questions.md` (Decided, Later), `ARCHITECTURE.md` (l.3 status, l.17 `src/review` writes, l.90 data inventory), `docs/architecture/modules.md` (`src/review/`, `src/history/`).
- `src/db/migrations.ts` (V1 `blind_review`, V10/V11 trigger style, `MIGRATIONS` up to 11), `src/db/blindReviewRepository.ts`, `src/db/connection.ts` (`foreign_keys = ON`), `src/review/{blindReview,reveal,errors,index}.ts`, `src/review/components/{BlindReviewScreen,BlindReviewReveal,FulfillmentSelector}.tsx`, `src/history/components/HistoryDetailScreen.tsx`, `src/history/history.ts`, `src/calibration/calibration.ts` (imports), `src/privacy/testing/seedUserData.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/review-exposure-outcome.test.tsx` (flow-test pattern), `src/i18n/locales/en.ts` (`review.reveal.*`).
- Schema-version pins `11` to bump to 12: `src/db/__tests__/migrations.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/startup-database.test.tsx`, `src/__tests__/dilemma-draft.test.tsx` (`schema v0 -> v11` logs); re-grep `user_version: 11|toBe\(11\)|v11` before finishing.

### Existing Patterns To Follow

- Per-entity repository with guarded writes and re-read for codes (`blindReviewRepository.record/markRevealed`); append-only trigger (`checkin_append_only`); PK-on-FK one-row tables (`evaluation_explanation`).
- Neutral segmented radios without default (`FulfillmentSelector`); collapsed optional section (`ExperimentFields`, D6 of `canica-experiment-framing`); `footer` slot on `BlindReviewReveal` (`decision-history`).
- Crisis gate in service and screen (`recordBlindReview` / `BlindReviewScreen`).

### Current Gaps

- No reflection entity, table, service, UI or copy; nothing after the reveal asks about process.

## Expected File Changes

- `src/db/migrations.ts` — add `V12` (D1) + `{ version: 12, sql: V12 }` with a doc comment.
- `src/db/records.ts`, `src/db/processReflectionRepository.ts` (create: `insert(decisionId, input, now): Promise<boolean>`, `getByDecision`), `src/db/index.ts`, `src/db/testing/fixtures.ts` (`repositories()` gains `reflections: createProcessReflectionRepository(db, clock)`).
- `src/review/reflection.ts` (create: `REFLECTION_LIMITS`, `ATTRIBUTION_VALUES`, `validateProcessReflectionInput`, `processReflectionHasCrisisSignal`, `saveProcessReflection`, `loadProcessReflection`), `src/review/errors.ts` (`ProcessReflectionError`), `src/review/index.ts`.
- `src/review/components/{ProcessReflectionPanel,AttributionSelector}.tsx` (create), `BlindReviewReveal.tsx` (`reflection` slot), `BlindReviewScreen.tsx` and `src/history/components/HistoryDetailScreen.tsx` (pass the panel).
- `src/i18n/locales/es.ts`, `en.ts` — keys below.
- Tests: `src/review/__tests__/reflection.test.ts` (create), `src/db/__tests__/{migrations,sealed-immutability,repositories}.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts` (+ seed a reflection in `seedUserData` only if it stays valid: it needs a revealed Review; otherwise a dedicated case), `src/history/__tests__/delete.test.ts` (cascade), `src/calibration/__tests__/calibration.test.ts` (D9 equality), a boundary test (D9 grep; may live in `src/review/__tests__/reflection.test.ts`), `src/__tests__/review-process-reflection.test.tsx` (create, `renderRouter`), pins listed above.
- Docs (first): see below; `docs/evidence/review-process-reflection/`.

## Visual Design Impact

- UI: yes. Tokens from `@/theme` only; `Card`, `GhostButton`, `PrimaryButton`, `TextField`; radios ≥ `MIN_TOUCH_TARGET`, `flexWrap` (4 ES labels must fit at 360dp, two rows acceptable). Neutral throughout: no coral, no emerald, no amber (the answer is not judged). States: collapsed / expanded / error / saving (disabled) / saved (with 1–3 answers). No new design artifact (`4_blind_retrospective_audit.png` reference only).

## Durable Documentation Impact (update these **first**, before code)

- `CONTEXT.md`: **add** `### Process Reflection` — "Optional note the user writes once, after revealing a Blind Review: how else it could plausibly have turned out (alternative histories), whether the outcome was mostly due to their decision or to chance (mostly decision / both / mostly chance / can't tell; never a figure) and what they would change next time. Immutable, kept on the device, never part of any metric." **Update** Learning Velocity: "the Process Reflection is its qualitative precursor; V_a itself is not computed".
- `docs/domain-model.md`: entity row **Process Reflection** (decision, alternatives ≤ 500, attribution, next time ≤ 300, created at); relation "Decision 1 — 0..1 Process Reflection"; Blind Review state machine: after `Revealed`, optional Process Reflection (rules D2–D5, v12 table and triggers, not in I_s/exposure).
- `CONSTRAINTS.md`: (a) new rule: write the Process Reflection only with `saveProcessReflection` → `processReflectionRepository.insert` (guarded, once, revealed + `reviewed|reverted`; triggers `process_reflection_after_reveal`/`_immutable`); repositories expose no update/delete; (b) shield rule l.45: add `ProcessReflectionView` (exact keys) shown only after the reveal, in the reveal screen and revealed history detail; (c) l.51/l.53: the Process Reflection **MUST NOT** feed the Overconfidence Index, exposure counts, any metric, beta event, notification or LLM call; (d) crisis rule l.70: the Process Reflection texts go through `hasCrisisSignal` in service and screen; (e) l.32: list `process_reflection_*` among the triggers that must not be relaxed.
- `ARCHITECTURE.md`: status schema v12; l.17 `src/review` also writes `process_reflection`; data inventory adds the table. `docs/architecture/modules.md`: `src/review/` reflection service/components, `src/db/` repository, `src/history/` panel. `docs/risks-and-open-questions.md`: add D1–D9 under Decided. `AGENTS.md`, `DESIGN.md`, `docs/build-brief.md`: not needed.

## Product Rules Impact

- Deterministic Engine / LLM never classifies: **n/a (untouched)** — no Engine/LLM change; attribution is the user's own answer; `purity.test.ts` green.
- Ventana gate: **n/a**.
- Sealed Reasoning immutable and hidden until the Actual Outcome is recorded: **applies** — no sealed column touched; the reflection exists only after the reveal (service guard + DB trigger); `BlindReviewRevealView` unchanged; scenario 4 tests.
- No invented probabilities: **applies** — qualitative four-way choice, no `%`, sliders, scores or aggregates (D3, D9; flow test asserts no `%`).
- Dilemma content on device: **applies** — local SQLite only; no proxy, telemetry, notification or log; errors carry codes.
- Crisis interruption: **applies** — both texts gated in service and screen (D4, D8; scenario 5).
- i18n ES/EN: **applies** — new keys: `review.reflection.{title, intro, start, alternativesLabel, alternativesHint, alternativesPlaceholder, attributionLabel, attribution.{mostly_decision,mixed,mostly_chance,unclear}, nextTimeLabel, nextTimePlaceholder, charCount, save, confirmTitle, confirmBody, confirmCancel, confirmSave, savedNote, loadError}`, `review.reflection.errors.{reflection_empty, alternatives_too_long, invalid_attribution, next_time_too_long, already_saved, not_revealed, not_eligible, not_found, state_conflict}`. Same keys/placeholders in both catalogs.
- `CONSTRAINTS.md` rules touched: published migrations never edited; sealing/immutability triggers; anti-hindsight shield; reveal/Calibration reader; Calibration presentation; `deleteAllData` (table covered by `wipeDatabase`, asserted in its test); crisis gate; beta events (none added); `Clock`; `?` parameters; no SQLite time defaults; i18n/UI literals; `@/theme` colours; no user content in logs.

## Implementation Plan

1. Docs first (`CONTEXT.md`, `docs/domain-model.md`, `CONSTRAINTS.md`).
2. V12 + records/repository + DB tests; bump version pins.
3. `reflection.ts` service + unit tests (validation, crisis, once, eligibility, load states).
4. `AttributionSelector`, `ProcessReflectionPanel`, reveal slot, wiring in both screens; i18n.
5. Flow test, D9 guard, `deleteAllData`/delete cascade tests; remaining docs; negatives; emulator; evidence; `./init.sh`.

## Implementation Tasks

- [ ] Doc updates (before code).
- [ ] V12 SQL exactly per D1; version 12 in all pins.
- [ ] Repository `insert` (guarded `INSERT ... SELECT`, `?` params) and `getByDecision`; no update/delete function.
- [ ] Service per D2/D4/D6 with `ProcessReflectionError`.
- [ ] UI per D7/D8 with the listed testIDs; ES/EN keys.
- [ ] Tests, D9 guard, evidence, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- Unit `src/review/__tests__/reflection.test.ts`: validation table (empty, whitespace-only, limits 500/501 and 300/301, unknown attribution, each single answer OK); crisis in each text → `CrisisSignalError`, no row; save on revealed `reviewed` and `reverted` OK; on recorded-unrevealed → `not_revealed`; archived → `not_eligible`; second save → `already_saved`; missing id → `not_found`; `loadProcessReflection` states incl. archived-with/without reflection; exact keys of `ProcessReflectionView`.
- DB: `migrations.test.ts` v11→v12 (rows kept, new table and two triggers listed, latest 12); `sealed-immutability.test.ts` (update aborts, insert-before-reveal aborts, CHECKs); `repositories.test.ts` (guarded insert returns false cases); `src/history/__tests__/delete.test.ts` cascade; `deleteAllData.test.ts` empties `process_reflection`.
- Calibration D9: `calibration.test.ts` view deep-equal with/without reflections; grep guard that `src/calibration`, `src/telemetry`, `src/llm`, `src/notifications` do not contain `process_reflection` or `ProcessReflection`.
- Flow `src/__tests__/review-process-reflection.test.tsx` (`renderRouter`, offline, fake scheduler, ES and EN): recorded Review → reveal → collapsed panel; expand; empty save → error; crisis phrase → `/help-resources`, no row; valid save via Alert → saved read-only; reopen from list shows saved; recorded-unrevealed screen has no `process-reflection*`; revealed history detail shows it; archived without reflection shows none; EN labels from EN catalog, user text untranslated, no `%`.
- No regression: `blind-review-record`, `blind-review-reveal`, `review-exposure-outcome`, `decision-history`, `decision-delete`, `calibration-by-exposure`, `overconfidence-index`, `full-cycle`, `beta-anonymous-events`; guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, i18n `catalogs`, engine `purity`, `no-db-time-defaults`, `safety-boundaries`.
- Focused: `npx jest src/review src/db src/privacy src/history src/calibration src/i18n src/__tests__/review-process-reflection.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/review-exposure-outcome.test.tsx src/__tests__/decision-history.test.tsx src/__tests__/decision-delete.test.tsx src/__tests__/startup-database.test.tsx src/__tests__/dilemma-draft.test.tsx`.
- Gate: `./init.sh` (feature list check, typed routes, typecheck, lint, test).
- Emulator (Android, Expo Go, `npx expo start --go --android` in background; stop only processes the agent started): real v11 → v12 migration without wiping (**never** `adb shell pm clear`); the emulator already has revealed EN Decisions (PROGRESS session 059), so no clock change should be needed. Screenshots `docs/evidence/review-process-reflection/{es,en}-NN-*.png`: 01 collapsed panel on a revealed Review, 02 expanded form, 03 empty-save error, 04 saved read-only, 05 revealed history detail. iOS not verified.

### Negative Checks

1. Remove `process_reflection_immutable` from V12 → immutability DB test fails.
2. Drop the `revealed_at IS NOT NULL` condition from the repository guard and the trigger → "only after reveal" service and DB tests fail.
3. Remove the crisis check from `saveProcessReflection` → service crisis test fails.
4. Change `alternatives` limit to 600 → limit test fails.
5. Render `ProcessReflectionPanel` in the `recorded` state of `BlindReviewScreen` → flow "not before reveal" assertion fails.
6. Add a reflection count to `loadCalibration` (e.g. read `process_reflection`) → D9 equality/grep guard fails.
7. Preselect `mixed` in `AttributionSelector` → "no radio checked" flow assertion fails.
8. Remove `ON DELETE CASCADE` from V12 → `decision-delete` cascade test fails (FK violation or leftover row).

Record the failing count per check; revert leaving `git diff --stat` identical.

## Evidence To Capture

- `./init.sh` summary, focused jest output, N1–N8 table, ES/EN screenshots (or documented device blocker), in `docs/evidence/review-process-reflection/evidence.md`; `feature_list.json` evidence line; `PROGRESS.md` session entry, schema v12 in verified state, D1/D3/D5/D7 in open items, next migration v13 in obligations.

## Validator Checklist

- [ ] Docs (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`) updated first and consistent with code.
- [ ] V12 append-only, SQL per D1; V1–V11 untouched; pins bumped without relaxing assertions.
- [ ] Optional, at least one answer, limits, once only, only after the reveal, immutable; archived per D5.
- [ ] Crisis gate in service and screen; no network, logs, telemetry, notifications or LLM.
- [ ] Not used in any metric (D9 tests); `BlindReviewRevealView` and `CalibrationView` unchanged.
- [ ] Neutral UI, tokens from `@/theme`, no `%`, ES/EN complete; flow test ES/EN.
- [ ] Negative checks executed and reverted; guards green; `./init.sh` passes.
- [ ] `feature_list.json`, `PROGRESS.md`, evidence updated; D1, D3, D5, D7 listed for human review in the PR.
