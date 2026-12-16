# Evidence: evaluation-screen

The user sees the Evaluation of their Dilemma. Status: `accepted`. Spec: `docs/specs/evaluation-screen.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-08 when the feature was accepted. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. The screenshots are in this same folder.

## Requested verification

- Integration test: Facts of a Ventana produce a screen with Ventana class and concave Warning
- Screenshot in ES and EN

## Recorded evidence

- 2026-12-08 implementer: ./init.sh exit 0 — feature_list OK, typecheck OK, lint OK (--max-warnings=0), 35 suites / 725 tests (before 32 / 692).
- Verification 1 (integration test): src/__tests__/evaluation-screen.test.tsx scenario 1 walks Intake -> editor -> Facts (Ventana: reversibility no, lMax unbounded) -> Confirm -> /evaluation/<id> with VENTANA chip, firm explanation, concave Warning for "Emprender" before the cards, card with VENTANA/CÓNCAVO and reasons; status evaluated; back -> Intake with a row in "Evaluados" (EVALUADO + VENTANA). 13 flow tests: Canica without Warnings/Signals, by doubt (doubt templates, POR DUDA chip, firm Signals before by-doubt ones), Correct Facts (re-evaluates to Canica; "Salir" changes nothing; stack Intake -> Evaluation), unavailable (abc/0/999/draft/committed/discarded), gate -> /onboarding, EN (WINDOW/CONCAVE/BY DOUBT, user text untranslated), no % on screen, privacy/offline (console, AsyncStorage, fetch).
- Unit: src/engine/__tests__/evaluate.test.ts (5: exact keys, equal to each rule, no digits except optionId/engineVersion, frozen input, propagated errors); src/intake/__tests__/evaluation.test.ts (14: D4 priority, exhaustive mapping of codes to ES/EN keys, firm != doubt, ~90/10 and ¿Qué puedes quitar primero?, no % in the evaluation block, loadEvaluation/listEvaluated); facts.test.ts (confirm -> evaluated, evaluated reconfirmable, Engine before writing and no write if it throws, committed/discarded rejected without touching option_facts); repositories.test.ts (markEvaluated draft/evaluated -> evaluated, false on committed/discarded/nonexistent); facts-form.test.tsx updated (confirm lands on /evaluation/<id>; Q8 with inherited Drafts D9).
- Negatives (apply, watch it fail, revert; hash of git diff + status identical before/after): N1 warnings: [] -> 6 tests fail (flow + unit); N2 markEvaluated without status filter -> 1 fails (repositories; confirmFacts already rejects committed/discarded before the transaction via loadFactsForm and the dilemma_status_final trigger); N3 always firm template in Signals -> 1 fails (scenario 3); N4 by-doubt before firm -> 2 fail; N5 evaluate without skinInTheGame -> 2 fail (evaluate.test); N6 delete reasons.asymmetry.upside_unknown in en.ts -> 3 fail (catalogs + mapping) and 1 typecheck error; N7 "(85%)" in class.ventana.firm -> 1 fails (no % in the catalog); N8 evaluation/[id] outside Stack.Protected -> the gate test fails.
- Device: Android emulator (Medium_Phone_API_36.1, Expo Go, Metro --port 8082). Walkthrough: new Draft "Dejo mi empleo para emprender" -> Facts (Ventana, concave Warning, Skin in the Game by doubt) -> Evaluation ES -> back to Intake ("Evaluados" with VENTANA) -> Settings EN -> Evaluation EN -> airplane mode -> Correct Facts to Canica -> MARBLE without Warnings -> ES -> Intake with CANICA. Screenshots: docs/evidence/evaluation-screen/{es-ventana-top,es-ventana-option-card,es-intake-evaluados,en-window-top,en-window-option-card,en-marble-airplane,es-canica-airplane,es-intake-evaluados-canica}.png. iOS not verified (no macOS).
- 2026-12-08 validator (independent): ACCEPT. ./init.sh exit 0 (35 suites / 725 tests); negatives N1 (6), N2 (1), N4 (2), N7 (1) re-run and reverted with identical tree; ES/EN screenshots reviewed; pure Engine, no %, i18n ES/EN, content only on the device.

Validation note: the spec expected N2 to also make the `confirmFacts` test fail; in practice only the repository test fails, because `loadFactsForm` and the `dilemma_status_final` trigger already reject committed/discarded earlier.

## Repair after integrating `dilemma-discard` (2026-12-09)

After the merge of `origin/main` (with `dilemma-discard`), the validator returned REVISE: confirming Facts leaves the Dilemma `evaluated` and the only "Descartar Dilema" was in the Draft editor, so an evaluated Dilemma could not be discarded or deleted from the UI (F1); and the "Borrador -> Descartado" test in `src/intake/__tests__/discard.test.ts` actually tested Evaluated -> Discarded (F4).

- Change: `EvaluationScreen` adds the "Descartar Dilema" card (`GhostButton`, not coral) with an `Alert` Cancelar (`cancel`) / Descartar (`destructive`); title, buttons, action and error reuse `intake.discard.*`; the body is new (`evaluation.discardBody` ES/EN, without mentioning Drafts). On confirm: `discardDilemma(getDatabase(), systemClock, id)` and `router.dismissTo('/')`; `DilemmaNotDiscardableError` -> "unavailable" state; any other failure -> inline error. No content in errors or logs.
- Tests: `src/__tests__/dilemma-discard.test.tsx` adds 3 `renderRouter` tests (Evaluated -> Discard from `/evaluation/<id>`: leaves Evaluados, appears in Descartados, Options and `option_facts` intact, "Cancelar" does not write; stops being discardable with the screen open -> unavailable; EN). `discard.test.ts`: the case is renamed "Evaluated (after confirming Facts) -> Discarded" and checks `listEvaluated` before (`[id]`) and after (`[]`); new case "Draft (without Facts) -> Discarded" with `listDrafts`. `fetch` is never called.
- Negative: removing the `discardDilemma` call in `EvaluationScreen` -> the 3 new tests fail; reverted, file identical to the previous copy (`diff` with no output).
- `./init.sh` exit 0: feature_list OK, typecheck OK, lint OK, 37 suites / 760 tests. `node scripts/check-feature-list.mjs` OK. No emulator walkthrough for this repair (covered by `renderRouter`).
