# Evidence: evaluated-dilemma-edit

Spec: `docs/specs/evaluated-dilemma-edit.md` (D1–D9). Implementer session 049, 2026-12-17. Status: `accepted` (independently validated 2026-12-17).

## What was implemented

- `dilemmaRepository.returnEvaluatedToDraft(id, { text, archetype })`: single guarded `UPDATE ... SET text, archetype, status = 'draft', facts_confirmed_at = NULL, updated_at (Clock) WHERE id = ? AND status = 'evaluated'` (D2). `updateDraftContent` unchanged.
- `src/intake/drafts.ts`: private `validateAgainst` + `writeUserOptions` extracted from `saveDraft` (behaviour and errors unchanged); new `editEvaluatedDilemma` (guard first in the transaction, then the same in-place Option writes; `DraftNotEditableError` if not `evaluated`; never re-evaluates) and `loadEditableDilemma` (`draft`/`evaluated`); `loadDraft` still `draft`-only (D3/D4). Exported from `src/intake/index.ts`.
- `DilemmaDraftEditor`: loads with `loadEditableDilemma`; `evaluated` mode with the header title `intake.editEvaluated.title`, note `intake.editEvaluated.note` (`edit-evaluated-note`), no Facts or Discard cards; save without changes → back, nothing written; crisis → saved then `/help-resources`; otherwise `editEvaluatedDilemma` → `dismissTo('/')` + `push('/facts/[id]')`; `DraftNotEditableError` → unavailable (D5/D6).
- `EvaluationScreen`: "Editar Dilema" / "Edit Dilemma" `GhostButton` (`evaluation-edit-dilemma`, hint `evaluation.editDilemmaHint`) in a card before the discard card, disabled while discarding, pushes `/dilemma/[id]` (D7).
- i18n ES/EN: `intake.editEvaluated.{title,note}`, `evaluation.{editDilemma,editDilemmaHint}`.
- No migration (schema v5), no trigger change, no new route, no new LLM path or beta event.

## Tests added

- `src/db/__tests__/repositories.test.ts`: API key list gains `returnEvaluatedToDraft`; `evaluated` → true (status `draft`, `facts_confirmed_at` NULL, `updated_at` from Clock, `created_at`/language unchanged); `draft`/`committed`/`discarded` → false with nothing changed; unknown id → false.
- `src/intake/__tests__/drafts.test.ts`: `editEvaluatedDilemma` — Scenario 1 at service level (A keeps id and `option_facts`, B and its Facts deleted, status quo and its Facts untouched, listed as Draft with Facts pending, not Evaluated); reorder + add; stale `markCommitted(id, oldFactsConfirmedAt)` returns false after the edit; validation errors (`text_required`, `duplicate_option`, `unknown_option` repeated/foreign) write nothing; `draft`/`committed`/`discarded` and discarded-meanwhile → `DraftNotEditableError` with nothing written; ROLLBACK when an Option `INSERT` fails (status stays `evaluated`). `loadEditableDilemma` statuses. Existing `saveDraft` tests unchanged and green.
- `src/__tests__/evaluated-dilemma-edit.test.tsx` (`renderRouter` over `./app`, `fetch` asserted never called in `afterEach`): ES Scenario 1 (button + hint, title, note, no Facts/Discard cards, DB rows, Facts form prefilled, Intake Drafts row without "facts confirmed" chip and no Evaluated row), Scenario 3 (no change → Evaluation, DB snapshot identical), Scenario 4 (crisis in text → help resources, stored as `draft` with `facts_confirmed_at` NULL), Scenario 6 (Alert "Salir" → Evaluation, DB snapshot identical). EN Scenario 2 end to end (add Option → Facts form with A and status quo prefilled and C empty → Confirm Facts → Evaluation card for C, `evaluated` with a newer `facts_confirmed_at`), Scenario 4 variant (crisis only in an Option), Scenario 5 (discarded via service while the editor is open → unavailable, snapshot identical).

## Verification run

- `npx jest src/db src/intake src/__tests__/evaluated-dilemma-edit.test.tsx src/__tests__/dilemma-draft.test.tsx src/__tests__/evaluation-screen.test.tsx src/__tests__/facts-form.test.tsx src/__tests__/crisis-interruption.test.tsx src/__tests__/dilemma-discard.test.tsx src/__tests__/full-cycle.test.tsx src/i18n` → 25 suites / 495 tests passed.
- `npm run lint` → clean (`--max-warnings=0`); `npx tsc --noEmit` → clean.
- `./init.sh` → exit 0 (feature list check, typed routes, typecheck, lint, 114 suites / 2068 tests).

## Negative checks (applied, run, seen failing, reverted)

File hashes were checked before/after and `git diff --stat` was identical to the pre-check state.

| # | Breakage | Result |
| --- | --- | --- |
| N1 | Drop `AND status = 'evaluated'` from `returnEvaluatedToDraft` | `repositories.test.ts`: 3 failed |
| N2 | Remove `facts_confirmed_at = NULL` from it | repositories + drafts + flow: 5 failed |
| N3 | Remove `status = 'draft'` from it | drafts + flow: 5 failed |
| N4 | Delete-all + re-insert Options instead of in place | drafts + flow: 5 failed (kept-id/Facts tests) |
| N5 | Skip `hasCrisisSignal` in evaluated-mode save | flow: 2 failed (both Scenario 4 tests) |
| N6 | Make `saveDraft` accept `evaluated` (`loadEditableDilemma` + `returnEvaluatedToDraft` fallback) | `drafts.test.ts`: 1 failed (existing "DraftNotEditableError on a evaluated Dilemma") |
| N7a | Remove `intake.editEvaluated.note` from `en.ts` | `src/i18n` catalogs: 1 failed; `tsc` also fails (TS2741) |
| N7b | Hard-code `label="Edit Dilemma"` in `EvaluationScreen` | `no-hardcoded-ui-strings.test.ts`: 1 failed |

## Emulator smoke (Android, Expo Go)

Android emulator `Medium_Phone_API_36.1` + Expo Go, `npx expo start --go --port 8095` (port 8081 was taken by another process, not touched); Expo Go data cleared first (`pm clear host.exp.exponent`). Driven with `adb` + `uiautomator`. Metro and the emulator were stopped afterwards.

1. ES: disclaimer accepted, Draft "Dejo mi trabajo para emprender" with Options "Emprender" and "Pedir excedencia", all Facts "No lo sé" → Evaluation. `01-es-evaluation-edit-button.png`: "Editar Dilema" ghost card above "Descartar Dilema".
2. `02-es-editor-evaluated-mode.png`: title "Editar Dilema", the note, text/archetype/Options/status quo, no Facts or Discard cards.
3. Removed "Pedir excedencia", added "Trabajar a media jornada", "Guardar borrador" → Facts form (`03-es-facts-after-save.png`); "Emprender" answers prefilled (`No lo sé` checked), progress 22/30 (Emprender + status quo prefilled, new Option empty).
4. Back → Intake (`04-es-intake-draft-facts-pending.png`): Drafts row "2 Opciones + statu quo" without the facts-confirmed chip, no Evaluated section.
5. Language switched to English in Settings; Draft → "Complete Facts" → new Option answered → "Confirm Facts" → new Evaluation (`05-en-new-evaluation.png`): Warnings for "Emprender" and "Trabajar a media jornada", none for the removed Option.
6. `06-en-evaluation-edit-button.png` (EN button), `07-en-editor-evaluated-mode.png` (title "Edit Dilemma", EN note); back without changes returned to the Evaluation without a dialog.
7. `08-en-intake-evaluated-again.png`: Drafts empty, Dilemma under Evaluated with `EVALUATED`.

Not verified on device: crisis path, race/unavailable, the leave dialog (covered by the flow test). iOS not verified (no macOS). The emulator's Expo Go is left with one Evaluated EN Dilemma and the language set to English.

## Deviations from the spec

- None in behaviour. The save button keeps its existing label ("Guardar borrador" / "Save draft") in `evaluated` mode (spec D5 says the rest of the editor is identical; Scenario 1's "Guardar" is shorthand).
- The ROLLBACK test simulates an Option write failure with a wrapping `SqlDatabase` that rejects `INSERT INTO option` (no production hook added).

## Requested verification

- Editing moves evaluated -> draft (or reevaluates in the same transaction) and clears facts_confirmed_at; Facts of removed Options are deleted
- The crisis gate scans the edited text
- Flow test in ES and EN; emulator check
- ./init.sh passes

## Recorded evidence

- 2026-12-17 implementer (session 049): returnEvaluatedToDraft (guarded UPDATE, status = 'evaluated' in the WHERE, sets draft + facts_confirmed_at NULL) + editEvaluatedDilemma (guard first, shared in-place writeUserOptions with saveDraft, never re-evaluates) + loadEditableDilemma; editor evaluated mode (title, note, no Facts/Discard cards, no-change save writes nothing, crisis saved then help resources, save -> Facts form) and 'Editar Dilema'/'Edit Dilemma' ghost button on the Evaluation; ES/EN keys. No migration (v5), no trigger change.
- Targeted jest (src/db, src/intake, src/i18n, evaluated-dilemma-edit, dilemma-draft, evaluation-screen, facts-form, crisis-interruption, dilemma-discard, full-cycle): 25 suites / 495 tests passed; lint and tsc clean; ./init.sh exit 0 (114 suites / 2068 tests).
- Flow test src/__tests__/evaluated-dilemma-edit.test.tsx: ES scenarios 1, 3, 4, 6 and EN scenarios 2, 4 (crisis in an Option), 5; fetch never called.
- Negatives (applied, failed, reverted, tree unchanged): N1 no evaluated guard 3 fail; N2 no facts_confirmed_at NULL 5 fail; N3 no status draft 5 fail; N4 delete-all + reinsert 5 fail; N5 no crisis scan 2 fail; N6 saveDraft accepts evaluated 1 fail (existing test); N7a missing en note 1 fail + tsc; N7b hard-coded label 1 fail.
- Android emulator (Expo Go) smoke ES/EN: evaluate, edit from the Evaluation (remove one Option, add another), Facts form prefilled, Intake Drafts row with Facts pending, reconfirm in EN, new Evaluation, back to Evaluated; 8 screenshots. iOS not verified. Details in docs/evidence/evaluated-dilemma-edit/evidence.md.
- 2026-12-17 validator (independiente): accept — ./init.sh exit 0 (114 suites / 2068 tests); negatives N1 (no evaluated guard in returnEvaluatedToDraft, 3 fail), N4 (delete-all + re-insert Options, 5 fail), N5 (no crisis scan in evaluated-mode save, 2 fail) re-applied and reverted with byte-identical diff; N2/N3/N6/N7 recorded by the implementer. Screenshots reviewed (real device captures matching the spec); repository guard, single transaction, shared writeUserOptions, saveDraft/loadDraft contracts unchanged; no Engine change, sealed data untouched, no network, only numeric ids in routes, ES/EN keys; CONSTRAINTS.md amendments and docs consistent. Emulator and iOS not rerun. Q1 (crisis: block vs save-then-help) and Q2/D8 (lifetime LLM budget) flagged for human review in the PR.
