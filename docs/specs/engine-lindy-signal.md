# Feature Implementation Spec: The Engine emits the Lindy Signal

## Source Feature

- `id`: engine-lindy-signal
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`)
- `status`: not_started (at planning time, 2026-11-24; HEAD 8e3cf33, clean tree, `ENGINE_VERSION = '0.4.0'`)
- `source`: `feature_list.json` (verification: "Unit tests for rule 5 of docs/domain-model.md"; empty `notes`)
- Later consumers: `evaluation-screen` (shows the Signal in amber with i18n template text) and `llm-proxy-extraction`/`facts-manual-form` (fill in the two facts). This feature **only** produces the Signal.

## Goal

Implement **rule 5 (Lindy)** of `docs/domain-model.md` in `src/engine/`: for each Option, emit a **Lindy Signal** when the Option relies on a novelty with no track record and an equivalent long-standing practice exists. The Signal is a code with machine-readable reasons. The Engine **never** computes or emits ages, years or durations, nor names or words the long-standing practice (user/LLM text and UI template).

## Decisions

- **Facts R5 reads** (and only these; they move from provisional to **stable**, keeping their current names so the `option()` helpers of previous tests are not touched): `reliesOnUntestedNovelty: boolean | null` and `longStandingAlternativeExists: boolean | null`, both **per Option**. Semantics (for docs and for `facts-manual-form`/the LLM prompt):
  - `reliesOnUntestedNovelty`: the Option's outcome depends on something new (tool, method, provider, idea, product) **without a survival track record** in comparable uses (`true`), does not depend on anything like that (`false`), not declared (`null`).
  - `longStandingAlternativeExists`: there is an **equivalent long-standing practice** (pursues the same goal and has survived a long time in use) that the Option displaces or could replace (`true`/`false`/`null`). It is declared on the Option that relies on the novelty; the Engine does not look at other Options (same criterion as R4/Q1-A).
  - Both are qualitative: there is no age, years or date field (Q2).
- **Firm predicate**: `fires = reliesOnUntestedNovelty === true && longStandingAlternativeExists === true` (letter of the rule: novelty **versus** an equivalent long-standing practice; a novelty without a long-standing equivalent gets no Signal, see Q1).
- **Doubt (`null`)**, never a default, same as R3/R4 (`CONSTRAINTS.md`): Signal if **any** completion of the `null`s would fire it; `byDoubt = true` if there is some `null` and there is a Signal. A fact declared `false` excludes it even if the other is `null`. `byDoubt ⇒ signal`. The domain does not say otherwise (see Q3 on noise).
- **Status quo**: no special case; R5 does not read `isStatusQuo`. The presence of the status quo Option does **not** count as an equivalent long-standing practice for another Option.
- **Independent of R1–R4**: does not call their functions or consume their output; does not read `reversibility`, `reversalCost`, `ruinRisk`, `ruinDomains`, `lMax`, `upside`, `addsComplexity`, `subtractiveAlternativeExists`, `affectsOthers`, `reliesOnAdviceWithoutSkin`, texts or `candidateAssumptions`. It can coexist with any other output; composition and presentation priority are left to `evaluation-screen`.
- **All received Options**, in input order; no aggregation to the Dilemma.
- **Errors**: no new codes; new field names `reliesOnUntestedNovelty` and `longStandingAlternativeExists` in `invalid_fact_value` (message without the value). `validation.ts` unchanged.
- **Version**: `ENGINE_VERSION` `0.4.0` → **`0.5.0`** (minor: a rule is added). R1–R4 do not change except for `engineVersion`.
- The Signal code `'lindy'` matches the one already used by `src/db/testing/fixtures.ts` and `src/db/__tests__/repositories.test.ts` (no changes in `src/db/`).

### Output (`src/engine/lindy.ts`)

```ts
export type LindyReason =
  | 'relies_on_novelty' | 'no_novelty_reliance' | 'relies_on_novelty_unknown'
  | 'long_standing_alternative' | 'no_long_standing_alternative' | 'long_standing_alternative_unknown';

export interface OptionLindy {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (novelty, long-standing practice), no duplicates, never empty. */
  readonly reasons: readonly LindyReason[];
}
export interface LindySignal { readonly code: 'lindy'; readonly optionId: number; readonly byDoubt: boolean; }
export interface LindyEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionLindy[]; // same order as the input
  readonly signals: readonly LindySignal[]; // one per Option with signal, same order
}
export function classifyOptionLindy(facts: OptionFacts): OptionLindy;
export function classifyLindy(facts: DilemmaFacts): LindyEvaluation;
```

Exactly those keys (test with `Object.keys`). No numbers (except `optionId` and `engineVersion`), years, ages, percentages, prose, name of the long-standing practice or reference to another Option.

### Per-Option algorithm

1. Validate (see Validation).
2. Excluding facts in canonical order: `reliesOnUntestedNovelty === false` → `no_novelty_reliance`; `longStandingAlternativeExists === false` → `no_long_standing_alternative`. If there is any: `signal false`, `byDoubt false`, `reasons` = excluding ones.
3. Otherwise: `signal true`; `reasons` = exactly 2: `relies_on_novelty`|`relies_on_novelty_unknown`, `long_standing_alternative`|`long_standing_alternative_unknown`; `byDoubt` = some is `*_unknown`.

### Full decision table (9 rows = 3 × 3)

| reliesOnUntestedNovelty | longStandingAlternativeExists | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- |
| true | true | true | false | relies_on_novelty, long_standing_alternative |
| true | null | true | true | relies_on_novelty, long_standing_alternative_unknown |
| null | true | true | true | relies_on_novelty_unknown, long_standing_alternative |
| null | null | true | true | relies_on_novelty_unknown, long_standing_alternative_unknown |
| false | true | false | false | no_novelty_reliance |
| false | null | false | false | no_novelty_reliance |
| true | false | false | false | no_long_standing_alternative |
| null | false | false | false | no_long_standing_alternative |
| false | false | false | false | no_novelty_reliance, no_long_standing_alternative |

Count: 4 with Signal (1 firm + 3 by doubt), 5 without Signal.

### Validation

- Envelope and base with `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`), without modifying it.
- R5 per Option, in this order: base → `reliesOnUntestedNovelty` ∈ {`true`, `false`, `null`} → `longStandingAlternativeExists` ∈ {`true`, `false`, `null`}. `undefined`, `'true'`, `0`/`1` → `invalid_fact_value: <field>`. The `!== null && typeof !== 'boolean'` pattern duplicated in `lindy.ts` as in `viaNegativa.ts`.
- R5 does **not** validate R1–R4 or R6 fields. R1–R4 do **not** start validating the R5 fields.

## Non-Goals

- Signal texts, naming/wording of the long-standing practice, i18n keys, UI (`evaluation-screen`).
- Any numeric age (years, age, creation date) as a fact or as output; "it lasts as long as it has lasted" heuristic.
- Inferring the long-standing practice from the status quo or other Options.
- LLM prompt/schema, Facts form, persistence (`src/db/` unchanged).
- Rule 6; `evaluate()` composition of R1–R6; new dependencies; changes in `validation.ts`/`errors.ts`.

## Job Story

When I have confirmed the Facts and an Option depends on something new with no track record while there is a long-standing practice that does the same,
I want the Engine to point it out to me,
so I can ask myself whether the novelty deserves to displace what has already survived.

## Acceptance Scenarios

### Scenario 1: Firm Signal
Given confirmed Facts with Option 2 "manage savings with a newly launched app" (`reliesOnUntestedNovelty true`, `longStandingAlternativeExists true`) and status quo 1 (`false`, `null`)
When `classifyLindy` is called
Then Option 2: `signal true`, `byDoubt false`, `['relies_on_novelty','long_standing_alternative']`; status quo: `signal false`, `['no_novelty_reliance']`; `signals = [{ code: 'lindy', optionId: 2, byDoubt: false }]`; `engineVersion = '0.5.0'`.

### Scenario 2: Negatives
Given Options `true/false` (novelty without a long-standing equivalent), `false/true`, `false/false`
When they are classified
Then none has a Signal, `reasons` per the table, `signals = []`.

### Scenario 3: Doubt
Given Options `null/null`, `true/null`, `null/false`
When they are classified
Then the first two have a Signal with `byDoubt true`; the third does not (`['no_long_standing_alternative']`).

### Scenario 4: Rejected input
Given `confirmedByUser false`, empty `options`, `optionId` duplicate/0/1.5/'1', `reliesOnUntestedNovelty: 'yes'`/`1`/`undefined` (cast), `longStandingAlternativeExists: 'no'`/`0`
When `classifyLindy` / `classifyOptionLindy` is called
Then it throws `EngineInputError` with the right code and the exact message `invalid_fact_value: <field>` (novelty before long-standing practice); and `lMax: null`, `upside.shape: 'huge'`, `ruinRisk: 'yes'`, `addsComplexity: 'yes'` do **not** throw in R5.

### Scenario 5: Independence, determinism, no regression
Given the same deeply frozen input
When it is classified twice, or varying only `isStatusQuo`, R1–R4 fields, R6, texts or `candidateAssumptions`, or reordering the Options
Then each Option's output is identical (order per the input) and the input is not mutated; R1–R4 return the same except `engineVersion '0.5.0'` and accept `reliesOnUntestedNovelty: 'yes'`; `purity.test.ts` stays green.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (9 `accepted`, 25 suites / 452 tests, engine `0.4.0`), `feature_list.json` (entry, `evaluation-screen`).
- `CONTEXT.md` (Lindy, Heuristic Signal), `docs/domain-model.md` (rule 5, Facts "novelty vs long-standing practice"; **no** Lindy scenario), `docs/build-brief.md`, `docs/risks-and-open-questions.md` (Decided R1–R4), `ARCHITECTURE.md`, `CONSTRAINTS.md` (Engine rules 27–31), `DESIGN.md` (amber for Signals; reference only).
- `docs/specs/engine-{reversibility-rule,asymmetry-profile,barbell-signal,via-negativa-signal}.md`.
- `src/engine/{facts,validation,errors,version,index,viaNegativa}.ts`; `src/engine/__tests__/{facts,purity,viaNegativa}.test.ts`; grep of version literals and R5 fields in all tests; `src/db/testing/fixtures.ts` (code `'lindy'`).

### Existing Patterns To Follow

- One module per rule identical to `viaNegativa.ts`: private `validateLindyOption` (`asserts facts is OptionFacts`), `classifyOptionLindy`, `classifyLindy` (envelope → map in order → duplicate guard → filtered `signals`). File header comment; lowercase English codes.
- Tests like `viaNegativa.test.ts`: helpers `option()`, `dilemmaFacts()`, `deepFreeze()`, `facts(n, l, overrides)`; literal `TABLE`, `COMBOS`, `CANONICAL`, `EXCLUDING`, `completions()`, properties (a)–(f).

### Current Gaps

- R5 fields provisional and not validated. `'0.4.0'` literals to change: `facts.test.ts:40,42`, `asymmetry.test.ts:256,486`, `barbell.test.ts:289,540,542`, `viaNegativa.test.ts:225,227,535,536,537`. `reversibility.test.ts` and `purity.test.ts` have no literal.

## Technical Approach

New pure module `src/engine/lindy.ts` with explicit conditions (no tables in production code), stateless; export in `index.ts`. The only modification to previous tests: `'0.4.0'` literals → `'0.5.0'` (and the test title in `facts.test.ts`). Write files with the editor (Write/Edit), not with heredocs/`sed` that could inject control characters.

## Expected File Changes

- `src/engine/lindy.ts` — create.
- `src/engine/facts.ts` — modify (comments only): R5 stable with the semantics above; only R6 provisional.
- `src/engine/version.ts` — modify: `'0.5.0'`, comment `0.5.0: + rule 5 (Lindy)`.
- `src/engine/index.ts` — modify: `export * from './lindy'`.
- `src/engine/__tests__/lindy.test.ts` — create.
- `src/engine/__tests__/{facts,asymmetry,barbell,viaNegativa}.test.ts` — modify, version literals only.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modified by the implementer.

## Visual Design Impact

- UI involved: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `lindy.ts`; `ENGINE_VERSION` `0.5.0`; R5 fields stable (only R6 provisional); status "rules 1–5" and the feature in the list.
- `CONSTRAINTS.md`: update — `null` rule: "in rule 5, the same: Lindy Signal by doubt if any completion would fire it"; figures rule: explicitly forbid ages/years/durations in the output (the Lindy Signal is qualitative).
- `AGENTS.md`: not needed.
- `docs/domain-model.md`: update rule 5 with "Concretization (`engine-lindy-signal`, engine `0.5.0`)": facts and semantics, status quo, doubt, codes, `lindy` Signal per Option without aggregation, no numeric ages; and the scenario if the user approves it (Q4).
- `docs/risks-and-open-questions.md`: Decided "Facts and doubt of rule 5" + decisions on Q1–Q4; risk row "Noisy by-doubt Lindy Signals" (mitigation in `facts-manual-form`/prompt and `byDoubt` in the UI, do not relax the Engine).

## Implementation Plan

1. `lindy.ts` + export + `version.ts` `0.5.0`; version literals; `npx jest src/engine` with everything previous green.
2. Full `lindy.test.ts`; `./init.sh`.
3. Temporary negatives; revert.
4. Durable docs and evidence.

## Implementation Tasks

- [ ] `classifyOptionLindy` / `classifyLindy` with R5 validation.
- [ ] Literal **9-row** table written by hand + coverage of the 9 combinations without repeats + 4/5 count.
- [ ] Looping properties: (a) firm ⟺ `true/true`; (b) `signal` ⟺ some `null`-free completion is firm; (c) `byDoubt` ⟺ `signal` and not firm; (d) monotonicity: changing a known fact to `null` never removes the Signal; (e) `reasons` non-empty, no duplicates, canonical order; with Signal exactly 2; without Signal only `no_*`; (f) `isStatusQuo`, R1–R4, R6 and texts do not alter the output.
- [ ] Dilemma: scenarios 1–3, status quo with a Signal if its facts fire it, the presence of a status quo does not create a long-standing practice for another Option, `options`/`signals` order, reordering, exact `Object.keys`, `JSON.stringify` without digits or `%` outside `optionId`/`engineVersion`.
- [ ] Scenarios 4–5 (including no R1–R4 regression with an invalid R5 field).
- [ ] Durable docs.

## Verification Plan

- `npx jest src/engine` — 7 suites green; `reversibility.test.ts` and `purity.test.ts` without diff; the other previous ones only with the version change (`git diff`).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 452 previous tests + new ones (26 suites).
- Logic negatives (temporary in `lindy.ts`; revert and record identical sha256): (1) `null` treated as `false` → the 3 by-doubt rows and (b)/(d) fail; (2) ignore `longStandingAlternativeExists` → rows `*/false`, (a) and scenario 2 fail; (3) `if (facts.isStatusQuo) signal = false` → (f) and the status-quo-with-Signal test fail.
- Purity negative: `Date.now()` in `lindy.ts` → `purity.test.ts` fails citing the file.
- E2E/emulator: n/a (no UI or routes).

## Evidence To Capture

- Counts from `./init.sh` and `npx jest src/engine`; result of the four negatives with sha256; `git diff --stat` of previous tests; `ENGINE_VERSION = '0.5.0'` in `PROGRESS.md`; the user's decisions on Q1–Q4.

## Validator Checklist

- [ ] Changes only in `src/engine/`, durable docs, `feature_list.json`, `PROGRESS.md`; `validation.ts`, `errors.ts` and `src/db/` without diff.
- [ ] Literal 9-row table matching; completion property present.
- [ ] Output codes only: no years/ages, practice name, prose or figures; exact keys.
- [ ] R5 does not read `isStatusQuo` or other Options nor depend on R1–R4; R1–R4 intact except for the version.
- [ ] `null` never drops the Signal (negative 1 fails); `EngineInputError` without new codes.
- [ ] Durable docs updated; `./init.sh` exit 0; evidence recorded.

## Open Questions (for the user before implementing)

- **Q1 (possible conflict) — is novelty enough, or is a long-standing equivalent needed?** `CONTEXT.md` defines Lindy as a general preference for the long-standing over novelties; rule 5 requires "novelty without a track record **versus** an equivalent long-standing practice". **A (recommended, the one this spec sets)**: letter of the rule, two facts; a novelty without a long-standing equivalent gets no Signal. **B**: Signal with only `reliesOnUntestedNovelty` (the second fact would be informational; more frequent Signal). **C**: two facts, but the equivalent is inferred from another Option (e.g. the status quo), with a dependency between Options (contradicts the R4/Q1-A precedent).
- **Q2 (shape of the fact) — the entities table says one fact "novelty vs long-standing practice"; `facts.ts` has two provisional booleans.** **A (recommended)**: two booleans `reliesOnUntestedNovelty`/`longStandingAlternativeExists`, current names (renaming would force touching the helpers of the four previous tests), no numeric age. **B**: a single category (e.g. `lindyStance: 'novelty_vs_long_standing' | 'no_novelty' | 'no_equivalent'`), which requires changing `OptionFacts` and the previous tests. **C**: add a qualitative age (`historyLength: 'none'|'short'|'long'`) — more precision, more friction in the form.
- **Q3 (doubt policy)** — this spec sets "Signal by doubt" (R3/R4 precedent and `CONSTRAINTS.md`; the domain does not say otherwise). Effect: without both facts declared, every Option, including the status quo, gets a `byDoubt` Lindy Signal, and Lindy adds to Barbell and Via Negativa by doubt on the same Option. Alternative: Signal only with firm facts (less noise; `null` would stop being conservative and would break R3–R5 consistency). Recommendation: keep doubt and mitigate in `facts-manual-form`/prompt and with `byDoubt` text in the UI.
- **Q4 (no example in the domain)** — `docs/domain-model.md` has no Lindy scenario. Recommendation: add a short one without figures (e.g. "Do I manage my savings with a newly launched app or with a classic index fund?" → if both facts are declared, Lindy Signal; the Engine does not name the long-standing practice). Alternative: leave it only in the Concretization.
