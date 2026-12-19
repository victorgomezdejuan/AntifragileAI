# Feature Implementation Spec: A bounded but much larger Upside than a small L_max is recognized

## Source Feature

- `id`: engine-upside-magnitude
- `area`: engine
- `depends_on`: `engine-asymmetry-profile`, `facts-manual-form`, `evaluation-screen`, `llm-facts-prefill`, `commit-ruin-block` (all accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment, review of 2026-12-19)

## Goal

Convexity is about how lopsided the payoff is. Today R2 (`src/engine/asymmetry.ts`) calls every Option with no Ruin, a bounded L_max and a **bounded** Upside `linear`. That includes a small, bounded loss set against a far larger, bounded gain (U >> L, `CONTEXT.md` "Upside"). After this feature the user declares, for a bounded Upside, whether the gain is **far larger** than the maximum loss. R2 returns `convex` when the L_max is small (`lMax.magnitude = 'low'`) and the Upside is declared far larger. The Facts form, the LLM extraction contract and prompt, and the Evaluation screen carry the new fact. `ENGINE_VERSION` moves to `0.7.0`, schema v7 adds the column, and sealed Evaluations of older versions still render unchanged.

The domain docs were updated first, during planning: `docs/domain-model.md` (rule 2 "Upside magnitude", reason codes, enums, older versions, entity row, scenario 7), `CONTEXT.md` (Upside) and `CONSTRAINTS.md` (R2 doubt clause; new-field migration and older-version rendering in the `ENGINE_VERSION` rule).

## Decisions (non-interactive session: recommended option + reason; the implementer copies them to "Decided" in `docs/risks-and-open-questions.md`). **[human review]** = confirm in the PR.

**Resolved (owner, 2026-12-19)**: the three **[human review]** points were confirmed before implementation, each with the recommended option. (1) D2: convex via U >> L requires the L_max magnitude "Small" only; "Medium"/"Large" stay linear. (2) D1: the Upside magnitude is relational to the loss (`much_larger` / `not_much_larger` / "I don't know"), with no absolute scale. (3) D6: the migration consequence is accepted: no backfill, old rows read as unknown ("linear by doubt" until answered), and sealed Decisions are never recomputed. Recorded under "Decided" in `docs/risks-and-open-questions.md`.

- **D1 — Data shape [human review: resolved, owner 2026-12-19, relational].** New stable fact `OptionFacts.upside.magnitude: UpsideMagnitude | null`, with `UPSIDE_MAGNITUDE_VALUES = ['much_larger', 'not_much_larger'] as const` in `src/engine/facts.ts`. It is a **relational, qualitative** category: the gain compared with this Option's maximum loss. There is no absolute `low/medium/high` Upside scale and no ratio. **Reason**: U >> L is a relationship, so asking for it directly gives one clear question. An absolute scale would make the Engine compare two different scales (loss vs gain) and would invite figures. Form field `upsideMagnitude`; DB column `upside_magnitude`.
- **D2 — R2 rule [human review: resolved, owner 2026-12-19, "Small" only].** It applies only when `ruinRisk === false`, `lMax.boundedness === 'bounded'` and `upside.shape === 'bounded'`. **Convex (firm)** iff `lMax.magnitude === 'low'` and `upside.magnitude === 'much_larger'`. **Linear (firm)** if `lMax.magnitude` is `medium`/`high` (the Upside magnitude is not read) or if `upside.magnitude === 'not_much_larger'`. Every other case (`low`/`null` × `much_larger`/`null`, not both declared) is **linear by doubt**, never convex by doubt. Concave cases, Upside `open` and Upside `null` keep exactly their `0.6.0` output. **Reason**: the feature title and `CONTEXT.md` say "small L_max". Requiring `low` matches R3, whose only convex case (`low`) already excludes the Barbell Signal, so R2 and R3 never disagree. Discarded alternative: also accept `medium` (that would make the Barbell's "moderate middle" convex).
- **D3 — Reasons.** New `AsymmetryReason` codes (same names as R3): `l_max_magnitude_low | l_max_magnitude_medium | l_max_magnitude_high | l_max_magnitude_unknown | upside_much_larger | upside_not_much_larger | upside_magnitude_unknown`. With a bounded Upside (and no Ruin, bounded L_max), the reasons are exactly `[no_ruin_risk, l_max_bounded, <l_max_magnitude_*>, upside_bounded]` plus `<upside magnitude code>` only when the L_max magnitude is `low`/`null`. Canonical order: Ruin, L_max, L_max magnitude, Upside, Upside magnitude.
- **D4 — Validation.** R2 now validates `lMax.magnitude` (`LEVEL_VALUES` or `null`) and `upside.magnitude` (`UPSIDE_MAGNITUDE_VALUES` or `null`) on every Option, even when it does not read them. `undefined` → `EngineInputError('invalid_fact_value', 'upside.magnitude')`. Order: `ruinRisk`, `lMax`, `lMax.boundedness`, `lMax.magnitude`, `upside`, `upside.shape`, `upside.magnitude`. R1 and R3–R6 do not validate `upside.magnitude`.
- **D5 — Form applicability.** `upsideMagnitude` is asked iff `ruinRisk === false && lMaxBoundedness === 'bounded' && upsideShape === 'bounded' && (lMaxMagnitude === 'low' || lMaxMagnitude === 'unknown')`. Those are exactly the cases where R2 reads it (D5 of `facts-manual-form`: ask only what can change the output). Not applicable → stored `NULL`. It is mandatory with an explicit "I don't know" when it applies. In the form it comes right after `upsideShape`, and `FACT_FIELDS`/`EXTRACTED_FACT_FIELDS` keep the same order (parity test).
- **D6 — Migration v7 [consequence accepted by the owner, 2026-12-19].** `ALTER TABLE option_facts ADD COLUMN upside_magnitude TEXT CHECK (upside_magnitude IN ('much_larger', 'not_much_larger'));` and nothing else: no backfill and no trigger change (`ADD COLUMN` does not fire `option_facts_sealed_update`). Existing rows read `NULL` = unknown (`CONSTRAINTS.md`). Consequence (accepted): an already evaluated Dilemma with a bounded Upside and a `low`/unknown magnitude is now shown as **linear by doubt** with `upside_magnitude_unknown`, and its Facts form prefills that question as "I don't know" (`answersFromRecord` maps `NULL` to unknown). This is honest and conservative; the user resolves it by answering.
- **D7 — `ENGINE_VERSION = '0.7.0'`** (the R2 output changes for the same Facts and the sealed Evaluation carries new codes). Update the version-history comment.
- **D8 — Older sealed Evaluations.** No code path recomputes them: `sealed_facts_json` is never fed back to the Engine, and `summarizeSealedEvaluation` reads only class/profile/Warnings/Signals from closed lists, never reasons or versions. So `0.6.0` Decisions render as sealed (a sealed linear stays linear). This is guarded by a literal `0.6.0` fixture (unit) and a seeded `0.6.0` Decision revealed in a flow test.
- **D9 — LLM.** `upsideMagnitude` is added to `EXTRACTED_FACT_FIELDS`/`EXTRACTED_FACT_VALUES` (a string enum, not numeric: allowed by `CONSTRAINTS.md`). The tool schema is derived from them, so it becomes required (nullable). `proxy/prompt.ts` gets one ES and one EN line. `EXTRACTION_PROMPT_VERSION` 1 → 2. The LLM's `null` maps to unanswered (existing `toOptionFactsAnswers`, which also drops non-applicable fields). The explanations contract does not change: the profile is not an LLM slot.

## Non-Goals

- Changing R1, R3 (Barbell), R4–R6 or their outputs; Barbell for an open Upside; reading `upside.magnitude` with an open/unknown Upside.
- Any ratio, amount or figure; an absolute Upside scale.
- Recomputing, migrating or re-labelling sealed Decisions; showing reasons in the revealed Review.
- A new Evaluation card, colour or LLM explanation slot for the profile.
- Other phase 0 Engine features (`engine-fragility-test`, `engine-optionality-signal`, `engine-iatrogenics-signal`).

## Job Story

When an Option risks little and could gain far more, even if that gain has a ceiling,
I want the Evaluation to call it convex instead of linear,
so I can see that this is the kind of asymmetric bet the method favours.

## Acceptance Scenarios

1. **U >> L is convex.** Given Option A with Ruin "No", L_max "bounded" + "Small", Upside "Has a ceiling" + "Far larger", when the Facts are confirmed, then A's card shows `CONVEX` (no `BY DOUBT`) with the reasons "No risk of Ruin. / The maximum loss is capped. / The maximum loss is small for you. / The possible gain is limited. / The possible gain is far larger than the maximum loss.", and no Barbell Signal.
2. **Not far larger is linear.** Same, with "Not far larger" → `LINEAR`, firm, `upside_not_much_larger`.
3. **Unknown is linear by doubt.** "I don't know" for the Upside magnitude (or for the L_max magnitude with "Far larger") → `LINEAR` + `BY DOUBT`, reason `upside_magnitude_unknown` / `l_max_magnitude_unknown`; never convex.
4. **Not small loss.** L_max "Medium"/"Large" + Upside "Has a ceiling" → the Upside magnitude question is **not shown**; `LINEAR` firm with `l_max_magnitude_medium|high`; the Barbell Signal as before.
5. **Unchanged cases.** Upside "Open", Upside "I don't know", Ruin ≠ "No" or L_max not bounded → the question is not shown and the R2 output equals `0.6.0` (same profile, `byDoubt` and reasons).
6. **Engine table.** All 12 magnitude combinations with a bounded Upside (D2: 1 convex, 8 linear firm, 3 linear by doubt) plus the 27 previous shape combinations, as a literal hand-written table; `engineVersion === '0.7.0'`; invalid/`undefined` magnitudes throw with the field name and no value.
7. **Prefill.** An extraction with `upsideMagnitude: 'much_larger'` prefills the answer when it applies; `null` leaves it unanswered; an extraction missing the key or with another value is rejected (`invalid_response`), never repaired.
8. **Migration.** v6 → v7 keeps every row (new column `NULL`); a confirmed Dilemma from v6 with a bounded Upside and magnitude `low` re-renders as linear by doubt and its form shows "I don't know" for the new question; committed Facts stay immutable.
9. **Older sealed Evaluation.** A Decision sealed with a literal `0.6.0` Evaluation (linear, reasons without magnitudes) reveals with the `LINEAR` chip and no error; a `0.7.0` convex one reveals `CONVEX`.
10. **Commit.** Committing a U >> L Option (Canica or Ventana) seals `upside.magnitude` in `sealed_facts_json` and the `0.7.0` Evaluation.
11. **i18n.** Scenarios 1–4 work in ES and EN; no `%` or digits in the new texts.

## Repository Research

### Files Inspected

- Engine: `src/engine/{facts,asymmetry,barbell,validation,evaluate,version,index}.ts`; `src/engine/__tests__/asymmetry.test.ts` (27-row table, property "(f) lMax.magnitude does not alter the output", "does not validate … magnitude", version `0.6.0`), other rule tests (fixtures with `upside: { text, shape }`).
- DB: `src/db/migrations.ts` (V2 `option_facts`, V6, `MIGRATIONS`), `src/db/optionFactsRepository.ts`, `src/db/records.ts`, `src/db/__tests__/migrations.test.ts` (`LATEST` = 6).
- Intake: `src/intake/facts.ts` (`FACT_FIELDS`, `FACT_FIELD_VALUES`, `applicableFields`, `toNewOptionFacts`, `RECORD_FIELD`, `answersFromRecord`, `toOptionFacts`), `src/intake/evaluation.ts` (`ASYMMETRY_REASON_KEYS`), `src/intake/components/FactsForm.tsx` (`enumLabel` switch with `default: return value`, question order), `src/intake/prefill.ts`.
- LLM: `src/llm/extraction/{contract,validate}.ts`, `src/llm/mapping.ts`, `proxy/{toolSchema,prompt}.ts`, `proxy/__tests__/prompt.test.ts` (`it.each(EXTRACTED_FACT_FIELDS)` requires a `- <field>:` line), `proxy/__tests__/fixtures/*.json`.
- Review: `src/review/sealedEvaluation.ts` (+ test), `src/db/decisionRepository.ts` (sealed JSON only parsed, never re-evaluated).
- i18n: `src/i18n/locales/{es,en}.ts` (`facts.questions.*`, `evaluation.reasons.asymmetry.*`).
- Flow tests: `src/__tests__/evaluation-screen.test.tsx`, `facts-form.test.tsx`, `facts-prefill.test.tsx`, `blind-review-reveal.test.tsx`, `commit-barbell.test.tsx` (`lMaxMagnitude: 'medium'` + bounded → question not asked under D5), `crisis-interruption.test.tsx` (picks `upsideShape: bounded`: check the magnitude it answers).
- Docs: `CONTEXT.md`, `docs/domain-model.md`, `CONSTRAINTS.md`, `docs/build-brief.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md`, `docs/specs/engine-asymmetry-profile.md`, `docs/specs/commit-ruin-block.md`.

### Existing Patterns To Follow

- One rule per file, closed code unions, literal hand-written case tables, exact-keys and no-digits tests (`engine-barbell-signal`).
- Generic Facts plumbing driven by `FACT_FIELDS` (form, mapping, validation, record mapping); exhaustive `Record<Code, key>` maps break the typecheck for a missing key.
- Contiguous migrations with an "empty → latest" test and a "vN-1 → vN with data" test.

### Current Gaps

- No Upside magnitude anywhere; R2 ignores `lMax.magnitude`.

## Technical Approach

1. **Engine**: `facts.ts` gets `UPSIDE_MAGNITUDE_VALUES`, `UpsideMagnitude` and `upside: { text; shape; magnitude: UpsideMagnitude | null }`, plus doc comments. `asymmetry.ts`: D4 validation; after the concave branch and `shape === 'open'`/`null` unchanged, the `shape === 'bounded'` branch implements D2/D3. Export the new type and constant from `index.ts`. `version.ts` → `0.7.0`.
2. **DB**: `V7` + `{ version: 7, sql: V7 }`; `upside_magnitude` in the row type, mapper, `INSERT … ON CONFLICT` column list/`excluded` and params; `OptionFactsRecord.upsideMagnitude: 'much_larger' | 'not_much_larger' | null`.
3. **Intake**: `upsideMagnitude` in `OptionFactsAnswers`, `FACT_FIELDS` (after `upsideShape`), `FACT_FIELD_VALUES`, `applicableFields` (D5), `toNewOptionFacts`, `RECORD_FIELD`, `toOptionFacts` (`upside.magnitude`); `ASYMMETRY_REASON_KEYS` + 7 keys; `FactsForm`: `enumLabel` case and `{question('upsideMagnitude')}` after `upsideShape`.
4. **LLM**: contract fields/values/value map; prompt lines (ES/EN, no digits); `EXTRACTION_PROMPT_VERSION = 2`; add `"upsideMagnitude"` to every proxy/client fixture and test literal (a required key).
5. **Fixtures**: add `magnitude: null` (or the value the test needs) to every `upside: { … }` literal (~35 sites) and `upsideMagnitude` where `NewOptionFacts` is built (`src/db/__tests__/*`, `src/privacy/testing/seedUserData.ts`, `src/llm/__tests__/*`). Rewrite the two asymmetry tests that asserted R2 ignores/does not validate `lMax.magnitude`: they become D2/D4 tests. This is the planned rule change, not a relaxation; name it in the evidence.

### i18n texts (keys new unless noted)

- `facts.questions.upsideMagnitude.label`: ES "Comparada con esa pérdida máxima, ¿cómo es la ganancia posible?" / EN "Compared with that maximum loss, how big is the possible gain?"
- `.hint`: ES "Mucho mayor: lo que puedes ganar es muchas veces lo que puedes perder, aunque tenga techo." / EN "Far larger: what you can gain is many times what you can lose, even with a ceiling."
- `.much_larger`: ES "Mucho mayor" / EN "Far larger"; `.not_much_larger`: ES "No mucho mayor" / EN "Not far larger".
- `evaluation.reasons.asymmetry.l_max_magnitude_low`: ES "La pérdida máxima es pequeña para ti." / EN "The maximum loss is small for you."
- `.l_max_magnitude_medium`: ES "La pérdida máxima duele, aunque te recuperas." / EN "The maximum loss would hurt, though you would recover."
- `.l_max_magnitude_high`: ES "La pérdida máxima es grande, aunque recuperable." / EN "The maximum loss is large, though recoverable."
- `.l_max_magnitude_unknown`: ES "No has declarado cómo de grande es la pérdida máxima para ti." / EN "You have not stated how big the maximum loss is for you."
- `.upside_much_larger`: ES "La ganancia posible es mucho mayor que la pérdida máxima." / EN "The possible gain is far larger than the maximum loss."
- `.upside_not_much_larger`: ES "La ganancia posible no es mucho mayor que la pérdida máxima." / EN "The possible gain is not far larger than the maximum loss."
- `.upside_magnitude_unknown`: ES "No has declarado si la ganancia posible es mucho mayor que la pérdida máxima." / EN "You have not stated whether the possible gain is far larger than the maximum loss."
- Prompt line (ES): "- upsideMagnitude: solo si la ganancia está acotada: much_larger si lo que se puede ganar es mucho mayor que la pérdida máxima, not_much_larger si es parecido, menor o solo algo mayor. Evita el perfil lineal por duda." EN: "- upsideMagnitude: only if the gain is bounded: much_larger if what can be gained is far larger than the maximum loss, not_much_larger if it is similar, smaller or only somewhat larger. Avoids the linear profile by doubt."

## Expected File Changes

- Already changed during planning: `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`.
- `src/engine/{facts,asymmetry,version,index}.ts` — modify; `src/engine/__tests__/asymmetry.test.ts` — rewrite the table/properties for D2–D4; other engine tests — fixture field + "R3–R6 ignore `upside.magnitude`" checks.
- `src/db/{migrations,optionFactsRepository,records}.ts` — modify; `src/db/__tests__/migrations.test.ts` (v7) and `repositories.test.ts` — modify.
- `src/intake/{facts,evaluation}.ts`, `src/intake/components/FactsForm.tsx` — modify; `src/intake/__tests__/{facts,evaluation,prefill}.test.ts` — modify.
- `src/llm/extraction/contract.ts`, `proxy/prompt.ts` — modify; `src/llm/__tests__/*`, `proxy/__tests__/{fixtures/*.json,*.test.ts}` — add the key.
- `src/review/__tests__/sealedEvaluation.test.ts` — add the literal `0.6.0` fixture; `src/i18n/locales/{es,en}.ts` — modify.
- `src/__tests__/upside-magnitude.test.tsx` — create (flow); existing flow tests only if a helper now meets the new mandatory question.
- `docs/build-brief.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md`, `ARCHITECTURE.md` (if it names R2 facts), `feature_list.json` (this entry), `PROGRESS.md`, `docs/evidence/engine-upside-magnitude/` — at the end.

## Visual Design Impact

- UI involved: yes. Design source: `DESIGN.md` (tokens binding). Screens: `/facts/[id]` (one more single-choice question, existing component); `/evaluation/[id]` (new reason lines; profile chip `CONVEX` in a new case). No new component, colour or artifact. Coral is not involved (it is not concave).

## Durable Documentation Impact

- `docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`: **updated during planning** (see Goal). The implementer only fixes them if the implementation reveals an inaccuracy.
- `docs/build-brief.md`: update Goal 1 to "bounded L_max, an open Upside or one far larger than a small L_max (U >> L), avoid Ruin".
- `docs/risks-and-open-questions.md`: remove the "U >> L in rule 2" bullet from Implementation-Time Questions; add D1–D9 under Decided; amend "Rule 2 doubt and facts" ("without Upside magnitude" → until `0.7.0`); add a risk row: linear-by-doubt noise for Dilemmas evaluated before v7 (mitigation: the form question, not relaxing the Engine).
- `docs/architecture/modules.md`: `facts.ts` constants, `version.ts` (`0.7.0`), `asymmetry.ts` facts read, `migrations.ts` v7. `ARCHITECTURE.md`: only if it lists the schema version or the R2 facts. `PROGRESS.md`: schema v7, `ENGINE_VERSION 0.7.0`.
- `AGENTS.md`, `DESIGN.md`, `docs/technical-discovery.md`: not needed (no workflow, token or stack change).

## Product Rules Impact

- Engine deterministic and pure; the LLM never classifies: **applies**. R2 reads only declared facts; the LLM only pre-fills an answer the user must confirm. Guarded by `purity.test.ts`, the literal table and the determinism/no-mutation tests.
- Ventana gate (Pre-mortem, Containment, bounded L_max): **applies, unchanged**. A convex Ventana still goes through `commitVentanaDecision`; the `commit-ventana`/`commit-ruin` suites stay green.
- Sealed Reasoning immutable and hidden: **applies**. Committed `option_facts` stay immutable (trigger untouched); older sealed Evaluations are never recomputed (D8); nothing new is shown before the Actual Outcome.
- No invented probabilities: **applies**. The fact is qualitative; the outputs are codes only; no-digits tests cover the new i18n texts and the prompt.
- Content on device / proxy: **applies**. No new store or log; errors carry field names only.
- Crisis interruption: **not applicable** (no new free text; the existing gates are unchanged).
- i18n ES/EN: **applies**. New keys `facts.questions.upsideMagnitude.{label,hint,much_larger,not_much_larger}` and `evaluation.reasons.asymmetry.{l_max_magnitude_low,l_max_magnitude_medium,l_max_magnitude_high,l_max_magnitude_unknown,upside_much_larger,upside_not_much_larger,upside_magnitude_unknown}`.
- `CONSTRAINTS.md` rules touched: `ENGINE_VERSION` bump plus new-field migration/older-version rendering; null-is-doubt (R2 clause); no figures in Engine output; Engine purity; migrations never edited (new v7); SQL `?` parameters; extraction schema without numeric fields and LLM `null` → unanswered; "I don't know" → `NULL`; sealed Evaluation shown only as template chips; i18n/no literals; `confirmFacts` writer guard (unchanged); `deleteAllData` (no new store).

## Implementation Plan

1. Engine (types, R2, version) with the literal table first (test-first).
2. Migration v7 + repository + records; migration tests.
3. Intake plumbing, form question, Evaluation reason keys, i18n.
4. LLM contract, prompt, fixtures.
5. Older-version fixtures, flow test, remaining docs, negative checks, emulator walkthrough, evidence, `./init.sh`.

## Implementation Tasks

- [ ] `facts.ts`/`index.ts`: `UPSIDE_MAGNITUDE_VALUES`, `UpsideMagnitude`, `upside.magnitude`.
- [ ] `asymmetry.ts`: D4 validation, D2/D3 branch, header comment; `version.ts` `0.7.0`.
- [ ] `asymmetry.test.ts`: literal table of the 27 shape rows (magnitudes `null`, so the bounded-shape rows become by doubt and gain the D3 reasons) + 12-row magnitude table (Ruin `false`, bounded, bounded); properties: never convex by doubt, convex ⇒ all of `low`/`much_larger` declared, `byDoubt` ⇔ some completion gives convex, canonical order, Warning iff concave, magnitudes ignored when shape ≠ bounded or concave, `upside.magnitude` ignored when L_max magnitude is `medium`/`high`; D4 negatives; version `0.7.0`. R3–R6 tests: output identical for every `upside.magnitude`.
- [ ] `migrations.ts` V7; `migrations.test.ts`: empty → v7 (`LATEST` 7, column + CHECK rejects `'huge'`), v6 → v7 with data (rows kept, `upside_magnitude IS NULL`, committed Facts still immutable).
- [ ] Repository/records round-trip of `upsideMagnitude`.
- [ ] Intake: fields, `applicableFields` (D5 truth-table test), record mapping (`NULL` → "I don't know" when applicable), `toOptionFacts`; `ASYMMETRY_REASON_KEYS`; `FactsForm` case + question.
- [ ] i18n ES/EN keys; `catalogs` test green.
- [ ] LLM: contract, prompt lines, `EXTRACTION_PROMPT_VERSION = 2`, fixtures; `validate`/`mapping` tests for `much_larger`, `null`, a missing key, a bad value and the non-applicable drop.
- [ ] `sealedEvaluation.test.ts`: a literal `0.6.0` Evaluation JSON (linear, `upside_bounded` reasons) → `profile: 'linear'`; a `0.7.0` convex → `convex`.
- [ ] `src/__tests__/upside-magnitude.test.tsx` (`renderRouter`, ES and EN): scenarios 1–5 through the form (question shown and hidden) and the Evaluation (chips, reasons, no Barbell in 1, no `%`/digits); scenario 7 with `setExtractDilemma`; scenario 8 (a v7 DB seeded with `upside_magnitude = NULL` → "I don't know" preselected, linear by doubt); scenario 9 (seed a `0.6.0` sealed Decision with `seedHistory`, record and reveal → `LINEAR`); scenario 10 (commit a U >> L Canica → `sealed_facts_json.options[i].upside.magnitude === 'much_larger'`, `sealed_evaluation_json.engineVersion === '0.7.0'`).
- [ ] Remaining docs; `feature_list.json` evidence; `PROGRESS.md`.

## Verification Plan

- `npx jest src/engine src/db src/intake src/llm proxy src/review src/__tests__/upside-magnitude` → green; then `./init.sh` (baseline 118 suites / 2120 tests; every existing suite passes, with only the fixture additions and the two rewritten R2 tests named above).
- Flow coverage: `src/__tests__/upside-magnitude.test.tsx` (ES and EN).
- Device smoke (Android emulator + Expo Go, `npx expo start --go --android`), ES and EN: (a) the form shows the new question only for no Ruin + bounded + small/unknown + Upside with a ceiling; (b) "Far larger" → Evaluation `CONVEX` with the new reasons; (c) "Not far larger" → `LINEAR`; (d) "I don't know" → `LINEAR` + `BY DOUBT`; (e) a revealed Decision from before the upgrade (the emulator's existing EN Decision, if present) still renders. Screenshots go to `docs/evidence/engine-upside-magnitude/`. iOS is not verified (no macOS).

### Negative Checks (apply, run, see fail, revert; record the failing count)

1. Make the convex branch accept `lMax.magnitude === null` → the asymmetry table and "never convex by doubt" fail.
2. Accept `medium` as small → the table rows for `medium` fail.
3. Skip the `upside.magnitude` validation → the D4 negative tests fail.
4. Leave `ENGINE_VERSION` at `0.6.0` → the version test fails.
5. Remove the `upsideMagnitude` case from `enumLabel` → the flow test (label text) fails.
6. Drop `ruinRisk === false` from `applicableFields` → the D5 truth-table test fails.
7. Remove `upsideMagnitude` from the prompt → `prompt.test.ts` fails.
8. Make `summarizeSealedEvaluation` require `engineVersion === ENGINE_VERSION` → the `0.6.0` fixture tests fail.

## Evidence To Capture

- Focused Jest runs and `./init.sh` totals; negative-check counts; the list of pre-existing tests edited (fixtures and the two R2 tests) with the reason; the migration test names; screenshots (ES/EN) in `docs/evidence/engine-upside-magnitude/`.

## Validator Checklist

- [ ] R2 matches D2/D3 exactly (literal table, both tables); never convex by doubt; outputs outside the bounded-Upside branch are identical to `0.6.0`.
- [ ] `ENGINE_VERSION` is `0.7.0`; v7 is a new migration with no backfill; v1–v6 are untouched; the sealing triggers are untouched.
- [ ] The question appears only under D5; "I don't know" → `NULL`; prefill never overwrites and `null` → unanswered.
- [ ] Older sealed Evaluations render (`0.6.0` fixture, unit and flow); nothing re-evaluates sealed Facts.
- [ ] No digits/`%` in the new texts or Engine output; ES/EN keys complete; no hardcoded strings or colours.
- [ ] Docs updated (domain-model, CONTEXT, CONSTRAINTS, build-brief, risks, modules); scope limited to this feature.
