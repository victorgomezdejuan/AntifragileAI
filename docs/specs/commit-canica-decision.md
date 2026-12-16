# Feature Implementation Spec: The user commits a Canica as a Decision

## Source Feature

- `id`: commit-canica-decision
- `area`: decision
- `depends_on`: [`evaluation-screen`] (`accepted`; base `a367ae5`, `./init.sh` 55 suites / 1020 tests)
- `status`: not_started (at planning time, 2026-12-09; GitHub issue #21, branch `feature/commit-canica-decision`, worktree `../AntifragileAI-worktrees/commit-canica-decision`)
- `source`: `feature_list.json` (verification: "Gate tests: rejects 1 or 5 Assumptions, none Key or no Criterion", "Test: the Sealed Reasoning cannot be edited after the commit"; note: "Visual reference: 2_convexity_debiasing_lab.png with a fixed 30-day horizon.")

## Goal

From the Evaluation of an `evaluated` Dilemma whose class is **Canica**, the user opens "Commit Decision", chooses an Option (including the status quo), writes the Success Criterion, their Initial Confidence (integer 0–100, typed by the user) and 2–4 Assumptions with Key/Secondary weight (at least one Key). When pressing "Seal and commit", in **one** transaction: the Dilemma moves to `committed`, the `active` Decision is created with the Sealed Reasoning (confirmed Facts and the Evaluation recomputed with the current `ENGINE_VERSION`, in JSON), its `intact` Assumptions and its Blind Review `Scheduled` for day 30. From then on nothing of the Sealed Reasoning can be edited or is shown in the app (`blind-review-reveal` will show it). A Ventana **cannot** be committed through this path.

## Decisions (non-interactive session: recommended option + reason; also in `docs/risks-and-open-questions.md`)

- **D1 — Canica only; the gate is recomputed in the service.** `commitCanicaDecision` reloads the confirmed Facts, runs `evaluate()` and requires `evaluation.reversibility.class === 'canica'` (Canica Dilemma = all its Options Canica, R1); if it is Ventana it throws `DecisionNotCommittableError('not_canica')` without writing. The UI only offers the button with the Canica class, but the service does not trust the UI. **Reason**: non-negotiable rule "no Ventana without Pre-mortem, Containment and bounded L_max"; the table CHECK only covers Pre-mortem/Containment, not L_max. A Ventana's Evaluation shows a note (`evaluation.commit.ventanaPending`) and no button; `commit-ventana-gate` will replace it.
- **D2 — State in the `WHERE`.** New `dilemmaRepository.markCommitted(id, factsConfirmedAt)`: `UPDATE dilemma SET status = 'committed', updated_at = ? WHERE id = ? AND status = 'evaluated' AND facts_confirmed_at = ?`, run **first** inside the transaction; if no row changes → `DecisionNotCommittableError('not_evaluated')` and ROLLBACK. `facts_confirmed_at` must be the one read when evaluating: if the Facts were reconfirmed in between, a stale Evaluation is not sealed. **Reason**: `markEvaluated`/`discard` pattern; after that `UPDATE`, the `option_sealed`, `option_facts_sealed_*` and `dilemma_text_sealed` triggers already protect what is sealed.
- **D3 — What is sealed.** `sealed_facts_json` = the `DilemmaFacts` from `loadConfirmedFacts` (all Options, exact Engine input); `sealed_evaluation_json` = the full `evaluate(facts)`; `engine_version` = `evaluation.engineVersion`; `reversibility_class = 'canica'`; `l_max` = `lMax.text` of the chosen Option's Facts (trimmed; it may be `''`, the column is `NOT NULL`); `pre_mortem`, `containment_plan`, `barbell_*` = `NULL` (Barbell is `decision-barbell-structure`). Without changing `ENGINE_VERSION`.
- **D4 — No migration.** Schema v1 already has `decision`, `assumption`, `blind_review` with their sealing triggers. No INSERT triggers are added (Assumptions or `option_facts` after the commit): the only new writer is this service and what is sealed is the JSON copy, not the editable tables. **Reason**: avoid colliding with `llm-explanations` (PR #23, adds v3 `evaluation_explanation`). If the implementer finds that a migration is essential, they use a contiguous **v3** on this base and record in `PROGRESS.md` that whichever merges second (this one or `llm-explanations`) renumbers to v4.
- **D5 — Blind Review scheduled on commit.** In the same transaction: `blind_review` with `scheduled_for = decision.committedAt + REVIEW_HORIZON_DAYS * DAY_MS` (`REVIEW_HORIZON_DAYS = 30`, `DAY_MS` from `src/lib/clock.ts`; fixed ms, no calendar or time zone). No notification (`review-reminder`). **Reason**: the `Scheduled` state starts at the commit and `scheduled_for` is immutable by trigger: day 30 is fixed only once from the `Clock`.
- **D6 — Validation (pure, `validateCommitInput`, first code).** Option: required and belonging to the Dilemma (`option_missing`, `option_not_in_dilemma`). Criterion: trimmed, 1–300 characters (`criterion_empty`, `criterion_too_long`). Confidence: integer 0–100 (`confidence_missing`, `confidence_invalid`; the UI converts the text with `parseConfidence`: only `^\d{1,3}$` and ≤ 100; no default value so as not to anchor). Assumptions: 2–4 (`assumptions_count`), each text trimmed 1–200 (`assumption_empty`, `assumption_too_long`), ≥ 1 `key` (`assumption_key_missing`). Texts are stored trimmed, in order (`position` 0..n-1), state `intact`. Error `CommitValidationError(code, index?)` without content.
- **D7 — Assumptions UI.** Starts with 2 empty rows; "Add Assumption" up to 4; "Remove" disabled with 2. Weight per row with a Key/Secondary segmented selector (`accessibilityRole="radio"`, default Secondary: the user marks the Key one, no nudging). The LLM's candidate Assumptions are **not** prefilled (the prefill lives only in memory and is not persisted; out of scope).
- **D8 — Route and exit.** `app/commit/[id].tsx` (numeric id only, inside `Stack.Protected`, title `commit.title`). After committing, the same screen moves to a "Decision committed" state (anti-hindsight shield): it explains that the Reasoning is sealed and hidden until the Actual Outcome is recorded in the day-30 Review, **without** showing Criterion, Confidence, Assumptions or Evaluation; "Back to Intake" button (`router.dismissTo('/')`). Back from that state also goes to Intake. **Reason**: "Active" is still a placeholder (`active-decisions-list`) and the Evaluation of a `committed` one already shows "unavailable".
- **D9 — Mutex in `withTransaction`.** `PROGRESS.md` obligation: per-connection queue (`WeakMap<SqlDatabase, Promise<unknown>>`) that serializes transactions; a failure does not block the queue. Transactions are **not** nested (they would deadlock): document it. The UI also disables the button during the commit.
- **D10 — No new store.** Everything goes to `antifragile.db`, which `deleteAllData` already deletes as a file (its tests seed `decision`, `assumption`, `blind_review`). AsyncStorage is not touched.

## Non-Goals

- Ventana gate, long press, Pre-mortem/Containment/bounded L_max (`commit-ventana-gate`); Barbell (`decision-barbell-structure`).
- Active list, Validity, Check-ins (`active-decisions-list`, `assumption-checkin`); notifications (`review-reminder`); recording/revealing the Actual Outcome (`blind-review-*`).
- Prefill of candidate Assumptions, LLM explanations, crisis, 60/90 horizons, migrations, Engine or `ENGINE_VERSION` changes, deleting Decisions.

## Job Story

When my Dilemma is a Canica and I already know which Option I am going to try,
I want to commit it in under two minutes with a criterion, my confidence and the assumptions it depends on,
so that in 30 days I can compare what I thought with what happened without rewriting my reasoning.

## Acceptance Scenarios

1. **Happy-path commit (integration)**: Given an `evaluated` Canica Dilemma ("¿Pruebo un curso de cerámica?", Option "Apuntarme" + status quo). When on `/evaluation/<id>` the user presses "Comprometer Decisión" (Commit Decision), chooses "Apuntarme", writes the Criterion, `70`, two Assumptions (one Key) and presses "Sellar y comprometer" (Seal and commit). Then they see the "Decision committed" state; in the database: `dilemma.status = 'committed'`, one `active` `canica` `decision` with `initial_confidence = 70`, `engine_version = ENGINE_VERSION`, `sealed_evaluation_json` equal to `evaluate(facts)`, 2 `intact` `assumption`s in order and `blind_review.scheduled_for = committed_at + 30 * DAY_MS`. "Back to Intake" goes to `/` and the Dilemma no longer appears in Drafts, Evaluated or Discarded.
2. **Gate (service)**: 1 and 5 Assumptions → `assumptions_count`; none Key → `assumption_key_missing`; empty or whitespace-only Criterion → `criterion_empty`; also `criterion_too_long`, `confidence_missing`, `confidence_invalid` (-1, 101, 50.5), `assumption_empty`, `assumption_too_long`, `option_missing`, `option_not_in_dilemma`. In all cases nothing is written (same state and row counts).
3. **Gate (UI)**: with an incomplete form, "Seal and commit" shows the error of the first code (i18n text, `accessibilityRole="alert"`) and does not navigate; "Add Assumption" disappears/is disabled with 4 rows and "Remove" with 2.
4. **A Ventana is not committed**: Given an `evaluated` Ventana Dilemma. Then its Evaluation does not show "Commit Decision" and does show the `ventanaPending` note; opening `/commit/<id>` shows "unavailable"; the service throws `DecisionNotCommittableError('not_canica')` without writing.
5. **Non-committable states**: `draft`, `discarded`, `committed` (second commit), nonexistent id, `/commit/abc` → "unavailable" / `DecisionNotCommittableError('not_evaluated')`; Facts reconfirmed after loading (different `facts_confirmed_at`) → `not_evaluated`, full ROLLBACK.
6. **Immutable Sealed Reasoning**: after committing, an `UPDATE` of any sealed column of `decision` and of `text`/`weight` of `assumption` aborts with `sealed_reasoning_immutable`; `confirmFacts`, `saveDraft` and `discardDilemma` on the Dilemma throw their "not editable" error and change nothing; `option_facts`/`option` do not change; repositories do not expose editing functions; `/facts/<id>` and `/evaluation/<id>` show "unavailable".
7. **Hidden**: after committing, no text in the app (final state, Intake, Evaluation) contains the entered Criterion, Confidence or Assumptions.
8. **Atomicity**: if inserting an Assumption or the Review fails (a `db.run` double that throws), no Decision remains and the Dilemma stays `evaluated`.
9. **Disclaimer gate, bilingual, offline, privacy**: without the disclaimer accepted `/commit/1` redirects to `/onboarding`; in EN all copy is in English and user content is untranslated; the flow does not call `fetch`; no content in `console.*`, AsyncStorage, routes or errors.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (`commit-canica-decision` obligations: `option_facts` INSERT trigger, sealing with `evaluate()`, mutex), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md` (routes, `src/db`, `src/intake`).
- `src/db/{migrations,decisionRepository,assumptionRepository,blindReviewRepository,dilemmaRepository,records,transaction,index}.ts`, `src/db/testing/fixtures.ts`, `src/db/__tests__/sealed-immutability.test.ts` (already covers triggers on seeded rows).
- `src/intake/{evaluation,facts,index}.ts`, `src/intake/components/EvaluationScreen.tsx`, `src/engine/{evaluate,reversibility}.ts`, `src/lib/clock.ts` (`DAY_MS`).
- `app/_layout.tsx`, `app/evaluation/[id].tsx` (`parseId`), `app/(tabs)/active.tsx` (placeholder), `src/components/ui/{index,TextField}.tsx`, `src/i18n/locales/es.ts` (blocks), `src/__tests__/evaluation-screen.test.tsx` (pattern `renderRouter`, simulated `fetch`, `PAST` clock), `src/privacy/__tests__/deleteAllData.test.ts`, `docs/design/source/stitch/2_convexity_debiasing_lab.png`.

### Existing Patterns To Follow

- Service without React that receives `db` and `Clock`, validates first, transaction with the state in the `WHERE` of the first `UPDATE`, errors with code and ids (`src/intake/facts.ts` `confirmFacts`, `discard.ts`).
- Screen with `useFocusEffect` + `loading`/`ready`/`unavailable` states, fixed footer with `SafeAreaView` (`EvaluationScreen`); thin route with `parseId`.
- Flow tests with `renderRouter`, `await fireEvent.*`, `saveDisclaimerAcceptance(0)`, a `fetch` that rejects and `expect(fetchMock).not.toHaveBeenCalled()`.

### Current Gaps

- There is no `evaluated → committed` transition or commit service; `withTransaction` without a mutex; `src/decision/` does not exist; `.expo/types/router.d.ts` does not know `/commit/[id]` (regenerate with `npx expo start --port 8082`, without editing it by hand).

## Technical Approach

New module `src/decision/` (services without React + components), which imports from `@/db`, `@/engine`, `@/intake` (`loadConfirmedFacts`) and `@/lib/clock`.

- `src/decision/commit.ts`: `REVIEW_HORIZON_DAYS = 30`, `COMMIT_LIMITS = { criterion: 300, assumption: 200, minAssumptions: 2, maxAssumptions: 4 }`, `parseConfidence(text): number | null`, `validateCommitInput(optionIds, input)` (pure), `loadCommitForm(db, dilemmaId)` → `{ dilemma, options (own ones by position, status quo last) } | null` (null if not `evaluated`, without Facts or not Canica), and `commitCanicaDecision(db, clock, dilemmaId, input): Promise<{ decisionId }>` with `input = { chosenOptionId, successCriterion, initialConfidence, assumptions: { text, weight }[] }`. Order: load Dilemma (`evaluated`, otherwise `not_evaluated`) → `loadConfirmedFacts` → `evaluate` → `class === 'canica'` (otherwise `not_canica`) → validate → `withTransaction`: `markCommitted(id, factsConfirmedAt)` → `decisions.create` → `assumptions.create` × n → `reviews.create`.
- `src/decision/errors.ts`: `CommitValidationError` (`code`, `index?`) and `DecisionNotCommittableError` (`dilemmaId`, `reason: 'not_evaluated' | 'not_canica'`), messages only with codes and ids.
- `src/decision/components/CommitCanicaScreen.tsx` (+ `AssumptionFields.tsx` if needed): cards in this order — chosen Option (selectable rows `accessibilityRole="radio"`, status quo chip), Success Criterion (multiline `TextField`, `maxLength` 300), Initial Confidence (`TextField` `keyboardType="number-pad"`, `maxLength` 3, `%` suffix in a mono label), Assumptions (D7), Horizon (mono `label-lg` "30 DÍAS" (30 DAYS), no 60/90 selector, sealing note); fixed footer with `PrimaryButton` "Seal and commit" (emerald = Canica) and error. `committed` (D8) and `unavailable` states.
- `EvaluationScreen`: if `view.dilemmaClass === 'canica'`, `PrimaryButton` "Commit Decision" in the footer above "Correct Facts" → `router.push({ pathname: '/commit/[id]', params: { id } })`; if Ventana, note `evaluation.commit.ventanaPending`.
- `src/db/transaction.ts`: D9 mutex. `src/db/dilemmaRepository.ts`: `markCommitted` (D2).

## Expected File Changes

- `src/decision/{commit,errors,index}.ts` — create.
- `src/decision/components/CommitCanicaScreen.tsx` (and optionally `AssumptionFields.tsx`) — create.
- `app/commit/[id].tsx` — create (thin, `parseId` same as `evaluation/[id]`).
- `app/_layout.tsx` — modify: `<Stack.Screen name="commit/[id]" options={{ title: t('commit.title') }} />` inside `Stack.Protected guard={accepted}`.
- `src/intake/components/EvaluationScreen.tsx` — modify: commit button/note.
- `src/db/dilemmaRepository.ts`, `src/db/transaction.ts` — modify (D2, D9).
- `src/i18n/locales/es.ts`, `en.ts` — modify (`commit` block, `evaluation.commit.*`).
- Tests: `src/decision/__tests__/commit.test.ts` (create), `src/__tests__/commit-canica.test.tsx` (create), `src/db/__tests__/transaction.test.ts` (create), `src/db/__tests__/repositories.test.ts` (modify: `markCommitted`), `src/__tests__/evaluation-screen.test.tsx` (modify: button only for Canica).
- Docs: see "Durable Documentation Impact"; `PROGRESS.md`, `feature_list.json`, `docs/evidence/commit-canica-decision/`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens) and `2_convexity_debiasing_lab.png` (illustrative: only cards, fixed horizon and wide button at the bottom; no Pre-mortem, Via Negativa, Barbell, "P(Survival)" or 60/90).
- States: form, validation errors, sending (button disabled), committed (shield), unavailable; in Evaluation: Canica button / Ventana note.
- Color: emerald only for the primary button and the `CANICA` chip; Key/Secondary selector and chosen option with neutrals (`surfaceContainerHighest`, `outline`/`onSurface` border), never coral. Mono (`labelLg`/`labelMd`) for "30 DÍAS" and "CONFIANZA" (CONFIDENCE). Targets ≥ 44 pt; no text < 11 px; no truncation (ES +30 %). No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/decision/` module, route `commit/[id]`, `withTransaction` mutex, status.
- `CONSTRAINTS.md`: update — (a) commit only with `status = 'evaluated' AND facts_confirmed_at = ?` in the `WHERE` of `markCommitted`, first in the transaction, and only if the recomputed `evaluate()` gives Canica (Ventana only through `commit-ventana-gate`); (b) seal `evaluate(loadConfirmedFacts(...))` and its Facts in JSON with its `engineVersion`; (c) **MUST NOT** show in the UI the Criterion, Initial Confidence, Assumptions or the sealed Evaluation/Facts of a Decision before the Actual Outcome is recorded (except what Check-in/Active add about the Assumptions through their feature); (d) `withTransaction` serializes and **MUST NOT** be nested.
- `AGENTS.md`: not needed (no workflow change).
- `docs/architecture/modules.md`: update (routes, `src/db` transaction and `markCommitted`, new `src/decision`). `docs/domain-model.md`: update (Canica commit: what is sealed, the Option's `l_max`, Review scheduled at commit, Ventana excluded). `docs/risks-and-open-questions.md`: D1–D10 under Decided (left by the planner) and close the concurrent transactions row when implementing.

## Product Rules Impact

- Deterministic Engine; the LLM does not classify: **applies** — the gate uses the recomputed `evaluate()`; nothing from the LLM is involved. Test: `commit.test.ts` (Ventana → `not_canica`).
- No Ventana without Pre-mortem/Containment/bounded L_max: **applies** — D1; service and UI tests (scenario 4).
- Sealed Reasoning immutable and hidden: **applies** — D2/D3 + v1 triggers; tests for scenarios 6 and 7.
- No invented probabilities: **applies** — the Confidence is typed by the user, without a default value or a system figure; `%` only appears as a static suffix next to the value the user types. Test: the Confidence field starts empty and without submitting there is no stored Confidence (`confidence_missing`).
- Content on the device: **applies** — no network; `fetch` test and error-privacy test.
- Crisis: n/a (no new text sent or evaluated by the LLM; `crisis-signal-interruption` will cover it).
- i18n ES/EN: **applies** — new keys (ES and EN): `commit.title`, `commit.intro`, `commit.option.label`, `commit.criterion.{label,placeholder,hint}`, `commit.confidence.{label,hint,a11y}`, `commit.assumptions.{label,hint,placeholder,add,remove,weightKey,weightSecondary,a11yWeight}`, `commit.horizon.{label,value,note}` (`{{days}}`), `commit.submit`, `commit.errors.<code>` (the 10 D6 codes + `generic`), `commit.done.{title,body,back}`, `commit.unavailable.{title,back}`, `evaluation.commit.{action,ventanaPending}`.
- `CONSTRAINTS.md` rules touched: `Clock` (dates from `clock`), SQL with `?`, no time defaults in `src/db/`, sealing triggers (not relaxed), migrations (none; D4), `ENGINE_VERSION` (no change), routes in `Stack.Protected`, i18n and literals, colors from `@/theme` and coral, content outside `antifragile.db`, `deleteAllData` (no new store, D10), `await` with `renderRouter`/`fireEvent`, tests outside `app/`.

## Implementation Plan

1. Mutex in `withTransaction` + test; `markCommitted` + repository test.
2. `src/decision/` service and errors + unit tests (gate, sealing, atomicity, immutability).
3. ES/EN i18n; `CommitCanicaScreen`; route and `_layout`; button/note in `EvaluationScreen`; regenerate typed routes with Metro.
4. `renderRouter` flow test; negative checks; emulator; docs and evidence.

## Implementation Tasks

- [ ] `transaction.ts`: per-connection queue; test of two concurrent `withTransaction` calls (both finish, in order) and that a failure does not block the next one.
- [ ] `markCommitted` with `status = 'evaluated' AND facts_confirmed_at = ?`; test `true` on `evaluated`, `false` on `draft`/`discarded`/`committed`/different date.
- [ ] `commit.ts`/`errors.ts`/`index.ts` (D1–D6) and `commit.test.ts` with scenarios 2, 4, 5, 6, 8 and the happy path of 1 at service level (fixed clock, `scheduled_for`).
- [ ] i18n `commit.*` and `evaluation.commit.*` in `es.ts` and `en.ts` (EN: Commit decision, Success criterion, Initial confidence, Assumptions, Key/Secondary, Seal and commit, Marble/Window).
- [ ] `CommitCanicaScreen` (D7, D8) and `app/commit/[id].tsx`; `_layout`; `EvaluationScreen`.
- [ ] `src/__tests__/commit-canica.test.tsx`: scenarios 1, 3, 4, 5 (UI), 7, 9 (onboarding and EN); update `evaluation-screen.test.tsx`.
- [ ] `npx expo start --port 8082` to regenerate `.expo/types/router.d.ts`; stop it.
- [ ] Durable docs, `PROGRESS.md` (close the mutex/sealing obligations; residual risk of INSERT without trigger), `feature_list.json`, evidence.

## Verification Plan

- `npx jest src/decision src/db src/__tests__/commit-canica.test.tsx src/__tests__/evaluation-screen.test.tsx` green.
- Standard gate: `./init.sh` (`feature_list.json` check + `npm run typecheck` + `npm run lint` + `npm test`); guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults` intact.
- Flow: `src/__tests__/commit-canica.test.tsx` (`renderRouter` over `./app`).
- Android emulator + Expo Go (`npx expo start --android --port 8082`), ES and EN: create a Canica Dilemma, confirm Facts, Evaluation with "Commit Decision", form with an error (1 Assumption without Key), correct commit, "committed" state, Intake without the Dilemma; Ventana Dilemma with the note and without the button. Screenshots in `docs/evidence/commit-canica-decision/` (`es-01-evaluation-canica.png`, `es-02-form-error.png`, `es-03-committed.png`, `es-04-ventana-note.png`, equivalent `en-*`). iOS not verified.

### Negative Checks

1. Remove the `class === 'canica'` check from the service → the Ventana `not_canica` test fails (service and UI via deep link).
2. Change the minimum Assumptions to 1 (or the maximum to 5) → the 1/5 Assumptions tests fail.
3. Remove the ≥ 1 Key check → `assumption_key_missing` fails.
4. Remove `AND status = 'evaluated'` from `markCommitted` → second commit / `draft` / `discarded` fail.
5. Remove `AND facts_confirmed_at = ?` → the reconfirmed Facts test fails.
6. Insert the Review outside `withTransaction` (or throw in it with the `UPDATE` outside) → the atomicity test fails.
7. Remove the `withTransaction` queue → the concurrent transactions test fails (`BEGIN` inside a transaction).
8. Show the Criterion in the "committed" state → the "hidden" test fails.
9. Show "Commit Decision" for Ventana too → `evaluation-screen.test.tsx`/`commit-canica.test.tsx` fail.

Record how many tests fail for each and confirm an identical tree after reverting (`git diff --stat`).

## Evidence To Capture

- Output of `./init.sh` (suites/tests), focused commands, table of negative checks with number of failures, ES/EN screenshots, note that `.expo/types` was regenerated with Metro; all in `docs/evidence/commit-canica-decision/evidence.md` on acceptance.

## Validator Checklist

- [ ] Only Canica through this path; Ventana blocked in service and UI.
- [ ] Single transaction with state and `facts_confirmed_at` in the `WHERE`; atomicity tested; mutex tested.
- [ ] Sealing = `evaluate(loadConfirmedFacts)` + Facts + `engineVersion`; no repository with functions that edit sealed data; triggers untouched; no migration (or v3 + renumbering note in `PROGRESS.md`).
- [ ] Nothing sealed visible after committing; Review `scheduled_for` = +30 days via `Clock`.
- [ ] `renderRouter` of the ES/EN flow, disclaimer gate, no `fetch`; emulator screenshots.
- [ ] Negative checks run and reverted; guards not relaxed; durable docs, `PROGRESS.md` and `feature_list.json` updated; no work from other features.

## Implementation notes (implementer, 2026-12-09)

- **I1 — Extra i18n keys**: in addition to those listed, `commit.confidence.suffix` (`%`, static suffix next to the value the user types), `commit.assumptions.{a11yText,a11yRemove}` (accessible names per row) and `commit.submitHint`, `evaluation.commit.hint` are added. The Ventana note starts with "Comprometer una Ventana…" / "Committing a Window…" so it is not confused with the class explanation ("Es una Ventana…").
- **I2 — Ventana note in the footer** of the Evaluation, in place of the commit button (above "Correct Facts").
- **I3 — "Back" after committing**: `usePreventRemove` active only in the committed state; its callback and "Back to Intake" set `leaving` and an effect runs `router.dismissTo('/')` on the next render (without the `disablePrevention` function, which the `react-hooks/immutability` rule does not allow inside its own callback).
- **I4 — Validation in the UI**: the screen runs `validateCommitInput` before calling the service (same first code); a non-numeric Confidence text or > 100 is sent as `NaN` → `confidence_invalid`; empty → `confidence_missing`.
- **I5 — No migration** (D4 holds): v3 was not needed.
