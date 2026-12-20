# Feature Implementation Spec: A Canica can be committed as a bounded Experiment

## Source Feature

- `id`: canica-experiment-framing
- `area`: decision
- `depends_on`: commit-canica-decision (accepted), blind-review-reveal (accepted). Base: `b77e5e4` (`main` with `engine-iatrogenics-signal` merged; schema v9, `ENGINE_VERSION = '0.10.0'`).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment). Verification: (1) spec with the domain rules updated first (`docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`); (2) service tests: optional fields (all or none), length limits, crisis gate, only offered for Canica, sealed and immutable; migration with the next schema version and `deleteAllData` unchanged or extended; (3) the reveal shows the Experiment block; flow tests ES and EN; emulator walkthrough with screenshots; (4) `./init.sh` passes.
- Branch `feature/canica-experiment-framing`. Spec written in English (repository document language per `AGENTS.md`).

## Goal

When committing a **Canica** through `/commit/[id]`, the user can optionally frame the Decision as an **Experiment** (`CONTEXT.md`): **what they want to learn**, a **cost cap** (the most they are willing to spend on the test: money, time, effort) and a **stop rule** (when or on which signal they stop). The three parts are free text, all three or none. They are sealed in the same `sealDecision` transaction as the rest of the Sealed Reasoning, are immutable (DB trigger), stay hidden by the anti-hindsight shield and appear in the Blind Review reveal ("What you thought · Day 0") and therefore in the revealed history detail, which reuses the same component.

## Non-Goals

- Offering the Experiment for Ventanas (the service and the DB reject it).
- Engine changes, new Facts, `ENGINE_VERSION` bump, LLM prefill/drafting of the Experiment, proxy calls.
- Parsing or validating the cost cap as a number/currency, comparing it with L_max, date pickers, reminders or notifications at the stop rule, tracking spent cost.
- Showing the Experiment (or a `hasExperiment` flag) in Active, Check-in, Reevaluation, the Blind Review form, Calibration or the unrevealed history; widening those DTOs.
- New beta telemetry events or properties.
- Editing an Experiment after committing; any change to the Barbell or Ventana gate behavior.

## Job Story

When I commit a reversible, cheap-to-fail Decision (Canica),
I want to state what I am trying to learn, how much I am willing to spend and when I will stop,
so the test stays a small bounded loss that buys information, and in the Blind Review I can compare that framing with what happened.

## Users And Permissions

- Local user with the disclaimer accepted (route already in `Stack.Protected`). No accounts, no network.

## Acceptance Scenarios

1. **Offered only for Canica.** Given an `evaluated` Canica Dilemma, when the user opens `/commit/[id]`, then a collapsed `commit-experiment` card shows a "Frame as an Experiment" toggle (`commit-experiment-toggle`) marked optional; expanding it shows three fields (`commit-experiment-learning-input`, `-cost-cap-input`, `-stop-rule-input`). Given a Ventana Dilemma, the card is not rendered at all.
2. **Optional.** Given the card collapsed, or expanded with the three fields empty/whitespace, when the user seals, then the Decision has `experiment_learning`, `experiment_cost_cap`, `experiment_stop_rule` all `NULL` and the committed state shows no Experiment note.
3. **Commit with Experiment.** Given the three parts filled ("Si alguien pagaría por el taller", "20 € y dos tardes", "Paro si tras dos sesiones no me engancha"), when the user seals, then in one transaction the three trimmed texts are stored and the committed state shows `commit-done-experiment` (template note, **no user text**).
4. **All or none, length.** Given one or two parts filled, or a part over its limit after `trim`, when sealing, then `commit.errors.experiment_incomplete` / `experiment_learning_too_long` / `experiment_cost_cap_too_long` / `experiment_stop_rule_too_long` is shown and nothing is written.
5. **Crisis gate.** Given crisis text in any Experiment part, when sealing, then the app navigates to `/help-resources` and writes nothing (screen and service via `commitTextsHaveCrisisSignal`).
6. **Service does not trust the UI.** Given a direct `commitVentanaDecision` call with Experiment content, then `CommitValidationError('experiment_not_canica')` and nothing is written. Given a raw `INSERT` into `decision` with class `ventana` and Experiment columns, or a partial Experiment, then the DB aborts with `decision_experiment_invalid`; a blank part (`'  '`) fails the column CHECK. (SQL shape pre-checked by the planner in `node:sqlite`: valid Canica insert ok, Ventana/partial → `decision_experiment_invalid`, blank → CHECK, `UPDATE` → `sealed_reasoning_immutable`.)
7. **Sealed and immutable.** Given a committed Decision (with or without Experiment), when any `UPDATE` touches an `experiment_*` column (including `NULL` → text), then SQLite aborts with `sealed_reasoning_immutable`.
8. **Collapsing hides and does not send.** Given text typed and the card collapsed again, when sealing, then no `experiment` is submitted, scanned or stored (`NULL`s); expanding again restores the in-memory text.
9. **Shield.** Given a committed Decision with Experiment, before the Actual Outcome is revealed, then no Experiment text appears in the committed state, Active, Check-in, the Blind Review form or the unrevealed history detail.
10. **Reveal.** Given the Blind Review recorded and revealed, then "What you thought · Day 0" shows `blind-review-reveal-experiment` (chip `EXPERIMENTO` / `EXPERIMENT`, labels for learning, cost cap, stop rule and the three user texts); without Experiment the block is absent. The revealed history detail shows the same block.
11. **Language and privacy.** In EN all copy, labels, placeholders, a11y labels and errors are English; user text is never translated; nothing of the Experiment goes to `console.*`, AsyncStorage, route params or network.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md` (commit, shield, crisis, sealing triggers, migrations, `deleteAllData` rules), `CONTEXT.md` (Canica, Experiment), `docs/build-brief.md` (goal 2 "speed up Canicas (Experiment approach)"), `docs/domain-model.md` (Decision entity, commit gate, example 1 "Quick Canica"), `docs/risks-and-open-questions.md` (Decided section), `DESIGN.md` (emerald = Canica/Experiment), `docs/design/source/stitch/` (no Experiment mockup; reference only).
- `src/decision/commit.ts` (paths, `COMMIT_LIMITS`, `commitTextsHaveCrisisSignal`, `validateBarbellInput`/`barbellToSeal` pattern, `SealParams`, `sealDecision`), `src/decision/components/CommitCanicaScreen.tsx` (`prepare`, `seal`, `commit-done-barbell`), `BarbellFields.tsx`.
- `src/db/migrations.ts` (latest **v9**; v1 `decision` table, `decision_sealed` trigger lists explicit columns, so new columns are **not** covered by it), `src/db/decisionRepository.ts`, `src/db/records.ts` (`NewDecision` derived from `DecisionRecord`), `src/db/__tests__/{migrations,sealed-immutability,repositories,wipe-database}.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts` (pins `LATEST_VERSION` to 9).
- `src/review/reveal.ts` (`BlindReviewRevealView.original`), `src/review/components/BlindReviewReveal.tsx` (reused by `src/history/components/HistoryDetailScreen.tsx`), `src/components/ui/Chip.tsx` (tones `convex | heuristic | ruin | neutral`), `src/i18n/locales/en.ts` (`commit.*`, `review.reveal.*`).
- Flow tests: `src/__tests__/{commit-canica,commit-barbell,commit-ventana,blind-review-reveal,decision-history,full-cycle}.test.tsx`; seeders `src/db/testing/fixtures.ts`, `src/history/testing/seedHistory.ts`, `src/privacy/testing/seedUserData.ts`.

### Existing Patterns To Follow

- Barbell (`decision-barbell-structure`): optional section component, pure validator after the path validator, `…ToSeal` normalizing to `NULL`, hidden section not sent, template note in the committed state.
- Migrations: append-only `ALTER TABLE … ADD COLUMN` (v7–v9), per-version test in `migrations.test.ts` asserting preserved rows and schema objects.

### Current Gaps

- No "experiment" anywhere in `src/` or `app/`. `decision_sealed` does not protect columns added later; `ADD COLUMN` cannot add a cross-column table CHECK, so shape and immutability need triggers.

## Technical Approach

**Planner decisions** (non-interactive; **[human review]** = confirm in the PR; the recommended default is what gets implemented):

- **D1 [human review]** — Storage: three nullable columns on `decision` in **migration v10** (`experiment_learning`, `experiment_cost_cap`, `experiment_stop_rule`, each `TEXT` with column CHECK `… IS NULL OR trim(…) <> ''`), plus trigger `decision_experiment_shape` (`BEFORE INSERT ON decision WHEN NOT (all three NULL OR (all three non-NULL AND NEW.reversibility_class = 'canica'))` → `RAISE(ABORT, 'decision_experiment_invalid')`) and trigger `decision_experiment_sealed` (`BEFORE UPDATE OF experiment_learning, experiment_cost_cap, experiment_stop_rule ON decision` → `RAISE(ABORT, 'sealed_reasoning_immutable')`). `decision_sealed` is **not** edited (published migration). Rejected alternative: a `decision_experiment` child table (a later `INSERT` after commit would add sealed content after the fact unless guarded further). Existing rows read `NULL` (no backfill).
- **D2** — Optional, all three or none: all empty after `trim` → no Experiment (`NULL`×3); 1–2 filled → `experiment_incomplete`. Limits in `COMMIT_LIMITS`: `experimentLearning: 300`, `experimentCostCap: 200` (as L_max), `experimentStopRule: 300`. No numeric/currency parsing of the cost cap.
- **D3** — Contract: `CommitExperimentInput { learning: string; costCap: string; stopRule: string }`; `CommitInput.experiment?: CommitExperimentInput | null` (inherited by `VentanaCommitInput` so the Ventana path can reject it). Pure `validateExperimentInput(reversibilityClass, input)`: no content → `null`; content with class `ventana` → `experiment_not_canica`; then D2. Called after `validateBarbellInput` in both paths (service) and in the screen's `prepare`. `experimentToSeal(input)` → `{ experimentLearning, experimentCostCap, experimentStopRule }` trimmed or all `null` (never `''`). `SealParams` and `decisions.create` gain these.
- **D4** — Crisis: `commitTextsHaveCrisisSignal` adds `input.experiment?.learning/costCap/stopRule` (both paths, before validation; only what is submitted is scanned).
- **D5 [human review]** — Only for Canica = the recomputed **Dilemma** class is Canica (the `commitCanicaDecision` path). A Canica Option inside a Ventana Dilemma does not get the Experiment (the Decision is sealed as `ventana`). Independent of the Barbell: a Canica with a Barbell Signal may have both.
- **D6 [human review]** — UI: collapsed by default (keeps the Canica commit fast, build-brief goal 2); `GhostButton` toggle "Plantear como Experimento" / "Frame as an Experiment" ↔ "Quitar el Experimento" / "Remove the Experiment". Collapsed = not sent (D7 pattern of Barbell). Component `src/decision/components/ExperimentFields.tsx`; position after the Barbell section and before the Criterion. Chip `EXPERIMENTO`/`EXPERIMENT` in `convex` tone (emerald per `DESIGN.md`); no coral.
- **D7 [human review]** — Shield: the stop rule and cost cap stay hidden until the reveal like the Containment Plan (feature text: "sealed with the rest and shown in the reveal"). Showing them during Check-ins would require widening `CheckinView` and changing the shield rule first; out of scope (candidate follow-up).
- **D8** — Committed state: template note `commit.done.experiment` ("Experiment sealed: you will see what you wanted to learn, your cost cap and your stop rule when you reveal the Blind Review."), no user text.
- **D9** — Reveal DTO: `BlindReviewRevealView.original.experiment: { learning: string; costCap: string; stopRule: string } | null` (`null` unless all three columns are non-null). `DecisionRecord.experiment: DecisionExperiment | null`; `NewDecision.experiment?: DecisionExperiment | null` (optional, default `null`, so seeders keep compiling). `BlindReviewReveal` renders a sub-block inside the "original" card after the Containment Plan and before the sealed Evaluation.
- **D10** — `deleteAllData` code unchanged (columns live in `antifragile.db`, wiped as a file); its test's pinned `LATEST_VERSION` becomes 10. `decision-delete` unchanged (row delete takes the columns).
- **D11** — Copy: no `%`, no confidence figures in `commit.experiment.*` and `review.reveal.experiment.*`; the intro explains a cheap, bounded test whose value is what it teaches (Taleb tinkering), cost cap ≤ what you can afford to lose, stop rule bounds time as well as money.

## Expected File Changes

- `src/db/migrations.ts` — add `V10` + `{ version: 10, sql: V10 }` (doc comment `canica-experiment-framing`, D1).
- `src/db/records.ts`, `src/db/decisionRepository.ts`, `src/db/index.ts` — `DecisionExperiment`, row mapping, insert.
- `src/decision/commit.ts`, `errors.ts`, `index.ts` — D2–D4 (codes `experiment_incomplete`, `experiment_learning_too_long`, `experiment_cost_cap_too_long`, `experiment_stop_rule_too_long`, `experiment_not_canica`).
- `src/decision/components/ExperimentFields.tsx` (create), `CommitCanicaScreen.tsx` (state, toggle, `prepare`, `commit-done-experiment`).
- `src/review/reveal.ts`, `src/review/components/BlindReviewReveal.tsx` — D9.
- `src/i18n/locales/es.ts`, `en.ts` — keys below.
- Tests: `src/decision/__tests__/commit-experiment.test.ts` (create), `src/db/__tests__/migrations.test.ts`, `sealed-immutability.test.ts`, `repositories.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/review/__tests__/reveal.test.ts` (update), `src/__tests__/commit-experiment.test.tsx` (create, `renderRouter`), `blind-review-reveal.test.tsx` / `decision-history.test.tsx` (update exact-key/DTO assertions if they pin `original`).
- Docs: see Durable Documentation Impact; `docs/evidence/canica-experiment-framing/`.

## Visual Design Impact

- UI: yes. Tokens from `@/theme`; Card 16px radius; `TextField` multiline with `maxLength`; targets ≥ 44pt; emerald chip; no glow/animation. States: absent (Ventana) / collapsed / expanded / error in footer / committed note / reveal block present or absent. ES ~30% longer: no fixed widths. No new design artifact.

## Durable Documentation Impact (update these **first**, before code)

- `CONTEXT.md`: **update** Experiment — "Optional framing of a Canica at commit: what you want to learn, Cost Cap (the most you will spend on the test) and Stop Rule (when or on which signal you stop). All three or none; sealed with the Sealed Reasoning and shown only in the reveal. Not available for Ventanas."
- `docs/domain-model.md`: **update** Decision row ("Experiment (learning / cost cap / stop rule, optional, Canica only)"); Commit gate "Canica: … + optional Experiment"; commit order "… → Barbell → Experiment → sealing"; Sealed Reasoning includes the Experiment; reveal shows it.
- `CONSTRAINTS.md`: **update** (a) commit rule: Experiment sealed only through `commitCanicaDecision` (recomputed Canica class), all three or none, whitespace → `NULL`, `experiment_not_canica` in the Ventana path, DB triggers `decision_experiment_shape`/`decision_experiment_sealed`; (b) sealing-triggers rule: add `decision_experiment_*` to the list that must not be relaxed; (c) shield rule: add "the Experiment parts" to every "never" list and `original.experiment` to what `BlindReviewRevealView` may carry; (d) crisis rule: `commitTextsHaveCrisisSignal` includes the submitted Experiment parts.
- `ARCHITECTURE.md`: **update** local data inventory / schema version v10 and `src/decision` sealing the optional Experiment.
- `docs/architecture/modules.md`: **update** `src/decision/`, `src/review/`, `src/db/` sections. `docs/risks-and-open-questions.md`: **add** D1–D11 under Decided. `AGENTS.md`, `DESIGN.md`, `docs/build-brief.md`: not needed (no workflow/token/goal change).

## Product Rules Impact

- Deterministic Engine / LLM never classifies: **applies (untouched)** — no Engine change; `purity.test.ts` green; the Experiment does not alter class or Signals.
- Ventana gate: **applies** — Experiment never offered or accepted for Ventana; gate unchanged (`commit-ventana.test.tsx` green + new rejection test).
- Sealed Reasoning immutable and hidden: **applies** — same transaction, `decision_experiment_sealed` trigger, shield DTOs unchanged, reveal-only display.
- No invented probabilities: **applies** — cost cap is user text; no `%`/computed figures (catalog check).
- Dilemma content on device: **applies** — no network, logs or route params.
- Crisis interruption: **applies** — D4 in service and screen.
- i18n ES/EN: **applies** — new keys: `commit.experiment.{title, chip, intro, optional, open, close, learning.{label,hint,placeholder}, costCap.{label,hint,placeholder}, stopRule.{label,hint,placeholder}}`, `commit.done.experiment`, `commit.errors.{experiment_incomplete, experiment_learning_too_long, experiment_cost_cap_too_long, experiment_stop_rule_too_long, experiment_not_canica}`, `review.reveal.experiment.{title, chip, learningLabel, costCapLabel, stopRuleLabel}`.
- `CONSTRAINTS.md` rules touched: commit (`markCommitted` first, recomputed class per path), sealing triggers/CHECKs, anti-hindsight shield, crisis gate, published migrations never edited, no SQLite time defaults, `?` parameters, new store → `deleteAllData` (no new store; test constant only), i18n and UI literals, `@/theme` colors and restricted coral, `Clock` injection, no user content in logs.

## Implementation Plan

1. Docs first (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`).
2. Migration v10 + repository + migration/immutability/repository tests.
3. Service (`commit.ts`, errors) with unit tests.
4. `ExperimentFields` + screen integration; reveal DTO + component.
5. i18n; flow test; remaining docs; negative checks; emulator; evidence; `./init.sh`.

## Implementation Tasks

- [ ] Doc updates listed above (before code).
- [ ] V10 SQL with column CHECKs and the two triggers; `LATEST` = 10 in tests.
- [ ] `DecisionExperiment` in record/repository (optional in `NewDecision`).
- [ ] `validateExperimentInput`, `experimentToSeal`, crisis scan, codes, limits; wired in both paths after Barbell.
- [ ] `ExperimentFields` (testIDs from scenarios) and screen (toggle, send only expanded + Canica, `commit-done-experiment`).
- [ ] `original.experiment` in `loadRevealedReview`; `blind-review-reveal-experiment` block with `-learning`, `-cost-cap`, `-stop-rule` testIDs.
- [ ] ES/EN keys; tests; evidence; `feature_list.json` and `PROGRESS.md`.

## Verification Plan

- Unit `src/decision/__tests__/commit-experiment.test.ts` (node:sqlite, `createFixedClock`): `validateExperimentInput` (none, whitespace, 1 or 2 parts → incomplete, limits 301/201/301 → too_long, ventana with content → `experiment_not_canica`); `commitCanicaDecision` seals trimmed texts / `NULL`×3; crisis in each part → `CrisisSignalError`, zero rows in `decision`/`assumption`/`blind_review`, Dilemma still `evaluated`; `commitVentanaDecision` with Experiment → rejected without writing; Canica + Barbell + Experiment together.
- DB: `migrations.test.ts` v9→v10 keeps rows (`experiment_*` `NULL`), schema lists gain the two triggers, empty → v10; `sealed-immutability.test.ts` adds the three columns (`NULL`→text and text→text abort); `repositories.test.ts`: ventana + Experiment, partial, blank → `decision_experiment_invalid`; `deleteAllData.test.ts`/`wipe-database.test.ts` at v10.
- Reveal: `reveal.test.ts` exact keys of `original` include `experiment`; `null` without Experiment; no content in non-`ready` states.
- Flow `src/__tests__/commit-experiment.test.tsx` (`renderRouter`, offline, ES and EN): scenarios 1–5, 8–11 (Canica commit → Active → day-30 Review record → reveal shows the block; history detail revealed shows it; before reveal `allText()`/`allInputValues()` contain none of the texts).
- No regression: `commit-canica`, `commit-barbell`, `commit-ventana`, `commit-ruin-block`, `blind-review-reveal`, `decision-history`, `full-cycle` flows; guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, i18n `catalogs`, engine `purity`, `no-db-time-defaults`.
- Focused: `npx jest src/decision src/db src/review src/privacy src/__tests__/commit-experiment.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/decision-history.test.tsx src/i18n`.
- Gate: `./init.sh`.
- Emulator (agent-executable): `%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe -avd Medium_Phone_API_36.1`, `npx expo start --go --android` in background; screenshots via `adb exec-out screencap -p` to `docs/evidence/canica-experiment-framing/{es,en}-NN-*.png`: (01) collapsed card, (02) expanded, (03) incomplete error, (04) committed note, (05) Ventana without card, (06) reveal block (use a Decision whose Review is available; if the 30-day wait cannot be reached on device, capture 01–05 and record the reveal as covered by the flow test). Existing v9 data must migrate to v10 without a wipe; **never** `adb shell pm clear`. Stop only processes the agent started; on environment failure record a pending device step in `feature_list.json` and `PROGRESS.md`. iOS not verified.

### Negative Checks

1. Render `ExperimentFields` for Ventana too → scenario 1 (Ventana absent) fails.
2. Make the Experiment mandatory → optional cases fail.
3. Drop `experiment_not_canica` from the Ventana path → scenario 6 service test fails.
4. Remove the Experiment parts from `commitTextsHaveCrisisSignal` → crisis tests fail.
5. Remove `decision_experiment_sealed` from V10 → immutability tests fail.
6. Do not normalize whitespace to `NULL` → empty-values test fails (the column CHECK rejects the blank text).
7. Render the learning text in `commit-done` → shield flow test fails.
8. Omit `experiment` from `original` in `loadRevealedReview` → reveal unit and flow tests fail.

Record failures per check; revert leaving `git diff --stat` identical.

## Evidence To Capture

- `./init.sh` summary, focused jest output, N1–N8 table, ES/EN screenshots (or documented device blocker) in `docs/evidence/canica-experiment-framing/evidence.md`; `feature_list.json` evidence line; `PROGRESS.md` session entry and schema v10 in the verified state.

## Validator Checklist

- [ ] Docs (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`) updated and consistent with code.
- [ ] v10 is append-only; v1–v9 untouched; triggers enforce shape, Canica-only and immutability.
- [ ] Experiment only offered and accepted for Canica; all three or none; never `''`.
- [ ] Crisis gate covers the three parts in service and screen.
- [ ] Shield: no Experiment text before reveal anywhere; reveal and revealed history show it.
- [ ] No Engine/LLM/telemetry change; no `%`; colors from `@/theme`; no coral.
- [ ] Negative checks executed and reverted; guards green; `./init.sh` passes.
- [ ] `feature_list.json`, `PROGRESS.md`, evidence updated; D1/D5/D6/D7 listed for human review in the PR.
