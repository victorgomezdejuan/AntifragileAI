# Feature Implementation Spec: The Engine flags Skin in the Game asymmetry

## Source Feature

- `id`: engine-skin-in-the-game-warning (stable id; kept even though the output is a Signal, see Q1)
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`)
- `status`: not_started (at planning time, 2026-11-25; HEAD ec3a342, clean tree, `ENGINE_VERSION = '0.5.0'`)
- `source`: `feature_list.json` (verification: "Unit tests for rule 6 of docs/domain-model.md"; empty `notes` at planning time)
- Later consumers: `evaluation-screen` (shows the Signal with i18n template text) and `llm-proxy-extraction`/`facts-manual-form` (fill in the two facts). This feature **only** produces the Signal. It is the Engine's **last rule**: after it `OptionFacts` has no provisional fields.

## Goal

Implement **rule 6 (Skin in the Game)** of `docs/domain-model.md` in `src/engine/`: for each Option, emit a **Skin in the Game Signal** when the consequences fall on others that the decision maker does not bear, or when the Option is based on advice from someone who bears no consequences. The output is machine-readable codes; the Engine never writes text, names people or emits figures.

## Decisions

Open questions Q1–Q3 are resolved (see "Open Questions (resolved)").

- **Output type (Q1 = B, Signal)**: a **Signal** (`signal`), like R3–R5 and shaped like `LindySignal`: a `signals` list and the code `'skin_in_the_game'`. Consistent with `CONTEXT.md` ("Heuristic Signal": associated with one of the five heuristics, including Skin in the Game), `docs/build-brief.md` (five heuristics) and `DESIGN.md` (amber for Signals, incl. Skin in the Game). In the Engine, "Warning" stays reserved for conditions of risk of harm (R2's concave Warning). Rule 6 and scenario 5 of `docs/domain-model.md` and the title and `user_visible_behavior` of the `feature_list.json` entry are updated (the id does not change). The functions keep their names.
- **Facts R6 reads** (and only these; they move from provisional to **stable**, with their current names so the `option()` helpers of the six previous tests are not touched), both **per Option**:
  - `affectsOthers` **(Q2 = B)**: the Option's consequences fall on other people and the decision maker does **not** bear them to a comparable degree (decides for others or recommends without risking anything) → `true`; the decision maker bears the consequences they impose (or nobody else is affected) → `false`; not declared → `null`. The decision "affecting" the family is not enough if the decision maker shares the risk.
  - `reliesOnAdviceWithoutSkin`: the Option is based on advice or a recommendation from someone who bears no consequences if it goes wrong (`true`/`false`/`null`).
- **Firm predicate**: `affectsOthers === true || reliesOnAdviceWithoutSkin === true` (rule: "or").
- **Doubt (`null`) (Q3)**, never a default, same as R3–R5 (`CONSTRAINTS.md`): Signal if **any** completion of the `null`s would fire it, i.e. unless both facts are `false`. `byDoubt = true` if there is a Signal and **some** completion would not fire it (equivalent to: no fact is `true`). A `true` makes the Signal firm even if the other is `null`. `byDoubt ⇒ signal`.
- **Reasons**: with Signal, one code for each fact **not** declared `false` (`true` → firm, `null` → `_unknown`), in canonical order (affected people, advice); without Signal, exactly the two `no_*`. Never empty, no duplicates.
- **Status quo**: no special case; R6 does not read `isStatusQuo` (not acting can also impose consequences on others).
- **Independent of R1–R5**: does not call their functions nor read `reversibility`, `reversalCost`, `ruinRisk`, `ruinDomains`, `lMax`, `upside`, `addsComplexity`, `subtractiveAlternativeExists`, `reliesOnUntestedNovelty`, `longStandingAlternativeExists`, texts or `candidateAssumptions`. Composition and presentation priority: `evaluation-screen`.
- **All received Options**, in input order; no aggregation to the Dilemma nor references between Options.
- **Errors**: no new codes; new field names `affectsOthers` and `reliesOnAdviceWithoutSkin` in `invalid_fact_value`. `validation.ts` and `errors.ts` unchanged.
- **Version**: `ENGINE_VERSION` `0.5.0` → **`0.6.0`** (minor: a rule is added). R1–R5 do not change except for `engineVersion`.
- **`facts.ts` without provisional fields**: after this feature all `OptionFacts` fields are stable (`ruinDomains` remains informational). The header comment and the R6 comments are updated.

### Output (`src/engine/skinInTheGame.ts`)

```ts
export type SkinInTheGameReason =
  | 'affects_others' | 'no_others_affected' | 'affects_others_unknown'
  | 'advice_without_skin' | 'no_advice_without_skin' | 'advice_without_skin_unknown';

export interface OptionSkinInTheGame {
  readonly optionId: number;
  readonly signal: boolean;
  /** Signal emitted only because some fact is unknown. Always false if there is no Signal. */
  readonly byDoubt: boolean;
  /** Canonical order (affected people, advice), no duplicates, never empty. */
  readonly reasons: readonly SkinInTheGameReason[];
}
export interface SkinInTheGameSignal { readonly code: 'skin_in_the_game'; readonly optionId: number; readonly byDoubt: boolean; }
export interface SkinInTheGameEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionSkinInTheGame[]; // same order as the input
  readonly signals: readonly SkinInTheGameSignal[]; // one per Option with signal, same order
}
export function classifyOptionSkinInTheGame(facts: OptionFacts): OptionSkinInTheGame;
export function classifySkinInTheGame(facts: DilemmaFacts): SkinInTheGameEvaluation;
```

Exactly those keys (test with `Object.keys`). No numbers (except `optionId` and `engineVersion`), percentages, prose, names of people/advisers or references to another Option.

### Per-Option algorithm

1. Validate (see Validation).
2. If both facts are `false`: `signal false`, `byDoubt false`, `reasons = ['no_others_affected', 'no_advice_without_skin']`.
3. Otherwise: `signal true`; `reasons` = for each fact in canonical order that is not `false`, its firm code (`true`) or `_unknown` (`null`); `byDoubt` = no fact is `true`.

### Full decision table (9 rows = 3 × 3)

| affectsOthers | reliesOnAdviceWithoutSkin | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- |
| true | true | true | false | affects_others, advice_without_skin |
| true | false | true | false | affects_others |
| true | null | true | false | affects_others, advice_without_skin_unknown |
| false | true | true | false | advice_without_skin |
| null | true | true | false | affects_others_unknown, advice_without_skin |
| null | null | true | true | affects_others_unknown, advice_without_skin_unknown |
| null | false | true | true | affects_others_unknown |
| false | null | true | true | advice_without_skin_unknown |
| false | false | false | false | no_others_affected, no_advice_without_skin |

Count: 8 with Signal (5 firm + 3 by doubt), 1 without Signal.

### Validation

- Envelope and base with `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`), without modifying it.
- R6 per Option, in this order: base → `affectsOthers` ∈ {`true`, `false`, `null`} → `reliesOnAdviceWithoutSkin` ∈ {`true`, `false`, `null`}. `undefined`, `'true'`, `'yes'`, `0`/`1` → `invalid_fact_value: <field>`. The `!== null && typeof !== 'boolean'` pattern duplicated in `skinInTheGame.ts` as in `lindy.ts`.
- R6 does **not** validate R1–R5 fields; R1–R5 do **not** start validating R6's (previous tests already pass `affectsOthers: 'yes'` to R5 and it must keep not throwing).

## Non-Goals

- Signal texts, i18n keys, color or chip, UI (`evaluation-screen`); who the affected person or the adviser is (user/LLM text).
- Inferring the facts from the Dilemma text or from other Options; LLM prompt/schema; Facts form; persistence (`src/db/` unchanged).
- `evaluate()` composition of R1–R6; new dependencies; changes in `validation.ts`/`errors.ts`; renaming `OptionFacts` fields; renaming the feature id.

## Job Story

When I have confirmed the Facts and an Option imposes consequences on others that I do not bear, or relies on the advice of someone who risks nothing,
I want the Engine to point it out to me,
so I can reconsider the asymmetry between who decides and who pays.

## Acceptance Scenarios

### Scenario 1: Firm Signal due to affected people (domain scenario 5)
Given confirmed Facts for "Do I recommend my brother invest in X?": Option 2 "recommend that he invest" (`affectsOthers true`, `reliesOnAdviceWithoutSkin false`) and status quo 1 (`false`, `false`)
When `classifySkinInTheGame` is called
Then Option 2: `signal true`, `byDoubt false`, `['affects_others']`; status quo: `signal false`, `['no_others_affected','no_advice_without_skin']`; `signals = [{ code: 'skin_in_the_game', optionId: 2, byDoubt: false }]`; `engineVersion = '0.6.0'`.

### Scenario 2: Firm Signal due to advice
Given an Option `false/true` and another `null/true`
When they are classified
Then both have a Signal with `byDoubt false` and `reasons` per the table.

### Scenario 3: Doubt
Given Options `null/null`, `null/false`, `false/null`, `false/false`
When they are classified
Then the first three have a Signal with `byDoubt true`; the fourth does not; `signals` in input order with 3 elements.

### Scenario 4: Rejected input
Given `confirmedByUser false`, empty `options`, `optionId` duplicate/0/1.5/'1', `affectsOthers: 'yes'`/`1`/`undefined` (cast), `reliesOnAdviceWithoutSkin: 'no'`/`0`
When `classifySkinInTheGame` / `classifyOptionSkinInTheGame` is called
Then it throws `EngineInputError` with the right code and the exact message `invalid_fact_value: <field>` (affected people before advice); and `lMax: null`, `upside.shape: 'huge'`, `ruinRisk: 'yes'`, `reliesOnUntestedNovelty: 'yes'` do **not** throw in R6.

### Scenario 5: Independence, determinism, no regression
Given the same deeply frozen input
When it is classified twice, or varying only `isStatusQuo`, R1–R5 fields, texts or `candidateAssumptions`, or reordering the Options
Then each Option's output is identical (order per the input) and the input is not mutated; R1–R5 return the same except `engineVersion '0.6.0'` and accept `reliesOnAdviceWithoutSkin: 'yes'`; `purity.test.ts` stays green.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (10 `accepted`, 26 suites / 498 tests, engine `0.5.0`), `feature_list.json` (entry, `evaluation-screen`).
- `CONTEXT.md` (Evaluation, Heuristic Signal, Skin in the Game), `docs/domain-model.md` (entities table, rule 6, scenario 5), `docs/build-brief.md` ("five heuristics"), `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md` (amber for Signals "incl. Skin in the Game" and non-critical warnings; reference only).
- `docs/specs/engine-{reversibility-rule,asymmetry-profile,barbell-signal,via-negativa-signal,lindy-signal}.md`.
- `src/engine/{facts,validation,errors,version,index,asymmetry,lindy}.ts`; `src/engine/__tests__/facts.test.ts`; grep of `'0.5.0'` literals and R6 fields in all tests; `src/db/testing/fixtures.ts` (does not use a Skin in the Game code).

### Existing Patterns To Follow

- One module per rule identical to `lindy.ts`: private `validateSkinInTheGameOption` (`asserts facts is OptionFacts`), per-Option function, Dilemma function (envelope → map in order → duplicate guard → filtered `signals`). Signal shape like `LindySignal`. File header comment; lowercase English codes.
- Tests like `lindy.test.ts`: helpers `option()`, `dilemmaFacts()`, `deepFreeze()`; literal `TABLE` written by hand, `COMBOS`, `CANONICAL`, `completions()`, looping properties.

### Current Gaps

- R6 fields provisional and not validated. `'0.5.0'` literals to change: `facts.test.ts:40,42` (title and value), `asymmetry.test.ts:256,486`, `barbell.test.ts:289,540,542`, `viaNegativa.test.ts:225,227,535,536,537`, `lindy.test.ts:230,232,558`. `reversibility.test.ts` and `purity.test.ts` without a literal.

## Technical Approach

New pure module `src/engine/skinInTheGame.ts` with explicit conditions (no tables in production code), stateless; export in `index.ts`. The only modification to previous tests: `'0.5.0'` literals → `'0.6.0'`. Write files with Write/Edit, not with heredocs/`sed` (they injected control characters before).

## Expected File Changes

- `src/engine/skinInTheGame.ts` — create.
- `src/engine/facts.ts` — modify (comments only): R6 stable with the semantics above; header "all fields are stable".
- `src/engine/version.ts` — modify: `'0.6.0'`, comment `0.6.0: + rule 6 (Skin in the Game)`.
- `src/engine/index.ts` — modify: `export * from './skinInTheGame'`.
- `src/engine/__tests__/skinInTheGame.test.ts` — create.
- `src/engine/__tests__/{facts,asymmetry,barbell,viaNegativa,lindy}.test.ts` — modify, version literals only.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify. `CONTEXT.md`: no changes for Q1; for Q2 only if its wording does not fit (today it says "decides for others without taking on risk", which already matches B).
- `feature_list.json`, `PROGRESS.md` — modified by the implementer (includes title and `user_visible_behavior` with "Signal").

## Visual Design Impact

- UI involved: no. (Note for `evaluation-screen`: `DESIGN.md` paints Heuristic Signals, incl. Skin in the Game, in amber; never coral.)

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `skinInTheGame.ts`; `ENGINE_VERSION` `0.6.0`; `facts.ts` without provisional fields; status "rules 1–6" and the feature in the list.
- `CONSTRAINTS.md`: update — `null` rule: "in rule 6, the same: Skin in the Game Signal by doubt unless both facts are `false`"; text rule: the Engine also does not name or describe affected people or advisers.
- `AGENTS.md`: not needed.
- `docs/domain-model.md`: update — entities table ("affected people ≠ decision maker" semantics per Q2 = B); rule 6 worded as a "Signal" with "Concretization (`engine-skin-in-the-game-warning`, engine `0.6.0`)": facts and semantics, "or" predicate, doubt, codes, `skin_in_the_game` Signal per Option without aggregation, status quo without a special case; scenario 5 made concrete as a Signal (the user declares that the Option "recommend investing" imposes consequences on their brother that they do not bear → firm Signal; the Engine does not name the affected person).
- `CONTEXT.md`: no changes for Q1 (it already treats it as a Heuristic Signal); for Q2 only if the wording needs aligning.
- `docs/risks-and-open-questions.md`: Decided "Facts and doubt of rule 6" + Q1 (orchestrator decision delegated by the user), Q2 (user decision), Q3; add "Skin in the Game Signal" to the composition list; risk row "Almost universal by-doubt Skin in the Game Signals if the facts are not declared" (mitigation in `facts-manual-form`/prompt and `byDoubt` in the UI, do not relax the Engine).

## Implementation Plan

1. `skinInTheGame.ts` + export + `version.ts` `0.6.0`; version literals; `npx jest src/engine` with everything previous green.
2. Full `skinInTheGame.test.ts`; `./init.sh`.
3. Temporary negatives; revert and check sha256.
4. Durable docs and evidence.

## Implementation Tasks

- [ ] `classifyOptionSkinInTheGame` / `classifySkinInTheGame` with R6 validation.
- [ ] Literal **9-row** table written by hand + coverage of the 9 combinations without repeats + 8/1 count (5 firm, 3 by doubt).
- [ ] Looping properties: (a) firm (Signal without `byDoubt`) ⟺ some fact `true`; (b) `signal` ⟺ some `null`-free completion fires the predicate; (c) `byDoubt` ⟺ `signal` and some completion does not fire it; (d) monotonicity: changing a `false` to `null` never removes the Signal, and changing a `null` to `true` never removes it nor adds `byDoubt`; (e) `reasons` non-empty, no duplicates, canonical order; with Signal no `no_*` and one code per non-`false` fact; without Signal exactly the two `no_*`; (f) `isStatusQuo`, R1–R5 and texts do not alter the output.
- [ ] Dilemma: scenarios 1–3, status quo with a Signal if its facts fire it, `options`/`signals` order, reordering, exact `Object.keys`, `JSON.stringify` without digits or `%` outside `optionId`/`engineVersion`.
- [ ] Scenarios 4–5 (including no R1–R5 regression with an invalid R6 field).
- [ ] Durable docs.

## Verification Plan

- `npx jest src/engine` — 8 suites green; `reversibility.test.ts` and `purity.test.ts` without diff; the other previous ones only with the version change (`git diff`).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 498 previous tests + new ones (27 suites).
- Logic negatives (temporary in `skinInTheGame.ts`; revert and record the identical tree's sha256): (1) `null` treated as `false` → the 3 by-doubt rows and (b)/(d) fail; (2) "and" predicate instead of "or" → rows `true/false`, `false/true`, (a) and scenarios 1–2 fail; (3) ignore `reliesOnAdviceWithoutSkin` → rows `false/true`, `false/null`, `null/true` and scenario 2 fail; (4) `if (facts.isStatusQuo)` without Signal → (f) and the status-quo-with-Signal test fail.
- Purity negative: `Date.now()` in `skinInTheGame.ts` → `purity.test.ts` fails citing the file.
- E2E/emulator: n/a (no UI or routes).

## Evidence To Capture

- Counts from `./init.sh` and `npx jest src/engine`; result of the five negatives with sha256; `git diff --stat` of previous tests; `ENGINE_VERSION = '0.6.0'` and "no provisional fields" in `PROGRESS.md`; decisions on Q1–Q3.

## Validator Checklist

- [ ] Changes only in `src/engine/`, durable docs, `feature_list.json`, `PROGRESS.md` and this spec; `validation.ts`, `errors.ts`, `app/`, `src/db/`, `src/i18n/`, `package.json` without diff.
- [ ] Literal 9-row table matching; completion property present.
- [ ] Output only codes/booleans/`optionId`/`engineVersion`; exact keys (`signal`/`signals`, code `skin_in_the_game`).
- [ ] R6 does not read `isStatusQuo` or other Options nor depend on R1–R5; R1–R5 intact except for the version.
- [ ] `null` never drops the Signal (negative 1 fails); `EngineInputError` without new codes.
- [ ] `facts.ts` declares all fields stable; durable docs updated; `./init.sh` exit 0; evidence recorded.

## Open Questions (resolved, 2026-11-25)

- **Q1 — Warning or Signal?** → **B, Signal** (orchestrator decision delegated by the user). Reason: `CONTEXT.md` defines the Heuristic Signal as tied to the five heuristics incl. Skin in the Game; `DESIGN.md` paints it in amber as a Signal; `docs/build-brief.md` lists it among the five heuristics; in this Engine "Warning" stays reserved for conditions of risk of harm (R2's concave Warning); Taleb presents Skin in the Game as a heuristic filter, like Lindy. Mechanical renaming applied in this spec; rule 6 and scenario 5 of `docs/domain-model.md` and the feature's title and `user_visible_behavior` are updated; the id `engine-skin-in-the-game-warning` is kept because ids are stable. Discarded alternative: A (Warning in `warnings`, like R2).
- **Q2 — what does "affected people ≠ decision maker" mean?** → **B** (user decision): `affectsOthers = true` only if the consequences fall on others and the decision maker does not bear them to a comparable degree; the name `affectsOthers` is kept with this semantics documented in `facts.ts` and in the entities table. Discarded: A (literal: any Option that affects others) and C (rename the field).
- **Q3 — noise from doubt** → by-doubt Signal is kept (consistency with R3–R5); every Option without both facts declared (also the status quo) gets a `byDoubt` Signal, only `false/false` avoids it. Risk recorded; mitigation in `facts-manual-form`/prompt (ask for both facts) and `byDoubt` text in the UI.
