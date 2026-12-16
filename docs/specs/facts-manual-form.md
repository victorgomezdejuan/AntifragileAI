# Feature Implementation Spec: The user fills in and confirms the Extracted Facts in a form

## Source Feature

- `id`: facts-manual-form
- `area`: intake
- `depends_on`: [`dilemma-draft-capture`, `engine-reversibility-rule`] (both `accepted`, HEAD b32956e)
- `status`: not_started (at planning time, 2026-12-02; GitHub issue #8, branch `feature/facts-manual-form`)
- `source`: `feature_list.json` (verification: "Component test: cannot confirm with required fields empty", "Manual test in airplane mode"; note: "It is also the offline path and the target of the LLM prefill. Editing Facts returns the Dilemma to Draft.")

## Goal

From a saved Draft the user opens the structured Extracted Facts form, answers for each Option (including the status quo) the questions the Heuristic Engine reads (R1–R6) and taps "Confirmar Hechos" (Confirm Facts). The answers are stored in `antifragile.db` linked to the Option, and the Dilemma is left with confirmed Facts, ready for `evaluation-screen` to run the Engine. Everything works offline: no network, no LLM, no proxy. The form is also the future target of the prefill (`llm-facts-prefill`).

## Decisions (non-interactive session: the recommended option is taken and the reason recorded)

- **D1 — Q8, Option identity**: `saveDraft` no longer deletes and re-inserts: it **updates in place** the user's own Options that already existed (same id; new `description` and `position`), deletes the removed ones and inserts the new ones. Facts are stored per `option_id` with `ON DELETE CASCADE`: removing an Option deletes its Facts; renaming it keeps them. **Reason**: it is the only option with stable identity without fragile heuristics (linking by `position`/text breaks when removing or renaming) and without losing the user's work (invalidate = delete everything on edit). Discarded: A (link by position/content) and C (delete the Facts on every edit).
- **D2 — Editing the Draft invalidates the confirmation, not the answers**: every successful `saveDraft` sets `dilemma.facts_confirmed_at = NULL` in the same `UPDATE` of `updateDraftContent`. The answers are kept to prefill the form; the user must review them and confirm again. **Reason**: Facts confirmed for another text or other Options are not "confirmed" (the Engine requires `confirmedByUser`); consistent with "editing returns to Draft".
- **D3 — The Dilemma stays in `draft` after confirming**: this feature does not change `dilemma.status`; the `draft → evaluated` transition ("after confirming Facts and running the Engine") belongs to `evaluation-screen`, which will also extend Facts editing to `evaluated` Dilemmas (returning them to `draft`). Here only Facts of `draft` Dilemmas are edited (`WHERE status = 'draft'`).
- **D4 — "Required field" = unanswered question; "I don't know" is an explicit answer**: each question the Engine reads offers its values plus an "I don't know" chip (→ `null` for the Engine). It is not possible to confirm with an applicable question unanswered. Free texts (L_max, Upside) and Ruin domains are optional. **Reason**: it is the mitigation of the `PROGRESS.md` obligation about Signals/Warnings by doubt (Barbell, Via Negativa, Lindy, near-universal Skin in the Game, concave): the form explicitly asks for each fact that avoids a `byDoubt` output, and doubt stops being an omission and becomes a conscious choice, without relaxing the Engine (CONSTRAINTS: "MUST NOT replace `null` with a default value").
- **D5 — Conditional questions** (shown only when they can change the Engine output; if they do not apply, `null` is stored):
  - `reversalCost` only if `reversibility` ∈ {`yes`, `partial`} (R1: with `no` it does not apply; with `null` it is already a Ventana by doubt).
  - `lMax.magnitude` if `lMax.boundedness` ∈ {`bounded`, I don't know} (R3: a `low` magnitude excludes Barbell even if the boundedness is `null`).
  - `subtractiveAlternativeExists` if `addsComplexity` ∈ {`true`, I don't know} (R4: `false` already excludes it).
  - `longStandingAlternativeExists` if `reliesOnUntestedNovelty` ∈ {`true`, I don't know} (R5, same).
  - `ruinDomains` (multi, optional) only if `ruinRisk = true` (informational).
  - Always: `reversibility`, `ruinRisk`, `lMax.boundedness`, `upside.shape`, `addsComplexity`, `reliesOnUntestedNovelty`, `affectsOthers`, `reliesOnAdviceWithoutSkin` (R6: only `false`/`false` avoids the Signal, so both are always asked).
- **D6 — Minimum Options** (pending Q5 of `dilemma-draft-capture`): confirming requires ≥ 1 user Option + status quo. With 0 user Options the form shows a notice and a button to go back to the editor; the service throws `FactsValidationError('options_required')`.
- **D7 — Persistence**: migration **v2** (new, contiguous): table `option_facts` (one row per Option, `option_id` PK/FK `ON DELETE CASCADE`, nullable columns with CHECK; `NULL` = I don't know or not applicable; booleans `0/1`; `ruin_domains_json` TEXT; `l_max_text`/`upside_text` TEXT NOT NULL; `updated_at` INTEGER from the Clock) + `ALTER TABLE dilemma ADD COLUMN facts_confirmed_at INTEGER` + trigger `option_facts_sealed` (`BEFORE UPDATE`/`BEFORE DELETE` if the Option's Dilemma is `committed`, `RAISE(ABORT, 'sealed_reasoning_immutable')`), same as `option_sealed`. Rows are only written on confirmation (always complete); an Option without a row = unanswered.
- **D8 — A single "Confirmar Hechos" (Confirm Facts) button** (no partial save). Leaving with unconfirmed answers asks for confirmation (`usePreventRemove` + `Alert`, reuses `intake.leave.*`). The button is always enabled except while saving: tapping it with unanswered questions writes nothing, shows an accessible summary error and marks each pending question (a disabled button does not explain why).
- **D9 — Entry point and route**: `app/facts/[id].tsx` (`/facts/<id>`, numeric id only) inside `Stack.Protected`. It is entered from the editor of an existing Draft ("Hechos" (Facts) section: status "Pendientes" (Pending confirmation)/"Confirmados" (Facts confirmed) and button "Completar Hechos" (Complete Facts)/"Revisar Hechos" (Review Facts), disabled with an explanation if there are unsaved changes). After confirming, `router.back()` to the editor, which refreshes the status with `useFocusEffect`. In Intake, neutral chip `HECHOS CONFIRMADOS` (FACTS CONFIRMED) on confirmed Drafts. `app/facts/[id].tsx` is used instead of `app/dilemma/[id]/facts.tsx` to avoid coexisting with `app/dilemma/[id].tsx` (file and folder with the same name).
- **D10 — Status quo**: it is asked like any other Option (the Engine evaluates it); it still cannot be hidden (out of scope). `candidateAssumptions = []` (Assumptions arrive with the prefill or with the commitment).

## Non-Goals

- Running the Engine, showing the Evaluation or moving to `evaluated` (`evaluation-screen`); `byDoubt` texts of the Evaluation.
- LLM, proxy, prefill or extraction prompt (`llm-proxy-extraction`, `llm-facts-prefill`; the obligation to ask for the "by doubt" facts in the prompt remains open for them). Crisis detection.
- Candidate Assumptions, hiding the status quo, discarding Dilemmas, partial saving of Facts, changes in `src/engine/` or `ENGINE_VERSION`.

## Job Story

When I have already written my Dilemma and its Options, even without a connection,
I want to answer, in a guided way, the questions that matter for each Option and confirm them,
so that the evaluation is based on facts I declared myself and not on assumptions.

## Acceptance Scenarios

1. **Confirm**: Given a Draft with 1 user Option + status quo. When the user opens "Completar Hechos" (Complete Facts), answers all applicable questions of both Options (some with "I don't know") and taps "Confirmar Hechos" (Confirm Facts). Then they return to the editor with "Hechos confirmados" (Facts confirmed); the database has 2 `option_facts` rows, `facts_confirmed_at` and `updated_at` from the Clock, `status = 'draft'`; `loadConfirmedFacts` returns `DilemmaFacts` with `confirmedByUser: true` and "I don't know" as `null`, accepted without error by the 6 Engine rules.
2. **Required fields empty (the verification's component test)**: Given the unanswered form. When the user taps "Confirmar Hechos". Then they see the summary error (`accessibilityLiveRegion="polite"`) and each pending question marked; 0 rows in `option_facts` and `facts_confirmed_at` NULL. Answering everything except one question still blocks; answering the last one confirms.
3. **Conditionals**: `reversibility = no` hides the cost; `boundedness = unbounded` hides the magnitude; `addsComplexity = false` hides the subtractive alternative; `reliesOnUntestedNovelty = false` hides the long-standing practice; `ruinRisk = true` shows the domains. A hidden question does not block and `null` is stored.
4. **Reopen**: Given confirmed Facts. When the user opens the form again. Then they see all answers (including "I don't know"); changing one and confirming updates it.
5. **Q8, renaming keeps**: Given confirmed Facts. When in the editor the user renames Option 1 and saves. Then the Option keeps its id and its Facts; `facts_confirmed_at` goes back to NULL; the form appears prefilled and requires confirming again.
6. **Q8, remove and add**: When the user removes Option 1 and adds another. Then the removed one's Facts disappear (cascade), the new one appears unanswered and blocks confirmation until answered.
7. **No user Options**: Given a Draft with 0 user Options. Then the form shows the notice and "Volver al Borrador" (Back to the draft); confirming is not possible.
8. **Not editable**: Given a `discarded` or `committed` Dilemma (seeded). When the user opens `/facts/<id>` or calls `confirmFacts`. Then "unavailable" state / `DraftNotEditableError`, no changes.
9. **Leave without confirming**: with unconfirmed answers, back → "¿Salir sin guardar?" (Leave without saving?); "Salir" (Leave) writes nothing.
10. **Gate and bilingual**: without an accepted disclaimer `/facts/1` redirects to `/onboarding`; in EN all form texts appear in English and Option descriptions are not translated.
11. **No network**: throughout the flow `fetch` is never called and no content appears in `console.*` or in errors.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONTEXT.md` (via AGENTS), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md`, `docs/domain-model.md` (Facts, R1–R6, states, edge cases "offline"/"no Options"), `docs/risks-and-open-questions.md` (Q8, by-doubt risks), `docs/architecture/modules.md` (intake section), `docs/specs/dilemma-draft-capture.md`.
- `node scripts/features.mjs show` for this feature, `evaluation-screen`, `llm-facts-prefill`, `llm-proxy-extraction`, `dilemma-discard`.
- `src/engine/facts.ts` (shape of `OptionFacts`/`DilemmaFacts`), `src/engine/validation.ts`, `src/engine/index.ts`.
- `src/db/migrations.ts` (v1: `option` with `UNIQUE (dilemma_id, position)`, `option_sealed`), `connection.ts` (`foreign_keys = ON`), `dilemmaRepository.ts`, `optionRepository.ts`, `records.ts`, `index.ts`.
- `src/intake/drafts.ts`, `errors.ts`, `index.ts`, `components/DilemmaDraftEditor.tsx`, `DraftList.tsx`, `ArchetypeChips.tsx` (accessible radiogroup); `src/components/ui/Chip.tsx`; `app/_layout.tsx`, `app/dilemma/[id].tsx`.
- Tests that pin the schema version or Q8: `src/db/__tests__/migrations.test.ts` (l. 52, 68), `persistence.test.ts` (l. 30, 36), `src/__tests__/startup-database.test.tsx` (l. 45), `src/__tests__/dilemma-draft.test.tsx` (l. 152, 164), `src/intake/__tests__/drafts.test.ts` (l. 176–178 Q8; l. 234–250 `listDrafts` with `toEqual`).

### Existing Patterns To Follow

- React-free service `(db, clock, …)` + `withTransaction` + errors with code and id, without content; components in `src/intake/components/`; thin route in `app/`; `getDatabase()` + `systemClock` in the UI.
- Radios with `accessibilityRole="radiogroup"/"radio"`, `accessibilityState.checked`, selection dot (shape, not just color), 44 pt (`ArchetypeChips`, `LanguageSelector`).
- Flow tests: `renderRouter('./app', { initialUrl })`, `saveDisclaimerAcceptance(0)`, `resetDatabaseForTests()`, `createDraft` for seeding; spies restored one by one (no `jest.restoreAllMocks`).

### Current Gaps

- No Facts storage nor confirmation column; `saveDraft` replaces ids (Q8); the editor only handles Option strings (no id).

## Technical Approach

1. **Migration v2** in `src/db/migrations.ts` (D7), added to `MIGRATIONS` without touching `V1`. No time defaults.
2. **Repositories**: `src/db/optionFactsRepository.ts` (`upsert(optionId, row)` with `INSERT … ON CONFLICT(option_id) DO UPDATE`, `listByDilemma(dilemmaId)` via `JOIN option`); `dilemmaRepository.updateDraftContent` adds `facts_confirmed_at = NULL`; new `dilemmaRepository.markFactsConfirmed(id): boolean` (`UPDATE dilemma SET facts_confirmed_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'`); `DilemmaRecord.factsConfirmedAt: number | null`; `optionRepository.updateUserOption(id, { description, position })` and `deleteUserOptionsExcept(dilemmaId, keepIds)`. SQL always with `?`.
3. **In-place `saveDraft` (D1)**: `DraftInput.options: readonly (string | { id: number; description: string })[]` (string = new Option; compatible with the existing tests). In the transaction: `updateDraftContent` → delete user Options whose id is not kept → move the kept ones to temporary negative positions (`-(i+1)`) and then to the final one (avoids clashes with `UNIQUE (dilemma_id, position)`) → insert new ones. Ids from another Dilemma, of the status quo or repeated → `DraftValidationError('unknown_option')` without writing. `normalizeDraftInput` keeps the id when trimming and drops empty ones (emptying a row = removing it). The editor stores `optionId` in each `OptionField`.
4. **Service `src/intake/facts.ts`** (React-free, imports types from `@/engine`):
   - Types: `FactAnswer<T> = T | 'unknown'`; `OptionFactsAnswers` with each field optional (`undefined` = unanswered), `lMaxText`/`upsideText` string, `ruinDomains`. `FACTS_LIMITS = { textMax: 200 }`.
   - Pure: `applicableFields(answers)` (D5), `missingAnswers(answers): FactField[]`, `validateFactsInput(options, answersByOptionId): FactsValidationCode | null` (`options_required | answer_required | option_mismatch | invalid_answer | text_too_long`).
   - `loadFactsForm(db, dilemmaId)` → `{ dilemma, options: { option, answers }[] (user Options by position, status quo last), confirmedAt } | null` (null if it does not exist or is not `draft`); existing rows → answers (applicable `NULL` → `'unknown'`).
   - `confirmFacts(db, clock, dilemmaId, answersByOptionId)`: validates first; in `withTransaction`: `markFactsConfirmed` (if `false` → `DraftNotEditableError`), checks that the keys match the current Options (otherwise `option_mismatch`), `upsert` of each Option with `null` in what does not apply.
   - `loadConfirmedFacts(db, dilemmaId): DilemmaFacts | null` (null if `facts_confirmed_at` is NULL): `'unknown'`→`null`, `confirmedByUser: true`, `candidateAssumptions: []`. It is the contract for `evaluation-screen`.
   - `listDrafts` adds `factsConfirmed: boolean`. Errors in `src/intake/errors.ts`: `FactsValidationError(code, optionId?)`.
5. **UI**: `src/intake/components/FactsForm.tsx` (loading, loading/unavailable/needsOptions states; intro + note "I don't know is treated with caution"; one `Card` per Option with its description (user content, no `t()`) and `STATU QUO` (STATUS QUO) chip if applicable; questions in R1→R6 order; per-question errors; fixed footer with progress "{{answered}}/{{total}} respuestas" ({{answered}}/{{total}} answers), summary error and `PrimaryButton` "Confirmar Hechos" (Confirm Facts); `usePreventRemove`), `FactQuestion.tsx` (label, hint, radiogroup of chips with "I don't know"; multi variant for domains), `TextField` for texts with `maxLength`. Editor: "Facts" section (D9). `DraftList`: chip.
6. **Route** `app/facts/[id].tsx` (thin, same `parseId` as `dilemma/[id]`) + `<Stack.Screen name="facts/[id]" options={{ title: t('facts.title') }} />` inside `Stack.Protected`.

## Expected File Changes

- `src/db/migrations.ts` (v2), `src/db/optionFactsRepository.ts` (create), `dilemmaRepository.ts`, `optionRepository.ts`, `records.ts`, `index.ts` — modify.
- `src/intake/facts.ts` (create), `drafts.ts`, `errors.ts`, `index.ts` — modify; `src/intake/components/{FactsForm,FactQuestion}.tsx` (create), `DilemmaDraftEditor.tsx`, `DraftList.tsx` — modify.
- `app/facts/[id].tsx` (create), `app/_layout.tsx` — modify.
- `src/i18n/locales/es.ts`, `en.ts` — keys `facts.*` and `intake.facts*`.
- Tests: `src/intake/__tests__/facts.test.ts` (create), `src/__tests__/facts-form.test.tsx` (create), `src/db/__tests__/repositories.test.ts`, `migrations.test.ts`, `sealed-immutability.test.ts` (extend). Explicit adjustments (not relaxations): schema version 1→2 in `migrations.test.ts`, `persistence.test.ts`, `startup-database.test.tsx`, `dilemma-draft.test.tsx` (`'[db] schema v2 -> v2'`); in `drafts.test.ts` the Q8 assertion is inverted (ids kept) and `listDrafts` includes `factsConfirmed`.
- Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (Q8 already marked as decided at planning), `PROGRESS.md`, `feature_list.json`, `docs/evidence/facts-manual-form/`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens), `1_decision_intake.png` ("add editable Extracted Facts form"). No "% Conf", no probabilities.
- Answer chips: neutral pill, selected with `primary` border + dot (shape, not just color); "I don't know" same as the rest (no coral or amber: the form is not a Signal). Errors with `colors.error`. `STATU QUO`/`HECHOS CONFIRMADOS` chips with `neutral` tone. Progress in mono `labelMd`.
- States: loading, unavailable, no user Options, empty, partially answered with errors, confirming, reopened with answers, conditionals visible/hidden, leave dialog; editor with "Pending"/"Confirmed"/"Save first". `font_scale` 1.3 without truncation (ES is longer). No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — schema v2 (`option_facts`, `facts_confirmed_at`), `src/intake/facts.ts`, route `facts/[id]`; header status.
- `docs/architecture/modules.md`: update the intake/db section (Q8 in place, facts API).
- `CONSTRAINTS.md`: update — MUST write Facts only with `status = 'draft'` in the `WHERE` of `markFactsConfirmed` and in the same transaction as the rows; MUST clear `facts_confirmed_at` in every `updateDraftContent`; MUST NOT delete and re-insert Options of a Dilemma with Facts (stable identity by id); MUST map "I don't know" to `null`, never to a value.
- `AGENTS.md`: not needed (workflow unchanged).
- `docs/domain-model.md`: update — Facts entity (per-Option persistence, confirmation cleared on edit, conditional questions); "offline" edge cases.
- `docs/risks-and-open-questions.md`: Q8 and the by-doubt mitigation already recorded as decided by the planner; the implementer only adjusts if something changes.

## Product Rules Impact

- Deterministic Engine; the LLM only extracts: **applies** — `src/engine/` is not touched; the form does not classify nor show classes; "I don't know" arrives as `null` (`loadConfirmedFacts` test + negative 4). `ENGINE_VERSION` unchanged.
- Ventana without Pre-mortem/Containment/L_max: n/a (commitment); the L_max text here is informational.
- Immutable Sealed Reasoning: **applies** — trigger `option_facts_sealed` (test in `sealed-immutability.test.ts`); no writes on `committed` Dilemmas are exposed.
- No invented probabilities: **applies** — only the count of the user's answers; no percentages.
- Content on device: **applies** — no `fetch`, `console.*`, AsyncStorage nor content in routes/errors (privacy and `fetch` tests).
- Crisis: n/a (`crisis-signal-interruption`; the text is already persisted locally since `dilemma-draft-capture`).
- i18n: **applies** — new keys `facts.{title,intro,doubtNote,progress,confirm,confirming,confirmed,needsOptions.{body,back},missing,unavailable.*,answers.{yes,no,unknown},questions.<field>.{label,hint,…values}}`, `intake.facts.{section,pending,confirmed,open,review,saveFirst}`, `intake.factsConfirmedChip`, `facts.errors.<code>`, `intake.errors.unknown_option`.
- `CONSTRAINTS.md` rules touched: `Clock` (dates), `?` parameters, new migration without editing v1, no time defaults, sealing triggers, routes in `Stack.Protected`, no content outside `antifragile.db`, editing only in `draft`, `null` never defaulted in the Engine, i18n and tokens/44 pt, `await` on `renderRouter`/`fireEvent`.

## Implementation Plan

1. Migration v2 + repositories + schema/sealing/repo tests; adjust version in tests.
2. In-place `saveDraft` + invalidation; editor with ids; invert the Q8 assertion.
3. `src/intake/facts.ts` + errors + unit tests (including compatibility with R1–R6).
4. ES/EN keys; `FactQuestion`, `FactsForm`; section in the editor; chip in `DraftList`; route and `_layout`.
5. `src/__tests__/facts-form.test.tsx`; negatives; `./init.sh`; emulator (including airplane mode); docs and evidence.

## Implementation Tasks

- [ ] v2 with `option_facts`, `facts_confirmed_at`, `option_facts_sealed`; `no-db-time-defaults` green.
- [ ] `optionFactsRepository`, `markFactsConfirmed`, `updateDraftContent` with clearing, `updateUserOption`, `deleteUserOptionsExcept`.
- [ ] In-place `saveDraft` (temporary negative positions) + `unknown_option`.
- [ ] `facts.ts` (applicability, missing, validate, load, confirm, `loadConfirmedFacts`).
- [ ] UI, route, i18n; color and literal guards green.
- [ ] Flow tests, negatives, emulator, docs, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `./init.sh` → exit 0 (list check + typecheck + lint + all suites; the 599 previous tests green except the explicit adjustments listed).
- `src/intake/__tests__/facts.test.ts` (`node:sqlite` + real migrations + `createFixedClock`): D5 applicability table; `missingAnswers` per field; happy `confirmFacts` (rows, Clock dates, `status` stays `draft`); each error code without writing; `discarded`/`committed` → `DraftNotEditableError` without changes; reopen with `'unknown'`; Q8: renaming keeps id and Facts and clears confirmation, removing deletes in cascade, adding leaves it unanswered; `loadConfirmedFacts` → goes through `classifyReversibility`, `classifyAsymmetry`, `classifyBarbell`, `classifyViaNegativa`, `classifyLindy` and `classifySkinInTheGame` without `EngineInputError`, and "I don't know" in R1 gives a Ventana by doubt; spied `console.*` without content.
- `src/__tests__/facts-form.test.tsx` (`renderRouter`): **"cannot confirm with required fields empty"** (scenario 2: tap with everything empty and with a single pending question → visible error, questions marked, `COUNT(*) FROM option_facts` = 0 and `facts_confirmed_at` NULL; after answering the last one → confirms and returns to the editor with "Hechos confirmados" (Facts confirmed)); scenarios 1, 3, 5–10; `global.fetch` replaced with `jest.fn()` and `expect(fetch).not.toHaveBeenCalled()` throughout the flow (automatic coverage of offline mode).
- Extend `repositories.test.ts`, `migrations.test.ts` (v1→v2 on a v1 database with data: existing rows end up with `facts_confirmed_at` NULL) and `sealed-immutability.test.ts` (`UPDATE`/`DELETE` of `option_facts` with a `committed` Dilemma aborts).
- **Manual test in airplane mode** (Android emulator + Expo Go; iOS not verifiable): `npx expo start --android`; with the bundle already loaded, enable airplane mode (`adb shell cmd connectivity airplane-mode enable`, check `adb shell settings get global airplane_mode_on` = 1); create a Draft with 2 Options → "Completar Hechos" (Complete Facts) → try to confirm empty (error) → answer (including some "I don't know") → confirm → editor "Hechos confirmados" (Facts confirmed) → Intake with chip; rename an Option and save → form prefilled and pending. Repeat the form in EN and with `font_scale` 1.3. Limitation: a cold start without network is not representative with Expo Go (it needs Metro); persistence across restarts is covered by the file-backed SQLite test of `dilemma-draft-capture`, and here a `force-stop` with network after disabling airplane mode is enough. Record if Metro disconnects.

### Negative Checks

1. Remove `affectsOthers` from the required ones in `missingAnswers` → `facts.test.ts` and the required-fields component test fail.
2. Remove `facts_confirmed_at = NULL` from `updateDraftContent` → scenario 5 fails (unit and flow).
3. Go back to deleting and re-inserting in `saveDraft` → the Q8 tests fail (id and Facts kept).
4. Map `'unknown'` to `false` in `loadConfirmedFacts` → the `null`/Ventana-by-doubt test fails.
5. Remove `AND status = 'draft'` from `markFactsConfirmed` → the `discarded` test fails.
6. `console.log` of `lMaxText` in `confirmFacts` or a `fetch('https://example.com')` in `FactsForm` → privacy / `fetch` not called fail.
7. Declare `facts/[id]` outside `Stack.Protected` → the gate fails. 8. Literal `'Confirmar Hechos'` → `no-hardcoded-ui-strings` fails.

## Evidence To Capture

- `./init.sh` output (suites/tests); result (number of failing tests) of each negative and clean tree after reverting.
- Screenshots in `docs/evidence/facts-manual-form/`: `airplane-mode-on.png`, `facts-empty-errors-es.png`, `facts-filled-es.png`, `editor-facts-confirmed-es.png`, `intake-confirmed-chip-es.png`, `facts-prefilled-after-edit-es.png`, `facts-en.png`, `facts-font-scale-1.3.png`.
- `feature_list.json` (evidence), session in `PROGRESS.md` (close the `facts-manual-form` obligation and leave the prompt one for `llm-proxy-extraction`/`llm-facts-prefill`).

## Validator Checklist

- [ ] No Engine run, no `evaluated`, no LLM/network, no changes in `src/engine/`.
- [ ] v1 intact; v2 contiguous; no time defaults; sealing trigger tested.
- [ ] Q8: stable ids, cascade on removal, confirmation cleared on edit.
- [ ] Cannot confirm with applicable questions unanswered; "I don't know" → `null`; conditionals per D5.
- [ ] Writes only in `draft` (`WHERE` clause) and in one transaction; Clock dates; parameterized SQL.
- [ ] No content in logs, network, routes or errors; protected route; ES/EN; 44 pt; tokens.
- [ ] Adjustments to previous tests limited to those listed; negatives run; airplane-mode evidence.
- [ ] Docs, `feature_list.json` and `PROGRESS.md` updated.

## Risks

- Long form (up to 10 questions × 6 Options): risk of abandonment; mitigated by conditionals and by the future prefill. Validate in beta.
- Renaming an Option until its meaning changes keeps its Facts: mitigated by D2 (re-confirmation required with the prefilled form).
- `withTransaction` without a mutex: the button is disabled while confirming.
- Airplane mode with Expo Go depends on Metro: the manual test is done with the bundle loaded; an offline cold start remains unverified until there is a build.

## Implementation notes (implementer, 2026-12-02)

Decisions taken during implementation (non-interactive session; option closest to the spec) and minor deviations:

- **Sealing trigger split in two**: SQLite does not allow one trigger for both `UPDATE` and `DELETE`; `option_facts_sealed` is implemented as `option_facts_sealed_update` and `option_facts_sealed_delete` (same `RAISE(ABORT, 'sealed_reasoning_immutable')`). Deleting the whole committed Dilemma in cascade still works (test in `sealed-immutability.test.ts`), required for `delete-all-data`.
- **Editor button**: "Revisar Hechos" (Review Facts) only when they are confirmed; "Completar Hechos" (Complete Facts) in any other case (also if there are saved answers but the confirmation was cleared on edit).
- **`deleteUserOptionsByDilemma` is kept** in `optionRepository` (`saveDraft` no longer uses it; its tests still exercise it).
- **Negative 4** is applied in `toOptionFacts` of `loadConfirmedFacts` (`?? false` on `affectsOthers`, `?? 'yes'` on `reversibility`), because "I don't know" already reaches that function as a database `NULL`. **Negative 5** is only detected by `repositories.test.ts`: `confirmFacts` also checks `draft` with `loadFactsForm` before the transaction (defense in depth), so the service never reaches `markFactsConfirmed` with a non-`draft` Dilemma.
- **Explicit adjustments to previous tests** (in addition to those listed): `factsConfirmedAt: null` in the `toEqual` assertions of `DilemmaRecord` (`repositories.test.ts`, `drafts.test.ts`); list of functions exposed by the repositories (+`markFactsConfirmed`, `updateUserOption`, `deleteUserOptionsExcept`); in `migrations.test.ts` the "next version" test migrations go from v2 to v3 and the v1 test applies only `MIGRATIONS.slice(0, 1)`. The Q8 assertion in `drafts.test.ts` now passes `{ id, description }` and checks that id and `created_at` are kept.
- **Manual test in airplane mode** (Android emulator + Expo Go 58.0.6; `expo start --android` updated Expo Go from 58.0.5): with the bundle loaded and `airplane_mode_on = 1` (ping to 8.8.8.8 100 % lost) the flow create Draft → "Completar Hechos" (Complete Facts) → confirm empty (error) → answer (with an "I don't know" that opens the magnitude) → confirm → editor "Hechos confirmados" (Facts confirmed) → chip in Intake → rename and save → form prefilled and "Pendientes" (Pending confirmation) was walked through; also in EN. Changing `font_scale` makes Expo Go reload the bundle and, without network, it fails ("Failed to download remote update", `expo-go-reload-offline-limitation.png`): an Expo Go limitation, not the app's; the `font_scale` 1.3 screenshot was taken after disabling airplane mode (the data persisted after the reload).
