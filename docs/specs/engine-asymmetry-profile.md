# Feature Implementation Spec: The Engine computes the Asymmetry Profile of each Option

## Source Feature

- `id`: engine-asymmetry-profile
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`, HEAD 5b305e9)
- `status`: not_started (at planning time, 2026-11-24)
- `source`: `feature_list.json` (verification: "Unit tests for rule 2 of docs/domain-model.md"; note: "No invented figures: uses declared categories (bounded/open, low/medium/high).")

## Goal

Implement **rule 2 (Asymmetry)** of `docs/domain-model.md` in `src/engine/`: each Option gets a qualitative **Asymmetry Profile** `convex` / `linear` / `concave` from declared facts (Ruin risk, bounded or unbounded L_max, open or bounded Upside), with machine-readable reason codes, and **every concave Option generates a Warning**. As with rule 1, doubt never improves the result: the profile is **the worst one compatible with the declared facts**. No figures, no scores, no probabilities.

## Decisions

- **Independent function**, not composed with rule 1: `classifyAsymmetry(facts)` does not call `classifyReversibility` or depend on its output. Composition into a full `Evaluation` is left to whoever needs it (`evaluation-screen`). The two rules only share envelope validation (`validation.ts`). Combinations such as "Ventana because irreversible + convex" are valid (e.g. irreversible with a small bounded loss).
- **Facts consumed**: `ruinRisk` (R1, stable), `lMax.boundedness`, `upside.shape`. It does **not** use `lMax.magnitude` (R3 Barbell will use it; still provisional), texts, `reversibility`/`reversalCost`, or R4–R6 fields. No "Upside magnitude" is added: the letter of rule 2 is satisfied with bounded/open (see Open Questions).
- **Type finalization** (`facts.ts`): `lMax.boundedness` and `upside.shape` become **stable**. `BOUNDEDNESS_VALUES = ['bounded', 'unbounded'] as const` and `UPSIDE_SHAPE_VALUES = ['open', 'bounded'] as const` are added and the `Boundedness`/`UpsideShape` types are derived from them (same set as today: the shape of the type does not change). `lMax.magnitude` stays provisional (comment updated).
- **Unknown = `null` = doubt, never a default**. Profile order from worst to best: `concave` < `linear` < `convex`. With unknown facts the profile is the **minimum** over all ways of filling in the `null`s (generalizes R1's "when in doubt, Ventana"). `byDoubt = true` ⟺ some way of filling in the `null`s would give a strictly better profile.
- **No aggregation to the Dilemma**: the domain defines the profile per Option; there is no Dilemma profile. All received Options are evaluated, including the status quo (the caller decides which ones to pass, as in R1). A concave status quo also generates a Warning.
- **Warning**: one `AsymmetryWarning { code: 'concave_profile', optionId, byDoubt }` per concave Option, in input order. `byDoubt` lets the UI say "declare L_max / Ruin" instead of "it is concave".
- **Errors**: no new codes. `facts_not_confirmed`, `no_options`, `duplicate_option`, `invalid_fact_value` are reused; new field names in the message: `lMax`, `lMax.boundedness`, `upside`, `upside.shape` (never the value).
- **Version**: `ENGINE_VERSION` goes from `0.1.0` to **`0.2.0`** (semver minor: a rule is added and the sealed Evaluation contains a new datum for the same input). R1's output does not change except for `engineVersion`.
- **Names**: lowercase English codes (convention of `src/engine/` and `src/db/records.ts`). The codes will be i18n keys in `evaluation-screen`, not here.

### Output (`src/engine/asymmetry.ts`)

```ts
export type AsymmetryProfile = 'convex' | 'linear' | 'concave';
export type AsymmetryReason =
  | 'ruin_risk' | 'l_max_unbounded'                     // firmly concave
  | 'ruin_risk_unknown' | 'l_max_unknown'               // concave by doubt
  | 'no_ruin_risk' | 'l_max_bounded'                    // basis for linear/convex
  | 'upside_open' | 'upside_bounded' | 'upside_unknown'; // convex / linear / linear by doubt

export interface OptionAsymmetry {
  readonly optionId: number;
  readonly profile: AsymmetryProfile;
  readonly byDoubt: boolean;
  readonly reasons: readonly AsymmetryReason[]; // canonical order: Ruin, L_max, Upside; no duplicates; never empty
}
export interface AsymmetryWarning {
  readonly code: 'concave_profile';
  readonly optionId: number;
  readonly byDoubt: boolean;
}
export interface AsymmetryEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionAsymmetry[];   // same order as the input
  readonly warnings: readonly AsymmetryWarning[]; // one per concave Option, same order
}
export function classifyOptionAsymmetry(facts: OptionFacts): OptionAsymmetry;
export function classifyAsymmetry(facts: DilemmaFacts): AsymmetryEvaluation;
```

Exactly those keys (test with `Object.keys`): no numbers, percentages or prose.

### Per-Option algorithm

1. Validate (see Validation). Value outside its set and not `null` → `EngineInputError('invalid_fact_value', field)`.
2. Ruin: `true` → `ruin_risk`; `null` → `ruin_risk_unknown`.
3. L_max: `unbounded` → `l_max_unbounded`; `null` → `l_max_unknown`.
4. If there is any reason from 2–3 → `concave`; `reasons` = those reasons; `byDoubt` = contains neither `ruin_risk` nor `l_max_unbounded`. Upside does not appear (it has no influence).
5. Otherwise (Ruin `false` and L_max `bounded`): `reasons = ['no_ruin_risk', 'l_max_bounded', u]` with `u` = `upside_open` → `convex`, `byDoubt false`; `upside_bounded` → `linear`, `byDoubt false`; `upside_unknown` (`null`) → `linear`, `byDoubt true`.

### Full decision table (27 rows = 3 × 3 × 3)

`[ruinRisk, lMax.boundedness, upside.shape] → profile, reasons, byDoubt` (`*` = any of `open`/`bounded`/`null`; the test writes the 27 expanded rows by hand):

| ruinRisk | boundedness | upside | profile | reasons | byDoubt |
| --- | --- | --- | --- | --- | --- |
| false | bounded | open | convex | no_ruin_risk, l_max_bounded, upside_open | false |
| false | bounded | bounded | linear | no_ruin_risk, l_max_bounded, upside_bounded | false |
| false | bounded | null | linear | no_ruin_risk, l_max_bounded, upside_unknown | true |
| false | unbounded | * (3) | concave | l_max_unbounded | false |
| false | null | * (3) | concave | l_max_unknown | true |
| true | bounded | * (3) | concave | ruin_risk | false |
| true | unbounded | * (3) | concave | ruin_risk, l_max_unbounded | false |
| true | null | * (3) | concave | ruin_risk, l_max_unknown | false |
| null | bounded | * (3) | concave | ruin_risk_unknown | true |
| null | unbounded | * (3) | concave | ruin_risk_unknown, l_max_unbounded | false |
| null | null | * (3) | concave | ruin_risk_unknown, l_max_unknown | true |

Warning ⟺ `profile === 'concave'` (24 of 27 combinations; convex only with all three facts positive).

### Validation (`src/engine/validation.ts`, new, internal)

- Extract from `reversibility.ts` without changing behavior: `isOneOf`, the envelope check (`facts` an object → otherwise `invalid_fact_value: facts`; `confirmedByUser !== true` → `facts_not_confirmed`; `options` not an array or empty → `no_options`), the base Option check (object → `option`; `optionId` integer > 0 → `optionId`) and duplicate detection (`duplicate_option: optionId`). R1 keeps its validation order and messages (its 84 tests are not touched and must stay green).
- R2 validates per Option, in this order: base → `ruinRisk` (`boolean | null`) → `lMax` non-null object → `lMax.boundedness` ∈ `BOUNDEDNESS_VALUES ∪ {null}` → `upside` non-null object → `upside.shape` ∈ `UPSIDE_SHAPE_VALUES ∪ {null}`. R2 does **not** validate `reversibility`, `reversalCost`, `ruinDomains`, `lMax.magnitude` or texts (it does not use them), and R1 does **not** start validating R2's fields (it must not start rejecting inputs it accepts today).
- `validation.ts` is not re-exported in `index.ts`.

## Non-Goals

- Rules 3–6, Barbell Signal (uses `lMax.magnitude`), composition into a full `Evaluation` type.
- UI, i18n keys for reasons/warnings, written explanations, Evaluation screen, coral color for the concave profile.
- LLM, proxy, LLM JSON schema; persistence (no migration or changes in `src/db/`).
- The bounded-L_max commitment gate (`commit-ventana-gate`).
- Any figure: no U/L ratio, no E[f(X)], no convexity score. New dependencies.

## Job Story

When I have confirmed the Facts of my Dilemma,
I want to see which Options have bounded loss and open upside and which ones expose me to accelerating harm,
so I can prefer convex bets and not commit to a concave Option without noticing.

## Users And Permissions

- Single user without an account; the Engine runs on the device, without network. No roles.

## Acceptance Scenarios

### Scenario 1: Convex Canica (a €20 pottery course)
Given confirmed Facts with an Option `ruinRisk false`, L_max `bounded`, Upside `open` and a status quo `false`/`bounded`/`bounded`
When `classifyAsymmetry` is called
Then the Option is `convex` (`['no_ruin_risk','l_max_bounded','upside_open']`, `byDoubt false`), the status quo `linear`, `warnings = []` and `engineVersion = ENGINE_VERSION = '0.2.0'`.

### Scenario 2: Firmly concave generates a Warning
Given an Option with `ruinRisk true` (domain `finances`) and L_max `unbounded`
When it is classified
Then it is `concave` with `['ruin_risk','l_max_unbounded']`, `byDoubt false`, and `warnings` contains `{ code: 'concave_profile', optionId, byDoubt: false }`.

### Scenario 3: Doubt never improves the profile
Given an Option `ruinRisk false`, L_max `null`, Upside `open`
When it is classified
Then it is `concave` with `['l_max_unknown']`, `byDoubt true` and generates a Warning with `byDoubt true`; and with L_max `bounded` and Upside `null` it is `linear` with `byDoubt true` (never `convex`).

### Scenario 4: Rejected input
Given `confirmedByUser false`, or empty `options`, or a duplicate `optionId`, or `lMax.boundedness: 'small'`, `upside.shape: 'huge'`, `lMax: null`, `upside: undefined`, `ruinRisk: 'yes'` (forced with a cast)
When `classifyAsymmetry` is called (or `classifyOptionAsymmetry` for the field cases)
Then it throws `EngineInputError` with the right code and the message names the field (`lMax.boundedness`, `upside.shape`, `lMax`, `upside`, `ruinRisk`) without including the value.

### Scenario 5: Independence, determinism and no R1 regression
Given the same deeply frozen input
When it is classified twice, and varying only `reversibility`, `reversalCost`, `ruinDomains`, `lMax.magnitude`, texts or R4–R6 fields
Then R2's outputs are identical, the input is not mutated, `classifyReversibility` returns the same as before except for `engineVersion`, and `purity.test.ts` stays green.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `feature_list.json` — status (6 `accepted`, 275 tests) and the feature entry; `evaluation-screen` depends on this feature and expects "asymmetry profile per Option".
- `CONTEXT.md` — Asymmetry Profile, L_max ("unbounded is not convex"), Upside, Convexity, rejected terms (probabilities).
- `docs/domain-model.md` — rule 2 and the concretization of rule 1; `docs/build-brief.md`; `docs/risks-and-open-questions.md` (Barbell thresholds open; qualitative categories as an assumption); `docs/technical-discovery.md` (pure versioned Engine).
- `ARCHITECTURE.md` (`src/engine/` section), `CONSTRAINTS.md` (purity, `ENGINE_VERSION`, null never a default, coral only for concave).
- `docs/specs/engine-reversibility-rule.md` — output format, `byDoubt`, literal tables.
- `src/engine/{facts,errors,version,reversibility,index}.ts`, `src/engine/__tests__/{purity,facts,reversibility}.test.ts`.
- `src/db/records.ts` — `sealedEvaluation: unknown`, `engineVersion: string`; there is no persisted profile type (no assignability test).

### Existing Patterns To Follow

- Runtime validation with `isOneOf` over `as const` constants; `asserts facts is OptionFacts`; `reasons` built by pushing in canonical order; file header comment.
- Tests: helpers `option()`, `dilemmaFacts()`, `deepFreeze()` from `reversibility.test.ts` (copy into the new test; do not create a shared helper unless the implementer extracts it to `src/engine/__tests__/helpers.ts` without touching assertions).

### Current Gaps

- There are no constants for `Boundedness`/`UpsideShape`; R1's validation is private to `reversibility.ts`.

## Technical Approach

Pure module `asymmetry.ts` with `validateAsymmetryOption` (private), `classifyOptionAsymmetry` and `classifyAsymmetry` (envelope → map in order → duplicates → `warnings` filtering concave ones). Explicit `switch`/conditions; no tables generated in production code that the test could reuse. No state or caches.

## Expected File Changes

- `src/engine/facts.ts` — modify; constants `BOUNDEDNESS_VALUES`, `UPSIDE_SHAPE_VALUES`, derived types, comments (boundedness/shape stable, magnitude provisional R3).
- `src/engine/validation.ts` — create; shared helpers extracted from `reversibility.ts`.
- `src/engine/reversibility.ts` — modify; use `validation.ts` without changing behavior.
- `src/engine/asymmetry.ts` — create; rule 2.
- `src/engine/version.ts` — modify; `'0.2.0'`.
- `src/engine/index.ts` — modify; `export * from './asymmetry'`.
- `src/engine/__tests__/asymmetry.test.ts` — create.
- `src/engine/__tests__/facts.test.ts` — modify; new constants and `ENGINE_VERSION` `0.2.0`.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modified by the implementer.

## Visual Design Impact

- UI involved: no. Design source: n/a. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — add `asymmetry.ts` and `validation.ts` to the `src/engine/` section; `ENGINE_VERSION` is now `0.2.0`; `lMax.boundedness`/`upside.shape` stable.
- `CONSTRAINTS.md`: update — refine the `ENGINE_VERSION` rule: it also goes up (minor) when a rule is **added**; extend the example of the `null` rule ("Ventana in R1, concave/linear profile in R2: the worst compatible").
- `AGENTS.md`: not needed — neither workflow nor startup changes.
- `docs/domain-model.md`: update rule 2 with "Concretization (`engine-asymmetry-profile`, engine `0.2.0`)": facts used, worst compatible profile, summarized table, codes, `concave_profile` Warning, no aggregation to the Dilemma, keys `bounded`/`unbounded`, `open`/`bounded`.
- `docs/risks-and-open-questions.md`: add in Decided "Doubt and facts of rule 2"; keep Barbell (`lMax.magnitude`) open.

## Implementation Plan

1. `facts.ts` (constants) and `validation.ts`; refactor of `reversibility.ts`; `npx jest src/engine` must still have 84 green tests before continuing.
2. `asymmetry.ts` per the algorithm and table; export in `index.ts`; `version.ts` to `0.2.0`; update `facts.test.ts`.
3. `asymmetry.test.ts`; `./init.sh`.
4. Durable docs, evidence in `feature_list.json` and `PROGRESS.md`.

## Implementation Tasks

- [ ] Constants and derived types in `facts.ts`; constants test.
- [ ] `validation.ts` and R1 refactor without behavior changes.
- [ ] `classifyOptionAsymmetry` and `classifyAsymmetry` with R2 validation.
- [ ] Literal table of **27 expanded rows** `[ruinRisk, boundedness, shape, profile, reasons, byDoubt]` written by hand (not derived from the implementation), plus a check that the table covers the 27 combinations without repeats.
- [ ] Properties looping over the 27 combinations (no dependencies): (a) `convex` ⟺ `false`/`bounded`/`open`; (b) **worst compatible**: for every combination with `null`, the profile = minimum (`concave`<`linear`<`convex`) of the profiles of all its `null`-free completions; (c) `byDoubt` ⟺ some completion gives a strictly better profile; (d) monotonicity: changing a known value to `null` never improves the profile; worsening (`false→true`, `bounded→unbounded`, `open→bounded`) never improves; (e) `reasons` non-empty, no duplicates, canonical order; `byDoubt ⇒` there is some `*_unknown`; (f) `lMax.magnitude` (4 values) does not alter the output; (g) consistency with R1: `ruinRisk ∈ {true, null}` ⇒ Option `concave` and, with the rest of R1 valid, `classifyOptionReversibility` gives `ventana`.
- [ ] Dilemma: scenarios 1–3, `warnings` one per concave Option in input order (status quo included), `options` order preserved, exact `Object.keys` of evaluation, Option and Warning.
- [ ] Negatives from scenario 4 (including that the message does not contain the invalid value) and determinism/independence from scenario 5.
- [ ] Durable docs.

## Verification Plan

- `npx jest src/engine` — all Engine suites green (the previous 84 without assertion changes except `facts.test.ts` for the version).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 275 previous tests + new ones.
- Logic negatives (temporary, revert and record identical sha256): (1) treat `upside.shape === null` as `open` → the `false/bounded/null` row and properties (b)/(c) fail; (2) treat `ruinRisk === null` as `false` → rows `null/*/*` fail.
- Purity negative: add `Date.now()` to `asymmetry.ts` → `purity.test.ts` fails citing `asymmetry.ts`; revert.
- E2E/emulator: n/a (no UI or routes).

## Evidence To Capture

- Counts from `./init.sh` and `npx jest src/engine`; result of the three negatives; `ENGINE_VERSION = '0.2.0'` in `PROGRESS.md`.

## Validator Checklist

- [ ] Changes only in `src/engine/`, durable docs, `feature_list.json`, `PROGRESS.md`; nothing in `app/`, `src/db/`, `src/i18n/`, `package.json`.
- [ ] Literal 27-row table matching this spec; "worst compatible" property present.
- [ ] Outputs without numbers, percentages or prose; exact keys; a Warning for each concave Option.
- [ ] R1: previous tests intact and green; does not validate new fields; only `engineVersion` changes.
- [ ] `null` never treated as a positive value (negatives 1 and 2 fail).
- [ ] `EngineInputError` without new codes, fields named without the value.
- [ ] Durable docs updated; `./init.sh` exit 0; evidence recorded.

## Open Questions (non-blocking)

- "U >> L" (`CONTEXT.md`): a bounded Upside that is much larger than a small L_max is `linear` today. Capturing it would require a declared Upside magnitude (change to `OptionFacts` + version); left for beta or for `engine-barbell-signal`.
- Doubt producing `concave` with a Warning may be noisy if the user does not fill in L_max; mitigation planned in `facts-manual-form` (ask for L_max) and in the UI (different text with `byDoubt`), not by relaxing the Engine.
- Composition of R1–R6 into a single `evaluate()` and its sealed form: decided by `evaluation-screen` (or a composition feature if split off).
