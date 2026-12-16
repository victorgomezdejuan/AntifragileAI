# Evidence: engine-reversibility-rule

The Engine classifies a Dilemma as Ventana or Canica. Status: `accepted`. Spec: `docs/specs/engine-reversibility-rule.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-02 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file.

## Requested verification

- Unit test table with all the cases of rule 1 of docs/domain-model.md, including the doubt case → Ventana

## Recorded evidence

- 2026-11-23 implementer. src/engine/ created: facts.ts (DilemmaFacts, OptionFacts, REVERSIBILITY_VALUES/LEVEL_VALUES/RUIN_DOMAIN_VALUES), errors.ts (EngineInputError: facts_not_confirmed, no_options, duplicate_option, invalid_fact_value), version.ts (ENGINE_VERSION = '0.1.0'), reversibility.ts (classifyOptionReversibility, classifyReversibility), index.ts. No new dependencies; no changes in app/, src/db/, src/i18n/ or package.json.
- npx jest src/engine -> 3 suites / 84 tests passed: reversibility.test.ts (hand-written literal 48-row table [reversibility, ruinRisk, reversalCost, class, reasons, byDoubt], including 'partial with no cost -> ventana by doubt'; looped properties over the 48 combinations: canica iff predicate, reasons non-empty/no duplicates/canonical order, byDoubt => ventana, monotonicity; Dilemma scenarios 1-3, status quo Ventana, Option order; negatives of scenario 4 + invalid ruinDomains, optionId 0/1.5/-2/'1'; determinism with deepFreeze and variation of fields R2-R6/texts/ruinDomains), purity.test.ts, facts.test.ts (mutual assignability with ReversibilityClass from @/db/records, constants, semver).
- ./init.sh -> exit 0: typecheck 0 errors, lint 0 problems (--max-warnings=0), jest 22 suites / 275 tests passed (before 19 / 191; the previous 191 green).
- Guard negative (reverted, identical sha256): adding "import { Platform } from 'react-native';" and Date.now() to src/engine/reversibility.ts -> purity.test.ts fails 2 tests citing 'src\engine\reversibility.ts: react-native' and 'src\engine\reversibility.ts:166: Date'; after reverting 4/4 green.
- Docs: ARCHITECTURE.md (src/engine/ section), CONSTRAINTS.md (3 rules: purity, bump ENGINE_VERSION, null never by default), docs/domain-model.md (rule 1 made concrete: Canica only with positive facts, unknown -> Ventana, aggregation, codes and keys), docs/risks-and-open-questions.md (Decided: R1 thresholds/doubt/aggregation; Engine thresholds stays open only for Barbell). E2E/emulator: not applicable (no UI).
- 2026-11-23 validator (independent): accept. ./init.sh exit 0 (22 suites / 275 tests), npx jest src/engine 3/84. Purity negatives (react-native import, Date.now()) fail purity.test.ts; logic negatives (partial+high -> canica: 5 fails; ruinRisk ignored: 34 fails) fail the hand-written 48-row table/properties; all reverted, tree sha256 identical. No changes in app/, src/db/, src/i18n/, package.json; docs coherent with code. Non-blocking: text-based purity guard; duplicate ruinDomains accepted (informative only).
