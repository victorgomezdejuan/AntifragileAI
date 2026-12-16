# Feature Implementation Spec: The user sees the Evaluation of their Dilemma

## Source Feature

- `id`: evaluation-screen
- `area`: intake
- `depends_on`: [`facts-manual-form`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`] (all `accepted`, HEAD 9f394d2)
- `status`: not_started (at planning time, 2026-12-08; GitHub issue #10, branch `feature/evaluation-screen`, worktree `../AntifragileAI-worktrees/evaluation-screen`)
- `source`: `feature_list.json` (verification: "Integration test: the Facts of a Ventana produce a screen with Ventana class and concave Warning", "Screenshot in ES and EN"; note: "No system confidence percentages. The user does not change the class directly: they correct the Facts.")

## Goal

On pressing "Confirmar Hechos", the Heuristic Engine (R1–R6, composed into a single Evaluation) runs on the confirmed Facts, the Dilemma moves to `evaluated` and the user lands on the Evaluation screen: Ventana/Canica class of the Dilemma and of each Option, Asymmetry Profile per Option with its why, concave Warnings and Heuristic Signals (Barbell, Via Negativa, Lindy, Skin in the Game), all with i18n template texts in the active language and a different text when the output is "by doubt". No network, no LLM, no figures. The class is not changed: the Facts are corrected ("Corregir Hechos" reopens the form and reconfirming re-evaluates). Evaluated Dilemmas appear in Intake in their own section.

## Decisions (non-interactive session: recommended option + reason; also in `docs/risks-and-open-questions.md`)

- **D1 — Confirm = evaluate, in one transaction.** `confirmFacts` accepts `draft` **or** `evaluated` Dilemmas; before writing it builds the `DilemmaFacts` from the answers and runs `evaluate()` (pure; if it throws `EngineInputError` nothing is written); in the same transaction that `upsert`s `option_facts`, the Dilemma `UPDATE` sets `status = 'evaluated'`, `facts_confirmed_at` and `updated_at` with `WHERE id = ? AND status IN ('draft','evaluated')`. **Reason**: the Engine is deterministic and offline, so a "confirmed but not evaluated" state would only add inconsistencies (crash between two steps); the feature says "on confirming the Facts, the Dilemma moves to Evaluated". Editing the Facts of an `evaluated` one returns it to `draft` and reconfirming evaluates it: both steps happen in the same transaction, which is why the intermediate `draft` is not observable. Leaving the form without confirming changes nothing. Discarded: a separate `evaluateDilemma` step after `confirmFacts` (two transactions, visible intermediate state).
- **D2 — The Evaluation is not persisted; no new migration.** It is recomputed with `evaluate(loadConfirmedFacts(...))` and the current `ENGINE_VERSION` every time the screen opens. What gets sealed is the JSON copy that `commit-canica-decision` will make in `decision.sealed_evaluation_json`. **Reason**: it is a pure function of already-stored data; an extra table would create a second source of truth and a migration shared with parallel features.
- **D3 — R1–R6 composition in the Engine.** New `src/engine/evaluate.ts`: `evaluate(facts): Evaluation` with `{ engineVersion, reversibility, asymmetry, barbell, viaNegativa, lindy, skinInTheGame }` (the full outputs of the six rules, same Option order as the input). It is the shape that will be sealed. **It does not bump `ENGINE_VERSION`**: no rule changes its output and no rule is added; the composition only groups. If in the future the composition derived new data (e.g. a priority), then it would bump.
- **D4 — Presentation priority** (fixed and tested in a pure function `buildEvaluationView`): (1) **Dilemma class** (coral Ventana / emerald Canica) with its explanation and the note "to change it, correct the Facts"; (2) concave **Warnings** (coral), one per concave Option in Option order, **before** any Signal; (3) **one card per Option** (user Options by `position`, status quo last): Option class + R1 reasons, Asymmetry Profile + R2 reasons, and its Signals (amber) with the **firm ones first** and then the **by-doubt ones**, each group in rule order R3 → R4 → R5 → R6. **Reason**: the risk of Ruin/irreversibility dominates improvement heuristics; by-doubt Signals (Skin in the Game is almost universal) must not hide the firm ones.
- **D5 — Specific text with `byDoubt`.** Ventana class, concave Warning and each Signal have two templates: firm (`…firm`) and by doubt (`…doubt`), where the doubt one asks to declare that rule's facts instead of asserting the conclusion (e.g. concave Warning by doubt: "You have not stated whether the maximum loss is bounded or whether there is a risk of Ruin; until you do, it is treated as concave"). The doubt template is per code, not per combination of reasons. Additional chip `POR DUDA`/`BY DOUBT` (neutral).
- **D6 — Visible reasons**: the R1 and R2 reason codes are shown per Option (keys `evaluation.reasons.reversibility.<code>` and `evaluation.reasons.asymmetry.<code>`, all those of the type); R3–R6 reasons are not listed (the Signal template already explains). The code → key maps are exhaustive `Record<Code, …>` so that a new code breaks the typecheck. Barbell's "~90/10" and the question "what can you remove first?" are i18n templates (CONSTRAINTS).
- **D7 — Intake lists evaluated ones** in its own "Evaluados" section (new component `EvaluatedList`, below `DraftList`, without touching `DraftList` to avoid clashing with `dilemma-discard`): row with text (2 lines), chip `EVALUADO` (neutral) and class chip (`VENTANA` coral / `CANICA` emerald); pressing → `/evaluation/<id>`. Order `updated_at` desc. Section hidden if there are none.
- **D8 — Route and navigation**: `app/evaluation/[id].tsx` (numeric id only) inside `Stack.Protected`, title `evaluation.title`. After confirming, `FactsForm` leaves the stack as Intake → Evaluation (`router.dismissTo('/')` and `router.push({ pathname: '/evaluation/[id]', … })`), because the editor of an `evaluated` Dilemma is no longer available. "Corregir Hechos" (`GhostButton`) → `/facts/<id>`; the screen reloads with `useFocusEffect`.
- **D9 — Out of scope, recorded**: editing the **text or Options** of an `evaluated` Dilemma (the editor remains `draft`-only; it stays as an obligation in `PROGRESS.md`, the domain already describes it); hiding the status quo; legacy Drafts with `facts_confirmed_at` and `status = 'draft'` (development data only) are evaluated on reconfirming.
- **D10 — `option_facts` without an INSERT trigger**: no migration is added. The only writer is still `confirmFacts`, which checks the state with the `UPDATE … WHERE status IN ('draft','evaluated')` **before** the `upsert` and inside the same transaction (if no row changes, it throws and does not write). Negative N2 guards it.
- **D11 — EN terms**: Ventana → "Window", Canica → "Marble" (Stitch mockups), Aviso → "Warning", Señal → "Signal"; profiles convex/linear/concave.
- **D12 — "Descartar Dilema" in the Evaluation (added after merging `dilemma-discard`, 2026-12-09).** `EvaluationScreen` offers a "Descartar Dilema" card (`GhostButton`, not coral, as in `dilemma-discard`) with a Cancel/Discard `Alert`; title and buttons reuse `intake.discard.*` and the body is `evaluation.discardBody` (it does not mention Drafts). Confirming calls `discardDilemma` and returns to Intake with `router.dismissTo('/')`; `DilemmaNotDiscardableError` -> "unavailable". **Reason**: integration with `dilemma-discard` — on confirming Facts the Dilemma moves to `evaluated` and the only discard entry point was in the Drafts editor, so an evaluated Dilemma could not be discarded or deleted from the UI, against the accepted behavior of `dilemma-discard` ("a Draft or Evaluated Dilemma can be discarded and then deleted"). Tests: `src/__tests__/dilemma-discard.test.tsx` (describe "discard an Evaluated Dilemma from its Evaluation").

## Non-Goals

- Committing (`commit-canica-decision`), Ventana gate (`commit-ventana-gate`), Barbell structure (`decision-barbell-structure`), JSON sealing.
- LLM-written explanations (`llm-explanations`), proxy, prefill, crisis detection.
- Discarding/deleting Dilemmas (`dilemma-discard`), editing text/Options of an evaluated one, hiding the status quo, SVG asymmetry mini-curve, changes to rules R1–R6 or `ENGINE_VERSION`, migrations.

## Job Story

When I have confirmed the facts of my Dilemma,
I want to see what type of decision it is, the risk profile of each Option and the heuristics that apply, with their why,
so I can decide with judgment and know which fact to correct if something does not fit.

## Acceptance Scenarios

1. **Ventana with concave Warning (verification integration)**: Given a Draft "¿Dejo mi empleo?" with the Option "Emprender" + status quo. When they answer in `/facts/<id>` for "Emprender" `reversibility = no`, `ruinRisk = no`, `lMaxBoundedness = unbounded`, … and press "Confirmar Hechos". Then they land on `/evaluation/<id>` with chip `VENTANA` and its firm explanation, a firm concave Warning for "Emprender" before the cards, the "Emprender" card with `VENTANA`, `CÓNCAVO` and its reasons; `dilemma.status = 'evaluated'`; back returns to Intake, which lists the Dilemma in "Evaluados" with `VENTANA`.
2. **Canica without Warnings**: Given all Options with `yes`/`low`/`ruinRisk no`/`bounded`/`open` and R3–R6 declared `false`. Then chip `CANICA`, profiles `CONVEXO`, no Warnings or Signals section.
3. **By doubt**: Given a concave Warning, a Ventana and Signals with "No lo sé". Then the `…doubt` templates and the `POR DUDA` chip are used; an Option's firm Signals appear before its by-doubt Signals.
4. **Correct Facts**: Given an `evaluated` Ventana Dilemma. When they press "Corregir Hechos", change the facts to Canica ones and confirm. Then the Evaluation shows `CANICA` without Warnings, still `evaluated`, new `facts_confirmed_at`; if they leave the form without confirming ("Salir"), nothing changes.
5. **Unavailable**: `/evaluation/abc`, a nonexistent id, a `draft`, `committed` or `discarded` Dilemma → "unavailable" state with "Volver"; `confirmFacts` on `committed`/`discarded` throws `DraftNotEditableError` and does not write `option_facts`.
6. **No figures or probabilities**: no text on the screen (outside user content) contains `%`; the Engine still emits no figures.
7. **Gate and bilingual**: without the disclaimer accepted `/evaluation/1` redirects to `/onboarding`; in EN all texts appear in English (WINDOW, CONCAVE…) and the Dilemma and Option text is not translated.
8. **Offline and privacy**: the flow does not call `fetch`; no content in `console.*`, AsyncStorage, route parameters or errors.

## Repository Research

### Files Inspected

- `PROGRESS.md` (`evaluation-screen` obligations), `AGENTS.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md` (Intake).
- `src/engine/{index,facts,validation,reversibility,asymmetry,barbell,viaNegativa,lindy,skinInTheGame,version}.ts`, `src/engine/__tests__/purity.test.ts` (walks all of `src/engine/` except `__tests__`).
- `src/intake/{facts,drafts,errors,index}.ts`, `src/intake/components/{FactsForm,DraftList,DilemmaDraftEditor}.tsx`, `src/components/ui/{index,Chip}.tsx` (tones `convex`/`heuristic`/`ruin`/`neutral`).
- `src/db/{dilemmaRepository,migrations}.ts`, `src/db/__tests__/repositories.test.ts` (API list and `markFactsConfirmed` test).
- `app/_layout.tsx`, `app/(tabs)/index.tsx`, `app/facts/[id].tsx`, `app/dilemma/[id].tsx`; `src/__tests__/facts-form.test.tsx`, `src/intake/__tests__/facts.test.ts`; mockups `1_decision_intake.png`, `2_convexity_debiasing_lab.png`; `expo-router` 58.0.30 (has `dismissTo`).

### Existing Patterns To Follow

- React-free service in `src/intake/` (receives `db`/`Clock`, `withTransaction`, errors with code and id), component in `src/intake/components/`, thin route with `parseId` in `app/`.
- Loading with `useEffect`/`useFocusEffect` + an `active` flag, without logging errors; `loading`/`unavailable` states with `Card` + `PrimaryButton`.
- Flow tests with `renderRouter`, `await` on `renderRouter`/`fireEvent`, a mocked `fetch` that fails, `resetDatabaseForTests`, `saveDisclaimerAcceptance(0)` (`src/__tests__/facts-form.test.tsx`).

### Current Gaps

- There is no rule composition, no Evaluation route/service, no listing of evaluated ones. `loadFactsForm`/`confirmFacts`/`markFactsConfirmed` only accept `draft`. There are no i18n keys for Engine codes.

## Technical Approach

1. **Engine** (`src/engine/evaluate.ts`, exported in `index.ts`): `Evaluation` type and `evaluate(facts)` which calls the six `classify*` (each validates). No imports from outside `src/engine/`.
2. **Repository**: rename `markFactsConfirmed` → `markEvaluated(id)`: `UPDATE dilemma SET status = 'evaluated', facts_confirmed_at = ?, updated_at = ? WHERE id = ? AND status IN ('draft','evaluated')` (Clock, `?` parameters). To list evaluated ones, `listByStatus('evaluated')` is reused.
3. **`src/intake/facts.ts`**: `loadFactsForm` accepts `draft | evaluated`; `confirmFacts` validates, builds `DilemmaFacts` from `toNewOptionFacts` → `toOptionFacts` and runs `evaluate()` before the transaction; inside: `markEvaluated` (if `false` → `DraftNotEditableError`), check of current Options and `upsert`. Doc comments updated.
4. **`src/intake/evaluation.ts`** (new, no React): `loadEvaluation(db, id)` → `{ dilemma, options (form order), evaluation, view }` or `null` if it does not exist, is not `evaluated` or `loadConfirmedFacts` returns `null`; pure `buildEvaluationView(evaluation, options)` (D4: `dilemmaClass`, `dilemmaByDoubt`, `warnings[]`, `options[]` with `class`, `classByDoubt`, `reversibilityReasons`, `profile`, `profileByDoubt`, `asymmetryReasons`, `signals[]` ordered firm→doubt and R3→R6); `listEvaluated(db)` → `{ id, text, dilemmaClass, updatedAt }[]`.
5. **UI**: `src/intake/components/EvaluationScreen.tsx` (ScrollView, `Card`s, `Chip`s; tones: Ventana/concave/Warning `ruin`, Canica/convex `convex`, Signals `heuristic`, linear and `POR DUDA` `neutral`; fixed footer with `GhostButton` "Corregir Hechos"); `src/intake/components/EvaluatedList.tsx`; `FactsForm` navigates per D8; `app/evaluation/[id].tsx`; `Stack.Screen name="evaluation/[id]"` in the protected group; `EvaluatedList` in `app/(tabs)/index.tsx`.
6. **i18n**: a single new `evaluation` block in `es.ts` and `en.ts` (without touching existing blocks beyond what is essential): `title`, `intro`, `classNote` ("La clase la calcula el Motor con tus Hechos. Para cambiarla, corrige los Hechos."), `class.{ventana,canica}.{chip,firm,doubt}` (Canica without `doubt`), `profile.{convex,linear,concave}`, `byDoubtChip`, `warningsLabel`, `warnings.concave.{firm,doubt}` (`{{option}}` = description), `signalsLabel`, `signals.{barbell,via_negativa,lindy,skin_in_the_game}.{title,firm,doubt}` (Barbell with "~90/10" and Via Negativa with "¿qué puedes quitar primero?"), `reasons.reversibility.*` (11 codes), `reasons.asymmetry.*` (9), `statusQuoChip` if `intake.statusQuoChip` is not reused, `correctFacts`, `unavailable.{title,back}`, `list.{label,chip,open}` (`open` with `{{preview}}`). No `%` in any value.

## Expected File Changes

- `src/engine/evaluate.ts` create; `src/engine/index.ts` modify; `src/engine/__tests__/evaluate.test.ts` create.
- `src/db/dilemmaRepository.ts` modify (`markEvaluated`); `src/db/__tests__/repositories.test.ts` modify (API and method test).
- `src/intake/facts.ts`, `src/intake/index.ts` modify; `src/intake/evaluation.ts` create.
- `src/intake/__tests__/facts.test.ts` modify (`evaluated` status after confirming; `evaluated` is no longer rejected); `src/intake/__tests__/evaluation.test.ts` create.
- `src/intake/components/EvaluationScreen.tsx`, `src/intake/components/EvaluatedList.tsx` create; `src/intake/components/FactsForm.tsx` modify (navigation after confirming).
- `app/evaluation/[id].tsx` create; `app/_layout.tsx`, `app/(tabs)/index.tsx` modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` modify (`evaluation` block).
- `src/__tests__/evaluation-screen.test.tsx` create; `src/__tests__/facts-form.test.tsx` modify (scenario 1 lands on the Evaluation; `evaluated` is now editable).
- Docs (see below), `PROGRESS.md`, `feature_list.json` (this entry only), `docs/evidence/evaluation-screen/` (screenshots).

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens) and `1_decision_intake.png` ("Heuristic Classification", without "% Conf", without a numeric "Antifragility Ratio").
- Screens/states: Evaluation (loading, unavailable, firm/by-doubt Ventana, Canica, with/without Warnings, firm/by-doubt Signals), Intake "Evaluated" section, Facts form of an evaluated one.
- Coral only for Ventana, concave profile and concave Warning (CONSTRAINTS); amber for Signals; color always with a label. Text ≥ 11 px, targets ≥ 44 pt, no `fontWeight` with Inter/JetBrains. No new design artifact required.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — status (+ Evaluation), `src/intake/` includes `evaluation.ts`, route `evaluation/[id]`, the Evaluation is recomputed (not persisted).
- `CONSTRAINTS.md`: update — the rule "confirm Facts only with `status = 'draft'`" becomes `status IN ('draft','evaluated')` with the transition to `evaluated` in the same `UPDATE` (`markEvaluated`) and `evaluate()` before writing; new: the Evaluation UI shows Engine codes only through i18n templates, with a different template if `byDoubt`, and never `%`; new: the Evaluation is not persisted outside the Decision sealing.
- `AGENTS.md`: not needed (the agent workflow does not change).
- `docs/architecture/modules.md`: update (Intake: `evaluation.ts`, `EvaluationScreen`, `EvaluatedList`, changes to `confirmFacts`/`loadFactsForm`; Engine: `evaluate.ts`).
- `docs/domain-model.md`: update — Dilemma lifecycle: confirming runs the Engine and moves to `evaluated` in the same operation; Evaluation = `evaluate()` composition; presentation priority.
- `docs/risks-and-open-questions.md`: update (done by the planner: D1–D11 in Decided; the question "Composition of R1–R6" leaves Implementation-Time).

## Product Rules Impact

- Deterministic and pure Engine; the LLM does not classify: **applies** — `evaluate.ts` pure (`purity.test.ts` guard), the UI only maps codes; no LLM.
- No Ventana without Pre-mortem/Containment/L_max: **applies indirectly** — nothing is committed here; the class is shown for the future gate.
- Immutable Sealed Reasoning: **applies** — `confirmFacts` never writes on `committed` (`markEvaluated` with `WHERE`; triggers intact); test N2.
- No invented probabilities: **applies** — no `%` or confidence figures; test for the absence of `%` on screen and in the `evaluation` block.
- Content only on the device: **applies** — privacy test (no `fetch`, `console`, AsyncStorage, route with id only).
- Crisis: **n/a** (no detection until `crisis-signal-interruption`).
- i18n ES/EN: **applies** — new keys in the `evaluation` block; guards `catalogs`, `no-hardcoded-ui-strings`, typecheck.
- `CONSTRAINTS.md` rules touched: Clock; `?` parameters; no new migration (do not edit published ones); sealing triggers; `ENGINE_VERSION` (does not bump, D3); Engine purity; no figures in the Engine; routes in `Stack.Protected`; privacy; colors/typography from `@/theme` and restricted coral; Facts confirmation (rule updated); "No lo sé" = `null`.

## Implementation Plan

1. Engine: `evaluate.ts` + tests (exact keys, same result as each rule, no digits except `optionId`/`engineVersion`, input not mutated, errors propagated).
2. Data/services: `markEvaluated`, `confirmFacts`/`loadFactsForm`, `evaluation.ts` + unit tests (D1, D4, D10).
3. i18n: ES/EN `evaluation` block.
4. UI: `EvaluationScreen`, `EvaluatedList`, route, layout, `FactsForm` navigation.
5. Flow tests (`evaluation-screen.test.tsx`) and adjustment of `facts-form.test.tsx`; `./init.sh`; negatives.
6. ES/EN emulator and screenshots; docs; `PROGRESS.md` and `feature_list.json`.

## Implementation Tasks

- [ ] `src/engine/evaluate.ts` + export + `evaluate.test.ts`.
- [ ] `markEvaluated` in the repository and its test (draft→evaluated, evaluated→evaluated, `false` on committed/discarded/nonexistent, Clock).
- [ ] `confirmFacts`: Engine before writing, transition inside the transaction; `loadFactsForm` for `evaluated`; update `facts.test.ts`.
- [ ] `evaluation.ts`: `loadEvaluation`, `buildEvaluationView`, `listEvaluated` + `evaluation.test.ts` (D4 priority, exhaustive mapping of codes to existing keys in ES and EN, `byDoubt`).
- [ ] i18n `evaluation` block in `es.ts`/`en.ts`.
- [ ] `EvaluationScreen`, `EvaluatedList`, `app/evaluation/[id].tsx`, `_layout.tsx`, `(tabs)/index.tsx`, `FactsForm` (D8).
- [ ] `src/__tests__/evaluation-screen.test.tsx` (scenarios 1–8) and updated `facts-form.test.tsx`.
- [ ] Negatives N1–N8, docs, evidence, `PROGRESS.md` (close the covered obligations and add D9 as pending), `feature_list.json`.

## Verification Plan

- Gate: `./init.sh` (`feature_list.json` check + `npm run typecheck` + `npm run lint` + `npm test`), all green.
- Flow (`renderRouter`): `src/__tests__/evaluation-screen.test.tsx` — scenario 1 is the verification test (Ventana Facts → `VENTANA` + concave Warning, going through Intake → editor → Facts → Confirm → Evaluation → back → "Evaluated"); also Canica, by doubt (Signal order), Correct Facts, unavailable, gate, EN, no `%`, privacy/offline.
- Unit: `evaluate.test.ts`, `evaluation.test.ts`, `facts.test.ts`, `repositories.test.ts`.
- Device: shared Android emulator + Expo Go, Metro `npx expo start --port 8082` (if needed `adb reverse tcp:8082 tcp:8082` and open `exp://127.0.0.1:8082`); **do not delete data or uninstall** (other worktrees use the emulator): create your own Dilemmas. Walkthrough: Ventana Draft with concave Warning and one by-doubt Signal → Evaluation → back to Intake ("Evaluated") → Correct Facts to Canica. ES and EN screenshots (change the language in Settings) in `docs/evidence/evaluation-screen/` (at least: Ventana evaluation ES, Ventana evaluation EN, Canica evaluation, Intake with "Evaluated"). Also check in airplane mode with the bundle already loaded. iOS not verified (no macOS).

### Negative Checks

Apply, run, see it fail (note the number of failing tests) and revert; the tree must end up identical:

1. `buildEvaluationView` returns `warnings: []` → the verification integration test (scenario 1) and the priority test fail.
2. `markEvaluated` with `WHERE id = ?` (no state filter) → the `committed`/`discarded` tests fail (repository and `confirmFacts`; the `option_facts` row must not be touched).
3. Always use the `…firm` template even if `byDoubt` → scenario 3 fails.
4. Place Signals before Warnings (or by-doubt ones before firm ones) → the priority test of `evaluation.test.ts` fails.
5. `evaluate()` omits `skinInTheGame` → `evaluate.test.ts` fails (exact keys).
6. Remove a `reasons.asymmetry` key from `en.ts` → `catalogs.test.ts`/typecheck and the exhaustive mapping test fail.
7. Add "(85%)" to `evaluation.class.ventana.firm` → the absence-of-`%` test fails.
8. Move `evaluation/[id]` out of `Stack.Protected` → the scenario 7 gate test fails.

## Evidence To Capture

- `./init.sh` output (suites/tests), result of N1–N8, ES/EN screenshots, notes from the emulator walkthrough (including airplane mode). On acceptance, `docs/evidence/evaluation-screen/evidence.md`.

## Validator Checklist

- [ ] Scope: no commitment, no LLM, no migration, no changes to R1–R6 or `ENGINE_VERSION`; editing the text of evaluated ones not added.
- [ ] Scenarios 1–8 covered by tests; scenario 1 goes through the real UI with `renderRouter`.
- [ ] D1: confirm and evaluate in one transaction; `committed`/`discarded` rejected without writing.
- [ ] D4/D5: priority and by-doubt texts tested; no `%`; coral only where it belongs.
- [ ] Negatives N1–N8 run and reverted; guards not relaxed.
- [ ] ES/EN screenshots in `docs/evidence/evaluation-screen/`; durable docs updated; `PROGRESS.md` and `feature_list.json` correct (this entry only).

## Risks

- Noise from doubt: with R6 almost universal, a card may carry 3–4 by-doubt Signals; mitigated by D4/D5 (firm ones first, text that asks for the fact). Validate with users.
- Recomputing with the current `ENGINE_VERSION` (D2) may change the Evaluation of an `evaluated` Dilemma after updating the app; acceptable because it is not sealed yet.
- Files shared with parallel features (`es.ts`/`en.ts`, `app/_layout.tsx`, `app/(tabs)/index.tsx`, `PROGRESS.md`, `feature_list.json`): changes limited to new blocks to ease merging.
- `router.dismissTo` + `push` must leave Intake below the Evaluation also when entering from "Corregir Hechos"; the flow test checks it.
