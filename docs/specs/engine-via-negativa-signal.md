# Feature Implementation Spec: The Engine emits the Via Negativa Signal

## Source Feature

- `id`: engine-via-negativa-signal
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`)
- `status`: not_started (at planning time, 2026-11-24; HEAD 91eb118, clean tree, `ENGINE_VERSION = '0.3.0'`)
- `source`: `feature_list.json` (verification: "Unit tests for rule 4 of docs/domain-model.md"; note: "The status quo Option counts as a possible subtractive alternative.")
- Later consumers: `evaluation-screen` (shows the Signal with template text "what can you remove first?") and `llm-proxy-extraction`/`facts-manual-form` (fill in the two facts). This feature **only** produces the Signal.

## Goal

Implement **rule 4 (Via Negativa)** of `docs/domain-model.md` in `src/engine/`: for each Option, emit a **Via Negativa Signal** when the Option adds complexity/commitments and a subtractive alternative exists (including "status quo + one removal"). The Signal is a code with machine-readable reasons. The Engine **never** writes or chooses the subtractive alternative (e.g. "cut fixed expenses first"): that is user/LLM and UI text.

## Decisions

- **Facts R4 reads** (and only these, which move from provisional to **stable**): `addsComplexity: boolean | null` and `subtractiveAlternativeExists: boolean | null`, both **per Option**. Semantics (for docs and for `facts-manual-form`/the LLM prompt):
  - `addsComplexity`: the Option adds complexity, commitments, dependencies or single points of failure relative to the current situation (`true`), does not add them (`false`), not declared (`null`).
  - `subtractiveAlternativeExists`: there is a subtractive path for this Option: removing something (an expense, dependency, commitment, single point of failure) that pursues the same goal or reduces vulnerability before or instead of the Option. **Includes "keeping the status quo with one removal"** (e.g. "cut fixed expenses first" versus "quit my job to start a business"). `true` / `false` / `null`.
- **Firm predicate**: `fires = addsComplexity === true && subtractiveAlternativeExists === true`.
- **Status quo (see Q1)**: R4 does **not** read `isStatusQuo` nor look at other Options in the Dilemma. The mere presence of the status quo Option does **not** count as a subtractive alternative; the status quo only counts if declared "with one removal", and that is captured in `subtractiveAlternativeExists = true` of the Option that adds complexity. The status quo is evaluated like any Option (no special case), as in R1–R3.
- **Doubt (`null`)**, never a default, same completion semantics as R3: the Signal is a cheap word of caution, so it is emitted if **any** way of filling in the `null`s would fire it; `byDoubt = true` if there is some `null`. If a declared fact excludes it (`false`), there is no Signal, with or without `null`s. `byDoubt ⇒ signal`. (See Q3: the "firm facts only" alternative.)
- **Independent of R1–R3**: does not call `classifyReversibility`/`classifyAsymmetry`/`classifyBarbell` nor consume their output; does not read `reversibility`, `reversalCost`, `ruinRisk`, `ruinDomains`, `lMax`, `upside`, `isStatusQuo`, texts, `candidateAssumptions` or R5–R6 fields. It can coexist with Ventana, concave profile and Barbell; composition and presentation priority are left to `evaluation-screen`.
- **All received Options**, in input order; no aggregation to the Dilemma.
- **Errors**: no new codes; new field names `addsComplexity` and `subtractiveAlternativeExists` in `invalid_fact_value` (message without the value).
- **Version**: `ENGINE_VERSION` `0.3.0` → **`0.4.0`** (minor: a rule is added). R1–R3 do not change except for `engineVersion`.

### Output (`src/engine/viaNegativa.ts`)

```ts
export type ViaNegativaReason =
  | 'adds_complexity' | 'no_added_complexity' | 'adds_complexity_unknown'
  | 'subtractive_alternative' | 'no_subtractive_alternative' | 'subtractive_alternative_unknown';

export interface OptionViaNegativa {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (complexity, subtractive alternative), no duplicates, never empty. */
  readonly reasons: readonly ViaNegativaReason[];
}
export interface ViaNegativaSignal {
  readonly code: 'via_negativa';
  readonly optionId: number;
  readonly byDoubt: boolean;
}
export interface ViaNegativaEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionViaNegativa[]; // same order as the input
  readonly signals: readonly ViaNegativaSignal[]; // one per Option with signal, same order
}
export function classifyOptionViaNegativa(facts: OptionFacts): OptionViaNegativa;
export function classifyViaNegativa(facts: DilemmaFacts): ViaNegativaEvaluation;
```

Exactly those keys (test with `Object.keys`). No numbers (except `optionId` and `engineVersion`), percentages, prose, alternative text or reference to another Option (there is no `alternativeOptionId`).

### Per-Option algorithm

1. Validate (see Validation).
2. Excluding facts in canonical order: `addsComplexity === false` → `no_added_complexity`; `subtractiveAlternativeExists === false` → `no_subtractive_alternative`. If there is any: `signal false`, `byDoubt false`, `reasons` = excluding ones.
3. Otherwise: `signal true`; `reasons` = exactly 2: `adds_complexity`|`adds_complexity_unknown`, `subtractive_alternative`|`subtractive_alternative_unknown`; `byDoubt` = some is `*_unknown`.

### Full decision table (9 rows = 3 × 3)

| addsComplexity | subtractiveAlternativeExists | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- |
| true | true | true | false | adds_complexity, subtractive_alternative |
| true | null | true | true | adds_complexity, subtractive_alternative_unknown |
| null | true | true | true | adds_complexity_unknown, subtractive_alternative |
| null | null | true | true | adds_complexity_unknown, subtractive_alternative_unknown |
| false | true | false | false | no_added_complexity |
| false | null | false | false | no_added_complexity |
| true | false | false | false | no_subtractive_alternative |
| null | false | false | false | no_subtractive_alternative |
| false | false | false | false | no_added_complexity, no_subtractive_alternative |

Count: 4 with Signal (1 firm + 3 by doubt), 5 without Signal.

### Validation

- Envelope and base with `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`) without changing their behavior.
- R4 per Option, in this order: base → `addsComplexity` ∈ {`true`, `false`, `null`} → `subtractiveAlternativeExists` ∈ {`true`, `false`, `null`}. `undefined`, `'true'`, `0`/`1` → `invalid_fact_value: <field>`. Same pattern as `ruinRisk` in `reversibility.ts` (`!== null && typeof !== 'boolean'`), duplicated in `viaNegativa.ts` (`reversibility.ts` is not touched). Adding a new helper to `validation.ts` (`isNullableBoolean`) is allowed only if no existing function changes.
- R4 does **not** validate `lMax`, `upside`, `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains` or R5–R6. R1–R3 do **not** start validating the R4 fields.

## Non-Goals

- Generating, choosing or writing the subtractive alternative; "what can you remove first?" texts; i18n keys; UI (`evaluation-screen`).
- Inferring the alternative from the status quo Option or other Options (Q1, options B/C).
- LLM prompt/schema, Facts form, persistence (`src/db/` unchanged).
- Rules 5–6; `evaluate()` composition of R1–R6; new dependencies.

## Job Story

When I have confirmed the Facts and an Option adds commitments even though I could get something similar by removing something,
I want the Engine to point it out to me,
so I ask myself what I can remove first before adding.

## Acceptance Scenarios

### Scenario 1: Firm Signal (domain example 2)
Given confirmed Facts with Option 2 "quit my job to start a business" (`addsComplexity true`, `subtractiveAlternativeExists true`) and status quo 1 (`false`, `null`)
When `classifyViaNegativa` is called
Then Option 2: `signal true`, `byDoubt false`, `['adds_complexity','subtractive_alternative']`; status quo: `signal false`, `['no_added_complexity']`; `signals = [{ code: 'via_negativa', optionId: 2, byDoubt: false }]`; `engineVersion = '0.4.0'`.

### Scenario 2: Negatives
Given Options `true/false`, `false/true`, `false/false`
When they are classified
Then none has a Signal, `reasons` per the table, `signals = []`.

### Scenario 3: Doubt
Given Options `null/null`, `true/null`, `null/false`
When they are classified
Then the first two have a Signal with `byDoubt true`; the third does not (`['no_subtractive_alternative']`).

### Scenario 4: Rejected input
Given `confirmedByUser false`, empty `options`, `optionId` duplicate/0/1.5/'1', `addsComplexity: 'yes'`/`1`/`undefined` (cast), `subtractiveAlternativeExists: 'no'`/`0`
When `classifyViaNegativa` / `classifyOptionViaNegativa` is called
Then it throws `EngineInputError` with the right code and the exact message `invalid_fact_value: <field>`; and `lMax: null`, `upside.shape: 'huge'`, `ruinRisk: 'yes'` do **not** throw in R4.

### Scenario 5: Independence, determinism, no regression
Given the same deeply frozen input
When it is classified twice, or varying only `isStatusQuo`, R1–R3 fields, texts, `candidateAssumptions` or R5–R6, or reordering the Options
Then each Option's output is identical (and the order follows the input), the input is not mutated; R1–R3 return the same except `engineVersion '0.4.0'` and accept `addsComplexity: 'yes'`; `purity.test.ts` stays green.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (8 `accepted`, 24 suites / 406 tests, engine `0.3.0`), `feature_list.json` (entry, `evaluation-screen`, `facts-manual-form`, `llm-proxy-extraction`).
- `CONTEXT.md` (Via Negativa, status quo Option), `docs/domain-model.md` (rule 4, Facts "added complexity vs subtraction", example 2), `docs/build-brief.md`, `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md` (amber for Signals; reference only).
- `docs/specs/engine-{reversibility-rule,asymmetry-profile,barbell-signal}.md`.
- `src/engine/{facts,validation,errors,version,index,reversibility,barbell}.ts`; `src/engine/__tests__/{facts,purity,barbell}.test.ts` (version literals and independence tests).

### Existing Patterns To Follow

- One module per rule: private `validateXOption` (`asserts facts is OptionFacts`), `classifyOptionX`, `classifyX` (envelope → map in order → duplicate guard → filtered `signals`). Module header comment; lowercase English codes. camelCase files (`viaNegativa.ts`).
- Tests: helpers `option()`, `dilemmaFacts()`, `deepFreeze()` as in `barbell.test.ts`; literal table + property loops.

### Current Gaps

- R4 fields provisional and not validated. `'0.3.0'` literals: `facts.test.ts:40,42`, `asymmetry.test.ts:256,486`, `barbell.test.ts:289,540,542`.

## Technical Approach

New pure module `src/engine/viaNegativa.ts` with explicit conditions (no tables in production code), stateless; export in `index.ts`. The only allowed modification to previous tests: the `'0.3.0'` literals → `'0.4.0'` (and the test title in `facts.test.ts`). Write files with the editor, not with heredocs/`sed` that could inject control characters.

## Expected File Changes

- `src/engine/viaNegativa.ts` — create.
- `src/engine/facts.ts` — modify (comments only): R4 stable with the semantics above; only R5–R6 provisional.
- `src/engine/version.ts` — modify: `'0.4.0'`, comment `0.4.0: + rule 4 (Via Negativa)`.
- `src/engine/index.ts` — modify: `export * from './viaNegativa'`.
- `src/engine/validation.ts` — modify only if the optional helper is added.
- `src/engine/__tests__/viaNegativa.test.ts` — create.
- `src/engine/__tests__/{facts,asymmetry,barbell}.test.ts` — modify, version literals only.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modified by the implementer.

## Visual Design Impact

- UI involved: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `viaNegativa.ts`; `ENGINE_VERSION` `0.4.0`; R4 fields stable (only R5–R6 provisional); status "rules 1–4".
- `CONSTRAINTS.md`: update — extend the `null` rule with R4 (Signal by doubt if any completion fires it) and add **MUST NOT** generate alternative or question text in the Engine (the subtractive alternative is written by the user/LLM; the question is a UI template).
- `AGENTS.md`: not needed.
- `docs/domain-model.md`: update rule 4 with "Concretization (`engine-via-negativa-signal`, engine `0.4.0`)": facts, semantics, status quo, doubt, codes, `via_negativa` Signal per Option without aggregation; clarify in example 2 that "(cut fixed expenses first)" is the declared/written alternative, not generated by the Engine (Q2).
- `docs/risks-and-open-questions.md`: Decided "Facts and doubt of rule 4" + the user's decision on Q1/Q3; risk of noisy by-doubt Via Negativa Signals (mitigation in `facts-manual-form`/prompt and `byDoubt` in the UI, do not relax the Engine).

## Implementation Plan

1. `viaNegativa.ts` + export + `version.ts` `0.4.0`; update version literals; `npx jest src/engine` with all previous ones green.
2. Full `viaNegativa.test.ts`; `./init.sh`.
3. Temporary negatives; revert.
4. Durable docs and evidence.

## Implementation Tasks

- [ ] `classifyOptionViaNegativa` / `classifyViaNegativa` with R4 validation.
- [ ] Literal **9-row** table written by hand + coverage of the 9 combinations without repeats + 4/5 count.
- [ ] Looping properties: (a) firm ⟺ `true/true`; (b) `signal` ⟺ some `null`-free completion is firm; (c) `byDoubt` ⟺ `signal` and not firm; (d) monotonicity: changing a known fact to `null` never removes the Signal; (e) `reasons` non-empty, no duplicates, canonical order; with Signal exactly 2; without Signal only `no_*`; (f) `isStatusQuo`, R1–R3, R5–R6 and texts do not alter the output.
- [ ] Dilemma: scenarios 1–3, status quo with a Signal if its facts fire it, `options`/`signals` order, exact `Object.keys`, `JSON.stringify` without digits or `%` outside `optionId`/`engineVersion`.
- [ ] Scenarios 4–5 (including no R1–R3 regression with an invalid R4 field).
- [ ] Durable docs.

## Verification Plan

- `npx jest src/engine` — 6 suites green; `reversibility.test.ts` and `purity.test.ts` without diff; the others only with the version change (`git diff`).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 406 previous tests + new ones.
- Logic negatives (temporary in `viaNegativa.ts`; revert and record identical sha256): (1) `null` treated as `false` → the 3 by-doubt rows and (b)/(d) fail; (2) ignore `subtractiveAlternativeExists` → rows `*/false` and (a) fail; (3) special case `if (facts.isStatusQuo) signal = false` → (f) and the status-quo-with-Signal test fail.
- Purity negative: `Date.now()` in `viaNegativa.ts` → `purity.test.ts` fails citing the file.
- E2E/emulator: n/a.

## Evidence To Capture

- Counts from `./init.sh` and `npx jest src/engine`; result of the four negatives with sha256; `git diff --stat` of previous tests; `ENGINE_VERSION = '0.4.0'` in `PROGRESS.md`.

## Validator Checklist

- [ ] Changes only in `src/engine/`, durable docs, `feature_list.json`, `PROGRESS.md`.
- [ ] Literal 9-row table matching; completion property present.
- [ ] Output codes only: no alternative text, prose or figures; exact keys.
- [ ] R4 does not read `isStatusQuo` or other Options nor depend on R1–R3; R1–R3 intact except for the version.
- [ ] `null` never drops the Signal (negative 1 fails); `EngineInputError` without new codes.
- [ ] Durable docs updated; `./init.sh` exit 0; evidence recorded.

## Open Questions (for the user before implementing)

- **Q1 (conflict, soft blocker) — does the status quo count as a subtractive alternative?** The feature note says "The status quo Option counts as a **possible** subtractive alternative"; rule 4 says "(or the status quo **with one removal**)". Since every Dilemma always includes a status quo, reading the note literally would make `subtractiveAlternativeExists` redundant and the Signal would be equivalent to `addsComplexity`. Options: **A (recommended, the one this spec sets)**: a declared per-Option fact; the status quo only counts "with one removal" and is reflected in `subtractiveAlternativeExists = true`; the Engine does not look at other Options. **B**: the presence of a status quo is enough → Signal ⟺ `addsComplexity` on non-status-quo Options (contradicts "with one removal" and fires the Signal almost always). **C**: add a fact to the status quo (`removalAvailable`) and fire if the Option adds complexity and (its own alternative or the status quo has a removal) — a dependency between Options and a new field. If A is chosen, fix the `feature_list.json` note to align it.
- **Q2 (wording) — example 2**: "the Engine flags Via Negativa (cut fixed expenses first)" suggests the Engine names the alternative. With A the rule and the example are consistent if the facts are declared, but the text in parentheses is written by the user/LLM. Recommendation: rephrase the example ("…flags Via Negativa; the declared alternative, e.g. cut fixed expenses first, is shown as a question").
- **Q3 (doubt policy)** — this spec sets "Signal by doubt" (consistent with R3 and `CONSTRAINTS.md`). Effect: without both facts declared, every Option (also the status quo) gets a `byDoubt` Signal. Alternative: Signal only with firm facts (less noise, but `null` would stop being conservative). Recommendation: keep doubt and mitigate in `facts-manual-form`/the LLM prompt and with different text for `byDoubt`.
