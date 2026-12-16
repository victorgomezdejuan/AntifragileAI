# Feature Implementation Spec: The user updates their Assumptions and Validity is recomputed

## Source Feature

- `id`: assumption-checkin
- `area`: tracking
- `depends_on`: active-decisions-list (accepted). Actual base: `12ebad4` (`origin/main`, schema v3).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (verification: "Test table of the Validity rule (docs/domain-model.md)", "Test: Validity is never directly editable")
- Branch `feature/assumption-checkin`. Can run in parallel with `blind-review-record` (see risks).

## Goal

From the **Active** tab, pressing a Decision Card opens its **Assumption Check-in** (`/checkin/[id]`). The screen lists the Decision's Assumptions (text, Key/Secondary weight, current state) and, for each one, an **Intact / Weakened / Broken** selector. While the user marks them, they see the **resulting Validity** (Fresh/Aging/Stale) derived in memory with `deriveValidity`. "Save Check-in" writes, in **one** transaction, the new state of each changed Assumption and a history row (`assumption_change`, `source = 'checkin'`). On return, the Active card reflects the new Validity. Validity is never stored or edited: it is only derived.

## Non-Goals

- Check-in notifications or reminders, "Check-in due", date of the last Check-in (`checkin-reminders`).
- Reevaluation alert with keep / revert / reopen actions (`stale-reevaluation`): here only an informational note when it becomes Stale.
- Notes or free text in the Check-in (D6): no new user text, no migration.
- Manual state editing outside the Check-in (`source = 'manual'`), editing text/weight or adding/removing Assumptions.
- Showing the change history in the UI (it is stored; showing it is left for later).
- Showing Success Criterion, Initial Confidence, L_max, Pre-mortem, Containment, Barbell parts, sealed Facts/Evaluation or dates.
- Migration v4, new store, network or LLM.

## Job Story

When the environment of a Decision I committed has changed,
I want to mark which Assumptions are still intact, which have weakened and which have broken,
so I can see immediately whether the Decision is still Fresh or is rotting, without being able to touch up my sealed reasoning.

## Users And Permissions

- Local user with the disclaimer accepted: the only actor. The new route `checkin/[id]` is declared inside `<Stack.Protected guard={accepted}>` in `app/_layout.tsx`. Parameter: only the Decision's numeric id.

## Planner decisions (non-interactive session, recommended option)

- **D1 — Assumption transitions [human review]** (`docs/domain-model.md`: `Intact ⇄ Weakened → Broken`): allowed `intact → weakened`, `weakened → intact`, `intact → broken`, `weakened → broken`. **`broken` is terminal** (no way out). Same state = no change (nothing is written). Pure function `isAllowedTransition(from, to)` in `src/tracking/checkin.ts`, used by the service and the UI. Direct `intact → broken` is allowed ("Decay" scenario: a Check-in at 14 days may find it broken without going through Weakened).
- **D2 — Which Decisions accept a Check-in**: `status IN ('active','pending_review')` (the same ones Active lists) **and** without a recorded Actual Outcome (`NOT EXISTS (SELECT 1 FROM blind_review WHERE decision_id = ? AND recorded_at IS NOT NULL)`), defensive against `blind-review-record` in parallel. Any other Decision → "unavailable" screen without a selector.
- **D3 — Closed Check-in DTO [human review]**: `loadCheckin(db, decisionId)` returns `{ status: 'ready'; view: CheckinView } | { status: 'unavailable' } | { status: 'not_found' }` (`unavailable` = does not meet D2, no data), with `CheckinView = { decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, assumptions: { id, position, text, weight, state }[] }` and **nothing else**. This is the exception that `CONSTRAINTS.md` already anticipates ("except what the Check-in/Active features explicitly enable regarding the state of Assumptions"): without the Assumption's text its state cannot be marked. Never Criterion, Confidence, L_max, Pre-mortem, Containment, Barbell (not even `hasBarbell`), sealed Facts/Evaluation or dates. Validity does not travel in the DTO: the screen derives it with `deriveValidity` over the states (persisted or selected).
- **D4 — Guarded write (closes the "future writers" obligation for this feature)**: `saveCheckin(db, clock, decisionId, changes: { assumptionId, state }[])`:
  1. Validates outside the transaction: non-empty list (`empty`), unique ids (`invalid_input`), states from the set.
  2. In **one** `withTransaction`: reads the Decision and the Assumptions; `not_found` if it does not exist; `not_in_progress` if it does not meet D2; `invalid_input` if an `assumptionId` does not belong to that Decision; discards same-state changes (if none remain → `empty`); `invalid_transition` if `!isAllowedTransition(current, next)`.
  3. For each change, `assumptionRepository.changeState({ assumptionId, decisionId, from, to, source: 'checkin', changedAt })` runs `UPDATE assumption SET state = ?, updated_at = ? WHERE id = ? AND decision_id = ? AND state = ? AND EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active','pending_review')) AND NOT EXISTS (… blind_review recorded_at IS NOT NULL)` and, only if `changes === 1`, `INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at)`. If `changes === 0` it throws `state_conflict` (ROLLBACK of everything).
  - `changedAt = clock.now().getTime()` (same instant for the whole Check-in). Does not touch `decision` or any sealed field. No migration: `assumption.state`/`updated_at` are not in `assumption_sealed` and `assumption_change` is append-only (v1).
- **D5 — Errors**: `CheckinError` in `src/tracking/errors.ts` with `code: 'not_found' | 'not_in_progress' | 'empty' | 'invalid_input' | 'invalid_transition' | 'state_conflict'` and no content (no Assumption texts). The UI shows one i18n message per code, `accessibilityRole="alert"`, no `console`.
- **D6 — No free text**: the Check-in has no notes. That is why the `src/safety` crisis gate **does not apply** (no new text is analyzed or stored). A feature that adds notes must pass them through `hasCrisisSignal` before writing and add its column/table in a v4 migration.
- **D7 — Screen UI** (`src/tracking/components/CheckinScreen.tsx`):
  - Header: class chip (as in Active), chosen Option (`headlineSm`), Dilemma text (`numberOfLines={2}`).
  - "Validity after the Check-in" row: chip `checkin-validity` with `deriveValidity(selected states)` (Active tones: convex/heuristic/ruin). It is **not pressable** and has no control role.
  - One card per Assumption in `position` order: user text (untranslated), weight chip (`commit.assumptions.weightKey` / `weightSecondary`, `neutral` tone), and a `radiogroup` with three `radio`s (`checkin-assumption-<id>-intact|weakened|broken`, height ≥ 44, segmented style like the weight in `CommitCanicaScreen`, selected with the neutral `selected` style). Options not allowed by D1 → `disabled` + `accessibilityState.disabled`. An Assumption that is already `broken` shows its whole selector disabled and the note `checkin.brokenFinal`.
  - When `broken` is selected (pending change) the note `checkin.brokenWarning` appears ("Roto es definitivo…" / "Broken is final…").
  - `PrimaryButton` "Guardar Check-in" (Save Check-in) (`checkin-save`) disabled with no pending changes, with the hint `checkin.noChanges`. Disabled while saving.
  - After saving: reloads from the database, shows `checkin.saved` (`accessibilityLiveRegion="polite"`) and the Validity derived from what was persisted; if it is Stale, note `checkin.staleNote` (coral text allowed: Stale) without actions. `GhostButton` "Volver a Activas" (Back to Active) (`router.back()`).
  - States: loading, `unavailable`/`not_found` (`checkin.unavailable`), load error (`checkin.loadError`).
- **D8 — Entry from Active**: `ActiveDecisionCard` becomes a `Pressable` (`accessibilityRole="button"`, `accessibilityLabel={t('activeDecisions.card.a11yCheckin', { option })}`, `testID` `active-decision-<id>` kept) that runs `router.push({ pathname: '/checkin/[id]', params: { id: String(id) } })`. Active already refreshes with `useFocusEffect`.
- **D9 — Coral**: only the Stale chip, the Ventana band/chip and the Stale note. Weakened/Broken in the segments use neither coral nor amber (neutral); the risk color is carried by the Validity chip.

## Acceptance Scenarios

### Scenario 1: Validity table (service + screen)
Given an `active` Decision with Assumptions `key intact` + `secondary intact`
When the user opens its Check-in and marks combinations
Then the Validity shown follows the table: all intact → FRESH; `secondary weakened` → AGING; `key weakened` → AGING; `secondary broken` → AGING; `key broken` → STALE; `key broken` + `secondary weakened` → STALE. (The full `deriveValidity` table lives in `validity.test.ts`; here the cases derived from states saved by `saveCheckin` are added.)

### Scenario 2: saving a Check-in with Decay
Given the Decision from scenario 1 and Active showing FRESH
When the user marks the Key Assumption as Broken and presses "Guardar Check-in" (Save Check-in)
Then the Assumption is `broken` in the database, there is one `assumption_change` row (`intact → broken`, `checkin`, `changed_at` = clock), `checkin.saved` and the Stale note appear; on return, the Active card shows STALE.

### Scenario 3: several changes in one transaction
Given Assumptions `key intact`, `secondary intact`, `secondary weakened`
When the user marks the first as Weakened and the third as Intact and saves
Then two history rows are written with the same `changed_at`; the second Assumption has no row; Validity AGING.

### Scenario 4: Broken is terminal
Given a `broken` Assumption
Then its selector is disabled with `checkin.brokenFinal`; `saveCheckin` with `broken → intact` or `broken → weakened` throws `invalid_transition` and writes nothing.

### Scenario 5: no changes
Given nothing marked differently from the current state
Then "Guardar Check-in" (Save Check-in) is disabled; `saveCheckin` with `[]` or only same-state changes throws `empty`.

### Scenario 6: Decision unavailable
Given a `reviewed`/`archived`/`reverted` Decision, or a `pending_review` one with non-null `blind_review.recorded_at`, or a nonexistent id
Then `/checkin/<id>` shows `checkin.unavailable` without selectors; `saveCheckin` throws `not_in_progress` / `not_found` and writes nothing.

### Scenario 7: conflict and atomicity
Given two changes, the second with an `assumptionId` from another Decision (or an Assumption whose state changed between loading and saving)
Then `saveCheckin` throws `invalid_input` / `state_conflict` and **no** Assumption or history changes (ROLLBACK).

### Scenario 8: Validity never editable
Then no table has a Validity column (`PRAGMA table_info` of all tables without `validity`), `src/db/` does not contain the word `validity`, `saveCheckin` does not accept Validity (only `{ assumptionId, state }`), the screen's Validity chip is neither pressable nor `radio`/`button`, and the Active card only navigates.

### Scenario 9: anti-hindsight shield
Given sentinel texts in Criterion, L_max, Pre-mortem, Containment and Barbell parts
Then no Check-in `Text` contains them; `Object.keys` of `CheckinView` and of each Assumption are exactly those of D3; no `%` or Confidence.

### Scenario 10: language
Given EN
Then titles, states, buttons, notes and errors come from the EN catalog; the text of Assumptions, Option and Dilemma is not translated.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (obligations: derived Validity, closed DTO, writers without an INSERT trigger, crisis gate, `deleteAllData`, v4 migration), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Assumption, Check-in, Validity), `docs/domain-model.md` (Assumption state machine, Validity, Reevaluation), `docs/risks-and-open-questions.md` (Active D1–D11), `DESIGN.md` (screens table: "Active Decisions + Check-in"), `docs/design/source/stitch/3_active_decisions_dashboard.html` (structure only).
- `src/db/migrations.ts` (v1: `assumption`, the `assumption_sealed` trigger excludes `state`/`updated_at`; `assumption_change` append-only with `source IN ('checkin','manual')`; current v3), `src/db/assumptionRepository.ts` (`listByDecision`, `listChangesByAssumption`, no state writer), `src/db/decisionRepository.ts` (`listByStatus`), `src/db/records.ts`, `src/db/testing/fixtures.ts`, `src/db/__tests__/sealed-immutability.test.ts`.
- `src/tracking/validity.ts`, `activeDecisions.ts` (`READ_ONLY_CLOCK`), `index.ts`, `components/ActiveDecisionCard.tsx` (not pressable), `src/__tests__/active-decisions.test.tsx` (seeds with `CENTINELA-SUPUESTO`).
- `src/decision/components/CommitCanicaScreen.tsx` (segmented weight `radiogroup` selector, `getDatabase()`, `systemClock`), `app/commit/[id].tsx` (thin route with `useLocalSearchParams`), `app/_layout.tsx` (protected routes), `src/i18n/locales/es.ts` (`activeDecisions.*`, `commit.assumptions.weight*`), `src/privacy/__tests__/deleteAllData.test.ts`, `src/privacy/testing/seedUserData.ts`.

### Existing Patterns To Follow

- Service without React with `db` + `Clock`, `withTransaction`, errors with a code; components in `src/<feature>/components/`; thin route in `app/`.
- Writes with the state in the `WHERE` of the `UPDATE` itself inside the transaction (`markCommitted`, `markEvaluated`).
- `useFocusEffect` with an `active` flag; errors without logging.

### Current Gaps

- There is no writer of Assumption states nor of `assumption_change`; on device only Fresh exists.
- There is no record of a "Check-in without changes" (there is no Check-ins table): `checkin-reminders` will need it.

## Technical Approach

1. `assumptionRepository.changeState(...)` (D4, guarded; returns `boolean`). No other write function.
2. `src/tracking/checkin.ts`: `ASSUMPTION_STATES`, `isAllowedTransition`, `loadCheckin` (D3 DTO, `READ_ONLY_CLOCK` or reuse the one in `activeDecisions.ts`), `saveCheckin` (D4). `src/tracking/errors.ts` (`CheckinError`). Export in `index.ts`.
3. `CheckinScreen` (+ optional `AssumptionStateSelector` in `src/tracking/components/`), route `app/checkin/[id].tsx` and `Stack.Screen name="checkin/[id]"` with `title: t('checkin.title')`.
4. Pressable `ActiveDecisionCard` (D8).
5. i18n, tests, docs.

## Expected File Changes

- `src/tracking/checkin.ts`, `src/tracking/errors.ts`, `src/tracking/components/CheckinScreen.tsx` (and `AssumptionStateSelector.tsx` if split out) — create.
- `src/tracking/index.ts`, `src/tracking/components/ActiveDecisionCard.tsx` — modify.
- `src/db/assumptionRepository.ts` — modify: `changeState`; update the header comment.
- `app/checkin/[id].tsx` — create; `app/_layout.tsx` — modify.
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- Tests: `src/tracking/__tests__/checkin.test.ts` (create), `src/tracking/__tests__/validity.test.ts` (no changes unless a case from the `docs/domain-model.md` table is missing), `src/db/__tests__/repositories.test.ts` (modify: `changeState`), `src/__tests__/assumption-checkin.test.tsx` (create, `renderRouter`), `src/__tests__/active-decisions.test.tsx` (modify: the card navigates to the Check-in), `src/privacy/testing/seedUserData.ts` + `deleteAllData.test.ts` (modify: seed an `assumption_change` row and require `assumption_change` in the list of tables non-empty before and empty after).
- Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`, `docs/evidence/assumption-checkin/`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (16px cards, mono pill chips, ≥ 44pt, restricted coral) and mockup 3 only as a structural reference ("Assumption Audit"); no R_c, P(RUIN), "decay telemetry" or figures.
- States: loading, unavailable, load error, editing, saving, saved (Fresh/Aging/Stale), save error by code, locked Broken Assumption. ES is longer: segments wrap or stack (`flexWrap`), no fixed widths; the Assumption text is not truncated.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/tracking` no longer "only reads": it writes Assumption states and history (`checkin.ts`), it still depends only on `src/db`; route `checkin/[id]`; data inventory: `assumption_change` is written from this feature (in `antifragile.db`, covered by `wipeDatabase`).
- `CONSTRAINTS.md`: update — (a) shield rule: spell out the Check-in exception (closed `CheckinView`: text, weight and state of the Assumptions in addition to what Active shows; nothing else; guarded by `checkin.test.ts` and `assumption-checkin.test.tsx`); (b) new rule: change an Assumption's state only with `saveCheckin`/`changeState`, with the previous state and the Decision's in-progress status (D2) in the `WHERE` of the `UPDATE` itself and the `assumption_change` row in the same transaction; `broken` is terminal; never without history.
- `AGENTS.md`: not needed — neither the workflow nor the product rules change.
- `docs/architecture/modules.md`: update — `src/tracking/` section (checkin, errors, screen) and `changeState` in `src/db`.
- `docs/domain-model.md`: update — concrete transitions (D1), Decisions that accept a Check-in (D2), Check-in without notes (D6).
- `docs/risks-and-open-questions.md`: update — decisions D1–D9 (D1 and D3 **[human review]**).
- `PROGRESS.md`: rewrite the "future writers" obligation (`assumption-checkin` does not insert into `option_facts`/`assumption`; its `UPDATE` is guarded); add to the `checkin-reminders` obligations that there is no record of a Check-in without changes (possible table in v4).

## Product Rules Impact

- Deterministic Engine / LLM does not classify: n/a (neither Engine nor LLM; the class is the sealed one).
- Ventana without Pre-mortem/Containment/L_max: n/a (nothing is committed).
- Sealed Reasoning immutable and hidden: **applies**. Only `assumption.state`/`updated_at` change (allowed by `assumption_sealed`); closed DTO D3; exact-keys and sentinel-text guards; negative check on the trigger.
- No invented probabilities: **applies**. No Confidence or `%`; qualitative Validity.
- Content off the device: **applies**. No network (watched `fetch` in the flow test), no `console`, errors without text, route parameter only the id.
- Crisis: n/a per D6 (no new text). If notes are added, `CONSTRAINTS.md` applies (`src/safety` gate).
- i18n ES/EN: **applies**. New keys: `checkin.title`, `checkin.validityLabel`, `checkin.assumptionsLabel`, `checkin.state.{intact,weakened,broken}`, `checkin.a11yState` (`{{n}}`), `checkin.brokenWarning`, `checkin.brokenFinal`, `checkin.noChanges`, `checkin.save`, `checkin.saved`, `checkin.staleNote`, `checkin.back`, `checkin.unavailable`, `checkin.loadError`, `checkin.errors.{not_found,not_in_progress,empty,invalid_input,invalid_transition,state_conflict}`, `activeDecisions.card.a11yCheckin` (`{{option}}`). Reused: `activeDecisions.validity.*`, `evaluation.class.*.chip`, `intake.statusQuoChip`, `commit.assumptions.weightKey|weightSecondary`.
- `CONSTRAINTS.md` rules touched: anti-hindsight shield; Validity derived with `deriveValidity` and never persisted/editable; sealing triggers not relaxed and repositories without editing of sealed data; new writers with the state in the `WHERE` (there is no INSERT trigger; nothing is inserted into `assumption`/`option_facts` here); do not nest `withTransaction`; injected `Clock`; SQL with `?`; no time defaults; do not edit published migrations (there is no migration); route in `Stack.Protected`; nothing in `app/` except routes; colors/typography from `@/theme`, coral only Ventana/Stale, ≥ 11px, no `fontWeight` with Inter; i18n and untranslated user text; `deleteAllData` covers every store (no new one here; `assumption_change` coverage is added); crisis gate for new text (n/a per D6); `await` on `renderRouter`/`fireEvent`.

## Implementation Plan

1. `changeState` + repository tests (state guard and Decision guard).
2. `checkin.ts` + `errors.ts` + service tests (transitions, D2, atomicity, DTO).
3. ES/EN i18n.
4. `CheckinScreen`, route, `_layout`, pressable card.
5. `renderRouter` test and adjustment of `active-decisions.test.tsx`; `deleteAllData` coverage.
6. Negative checks, `./init.sh`, emulator, docs and evidence.

## Implementation Tasks

- [ ] `assumptionRepository.changeState` with a guarded `WHERE` (D4) + history `INSERT` only if `changes === 1`.
- [ ] `isAllowedTransition` (full 3×3 table) and `ASSUMPTION_STATES`.
- [ ] `loadCheckin` (D3 `ready`/`unavailable`/`not_found` result, exact DTO, Assumptions by `position`).
- [ ] `saveCheckin` (validation, single transaction, D5 codes).
- [ ] `CheckinScreen` (D7), `app/checkin/[id].tsx`, `Stack.Screen`, pressable `ActiveDecisionCard` (D8).
- [ ] ES/EN i18n keys.
- [ ] Tests: `checkin.test.ts`, `repositories.test.ts`, `assumption-checkin.test.tsx`, `active-decisions.test.tsx`, `deleteAllData`.
- [ ] Docs and evidence.

## Verification Plan

- Unit: `npx jest src/tracking src/db` — `isAllowedTransition` (9 pairs), `saveCheckin` (scenarios 2–7 on `node:sqlite` with `createFixedClock`), `loadCheckin` (exact keys, order by `position`, D2), Validity derived after saving (scenario 1), non-persisted Validity guards (scenario 8: `PRAGMA table_info` of all tables in `sqlite_master` and reading the `src/db/` sources without `validity`).
- Flow (`src/__tests__/assumption-checkin.test.tsx`, `renderRouter`, real database, `fetch` mock checked as not called): Active → press card → Check-in → mark Key as Broken → live STALE Validity → save → `checkin.saved` + Stale note → go back → STALE card (scenario 2); button disabled without changes (5); Broken locked (4); unavailable (6); sentinels absent and no `%` (9); EN (10). `accessibilityState` of radios and `disabled`.
- `npx jest src/__tests__/active-decisions.test.tsx src/privacy` green.
- Gate: `./init.sh` exit 0 (feature list + `npm run typecheck` + `npm run lint` + `npm test`); guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `no-db-time-defaults`, `sealed-immutability` not relaxed.
- Android emulator + Expo Go (`npx expo start --android`; starting Metro once regenerates the typed routes), ES and EN: commit a Canica; in Active press the card; mark a Secondary as Weakened → AGING → save → Active AGING; new Check-in, Key Broken → STALE → save → Stale note and Active STALE; reopen and see the Broken one locked. Screenshots in `docs/evidence/assumption-checkin/` (`checkin-edit-es.png`, `checkin-stale-saved-es.png`, `activas-stale-es.png`, `checkin-broken-locked-es.png`, `checkin-edit-en.png`). iOS not verifiable (no macOS). If Expo Go has a database from another branch with a different schema: `adb shell pm clear host.exp.exponent`.

### Negative Checks

Apply, run, watch it fail (note the number of tests) and revert:

1. Allow `broken → intact` in `isAllowedTransition` → the transitions table and scenario 4 fail.
2. Remove `AND state = ?` (or the Decision status condition) from the `changeState` `UPDATE` → the repository's `state_conflict` / `not_in_progress` tests fail.
3. Insert the history outside the transaction (or before checking `changes`) → the scenario 7 atomicity test fails.
4. Add `successCriterion` (or `hasBarbell`) to `CheckinView` and render it → exact keys and sentinels fail.
5. Add a `setValidity` method to `src/db/decisionRepository.ts` (or a query that mentions `validity`) → the scenario 8 source guard fails; make the `CheckinScreen` Validity chip a `Pressable` with `accessibilityRole="button"` → the non-pressable chip test fails.
6. Compute the screen's Validity with custom logic (e.g. only looking at Key Assumptions) instead of `deriveValidity` → the `secondary broken` → AGING case of scenario 1 fails.
7. UI literal in `CheckinScreen` → `no-hardcoded-ui-strings` fails.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), count of new tests, result of each negative check and ES/EN screenshots in `docs/evidence/assumption-checkin/evidence.md`; validation line in `feature_list.json`; session entry in `PROGRESS.md`.

## Validator Checklist

- [ ] Scope: no reminders, Reevaluation with actions, notes, manual editing, history in UI or migration.
- [ ] Scenarios 1–10 covered by green tests.
- [ ] D1 transitions (Broken terminal) in service and UI.
- [ ] Write in one transaction, guarded `WHERE` (previous state + Decision in progress + no Actual Outcome), `checkin` history per change.
- [ ] Closed `CheckinView`; no sealed text except Assumption text/weight/state; no `%`.
- [ ] Validity only derived (`deriveValidity`), not persisted or editable.
- [ ] Coral only Ventana/Stale; `@/theme` tokens; segments ≥ 44pt with accessible roles.
- [ ] Route in `Stack.Protected`, only id in parameters, no network or `console`.
- [ ] `deleteAllData` covers `assumption_change` in its test.
- [ ] Negative checks fail and the tree is unchanged after reverting; guards not relaxed; `./init.sh` exit 0.
- [ ] `feature_list.json`, `PROGRESS.md` and durable docs updated; ES/EN screenshots.
