# Evidence: commit-confidence-no-percent

The Initial Confidence input shows "out of 100" instead of a percent sign. Status: `accepted`. Spec: `docs/specs/commit-confidence-no-percent.md`.

Verbatim copy of the `verification` list and `evidence` array from `feature_list.json`, moved here on 2026-12-21 when the feature was accepted. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. Emulator screenshots are in this same folder.

## Requested verification

- Component test in ES and EN without "%" next to the input; emulator screenshot
- ./init.sh passes

## Recorded evidence

- 2026-12-21 implementer (session 061): commit.confidence.suffix changed to 'de 100' (es.ts) / 'out of 100' (en.ts); grep "'%'" src/i18n/locales/*.ts -> no matches. CommitCanicaScreen suffix Text has testID commit-confidence-suffix and style confidenceSuffix (labelLg mono, onSurface, flexShrink 1). No change to parseConfidence, validation, storage, label, hint or a11y.
- Tests: commit-canica scenario 1 (ES) asserts suffix 'de 100' and no '%' text; scenario 9 EN asserts 'out of 100', no '%' before and after sealing and initial_confidence = 70 in the DB; commit-ventana scenario 9 asserts 'de 100' + [] then, after applyLanguagePreference('en'), 'out of 100' + []; commit-barbell, commit-experiment, commit-ruin-block ['%'] -> [] (strengthened). Scenario 5 (confidence_missing/invalid) covered by existing tests, green.
- npx jest src/__tests__/commit-{canica,ventana,barbell,experiment,ruin-block}.test.tsx -> 5 suites / 79 tests passed.
- Negative checks (each applied, run on the 5 suites, reverted; git diff md5 identical before/after): N1 es suffix '%' -> 5 failed (canica s1, ventana s9, barbell s9, experiment s1, ruin-block es s1); N2 en suffix '%' -> 3 failed (canica s9 EN, ventana s9, ruin-block en s1); N3 es 'de 100 %' -> 5 failed (same as N1); N4 suffix Text removed -> 3 failed (canica s1, canica s9 EN, ventana s9).
- ./init.sh exit 0: feature list OK, typed routes, typecheck, lint clean, 132 suites / 2728 tests passed (same counts as baseline: assertions added to existing tests, no new test cases).
- Device smoke: Android emulator Medium_Phone_API_36.1 + Expo Go (npx expo start --go --android), existing evaluated Ventana 'Dejo mi trabajo para emprender' -> Comprometer Ventana -> Option chosen -> typed 70: Confidence card shows '70 de 100' (docs/evidence/commit-confidence-no-percent/commit-ventana-es.png); Settings -> English -> same flow shows '70 out of 100' (commit-ventana-en.png); uiautomator dump of each screen has no text containing '%'; suffix not truncated at 1080 px width. Canica commit not walked on device (no evaluated Canica in the emulator data; same component, covered by commit-canica tests). iOS not verified. Metro and emulator stopped; Expo Go left in English with the Ventana still evaluated (not committed).
- Docs: CONSTRAINTS.md new MUST/MUST NOT rule (suffix 'de 100'/'out of 100', no '%' on /commit/[id]); DESIGN.md mono example 'CONFIDENCE 85 OUT OF 100'; docs/architecture/modules.md commit screen description; PROGRESS.md open item closed and session 061 entry (session 056 archived to docs/progress/sessions-056.md).
- 2026-12-21 validator (independiente): accept. Re-ran focused jest (5 suites / 79 tests), catalog grep (no '%' value), negatives N2 and N3 (3 and 5 failed) and restored (git diff md5 identical), ./init.sh exit 0 (132 suites / 2728 tests, feature list, typed routes, typecheck, lint clean); reviewed both ES/EN screenshots ('70 de 100' / '70 out of 100', no '%', not truncated). Minimal code change (testID + confidenceSuffix style), no validation/storage/a11y change, four guard tests strengthened ['%'] -> [], CONSTRAINTS.md rule added. Not re-run: emulator, N1, N4. Canica path not walked on device (same component, covered by tests); iOS not verified. D1-D4 for human review in the PR.
