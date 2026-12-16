# Feature Implementation Spec: The user structures their Decision as a Barbell

## Source Feature

- `id`: decision-barbell-structure
- `area`: decision
- `depends_on`: commit-canica-decision (accepted). Actual base: `c7328db`, which also includes `commit-ventana-gate` and `crisis-signal-interruption` (accepted).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (verification: "Component test: the section appears only with a Barbell Signal and is optional")
- Issue #29, branch `feature/decision-barbell-structure`, worktree `../AntifragileAI-worktrees/decision-barbell-structure`.

## Goal

When committing a Decision (Canica or Ventana) through `/commit/[id]`, if the **chosen Option** has a **Barbell Signal** (rule 3, `evaluation.barbell.signals`, firm or by doubt), the form shows an **optional** "Barbell structure" section with the 90/10 **Barbell Bar** from `DESIGN.md` and two free texts: **safe part** (~90) and **convex bet** (~10). If the user fills in both, they are sealed in `decision.barbell_safe` / `decision.barbell_bet` (columns and "both or neither" CHECK existing since v1) within the same `sealDecision` transaction. If left empty, the Decision is committed anyway with `NULL`/`NULL`. The "Decision committed" state shows the Barbell Bar (fixed template, without the user's text) when a Barbell structure was sealed.

## Non-Goals

- Changing the Engine, rule 3 or `ENGINE_VERSION`; the Engine does not emit allocation figures (90/10 is a UI template).
- Portfolio-level Barbell, editable sliders or percentages, amounts or computed allocation.
- LLM prefill or suggestions for the Barbell parts (the proxy is not called).
- Showing the Barbell in Active (`active-decisions-list`) or in the Blind Review (`blind-review-record`): those features will decide.
- Schema migration, new store or changes in `deleteAllData`.
- Offering a Barbell when the chosen Option has no Signal (not even as an advanced option).

## Job Story

When the Engine warns me that the Option I am going to choose is a "middle ground" (Barbell Signal),
I want to describe which part of the Decision I keep ultra-safe and which small bet with open-ended upside I make,
so I commit an explicit 90/10 structure instead of the moderate middle, without it being mandatory.

## Users And Permissions

- Local user with the disclaimer accepted: the only actor. The `/commit/[id]` route is already in `Stack.Protected`. No accounts or network.

## Acceptance Scenarios

### Scenario 1: the section appears only with a Barbell Signal on the chosen Option
Given an `evaluated` Dilemma whose Option A has a firm Barbell Signal (L_max `bounded`, magnitude `medium`, Upside `bounded`) and whose status quo does not
When the user opens `/commit/[id]`
Then there is no Barbell section (no chosen Option); when A is chosen `commit-barbell` appears with the chip `BARBELL ~90/10` (`heuristic` tone), the Barbell Bar and two empty fields marked "optional"; when the status quo is chosen it disappears.

### Scenario 2: Signal by doubt
Given Option A with a `byDoubt` Barbell Signal (e.g. magnitude "I don't know")
When the user chooses it
Then the section appears with the doubt intro text (`commit.barbell.introDoubt`), different from the firm one.

### Scenario 3: optional — commit without Barbell
Given the section visible and both fields empty (or only whitespace)
When the user completes the rest and seals (Canica: "Seal and commit"; Ventana: Ventana Button or dialog)
Then the Decision is created with `NULL` `barbell_safe` and `barbell_bet` and the committed state does not show the Barbell Bar.

### Scenario 4: commit with Barbell (Canica and Ventana)
Given the section visible, safe part "Mantengo el empleo a jornada completa" and bet "Pruebo el proyecto 4 h por semana"
When the user seals
Then in a single transaction the Decision has both texts (after `trim`), the committed state shows the Barbell Bar (`commit-done-barbell`) and **no** user text (neither Barbell, nor Criterion, nor Assumptions).

### Scenario 5: incomplete or too long Barbell
Given only one of the two parts filled in (or one longer than 300 characters after `trim`)
When the user tries to seal (or open the Ventana alternative dialog)
Then `commit.errors.barbell_incomplete` (or `barbell_safe_too_long`/`barbell_bet_too_long`) is shown and nothing is written.

### Scenario 6: crisis signal in a Barbell text
Given the section visible with crisis text in the safe part or in the bet
When the user tries to seal (Canica, Ventana or alternative dialog)
Then the app navigates to `/help-resources` without writing (screen and service, via `commitTextsHaveCrisisSignal`).

### Scenario 7: the service does not trust the UI
Given a direct call to `commitCanicaDecision`/`commitVentanaDecision` with a non-empty `barbell` and a chosen Option **without** a Barbell Signal in the recomputed Evaluation
When it runs
Then it throws `CommitValidationError('barbell_not_signaled')` and writes nothing.

### Scenario 8: choosing another Option hides and does not send the Barbell
Given the user wrote Barbell parts with A chosen and switches to the status quo (no Signal)
When they seal
Then the submitted input carries no `barbell`, the Decision ends up with `NULL`/`NULL` and the hidden text is neither scanned nor saved.

### Scenario 9: language and privacy
Given EN as the language
Then all copy of the section, the bar, its accessible labels and the errors come out in English; user text is not translated; nothing of the Barbell appears in `console.*`, AsyncStorage, route or network.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Barbell), `docs/domain-model.md` (Decision with optional Barbell; rule 3: "the chosen Option is resolved by `decision-barbell-structure`"), `docs/build-brief.md` (step 4 "optional Barbell structure"; portfolio non-goal), `docs/risks-and-open-questions.md`.
- `DESIGN.md` (Barbell Bar "segmented 90/10 (neutral / emerald)", amber for Barbell, mono chip `BARBELL 90/10`), `docs/design/source/stitch/2_convexity_debiasing_lab.html` (Barbell card: bar + two cards; "P(Survival)" excluded) and `3_active_decisions_dashboard.html` (reference only).
- `src/decision/commit.ts`, `errors.ts`, `index.ts`, `components/CommitCanicaScreen.tsx`, `components/VentanaGateFields.tsx`.
- `src/db/migrations.ts` (v1: `barbell_safe`/`barbell_bet` TEXT, `CHECK ((barbell_safe IS NULL) = (barbell_bet IS NULL))`, in the `decision_sealed` trigger), `src/db/decisionRepository.ts` (already writes both), `src/db/__tests__/repositories.test.ts` (CHECK) and `sealed-immutability.test.ts` (sealed columns).
- `src/engine/barbell.ts` (`BarbellSignal { code, optionId, byDoubt }`), `src/intake/evaluation.ts`, `src/i18n/locales/es.ts` (`evaluation.signals.barbell`, `commit.*`), `src/components/ui/Chip.tsx` (`heuristic` tone).
- `src/__tests__/commit-canica.test.tsx`, `commit-ventana.test.tsx`, `src/decision/__tests__/commit.test.ts`, `commit-ventana.test.ts` (seeding and assertion patterns).

### Existing Patterns To Follow

- What is specific to a section goes in a separate component (`VentanaGateFields.tsx`, D10 of `commit-ventana-gate`); `CommitCanicaScreen` keeps its name.
- Service without React: crisis → validation → `sealDecision`; errors with a code; the screen repeats crisis and validation before sealing or opening the dialog (`prepare`).
- `loadCommitForm` exposes to the UI only what is needed, derived from the Facts/Evaluation (`lMaxByOption`).
- Flows with `renderRouter` + `node:sqlite` database, simulated offline `fetch`, `allText()`/`allInputValues()` assertions for the shield.

### Current Gaps

- `sealDecision` writes fixed `barbellSafe: null, barbellBet: null`; `CommitInput` has no Barbell field; there is no Barbell Bar component.
- The table CHECK does not prevent `''`: the service must normalize empty/whitespace to `NULL`.

## Technical Approach

**Planner decisions** (non-interactive session; those marked **[human review]** are confirmed in the PR):

- **D1 [human review]** — Trigger: Barbell Signal of the **chosen Option** in `evaluate(loadConfirmedFacts(...))`, **firm or by doubt** (a Signal by doubt is still a Signal; the copy distinguishes them). No chosen Option or no Signal: section hidden. Applies equally to Canica and Ventana.
- **D2** — Optional: both empty (after `trim`) → `NULL`/`NULL`. Only one → `barbell_incomplete`. Limit 300 per part (`COMMIT_LIMITS.barbellSafe`/`barbellBet`), codes `barbell_safe_too_long`/`barbell_bet_too_long`. No figure or percentage is asked from the user or validated.
- **D3** — Contract: `CommitInput` gains `barbell?: CommitBarbellInput | null` with `CommitBarbellInput { safe: string; bet: string }` (optional so as not to break existing calls; inherited by `VentanaCommitInput`). New pure function `validateBarbellInput(signaledOptionIds, input)` that returns `barbell_not_signaled` if there is a `barbell` with content and the chosen Option is not in `signaledOptionIds`, and then D2. It is called **after** `validateCommitInput`/`validateVentanaCommitInput` (without changing their contract) in service and screen. `SealParams` receives `barbellSafe`/`barbellBet` (`string | null`) and `sealDecision` passes them to `decisions.create`.
- **D4** — Crisis: `commitTextsHaveCrisisSignal` adds `input.barbell?.safe` and `input.barbell?.bet` (scan before validating, service and screen). Only what is sent is scanned (D7).
- **D5 [human review]** — "The Decision shows the 90/10 bar": the Barbell Bar is shown (a) in the form section and (b) in the "Decision committed" state when a Barbell was sealed, as a fixed template without user text (the anti-hindsight shield is not broken: it reveals no sealed content). The Active/Review list is left to their features.
- **D6** — `CommitForm` gains `barbellSignalByOption: Record<number, { byDoubt: boolean }>` derived from `evaluation.barbell.signals` in `loadCommitForm`; the screen computes `signaledOptionIds` from it and the service from its own `evaluation`.
- **D7** — Switching to an Option without a Signal hides the section; the text stays in memory (if the user goes back, it reappears) but it is **not** sent, scanned or validated.
- **D8** — Position: card after "Chosen Option" and the Ventana gate, before the Criterion. Component `src/decision/components/BarbellFields.tsx` (section) and `BarbellBar` in the same file or in `src/components/ui/BarbellBar.tsx` (preferred, reusable by Active): two flat segments, 9:1 width (`flex: 9`/`flex: 1`), neutral (`colors.surfaceContainerHighest` or `outline`) and emerald (`semantic.convex`), with a text legend ("Parte segura" / "Apuesta convexa" (Safe part / Convex bet)) so as not to depend on color, `accessible` with an i18n `accessibilityLabel`. Chip `BARBELL ~90/10` in `heuristic` tone (amber). No coral.
- **D9** — No migration (schema v3 is kept), no new store, no network or LLM; `deleteAllData` does not change (the columns live in `antifragile.db`).
- **D10** — Copy: no `%` in `commit.barbell.*` (the "~90/10" template does carry template digits, never computed). The intro text explains an ultra-safe core + a small bet with open-ended upside, at the level of this Decision.

## Expected File Changes

- `src/decision/commit.ts` — modify: `CommitBarbellInput`, `barbell?` in `CommitInput`, limits, `validateBarbellInput`, crisis with Barbell, `barbellSignalByOption` in `loadCommitForm`, `SealParams` + `sealDecision` + both paths (normalize to `NULL`).
- `src/decision/errors.ts` — modify: codes `barbell_incomplete`, `barbell_safe_too_long`, `barbell_bet_too_long`, `barbell_not_signaled`.
- `src/decision/index.ts` — modify: export the new items.
- `src/decision/components/BarbellFields.tsx` — create: section (chip, firm/doubt intro, bar, two multiline `TextField`s with `maxLength`).
- `src/components/ui/BarbellBar.tsx` + `src/components/ui/index.ts` — create/modify: Barbell Bar.
- `src/decision/components/CommitCanicaScreen.tsx` — modify: `barbellSafe`/`barbellBet` state, conditional render, `prepare` with Barbell, bar in `commit-done` if sealed.
- `src/i18n/locales/es.ts`, `en.ts` — modify: new keys.
- Tests: `src/decision/__tests__/commit-barbell.test.ts` (create), `src/__tests__/commit-barbell.test.tsx` (create, `renderRouter`), `src/components/ui/__tests__/BarbellBar.test.tsx` (create).
- Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `docs/evidence/decision-barbell-structure/`.

## Visual Design Impact

- UI involved: yes. Source: `DESIGN.md` (Barbell Bar, amber for Signals, mono for chips, 16px cards, targets ≥ 44pt) and mockup 2 (structure only; no "P(Survival)", no "ASYMMETRY RATIO", no animation or glow).
- States: section hidden / visible firm / visible by doubt / Barbell error in the footer / committed state with and without bar. ES ~30% longer: the legend wraps, no fixed widths.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/decision/` now seals an optional Barbell; `BarbellBar` in `src/components/ui`.
- `CONSTRAINTS.md`: update — (a) commit rule: Barbell only if the chosen Option has a Barbell Signal in the recomputed Evaluation, both parts or neither, empty → `NULL`; (b) shield rule: add "the Barbell parts" to what is not shown (the template bar is); (c) crisis gate rule: include the Barbell parts in `commitTextsHaveCrisisSignal`.
- `AGENTS.md`: not needed (no workflow change).
- `docs/architecture/modules.md`: update (`src/decision/` and `src/components/ui/` sections). `docs/domain-model.md`: update (rule 3: triggered by the chosen Option, firm or by doubt; optional Barbell). `docs/risks-and-open-questions.md`: add D1–D10 under Decided. `CONTEXT.md`: not needed.

## Product Rules Impact

- Deterministic Engine; the LLM does not classify: **applies** — only `evaluation.barbell.signals` is read; the Engine does not change (`purity.test.ts` intact, `ENGINE_VERSION` the same).
- Ventana without Pre-mortem/Containment/L_max: **applies** — the Barbell neither replaces nor relaxes the gate; `commit-ventana.test.tsx` stays green and a Ventana + Barbell case is added.
- Sealed Reasoning immutable and hidden: **applies** — columns under `decision_sealed` (no changes); the committed state does not show the Barbell text (shield test).
- No invented probabilities: **applies** — 90/10 is a fixed template, without `%` or computed figures (catalog test of `commit.barbell.*`).
- Content off the device: **applies** — no network, logs or route (flow privacy test).
- Crisis: **applies** — Barbell parts in `commitTextsHaveCrisisSignal` (service and screen).
- i18n ES/EN: **applies** — new keys: `commit.barbell.{title, chip, introFirm, introDoubt, optional, safe.label, safe.hint, safe.placeholder, bet.label, bet.hint, bet.placeholder}`, `commit.barbell.bar.{a11y, safeLegend, betLegend}`, `commit.done.barbell`, `commit.errors.{barbell_incomplete, barbell_safe_too_long, barbell_bet_too_long, barbell_not_signaled}`.
- `CONSTRAINTS.md` rules touched: commit (`markCommitted` in the `WHERE`, recomputed class), exact sealing of Facts/Evaluation, anti-hindsight shield, sealing triggers (not relaxed), crisis gate, i18n and UI literals, colors from `@/theme` and restricted coral, `Clock`, `?` parameters (via the existing repository), new store → `deleteAllData` (does not apply: no store), migrations (does not apply: no v4), Dilemma content outside `antifragile.db`.

## Implementation Plan

1. Service and types (`commit.ts`, `errors.ts`, `index.ts`) with unit tests first.
2. `BarbellBar` and its test; `BarbellFields`.
3. Integration into `CommitCanicaScreen` (render, `prepare`, `seal`, committed state).
4. ES/EN i18n; `renderRouter` flow test.
5. Durable docs, negative checks, gate, emulator, evidence.

## Implementation Tasks

- [ ] Pure `validateBarbellInput` + normalization to `NULL` + new codes.
- [ ] Crisis with Barbell in `commitTextsHaveCrisisSignal`.
- [ ] `loadCommitForm.barbellSignalByOption`; both paths validate with the recomputed `evaluation` and pass the Barbell to `sealDecision`.
- [ ] `BarbellBar` (tokens, legend, a11y) and `BarbellFields` (testIDs `commit-barbell`, `commit-barbell-safe-input`, `commit-barbell-bet-input`, `commit-barbell-bar`).
- [ ] Screen: conditional section, sending only with a Signal, `commit-done-barbell`.
- [ ] ES/EN i18n keys without `%` in `commit.barbell.*`.
- [ ] Unit, component and flow tests; docs; evidence.

## Verification Plan

- Unit (`src/decision/__tests__/commit-barbell.test.ts`): `validateBarbellInput` (both empty/whitespace → ok; only one → `barbell_incomplete`; 301 → `_too_long`; Option without Signal → `barbell_not_signaled`); `commitCanicaDecision` and `commitVentanaDecision` seal both texts trimmed, `NULL`/`NULL` without Barbell or with empty ones, `barbell_not_signaled` without writing (count rows of `decision`, `assumption`, `blind_review`; the Dilemma stays `evaluated`); crisis in `safe` or `bet` → `CrisisSignalError` without writing; `loadCommitForm` returns `barbellSignalByOption` with `byDoubt`.
- Component (`src/components/ui/__tests__/BarbellBar.test.tsx`): 9:1 segments, legends and accessible label via `t()`.
- Flow (`src/__tests__/commit-barbell.test.tsx`, `renderRouter`, offline): scenarios 1, 2, 3, 4 (Canica and Ventana with alternative dialog), 5, 6, 8, 9; shield: after committing `allText()`/`allInputValues()` do not contain the Barbell texts; "the section appears only with a Signal and is optional" is the `feature_list.json` verification.
- No regression: `commit-canica.test.tsx`, `commit-ventana.test.tsx`, `commit.test.ts`, `commit-ventana.test.ts`, `repositories.test.ts`, `sealed-immutability.test.ts`, guards (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`).
- Focused: `npx jest src/decision src/__tests__/commit-barbell.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx src/components/ui src/i18n src/theme`.
- Gate: `./init.sh` (`feature_list.json` check + typecheck + lint + test).
- Android emulator (shared) + Expo Go: `npx expo start --android --port 8085` (no other port; **never** `adb shell pm clear` or wipe Expo Go data). Expected schema v3 (same as `main`); if Expo Go shows `DatabaseVersionError` or a database that does not match, do **not** wipe: record the blocker in the evidence and in `PROGRESS.md` and validate with tests only. Steps in ES and EN: create a fictitious Dilemma with Option A (reversible, no Ruin, bounded medium L_max, bounded Upside), confirm Facts, Evaluation → Commit, choose the status quo (no section) → choose A (section + bar) → fill in only one part (error) → both → seal → committed state with bar. Screenshots `docs/evidence/decision-barbell-structure/{es,en}-01-hidden.png`, `-02-section.png`, `-03-error.png`, `-04-done.png`. iOS not verified.

### Negative Checks

1. Always show `BarbellFields` (ignore the Signal) -> the flow's "section hidden" cases fail.
2. Make the Barbell mandatory (empty → `barbell_incomplete`) -> the optional cases fail (unit and flow).
3. `sealDecision` goes back to writing a fixed `null` -> the sealing cases fail (unit and flow).
4. Remove the Barbell parts from `commitTextsHaveCrisisSignal` -> the crisis cases fail (unit and flow).
5. Remove the `barbell_not_signaled` check from the service -> scenario 7 fails.
6. Do not normalize `'   '` to `NULL` -> the empty-values case fails (`''` would be sealed).
7. Render the safe part text in `commit-done` -> the shield test fails.
8. Add `%` to `commit.barbell.chip` -> the no-`%` copy test fails.

Record how many tests fail for each and revert leaving the tree identical (same `git diff --stat`).

## Evidence To Capture

- Output of `./init.sh` (suites/tests), focused jest, table of negative checks N1–N8, ES/EN screenshots or the documented emulator blocker, in `docs/evidence/decision-barbell-structure/evidence.md` and the line in `feature_list.json`; session entry in `PROGRESS.md` (and remove the "decision-barbell-structure (in parallel)" obligation from the open items).

## Validator Checklist

- [ ] Scope: no changes in the Engine, migrations, LLM or other screens except `CommitCanicaScreen`.
- [ ] Scenarios 1–9 covered by tests and green.
- [ ] The section appears only with a Barbell Signal on the chosen Option and is optional (`feature_list.json` verification).
- [ ] Barbell in the same `sealDecision` transaction; `NULL`/`NULL` without Barbell; never `''`.
- [ ] Crisis check covers the Barbell parts in service and screen.
- [ ] Shield: committed state without user text; template-only bar.
- [ ] No `%` or computed figures; colors from `@/theme`; coral not used in the Barbell.
- [ ] Negative checks fail as described and the tree is left identical.
- [ ] Guards intact; durable docs updated (`ARCHITECTURE.md`, `CONSTRAINTS.md`, `modules.md`, `domain-model.md`, risks).
- [ ] `feature_list.json`, `PROGRESS.md` and evidence updated; emulator without `pm clear`.
