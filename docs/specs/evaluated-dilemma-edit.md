# Feature Implementation Spec: The text and Options of an evaluated Dilemma can be edited

## Source Feature

- `id`: evaluated-dilemma-edit
- `area`: intake
- `depends_on`: evaluation-screen (`accepted`), facts-manual-form (`accepted`)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (notes: phase 3, closes open item D9 of `evaluation-screen`)

## Goal

From the Evaluation (`/evaluation/[id]`) the user can open the existing Dilemma editor on an `evaluated` Dilemma and change its text, archetype or user Options. Saving a real change moves the Dilemma back to `draft` and clears `facts_confirmed_at` in **one** guarded transaction that also updates kept Options in place, deletes removed Options (their `option_facts` cascade) and inserts new ones. The user then lands in the Facts form, where answers of kept Options are prefilled and must be confirmed again (confirming re-evaluates, as today). This closes the `PROGRESS.md` obligation "Editing the text or Options of an evaluated Dilemma (D9 of `evaluation-screen`)".

## Non-Goals

- No in-place re-evaluation on save (D1): the Facts are never re-confirmed implicitly.
- No editing of `committed` or `discarded` Dilemmas; no change to sealing triggers; **no migration** (schema stays v5).
- No hiding/editing of the status quo Option; no change to the Facts form, `confirmFacts`, prefill or explanations logic.
- No new LLM call path, no new beta event, no new local store.
- No change to how a plain Draft is saved (`saveDraft` keeps its `draft`-only contract and tests).

## Job Story

When I look at the Evaluation and realise my Dilemma was badly worded or is missing an Option,
I want to fix the text or the Options without starting over,
so I can get an Evaluation of the dilemma I actually face, keeping the Facts I already answered for the Options I keep.

## Users And Permissions

- Single local user. Only `evaluated` Dilemmas gain the entry (and `draft` ones keep theirs); `committed`/`discarded` stay non-editable.

## Decisions

- **D1 — Back to Draft, not re-evaluate (planner, following the feature's `user_visible_behavior`)**: saving an edit moves `evaluated -> draft` and clears `facts_confirmed_at`. Re-evaluating in the same transaction would require evaluating Facts the user has not confirmed for the new text/Options (and new Options have no Facts at all), contradicting CONSTRAINTS "the Engine must only receive Facts confirmed for the current text and Options". `docs/domain-model.md` already states "Editing the text or Facts of an Evaluated Dilemma returns it to Draft".
- **D2 — New guarded repository method** `dilemmaRepository.returnEvaluatedToDraft(id, { text, archetype }): Promise<boolean>`: `UPDATE dilemma SET text = ?, archetype = ?, status = 'draft', facts_confirmed_at = NULL, updated_at = ? WHERE id = ? AND status = 'evaluated'` (`updated_at` from the Clock). `updateDraftContent` stays `draft`-only and unchanged.
- **D3 — New service** `editEvaluatedDilemma(db, clock, id, input: DraftInput): Promise<void>` in `src/intake/drafts.ts`: same validation as `saveDraft` (`assertValid` with the stored status quo label, `unknown_option` for foreign/repeated ids), then `withTransaction`: `returnEvaluatedToDraft` **first** (false → throw `DraftNotEditableError`, ROLLBACK, nothing written), then the same Option writes as `saveDraft`. Refactor: extract the in-transaction Option writes of `saveDraft` into a private helper `writeUserOptions(optionsRepo, id, draft, keptIds)` used by both; `saveDraft`'s behaviour and errors do not change.
- **D4 — Loading**: new `loadEditableDilemma(db, id): Promise<LoadedDraft | null>` (status `draft` or `evaluated`, else `null`). `loadDraft` stays `draft`-only (used by `prefill.ts` and `seedUserData`, which must not see evaluated Dilemmas). Export both new functions from `src/intake/index.ts`.
- **D5 — Reuse the existing editor (`DilemmaDraftEditor`, route `/dilemma/[id]`)**, no new route or screen. It loads with `loadEditableDilemma` (also in its focus effect) and keeps `mode: 'draft' | 'evaluated'` from `dilemma.status`. In `evaluated` mode: header title `intake.editEvaluated.title` (via `<Stack.Screen options={{ title }} />` from `expo-router` inside the component); a note `intake.editEvaluated.note` at the top (testID `edit-evaluated-note`); the Facts card and the Discard card are **hidden** (the Evaluation already offers "Correct Facts" and "Discard"); the rest (text, archetype chips, Options, status quo row, unsaved-changes guard, validation errors) is identical.
- **D6 — Save in `evaluated` mode**: (a) no change (`!dirty`) → no write, `goBack()` to the Evaluation; (b) validation as today; (c) crisis gate exactly like a Draft save (`crisis-signal-interruption` D2): `hasCrisisSignal([text, ...options])` runs on the edited text and Options, the edit **is saved** (on device only; the Dilemma is now a `draft` and cannot be evaluated without `confirmFacts`, which scans again) and then `router.dismissTo('/')` + `router.push('/help-resources')`; (d) otherwise after `editEvaluatedDilemma` → `router.dismissTo('/')` + `router.push({ pathname: '/facts/[id]', params: { id } })` so the user reconfirms (the Facts form's back goes to Intake, where the Dilemma is listed under Drafts with "Facts pending"). `DraftNotEditableError` (Dilemma committed/discarded/changed meanwhile) → the existing "unavailable" state; other errors → `save_failed`.
- **D7 — Evaluation entry**: `EvaluationScreen` gets a `GhostButton` "Editar Dilema" / "Edit Dilemma" (testID `evaluation-edit-dilemma`, hint `evaluation.editDilemmaHint`) in a card right before the discard card (scroll area; the footer keeps commit + Correct Facts). Disabled while discarding. Pushes `/dilemma/[id]` (numeric id only). Neutral ghost, no coral.
- **D8 — Explanations cache**: the `evaluation_explanation` row of the old confirmation is left as is; it is keyed by `facts_confirmed_at` and ignored/overwritten (`markRequested` upsert) on the next confirmation. Reconfirming after an edit is a new confirmation and may make one new explanation call, same as "Correct Facts" today. After returning to `draft`, "Request analysis" (prefill) becomes available again for blank Options (existing Draft behaviour). Accepted, recorded as a risk.
- **D9 — Replacement Dilemmas** (`replaces_decision_id`): editing keeps the link; the editor shows the existing replaces note in both modes. `dilemma_one_active_replacement` is unaffected (status stays non-discarded).

## Acceptance Scenarios

### Scenario 1: edit text and remove an Option (ES)
Given an `evaluated` Dilemma with Options A and B (both with confirmed Facts) and the status quo
When the user opens its Evaluation, taps "Editar Dilema", changes the text, removes B and taps "Guardar"
Then the Facts form of that Dilemma opens; in the DB the Dilemma is `draft` with the new text and `facts_confirmed_at = NULL`, A keeps its id and its `option_facts`, B and its `option_facts` are gone, the status quo keeps its id and Facts; Intake lists it under Drafts with Facts pending and not under Evaluated.

### Scenario 2: add an Option and reconfirm (EN)
Given an `evaluated` Dilemma
When the user edits it adding Option C, saves, answers C's questions in the Facts form (A and the status quo appear prefilled) and taps "Confirm Facts"
Then the Evaluation shows the new card for C and the Dilemma is `evaluated` again with a new `facts_confirmed_at`.

### Scenario 3: no change
Given the editor opened from an Evaluation
When the user taps Save without changing anything
Then nothing is written (status, `facts_confirmed_at`, `updated_at` unchanged) and the Evaluation is shown again.

### Scenario 4: crisis signal in the edited text
Given the editor opened from an Evaluation
When the user adds crisis text (an ES/EN local pattern) to the Dilemma text or to an Option and saves
Then the help resources screen is shown, the edit is stored on device with the Dilemma in `draft` and `facts_confirmed_at = NULL`, and `fetch` is never called.

### Scenario 5: race / not editable
Given the editor opened on an `evaluated` Dilemma that is then committed or discarded (service call in the test)
When the user saves
Then `DraftNotEditableError` → the "unavailable" state; text, Options, Facts and status unchanged (ROLLBACK).

### Scenario 6: leave without saving
Given unsaved edits in `evaluated` mode
When the user goes back and confirms "Leave"
Then the Dilemma stays `evaluated` with its Evaluation intact.

## Repository Research

### Files Inspected

- `src/intake/drafts.ts` — `saveDraft` (in-place Options, negative temporary positions, `unknown_option`), `loadDraft` (`draft` only), `DraftNotEditableError`.
- `src/db/dilemmaRepository.ts` — `updateDraftContent` (`status = 'draft'` guard, clears `facts_confirmed_at`), `markEvaluated`, `markCommitted` (requires same `facts_confirmed_at`, so a stale commit screen fails after an edit), `discard`.
- `src/db/__tests__/repositories.test.ts` — repository API key list (must gain `returnEvaluatedToDraft`), `updateDraftContent` guard tests.
- `src/intake/__tests__/drafts.test.ts` — "throws DraftNotEditableError on a evaluated Dilemma" for `saveDraft` (must stay green).
- `src/intake/components/DilemmaDraftEditor.tsx`, `app/dilemma/[id].tsx`, `app/_layout.tsx` (stack titles) — editor, crisis gate on save, Facts/Discard cards, unsaved-changes guard.
- `src/intake/components/EvaluationScreen.tsx`, `src/intake/evaluation.ts` (`loadEvaluation` returns `null` unless `evaluated`).
- `src/intake/components/FactsForm.tsx`, `src/intake/facts.ts` (`loadFactsForm` for `draft`/`evaluated`; confirm → `dismissTo('/')` + push Evaluation; prefill only on `draft`).
- `src/intake/explanations.ts`, `src/db/explanationRepository.ts` (cache keyed by `facts_confirmed_at`, upsert).
- `src/intake/prefill.ts` (uses `loadDraft`/`saveDraft`), `src/privacy/testing/seedUserData.ts`.
- `src/__tests__/dilemma-discard.test.tsx`, `src/__tests__/evaluation-screen.test.tsx`, `src/__tests__/crisis-interruption.test.tsx` — flow test patterns (seed via services, `renderRouter`, `fetchMock`, Alert spy).
- `CONSTRAINTS.md`, `docs/domain-model.md` (Dilemma lifecycle), `docs/architecture/modules.md` (intake, routes), `docs/specs/evaluation-screen.md` (D9), `docs/risks-and-open-questions.md`, `PROGRESS.md`, `src/i18n/locales/{es,en}.ts`.

### Existing Patterns To Follow

- Guard in the `WHERE` of the `UPDATE`, first statement of the transaction; error classes with code + id only.
- Options updated in place by id (Q8), removed ones deleted so Facts cascade.
- Flow tests: `renderRouter` over `./app`, seed with `createDraft` + `confirmFacts` (past fixed clock), assert DB rows directly, `fetchMock` never called.

### Current Gaps

- No writer can change text/Options of an `evaluated` Dilemma; the editor cannot load one.

## Technical Approach

1. Repository: `returnEvaluatedToDraft` (D2).
2. Service: private `writeUserOptions`, `editEvaluatedDilemma`, `loadEditableDilemma` (D3/D4); exports.
3. Editor: `evaluated` mode (D5/D6). Evaluation: entry button (D7).
4. i18n ES/EN, tests, docs.

## Expected File Changes

- `src/db/dilemmaRepository.ts` — add `returnEvaluatedToDraft`.
- `src/db/__tests__/repositories.test.ts` — key list + guard tests (`evaluated` → true with status `draft`, `facts_confirmed_at` NULL, `updated_at` from Clock, `created_at`/language unchanged; `draft`/`committed`/`discarded`/unknown id → false, nothing changed).
- `src/intake/drafts.ts`, `src/intake/index.ts` — D3/D4.
- `src/intake/__tests__/drafts.test.ts` — `editEvaluatedDilemma` tests: Scenario 1 at service level (kept Facts kept, removed Facts gone, status quo untouched), reorder + add, validation errors write nothing, `draft`/`committed`/`discarded` → `DraftNotEditableError` with nothing written, ROLLBACK when an Option write fails; `loadEditableDilemma` statuses; `saveDraft` tests unchanged.
- `src/intake/components/DilemmaDraftEditor.tsx`, `src/intake/components/EvaluationScreen.tsx` — D5–D7.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — new keys.
- `src/__tests__/evaluated-dilemma-edit.test.tsx` — create; flow test ES + EN.
- Docs (below), `feature_list.json`, `PROGRESS.md`, `docs/evidence/evaluated-dilemma-edit/`.

## Visual Design Impact

- UI: yes. Source `DESIGN.md` tokens (ghost button, `bodyMd`/`onSurfaceVariant` note, existing editor layout). No coral, no new component, no new design artifact. States: Evaluation with the edit button; editor in `evaluated` mode (title, note, no Facts/Discard cards); unavailable; errors.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update — (a) the "edit a Dilemma's text, archetype or Options only if `draft`" rule: add the second writer `editEvaluatedDilemma` → `returnEvaluatedToDraft` with `status = 'evaluated'` in the `WHERE`, which sets `status = 'draft'` and `facts_confirmed_at = NULL`, first in the same transaction as the Option writes; never `committed`/`discarded`; (b) the confirm-Facts rule's "clear `facts_confirmed_at` in every `updateDraftContent`" → also in `returnEvaluatedToDraft`; (c) the crisis rule: name the editor save (Draft and edited Evaluated) as a scan point that saves and then shows help resources.
- `docs/domain-model.md`: update the Dilemma lifecycle sentence "Editing the text or Options of an Evaluated one is not yet available" → available from the Evaluation; returns to Draft, kept Options keep their Facts (to reconfirm), removed ones lose them.
- `docs/architecture/modules.md`: update intake section (`editEvaluatedDilemma`, `loadEditableDilemma`, editor modes, new testIDs) and the `dilemma/[id]` route line (also opens `evaluated`).
- `docs/risks-and-open-questions.md`: add the decision entry (D1–D9) and the D8 risk (extra LLM calls after an edit); mark D9 of `evaluation-screen` as closed.
- `PROGRESS.md`: remove the obligation "Editing the text or Options of an evaluated Dilemma"; session entry.
- `ARCHITECTURE.md`: not needed (no layer/boundary change). `AGENTS.md`: not needed.

## Product Rules Impact

- Heuristic Engine deterministic / LLM never classifies: **applies** — no Engine change; the Engine only runs again through `confirmFacts` on user-confirmed Facts (D1). No `ENGINE_VERSION` bump.
- No Ventana without Pre-mortem/Containment/bounded L_max: applies indirectly — the gate is untouched; `markCommitted` requires `evaluated` + same `facts_confirmed_at`, so an edited Dilemma cannot be committed until reconfirmed (assert in the service test).
- Sealed Reasoning immutable: **applies** — `committed` Dilemmas are rejected by the `status = 'evaluated'` guard; sealing triggers untouched.
- No invented probabilities: n.a. (no figures in new copy).
- Dilemma content on device: **applies** — route param only the numeric id; errors carry code + id; no `console`; `fetch` not called in the flow test.
- Crisis signals interrupt: **applies** — the edited text and Options are scanned on save (D6c) and again by `confirmFacts`.
- All UI text via i18n ES/EN: **applies** — keys `evaluation.editDilemma` ("Editar Dilema" / "Edit Dilemma"), `evaluation.editDilemmaHint`, `intake.editEvaluated.title` ("Editar Dilema" / "Edit Dilemma"), `intake.editEvaluated.note` (ES: "Si guardas cambios, este Dilema vuelve a Borrador y tendrás que confirmar de nuevo sus Hechos. Las Opciones que quites pierden sus Hechos." / EN: "If you save changes, this Dilemma goes back to Draft and you'll confirm its Facts again. Options you remove lose their Facts.").

`CONSTRAINTS.md` rules touched: Draft-only editing rule (amended), confirm-Facts/`facts_confirmed_at` clearing rule (amended), in-place Options rule (respected), crisis gate rule (amended wording), commit guard `markCommitted` (respected), sealing triggers (respected), content-off-device rule, i18n/no literals, colours from `@/theme`, `Clock` injection, no nested `withTransaction`, explanation budget rule (D8, respected: one call per confirmation).

## Implementation Plan / Tasks

- [ ] `returnEvaluatedToDraft` + repository tests + API key list (comment naming this feature).
- [ ] Extract `writeUserOptions`; add `editEvaluatedDilemma`, `loadEditableDilemma`; export; service tests (incl. `markCommitted` with the old `facts_confirmed_at` returns false after an edit).
- [ ] Editor `evaluated` mode (D5/D6); Evaluation button (D7); i18n keys ES/EN.
- [ ] Flow test `src/__tests__/evaluated-dilemma-edit.test.tsx`.
- [ ] Docs, negative checks, `./init.sh`, emulator smoke, evidence, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- Targeted: `npx jest src/db src/intake src/__tests__/evaluated-dilemma-edit.test.tsx src/__tests__/dilemma-draft.test.tsx src/__tests__/evaluation-screen.test.tsx src/__tests__/facts-form.test.tsx src/__tests__/crisis-interruption.test.tsx src/__tests__/dilemma-discard.test.tsx src/__tests__/full-cycle.test.tsx`.
- Gate: `./init.sh` (feature list check, typed routes, typecheck, lint, test); starts no long-running process.
- Flow test (`renderRouter` over `./app`): ES — Scenario 1 (DB assertions on status, `facts_confirmed_at`, option ids and `option_facts`), Scenario 3 (no write), Scenario 4 (help resources, `fetchMock` not called), Scenario 6 (Alert "Leave" spy). EN — Scenario 2 end to end (edit → Facts form prefilled for kept Options → confirm → Evaluation with the new Option) and Scenario 5 (discard via service while the editor is open → unavailable).
- Emulator (Android, `npx expo start --go --android`, ES and EN): evaluate a Dilemma, edit it from the Evaluation removing one Option and adding another, reconfirm Facts, see the new Evaluation. Screenshots in `docs/evidence/evaluated-dilemma-edit/`: Evaluation with the edit button, editor in evaluated mode (note), Facts form after saving, new Evaluation, Intake Drafts row with Facts pending. iOS not verified (no macOS).

### Negative Checks

Apply, run, see fail, revert (record failing counts; `git status` clean after):

1. Drop `AND status = 'evaluated'` from `returnEvaluatedToDraft` → repository guard test (committed/draft → false) fails.
2. Remove `facts_confirmed_at = NULL` from it → repository, service and flow (Scenario 1) tests fail.
3. Remove `status = 'draft'` from it (keep `evaluated`) → service + flow tests fail (Intake still lists it under Evaluated).
4. Replace the in-place update with delete-all + re-insert of Options → the "kept Option keeps id and Facts" tests fail.
5. Skip `hasCrisisSignal` in the evaluated-mode save → Scenario 4 fails.
6. Make `saveDraft` accept `evaluated` (reuse its path) → the existing `drafts.test.ts` "DraftNotEditableError on evaluated" test fails.
7. Remove `intake.editEvaluated.note` from `en.ts` → `catalogs.test.ts` fails; hard-code the button label → `no-hardcoded-ui-strings` fails.

## Evidence To Capture

- Targeted Jest output and `./init.sh` counts; negative checks with failing counts; emulator screenshots ES/EN; validation line in `feature_list.json`, details in `docs/evidence/evaluated-dilemma-edit/evidence.md`.

## Validator Checklist

- [ ] Edit moves `evaluated -> draft` and clears `facts_confirmed_at` in the same transaction as the Option writes; guard in the `WHERE`; no migration, no trigger change.
- [ ] Kept Options keep id and Facts; removed Options' Facts deleted; status quo untouched.
- [ ] `saveDraft`/`updateDraftContent`/`loadDraft` contracts unchanged; prefill untouched.
- [ ] Crisis gate scans edited text and Options; no network.
- [ ] Editor reused (no new route); no-change save writes nothing; unavailable on race.
- [ ] Flow test ES + EN; emulator screenshots; negative checks fail as described.
- [ ] i18n ES/EN, no colour literals; CONSTRAINTS, domain model, modules, risks and PROGRESS updated; scope respected.

## Open Questions

- Q1 (non-blocking, human): should the edit be blocked when a crisis signal is detected instead of saved-then-help (current Draft behaviour, D6c)? Chosen: consistency with Draft saving.
- Q2 (non-blocking): D8 allows a new extraction + explanation call per edit cycle; if the LLM budget must be per Dilemma lifetime, a later feature must add a persistent counter.
