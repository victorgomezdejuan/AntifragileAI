# Feature Implementation Spec: The Engine classifies a Dilemma as Ventana or Canica

## Source Feature

- `id`: engine-reversibility-rule
- `area`: engine
- `depends_on`: [`bootstrap-expo-app`] (`accepted`, HEAD 5819d4c)
- `status`: not_started (at planning time, 2026-11-23)
- `source`: `feature_list.json` (note: "Pure TypeScript package, no UI or network, with an exported engine version. Define the DilemmaFacts type here.")

## Goal

Create the core of the **Heuristic Engine** in `src/engine/`: pure, deterministic and versioned TypeScript. It defines the canonical **Extracted Facts** type (`DilemmaFacts`) that all rules, the form (`facts-manual-form`), the LLM prefill and sealing (`decision.sealed_facts_json`) will consume, and implements **rule 1 (Reversibility)** of `docs/domain-model.md`: each Option and the Dilemma get the class `ventana` or `canica` with machine-readable reason codes. When in doubt, Ventana (conservative error); the Engine never guesses an unknown fact.

## Decisions

- **Location**: `src/engine/`. No production file in the directory imports anything outside `src/engine/` (no `react`, `react-native`, `expo*`, `@/db`, `@/i18n`, `@/lib`, `node:*`), nor uses `Date`, `Math.random`, `fetch`, `console`, `setTimeout` or `globalThis`. A guard test enforces it (pattern of `no-hardcoded-colors.test.ts`). `eslint.config.js` is not touched.
- **Naming convention**: same as `src/db/records.ts`: lowercase English codes, except the proper nouns `ventana`/`canica`. The root type is called `DilemmaFacts`; everything else in English.
- **Unknown = `null`**: every categorical fact admits `null` ("not declared / I don't know"). The Engine never replaces `null` with a default value; it treats it as doubt.
- **Canica only with positive facts**: `canica` ⟺ reversibility ∈ {`yes`,`partial`} ∧ Ruin risk = `false` ∧ reversal cost ∈ {`low`,`medium`}. Any other combination → `ventana`. Generalizes rule 1's "when in doubt (partial without cost data) → Ventana" to all its unknown facts (including `yes` without cost and unknown Ruin). Documented in `docs/domain-model.md`.
- **No intermediate class**: the domain only has Ventana and Canica. "Doubt" is expressed with `byDoubt: true` (Ventana caused only by unknown facts) and with `*_unknown` codes, so the UI can explain "Ventana due to missing data".
- **Aggregation to the Dilemma**: the Dilemma is `ventana` if any received Option is `ventana` (including the status quo: not acting can also be irreversible). The caller decides which Options to pass (e.g. exclude a hidden Option). The per-Option class is kept for later features.
- **Invalid input → exception** `EngineInputError` with `code` (`facts_not_confirmed`, `no_options`, `duplicate_option`, `invalid_fact_value`). Unconfirmed Facts are never evaluated. Runtime validation only of the fields rule 1 uses plus `optionId`, `confirmedByUser` and `ruinDomains` (LLM JSON and sealed data arrive as `unknown` at the source).
- **Version**: `ENGINE_VERSION = '0.1.0'` (semver, a `string` like `decision.engine_version`) in `src/engine/version.ts`, included in the output. Any change in a rule's output for the same input bumps the version.
- **No persistence**: no migration or table; `facts-manual-form` will add the Facts draft table (v2+) using this type.

### `DilemmaFacts` type (`src/engine/facts.ts`)

```ts
export type Reversibility = 'yes' | 'partial' | 'no';
export type Level = 'low' | 'medium' | 'high';
export type RuinDomain = 'health' | 'finances' | 'reputation' | 'relationships' | 'legal';
export type Boundedness = 'bounded' | 'unbounded';   // L_max
export type UpsideShape = 'open' | 'bounded';

export interface OptionFacts {
  readonly optionId: number;                      // Option id (integer > 0, unique)
  readonly isStatusQuo: boolean;
  readonly reversibility: Reversibility | null;   // R1
  readonly reversalCost: Level | null;            // R1
  readonly ruinRisk: boolean | null;              // R1 (and R2)
  readonly ruinDomains: readonly RuinDomain[];    // informational; R1 does not use it to classify
  readonly lMax: { readonly text: string; readonly boundedness: Boundedness | null; readonly magnitude: Level | null }; // R2, R3
  readonly upside: { readonly text: string; readonly shape: UpsideShape | null };  // R2, R3
  readonly affectsOthers: boolean | null;                 // R6: affected people ≠ decision maker
  readonly reliesOnAdviceWithoutSkin: boolean | null;     // R6
  readonly reliesOnUntestedNovelty: boolean | null;       // R5
  readonly longStandingAlternativeExists: boolean | null; // R5
  readonly addsComplexity: boolean | null;                // R4
  readonly subtractiveAlternativeExists: boolean | null;  // R4
}

export interface DilemmaFacts {
  readonly options: readonly OptionFacts[];
  readonly candidateAssumptions: readonly string[];  // candidate Assumptions (user text)
  readonly confirmedByUser: boolean;
}
```

This feature uses only `optionId`, `confirmedByUser`, `options`, `reversibility`, `reversalCost`, `ruinRisk` (and validates `ruinDomains`). The R2–R6 fields are **provisional**: their features may adjust them (version change if outputs change), but must not change the R1 fields. Texts (`lMax.text`, `upside.text`, `candidateAssumptions`) are user content: the Engine never reads them to classify. Also export the constants `REVERSIBILITY_VALUES`, `LEVEL_VALUES`, `RUIN_DOMAIN_VALUES` (`as const`) for validation and for the future form.

### Output (`src/engine/reversibility.ts`)

```ts
export type ReversibilityClass = 'ventana' | 'canica';
export type ReversibilityReason =
  | 'irreversible' | 'ruin_risk' | 'reversal_cost_high'                      // firm triggers
  | 'reversibility_unknown' | 'ruin_risk_unknown' | 'reversal_cost_unknown'  // doubt
  | 'reversible' | 'partially_reversible' | 'reversal_cost_low' | 'reversal_cost_medium' | 'no_ruin_risk'; // canica

export interface OptionReversibility {
  readonly optionId: number;
  readonly class: ReversibilityClass;
  readonly byDoubt: boolean;
  readonly reasons: readonly ReversibilityReason[];  // canonical order, no duplicates, never empty
}
export interface ReversibilityEvaluation {
  readonly engineVersion: string;
  readonly class: ReversibilityClass;          // the Dilemma's
  readonly byDoubt: boolean;                   // ventana and all its ventana Options are byDoubt
  readonly options: readonly OptionReversibility[];  // same order as the input
}
export function classifyOptionReversibility(facts: OptionFacts): OptionReversibility;
export function classifyReversibility(facts: DilemmaFacts): ReversibilityEvaluation;
```

No prose, no numbers, no probabilities. The codes will be i18n keys in `evaluation-screen` (not here).

### Per-Option decision table

Algorithm (canonical order of `reasons`):
1. Validate values; if any is not in its set (and is not `null`) → `EngineInputError('invalid_fact_value')`.
2. `reversibility`: `no` → `irreversible`; `null` → `reversibility_unknown`.
3. `ruinRisk`: `true` → `ruin_risk`; `null` → `ruin_risk_unknown`.
4. Only if `reversibility !== 'no'`: `reversalCost`: `high` → `reversal_cost_high`; `null` → `reversal_cost_unknown`. (If irreversible, the cost does not apply and is ignored.)
5. No reasons → `canica`, `byDoubt: false`, `reasons = [reversible|partially_reversible, reversal_cost_low|reversal_cost_medium, no_ruin_risk]`.
6. With reasons → `ventana`; `byDoubt` = none of `irreversible`, `ruin_risk`, `reversal_cost_high` present.

Representative rows (the test covers the 48 combinations 4×3×4):

| reversibility | ruinRisk | reversalCost | class | reasons | byDoubt |
| --- | --- | --- | --- | --- | --- |
| yes | false | low | canica | reversible, reversal_cost_low, no_ruin_risk | false |
| partial | false | medium | canica | partially_reversible, reversal_cost_medium, no_ruin_risk | false |
| no | false | low | ventana | irreversible | false |
| no | false | null | ventana | irreversible | false |
| yes | true | low | ventana | ruin_risk | false |
| yes | false | high | ventana | reversal_cost_high | false |
| partial | false | null | ventana | reversal_cost_unknown | true |
| yes | false | null | ventana | reversal_cost_unknown | true |
| yes | null | low | ventana | ruin_risk_unknown | true |
| null | false | low | ventana | reversibility_unknown | true |
| null | null | null | ventana | reversibility_unknown, ruin_risk_unknown, reversal_cost_unknown | true |
| no | true | high | ventana | irreversible, ruin_risk | false |
| partial | null | high | ventana | ruin_risk_unknown, reversal_cost_high | false |

Dilemma: `class = ventana` iff some Option is `ventana`; `byDoubt = class === 'ventana' && all ventana Options have byDoubt`.

## Non-Goals

- Rules 2–6 (Asymmetry, Barbell, Via Negativa, Lindy, Skin in the Game) and the full `Evaluation` type.
- UI, i18n texts for reasons, Facts form, Evaluation screen.
- LLM, proxy, LLM JSON schema, crisis detection.
- Persistence: no migration, no repository, no changes in `src/db/`.
- Full validation of the R2–R6 fields (each rule adds it).
- New dependencies (no zod, fast-check, etc.).

## Job Story

When I have confirmed the Facts of my Dilemma,
I want the system to distinguish in a fixed and explainable way whether it is a Ventana or a Canica,
so I slow down where I could be ruined and move fast where failing is cheap.

## Users And Permissions

- Single user without an account; the Engine runs on the device, without network. No roles.

## Acceptance Scenarios

### Scenario 1: Quick Canica
Given confirmed Facts with an Option `yes`/`low`/`ruinRisk false` and a status quo `yes`/`low`/`false`
When `classifyReversibility` is called
Then `class = 'canica'`, `byDoubt = false`, each Option with `reasons = ['reversible','reversal_cost_low','no_ruin_risk']` and `engineVersion = ENGINE_VERSION`.

### Scenario 2: Firm Ventana
Given an Option `no`, `ruinRisk true` (domain `finances`) and a Canica status quo
When it is classified
Then the Dilemma is `ventana`, `byDoubt false`; the Option has `['irreversible','ruin_risk']` and the status quo stays `canica`.

### Scenario 3: Doubt → Ventana
Given an Option `partial` with `reversalCost null` and `ruinRisk false`
When it is classified
Then it is `ventana` with `['reversal_cost_unknown']` and `byDoubt true`; if it is the only Ventana, the Dilemma has `byDoubt true`.

### Scenario 4: Rejected input (negative)
Given `confirmedByUser false`, or empty `options`, or two Options with the same `optionId`, or `reversibility: 'maybe'` (forced with a cast)
When it is classified
Then it throws `EngineInputError` with `code` `facts_not_confirmed` / `no_options` / `duplicate_option` / `invalid_fact_value`; it never returns `canica`.

### Scenario 5: Determinism and isolation
Given the same deeply frozen input (recursive `Object.freeze`)
When it is classified twice and varying only R2–R6 fields, texts or `ruinDomains`
Then the outputs are `toEqual`-identical, the input is not mutated and there is no clock, randomness or IO access (guard test).

## Repository Research

### Files Inspected

- `AGENTS.md`, `CONTEXT.md`, `PROGRESS.md`, `feature_list.json` — scope, terms, status (5 features `accepted`, 191 tests).
- `docs/domain-model.md` — rule 1 and Extracted Facts attributes; `docs/risks-and-open-questions.md` — qualitative low/medium/high thresholds; Facts deferred from `local-db-schema`.
- `docs/technical-discovery.md` — Engine as a pure versioned package; LLM + rules flow; table tests.
- `docs/build-brief.md`, `ARCHITECTURE.md` ("Future: the Engine … in `src/`"), `CONSTRAINTS.md`.
- `src/db/records.ts` — `ReversibilityClass = 'ventana' | 'canica'`, `engineVersion: string`, `sealedFacts: unknown`, English code convention.
- `src/theme/__tests__/no-hardcoded-colors.test.ts`, `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — pattern of a guard test that walks files.
- `src/lib/clock.ts` — pure TS module style; `package.json`, `tsconfig.json` (`strict`, alias `@/`), `eslint.config.js`.

### Existing Patterns To Follow

- Pure TS with a file header comment; tests in `src/<module>/__tests__/`; guards by scanning files with `fs`/`path` and `/// <reference types="node" />`.
- Jest `jest-expo`; `npm run verify` = typecheck + lint + test.

### Current Gaps

- `src/engine/` does not exist. `ReversibilityClass` lives in `src/db/records.ts`; the Engine defines its own (it cannot import `@/db`) and a test checks that both are mutually assignable.

## Technical Approach

Small stateless modules: `facts.ts` (types + constants), `errors.ts` (`EngineInputError extends Error` with `readonly code` and `name = 'EngineInputError'`, message without user content), `version.ts`, `reversibility.ts` (validation + table), `index.ts` (re-exports the public API). Validation with `includes` checks over the constants; exhaustive `switch`es with `never`. Build `reasons` by pushing in the algorithm's canonical order. Pure functions: no input mutation, no caches.

## Expected File Changes

- `src/engine/facts.ts` — create; `DilemmaFacts`, `OptionFacts`, category types and constants.
- `src/engine/errors.ts` — create; `EngineInputError`, `EngineInputErrorCode`.
- `src/engine/version.ts` — create; `ENGINE_VERSION`.
- `src/engine/reversibility.ts` — create; output types, `classifyOptionReversibility`, `classifyReversibility`.
- `src/engine/index.ts` — create; public API.
- `src/engine/__tests__/reversibility.test.ts` — create; literal 48-row table, Dilemma scenarios, negatives, determinism, properties.
- `src/engine/__tests__/purity.test.ts` — create; imports/globals guard.
- `src/engine/__tests__/facts.test.ts` — create; assignability with `ReversibilityClass` from `@/db/records` (types only, in the test), constants, semver `ENGINE_VERSION`.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify (see below).
- `feature_list.json`, `PROGRESS.md` — modified by the implementer (status/evidence).

## Visual Design Impact

- UI involved: no. Design source: n/a. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — replace "Future: the Engine…" with the `src/engine/` section (modules, API, `ENGINE_VERSION`, purity, unknown = `null`).
- `CONSTRAINTS.md`: update — add: (1) **MUST NOT** import from outside `src/engine/` nor use clock/randomness/IO in `src/engine/` production code (enforced by `purity.test.ts`); (2) **MUST** bump `ENGINE_VERSION` if a rule's output changes for the same input; (3) **MUST NOT** replace a `null` fact with a default value: doubt resolves towards the conservative option.
- `AGENTS.md`: not needed — neither workflow nor startup changes.
- `docs/domain-model.md`: update rule 1 — Canica only with declared yes/partial reversibility, no Ruin and low/medium cost; any unknown fact → Ventana; Dilemma aggregation (some Option Ventana); enumeration keys.
- `docs/risks-and-open-questions.md`: update "Decided" (R1 thresholds = `low/medium/high` categories, high → Ventana; unknown → Ventana; aggregation) and "Engine thresholds" stays open only for Barbell.

## Implementation Plan

1. Create `facts.ts`, `errors.ts`, `version.ts`.
2. Implement `reversibility.ts` per the algorithm and the table.
3. Export in `index.ts`.
4. Write the three test files; run `npm run verify`.
5. Update durable docs, `feature_list.json` (evidence) and `PROGRESS.md`.

## Implementation Tasks

- [ ] `DilemmaFacts` types and constants with comments marking which rule uses each field.
- [ ] `EngineInputError` with the four codes.
- [ ] `classifyOptionReversibility`: validation + steps 1–6.
- [ ] `classifyReversibility`: confirmed, non-empty, `optionId` integer > 0 and unique, aggregation and `byDoubt`.
- [ ] Literal table test with the 48 rows `[reversibility, ruinRisk, reversalCost, class, reasons, byDoubt]` (do not generate the expected values with the same logic as the implementation).
- [ ] Properties without dependencies (loops over the 48 combinations): `canica` ⟺ the predicate from Decisions; monotonicity (worsening a value — `yes→partial→no`, `false→true`, `low→medium→high`, or changing to `null` — never turns Ventana into Canica); `reasons` non-empty, no duplicates, in canonical order; `byDoubt ⇒ ventana`.
- [ ] Dilemma tests (scenarios 1–3, a Ventana status quo makes the Dilemma Ventana, Option order preserved), negatives (scenario 4, `ruinDomains` with an invalid value, `optionId` 0/1.5) and determinism (scenario 5).
- [ ] Purity guard: in `.ts` files of `src/engine/` outside `__tests__`, every `import`/`require`/`export … from` is relative (`./`) and `\bDate\b`, `Math.random`, `fetch(`, `console.`, `setTimeout`, `globalThis` do not appear; `files.length > 0`.
- [ ] Durable docs.

## Verification Plan

- `npx jest src/engine` — all Engine tests green.
- `./init.sh` (or `npm run verify`) exit 0: typecheck, lint (`--max-warnings=0`) and the previous 191 tests + the new ones.
- Negative check of the guard: temporarily add `import { Platform } from 'react-native';` or `Date.now()` to `src/engine/reversibility.ts`, see `purity.test.ts` fail, revert (record in `PROGRESS.md`).
- E2E: n/a (no E2E harness nor UI/route behavior).

## Evidence To Capture

- Summarized output of `./init.sh` (number of suites/tests) and of `npx jest src/engine`.
- Result of the guard's negative check.
- Value of `ENGINE_VERSION` recorded in `PROGRESS.md`.

## Validator Checklist

- [ ] Changes only in `src/engine/`, durable docs, `feature_list.json` and `PROGRESS.md`; nothing in `app/`, `src/db/`, `src/i18n/`, `package.json`.
- [ ] `DilemmaFacts` matches this spec; unknown = `null`; no invented default values.
- [ ] The 48-row table exists with literal expected values and matches the algorithm; the "partial without cost → Ventana" case is present.
- [ ] No output contains prose, numbers or probabilities; `engineVersion` present.
- [ ] Negatives throw `EngineInputError` with the right code.
- [ ] Purity guard present and verified negatively.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` updated.
- [ ] `./init.sh` exit 0; evidence in `feature_list.json`/`PROGRESS.md`.

## Open Questions (non-blocking)

- Aggregation: should the commitment gate use the class of the chosen Option instead of the Dilemma's? This spec keeps both; `commit-ventana-gate`/`evaluation-screen` decide.
- `yes` + unknown cost → Ventana is stricter than the letter of rule 1; if it turns out annoying in beta, `facts-manual-form` can make the cost mandatory instead of relaxing the Engine.
- The R2–R6 fields are provisional and can be adjusted in their features.
