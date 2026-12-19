# Feature Implementation Spec: The Engine detects fragility by whether harm accelerates with the size of the shock

## Source Feature

- `id`: engine-fragility-test
- `area`: engine
- `depends_on`: `engine-upside-magnitude`, `evaluation-screen`, `llm-facts-prefill` (all accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment, review of 2026-12-19)

## Goal

Taleb defines fragility operationally as concavity to stressors: harm that **accelerates** as the shock grows (Taleb & Douady; Taleb, Canetti et al., IMF 2012). Today R2 (`src/engine/asymmetry.ts`, `0.7.0`) only infers concavity from Ruin or an unbounded L_max, and convexity from the Upside. It never asks the second-order question, and it never asks whether the Option gains from variability. After this feature, the Facts form asks two qualitative questions per Option (yes / no / "I don't know", no figures): `harmAccelerates` and `gainsFromVariability`. R2 uses them as in the truth table below. The extraction contract and prompt, the Evaluation reasons and the concave Warning text carry the change. `ENGINE_VERSION` moves to `0.8.0` and schema v8 adds two columns. Sealed Evaluations of older versions are never recomputed and still render.

The domain docs were updated first, during planning: `docs/domain-model.md` (rule 2 statement, "Fragility test" block, reason codes, validation, older versions, Extracted Facts row, scenario 8), `CONTEXT.md` (Upside, Asymmetry Profile, new "Fragility test" term) and `CONSTRAINTS.md` (R2 doubt clause). The implementer only corrects them if the implementation shows an inaccuracy.

## R2 truth table (`0.8.0`)

1. Ruin `true`/`null` or L_max `unbounded`/`null`: **unchanged from `0.7.0`** (concave, same `byDoubt`, same reasons). `harmAccelerates` and `gainsFromVariability` are not read.
2. Ruin `false` + L_max `bounded`:
   - `harmAccelerates = true`: **concave, firm**. Reasons `[no_ruin_risk, l_max_bounded, harm_accelerates]`. Firm Warning.
   - `harmAccelerates = null`: **concave, by doubt**. Reasons `[no_ruin_risk, l_max_bounded, harm_acceleration_unknown]`. By-doubt Warning.
   - `harmAccelerates = false`: the `0.7.0` Upside step runs, with `harm_not_accelerating` inserted after `l_max_bounded`. It gives a provisional verdict V, then:

| V (from the `0.7.0` Upside step) | gains `true` | gains `false` | gains `null` |
| --- | --- | --- | --- |
| **candidate** (Upside `open`; or `bounded` + `lMax.magnitude low` + `much_larger`) | convex, firm | linear, firm | linear, by doubt |
| **open by doubt** (Upside `null`; or bounded with low/`null` × much_larger/`null`, not both declared) | linear, by doubt | linear, firm | linear, by doubt |
| **linear firm** (bounded + L_max magnitude `medium`/`high`, or `not_much_larger`) | linear, firm (gains not read, no gains reason) | same | same |

When gains is read, its reason goes last: `gains_from_variability` / `no_gains_from_variability` / `gains_from_variability_unknown`. Canonical order: Ruin, L_max, harm acceleration, L_max magnitude, Upside, Upside magnitude, gains. The result is never convex by doubt. `byDoubt` ⇔ some completion of the `null` facts would give a strictly better profile. Example, the old "open Upside" convex case: `[no_ruin_risk, l_max_bounded, harm_not_accelerating, upside_open, gains_from_variability]`.

## Decisions (non-interactive planner session: recommended option + reason; the implementer copies D1–D10 to "Decided" in `docs/risks-and-open-questions.md`). **[human review]** = confirm in the PR; the implementation does not wait for it.

- **D1 — Data shape.** Two stable top-level facts, typed like R4–R6: `OptionFacts.harmAccelerates: boolean | null` and `OptionFacts.gainsFromVariability: boolean | null`. They use the same names in the form/extraction and the columns `harm_accelerates`, `gains_from_variability` (`INTEGER CHECK (… IN (0, 1))`, mapped with the existing `toBool`). **Reason**: both are yes/no questions about the whole Option, not about the L_max or Upside texts. Nesting them would complicate the existing `lMax`/`upside` literals for no gain.
- **D2 — `harmAccelerates = null` ⇒ concave by doubt [human review].** **Reason**: `CONSTRAINTS.md` requires "the worst profile compatible with the declared facts", and concave is compatible. Discarded: linear by doubt. It produces fewer Warnings but relaxes a durable rule. Consequence: see D7.
- **D3 — `gainsFromVariability` is necessary for convex, not sufficient [human review].** Convex needs `gains = true` **and** a `0.7.0` convex candidate. `gains = false` makes even an open Upside linear firm. **Reason**: the feature notes say "needed, together with a bounded L_max and no Ruin". Keeping the Upside condition keeps U >> L and the R3 coherence (the only bounded convex case is magnitude `low`, which excludes Barbell). Discarded: gains alone as sufficient (that would make a small bounded gain convex).
- **D4 — Not read where it cannot change the output.** In the concave branch of step 1, neither fact is read and no new reason appears. A user is never shown "you have not stated…" for a question the form did not ask. Ruin `null` + harm `true` therefore stays "concave by doubt": still concave, and the question is not asked. Gains is not read after a linear-firm V.
- **D5 — Validation.** R2 validates both facts on every Option (`true`/`false`/`null`; anything else, `undefined` included → `EngineInputError('invalid_fact_value', 'harmAccelerates' | 'gainsFromVariability')`, with no value in the message). Order: after `upside.magnitude`, harm then gains. R1 and R3–R6 do not validate them. Their outputs are identical for every value (property tests).
- **D6 — Form order and applicability.** `FACT_FIELDS` (and `EXTRACTED_FACT_FIELDS`, same order, parity test): `… lMaxBoundedness, lMaxMagnitude, harmAccelerates, upsideShape, upsideMagnitude, gainsFromVariability, addsComplexity …`. In `FactsForm.tsx`, `harmAccelerates` goes after `lMaxMagnitude` (before the Upside text field) and `gainsFromVariability` after `upsideMagnitude`. A question only depends on earlier ones. Applicability (`applicableFields`):
  - `harmAccelerates`: `ruinRisk === false && lMaxBoundedness === 'bounded'`.
  - `upsideMagnitude`: the existing condition **plus** `harmAccelerates === false`.
  - `gainsFromVariability`: `ruinRisk === false && lMaxBoundedness === 'bounded' && harmAccelerates === false && (upsideShape === 'open' || upsideShape === UNKNOWN || (upsideShape === 'bounded' && lMaxMagnitude ∈ {low, UNKNOWN} && upsideMagnitude ∈ {much_larger, UNKNOWN}))`.
  - Both are mandatory with an explicit "I don't know" when they apply. Not applicable → `NULL`.
- **D7 — Migration v8, no backfill [human review: consequence].** `ALTER TABLE option_facts ADD COLUMN harm_accelerates INTEGER CHECK (harm_accelerates IN (0, 1));` plus the same for `gains_from_variability`. Nothing else: no trigger change (`ADD COLUMN` does not fire `option_facts_sealed_update`). Consequence: an already evaluated, **unsealed** Dilemma whose Option has no Ruin and a bounded L_max now shows **concave by doubt + a by-doubt Warning** until the user answers the harm question. Its form preselects "I don't know" (`answersFromRecord`). The upside-magnitude and gains questions are hidden until harm is "No", and the stored upside magnitude is not restored after that (the user re-answers it). This is honest and conservative, and the same pattern as v7. Record it as a risk row.
- **D8 — `ENGINE_VERSION = '0.8.0'`** (same Facts, different R2 output). Update the version-history comment in `version.ts` and the header comments in `asymmetry.ts`/`facts.ts`.
- **D9 — Older sealed Evaluations.** Nothing re-evaluates `sealed_facts_json`. `summarizeSealedEvaluation` reads profile/Warnings/Signals from closed lists, never reasons or versions. A sealed `0.7.0` convex stays `CONVEX`. Guarded by a literal `0.7.0` fixture (unit) and a seeded `0.7.0` Decision revealed in the flow test.
- **D10 — Texts touched by the meaning change.** The concave Warning templates (`evaluation.warnings.concave.{firm,doubt}`) and the `concave_profile` line of `proxy/explanationPrompt.ts` (ES/EN) name the new cause. `EXPLANATION_PROMPT_VERSION` 1 → 2. The extraction prompt gets two lines per language, "thirteen" → "fifteen" facts, and `EXTRACTION_PROMPT_VERSION` 2 → 3. Both new fields are nullable booleans in the tool schema, derived from the contract (no numeric fields).

## Non-Goals

- Changing R1 (Ventana stays reversibility/Ruin), R3–R6, the commit gates or the Ruin block.
- Any figure, ratio, curve, "how much faster" scale or probability.
- Recomputing, migrating or re-labelling sealed Decisions; reasons in the revealed Review.
- New Evaluation card, chip, colour or LLM slot.
- `engine-optionality-signal` / `engine-iatrogenics-signal` (next features).

## Job Story

When an Option has a capped loss but small setbacks could snowball into much larger damage,
I want the Evaluation to call it fragile (concave) and to call only Options that can profit from surprises convex,
so I do not mistake a bounded but fragile bet for an antifragile one.

## Acceptance Scenarios

1. **Accelerating harm is concave.** Option A: Ruin "No", L_max bounded, harm "Yes" → `CONCAVE` firm, a firm concave Warning naming accelerating harm, reasons "No risk of Ruin. / The maximum loss is capped. / The harm grows faster than the size of the setback.". The Upside-magnitude and gains questions are not shown.
2. **Unknown harm is concave by doubt.** Harm "I don't know" → `CONCAVE` + `BY DOUBT`, by-doubt Warning, `harm_acceleration_unknown`.
3. **Convex needs gains.** Harm "No", Upside open, gains "Yes" → `CONVEX` firm with the 5 reasons above. Gains "No" → `LINEAR` firm. Gains "I don't know" → `LINEAR` + `BY DOUBT`.
4. **U >> L path.** Harm "No", bounded, Small, Upside bounded + "Far larger", gains "Yes" → `CONVEX`. Same with L_max magnitude "Medium" → gains question **not shown**, `LINEAR` firm, Barbell Signal as before.
5. **Unchanged concave cases.** Ruin "Yes"/"I don't know" or L_max unbounded/"I don't know" → neither new question is shown. The R2 output equals `0.7.0` (profile, `byDoubt`, reasons).
6. **Engine table.** A literal hand-written table with: the step-1 rows (Ruin × L_max, harm/gains ignored); harm `true`/`null` rows; the 3 V classes × 3 gains values with representative Upside/magnitude combinations (at least one per V row of the table above, open and bounded); every distinct reason list. Plus `engineVersion === '0.8.0'` and invalid/`undefined` values → `EngineInputError` naming the field.
7. **Prefill.** An extraction with `harmAccelerates: false, gainsFromVariability: true` prefills both when applicable. `null` → unanswered. A non-applicable value is dropped (`toOptionFactsAnswers`). A missing key or a non-boolean → `invalid_response`.
8. **Migration.** v7 → v8 keeps every row with both columns `NULL`. CHECK rejects `2`. Committed rows stay immutable. A v7 evaluated Dilemma (no Ruin, bounded) re-renders `CONCAVE` + `BY DOUBT`, and its form shows "I don't know" for the harm question.
9. **Older sealed Evaluation.** A Decision sealed with a literal `0.7.0` convex Evaluation reveals `CONVEX` with no error. A `0.8.0` concave-by-harm one reveals `CONCAVE`.
10. **Commit.** Committing a convex Option (Canica) seals `harmAccelerates: false`, `gainsFromVariability: true` in `sealed_facts_json` and `engineVersion: '0.8.0'`.
11. **i18n.** Scenarios 1–4 in ES and EN. No `%` or digits in the new texts, the Warning texts or the prompt lines.

## Repository Research

### Files Inspected

- Engine: `src/engine/{asymmetry,facts,version,validation}.ts` (R2 `classifyBoundedUpside`, D4 validation order of `0.7.0`).
- Intake: `src/intake/facts.ts` (`FACT_FIELDS`, `FACT_FIELD_VALUES`, `applicableFields`, `toNewOptionFacts`, `RECORD_FIELD`, `answersFromRecord`), `src/intake/components/FactsForm.tsx` (boolean choices are generic via `facts.answers.yes/no`; questions rendered by explicit `question('…')` list, lines ~538–549), `src/intake/evaluation.ts` (`concave_profile`, reason key maps).
- DB: `src/db/migrations.ts` (V7, `MIGRATIONS`, boolean columns like `affects_others`), `src/db/optionFactsRepository.ts` (`toBool`, upsert column list), `src/db/records.ts`.
- LLM/proxy: `src/llm/extraction/contract.ts`, `proxy/prompt.ts` (`EXTRACTION_PROMPT_VERSION = 2`, "thirteen facts"), `proxy/explanationPrompt.ts` (`EXPLANATION_PROMPT_VERSION = 1`, `concave_profile` description names only L_max/Ruin), `proxy/__tests__/fixtures/*.json`.
- Review: `src/review/sealedEvaluation.ts` (closed profile list, no reasons).
- i18n: `src/i18n/locales/{es,en}.ts` (`facts.questions.*`, `evaluation.warnings.concave`, `evaluation.reasons.asymmetry`).
- Tests that will be touched (from `grep upsideMagnitude|magnitude: null`): engine rule tests, `src/intake/__tests__/{facts,evaluation}.test.ts`, `src/db/__tests__/{migrations,repositories,sealed-immutability}.test.ts`, `src/llm/__tests__/{client,gateway,mapping,validate}.test.ts`, `src/review/__tests__/{reveal,sealedEvaluation}.test.ts`, `src/decision/__tests__/commit-barbell.test.ts`, flow tests `full-cycle`, `commit-barbell`, `facts-form`, `blind-review-reveal`, `decision-history`, `upside-magnitude`, plus the three that assert the concave Warning text (`evaluation-screen`, `evaluation-explanations`, `evaluation-explanations-wiring`).
- Pattern: `docs/specs/engine-upside-magnitude.md`, `docs/evidence/engine-upside-magnitude/evidence.md`.
- Environment: Android SDK at `%LOCALAPPDATA%\Android\Sdk` (not on `PATH`), AVD `Medium_Phone_API_36.1` listed by `emulator -list-avds`. `adb devices` was empty, so no emulator was running at planning time.

### Patterns To Follow

One rule per file; closed code unions; exhaustive `Record<Code, key>` maps; literal tables; contiguous migrations with "empty → latest" and "vN-1 → vN with data" tests; generic Facts plumbing driven by `FACT_FIELDS`.

## Technical Approach

1. **Engine**: add the fields and doc comments to `facts.ts`. In `asymmetry.ts`: add D5 validation; add the six reason codes to `AsymmetryReason`; after the unchanged concave branch, a harm branch; then the existing open/bounded/`null` Upside logic producing (V, reasons); then the gains step. Keep `classifyBoundedUpside` and wrap it rather than duplicating it. `version.ts` → `0.8.0`.
2. **DB**: `V8` + `{ version: 8, sql: V8 }`. Add both columns to the row type, the mapper (`toBool`), the upsert list/`excluded`/params and `OptionFactsRecord`/`NewOptionFacts`.
3. **Intake**: answers, `FACT_FIELDS`, values (`BOOLEAN_VALUES`), D6 applicability, `toNewOptionFacts`, `RECORD_FIELD`, `toOptionFacts`, reason keys. Two `question()` calls in `FactsForm.tsx`; no `enumLabel` case is needed (booleans).
4. **LLM**: contract fields/values/value map; prompt lines; both prompt versions; add both keys to every fixture and literal.
5. **Fixtures**: add `harmAccelerates`/`gainsFromVariability` to every `OptionFacts`/`NewOptionFacts` literal and seed helper (`src/privacy/testing/seedUserData.ts`). Fixtures that expected `convex`/`linear` from no Ruin + bounded need `harmAccelerates: false` (+ `gainsFromVariability: true` for convex). Flow helpers answer the new questions. This is the planned rule change, not a relaxation; list every edited pre-existing test in the evidence.

### i18n texts

- `facts.questions.harmAccelerates.label`: ES "Si el revés fuera el doble de grave, ¿el daño sería más del doble?" / EN "If the setback were twice as bad, would the harm be more than twice as big?"
- `.hint`: ES "Por ejemplo, un retraso corto se absorbe, pero uno el doble de largo lo desbarata todo. Responde «No» si el daño crece, como mucho, en proporción al revés." / EN "For example, a short delay is absorbed but one twice as long derails everything. Answer No if the harm grows at most in proportion to the setback."
- `facts.questions.gainsFromVariability.label`: ES "¿Pueden las sorpresas, los cambios o la variabilidad beneficiar a esta Opción?" / EN "Could surprises, changes or variability benefit this Option?"
- `.hint`: ES "Sí, si lo inesperado puede abrirte oportunidades o enseñarte algo útil, no solo hacer daño." / EN "Yes, if the unexpected can open opportunities or teach you something useful, not only cause harm."
- `evaluation.reasons.asymmetry.harm_accelerates`: ES "El daño crece más deprisa que el tamaño del revés." / EN "The harm grows faster than the size of the setback."
- `.harm_not_accelerating`: ES "El daño no crece más deprisa que el tamaño del revés." / EN "The harm does not grow faster than the size of the setback."
- `.harm_acceleration_unknown`: ES "No has declarado si el daño crece más deprisa que el tamaño del revés." / EN "You have not stated whether the harm grows faster than the size of the setback."
- `.gains_from_variability`: ES "Las sorpresas y la variabilidad pueden beneficiarla." / EN "Surprises and variability can benefit it."
- `.no_gains_from_variability`: ES "Las sorpresas y la variabilidad no la benefician." / EN "Surprises and variability do not benefit it."
- `.gains_from_variability_unknown`: ES "No has declarado si las sorpresas y la variabilidad pueden beneficiarla." / EN "You have not stated whether surprises and variability can benefit it."
- `evaluation.warnings.concave.firm` (modified): ES "«{{option}}» tiene un perfil cóncavo: hay riesgo de Ruina, la pérdida máxima no está acotada o el daño crece más deprisa que el revés. Los imprevistos te perjudican más de lo que te benefician." / EN "\"{{option}}\" has a concave profile: there is a risk of Ruin, the maximum loss is not capped or the harm grows faster than the setback. Surprises hurt you more than they help."
- `.doubt` (modified): ES "No has declarado si «{{option}}» tiene riesgo de Ruina, si su pérdida máxima está acotada o si el daño se acelera con el tamaño del revés; mientras no lo hagas, se trata como cóncava." / EN "You have not stated whether \"{{option}}\" carries a risk of Ruin, whether its maximum loss is capped or whether the harm accelerates with the size of the setback; until you do, it is treated as concave."
- Extraction prompt (after `lMaxMagnitude`) ES "- harmAccelerates: solo si no hay Ruina y la pérdida máxima está acotada: true si el daño crece más deprisa que el tamaño del revés (un revés el doble de grave haría más del doble de daño); false si crece, como mucho, en proporción. Evita el perfil cóncavo por duda." / EN "- harmAccelerates: only if there is no Ruin and the maximum loss is bounded: true if the harm grows faster than the size of the setback (a setback twice as bad would do more than twice the harm); false if it grows at most in proportion. Avoids the concave profile by doubt."
- After `upsideMagnitude`: ES "- gainsFromVariability: true si las sorpresas, los cambios o la variabilidad pueden beneficiar a la Opción (abrir oportunidades, enseñar algo útil); false si solo pueden perjudicarla o no le aportan nada. Evita el perfil lineal por duda." / EN "- gainsFromVariability: true if surprises, changes or variability can benefit the Option (open opportunities, teach something useful); false if they can only harm it or add nothing. Avoids the linear profile by doubt."
- Explanation prompt `concave_profile` line: add "or its harm grows faster than the size of the setback" (ES "o su daño crece más deprisa que el tamaño del revés") to the firm cause and "or whether the harm accelerates" to the by-doubt clause. Replace "what can be lost outweighs what can be gained" with "surprises hurt it more than they help".

## Expected File Changes

- Already changed during planning: `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`.
- Modify: `src/engine/{facts,asymmetry,version,index}.ts`; `src/db/{migrations,optionFactsRepository,records}.ts`; `src/intake/{facts,evaluation}.ts`, `src/intake/components/FactsForm.tsx`; `src/llm/extraction/contract.ts`; `proxy/{prompt,explanationPrompt}.ts`; `src/i18n/locales/{es,en}.ts`; `src/privacy/testing/seedUserData.ts`.
- Tests: `src/engine/__tests__/asymmetry.test.ts` (rewrite the table for `0.8.0`) and other rule tests (fixture fields + "ignores the new facts" properties); the DB, intake, LLM, proxy, review and decision tests and flow helpers listed above; create `src/__tests__/fragility-test.test.tsx`.
- Docs at the end: `docs/build-brief.md` (Goal 1: "…harm that does not accelerate with the shock, an Option that gains from variability…"), `docs/risks-and-open-questions.md`, `docs/architecture/modules.md` (`version.ts` 0.8.0, `facts.ts`, `asymmetry.ts`, migrations v8), `ARCHITECTURE.md` only if it lists the schema version/R2 facts, `feature_list.json` (this entry), `PROGRESS.md`, `docs/evidence/engine-fragility-test/`.

## Visual Design Impact

UI: yes; `DESIGN.md` tokens binding. `/facts/[id]` gains two single-choice questions (existing component). `/evaluation/[id]` gains new reason lines, a coral `CONCAVE` chip/Warning in a new case and different Warning text. No new component, colour or token.

## Durable Documentation Impact

- `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`: **updated during planning**.
- `docs/build-brief.md`: update Goal 1. `docs/risks-and-open-questions.md`: D1–D10 under Decided; amend "Rule 2 doubt and facts" ("until `0.8.0`"); add a risk row for the concave-by-doubt noise on pre-v8 unsealed Dilemmas (mitigation: the form question; re-check in `facts-flow-user-validation`). The "twice as bad" wording is understood by users: open question for the same validation.
- `docs/architecture/modules.md`: update. `ARCHITECTURE.md`: only if it names R2 facts/schema version. `PROGRESS.md`: schema v8, `ENGINE_VERSION 0.8.0`, prompt versions.
- `AGENTS.md`, `DESIGN.md`, `docs/technical-discovery.md`: not needed.

## Product Rules Impact

- Engine deterministic, pure; the LLM never classifies: **applies**. R2 reads only declared facts; the LLM only pre-fills answers the user confirms. Guarded by `purity.test.ts`, the literal table and the determinism tests.
- Ventana gate: **applies, unchanged** (R1 untouched; concave does not block commitment, only Ruin does: `commit-ruin-block` suites stay green).
- Sealed Reasoning immutable/hidden: **applies** (D9; sealing triggers untouched; nothing new before the Actual Outcome).
- No invented probabilities: **applies** (yes/no facts; no digits in texts, prompts or Engine output).
- Content on device / proxy: **applies** (no new store, no logs; errors carry field names only).
- Crisis interruption: **not applicable** (no new free text).
- i18n ES/EN: **applies** (keys above; `catalogs`, `no-hardcoded-ui-strings` green).
- `CONSTRAINTS.md` rules touched: `ENGINE_VERSION` bump + new-field migration with `NULL` + older versions render; null-is-doubt R2 clause (amended); no figures in Engine output; migrations never edited (new v8); SQL `?` parameters; extraction schema without numeric fields + LLM `null` → unanswered; "I don't know"/not applicable → `NULL`; Evaluation only from i18n templates with by-doubt variants; explanations prompt/slots unchanged in structure; `deleteAllData` (no new store); `confirmFacts` writer guard (unchanged).

## Implementation Plan

1. Engine types, R2, version; literal table first (test-first).
2. Migration v8, repository, records; migration tests.
3. Intake plumbing, form questions, reason keys, Warning texts, i18n.
4. LLM contract, prompts, fixtures.
5. Fixture sweep, older-version fixtures, flow test, docs, negative checks, emulator walkthrough, evidence, `./init.sh`.

## Implementation Tasks

- [ ] `facts.ts`/`index.ts` fields; `asymmetry.ts` D2–D5 + header; `version.ts` `0.8.0`.
- [ ] `asymmetry.test.ts`: literal table (scenario 6). Properties: never convex by doubt; convex ⇒ Ruin `false`, `bounded`, harm `false`, gains `true` and a candidate V all declared; `byDoubt` ⇔ brute-force completion of `null`s gives a better profile; canonical order; Warning iff concave; step-1 output independent of harm/gains; gains ignored after linear-firm V. D5 negatives. R1/R3–R6 tests: output identical for every value of the two facts.
- [ ] V8; `migrations.test.ts`: empty → v8 (`LATEST` 8, both CHECKs), v7 → v8 with data (rows kept, `NULL`, committed row immutable, evaluated row updatable). Repository round-trip.
- [ ] Intake: D6 truth-table test for both applicabilities and the new `upsideMagnitude` condition; `answersFromRecord` (pre-v8 `NULL` → "I don't know" for harm; dependants removed); reason keys; form questions.
- [ ] i18n ES/EN (new + modified keys).
- [ ] LLM: contract, prompt lines, versions 3 and 2, fixtures; validate/mapping tests (values, `null`, missing key, non-boolean, non-applicable drop).
- [ ] `sealedEvaluation.test.ts`: literal `0.7.0` convex JSON → `convex`; `0.8.0` concave-by-harm → `concave`.
- [ ] `src/__tests__/fragility-test.test.tsx` (`renderRouter`, ES and EN): scenarios 1–5 via the form (questions shown/hidden) and Evaluation (chips, reasons, Warning text, no `%`/digits); 7 with `setExtractDilemma`; 8 (seeded v8 DB with `NULL` columns); 9 (`0.7.0` sealed Decision, record, reveal); 10 (commit Canica, check sealed JSON).
- [ ] Remaining docs; evidence; `PROGRESS.md`.

## Verification Plan

- Focused: `npx jest src/engine src/db src/intake src/llm proxy src/review src/decision src/__tests__/fragility-test` → green. Then `./init.sh` (baseline 119 suites / 2187 tests). Every existing suite passes, with only the fixture additions, the planned R2 rewrites and the Warning-text expectations named in the evidence.
- Flow coverage: `src/__tests__/fragility-test.test.tsx` (ES/EN); existing flows (`full-cycle`, `commit-*`, `evaluation-*`, `facts-*`, `upside-magnitude`) stay green.
- **Emulator walkthrough (agent-executable in this environment, mandatory, not to be dropped).** The Android SDK and AVD `Medium_Phone_API_36.1` exist on this machine. The previous Engine feature's agent ran the same walkthrough. Steps: start the emulator (`%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe -avd Medium_Phone_API_36.1`, background) and Metro with `npx expo start --go --android` (background). Check the log for the real migration `schema v7 -> v8`. Screenshots with `adb exec-out screencap -p > docs/evidence/engine-fragility-test/NN-*.png`, ES then EN (switch language in Settings):
  - (a) harm question shown after Ruin "No" + bounded, hidden for Ruin "Yes";
  - (b) harm "Yes" → `CONCAVE` + Warning;
  - (c) harm "I don't know" → `CONCAVE` + `BY DOUBT`;
  - (d) harm "No" + open + gains "Yes" → `CONVEX`;
  - (e) gains "No" → `LINEAR`;
  - (f) a pre-v8 evaluated Dilemma → concave by doubt;
  - (g) a pre-existing revealed Decision still renders its sealed chip.
  Afterwards, stop **only** the emulator and Metro processes the agent started. If the emulator cannot boot, or Expo Go/Metro fail for environmental reasons, the implementer records the walkthrough as a **pending human/device step** in `feature_list.json` evidence and in `PROGRESS.md` "Open items", with the exact steps above. It is never silently skipped, and the feature must not be presented as fully verified without it. iOS is not verified (no macOS). If the shared emulator's Expo Go has a database from a newer branch, clear it (`adb shell pm clear host.exp.exponent`) and note it.

### Negative Checks (apply, run, see fail, revert; record the failing count)

1. Treat `harmAccelerates === null` as `false` → table + "concave by doubt" rows fail.
2. Drop the gains requirement (candidate → convex regardless of gains) → table rows with gains `false`/`null` and "convex ⇒ gains true" fail.
3. Read harm in step 1 (add `harm_accelerates` reason when Ruin is `true`) → step-1 independence property fails.
4. Skip validation of `gainsFromVariability` → D5 negative tests fail.
5. Leave `ENGINE_VERSION` at `0.7.0` → version tests fail.
6. Drop `harmAccelerates === false` from `gainsFromVariability` applicability → D6 truth-table test fails.
7. Remove the `harmAccelerates` prompt line → `prompt.test.ts` fails.
8. Make `summarizeSealedEvaluation` require `engineVersion === ENGINE_VERSION` → the `0.7.0` fixture tests fail.

## Evidence To Capture

Focused runs and `./init.sh` totals; negative-check counts; the list of edited pre-existing tests with reasons; migration test names; screenshots (ES/EN) in `docs/evidence/engine-fragility-test/`, or the recorded pending device step with its reason.

## Validator Checklist

- [ ] R2 matches the truth table and D2–D5 exactly; step-1 outputs identical to `0.7.0`; never convex by doubt.
- [ ] `ENGINE_VERSION` `0.8.0`; v8 is new with no backfill; v1–v7 and the sealing triggers are untouched.
- [ ] Questions appear only under D6; "I don't know" → `NULL`; prefill `null` → unanswered.
- [ ] Older sealed Evaluations render (`0.7.0` fixture, unit and flow); nothing re-evaluates sealed Facts.
- [ ] Warning/explanation texts updated; no digits/`%`; ES/EN complete; no hardcoded strings/colours.
- [ ] Emulator screenshots present, or the walkthrough explicitly recorded as a pending human/device step.
- [ ] Docs updated (domain-model, CONTEXT, CONSTRAINTS, build-brief, risks, modules); scope limited to this feature.
