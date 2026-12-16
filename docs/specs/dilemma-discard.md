# Feature Implementation Spec: The user discards or deletes a Dilemma

## Source Feature

- `id`: dilemma-discard
- `area`: intake
- `depends_on`: [`dilemma-draft-capture`] (`accepted`; HEAD 9f394d2)
- `status`: not_started (at planning time, 2026-12-08; GitHub issue #11, branch `feature/dilemma-discard`, own worktree)
- `source`: `feature_list.json` (verification: "State machine test: Draft/Evaluated → Discarded; Committed cannot be discarded")

## Goal

The user can **discard** a Dilemma that is in Draft (`draft`) or Evaluated (`evaluated`): it moves to the terminal state `discarded`, leaves the Drafts list and can no longer be edited. Afterwards they can **delete** it: it is removed from `antifragile.db` together with its Options and Facts and disappears from Intake. A Committed Dilemma (`committed`) can never be discarded or deleted this way. Everything is local and offline.

## Decisions (non-interactive session: the recommended option is taken and the reason is recorded)

The implementer must also record each decision in `docs/risks-and-open-questions.md`, section "Decided", with the format of the existing entries (`dilemma-discard`, date, "planner decision in a non-interactive session following the recommended option").

- **D1 — No migration**: schema v1 already allows `status = 'discarded'` (CHECK) and the `dilemma_status_final` trigger makes `committed` and `discarded` terminal; the `ON DELETE CASCADE` FKs (`option`, `option_facts`, `decision`) and `PRAGMA foreign_keys = ON` cover the deletion. **Reason**: do not touch `src/db/migrations.ts` (a file shared with parallel features) or the version number. Discarded: a `discarded_at` column (nothing asks for it; `updated_at` is enough for ordering).
- **D2 — Two steps, as `docs/domain-model.md` says** ("`Discarded` (terminal, deletable)"): discarding does not delete; deleting is only offered for `discarded` Dilemmas. There is no "restore" (the trigger prevents it and the domain defines it as terminal). **Reason**: fidelity to the state machine and to the feature's verification. Discarded: deleting directly from the Draft (skips the state) and a restorable "trash" (contradicts the domain).
- **D3 — Where to discard**: in the editor of an existing Draft (`/dilemma/[id]`), a card at the end of the form with `GhostButton` "Descartar Dilema" and an `Alert` confirmation ("Cancelar" / "Descartar", `destructive` style). If there are unsaved changes, the dialog body warns that they are lost and, after discarding, it leaves without the "¿Salir sin guardar?" dialog. `evaluated` Dilemmas do not have a screen yet (`evaluation-screen` creates it): the **service** accepts them and it is tested; the UI entry point for `evaluated` remains an obligation of `evaluation-screen` (record it in `PROGRESS.md`).
- **D4 — Where to delete**: Intake adds, below "Borradores", a "Descartados" section (new component `DiscardedList`) that **only renders if there is at least one**; each row shows the text (2 lines), a neutral chip `DESCARTADO` and a `GhostButton` "Borrar" with `Alert` confirmation ("Cancelar" / "Borrar", `destructive`). The row does not navigate (a discarded one is not editable). After deleting, the list reloads: the Dilemma disappears from Intake. **Reason**: it is the only place in the app where non-committed Dilemmas live; it creates no new routes and does not touch `DraftList` (fewer conflicts with `evaluation-screen`, which will extend the Intake list). Discarded: a separate "Discarded" screen/route (more surface, another protected route).
- **D5 — Write rules in the `WHERE` clause** (same as `updateDraftContent`): discard = `UPDATE dilemma SET status = 'discarded', updated_at = ? WHERE id = ? AND status IN ('draft', 'evaluated')`; delete = `DELETE FROM dilemma WHERE id = ? AND status = 'discarded'`. If no row changes, the service throws an error with code and id and touches nothing. Each operation is a single statement (atomic, cascade included): **no `withTransaction`** (avoids the open risk of concurrent transactions). `facts_confirmed_at` is not touched.
- **D6 — Errors**: `DilemmaNotDiscardableError` (`code = 'dilemma_not_discardable'`, `dilemmaId`) and `DilemmaNotDeletableError` (`code = 'dilemma_not_deletable'`, `dilemmaId`) in `src/intake/errors.ts`; without content. Discarding one that is already `discarded`, `committed` or nonexistent throws the first; deleting one that is not `discarded` or nonexistent, the second.
- **D7 — No coral**: the buttons are neutral `GhostButton`s; the destructive emphasis comes from the native `Alert`. **Reason**: `CONSTRAINTS.md` reserves coral; although it allows "irreversible actions", there is no destructive primitive in `src/components/ui` and creating one exceeds the scope.
- **D8 — Accessibility of the "Borrar" button**: several rows would have the same accessible name; an **optional** `accessibilityLabel` prop is added to `GhostButton` (compatible change) and each row uses `intake.discarded.deleteLabel` ("Borrar Dilema descartado: {{preview}}").

## Non-Goals

- Evaluation screen or any UI for `evaluated` Dilemmas (`evaluation-screen`); moving to `evaluated`.
- Deleting Decisions or `committed` Dilemmas (future feature; the "Deleting a Decision…" risk stays open); deleting all data (`delete-all-data`).
- Restoring a discarded one, trash, undo, multiple deletion, new migrations, changes in `src/engine/`.

## Job Story

When a Dilemma I raised no longer matters to me or I resolved it another way,
I want to discard it and, if I want, delete it from my device,
so that Intake only shows what I am still thinking about and no trace remains of what I do not want to keep.

## Users And Permissions

- User with the disclaimer accepted: discards their Drafts (UI) and Evaluated ones (service); deletes only discarded ones. Without the disclaimer accepted they do not reach Intake (existing gate).

## Acceptance Scenarios

1. **Discard a Draft (state machine)**: Given a saved Draft. When in its editor they press "Descartar Dilema" and confirm "Descartar". Then they return to Intake; the Dilemma is not in "Borradores" and appears in "Descartados" with chip `DESCARTADO`; in the database `status = 'discarded'`, `updated_at` from the Clock, text, Options and `option_facts` intact.
2. **Cancel**: When they press "Descartar Dilema" and choose "Cancelar". Then they stay in the editor and the database does not change.
3. **Evaluated → Discarded** (service): Given a seeded `evaluated` Dilemma. When `discardDilemma`. Then it moves to `discarded`.
4. **Committed cannot be discarded**: Given a `committed` Dilemma (with or without a seeded Decision). When `discardDilemma`. Then `DilemmaNotDiscardableError` and state, text, Options and Decision unchanged. Same for a `discarded` one (it is not re-discarded) and a nonexistent id.
5. **Discard with unsaved changes**: Given the editor with modified, unsaved text. When they discard and confirm. Then a single `Alert` (the discard one; never "¿Salir sin guardar?"), they return to Intake and the unsaved text is not persisted.
6. **Delete a discarded one**: Given a discarded one with confirmed Facts. When in Intake they press "Borrar" on its row and confirm "Borrar". Then the row disappears and, if it was the only one, the "Descartados" section is no longer shown; in the database 0 rows of that Dilemma in `dilemma`, `option` and `option_facts`; other Dilemmas stay intact. "Cancelar" deletes nothing.
7. **Only discarded ones are deleted**: `deleteDiscardedDilemma` on `draft`, `evaluated`, `committed` or nonexistent → `DilemmaNotDeletableError` without deleting anything.
8. **Not editable after discarding**: `/dilemma/<id>` and `/facts/<id>` of a discarded one show the "unavailable" state (existing behavior; checked in the flow).
9. **Bilingual and privacy**: in EN all new texts appear in English and the Dilemma text is not translated; throughout the flow `fetch` is not called and no `console.*` or error message contains Dilemma or Option text.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Dilemma "can … be discarded"), `docs/domain-model.md` (Dilemma states, "Deletion" edge cases), `docs/risks-and-open-questions.md` (Q6 "Intake only lists Drafts… `dilemma-discard` will extend it"), `docs/architecture/modules.md` (intake), `DESIGN.md` (coral), `docs/specs/facts-manual-form.md`, `.claude/skills/feature-spec/references/spec-template.md`. Stitch mockups: none shows discarding/deleting (grep).
- `src/db/migrations.ts` (`status` CHECK, `dilemma_status_final`, cascades, `option_facts_sealed_*` only on `committed`), `src/db/dilemmaRepository.ts` (`delete` without a state filter, `listByStatus`), `src/db/connection.ts` (`foreign_keys = ON`), `src/db/records.ts`, `src/db/transaction.ts`.
- `src/intake/drafts.ts`, `errors.ts`, `index.ts`, `components/DilemmaDraftEditor.tsx` (`usePreventRemove`, `leaving`/`disablePrevention`, `unavailable` state), `components/DraftList.tsx` (`useFocusEffect`), `src/components/ui/GhostButton.tsx`, `app/(tabs)/index.tsx`, `app/dilemma/[id].tsx`, `src/i18n/locales/es.ts` (`intake` block).
- Tests: `src/__tests__/dilemma-draft.test.tsx` (scenario 8 spied `Alert`, scenario 9 discarded not editable), `src/db/__tests__/repositories.test.ts` (l. 222: exact list of `repos.dilemmas` functions), `sealed-immutability.test.ts` (l. 63–78), `src/intake/__tests__/drafts.test.ts` (`console.*` privacy).

### Existing Patterns To Follow

- React-free service `(db, clock, …)` with code + id errors; repository with the state in the `WHERE` and a `boolean` return based on `changes`; components in `src/intake/components/` with `getDatabase()` + `systemClock` and reload with `useFocusEffect`; silent loading errors (not logged).
- Flow tests: `renderRouter('./app', { initialUrl: '/' })`, `saveDisclaimerAcceptance(0)`, `resetDatabaseForTests()`, seed with `createDraft`/`confirmFacts`/`createDilemmaRepository(...).create({ status })`, `jest.spyOn(Alert, 'alert')` and press `buttons[i].onPress`, spies restored one by one.

### Current Gaps

- There is no service or UI to discard or delete; `listDrafts` already excludes discarded ones; `repos.dilemmas.delete` deletes any state (not used from the UI and not touched).

## Technical Approach

1. **Repository** (`dilemmaRepository.ts`): `discard(id): Promise<boolean>` and `deleteDiscarded(id): Promise<boolean>` with the D5 statements (`?` parameters, `updated_at` from `clock.now().getTime()`).
2. **Service** `src/intake/discard.ts` (no React): `discardDilemma(db, clock, id)` (throws `DilemmaNotDiscardableError` if `false`), `deleteDiscardedDilemma(db, clock, id)` (throws `DilemmaNotDeletableError` if `false`), `listDiscarded(db): Promise<DiscardedSummary[]>` (`{ id, text, updatedAt }`, via `listByStatus('discarded')`, `updated_at` desc). Re-export in `src/intake/index.ts`.
3. **Editor**: if `!isNew`, final card (`testID="draft-discard"`) with `GhostButton` "Descartar Dilema" (`testID="discard-dilemma"`, disabled while saving or discarding). On confirm: `discardDilemma`; if it goes well, `setLeaving(true)`, `disablePrevention()`, `goBack()`; `DilemmaNotDiscardableError` → `setStatus('unavailable')`; other error → message `intake.discard.failed` in the footer's error area.
4. **Intake**: `DiscardedList` (`testID="discarded-list"`, rows `discarded-row-<id>`, button `discarded-delete-<id>`) rendered in `app/(tabs)/index.tsx` after `DraftList`; returns `null` while loading or with no discarded ones. After deleting, it reloads; error → text `intake.discarded.failed` with `accessibilityRole="alert"`. Row styles equal to `DraftList` with `@/theme` tokens.
5. **`GhostButton`**: optional `accessibilityLabel` prop (D8).

## Expected File Changes

- `src/db/dilemmaRepository.ts` — modify (`discard`, `deleteDiscarded`).
- `src/intake/discard.ts` — create; `src/intake/errors.ts`, `src/intake/index.ts` — modify.
- `src/intake/components/DiscardedList.tsx` — create; `src/intake/components/DilemmaDraftEditor.tsx` — modify; `src/components/ui/GhostButton.tsx` — modify (optional prop).
- `app/(tabs)/index.tsx` — modify (one line + import).
- `src/i18n/locales/es.ts`, `en.ts` — modify: **a single contiguous block** at the end of `intake` (after `factsConfirmedChip`).
- Tests: `src/intake/__tests__/discard.test.ts` (create), `src/__tests__/dilemma-discard.test.tsx` (create), `src/db/__tests__/repositories.test.ts` (add `discard`/`deleteDiscarded` to the exact list at l. 222 and repository tests).
- Docs: see "Durable Documentation Impact". Do **not** touch `src/db/migrations.ts`, `DraftList.tsx`, `src/engine/`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (Card, ghost button, neutral chip, 44 pt, no coral; D7). No specific mockup; no new artifact needed.
- States: editor with the "Descartar Dilema" card; discard and delete dialogs; Intake with and without the "Descartados" section; delete/discard error.

## i18n Impact (ES / EN, `intake` block)

- `discard.action`: "Descartar Dilema" / "Discard Dilemma"
- `discard.confirmTitle`: "¿Descartar este Dilema?" / "Discard this Dilemma?"
- `discard.confirmBody`: "Dejará de estar entre tus Borradores y no podrás volver a editarlo. Los cambios sin guardar se perderán. Después podrás borrarlo desde Intake." / "It will leave your Drafts and you won't be able to edit it again. Unsaved changes will be lost. You can delete it later from Intake."
- `discard.cancel`: "Cancelar" / "Cancel"; `discard.confirm`: "Descartar" / "Discard"
- `discard.failed`: "No se pudo descartar el Dilema. Inténtalo de nuevo." / "The Dilemma could not be discarded. Try again."
- `discarded.label`: "Descartados" / "Discarded"; `discarded.chip`: "DESCARTADO" / "DISCARDED"
- `discarded.delete`: "Borrar" / "Delete"; `discarded.deleteLabel`: "Borrar Dilema descartado: {{preview}}" / "Delete discarded Dilemma: {{preview}}"
- `discarded.confirmTitle`: "¿Borrar este Dilema?" / "Delete this Dilemma?"
- `discarded.confirmBody`: "Se borrará de este dispositivo con sus Opciones y Hechos. No se puede deshacer." / "It will be deleted from this device with its Options and Facts. This cannot be undone."
- `discarded.failed`: "No se pudo borrar el Dilema. Inténtalo de nuevo." / "The Dilemma could not be deleted. Try again."
- The "Cancelar" of the delete dialog reuses `discard.cancel`.

## Durable Documentation Impact

- `ARCHITECTURE.md`: minimal update — `src/intake/` line ("… discarding and deleting Dilemmas (`discard.ts`)") and status line.
- `CONSTRAINTS.md`: update — new rule: "**MUST** discard only with `status IN ('draft', 'evaluated')` in the `WHERE` of the `UPDATE` itself (`dilemmaRepository.discard`) and delete from the UI only `discarded` Dilemmas with `status = 'discarded'` in the `WHERE` of the `DELETE` (`deleteDiscarded`); **MUST NOT** offer in the UI the deletion of Dilemmas in any other state. Reason: Committed is terminal and its Sealed Reasoning is not lost through an accidental deletion; discarding first is the domain's state machine."
- `AGENTS.md`: not needed (the agent workflow does not change).
- `docs/architecture/modules.md`: update (intake: `discard.ts`, `DiscardedList`, editor card; Intake in `app/(tabs)/index.tsx`).
- `docs/domain-model.md`: brief update in "States → Dilemma": discard from the editor (Draft) or the Evaluation (Evaluated, once it exists); delete only discarded ones, physical deletion with cascade; no restore.
- `docs/risks-and-open-questions.md`: D1–D8 in "Decided"; note in Q6 that Intake now lists Discarded ones.
- `PROGRESS.md`: short session entry; in "Obligations for future features" add to `evaluation-screen`: "offer 'Descartar Dilema' for `evaluated` Dilemmas using `discardDilemma`". `feature_list.json`: this entry only.

## Product Rules Impact

- Deterministic engine / LLM does not classify: n/a (does not touch `src/engine/`).
- Ventana without Pre-mortem/Plan/L_max: n/a.
- Immutable Sealed Reasoning: **applies** — `committed` is neither discarded nor deleted (WHERE + `dilemma_status_final` trigger); scenarios 4 and 7.
- No invented probabilities: n/a (no figures).
- Dilemma content on the device: **applies** — no network, no `console.*`, errors only with code and id, routes only with id; the deletion really removes the local content. Privacy and `fetch` tests in `discard.test.ts` and the flow.
- Crisis: n/a.
- i18n ES/EN: **applies** — keys from the previous section; guards `catalogs`, `no-hardcoded-ui-strings`, typecheck.
- `CONSTRAINTS.md` rules affected: `Clock` (`updated_at`), SQL with `?`, published migrations intact (no v3), sealing triggers not relaxed, no content outside `antifragile.db`, state in the `WHERE` (rule analogous to `updateDraftContent`), `@/theme` tokens/no color literals/coral reserved, `await` with `renderRouter`/`fireEvent`, tests outside `app/`, no new route.

## Implementation Plan

1. Repository + errors + service + `discard.test.ts` (state machine red → green).
2. i18n (contiguous ES/EN block) and `GhostButton.accessibilityLabel`.
3. Discard card in the editor; `DiscardedList` in Intake.
4. `dilemma-discard.test.tsx`; adjust `repositories.test.ts`.
5. Negatives, emulator smoke, docs, `PROGRESS.md`, `feature_list.json`.

## Implementation Tasks

- [ ] `discard`/`deleteDiscarded` in `dilemmaRepository.ts` and their repository test; update the exact list of functions.
- [ ] `DilemmaNotDiscardableError`/`DilemmaNotDeletableError`; `src/intake/discard.ts`; exports.
- [ ] `src/intake/__tests__/discard.test.ts` with `describe('Dilemma state machine: discard')`: `draft`→`discarded`, `evaluated`→`discarded`, `committed` (with seeded Decision) / `discarded` / nonexistent → error without changes; delete with cascade (`option`, `option_facts`) without touching other Dilemmas; deleting non-discarded → error; `listDiscarded` order; spied `console.*` without content.
- [ ] ES/EN i18n keys; optional prop in `GhostButton`.
- [ ] Card and dialog in `DilemmaDraftEditor`; `DiscardedList`; mount it in `app/(tabs)/index.tsx`.
- [ ] `src/__tests__/dilemma-discard.test.tsx`: scenarios 1, 2, 5, 6, 8, 9 (EN included; `global.fetch = jest.fn()` and `expect(fetch).not.toHaveBeenCalled()`).
- [ ] Docs and records from "Durable Documentation Impact".

## Verification Plan

- Gate: `./init.sh` → exit 0 (list + typecheck + lint + all suites; the 692 previous tests green except the explicit adjustment of `repositories.test.ts`).
- Unit: `npx jest src/intake/__tests__/discard.test.ts src/db/__tests__/repositories.test.ts` (covers the list's verification: Draft/Evaluated → Discarded; Committed cannot be discarded).
- Flow: `npx jest src/__tests__/dilemma-discard.test.tsx src/__tests__/dilemma-draft.test.tsx src/__tests__/facts-form.test.tsx`.
- Smoke on Android emulator + Expo Go (iOS not verifiable): `npx expo start --android --port 8083`. The emulator may be shared: do **not** delete app data (`pm clear`, uninstall) or Dilemmas not created by the test. Create your own Draft with text "Prueba descarte <time>" and 1 Option → open it → "Descartar Dilema" → screenshot of the dialog → confirm → screenshot of Intake with "Descartados" → "Borrar" → screenshot of the dialog → confirm → screenshot without the Dilemma. Switch to EN in Settings, quickly repeat with another Draft of your own up to the "Discarded" section (screenshot) and delete it; return to the previous language. Stop Metro when done (Ctrl+C / kill the process on port 8083).

### Negative Checks

Apply, run, see it fail (note the number of tests) and revert; identical tree at the end.

1. In `discard`, remove `AND status IN ('draft', 'evaluated')` → the `committed` tests fail (SQLite error instead of `DilemmaNotDiscardableError`) and so does re-discarding `discarded`.
2. Leave only `status = 'draft'` in `discard` → `evaluated → discarded` fails.
3. Remove `AND status = 'discarded'` from `deleteDiscarded` → "delete non-discarded" fails.
4. Call `discardDilemma` without a confirmation `Alert` in the editor → flow scenarios 1/2 fail.
5. Do not reload `DiscardedList` after deleting → scenario 6 fails.
6. `console.log(text)` in `listDiscarded` or `fetch('https://example.com')` in `DiscardedList` → privacy / `fetch` fail.
7. Literal `'Descartar Dilema'` in the editor → `no-hardcoded-ui-strings` fails; remove `discarded.chip` from `en.ts` → `catalogs` and typecheck fail.

## Evidence To Capture

- `./init.sh` output (suites/tests) and the result of each negative.
- Screenshots in `docs/evidence/dilemma-discard/`: `editor-discard-card-es.png`, `discard-confirm-es.png`, `intake-discarded-es.png`, `delete-confirm-es.png`, `intake-after-delete-es.png`, `intake-discarded-en.png`.
- `feature_list.json` (evidence for this entry) and session in `PROGRESS.md`.

## Validator Checklist

- [ ] No new migration, no changes in `src/engine/` or in `DraftList.tsx`; no deletion of non-discarded Dilemmas from the UI.
- [ ] State in the `WHERE` of both statements; `updated_at` from the Clock; parameterized SQL; errors with code and id.
- [ ] Scenarios 1–9 covered; named state machine test; new `renderRouter` flow.
- [ ] No content in logs/network/errors; ES/EN; tokens; 44 pt; no coral.
- [ ] Negatives run and reverted; screenshots present; decisions D1–D8 in `docs/risks-and-open-questions.md`; `CONSTRAINTS.md`, `modules.md`, `domain-model.md`, `PROGRESS.md` and `feature_list.json` (this entry only) updated.

## Risks

- Merge conflicts with parallel features in `es.ts`/`en.ts`, `PROGRESS.md`, `modules.md` and `app/(tabs)/index.tsx`: mitigated with contiguous blocks and minimal changes; `evaluation-screen` will touch Intake/`DraftList` (not touched here).
- `evaluated` Dilemmas without a UI entry to discard them until `evaluation-screen` (obligation recorded).
- `repos.dilemmas.delete` keeps deleting any state (`delete-all-data` will use it); the new `CONSTRAINTS.md` rule limits its use from the UI.
