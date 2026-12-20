# Feature Implementation Spec: The Engine flags an intervention that is worse shaped than doing nothing

## Source Feature

- `id`: engine-iatrogenics-signal
- `area`: engine
- `depends_on`: `engine-optionality-signal` (accepted, merged in PR #56)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment, review of 2026-12-19)

## Goal

Iatrogenics (*Antifragile*, book III): the harm done by the intervention itself. The burden of proof falls on whoever proposes to intervene. The status quo Option exists for this reason, but no Engine rule compares an intervention with it today. After this feature, a new rule **R8 (`src/engine/iatrogenics.ts`)** emits an `iatrogenics` Signal (code + `byDoubt` only) on an Option that **adds complexity (`addsComplexity`, R4's fact) and whose R2 Asymmetry Profile is worse than the status quo's** (concave < linear < convex). The status quo itself is never flagged. The Evaluation card shows `IATROGENIA` / `IATROGENICS` from i18n templates, the revealed Review shows its sealed chip, and the LLM can draft its body. **No new fact, no Facts form change, no migration, no extraction prompt change.** `ENGINE_VERSION` moves to `0.10.0`.

The domain docs were updated first, during planning: `docs/domain-model.md` (rule 8 block, R7 "first comparative rule" wording, R1–R8 / R3 → R8 in the Evaluation paragraph, status quo relationship line, scenario 10), `CONTEXT.md` (Heuristic Signal list, new "Iatrogenics" term) and `CONSTRAINTS.md` (rule 8 doubt clause; the Engine never references the status quo in its output). The implementer corrects them only if the implementation shows an inaccuracy.

## R8 truth table (`0.10.0`)

R2 outcome of an Option = (`profile`, `byDoubt`) from `classifyOptionAsymmetry`. R2 gives the **worst** compatible profile; `byDoubt` = a strictly better one is possible; never convex by doubt. rank: concave 0, linear 1, convex 2. For a non-status-quo Option X against the status quo SQ:

- **worse** (firm comparison) iff `!X.byDoubt` and rank(X) < rank(SQ).
- **worse unknown** iff not worse and rank(X) < rank(SQbest), with SQbest = convex if `SQ.byDoubt`, else SQ.profile.
- **not worse** otherwise.

| X \ SQ | concave firm | concave doubt | linear firm | linear doubt | convex |
| --- | --- | --- | --- | --- | --- |
| concave firm | not worse | worse unknown | **worse** | **worse** | **worse** |
| concave doubt | not worse | worse unknown | worse unknown | worse unknown | worse unknown |
| linear firm | not worse | worse unknown | not worse | worse unknown | **worse** |
| linear doubt | not worse | worse unknown | not worse | worse unknown | worse unknown |
| convex | not worse | not worse | not worse | not worse | not worse |

(4 worse, 10 worse unknown, 11 not worse.) Then:

| Option | `addsComplexity` | Signal | reasons |
| --- | --- | --- | --- |
| is the status quo | not read | none | `is_status_quo` |
| not SQ | `false` | none (SQ not read) | `no_added_complexity` |
| not SQ, no SQ in input | `true`/`null` | none | `adds_complexity`/`adds_complexity_unknown`, `no_status_quo` |
| not SQ | `true` | firm if worse, by doubt if worse unknown, none if not worse | `adds_complexity`, `worse_than_status_quo` / `worse_than_status_quo_unknown` / `not_worse_than_status_quo` |
| not SQ | `null` | by doubt if worse or worse unknown, none if not worse | `adds_complexity_unknown`, same comparison reason |

`byDoubt` ⇔ Signal and not (`addsComplexity === true` and worse). Reasons never empty, never repeated, canonical order complexity → comparison.

## Decisions (non-interactive planner session: recommended option + reason; the implementer copies D1–D11 to "Decided" in `docs/risks-and-open-questions.md`). **[human review]** = confirm in the PR; the implementation does not wait for it.

- **D1 — R8 reuses R2, it does not re-encode it [human review].** `iatrogenics.ts` imports `classifyOptionAsymmetry` from `./asymmetry` and reads only `profile`/`byDoubt`. Reason: the feature notes ("it reads only R2 profiles and `addsComplexity`, already computed"); a second copy of the R2 logic would drift. Consequence: R8 is the first rule that depends on another rule; R2's invalid-field errors surface from R8 too. `evaluate()` still calls each rule independently (R2 runs twice; pure and cheap). Discarded: passing the `AsymmetryEvaluation` into `classifyIatrogenics` (changes the uniform `classifyX(facts)` signature).
- **D2 — A by-doubt status quo is treated as possibly convex [human review].** Exact "best possible SQ profile" needs either brute-force completion of R2's facts or filling `null`s with optimistic values inside the Engine (it reads like the forbidden "null → default"). Over-approximation: only case affected is X linear vs SQ concave-by-doubt that could at best reach linear → a by-doubt Signal where the exact rule gives none. Errs towards the prudence Signal (burden of proof on the intervention). Discarded: exact optimistic completion.
- **D3 — Firm needs X's profile not by doubt.** If X is by doubt it might be better than its R2 profile, so "worse" is not certain; SQ's `byDoubt` never blocks firmness (SQ can only be better than its R2 profile). Firm ⇒ every completion of the `null`s triggers it (property test).
- **D4 — Status quo handling.** Read via `isStatusQuo`. The status quo is never flagged and its `addsComplexity` is not read. Every Dilemma has exactly one (`option_one_status_quo` unique index); in direct Engine calls, no status quo → no Signal (`no_status_quo`), more than one → `EngineInputError('invalid_fact_value', 'isStatusQuo')`. First rule to read `isStatusQuo`; R1–R7 keep not validating it.
- **D5 — Output shape, no reference to the status quo.** `OptionIatrogenics = { optionId, signal, byDoubt, reasons }`, `IatrogenicsSignal = { code: 'iatrogenics', optionId, byDoubt }`, `IatrogenicsEvaluation = { engineVersion, options, signals }` (same shape as R3–R7). No SQ id, profile or text (`CONSTRAINTS.md` amended).
- **D6 — Validation.** Every Option before any comparison, in this order: `validateOptionBase`, `isStatusQuo` (`true`/`false` only; `undefined`/`null`/`0`/`'true'` → `invalid_fact_value: isStatusQuo`), `addsComplexity` (`true`/`false`/`null`; else `invalid_fact_value: addsComplexity`), then R2's validation via `classifyOptionAsymmetry`; duplicate guard per Option; then the status-quo count. `validateEnvelope` first. Messages carry field names only.
- **D7 — `ENGINE_VERSION = '0.10.0'`** (minor: new rule). `evaluate()` adds `iatrogenics: classifyIatrogenics(facts)` after `optionality`; `Evaluation` gains `readonly iatrogenics: IatrogenicsEvaluation`. Update comments in `version.ts` (0.10.0 line), `evaluate.ts` ("R1–R8") and `index.ts` exports.
- **D8 — No new facts, no migration, no Facts form / extraction change.** Schema stays v9; `EXTRACTION_PROMPT_VERSION` stays 4. Consequence: unsealed evaluated Dilemmas show the Signal as soon as they are recomputed (no by-doubt backlog from missing columns, `addsComplexity` is asked since 0.4.0).
- **D9 — Older sealed Evaluations.** `SEALED_SIGNAL_SOURCES` gains `{ code: 'iatrogenics', section: 'iatrogenics' }` last; a missing section (Engine < `0.10.0`) = no Signals. Guard with a literal `0.9.0` sealed fixture (unit) and a seeded `0.9.0` Decision revealed in the flow test. Nothing recomputes sealed JSON.
- **D10 — Texts and LLM.** `SIGNAL_CODES` and `EXPLAINED_SIGNAL_CODES` gain `'iatrogenics'` last (mirror test); `buildEvaluationView` `signalSources.iatrogenics`. Explanation prompt: one `signal iatrogenics` line per language, `EXPLANATION_PROMPT_VERSION` 3 → 4. Reasons are not shown in the UI (as R3–R7): no reason i18n keys.
- **D11 — Coexistence with Via Negativa [human review].** Both read `addsComplexity`; R4 asks "what can you remove first?", R8 asks "does it beat doing nothing?". Both may appear on the same Option; no deduplication. Presentation order unchanged (firm then by doubt, R3 → R8).

## Non-Goals

- Changing R1–R7, commit gates, the Ruin block, the Barbell structure or the Facts form/extraction.
- Hiding, ranking or recommending the status quo; blocking commitment of a flagged Option.
- Comparing interventions with each other (only against the status quo); any figure or probability.
- Recomputing, migrating or relabelling sealed Decisions; reasons in the revealed Review.

## Job Story

When I am about to choose an Option that adds complexity and is worse shaped than leaving things as they are,
I want the Evaluation to point that out,
so I make the intervention justify itself against doing nothing before I commit.

## Users And Permissions

- Single local user; no roles. The Signal is advisory and never blocks.

## Acceptance Scenarios

1. **Firm.** Option A: Ruin No, L_max unbounded (concave firm), adds complexity Yes. Status quo: Ruin No, L_max bounded, harm No, Upside bounded, L_max magnitude medium (linear firm) → A's card shows `IATROGENICS` firm template; the status quo card has no Iatrogenics Signal.
2. **No added complexity.** Same, A adds complexity No → no Signal on A.
3. **By doubt.** A adds complexity "I don't know" → by doubt. A concave firm + complexity Yes, SQ Ruin "I don't know" (concave by doubt) → by doubt.
4. **Not worse.** A linear firm + complexity Yes, SQ linear firm → no Signal. A convex → no Signal.
5. **Engine table.** Literal hand-written table: all 25 X×SQ R2 outcomes × `addsComplexity` {true, null} (expected signal/byDoubt/reasons), `false` rows, status quo row, no-status-quo input, three-Option input where only one non-SQ Option is flagged, SQ first or last in input order. `engineVersion === '0.10.0'` from `classifyIatrogenics` and `evaluate`; D6 errors; exact keys; no digits in output.
6. **Older sealed Evaluation.** A Decision sealed with a literal `0.9.0` Evaluation (no `iatrogenics` key) reveals with no Iatrogenics chip and no error; a `0.10.0` one with the Signal on the chosen Option reveals the `IATROGENICS` chip.
7. **Commit.** Committing a flagged Option (Canica, and Ventana if the fixture is Ventana) seals `iatrogenics` + `engineVersion: '0.10.0'` in `sealed_evaluation_json`; the Signal never blocks.
8. **Explanations.** A view with the Signal requests slot `signal:o<n>:iatrogenics`; a valid LLM body replaces the template body; chip/title stay templates.
9. **i18n.** Scenarios 1–4 in ES and EN; no `%` or digits in the new texts or prompt lines.

## Repository Research

### Files Inspected

- Engine: `src/engine/{facts,version,evaluate,validation,errors,asymmetry,optionality,viaNegativa}.ts` (R7 is the template: `validateEnvelope` + per-Option validation + `createDuplicateGuard`, then comparison; `classifyOptionAsymmetry` is exported).
- Intake: `src/intake/evaluation.ts` (`SIGNAL_CODES`, `signalSources`, status quo ordered last), `src/intake/facts.ts` (`applicableFields`: `addsComplexity` always asked), `src/intake/components/EvaluationScreen.tsx` (generic `evaluation.signals.<code>.{title,firm,doubt}`, `STATU QUO` chip).
- Review: `src/review/sealedEvaluation.ts` (`SEALED_SIGNAL_SOURCES`).
- LLM/proxy: `src/llm/explanation/contract.ts` (`EXPLAINED_SIGNAL_CODES`), `proxy/explanationPrompt.ts` (`EXPLANATION_PROMPT_VERSION = 3`; the request already labels the status quo and each Option's profile).
- DB: `src/db/migrations.ts` (`option_one_status_quo` unique index; no change).
- i18n: `src/i18n/locales/{es,en}.ts` (`evaluation.signals.*`, `profileLabel` "Perfil de Asimetría", status quo "No actuar / mantener la situación actual").
- Docs: `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`, `docs/specs/engine-optionality-signal.md`, `docs/risks-and-open-questions.md`.
- Sweep map: `grep -rln "optionality" src proxy` (every place a Signal code is listed) and `grep -rln "'0.9.0'" src proxy` (version literals, ~14 files). Fixtures with `addsComplexity: true` (`grep -rln "addsComplexity: true" src`, ~18 files) may now gain an Iatrogenics Signal.

### Patterns To Follow

One rule per file; closed reason unions; literal tables; exhaustive `Record` maps; generic Signal rendering driven by `SIGNAL_CODES`; sealed sources list; property tests by brute force (as `optionality.test.ts`).

### Current Gaps

- No rule reads `isStatusQuo` or another rule's output yet: R8 is the first; its header comment says so.

## Technical Approach

1. **Engine**: create `iatrogenics.ts` per the tables and D1–D6 (header citing Taleb, book III). Pure: no clock, randomness, IO; does not mutate input. Export types and `classifyIatrogenics` from `index.ts`; wire into `evaluate`; bump `version.ts`.
2. **Intake/Review/LLM**: append `'iatrogenics'` to `SIGNAL_CODES`, `signalSources`, `SEALED_SIGNAL_SOURCES` (+ type in the `satisfies` union), `EXPLAINED_SIGNAL_CODES`; prompt lines; version 4.
3. **i18n** (`evaluation.signals.iatrogenics`), no digits:
   - `title`: ES "IATROGENIA" / EN "IATROGENICS".
   - `firm`: ES "Añade complejidad y su Perfil de Asimetría es peor que el de no actuar. Quien propone intervenir debe demostrar que mejora lo que ya tienes: pregúntate qué ganas que no te dé mantener la situación actual." / EN "It adds complexity and its Asymmetry Profile is worse than doing nothing. Whoever proposes to intervene must show it improves on what you already have: ask yourself what you gain that keeping things as they are would not give you."
   - `doubt`: ES "No has declarado si añade complejidad o si su Perfil de Asimetría es peor que el de no actuar. Compáralo con mantener la situación actual antes de intervenir." / EN "You have not stated whether it adds complexity or whether its Asymmetry Profile is worse than doing nothing. Compare it with keeping things as they are before intervening."
   - Explanation prompt ES: "- signal iatrogenics (Señal Iatrogenia): la Opción añade complejidad y su Perfil de Asimetría es peor que el del statu quo (no actuar); quien propone intervenir debe demostrar que mejora lo que ya hay. Por duda: falta declarar si añade complejidad o algún perfil es por duda. No digas qué Opción elegir." EN equivalent ("Iatrogenics Signal … status quo (doing nothing) … Do not say which Option to choose.").
4. **Fixtures**: update `'0.9.0'` literals that mean "current version" to `'0.10.0'` (keep literal older-version fixtures as they are); add the `iatrogenics` key where exact Evaluation shapes are asserted. Where a test asserting an exact Signal list now gains an Iatrogenics Signal, change its answers so the list stays (preferred) or update the expectation; list each in the evidence.

## Expected File Changes

- Already changed during planning: `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`.
- Create: `src/engine/iatrogenics.ts`, `src/engine/__tests__/iatrogenics.test.ts`, `src/__tests__/iatrogenics-signal.test.tsx`.
- Modify: `src/engine/{version,index,evaluate}.ts`; `src/intake/evaluation.ts`; `src/review/sealedEvaluation.ts`; `src/llm/explanation/contract.ts`; `proxy/explanationPrompt.ts`; `src/i18n/locales/{es,en}.ts`; tests from the sweep map.
- Docs at the end: `docs/build-brief.md` (Goal 1 adds Iatrogenics), `docs/risks-and-open-questions.md` (D1–D11 decided; risk row: by-doubt noise from a by-doubt status quo profile, mitigation "answer the status quo's R2 questions", re-check in `facts-flow-user-validation`), `docs/architecture/modules.md` (`iatrogenics.ts`, `version.ts` 0.10.0, `evaluate` keys), `ARCHITECTURE.md` (rules 1–8), `feature_list.json` (this entry), `PROGRESS.md`, `docs/evidence/engine-iatrogenics-signal/`.

## Visual Design Impact

UI: yes; `DESIGN.md` tokens binding. `/evaluation/[id]` and the revealed Review gain a `heuristic`-tone Signal with the existing layout. No new component, colour or token; no Facts form change.

## Durable Documentation Impact

- `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`: **updated during planning**.
- `docs/build-brief.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md`, `ARCHITECTURE.md`, `PROGRESS.md`: update (above).
- `AGENTS.md`, `DESIGN.md`, `docs/technical-discovery.md`: not needed (no new layer, token or stack change).

## Product Rules Impact

- Engine deterministic, pure; LLM never classifies: **applies** (R8 reads declared facts via R2; `purity.test.ts`, literal table, determinism/no-mutation tests).
- Ventana gate: **applies, unchanged** (the Signal never blocks; R1 untouched).
- Sealed Reasoning immutable/hidden: **applies** (D9; chip only after reveal; triggers untouched).
- No invented probabilities: **applies** (ordinal profile comparison only; no digits in output, texts, prompt).
- Content on device / proxy: **applies, unchanged** (no new store or log; errors carry field names only).
- Crisis interruption: **not applicable** (no new free text).
- i18n ES/EN: **applies** (`catalogs`, `no-hardcoded-ui-strings` green).
- `CONSTRAINTS.md` rules touched: engine purity/imports; `ENGINE_VERSION` bump on a new rule + older sealed Evaluations render; null-is-doubt (rule 8 clause added); no figures in Engine output; the Engine never references the status quo in R8 (amended); Evaluation only from i18n templates with by-doubt variants; explanations only for requested slots; sealed Evaluation only as template chips; not persisting the Evaluation; `deleteAllData` (no new store). Migration rules: not touched (no migration).

## Implementation Plan

1. Test-first literal table, then `iatrogenics.ts`, `evaluate`, version, index.
2. Intake/review/LLM code lists, prompt, i18n.
3. Fixture/version sweep; flow test; docs; negative checks; emulator walkthrough; evidence; `./init.sh`.

## Implementation Tasks

- [ ] `iatrogenics.ts` (D1–D6) + `iatrogenics.test.ts`: scenario 5 table; properties over a fixed pool of R2 fact vectors (at least one per R2 outcome, plus vectors with several `null`s) for X and SQ × `addsComplexity`: (P1) if some completion of the `null`s (X's and SQ's R2 facts and `addsComplexity`) makes X non-SQ with `addsComplexity = true` and rank(X) < rank(SQ), there is a Signal; (P2) firm ⇒ every completion does; (P3) SQ never flagged; (P4) `subtractiveAlternativeExists`, texts and other rules' facts outside R2 never change the output; input not mutated; Signals in input order. D6 negatives (incl. two status quos, `isStatusQuo: undefined`). R1–R7 tests: output unchanged when `isStatusQuo` varies where they already assert it.
- [ ] `evaluate.test.ts`: exact keys include `iatrogenics`; version `0.10.0`.
- [ ] `evaluation.test.ts`: `iatrogenics` last in its group; template keys exist.
- [ ] `sealedEvaluation.test.ts`: literal `0.9.0` → no chip; `0.10.0` with Signal → chip.
- [ ] Explanation contract mirror test, prompt version 4, slot validation for `iatrogenics`.
- [ ] `src/__tests__/iatrogenics-signal.test.tsx` (`renderRouter`, ES and EN): scenarios 1–4 through the form and Evaluation (chip, firm/doubt text, none on the status quo, no `%`/digits); 6 (seeded `0.9.0` sealed Decision, record, reveal); 7 (commit, sealed JSON); 8 via the explanation fake.
- [ ] Docs, evidence, `PROGRESS.md`.

## Verification Plan

- Focused: `npx jest src/engine src/intake src/review src/llm src/decision proxy src/__tests__/iatrogenics-signal` → green. Then `./init.sh` (baseline 122 suites / 2370 tests); only additions, version literals and named expectation updates may change.
- Flow coverage: new flow test (ES/EN); existing `evaluation-*`, `commit-*`, `full-cycle`, `optionality-signal`, `fragility-test`, `upside-magnitude`, `blind-review-reveal`, `decision-history` stay green.
- **Emulator walkthrough (agent-executable).** `%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe -avd Medium_Phone_API_36.1` and `npx expo start --go --android` in the background. Screenshots via `adb exec-out screencap -p` to `docs/evidence/engine-iatrogenics-signal/NN-*.png`, ES then EN: (a) firm `IATROGENIA` on the intervention, none on the status quo; (b) by doubt (complexity "I don't know"); (c) complexity No → no Signal; (d) a pre-existing committed Decision still opening. Stop only processes the agent started. If the environment fails, record a pending device step in `feature_list.json` and `PROGRESS.md` "Open items" and do not present the feature as fully verified. iOS not verified (no macOS).

### Negative Checks (apply, run, see fail, revert; record the failing count)

1. Read `addsComplexity === null` as `false` → by-doubt rows fail.
2. Ignore `X.byDoubt` for firmness → D3 rows and P2 fail.
3. Use SQ.profile instead of SQbest (drop D2) → "worse unknown" rows vs by-doubt SQ and P1 fail.
4. Let the status quo be flagged (drop the `isStatusQuo` branch) → status quo rows/P3 fail.
5. Use `<=` instead of `<` in the rank comparison → "not worse" diagonal rows fail.
6. Skip the more-than-one-status-quo check → D6 negative fails.
7. Leave `ENGINE_VERSION` at `0.9.0` → version tests fail.
8. Remove `'iatrogenics'` from `SEALED_SIGNAL_SOURCES` → sealed `0.10.0` test fails.
9. Remove `'iatrogenics'` from `EXPLAINED_SIGNAL_CODES` → mirror test fails.

## Evidence To Capture

Focused runs and `./init.sh` totals; negative-check counts; edited pre-existing tests with reasons; screenshots (ES/EN) or the pending device step with its reason.

## Validator Checklist

- [ ] R8 matches both tables, reasons, D1–D6 exactly; never firm with X by doubt or `addsComplexity` not `true`; status quo never flagged; no status quo id/profile/text in output.
- [ ] R2 reused, not re-encoded; `ENGINE_VERSION` `0.10.0`; `evaluate` includes `iatrogenics`; no migration, no Facts form or extraction change.
- [ ] Signal rendered from templates (card, reveal chip); LLM slot accepted for `iatrogenics`; `0.9.0` sealed Evaluations render.
- [ ] No digits/`%`; ES/EN complete; guard tests unrelaxed.
- [ ] Emulator screenshots present, or the pending device step recorded.
- [ ] Docs updated (domain-model, CONTEXT, CONSTRAINTS, build-brief, risks, modules, ARCHITECTURE); scope limited.
