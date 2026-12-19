# Feature Implementation Spec: An Option with risk of Ruin cannot be committed

## Source Feature

- `id`: commit-ruin-block
- `area`: decision
- `depends_on`: `commit-ventana-gate` (accepted), `facts-manual-form` (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment, review of 2026-12-19)

## Goal

Ruin is absorbing and non-ergodic: no Upside makes up for it (CONTEXT.md: "Avoiding Ruin takes priority over any upside"). Today the gate in `src/decision/commit.ts` only checks L_max boundedness, so an Option whose confirmed Facts say `ruinRisk = true` (or "I don't know") can be committed as a Ventana as long as its L_max is "bounded". After this feature, **neither commit path** (Canica nor Ventana) seals a Decision whose chosen Option has `ruinRisk !== false` in the confirmed Facts. The commit screen explains why, offers "Correct Facts" and disables sealing. The Facts form's Ruin question also covers "you or the people who depend on you" (same fact, wider wording).

## Decisions (non-interactive session: recommended option + reason; the implementer copies them to "Decided" in `docs/risks-and-open-questions.md`). Those marked **[human review]** should be confirmed in the PR.

- **D1 — Rule [human review].** The chosen Option is committable only if `ruinRisk === false` in its **confirmed** Facts (`loadConfirmedFacts`, which is what gets sealed). `true` → `CommitValidationError('ruin_risk')`; `null` ("I don't know") → `CommitValidationError('ruin_risk_unknown')`. **Reason**: same "when in doubt, block" stance as `l_max_unknown` (D2 of `commit-ventana-gate`) and R1 ("when in doubt, Ventana"). Ruin is never declared in the commit form, so the UI cannot bypass it.
- **D2 — Validation error, not "not committable".** These are `CommitValidationCode`s (the user can choose another Option of the same Dilemma), not a `DecisionNotCommittableReason`; the form stays open. New pure function `validateRuinGate(options: readonly CommitOptionRuin[], chosenOptionId: number | null)` with `CommitOptionRuin = { id: number; ruinRisk: boolean | null }`. It returns `null` when no Option is chosen or the chosen id is not in the list, so `option_missing`/`option_not_in_dilemma` are still reported by the existing validators. The contracts of `validateCommitInput` and `validateVentanaCommitInput` do not change.
- **D3 — Order.** Service, in both paths: `loadCommittable` → class check → persisted LLM crisis flag → `commitTextsHaveCrisisSignal` → **`validateRuinGate`** → path validation (`validateVentanaCommitInput` / `validateCommitInput`) → `validateBarbellInput` → `sealDecision`. Ruin comes before L_max: with Ruin and an unbounded L_max, the code is `ruin_risk`. The screen's `prepare()` uses the same order (crisis → ruin → path → Barbell).
- **D4 — Both paths, including Canica (defense in depth).** Under R1, any Option with `ruinRisk !== false` makes the whole Dilemma Ventana, so `commitCanicaDecision` already throws `not_canica` before it reaches the ruin check. The check is still wired into the Canica path in case R1 changes later (for example `engine-fragility-test` and its followers). It is guarded by a wiring test that mocks `evaluate` (see Verification).
- **D5 — Every Option carries Ruin (status quo included): block everything, no acknowledgement path [human review].** No commit is possible; the block shows an extra note (`commit.ruinBlocked.allOptions`) that every Option, including leaving things as they are, carries a risk of Ruin in the Facts, and it points to correcting the Facts or adding an Option that removes the path to Ruin ("Edit Dilemma" already exists on the Evaluation). **Reason**: CONTEXT.md puts avoiding Ruin above any upside. A "least-ruinous path" acknowledgement would require ranking Ruin by likelihood or severity, and the Engine has no fact for that; ranking it would mean inventing probabilities, which CONTEXT.md forbids ("Probability of ruin" is an avoided term). The precautionary principle (Taleb) favours not sealing a commitment over sealing one the method calls ruinous. The Dilemma stays `evaluated` (it can be corrected, edited or discarded); the app never stops the user acting outside it. I found no documented project rule that says otherwise.
- **D6 — `ruinRisk = true` plus a bounded L_max is NOT flagged in the Facts form [human review].** There is no new Facts validation, warning or Engine change. **Reason**: minimal scope. This feature already makes the combination non-committable, and R2 already classes it as firmly concave. Flagging it would change the accepted `facts-manual-form` contract and the LLM prefill mapping, and Ruin covers domains (health, relationships, dependants) that a user can reasonably keep apart from a monetary L_max. Instead, the `declared` block text says that a bounded maximum loss does not make up for a risk of Ruin. A possible form-level consistency hint is recorded as a follow-up in `docs/risks-and-open-questions.md`.
- **D7 — Ruin question wording (no new fact).** `facts.questions.ruinRisk.label` and `.hint` are extended to "you or the people who depend on you" (ES/EN texts below). There is no new field, no migration and no `ENGINE_VERSION` change; saved answers are kept.
- **D8 — UI.** A new component `src/decision/components/RuinBlock.tsx` is rendered right after the "Chosen option" card (both classes) when the chosen Option has `ruinRisk !== false`. It has a coral left border, like `lMaxBlocked` (coral is allowed: it is Ruin), a title, a `declared`/`unknown` body, the `allOptions` note when it applies and a `GhostButton` "Correct Facts" (testID `commit-ruin-correct-facts`) → `/facts/[id]`. While it is shown, the Canica `PrimaryButton`, the Ventana Button and "Confirm with a dialog" are **disabled**. The Ventana L_max card keeps its own behavior. `CommitForm` gains `ruinRiskByOption: Record<number, boolean | null>` (read from the confirmed Facts; only used by the gate UI).
- **D9 — No migration, the Evaluation screen does not change, existing Decisions are untouched.** No schema change, so v6 stays. Decisions already sealed with Ruin keep their Sealed Reasoning (immutable). The Evaluation's commit entry is unchanged because the block is per chosen Option and lives on the commit screen. The proxy extraction prompt (`proxy/prompt.ts`) is not changed (non-goal, follow-up).

## Non-Goals

- Facts-form consistency validation between Ruin and L_max (D6); any new fact or Engine rule; an `ENGINE_VERSION` bump.
- Changing `proxy/prompt.ts` / `proxy/explanationPrompt.ts` so they mention dependants (follow-up, recorded as a risk).
- Hiding or changing the Evaluation's commit entry; a "least-ruinous" acknowledgement flow (D5).
- Any change to sealed Decisions, history, Review or Calibration.

## Job Story

When I am about to commit to an Option that I said could ruin me or the people who depend on me (or I don't know),
I want the app to stop me and explain why,
so I remove the path to Ruin, correct my Facts or choose another Option instead of sealing a ruinous bet.

## Acceptance Scenarios

1. **Declared Ruin blocks a Ventana (even with a bounded L_max).** Given an evaluated Ventana Dilemma whose Option A has `ruinRisk = true` and a bounded L_max, when the user picks A on `/commit/[id]`, then `commit-ruin-blocked` shows the `declared` text and "Correct Facts", and the Ventana Button and "Confirm with a dialog" are disabled. `commitVentanaDecision` with A throws `CommitValidationError('ruin_risk')` and writes nothing (the Dilemma stays `evaluated`; no `decision`, `assumption` or `blind_review` rows).
2. **Undeclared Ruin blocks.** Same, with `ruinRisk = null` → the `unknown` text and `ruin_risk_unknown`.
3. **No Ruin still commits.** Given Option B with `ruinRisk = false` and a bounded L_max in the same Dilemma, when the user picks B, then there is no block and the commit seals as before (a status quo with Ruin does not block a non-ruinous chosen Option).
4. **Every Option with Ruin.** Given that every Option, status quo included, has `ruinRisk !== false`, whichever Option is picked shows the block plus the `allOptions` note, and no service call commits.
5. **Correct Facts and re-evaluate.** From the block, "Correct Facts" opens `/facts/[id]`. Changing A's Ruin answer to "No" and confirming goes back to the Evaluation (re-evaluated); "Commit Window" → picking A no longer shows the block and A can be sealed.
6. **Order.** Crisis (local or persisted LLM flag) comes before Ruin (`CrisisSignalError`); Ruin comes before L_max (`ruin_risk` with an unbounded L_max); `option_missing` comes before Ruin.
7. **Canica path.** `validateRuinGate` rejects `true`/`null` (pure). Calling `commitCanicaDecision` on a Dilemma with Ruin throws `not_canica` (R1) and writes nothing; with `evaluate` mocked to return the Canica class, it throws `ruin_risk` (wiring).
8. **Ruin question wording.** The Facts form shows the new ES/EN label and hint. Saved answers and the Engine output do not change.
9. **i18n and privacy.** Everything above works in ES and EN; errors carry no user content; there is no `%` and no system probability; nothing is logged.

## Repository Research

### Files Inspected

- `src/decision/commit.ts` (both paths, `loadCommittable`, `validateVentanaCommitInput`, `loadCommitForm`/`CommitForm`), `src/decision/errors.ts` (`CommitValidationCode`), `src/decision/index.ts`.
- `src/decision/components/CommitCanicaScreen.tsx` (`prepare`, disabled logic, `lMaxBlocked`), `VentanaGateFields.tsx` (blocked-block pattern, coral border, Correct Facts).
- `src/engine/reversibility.ts` (R1: `ruinRisk !== false` → Ventana), `src/engine/asymmetry.ts`, `src/engine/facts.ts`.
- `src/intake/components/FactsForm.tsx` (confirm → `dismissTo('/')` + `push('/evaluation/[id]')`), `src/i18n/locales/{es,en}.ts` (`facts.questions.ruinRisk`, `commit.*`, `commit.errors.*`).
- Tests: `src/decision/__tests__/commit-ventana.test.ts` (fixtures `canica()`/`ventana()`, all `ruinRisk: false`), `src/__tests__/commit-ventana.test.tsx` (`openCommit`), `full-cycle.test.tsx`, `beta-anonymous-events.test.tsx`, `commit-barbell.*` (all answer Ruin "No", so they stay green).
- Docs: `CONTEXT.md` (Ruin, Ventana, avoided terms), `docs/domain-model.md` (§ Commit gate), `CONSTRAINTS.md` (commit rule, coral, crisis), `ARCHITECTURE.md` and `docs/architecture/modules.md` (`src/decision`), `docs/specs/commit-ventana-gate.md`, `proxy/prompt.ts`.

### Existing Patterns To Follow

- Gate facts come from the confirmed Facts in the service, never from the UI (D2 of `commit-ventana-gate`); a pure validator + `CommitValidationError` code + `commit.errors.<code>` key.
- The blocked block with a coral left border + `GhostButton` Correct Facts (`VentanaGateFields`); flow tests in ES/EN with `renderRouter` and the existing commit helpers.

### Current Gaps

- No Ruin check at commit; no `ruinRisk` in `CommitForm`; the Ruin question ignores dependants.

## Technical Approach

1. Add `'ruin_risk' | 'ruin_risk_unknown'` to `CommitValidationCode` (new comment group `commit-ruin-block`).
2. In `commit.ts`: export `CommitOptionRuin` and `validateRuinGate` (D2); call it in both services in D3 order with `facts.options.map(o => ({ id: o.optionId, ruinRisk: o.ruinRisk }))`. Extend `CommitForm` with `ruinRiskByOption`, filled in `loadCommitForm` from `facts.options`. Update the header doc comments.
3. Create `RuinBlock.tsx` (props `ruinRisk: boolean | null`, `allOptions: boolean`, `onCorrectFacts`), styles from `@/theme` only.
4. In `CommitCanicaScreen.tsx`: `chosenRuin = chosenOptionId === null ? undefined : (form.ruinRiskByOption[chosenOptionId] ?? null)`; `ruinBlocked = chosenRuin !== undefined && chosenRuin !== false`; `allRuin = form.options.every(o => (form.ruinRiskByOption[o.id] ?? null) !== false)`; render `RuinBlock` after the option card; add `ruinBlocked` to `disabled` on both action sets; in `prepare()`, after the crisis check, `validateRuinGate(...)` → `setError(code)`.
5. i18n ES/EN (below). Docs first (Durable Documentation Impact).

## Expected File Changes

- `CONTEXT.md`, `docs/domain-model.md`, `CONSTRAINTS.md`, `AGENTS.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md` — modify (first).
- `src/decision/errors.ts`, `src/decision/commit.ts`, `src/decision/index.ts` (export `validateRuinGate`, `CommitOptionRuin`) — modify.
- `src/decision/components/RuinBlock.tsx` — create; `src/decision/components/CommitCanicaScreen.tsx` — modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — modify.
- `src/decision/__tests__/commit-ruin.test.ts`, `src/decision/__tests__/commit-ruin-canica-wiring.test.ts`, `src/__tests__/commit-ruin-block.test.tsx` — create.
- `feature_list.json` (only this entry), `PROGRESS.md`, `docs/evidence/commit-ruin-block/` — at the end.

## Visual Design Impact

- UI involved: yes. Design source: `DESIGN.md` (tokens; coral only for Ruin). Screen: `/commit/[id]` (new block state, disabled actions); `/facts/[id]` (copy only).
- New design artifact required: no. It reuses the `lMaxBlocked` visual pattern (coral left border 2, `bodyMd`, `GhostButton`).

## Durable Documentation Impact

- `CONTEXT.md`: update — Ruin: "No Option with a declared or undeclared risk of Ruin is committed, in any class; Ruin covers the user and the people who depend on them." Ventana: mention the Ruin block.
- `docs/domain-model.md`: update — § Commit gate: a new first bullet "Both classes: chosen Option `ruinRisk === false` in the confirmed Facts; `true`/`null` block (`ruin_risk`/`ruin_risk_unknown`)", D3 order, D5 (all Options) and D6. Extracted Facts row: Ruin risk includes dependants.
- `CONSTRAINTS.md`: update — the commit rule (line "MUST commit a Decision only with…"): both paths **MUST** reject a chosen Option whose confirmed `ruinRisk` is not `false`, before the path validation and after the crisis gates; guarded by the new tests.
- `AGENTS.md`: update **[human review]** — one bullet in "Non-negotiable product rules": "No Option with a declared or undeclared risk of Ruin is committed (Canica or Ventana)."
- `ARCHITECTURE.md`, `docs/architecture/modules.md`: update the `src/decision` description (the Ruin gate in both paths, `RuinBlock`, `ruinRiskByOption`).
- `docs/risks-and-open-questions.md`: update — D1–D9 under Decided; follow-ups: a Facts-form Ruin/L_max consistency hint (D6), proxy prompt wording for dependants (D9).
- `docs/build-brief.md`, `DESIGN.md`, `docs/technical-discovery.md`: not needed.

## Product Rules Impact

- Engine deterministic; the LLM never classifies: **applies** — the gate reads confirmed, user-confirmed Facts; no Engine change; the Canica wiring test mocks `evaluate` only in that test file.
- No Ventana without Pre-mortem, Containment and bounded L_max: **applies** — the existing gate is unchanged and strengthened (Ruin first). The existing `commit-ventana` suites stay green unchanged.
- Sealed Reasoning immutable and hidden: **applies** — nothing new is sealed or shown; blocked commits write nothing (row-count asserts).
- No invented probabilities: **applies** — copy states facts the user declared; no likelihood ranking (D5). Test: no `%` in the block.
- Content on device / proxy: **applies** — no network; error messages carry only codes (test).
- Crisis interruption: **applies** — crisis and the LLM flag come before Ruin (scenario 6 tests).
- i18n ES/EN: **applies** — new keys `commit.ruinBlocked.{title,declared,unknown,allOptions,correctFacts}`, `commit.errors.{ruin_risk,ruin_risk_unknown}`; changed `facts.questions.ruinRisk.{label,hint}`.
- `CONSTRAINTS.md` rules touched: commit (`markCommitted`/both paths, gate facts from the confirmed Facts), coral usage (Ruin only), crisis gate order, i18n/no literals, colors from `@/theme`, no user content in errors or logs, migrations (none), `ENGINE_VERSION` (unchanged), `deleteAllData` (no new store).

### i18n texts

- ES `facts.questions.ruinRisk.label`: "¿Puede llevarte a ti, o a quienes dependen de ti, a una pérdida de la que no os recuperéis?"; hint: "Ruina: salud, solvencia, reputación, relaciones clave o problemas legales graves, tuyos o de quienes dependen de ti."
- EN label: "Could it lead you, or the people who depend on you, to a loss you would not recover from?"; hint: "Ruin: health, solvency, reputation, key relationships or serious legal trouble, for you or for those who depend on you."
- `commit.ruinBlocked.title`: ES "No se puede comprometer esta Opción" / EN "This Option cannot be committed".
- `.declared`: ES "En tus Hechos, esta Opción puede llevarte a la Ruina, a ti o a quienes dependen de ti. Ninguna ganancia compensa la Ruina, aunque la pérdida máxima parezca acotada. Elimina primero el camino a la Ruina y corrige los Hechos, o elige otra Opción." / EN "In your Facts, this Option could lead you, or the people who depend on you, to Ruin. No upside makes up for Ruin, even if the maximum loss looks bounded. Remove the path to Ruin first and correct the Facts, or choose another Option."
- `.unknown`: ES "En tus Hechos no has indicado si esta Opción puede llevar a la Ruina. Ante la duda, no se compromete. Corrige los Hechos para indicarlo, o elige otra Opción." / EN "In your Facts you have not stated whether this Option could lead to Ruin. When in doubt, it is not committed. Correct the Facts to state it, or choose another Option."
- `.allOptions`: ES "Todas las Opciones, incluso dejar las cosas como están, tienen riesgo de Ruina en tus Hechos. Busca una forma de eliminar ese camino y corrige los Hechos, o edita el Dilema para añadir una Opción que lo evite." / EN "Every Option, even leaving things as they are, carries a risk of Ruin in your Facts. Look for a way to remove that path and correct the Facts, or edit the Dilemma to add an Option that avoids it."
- `.correctFacts`: "Corregir Hechos" / "Correct Facts".
- `commit.errors.ruin_risk`: ES "Esta Opción tiene riesgo de Ruina en tus Hechos. Corrígelos o elige otra Opción." / EN "This Option carries a risk of Ruin in your Facts. Correct them or choose another Option."
- `commit.errors.ruin_risk_unknown`: ES "No has indicado en tus Hechos si esta Opción tiene riesgo de Ruina. Corrígelos o elige otra Opción." / EN "You have not stated in your Facts whether this Option carries a risk of Ruin. Correct them or choose another Option."

## Implementation Plan

1. Update the domain docs (CONTEXT, domain-model, CONSTRAINTS, AGENTS) before the code.
2. Service: error codes, `validateRuinGate`, wiring in both paths, `ruinRiskByOption`; service tests.
3. UI: `RuinBlock`, screen wiring, i18n; flow tests ES/EN.
4. ARCHITECTURE/modules/risks docs; negative checks; emulator walkthrough; evidence; `./init.sh`.

## Implementation Tasks

- [ ] Docs from step 1 (D1, D3, D5, D6, D7 stated).
- [ ] `errors.ts` codes; `commit.ts` `CommitOptionRuin`, `validateRuinGate`, calls in `commitCanicaDecision` and `commitVentanaDecision` (D3 order), `CommitForm.ruinRiskByOption`; exports in `index.ts`.
- [ ] `commit-ruin.test.ts`: scenarios 1–4 and 6 (service + pure, row counts, error message without `SECRET`, crisis/LLM flag before Ruin, `option_missing` before Ruin, Ruin before L_max); the gate reads the confirmed Facts (reconfirming A with Ruin `true` after `loadCommitForm` → `ruin_risk`); `loadCommitForm` exposes `ruinRiskByOption`.
- [ ] `commit-ruin-canica-wiring.test.ts`: `jest.mock('@/engine', …)` delegating to the actual module but forcing `reversibility.class = 'canica'` → `commitCanicaDecision` throws `ruin_risk`/`ruin_risk_unknown` and writes nothing; without the mock (in `commit-ruin.test.ts`) → `not_canica`.
- [ ] `RuinBlock.tsx` + `CommitCanicaScreen.tsx` (render, disabled, `prepare`).
- [ ] i18n ES/EN keys; the `catalogs` test stays green.
- [ ] `src/__tests__/commit-ruin-block.test.tsx` (ES and EN): blocked declared/unknown, actions disabled (pressing does nothing, no dialog, no rows); switching to a non-ruinous Option hides the block and commits; all-Options note; Correct Facts → Facts form (new Ruin label) → answer "No" → Confirm → Evaluation → Commit Window → seals; no `%`; no `console.*`/network.
- [ ] Remaining docs; `feature_list.json` evidence; `PROGRESS.md`.

## Verification Plan

- `npx jest src/decision/__tests__/commit-ruin src/__tests__/commit-ruin-block` → green; then `./init.sh` (typecheck, lint, full `npm test`; baseline 115 suites / 2091 tests, all existing ones still passing without edits).
- Flow coverage: `src/__tests__/commit-ruin-block.test.tsx` (`renderRouter`, ES and EN).
- Device smoke (Android emulator + Expo Go, `npx expo start --go --android`), ES and EN: (a) new Ruin question in Facts; (b) Ventana with Ruin "Yes" + bounded L_max → block, disabled button; (c) "I don't know" → unknown text; (d) all Options with Ruin → note; (e) Correct Facts → "No" → commit succeeds. Screenshots to `docs/evidence/commit-ruin-block/`. iOS not verified (no macOS).

### Negative Checks

Apply each one, run the named tests, record how many fail, revert, and confirm `git diff` is clean:

1. Remove the `validateRuinGate` call from `commitVentanaDecision` → `commit-ruin.test.ts` (Ventana scenarios) fails.
2. In `validateRuinGate`, block only `ruinRisk === true` → the `ruin_risk_unknown` service and flow tests fail.
3. Remove the call from `commitCanicaDecision` → `commit-ruin-canica-wiring.test.ts` fails.
4. Move the Ruin check after `validateVentanaCommitInput` → the "Ruin before L_max" order test fails.
5. Drop `ruinBlocked` from the screen's `disabled` → the flow test "actions disabled" fails.
6. Delete `commit.ruinBlocked.unknown` from `en.ts` → the i18n `catalogs` test fails.

## Risks

- R1 makes the Canica path unreachable for Ruin today; the wiring test depends on mocking `@/engine` (keep the mock local to its file).
- D5 blocks every commit in an "all-ruinous" Dilemma: a user in a truly ruinous status quo gets no committed Decision (owner decision).
- The LLM prompt does not mention dependants, so the prefill may answer Ruin "No" where the new wording would say "Yes"; the user confirms every answer (follow-up).

## Evidence To Capture

- Test names and counts, `./init.sh` summary, the 6 negative-check results, ES/EN emulator screenshots (a–e) in `docs/evidence/commit-ruin-block/`, and the doc diffs listed above.

## Validator Checklist

- [ ] Docs (CONTEXT, domain-model, CONSTRAINTS, AGENTS) state the rule and D5/D6 and were changed before or together with the code.
- [ ] Both paths reject `true`/`null` from the confirmed Facts, in D3 order, writing nothing; `false` + bounded L_max commits.
- [ ] The UI block + disabled actions + Correct Facts loop work in ES and EN; the Ruin question has the new wording.
- [ ] No Engine/`ENGINE_VERSION`/migration/proxy change; existing suites unedited and green.
- [ ] Negative checks fail as described and the tree is clean after reverting; guard tests not relaxed.
- [ ] `feature_list.json` (this entry only), `PROGRESS.md` and evidence updated; `./init.sh` green.
