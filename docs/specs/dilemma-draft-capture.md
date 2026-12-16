# Feature Implementation Spec: The user raises a Dilemma and it is saved as a Draft

## Source Feature

- `id`: dilemma-draft-capture
- `area`: intake
- `depends_on`: [`design-theme-tokens`, `i18n-es-en`, `local-db-schema`] (all `accepted`, HEAD df9b56f)
- `status`: not_started (at planning time, 2026-11-26)
- `source`: `feature_list.json` (verification: "Component test: create a Dilemma with 2 Options + status quo and recover it after reloading", "Screenshot in ES"; note: visual reference `1_decision_intake.png`, no voice dictation)

## Goal

First feature that creates domain data from the UI. In the Intake tab the user presses "Plantear un Dilema", writes the Dilemma text (with optional archetype templates), adds their Options and always sees the status quo Option ("No actuar / mantener la situación actual"). On pressing "Guardar borrador" the Dilemma is stored in SQLite with status `draft` together with its Options. Intake lists the Drafts; on reopening the app (even after a force-stop) they are still there and can be opened and edited. Everything stays on the device.

## Decisions (those marked Qn depend on an open question; the recommendation is implemented unless the user decides otherwise)

- **What the user enters**: Dilemma text (required), archetype (optional, one or none) and 0 to 5 Options of their own (free text). The status quo Option is created by the system.
- **Status quo (Q2, Q3)**: created **automatically** in the same transaction as the Dilemma, `is_status_quo = 1`, `hidden = 0`, `position = 0`, `description` = `t('intake.statusQuoOption')` in the **Dilemma's language** (`i18n.getFixedT(language)`), stored as data (not re-translated when the UI language changes, like the rest of the content). In this feature it is **not editable, hideable or deletable**; in the editor it is shown at the end of the list with the neutral chip `STATU QUO`, without a remove button.
- **User Options**: `position` 1..n in form order. Empty rows (after `trim`) are dropped on save; empty Options are not saved.
- **Limits (Q7)**: Dilemma text 1–2000 characters after `trim`; Option description 1–200 after `trim`; maximum 5 user Options (6 with status quo); no duplicates (`trim` + lowercase comparison, including the status quo text). `maxLength` on the `TextInput`s and the same validation in the service (source of truth: `DRAFT_LIMITS`). Counter `{{count}}/{{max}}` under the Dilemma text.
- **Minimum Options (Q5)**: a Draft can be saved with **0 user Options** (the LLM will propose them in `llm-facts-prefill`; `domain-model.md`: "the LLM proposes Options"). The "1 Option + status quo" minimum will be required by `facts-manual-form` before confirming Facts. The new form shows 2 empty Option rows to invite filling them in.
- **Archetypes (Q1)**: closed list of codes in `src/intake/archetypes.ts`: `career`, `money`, `housing`, `relationships`, `learning`. Stored in `dilemma.archetype` (existing TEXT). Selectable chips (radio, one or none; pressing the selected one deselects it). Choosing one **with empty text** inserts its starting template (`intake.archetypes.<code>.template`, active language) for the user to complete; with text already written it only tags, never overwrites. The archetype does not influence the Engine.
- **Lifecycle (Q4)**: **explicit save** with the primary button anchored at the bottom, "Guardar borrador". There are no empty rows in the database: the Dilemma is created on the first valid save. Saving a new or edited Draft returns to Intake (`router.back()`), where it appears first. If the user leaves the editor with unsaved changes (back/gesture/header), `usePreventRemove` (exported by `expo-router`) shows the `Alert` "¿Salir sin guardar?" with "Seguir editando" / "Salir" (do not use the domain term "Discard"). The save button is disabled while saving (avoids two simultaneous `withTransaction`s).
- **Several Drafts**: yes. Intake lists all `draft` Dilemmas by `updated_at` desc (then `id` desc). Each row: text (2 lines), chip `BORRADOR` and "{{count}} Opciones + statu quo". Empty state with one sentence. This feature does not list `evaluated` ones (they do not exist yet).
- **Editing**: only of `draft` Dilemmas. Saving updates `text`, `archetype` and `updated_at` (Clock) **with `WHERE status = 'draft'`**, deletes the user Options and re-inserts them in order (user Option ids change; nothing references them in `draft`; Q8). The status quo keeps its id. `language` and `created_at` do not change. If the id does not exist or is not `draft`, the editor shows a "Este Dilema ya no está disponible" state with a button to go back; it does not edit.
- **Dilemma language**: `i18n.resolvedLanguage` (`es`/`en`) at creation time.
- **Migration**: **none**. Schema v1 already has `dilemma.text/archetype/language/status/updated_at` and `option.position/description/is_status_quo/hidden` with `option_one_status_quo`.
- **Privacy**: content only goes to `antifragile.db`. Forbidden in `console.*`, AsyncStorage, network, route parameters (only the numeric `id`) and error messages (`DraftValidationError`/`DraftNotEditableError` carry codes, never the text).

## Non-Goals

- LLM, proxy, prefill or Option extraction (`llm-proxy-extraction`, `llm-facts-prefill`); crisis detection (`crisis-signal-interruption`).
- Facts form, evaluation or the `draft → evaluated` transition (`facts-manual-form`, `evaluation-screen`).
- Discarding or deleting Dilemmas (`dilemma-discard`): no delete or discard button.
- Hiding/editing the status quo, reordering Options, voice dictation, autosave, search or filters.
- Schema or trigger changes in `src/db/migrations.ts`.

## Job Story

When I have an open decision on my mind,
I want to write it down with my alternatives and save it even if it is not complete yet,
so I can pick it up later without losing anything and without it leaving my phone.

## Acceptance Scenarios

1. **Create with 2 Options**: Given Intake without Drafts (you see the empty state). When you press "Plantear un Dilema", write the text, choose archetype `career`, fill in 2 Options and press "Guardar borrador". Then you return to Intake and see the Draft with "2 Opciones + statu quo"; in the database there is 1 `dilemma` (`draft`, `archetype='career'`, `language='es'`) and 3 `option` (status quo `position 0`, user 1 and 2), with dates from the Clock.
2. **Status quo always visible**: Given the editor of a new Dilemma. Then the row "No actuar / mantener la situación actual" appears at the end with chip `STATU QUO` and without a remove button, even if there are no user Options.
3. **Persistence after restart**: Given a saved Draft. When the app is closed (force-stop) and reopened. Then Intake lists it and on opening it the editor shows text, archetype, the 2 Options and the status quo.
4. **Edit**: Given a Draft. When you change the text, remove one Option, add another and save. Then the new content is saved, `updated_at` advances, the status quo keeps its id and the Draft moves to the top of Intake.
5. **Validation**: Given the editor. When you save with empty or whitespace-only text, or with two identical Options. Then an accessible inline error appears (`accessibilityLiveRegion="polite"`) and nothing is written to the database.
6. **Options limit**: Given 5 user Options. Then "Añadir Opción" is disabled (`accessibilityState.disabled`).
7. **Archetype template**: with empty text, choosing `money` inserts its template; with text written, choosing another archetype does not change the text.
8. **Leave without saving**: Given unsaved changes. When you press back. Then "¿Salir sin guardar?" appears; "Seguir editando" stays, "Salir" goes back without writing to the database.
9. **Not editable**: Given a `discarded` Dilemma (seeded by the test). When you open `/dilemma/<id>`. Then you see "Este Dilema ya no está disponible" and `saveDraft` with that id throws `DraftNotEditableError` without changes.
10. **Gate**: without the disclaimer accepted, `/dilemma/new` redirects to `/onboarding`.
11. **Bilingual**: with the UI in English all editor and Intake texts appear in English; the user's text and the already-saved status quo are not translated.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`, `CONTEXT.md`, `docs/build-brief.md` (slice step 1), `docs/domain-model.md` (Dilemma, Option, status quo, states, edge cases), `docs/technical-discovery.md`, `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md`, `docs/design/source/stitch/1_decision_intake.png`.
- `app/_layout.tsx` (Stack + `Stack.Protected`), `app/(tabs)/index.tsx` (placeholder with `TODO(dilemma-draft-capture)`), `src/components/PlaceholderScreen.tsx`, `LanguageSelector.tsx` (accessible radio pattern), `ui/{Card,Chip,PrimaryButton}.tsx`.
- `src/db/migrations.ts`, `records.ts`, `dilemmaRepository.ts`, `optionRepository.ts`, `transaction.ts`, `index.ts`, `__tests__/persistence.test.ts`; `jest.setup.ts`; `src/__tests__/navigation.test.tsx`, `startup-database.test.tsx`; `src/i18n/locales/es.ts`, `__tests__/no-hardcoded-ui-strings.test.ts`.
- `node_modules/expo-router/build/exports.d.ts`: exports `usePreventRemove` and `useFocusEffect`.

### Existing Patterns To Follow

- Repositories `create<X>Repository(db, clock)`, SQL with `?`, dates from `clock.now().getTime()`; `withTransaction`; `getDatabase()` after `initDatabase()`.
- Screen tests: `await renderRouter('./app', …)`, `saveDisclaimerAcceptance(0)`, `AsyncStorage.clear()`, `i18n.changeLanguage('es')` and `resetDatabaseForTests()` in `beforeEach`; `jest.mocked(openExpoSqliteDatabase)` to change the database.
- Radios/selection with shape as well as color (`LanguageSelector`: `primary` indicator), 44 pt, `accessibilityRole`.

### Current Gaps

- No Dilemma update functions or deletion of Options by Dilemma; no `src/intake/`; Intake is a placeholder and `navigation.test.tsx` asserts that placeholder ("PRÓXIMAMENTE" and button on `/`).
- No text input primitive or ghost button (the `buttonGhost` token exists in `@/theme`).

## Technical Approach

1. **Repositories** (`src/db/`, no migration):
   - `dilemmaRepository.updateDraftContent(id, { text, archetype }): Promise<boolean>` — `UPDATE dilemma SET text = ?, archetype = ?, updated_at = ? WHERE id = ? AND status = 'draft'`; `true` if `changes > 0`.
   - `dilemmaRepository.listByStatus(status): Promise<DilemmaRecord[]>` — `ORDER BY updated_at DESC, id DESC`.
   - `optionRepository.deleteUserOptionsByDilemma(dilemmaId): Promise<number>` — `DELETE FROM option WHERE dilemma_id = ? AND is_status_quo = 0`.
   - None touches the status quo, the status or non-`draft` Dilemmas.
2. **Service** `src/intake/drafts.ts` (no React): `DRAFT_LIMITS = { textMax: 2000, optionMax: 200, userOptionsMax: 5 }`; `normalizeDraftInput` (trim, drops empty Options); pure `validateDraftInput(input, statusQuoLabel)` → codes `text_required | text_too_long | option_too_long | too_many_options | duplicate_option | invalid_archetype`; `createDraft(db, clock, { text, archetype, options, language, statusQuoLabel }) → id` (transaction: Dilemma + status quo + user Options); `saveDraft(db, clock, id, { text, archetype, options })` (transaction: `updateDraftContent` → if `false`, `DraftNotEditableError`; delete user Options; insert 1..n); `loadDraft(db, id) → { dilemma, statusQuo, options } | null` (null if it does not exist or is not `draft`); `listDrafts(db) → { id, text, archetype, userOptionCount, updatedAt }[]`. Errors in `src/intake/errors.ts` with `code`, without content. `archetypes.ts`: `ARCHETYPES` and `isArchetype`.
3. **UI** (`src/intake/components/`): `DilemmaDraftEditor` (props `dilemmaId?: number`; loads with `loadDraft`; `KeyboardAvoidingView` + `ScrollView` `keyboardShouldPersistTaps="handled"`; multiline text card with label, placeholder and counter; `ArchetypeChips` (horizontal scrolling radiogroup, 44 pt tall pills, `accessibilityRole="radio"` + `accessibilityState.checked`; selected = `primary` border plus a shape indicator (filled dot, as in `LanguageSelector`), never color alone); `OptionRow` list (input + "Quitar Opción {{n}}" button, 44 pt) plus the status quo row; ghost button "Añadir Opción"; inline error; `PrimaryButton` "Guardar borrador" fixed at the bottom; `usePreventRemove(dirty && !saving, …)` with `Alert`). `DraftList` for Intake (`Pressable` rows with `accessibilityRole="button"` and label "Abrir borrador: {{preview}}"; refresh with `useFocusEffect`). Text inputs in `src/components/ui/TextField.tsx` (`surfaceContainerLow` background, `outlineVariant` border, radius 8, `bodyLg`, `onSurface`, placeholder `onSurfaceVariant`); `GhostButton` in `src/components/ui/` with the `buttonGhost` token.
4. **Routes**: `app/dilemma/new.tsx` and `app/dilemma/[id].tsx` (thin: render `DilemmaDraftEditor`; `[id]` parses an integer, if invalid → unavailable state). Declared in `app/_layout.tsx` **inside** `Stack.Protected guard={accepted}` with titles `t('intake.newTitle')` / `t('intake.editTitle')`. `app/(tabs)/index.tsx` becomes: card with title, short prose, "Plantear un Dilema" button → `router.push('/dilemma/new')`, and `DraftList`. `primaryAction` is removed from `PlaceholderScreen` (no other uses) and so is the key `placeholder.intakePrimaryAction` (becomes `intake.newDilemma`).
5. **i18n**: `intake.*` keys in `es.ts` and `en.ts` (section title, prose, `newDilemma`, `newTitle`, `editTitle`, `dilemmaLabel`, `dilemmaPlaceholder`, `charCount`, `archetypesLabel`, `archetypes.<code>.{label,template}`, `optionsLabel`, `optionPlaceholder`, `addOption`, `removeOption`, `statusQuoOption`, `statusQuoChip`, `draftChip`, `optionCount`, `emptyDrafts`, `openDraft`, `save`, `errors.<code>`, `leave.{title,body,stay,leave}`, `unavailable.{title,back}`). Status quo ES "No actuar / mantener la situación actual", EN "Do nothing / keep things as they are".

## Expected File Changes

- `src/db/dilemmaRepository.ts`, `src/db/optionRepository.ts` — modify (3 functions).
- `src/intake/{archetypes,drafts,errors,index}.ts` — create. `src/intake/components/{DilemmaDraftEditor,ArchetypeChips,OptionRow,DraftList}.tsx` — create.
- `src/components/ui/{TextField,GhostButton}.tsx` + `index.ts` — create/modify.
- `app/dilemma/new.tsx`, `app/dilemma/[id].tsx` — create. `app/_layout.tsx`, `app/(tabs)/index.tsx`, `src/components/PlaceholderScreen.tsx` — modify.
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- Tests: `src/db/__tests__/repositories.test.ts` (extend), `src/intake/__tests__/drafts.test.ts`, `src/intake/__tests__/archetypes.test.ts`, `src/__tests__/dilemma-draft.test.tsx` (create), `src/__tests__/navigation.test.tsx` (adjust: the placeholder assertions for `/` move to `/active`; Intake is checked through its new card and button — an explicit change, not a relaxation).
- `docs/evidence/dilemma-draft-capture/*.png`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/risks-and-open-questions.md`, `feature_list.json`, `PROGRESS.md`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens) and `1_decision_intake.png` (only the "Articulate the Fork" card + "Archetype accelerators"; no dictation, classification, "% Conf", session or seed).
- `Card` cards; `headlineMd` title; section labels `labelLg` `onSurfaceVariant`; chips `BORRADOR`/`STATU QUO` with `neutral` tone (never coral or amber); counter `labelMd` mono. Emerald only on the primary button and the selection indicator. No literal colors, no `fontWeight` with Inter.
- States: Intake empty, list, new editor, loaded editor, validation error, 5 Options (add disabled), saving, unavailable, leave dialog. No fixed-width truncation (ES ~30 % longer); test `font_scale` 1.3.
- New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/intake/`, routes `dilemma/new` and `dilemma/[id]`, new repository functions, `TextField`/`GhostButton` primitives, Intake is no longer a placeholder.
- `CONSTRAINTS.md`: update — MUST NOT log or send Dilemma/Option content (`console.*`, AsyncStorage, route parameters other than id, error messages) outside `antifragile.db` until the proxy client exists; MUST edit text/Options only with `status = 'draft'` in the `WHERE` clause.
- `AGENTS.md`: not needed (the workflow does not change).
- `docs/risks-and-open-questions.md`: record the answers to Q1–Q8 in Decided.
- `docs/domain-model.md`: update only if the user resolves Q2 differently (status quo not hideable in MVP) — add a note.

## Implementation Plan

1. Repositories + tests. 2. `src/intake` service, archetypes, errors + tests. 3. `TextField`/`GhostButton` primitives. 4. ES/EN catalogs. 5. Editor, chips, list. 6. Routes and `_layout`; Intake. 7. Screen tests and `navigation.test.tsx` adjustment. 8. `./init.sh`, negatives, emulator. 9. Docs, evidence, `feature_list.json`, `PROGRESS.md`.

## Implementation Tasks

- [ ] Add `updateDraftContent`, `listByStatus`, `deleteUserOptionsByDilemma` with tests (including that `updateDraftContent` returns `false` on `discarded`/`committed`).
- [ ] Implement `src/intake/` with pure validation and transactions.
- [ ] Create `TextField`, `GhostButton`, `ArchetypeChips`, `OptionRow`, `DraftList`, `DilemmaDraftEditor`.
- [ ] Add ES/EN keys; pass the literal and color guards.
- [ ] Create routes inside the protected group; rewrite Intake; remove `primaryAction`.
- [ ] Integration tests and navigation adjustment; negatives; emulator; docs.

## Verification Plan

- `./init.sh` → exit 0 (typecheck, lint, all suites; the 543 previous tests stay green except the explicit adjustments to `navigation.test.tsx`).
- `src/intake/__tests__/drafts.test.ts` (node:sqlite `:memory:` + `runMigrations`, `createFixedClock`): creating with 2 Options → 3 rows, status quo `position 0` with the text in the Dilemma's language (ES and EN), dates from the Clock; `saveDraft` with `advanceBy` → new `updated_at`, same `created_at` and `language`, status quo with the same id, user Options replaced in order; each validation code without writes; `DraftNotEditableError` on `discarded` without changes; `listDrafts` excludes non-`draft` and sorts; spied `console.*`: no call with the text.
- `src/__tests__/dilemma-draft.test.tsx` (`renderRouter`): scenarios 1, 2, 4–8, 10, 11; **persistence after restart** (scenario 3): `jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(<file in os.tmpdir()>))`, create through the UI, `unmount`, `await getDatabase().close()`, `resetDatabaseForTests()`, `renderRouter` again → real migrations `v1 -> v1`, the Draft listed and the editor with text, archetype, 2 Options and status quo; delete the temporary directory in `afterEach`.
- Negatives (apply, see it fail, revert; record):
  1. Remove the status quo insertion in `createDraft` → drafts and screen tests fail.
  2. Remove `AND status = 'draft'` from `updateDraftContent` → the `discarded` test fails.
  3. Add `console.log(input.text)` in `saveDraft` → the privacy test fails.
  4. Declare `dilemma/new` outside `Stack.Protected` → scenario 10 fails.
  5. Literal `'Guardar borrador'` in the editor → `no-hardcoded-ui-strings` fails.
- Android emulator + Expo Go (`npx expo start`), ES: empty Intake → create a Draft with archetype and 2 Options → Intake with the Draft → `adb shell am force-stop host.exp.exponent` → relaunch → Draft listed → open it with content intact; editor in EN; `font_scale` 1.3; leave dialog.
- E2E: there is no persistent harness; the integration with `renderRouter` + file-backed SQLite covers the flow; the real restart is tested on the emulator.

## Evidence To Capture

- `./init.sh` output (suites/tests), result of the 5 negatives.
- Screenshots in `docs/evidence/dilemma-draft-capture/`: `intake-empty-es.png`, `editor-filled-es.png`, `intake-list-es.png`, `after-force-stop-es.png`, `editor-reopened-es.png`, `editor-en.png`, `font-scale-1.3.png`, `leave-dialog-es.png`.
- `feature_list.json` → `dilemma-draft-capture.evidence`; session in `PROGRESS.md`.

## Validator Checklist

- [ ] No LLM, Facts, evaluation, discard or migration; no trigger changes.
- [ ] Status quo created automatically, visible, not editable or deletable in the UI.
- [ ] Same limits and validation in UI and service; nothing is written if validation fails.
- [ ] Editing only of `draft` (`WHERE` clause); dates from the Clock; parameterized SQL.
- [ ] No content in logs, AsyncStorage, routes or errors.
- [ ] New routes inside the protected group; ES/EN texts; 44 pt; accessible roles and states; tokens.
- [ ] Persistence tested with real migrations after closing and reopening, and on the emulator after force-stop.
- [ ] `navigation.test.tsx` adjusted explicitly, without relaxing other assertions.
- [ ] Docs, evidence, `feature_list.json` and `PROGRESS.md` updated.

## Open Questions (with recommendation)

- **Q1 Archetypes**: no document defines the list or what a "template" does. Recommended: 5 codes (`career`, `money`, `housing`, `relationships`, `learning`) with the template inserted only if the text is empty. Alternatives: tag only; a different list.
- **Q2 Hiding the status quo**: `domain-model.md` says "which the user can hide"; `feature_list.json` says "always appears". Recommended: not hideable in this feature (`hidden = 0`); hiding, if wanted, in `facts-manual-form`/`evaluation-screen`.
- **Q3 Status quo text**: fixed vs editable (e.g. "stay in my job"). Recommended: fixed, localized to the Dilemma's language and stored.
- **Q4 Autosave vs explicit save**: the feature only requires persisting. Recommended: explicit + dialog on leaving with changes. Alternative: debounced autosave (more robust against closures, more complex to test).
- **Q5 Minimum Options**: `domain-model.md` "at least one Option + status quo", verification "2 Options + status quo", and the LLM proposes Options. Recommended: the Draft allows 0 user Options; the 1 + status quo minimum is required by `facts-manual-form`.
- **Q6 What Intake lists**: recommended only `draft` for now; `evaluation-screen`/`dilemma-discard` extend it.
- **Q7 Numeric limits** (2000/200/5): no source in the docs; these values recommended (proxy cost and readability).
- **Q8 Option ids when editing**: recommended to replace user Options (new ids); no table references them in `draft`. Review whether `facts-manual-form` stores Facts by id before sealing.

## Risks

- Sensitive content persisted before crisis detection (`crisis-signal-interruption` will cover it when requesting analysis); it stays only on the device.
- `withTransaction` without a mutex: mitigated by disabling save while in progress; a second concurrent save from another screen does not exist yet.
- `usePreventRemove` + Android back gesture in Expo Go: verify on the emulator; if it does not intercept, record it in `PROGRESS.md` and use `navigation.addListener('beforeRemove')`.
- The literals guard is a per-line heuristic: manually review multiline JSX texts in the editor.
