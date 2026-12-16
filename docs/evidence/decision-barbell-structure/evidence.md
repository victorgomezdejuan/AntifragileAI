# Evidence: decision-barbell-structure

The user structures their Decision as a Barbell. Status: `accepted`. Spec: `docs/specs/decision-barbell-structure.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-10 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. Emulator screenshots are in this same folder.

## Requested verification

- Component test: the section appears only with a Barbell Signal and is optional

## Recorded evidence

- 2026-12-10 implementer (session 030): ./init.sh exit 0 — feature_list OK, typecheck, lint (--max-warnings=0) and jest 77 suites / 1504 tests green.
- Focused Jest (npx jest src/decision src/__tests__/commit-barbell.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx src/components/ui src/i18n src/theme): 14 suites / 239 tests green.
- feature_list verification (the section appears only with a Barbell Signal and is optional): src/__tests__/commit-barbell.test.tsx (renderRouter, 20 tests: scenarios 1, 2, 3, 4 Canica and Ventana with dialog and long press, 5, 6, 8, 9 and shield), src/decision/__tests__/commit-barbell.test.ts (32 tests: validateBarbellInput, Canica/Ventana sealing, NULL/NULL, barbell_not_signaled, crisis, barbellSignalByOption) and src/components/ui/__tests__/BarbellBar.test.tsx (4 tests: 9:1, tokens, a11y ES/EN, copy without %).
- Spec negatives N1–N8 (jest of the 3 new suites, 56 tests; restored from a copy, and sha256 hash of git diff + untracked files 84ef58707c3cba98 identical before and after in all 8): N1 section always visible -> 3 fail; N2 Barbell mandatory -> 13; N3 sealDecision with fixed null -> 5; N4 Barbell outside commitTextsHaveCrisisSignal -> 9; N5 service without barbell_not_signaled -> 2 (scenario 7 Canica and Ventana); N6 not normalizing whitespace to NULL -> 6; N7 safe part in commit-done -> 3 (shield); N8 % in commit.barbell.chip -> 3.
- Android emulator (Medium_Phone_API_36.1 + Expo Go, Metro on port 8085, schema v3 without DatabaseVersionError, no pm clear): fictitious Dilemmas with a reversible Option, no Ruin, bounded medium L_max and bounded Upside (Canica). EN and ES: status quo without section -> Option with Signal shows the section (amber chip, 9:1 bar, legend that wraps in ES) -> a single part gives barbell_incomplete -> both -> Decision committed with the bar and without the user's text. Screenshots docs/evidence/decision-barbell-structure/{en,es}-0{1-hidden,2-section,3-error,4-done}.png. Metro, emulator and adb server stopped at the end; app language set back to 'Idioma del sistema'. iOS not verified.
- No migration (v3), no new store, no network or LLM; Engine and ENGINE_VERSION untouched; no existing test modified. Control-character scan over the 24 changed files: 0.
- 2026-12-10 validator (independent): accept — ./init.sh exit 0 (77 suites / 1504 tests); negatives N1, N3, N4 and N7 re-run (3/5/9/3 failures, matching what was recorded) and reverted with identical tree hash; product rules clean (no %, anti-hindsight shield, crisis in the Barbell parts, Clock, privacy); no migration (v3) nor new store; 8 distinct screenshots spot-checked, emulator not re-run; D1 and D5 for human review in the PR.
