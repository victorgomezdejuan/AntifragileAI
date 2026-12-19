# Feature Implementation Spec: The Engine emits an Optionality Signal on Options that close future options

## Source Feature

- `id`: engine-optionality-signal
- `area`: engine
- `depends_on`: `engine-fragility-test` (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment, review of 2026-12-19)

## Goal

Optionality ("the option is a substitute for knowledge": the right, not the obligation) is the core mechanism of antifragility (*Antifragile*, book IV). The build brief lists "prefer decisions that open options" as a complement, but today no Fact or Signal captures it. Reversibility (R1) only says whether the user can go back. It does not say whether the Option creates new choices or locks the user in. After this feature, the Facts form asks two qualitative questions per Option (yes / no / "I don't know"): `locksIn` and, when it can matter, `opensOptions`. A new rule **R7 (`src/engine/optionality.ts`)** emits an `optionality` Signal (code + `byDoubt` only) on an Option that **closes future options while another Option keeps them open**. The Evaluation card shows the `OPTIONALITY` / `OPCIONALIDAD` Signal from i18n templates. The revealed Review shows its sealed chip. The LLM can draft its body. `ENGINE_VERSION` moves to `0.9.0` (new rule) and schema v9 adds two columns.

The domain docs were updated first, during planning: `docs/domain-model.md` (Extracted Facts row, new rule 7 block, R1–R7 / R3 → R7 in the Evaluation paragraph, conditional-question list, scenario 9), `CONTEXT.md` (Heuristic Signal list, new "Optionality" term) and `CONSTRAINTS.md` (rule 7 doubt clause; the Engine never references the open alternative). The implementer only corrects them if the implementation shows an inaccuracy.

## R7 truth table (`0.9.0`)

**Posture** of each Option (internal, not emitted), from its own facts:

| `locksIn` \ `opensOptions` | `true` | `false` | `null` |
| --- | --- | --- | --- |
| `false` | open | open | open |
| `true` | open | **closing** | unknown |
| `null` | open | unknown | unknown |

**Signal on Option X**, with "others" = every other Option in the input (status quo included, no special case):

| X posture | some other open | none open, some other unknown | all others closing, or no other Option |
| --- | --- | --- | --- |
| closing | Signal, **firm** | Signal, by doubt | no Signal |
| unknown | Signal, by doubt | Signal, by doubt | no Signal |
| open | no Signal (others not read) | same | same |

**Reasons**, canonical order lock-in, new choices, alternative. They never repeat a code and are never empty:
- X open: only the declared facts that exclude it, i.e. `no_lock_in` (if `locksIn === false`) and/or `opens_options` (if `opensOptions === true`). No alternative reason.
- X closing or unknown: `locks_in` | `lock_in_unknown`, then `no_new_options` | `opens_options_unknown`, then exactly one of `open_alternative` | `open_alternative_unknown` | `no_open_alternative`.

Never firm without both X facts declared and an other Option declared open. `byDoubt` ⇔ Signal and not (X closing ∧ some other open). This is equivalent to "some completion of the `null`s, of X **or of the others**, triggers it". A property test checks it by brute force.

## Decisions (non-interactive planner session: recommended option + reason; the implementer copies D1–D10 to "Decided" in `docs/risks-and-open-questions.md`). **[human review]** = confirm in the PR; the implementation does not wait for it.

- **D1 — Comparative rule, not per-Option only [human review].** The notes ask to decide between the R3–R6 convention (the Option's own facts only) and a comparison. Chosen: a comparison. The Signal needs another Option that keeps options open. **Reason**: `user_visible_behavior` says "on Options that close options while another Option keeps them open". Lock-in is only a cost when a less locking path exists: when every Option locks in, flagging all of them adds noise without guiding the choice. The comparison reads only the other Options' R7 facts (their posture), never their texts or other rules. Discarded: per-Option only (simpler, but it flags a lock-in even when there is no alternative and contradicts the feature text).
- **D2 — Two stable top-level facts** `OptionFacts.locksIn: boolean | null`, `OptionFacts.opensOptions: boolean | null`. Same names in the form/extraction; columns `locks_in`, `opens_options` (`INTEGER CHECK (… IN (0, 1))`, mapped with `toBool`). Typed like R4–R6.
- **D3 — `opensOptions = true` excludes closing, even with `locksIn = true` [human review].** An Option that ties the user down but opens new choices (e.g. a contract that builds skills and contacts) is "open" and is not flagged. It also counts as an open alternative for other Options. **Reason**: Taleb's optionality is convexity from choices. Gaining options compensates the lock-in, and "a declared fact excludes the Signal" is the R4/R5 pattern. Discarded: `locksIn` alone triggers (more Signals, and it ignores the "opens new choices" half of the question).
- **D4 — Applicability.** `locksIn` is always asked (mandatory, "I don't know" allowed). `opensOptions` only when `locksIn ∈ {true, UNKNOWN}`. With `locksIn = false` the posture is open whatever the answer, so it is not asked and is stored `NULL`. A question depends only on the same Option's earlier answers (no cross-Option applicability in the form). FACT order: `… affectsOthers, reliesOnAdviceWithoutSkin, locksIn, opensOptions` (also `EXTRACTED_FACT_FIELDS`, parity test). Rendered last in `FactsForm.tsx`.
- **D5 — No reference to the alternative in the output.** `OptionOptionality = { optionId, signal, byDoubt, reasons }`, `OptionalitySignal = { code: 'optionality', optionId, byDoubt }`, same shape as R3–R6. No `alternativeOptionIds`. The UI text says "another Option" without naming it. **Reason**: `CONSTRAINTS.md` (Engine output is only codes, booleans, `optionId`, `engineVersion`; amended to say so for R7); the sealed-summary and explanation-slot shapes stay unchanged. A named alternative can be a later feature.
- **D6 — Validation.** R7 validates every Option before comparing: base (`validateOptionBase`), then `locksIn`, then `opensOptions` (`true`/`false`/`null`; anything else, `undefined` included → `EngineInputError('invalid_fact_value', 'locksIn' | 'opensOptions')`, no value in the message); envelope and duplicate guard as in R3–R6. R1–R6 do not validate them (property tests: their outputs are identical for every value).
- **D7 — Migration v9, no backfill [human review: consequence].** `ALTER TABLE option_facts ADD COLUMN locks_in INTEGER CHECK (locks_in IN (0, 1));` plus `opens_options`. No trigger change (`ADD COLUMN` does not fire `option_facts_sealed_update`). Consequence: every Option of an already evaluated, **unsealed** Dilemma is "unknown", so **every Option shows OPTIONALITY by doubt** until the user answers. Its form shows "I don't know" for both questions (`answersFromRecord`). This is honest and conservative, the same pattern as v7/v8. Record it as a risk row.
- **D8 — `ENGINE_VERSION = '0.9.0'`** (minor: new rule). `evaluate()` adds `optionality: classifyOptionality(facts)` after `skinInTheGame`. Update the comments in `version.ts`, `facts.ts`, `evaluate.ts` ("R1–R7").
- **D9 — Older sealed Evaluations.** `summarizeSealedEvaluation` gains `{ code: 'optionality', section: 'optionality' }` last in `SEALED_SIGNAL_SOURCES`. A missing section (Engine < `0.9.0`) already means "no Signals of that rule". Guard it with a literal `0.8.0` sealed fixture (unit) and a seeded `0.8.0` Decision revealed in the flow test. Nothing re-evaluates sealed JSON.
- **D10 — Texts and LLM.** `SIGNAL_CODES` and `EXPLAINED_SIGNAL_CODES` gain `'optionality'` last (mirror test). The explanation prompt gets one `signal optionality` line per language: `EXPLANATION_PROMPT_VERSION` 2 → 3. The extraction prompt gets two lines per language, "fifteen" → "seventeen": `EXTRACTION_PROMPT_VERSION` 3 → 4. Both new extraction fields are nullable booleans in the tool schema, derived from the contract. Signal reasons are not shown in the UI (as for R3–R6), so there are no reason i18n keys.

## Non-Goals

- Changing R1–R6, the commit gates, the Ruin block or the Barbell structure.
- Naming or linking the open alternative; a "keep options open" suggestion generated by the Engine.
- Any figure, scale, count of options or probability.
- Recomputing, migrating or relabelling sealed Decisions; reasons in the revealed Review.
- `engine-iatrogenics-signal` (next feature; it will reuse the comparative pattern against the status quo).

## Job Story

When one of my Options ties me down while another would keep my choices open,
I want the Evaluation to point that out,
so I can weigh what I give up by closing doors before I commit.

## Acceptance Scenarios

1. **Firm Signal.** Option A: lock-in "Yes", new choices "No". Status quo: lock-in "No" → A's card shows `OPTIONALITY` with the firm template. The status quo has no Signal. The new-choices question is not shown for the status quo.
2. **Opens options excludes.** A: lock-in "Yes", new choices "Yes" → no Signal on A.
3. **By doubt.** A closing, status quo lock-in "I don't know" → A's Signal is `BY DOUBT` with the doubt template. A lock-in "I don't know" + new choices "I don't know", status quo open → by doubt.
4. **No alternative.** A and the status quo both closing → no Signal on either.
5. **Engine table.** A literal hand-written table covering: the 9 posture combinations of a single X against one open other; X closing/unknown × other open/unknown/closing; a three-Option case where the only open one is the second Option; a single-Option input (no Signal, `no_open_alternative`); every distinct reason list. Plus `engineVersion === '0.9.0'` from `classifyOptionality` and `evaluate`, invalid/`undefined` values → `EngineInputError` naming the field, and the exact-keys / no-digits checks.
6. **Prefill.** An extraction with `locksIn: true, opensOptions: false` prefills both. `null` → unanswered. `opensOptions` with `locksIn: false` is dropped (`toOptionFactsAnswers`). A missing key or a non-boolean → `invalid_response`.
7. **Migration.** v8 → v9 keeps every row with both columns `NULL`. CHECK rejects `2`. Committed rows stay immutable. A v8 evaluated Dilemma re-renders with `OPTIONALITY` + `BY DOUBT` on every Option. Its form shows "I don't know" for lock-in and for new choices.
8. **Older sealed Evaluation.** A Decision sealed with a literal `0.8.0` Evaluation (no `optionality` key) reveals its chips with no Optionality chip and no error. A `0.9.0` one with the Signal on the chosen Option reveals the `OPTIONALITY` chip.
9. **Commit.** Committing an Option (Canica) seals `locksIn`/`opensOptions` in `sealed_facts_json` and `optionality` + `engineVersion: '0.9.0'` in `sealed_evaluation_json`.
10. **Explanations.** A view with an Optionality Signal requests slot `signal:o<n>:optionality`. A valid LLM body replaces the template body, while the chip/title stay templates.
11. **i18n.** Scenarios 1–4 in ES and EN. No `%` or digits in the new questions, Signal texts or prompt lines.

## Repository Research

### Files Inspected

- Engine: `src/engine/{facts,version,index,evaluate,validation,skinInTheGame,lindy,barbell,asymmetry}.ts` (R3–R6 structure: `validate…Option`, `classifyOption…`, `classify…` with `validateEnvelope` + `createDuplicateGuard`, Signal list in input order).
- Intake: `src/intake/facts.ts` (`FACT_FIELDS`, `FACT_FIELD_VALUES`, `applicableFields`, `toNewOptionFacts`, `RECORD_FIELD`, `answersFromRecord`, `toOptionFacts`), `src/intake/components/FactsForm.tsx` (explicit `question('…')` list, generic boolean choices), `src/intake/evaluation.ts` (`SIGNAL_CODES`, `buildEvaluationView` `signalSources`), `src/intake/components/EvaluationScreen.tsx` (generic `evaluation.signals.<code>.{title,firm,doubt}`).
- Review: `src/review/sealedEvaluation.ts` (`SEALED_SIGNAL_SOURCES`, missing section = no Signals), `src/review/components/BlindReviewReveal.tsx` (generic chips).
- LLM/proxy: `src/llm/extraction/contract.ts`, `src/llm/explanation/{contract,validate}.ts` (`EXPLAINED_SIGNAL_CODES`), `proxy/prompt.ts` (`EXTRACTION_PROMPT_VERSION = 3`, "fifteen"), `proxy/explanationPrompt.ts` (`EXPLANATION_PROMPT_VERSION = 2`), `proxy/testing/fakes.ts`, `proxy/__tests__/fixtures/*.json`.
- DB: `src/db/migrations.ts` (V8 is last, `MIGRATIONS`), `src/db/optionFactsRepository.ts`, `src/db/records.ts`, `src/privacy/testing/seedUserData.ts`.
- i18n: `src/i18n/locales/{es,en}.ts` (`facts.questions.*`, `evaluation.signals.*`).
- Docs: `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`, `docs/specs/engine-fragility-test.md`, `docs/evidence/engine-fragility-test/evidence.md`.
- Sweep scope (`grep -rl reliesOnAdviceWithoutSkin`): about 60 files, i.e. every engine rule test, DB/intake/LLM/decision/review tests, 20 flow tests answering the form (e.g. `full-cycle.test.tsx` answers via `[field, choice]` tuples) and 9 proxy fixtures.

### Patterns To Follow

One rule per file; closed reason unions; literal tables; exhaustive `Record` maps; contiguous migrations with "empty → latest" and "vN-1 → vN with data" tests; generic Facts plumbing driven by `FACT_FIELDS`; generic Signal rendering driven by `SIGNAL_CODES`.

### Current Gaps

- No Engine rule reads another Option yet: R7 is the first. Its doc comment and the domain block state it explicitly.

## Technical Approach

1. **Engine**: add the fields to `facts.ts`. Create `optionality.ts`: validate all Options (D6), compute each posture, then each Option's result by the tables above, and the Signals in input order. It is pure: no clock, no randomness, it does not mutate the input. Export it from `index.ts`. Add `optionality` to `Evaluation`/`evaluate`. `version.ts` → `0.9.0`.
2. **DB**: `V9` + `{ version: 9, sql: V9 }`. Add both columns to the row type, the mapper, the upsert list/`excluded`/params and `OptionFactsRecord`/`NewOptionFacts`.
3. **Intake**: answers type, `FACT_FIELDS`, `BOOLEAN_VALUES`, D4 applicability, `toNewOptionFacts`, `RECORD_FIELD`, `toOptionFacts`; `SIGNAL_CODES` + `signalSources.optionality`. Two `question()` calls after `reliesOnAdviceWithoutSkin`.
4. **Review**: `SEALED_SIGNAL_SOURCES` entry, plus the `OptionalitySignal` type in the `satisfies` union.
5. **LLM**: extraction contract fields/values/value map and prompt lines; explanation codes and prompt line; both versions; every fixture and literal.
6. **Fixtures**: add `locksIn`/`opensOptions` to every `OptionFacts`/`NewOptionFacts` literal and seed helper. Flow helpers answer "No" to lock-in by default, so existing Evaluations show no new Signal. Where a test asserts the exact Signal list, the implementer chooses answers that keep it, or updates the expectation and records it in the evidence.

### i18n texts (no digits)

- `facts.questions.locksIn.label`: ES "¿Esta Opción te ata con compromisos, permanencias o costes que te impedirían tomar otros caminos más adelante?" / EN "Does this Option tie you down with commitments, lock-in periods or costs that would stop you from taking other paths later?"
- `.hint`: ES "Por ejemplo, una hipoteca, un contrato con permanencia o una inversión difícil de recuperar. Responde «No» si podrías cambiar de rumbo sin quedar atrapado." / EN "For example, a mortgage, a contract with an early-exit penalty or an investment that is hard to get back. Answer No if you could change course without being trapped."
- `facts.questions.opensOptions.label`: ES "¿Te abre nuevas posibilidades que podrías aprovechar más adelante si te convienen, sin obligación de hacerlo?" / EN "Does it open new possibilities you could take up later if they suit you, with no obligation to do so?"
- `.hint`: ES "Por ejemplo, contactos, habilidades o puertas que hoy no tienes. Es el derecho, no la obligación." / EN "For example, contacts, skills or doors you do not have today. It is the right, not the obligation."
- `evaluation.signals.optionality.title`: ES "OPCIONALIDAD" / EN "OPTIONALITY".
- `.firm`: ES "Te ata y no te abre nuevas posibilidades, mientras que otra Opción mantiene tus opciones abiertas. Antes de cerrar puertas, pregúntate qué ganas a cambio de renunciar a elegir más adelante." / EN "It ties you down and does not open new possibilities, while another Option keeps your options open. Before closing doors, ask yourself what you gain in exchange for giving up choosing later."
- `.doubt`: ES "No has declarado si te ata, si te abre nuevas posibilidades o si otra Opción mantiene tus opciones abiertas. Revísalo antes de cerrar puertas." / EN "You have not stated whether it ties you down, whether it opens new possibilities or whether another Option keeps your options open. Check it before closing doors."
- Extraction prompt (after `reliesOnAdviceWithoutSkin`), ES "- locksIn: true si la Opción ata con compromisos, permanencias, exclusividades o costes difíciles de recuperar que impedirían tomar otros caminos más adelante; false si se podría cambiar de rumbo sin quedar atrapado. Clave para Opcionalidad." / "- opensOptions: solo si locksIn no es false: true si la Opción abre posibilidades nuevas (contactos, habilidades, puertas) que se podrían aprovechar más adelante sin obligación; false si no. Clave para Opcionalidad." EN equivalents ("Key for Optionality").
- Explanation prompt, ES "- signal optionality (Señal Opcionalidad): la Opción ata con compromisos o costes que cierran caminos futuros y no abre posibilidades nuevas, mientras otra Opción mantiene las opciones abiertas; una opción es el derecho, no la obligación, de elegir más adelante. Por duda: falta declarar si ata, si abre posibilidades o si otra Opción mantiene las opciones abiertas. No digas qué Opción elegir." EN equivalent ("Optionality Signal … Do not say which Option to choose.").

## Expected File Changes

- Already changed during planning: `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`.
- Create: `src/engine/optionality.ts`, `src/engine/__tests__/optionality.test.ts`, `src/__tests__/optionality-signal.test.tsx`.
- Modify: `src/engine/{facts,version,index,evaluate}.ts`; `src/db/{migrations,optionFactsRepository,records}.ts`; `src/intake/{facts,evaluation}.ts`, `src/intake/components/FactsForm.tsx`; `src/review/sealedEvaluation.ts`; `src/llm/extraction/contract.ts`, `src/llm/explanation/contract.ts`; `proxy/{prompt,explanationPrompt}.ts`, `proxy/testing/fakes.ts` if it lists codes; `src/i18n/locales/{es,en}.ts`; `src/privacy/testing/seedUserData.ts`; the sweep tests/fixtures listed above.
- Docs at the end: `docs/build-brief.md` (Goal 1 lists Optionality), `docs/risks-and-open-questions.md`, `docs/architecture/modules.md` (`optionality.ts`, `version.ts` 0.9.0, migrations v9), `ARCHITECTURE.md` (status line: schema v9, rules 1–7), `feature_list.json` (this entry), `PROGRESS.md`, `docs/evidence/engine-optionality-signal/`.

## Visual Design Impact

UI: yes; `DESIGN.md` tokens binding. `/facts/[id]` gains two single-choice questions (existing `FactQuestion`). `/evaluation/[id]` and the revealed Review gain a `heuristic`-tone chip with the existing Signal layout. No new component, colour or token.

## Durable Documentation Impact

- `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`: **updated during planning**.
- `docs/build-brief.md`: update Goal 1. `docs/risks-and-open-questions.md`: D1–D10 under Decided; a risk row for the pre-v9 by-doubt noise (mitigation: the form question; re-check in `facts-flow-user-validation`); an open question on whether users distinguish lock-in (R7) from added commitments (R4).
- `docs/architecture/modules.md`, `ARCHITECTURE.md`: update (rule count, schema v9). `PROGRESS.md`: schema v9, `ENGINE_VERSION 0.9.0`, prompt versions 4/3.
- `AGENTS.md`, `DESIGN.md`, `docs/technical-discovery.md`: not needed.

## Product Rules Impact

- Engine deterministic, pure; the LLM never classifies: **applies**. R7 reads only declared facts. `purity.test.ts`, the literal table and the determinism/no-mutation tests guard it.
- Ventana gate: **applies, unchanged** (R1 and the commit gates untouched; the Signal never blocks).
- Sealed Reasoning immutable/hidden: **applies** (D9; triggers untouched; the chip is shown only after the reveal).
- No invented probabilities: **applies** (yes/no facts; no digits in texts, prompts or output).
- Content on device / proxy: **applies** (no new store or log; errors carry field names only).
- Crisis interruption: **not applicable** (no new free text).
- i18n ES/EN: **applies** (`catalogs`, `no-hardcoded-ui-strings` green).
- `CONSTRAINTS.md` rules touched: `ENGINE_VERSION` bump for a new rule + new fields with a `NULL` migration + older sealed Evaluations render; null-is-doubt (rule 7 clause added); no figures in Engine output; the Engine never references the alternative (amended); migrations never edited (new v9); SQL `?` parameters; extraction/explanation schemas without numeric fields or extra keys; LLM `null` → unanswered; "I don't know"/not applicable → `NULL`; Evaluation only from i18n templates with by-doubt variants; explanations only for requested slots; sealed Evaluation shown only as template chips; `deleteAllData` (no new store); `confirmFacts` writer guard (unchanged).

## Implementation Plan

1. Engine facts, `optionality.ts`, `evaluate`, version; literal table first (test-first).
2. Migration v9, repository, records; migration tests.
3. Intake plumbing, form questions, `SIGNAL_CODES`, sealed sources, i18n.
4. LLM contracts, prompts, versions, fixtures.
5. Fixture sweep, flow test, docs, negative checks, emulator walkthrough, evidence, `./init.sh`.

## Implementation Tasks

- [ ] `facts.ts`/`index.ts`; `optionality.ts` (D1, D3, D5, D6, header citing Taleb); `evaluate.ts`; `version.ts` `0.9.0`.
- [ ] `optionality.test.ts`: literal table (scenario 5). Properties over all 2–3-Option combinations of the 9 fact pairs: `byDoubt` ⇔ not firm, and Signal ⇔ some brute-force completion of `null`s (X and others) triggers it; firm ⇒ X `true`/`false` and an other declared open; X open ⇒ no alternative reason; canonical order; Signals in input order; input not mutated; `isStatusQuo` ignored (flipping it never changes output). D6 negatives. R1–R6 tests: output identical for every value of the two facts.
- [ ] V9; `migrations.test.ts`: empty → v9 (`LATEST` 9, both CHECKs), v8 → v9 with data. Repository round-trip.
- [ ] Intake: D4 applicability test; `answersFromRecord` (pre-v9 `NULL` → "I don't know" for both); `buildEvaluationView` orders `optionality` last in its group; form questions.
- [ ] `sealedEvaluation.test.ts`: literal `0.8.0` JSON → no Optionality; `0.9.0` with the Signal → `optionality` chip.
- [ ] LLM: contracts, prompt lines, versions 4 and 3, fixtures; extraction validate/mapping tests; explanation slot/validate test for `optionality`.
- [ ] `src/__tests__/optionality-signal.test.tsx` (`renderRouter`, ES and EN): scenarios 1–4 through the form and the Evaluation (questions shown/hidden, chip, firm/doubt text, no `%`/digits); 6 with `setExtractDilemma`; 7 (seeded v8-shaped rows with `NULL` columns); 8 (`0.8.0` sealed Decision, record, reveal); 9 (commit Canica, check sealed JSON).
- [ ] Remaining docs; evidence; `PROGRESS.md`.

## Verification Plan

- Focused: `npx jest src/engine src/db src/intake src/llm proxy src/review src/decision src/__tests__/optionality-signal` → green. Then `./init.sh` (baseline 120 suites / 2274 tests). Every existing suite passes. Only fixture additions, flow-helper answers and expectation updates named in the evidence may change.
- Flow coverage: the new flow test (ES/EN). Existing flows (`full-cycle`, `commit-*`, `evaluation-*`, `facts-*`, `fragility-test`, `upside-magnitude`, `blind-review-reveal`, `decision-history`) stay green.
- **Emulator walkthrough (mandatory, agent-executable).** `%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe -avd Medium_Phone_API_36.1` and `npx expo start --go --android`, both in the background. Check the log for `schema v8 -> v9` (or a sequence ending in v9). Screenshots to `docs/evidence/engine-optionality-signal/NN-*.png` via `adb exec-out screencap -p`, in ES then EN: (a) lock-in question; new-choices question shown for "Yes", hidden for "No"; (b) firm `OPCIONALIDAD` on the locking Option, none on the status quo; (c) by doubt; (d) new choices "Yes" → no Signal; (e) a pre-v9 evaluated Dilemma showing by-doubt Signals; (f) a pre-existing committed Decision still opening. Afterwards stop **only** the processes the agent started. If the environment fails, record the walkthrough as a pending device step in `feature_list.json` and in `PROGRESS.md` "Open items" with these steps, and never present the feature as fully verified. iOS is not verified (no macOS). If Expo Go holds a newer-branch DB, `adb shell pm clear host.exp.exponent` and note it.

### Negative Checks (apply, run, see fail, revert; record the failing count)

1. Treat `locksIn === null` as `false` → table + by-doubt rows fail.
2. Ignore `opensOptions` (closing = `locksIn === true`) → D3 rows fail.
3. Drop the alternative condition (Signal whenever X closing/unknown) → "no alternative" rows fail.
4. Count X itself as its own alternative → "all others closing" rows fail.
5. Make a Signal firm when the alternative is only unknown → by-doubt rows and the brute-force property fail.
6. Skip validation of `opensOptions` → D6 negatives fail.
7. Leave `ENGINE_VERSION` at `0.8.0` → version tests fail.
8. Remove `'optionality'` from `EXPLAINED_SIGNAL_CODES` → mirror test fails.
9. Make `opensOptions` always applicable → D4 test fails.

## Evidence To Capture

Focused runs and `./init.sh` totals; negative-check counts; the list of edited pre-existing tests with reasons; migration test names; screenshots (ES/EN) in `docs/evidence/engine-optionality-signal/`, or the pending device step with its reason.

## Validator Checklist

- [ ] R7 matches the posture and Signal tables, reasons and D3/D5/D6 exactly; never firm by doubt; no alternative id or text in the output.
- [ ] `ENGINE_VERSION` `0.9.0`; `evaluate` includes `optionality`; v9 is new with no backfill; v1–v8 and the triggers untouched.
- [ ] Questions follow D4; "I don't know" → `NULL`; prefill `null` → unanswered; non-applicable dropped.
- [ ] Signal rendered from templates (card, reveal chip); LLM slot accepted only for `optionality`; older `0.8.0` sealed Evaluations render.
- [ ] No digits/`%`; ES/EN complete; no hardcoded strings/colours; guard tests unrelaxed.
- [ ] Emulator screenshots present, or the pending device step recorded.
- [ ] Docs updated (domain-model, CONTEXT, CONSTRAINTS, build-brief, risks, modules, ARCHITECTURE); scope limited to this feature.
