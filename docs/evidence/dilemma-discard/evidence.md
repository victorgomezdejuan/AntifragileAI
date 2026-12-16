# Evidence: dilemma-discard

The user discards or deletes a Dilemma. Status: `accepted`. Spec: `docs/specs/dilemma-discard.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-08 when the feature was accepted. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. The screenshots are in this same folder.

## Requested verification

- State machine test: Draft/Evaluated → Discarded; Committed cannot be discarded

## Recorded evidence

- 2026-12-08 implementer: ./init.sh exit 0 (33 features; typecheck, lint, 34 suites / 723 tests; before 32 / 692).
- State machine (list verification): `npx jest src/intake/__tests__/discard.test.ts src/db/__tests__/repositories.test.ts` -> 52 tests green; describe 'Dilemma state machine: discard' covers draft->discarded, evaluated->discarded, committed (with and without Decision), discarded and nonexistent id -> DilemmaNotDiscardableError with no changes; 'Dilemma state machine: delete' covers the cascade to option/option_facts without touching other Dilemmas, and draft/evaluated/committed/nonexistent -> DilemmaNotDeletableError.
- renderRouter flow: `src/__tests__/dilemma-discard.test.tsx` 10 tests (scenarios 1, 2, 5, 6, 6 bis, 8, 9 EN, privacy console/AsyncStorage/fetch, new editor without discarding, race -> not available); `dilemma-draft.test.tsx` and `facts-form.test.tsx` still green.
- Negatives (applied, run and reverted; `git diff` identical before/after): N1 without `AND status IN (...)` in discard -> 6 failures; N2 only `'draft'` -> 2 failures (evaluated); N3 without `AND status = 'discarded'` in deleteDiscarded -> 7 failures; N4 discard without Alert -> 6 flow failures; N5 not reloading DiscardedList after deleting -> 3 failures; N6a console.log(text) in listDiscarded -> 2 privacy failures; N6b fetch in DiscardedList -> 10 failures; N7a literal 'Descartar Dilema' -> no-hardcoded-ui-strings fails; N7b without `discarded.chip` in en.ts -> catalogs and tsc TS2741 fail.
- Android smoke (Medium_Phone_API_36.1 + Expo Go, `npx expo start --android --port 8083`): own Draft 'Prueba descarte 1424…' -> card 'Descartar Dilema' -> Alert -> Intake with 'Descartados' and DESCARTADO chip -> 'Borrar' (accessible name 'Borrar Dilema descartado: …') -> Alert -> section disappears; the emulator's pre-existing Draft was not touched. EN: second own Draft -> Alert 'Discard this Dilemma?' -> 'Discarded'/DISCARDED/Delete -> 'Delete this Dilemma?' -> deleted; language restored to Español. Metro and emulator stopped. Screenshots in docs/evidence/dilemma-discard/ (6). iOS not verified (no macOS).
- Independent validation (validator, 2026-12-08): ACCEPT. ./init.sh exit 0, 34 suites/723 tests; negatives N1 (6), N3 (7), N4 (6), N5 (3) re-run and reverted with identical tree; parameterized SQL with status in WHERE (D5); committed neither discardable nor deletable (trigger dilemma_status_final + tests); no console/fetch/AsyncStorage nor content in errors; cascade of Options and Facts checked; ES/EN screenshots reviewed; iOS not verified.
