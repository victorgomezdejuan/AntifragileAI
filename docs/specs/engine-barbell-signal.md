# Feature Implementation Spec: The Engine emits the Barbell Signal on intermediate options

## Source Feature

- `id`: engine-barbell-signal
- `area`: engine
- `depends_on`: [`engine-asymmetry-profile`] (`accepted`, HEAD f21f259)
- `status`: not_started (at planning time, 2026-11-24)
- `source`: `feature_list.json` (verification: "Unit tests for rule 3 of docs/domain-model.md, positive and negative"; note: "Barbell at the decision level, never at the portfolio level.")
- Later consumers: `evaluation-screen` (shows the Signal with template text) and `decision-barbell-structure` (the optional safe part / convex bet section appears only if the chosen Option has a Signal). This feature **only** produces the Signal.

## Goal

Implement **rule 3 (Barbell)** of `docs/domain-model.md` in `src/engine/`: for each Option, emit a **Barbell Signal** when the Option is "intermediate" (L_max bounded but not small and Upside bounded), i.e. the "moderate middle" that is better split into an ultra-safe core and a small convex bet. The Signal is **structural and qualitative**: a code and machine-readable reasons. The "~90/10" is UI template text (other features), **never** a computed figure or a recommended split of the user's money/time.

## Decisions

- **Facts R3 reads** (and only these): `lMax.boundedness`, `lMax.magnitude`, `upside.shape`. It does not read `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains`, `isStatusQuo`, texts or R4–R6 fields. Ruin is already handled by R1 (Ventana) and R2 (concave + Warning); the Signal can coexist with both (splitting into a safe core is still relevant).
- **"Not small"** = `lMax.magnitude` ∈ {`medium`, `high`} (declared categories from `LEVEL_VALUES`, no figures). Closes the open question "Engine thresholds (Barbell)".
- **Firm predicate**: `fires = boundedness === 'bounded' && (magnitude === 'medium' || magnitude === 'high') && shape === 'bounded'`. The magnitude is only relevant if L_max is not `unbounded` (the magnitude of an unbounded loss makes no sense; with `unbounded` it is not read nor does it appear in `reasons`, although it is validated).
- **Doubt (`null`)**, never a default, with the same completion semantics as R2. For a Signal, the conservative choice is **not to lose a word of caution**: the Signal is emitted if **any** way of filling in the `null`s would fire it; `byDoubt = true` if it does not fire with the declared facts (there is some `null`). If a declared fact excludes it (`unbounded`, magnitude `low`, Upside `open`), there is no Signal, with or without `null`s. `byDoubt ⇒ signal`.
- **Independent of R1/R2**: recomputes from `OptionFacts`; does not call `classifyReversibility`/`classifyAsymmetry` or consume their output. Composition is left to `evaluation-screen`. Consistency checked only in tests (bounded Upside ⇒ never convex in R2).
- **All received Options**, including the status quo, with no special case (keeping the job + a side bet is a legitimate Barbell). No aggregation to the Dilemma; "the chosen Option" is resolved by `decision-barbell-structure` reading that Option's Signal.
- **`lMax.magnitude` becomes stable** (`Level | null`, `LEVEL_VALUES`). Semantics for the docs (the UI wording will come from `facts-manual-form`): relative to the user's situation; `low` = absorbed without relevant consequences, `medium` = it hurts but is recoverable, `high` = significant but bounded and recoverable. **No** Upside magnitude is added ("U >> L" stays deferred to beta).
- **Errors**: no new codes; new field name `lMax.magnitude` in `invalid_fact_value` (message without the value).
- **Version**: `ENGINE_VERSION` `0.2.0` → **`0.3.0`** (minor: a rule is added). R1 and R2 do not change except for `engineVersion`.

### Output (`src/engine/barbell.ts`)

```ts
export type BarbellReason =
  | 'l_max_bounded' | 'l_max_unbounded' | 'l_max_unknown'
  | 'l_max_magnitude_low' | 'l_max_magnitude_medium' | 'l_max_magnitude_high' | 'l_max_magnitude_unknown'
  | 'upside_bounded' | 'upside_open' | 'upside_unknown';

export interface OptionBarbell {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (bounded L_max, magnitude, Upside), no duplicates, never empty. */
  readonly reasons: readonly BarbellReason[];
}
export interface BarbellSignal {
  readonly code: 'barbell';
  readonly optionId: number;
  readonly byDoubt: boolean;
}
export interface BarbellEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionBarbell[]; // same order as the input
  readonly signals: readonly BarbellSignal[]; // one per Option with signal, same order
}
export function classifyOptionBarbell(facts: OptionFacts): OptionBarbell;
export function classifyBarbell(facts: DilemmaFacts): BarbellEvaluation;
```

Exactly those keys (test with `Object.keys`). No number (except `optionId` and `engineVersion`), percentage, ratio or prose; in particular, no `90`, `10` or `0.9`.

### Per-Option algorithm

1. Validate (see Validation).
2. With Signal (no declared fact excludes it): `reasons` = 3 codes, one per fact: `l_max_bounded`|`l_max_unknown`, `l_max_magnitude_medium`|`_high`|`_unknown`, `upside_bounded`|`upside_unknown`. `byDoubt` = some is `*_unknown`.
3. Without Signal: `reasons` = only the declared facts that exclude it, in canonical order: `l_max_unbounded`; `l_max_magnitude_low` (only if L_max is not `unbounded`); `upside_open`. `byDoubt = false`.

### Full decision table (36 rows = 3 × 4 × 3)

`[boundedness, magnitude, shape] → signal, byDoubt, reasons` (`*` = any value of the field; the test writes the 36 expanded rows by hand):

| boundedness | magnitude | shape | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- | --- |
| bounded | medium | bounded | true | false | l_max_bounded, l_max_magnitude_medium, upside_bounded |
| bounded | high | bounded | true | false | l_max_bounded, l_max_magnitude_high, upside_bounded |
| bounded | medium / high | null | true | true | l_max_bounded, l_max_magnitude_{medium,high}, upside_unknown |
| bounded | null | bounded / null | true | true | l_max_bounded, l_max_magnitude_unknown, upside_{bounded,unknown} |
| null | medium / high / null | bounded / null | true | true | l_max_unknown, l_max_magnitude_{…}, upside_{…} (6 rows) |
| bounded / null | low | bounded / null | false | false | l_max_magnitude_low |
| bounded / null | low | open | false | false | l_max_magnitude_low, upside_open |
| bounded / null | medium / high / null | open | false | false | upside_open |
| unbounded | * (4) | bounded / null | false | false | l_max_unbounded |
| unbounded | * (4) | open | false | false | l_max_unbounded, upside_open |

Count: 12 with Signal (2 firm + 10 by doubt), 24 without Signal.

### Validation

- Envelope and base with `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`, `isOneOf`), without changes to their behavior.
- R3 per Option, in this order: base → `lMax` non-null object → `lMax.boundedness` ∈ `BOUNDEDNESS_VALUES ∪ {null}` → `lMax.magnitude` ∈ `LEVEL_VALUES ∪ {null}` → `upside` non-null object → `upside.shape` ∈ `UPSIDE_SHAPE_VALUES ∪ {null}`. Fields in the message: `lMax`, `lMax.boundedness`, `lMax.magnitude`, `upside`, `upside.shape`.
- R3 does **not** validate `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains` or texts. R1 and R2 do **not** start validating `lMax.magnitude` (they must not reject inputs they accept today).
- Optional: extract into `validation.ts` helpers `validateLMax`/`validateUpside` reusable by R2 and R3 only if R2 keeps its order and messages (its tests do not change). Otherwise, duplicate the 4 checks in `barbell.ts`.

## Non-Goals

- UI, i18n keys, "~90/10" text, Barbell bar, written explanations (`evaluation-screen`, `decision-barbell-structure`).
- Capturing the safe part / convex bet or persistence (`decision.barbell_safe/_bet` already exist; no changes in `src/db/`).
- Portfolio Barbell (a product non-goal); any numeric split, ratio, percentage or score.
- Upside magnitude / "U >> L"; rules 4–6; `evaluate()` composition of R1–R6; LLM/proxy; new dependencies.

## Job Story

When I have confirmed the Facts and an Option exposes me to a bounded but significant loss in exchange for an equally bounded benefit,
I want the Engine to point it out to me,
so I can consider splitting it into an ultra-safe part and a small convex bet instead of staying in the moderate middle.

## Users And Permissions

- Single user without an account; the Engine runs on the device, without network. No roles.

## Acceptance Scenarios

### Scenario 1: Firm intermediate Option
Given confirmed Facts with an Option `bounded`/`high`/`bounded` (e.g. "invest 12 months of savings in a business with bounded returns") and a status quo `bounded`/`low`/`bounded`
When `classifyBarbell` is called
Then the Option has `signal true`, `byDoubt false`, `reasons ['l_max_bounded','l_max_magnitude_high','upside_bounded']`; the status quo `signal false`, `['l_max_magnitude_low']`; `signals = [{ code: 'barbell', optionId, byDoubt: false }]`; `engineVersion = ENGINE_VERSION = '0.3.0'`.

### Scenario 2: Negatives of the rule
Given Options with Upside `open` (convex, e.g. a €20 course), L_max `unbounded`, or magnitude `low`
When they are classified
Then none has a Signal and `reasons` names only the excluding facts per the table; `signals = []`.

### Scenario 3: Doubt
Given an Option `bounded`/`null`/`bounded`, and another `null`/`medium`/`null`
When they are classified
Then both have `signal true`, `byDoubt true` (`['l_max_bounded','l_max_magnitude_unknown','upside_bounded']` and `['l_max_unknown','l_max_magnitude_medium','upside_unknown']`); and `bounded`/`null`/`open` has no Signal (`['upside_open']`).

### Scenario 4: Rejected input
Given `confirmedByUser false`, empty `options`, `optionId` duplicate/0/1.5/'1', `lMax.magnitude: 'huge'`/`'LOW'`/`2`, `lMax.boundedness: 'small'`, `upside.shape: 'huge'`, `lMax: null`, `upside: undefined` (cast)
When `classifyBarbell` / `classifyOptionBarbell` is called
Then it throws `EngineInputError` with the right code and the exact message `invalid_fact_value: <field>` without the value; and `ruinRisk: 'yes'` or `reversibility: 'maybe'` do **not** throw in R3.

### Scenario 5: Independence, determinism, no regression
Given the same deeply frozen input
When it is classified twice, or varying only `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains`, `isStatusQuo`, texts, `candidateAssumptions` or R4–R6
Then R3's output is identical and the input is not mutated; R1 and R2 return the same as before except `engineVersion '0.3.0'` and still accept an invalid `lMax.magnitude`; `purity.test.ts` stays green.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (7 `accepted`, 23 suites / 335 tests, engine `0.2.0`), `feature_list.json` (entry, `evaluation-screen`, `decision-barbell-structure`).
- `CONTEXT.md` (Barbell within each Decision, L_max, Upside, U >> L), `docs/domain-model.md` (rule 3; example 2 "I quit my job"), `docs/build-brief.md` (portfolio Barbell is a non-goal), `docs/risks-and-open-questions.md` (Barbell thresholds low/medium/high; U >> L), `ARCHITECTURE.md`, `CONSTRAINTS.md` (purity, `ENGINE_VERSION`, `null`).
- `docs/specs/engine-reversibility-rule.md`, `docs/specs/engine-asymmetry-profile.md`.
- `src/engine/{facts,validation,errors,version,reversibility,asymmetry,index}.ts`; `src/engine/__tests__/{purity,facts,reversibility,asymmetry}.test.ts`.
- `src/db/migrations.ts` (columns `barbell_safe`/`barbell_bet`, `sealed_evaluation_json`): no changes.
- `docs/design/source/stitch/` mentions "BARBELL: 90/10" (illustrative; does not apply to the Engine).

### Existing Patterns To Follow

- One module per rule with a private `validateXOption` (`asserts facts is OptionFacts`), `classifyOptionX`, `classifyX` (envelope → map in order → duplicate guard → derived list). File header comment; lowercase English codes.
- Tests: helpers `option()`, `dilemmaFacts()`, `deepFreeze()`, `facts(...)` as in `asymmetry.test.ts`; literal table + loops over combinations without dependencies.

### Current Gaps

- `lMax.magnitude` provisional and not validated by any rule. Literals `'0.2.0'` in `facts.test.ts:42`, `asymmetry.test.ts:256` and `:486`.

## Technical Approach

New pure module `src/engine/barbell.ts` with explicit conditions (no tables in production code that the test could reuse), stateless. Export in `index.ts`. The only allowed modification to previous tests: the three `'0.2.0'` literals → `'0.3.0'` (and the test title in `facts.test.ts`); no other assertion changes.

## Expected File Changes

- `src/engine/barbell.ts` — create; rule 3.
- `src/engine/facts.ts` — modify; comments: `lMax.magnitude` stable (R3), `upside.shape` used by R2 and R3.
- `src/engine/version.ts` — modify; `'0.3.0'` and comment `0.3.0: + rule 3 (Barbell)`.
- `src/engine/index.ts` — modify; `export * from './barbell'`.
- `src/engine/validation.ts` / `asymmetry.ts` — modify only if helpers are extracted (optional, no behavior change).
- `src/engine/__tests__/barbell.test.ts` — create.
- `src/engine/__tests__/facts.test.ts`, `asymmetry.test.ts` — modify; version literals only.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modified by the implementer.

## Visual Design Impact

- UI involved: no. Design source: n/a. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `barbell.ts` in `src/engine/`; `ENGINE_VERSION` `0.3.0`; `lMax.magnitude` stable (only R4–R6 provisional).
- `CONSTRAINTS.md`: update — extend the `null` rule with R3 ("Barbell Signal by doubt if any completion fires it; it is never dropped because of doubt") and add **MUST NOT** emit split figures (90/10, percentages) from the Engine: 90/10 is template text.
- `AGENTS.md`: not needed — neither workflow nor startup changes.
- `docs/domain-model.md`: update rule 3 with "Concretization (`engine-barbell-signal`, engine `0.3.0`)": facts used, "not small" = `medium`/`high`, doubt, codes, `barbell` Signal per Option including the status quo, no aggregation; and a note in example 2 that the Signal requires a declared bounded Upside.
- `docs/risks-and-open-questions.md`: move "Engine thresholds (Barbell)" to Decided ("Threshold and doubt of rule 3"); update "U >> L" (deferred to beta, not addressed by R3); add as open the tension of example 2 and the risk of noisy by-doubt Signals (mitigation in `facts-manual-form`/UI, do not relax the Engine).

## Implementation Plan

1. `barbell.ts` + export + `version.ts` `0.3.0`; update the three version literals; `npx jest src/engine` with the previous 144 green.
2. Full `barbell.test.ts`; `./init.sh`.
3. Temporary negatives (see Verification), revert.
4. Durable docs, evidence in `feature_list.json` and `PROGRESS.md`.

## Implementation Tasks

- [ ] `classifyOptionBarbell` / `classifyBarbell` with R3 validation.
- [ ] Literal table of **36 expanded rows** `[boundedness, magnitude, shape, signal, byDoubt, reasons]` written by hand + check of 36-row coverage without repeats + 12/24 count.
- [ ] Properties looping over the 36: (a) firm (`signal && !byDoubt`) ⟺ `bounded`/`medium|high`/`bounded`; (b) `signal` ⟺ some `null`-free completion is firm; (c) `byDoubt` ⟺ `signal` and not firm; `byDoubt ⇒ signal`; (d) monotonicity: changing a known fact to `null` never removes the Signal; (e) `reasons` non-empty, no duplicates, canonical order; with Signal exactly 3 and `byDoubt` ⟺ some `*_unknown`; without Signal only excluding codes and never `l_max_magnitude_low` with `unbounded`; (f) `ruinRisk` (3 values), `isStatusQuo` and R1/R4–R6 fields do not alter the output; (g) consistency with R2: `signal` ⇒ R2 profile ≠ `convex`; firm with `ruinRisk false` ⇒ R2 `linear` with `byDoubt false`.
- [ ] Dilemma: scenarios 1–3, `signals` in input order (status quo included), `options` order, exact `Object.keys` of evaluation/Option/Signal, `JSON.stringify` without digits or `%` outside `optionId`/`engineVersion`.
- [ ] Negatives from scenario 4 and determinism/independence from scenario 5 (including no R1/R2 regression with an invalid magnitude).
- [ ] Durable docs.

## Verification Plan

- `npx jest src/engine` — 5 suites green; `reversibility.test.ts` and `purity.test.ts` without diff; `asymmetry.test.ts`/`facts.test.ts` only with the version change (`git diff` shows it).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 335 previous tests + new ones.
- Logic negatives (temporary in `barbell.ts`; revert and record the identical tree's sha256): (1) magnitude `null` treated as `low` → the unknown-magnitude rows and (b)/(d) fail; (2) ignore `upside.shape` (Signal with `open`) → the `open` rows and (a) fail; (3) Signal only with firm facts (doubt → no Signal) → the 10 by-doubt rows and (b)/(c)/(d) fail.
- Purity negative: `Date.now()` in `barbell.ts` → `purity.test.ts` fails citing `barbell.ts`; revert.
- E2E/emulator: n/a (no UI or routes).

## Evidence To Capture

- Counts from `./init.sh` and `npx jest src/engine`; result of the four negatives with sha256; `git diff --stat` of previous tests; `ENGINE_VERSION = '0.3.0'` in `PROGRESS.md`.

## Validator Checklist

- [ ] Changes only in `src/engine/`, durable docs, `feature_list.json`, `PROGRESS.md`; nothing in `app/`, `src/db/`, `src/i18n/`, `package.json`.
- [ ] Literal 36-row table matching this spec; completion property present.
- [ ] Output without split numbers, percentages or prose; exact keys; one Signal per Option with `signal`.
- [ ] R3 does not read `ruinRisk` nor depend on R1/R2; R1/R2 intact except for the version and do not validate `lMax.magnitude`.
- [ ] `null` never drops the Signal nor is treated as `low`/`open` (negatives 1 and 3 fail).
- [ ] `EngineInputError` without new codes; field named without the value.
- [ ] Durable docs updated; `./init.sh` exit 0; evidence recorded.

## Open Questions (non-blocking)

- Domain example 2 ("I quit my job to start a business" → Barbell): by the letter of the rule, if the user declares Upside `open`, the Option is convex in R2 and does **not** get a Signal. The letter is kept; if in beta a Signal is wanted for `high` losses with open Upside, it is a rule change and an `ENGINE_VERSION` change.
- By-doubt Signals (optional magnitude) may be frequent; mitigation in `facts-manual-form` (ask for the magnitude when L_max is bounded) and different text with `byDoubt`, not by relaxing the Engine.
- Coexistence with Ruin (Signal + Ventana + concave): `evaluation-screen` decides the presentation priority.
