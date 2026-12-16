# Feature Implementation Spec: A Stale Decision offers to keep, revert or reopen

## Source Feature

- `id`: stale-reevaluation
- `area`: tracking
- `depends_on`: assumption-checkin (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "On becoming Stale the Reevaluation Alert appears; the user keeps (with a justification), reverts (→ Reverted) or reopens (creates a linked Dilemma)." Verification: "Tests of the three transitions and of the 'replaces' link". Notes: "The original Decision continues its lifecycle until the Review."

## Goal

When an ongoing Decision (`active`/`pending_review`, without an Actual Outcome) has the derived Validity **Stale** (some Key Assumption Broken), the app shows the **Reevaluation Alert** (Active and Check-in) and a `/reevaluation/[id]` screen with three responses: **keep** (mandatory justification, goes through the crisis gate; the Decision stays Stale with a muted notice), **revert** (Decision → `reverted`, leaves Active, its Check-in reminder is canceled; the Blind Review stays scheduled) or **reopen** (creates a `draft` Dilemma linked with `replaces_decision_id`; the original Decision stays `active` until its Review). Each response is stored in an append-only `reevaluation` log (migration v5).

## Non-Goals

- Reverting or reopening Decisions that are not Stale (the domain allows reverting from `active`/`pending_review`, but this feature only offers it from Stale; see D3).
- Showing the stored justification, the Reevaluation history or the Sealed Reasoning (Criterion, Confidence, L_max, Pre-mortem, Containment, Barbell, sealed Facts/Evaluation).
- Copying Facts, Evaluation or Assumptions to the reopened Dilemma; navigating from the new Dilemma to the original Decision.
- Blind Review, Review tab, day-30 reminder, Calibration (Reverted ones will be reviewed there: obligation for `blind-review-record`/`review-reminder`).
- "Became Stale" notification (the Alert is in-app); undoing a Reversal; deleting Decisions.

## Job Story

When a Key Assumption of a committed decision breaks,
I want to consciously decide whether to keep it, undo it or rethink it as a new Dilemma,
so I do not follow by inertia a decision whose foundation no longer exists, without rewriting what I thought when committing it.

## Users And Permissions

- Single local user, with the disclaimer accepted (route inside `Stack.Protected`).

## Planner decisions

Non-interactive session: recommended option; those marked **[human review]** should be confirmed in the PR.

- **D1 [human review] — v5 log.** Table `reevaluation` (`id`, `decision_id` FK `ON DELETE CASCADE`, `action` CHECK `('maintain','revert','reopen')`, `justification TEXT` (non-null and `trim <> ''` only if `maintain`, null otherwise, CHECK), `dilemma_id` FK to `dilemma` `ON DELETE SET NULL` (CHECK `action = 'reopen' OR dilemma_id IS NULL`; that a `reopen` carries an id on insert is enforced by the repository, because deleting a discarded linked one nulls it), `created_at` INTEGER; index `(decision_id, created_at)`; trigger `reevaluation_append_only` that aborts every `UPDATE` **except** the one that only sets `dilemma_id` to `NULL` (the FK's `SET NULL` when deleting a discarded Dilemma from Intake; without that exception `deleteDiscarded` would fail — mandatory test). Plus a partial unique index `dilemma_one_active_replacement ON dilemma (replaces_decision_id) WHERE replaces_decision_id IS NOT NULL AND status <> 'discarded'`. The column `dilemma.replaces_decision_id` already exists (v1) and nobody writes it today. If another branch merges a v5 first, renumber to v6.
- **D2 — Eligibility (ongoing Stale).** A Decision admits Reevaluation if `status IN ('active','pending_review')`, without `blind_review.recorded_at` and with some Assumption `weight='key' AND state='broken'` (equivalent to `deriveValidity === 'stale'`; Validity is still derived, never stored). It is checked on the screen and, **inside the transaction**, in the `WHERE` of the guarded write.
- **D3 [human review] — The three actions only from Stale**, repeatable while it stays Stale and ongoing: keep can be recorded several times (each with its justification); revert is terminal; reopen only if there is no non-discarded linked Dilemma (if there is, the screen offers to open it: `draft` → `/dilemma/[id]`, `evaluated` → `/evaluation/[id]`; `committed` → note without a button). A discarded linked Dilemma allows reopening another.
- **D4 [human review] — Content of the reopened Dilemma.** Copy of the original: text, archetype, language and Options with their description and position (status quo included, same `is_status_quo` and `hidden`, untranslated). It does **not** copy Facts (`facts_confirmed_at` null): the context has changed and they must be declared again. After creating it, it navigates to `/dilemma/[newId]` (Draft editor), which shows the note `draft-replaces-note`.
- **D5 [human review] — Keep justification**: 1–500 characters after `trim`; goes through `hasCrisisSignal` (service and screen) **before** validating and opening the transaction: with a signal, `CrisisSignalError('local')`, nothing is written and the screen navigates to `/help-resources`. It is not shown again in the UI (only the status code).
- **D6 — Guarded writes in one transaction** (`src/tracking/reevaluation.ts`, no React): `maintainDecision(db, clock, id, justification)`, `revertDecision(db, clock, id)`, `reopenDecision(db, clock, id) → { dilemmaId }`. First a guarded `reevaluationRepository.insert` (`INSERT … SELECT … WHERE` D2 in SQL, returns whether it wrote; if not, `ReevaluationError('not_eligible')` and ROLLBACK). Revert: additionally `decisionRepository.markReverted(id)` (`UPDATE decision SET status='reverted', updated_at WHERE id = ? AND status IN ('active','pending_review') AND NOT EXISTS (blind_review with recorded_at)`; `false` → `state_conflict`). Reopen: checks there is no non-discarded linked one (`already_reopened`), creates the Dilemma (`dilemmaRepository.create` with `replacesDecisionId`) and Options, and inserts the row with its `dilemma_id` (the row insert goes after creating the Dilemma; its guard stays in the `WHERE`). Same `created_at` from the Clock. `ReevaluationError` errors with a code (`not_found | not_eligible | invalid_justification | already_reopened | state_conflict`) and id, without content.
- **D7 — Side effects.** After reverting, the screen calls `syncCheckinReminders` (cancels `checkin-<id>`: only `active` is eligible). The original Dilemma stays `committed` (terminal; the trigger prevents changes and there is no need to touch it). A Reverted one does not admit Check-in (`admitsCheckin` already guarantees it) and disappears from Active (it is not in `ACTIVE_DECISION_STATUSES`). Its `blind_review` stays intact.
- **D8 [human review] — Closed DTOs.** `ActiveDecisionSummary` gains `reevaluation: 'none' | 'pending' | 'maintained' | 'reopened'` (`none` if not Stale; if Stale, the last recorded action or `pending`). New `ReevaluationView = { decisionId, dilemmaText, chosenOption, reversibilityClass, brokenKeyAssumptions: { id, text }[], lastAction: 'maintain' | 'reopen' | null, linkedDilemma: { id, status } | null }`: the text of the Broken Key Assumptions is the cause of the Alert (same exception as the Check-in). Both require updating the shield rule in `CONSTRAINTS.md` first.
- **D9 — UI.** Active card: with `reevaluation !== 'none'` it shows inside the card the block `active-decision-reevaluation-<id>` (coral if `pending`: "ALERTA DE REEVALUACIÓN" (REEVALUATION ALERT) + text; muted neutral if `maintained`/`reopened`) and a **sibling** button of the `Pressable` (not nested, for accessibility) `active-decision-reevaluate-<id>` (`PrimaryButton` if `pending`, `GhostButton` if muted) that does `router.push('/reevaluation/[id]')`. For that, the card becomes a `View` with the style and the band (`active-decision-band-<id>`) that contains the `Pressable` `active-decision-<id>` (content, navigates to the Check-in) and the action row. `CheckinScreen`: if the Validity of what is **saved** is Stale, button `checkin-reevaluate` next to `checkin-stale-note` (which is kept).
- **D10 — `ReevaluationScreen`** (`reevaluation-screen`, route `reevaluation/[id]`): states `reevaluation-loading`, `reevaluation-unavailable`, `reevaluation-load-error` (alert). Header like the Check-in (class chip, `STATU QUO`, Option, Dilemma in 2 lines, Stale Validity chip), coral alert `reevaluation-alert` with the list `reevaluation-broken-<assumptionId>`, note of the last action (`reevaluation-last-maintain`/`-reopen`). Three `Card`s: **Keep** (`TextField` `reevaluation-justification`, counter, `PrimaryButton` `reevaluation-maintain`, polite success `reevaluation-maintained`); **Reopen** (`GhostButton` `reevaluation-reopen` → `router.replace('/dilemma/[id]')`, or `reevaluation-open-linked`, or note `reevaluation-linked-committed`); **Revert** (`GhostButton` `reevaluation-revert` → `Alert` Cancel/Revert with `destructive` style; success: state `reevaluation-reverted` with `GhostButton` "Volver a Activas" (Back to Active) `router.dismissTo('/active')`). Errors `reevaluation-error` (alert) by code. No figures or `%`.

## Acceptance Scenarios

### Scenario 1: Alert in Active and Check-in
Given an `active` Decision with a `broken` Key Assumption and no Reevaluations
When Active is opened (or a Check-in that leaves it Stale is saved)
Then its card shows `active-decision-reevaluation-<id>` (coral) and `active-decision-reevaluate-<id>`, and the Check-in shows `checkin-reevaluate`; both open `reevaluation-screen`. A Fresh/Aging Decision shows none of this.

### Scenario 2: keep with justification
Given the Reevaluation screen of a Stale Decision
When the user writes "Sigo porque X" and taps Keep
Then a `maintain` row is inserted with the trimmed justification, the Decision stays `active` and Stale, and in Active the block is muted (`maintained`, no coral) with the button as `GhostButton`. Empty or > 500 → `invalid_justification` without writing.

### Scenario 3: keep with a crisis Signal
Given a justification with a local crisis pattern
When the user taps Keep
Then it navigates to `/help-resources` and there is no new row in `reevaluation`.

### Scenario 4: revert
Given a Stale `active` Decision with reminder `checkin-<id>` and its Blind Review scheduled
When the user confirms Revert in the dialog
Then the Decision becomes `reverted` with a `revert` row, disappears from Active, `checkin-<id>` is canceled, `blind_review` stays the same, the original Dilemma stays `committed` and `/checkin/<id>` shows "unavailable". Canceling the dialog writes nothing.

### Scenario 5: reopen ("replaces" link)
Given a Stale Decision whose Dilemma has text T, archetype A and Options O1, O2 + status quo
When the user taps Reopen
Then a `draft` Dilemma is created with `replaces_decision_id = id`, text T, archetype A, the same language and the same Options in the same order, without Facts; a `reopen` row with its `dilemma_id`; its editor opens with `draft-replaces-note`; the original Decision stays `active` and Stale, with the muted `reopened` block.

### Scenario 6: reopen twice
Given a Decision already reopened with a `draft` (or `evaluated`) linked Dilemma
When the user returns to the Reevaluation
Then `reevaluation-reopen` does not appear but `reevaluation-open-linked` does, which opens that Dilemma; the service throws `already_reopened` and the unique index rejects a second non-discarded linked one. If the linked one is `discarded`, another can be reopened.

### Scenario 7: not eligible / races
Given a Fresh, `reverted`, `reviewed` Decision or one with an Actual Outcome (or a non-existent id)
When `/reevaluation/<id>` is opened or any of the three services is called
Then the screen shows `reevaluation-unavailable` and the services throw `not_found`/`not_eligible` without writing (also if the state changes between load and write: the guard is in the `WHERE`).

### Scenario 8: delete all my data
Given rows in `reevaluation` and a linked Dilemma
When `deleteAllData` runs
Then the `reevaluation` table is empty (database recreated at v5).

## Repository Research

### Files Inspected

- `src/db/migrations.ts` (v1–v4: `dilemma.replaces_decision_id` FK `ON DELETE SET NULL`; `decision.status` already admits `reverted`; `decision_sealed` does not cover `status`/`updated_at`; `dilemma_status_final`), `decisionRepository.ts` (no state transition), `dilemmaRepository.ts`/`records.ts` (`replacesDecisionId` in `create`), `src/db/__tests__/sealed-immutability.test.ts` (deleting a Decision nulls the link).
- `src/tracking/{checkin,activeDecisions,reminders,validity,errors,index}.ts`, `components/{CheckinScreen,ActiveDecisionCard,ActiveDecisionsScreen}.tsx`, `app/checkin/[id].tsx`, `app/_layout.tsx`.
- `src/intake/drafts.ts` (`createDraft` opens its own transaction: not reusable inside another), `src/intake/components/DilemmaDraftEditor.tsx` (name only), `src/safety/index.ts`/`errors.ts`, `src/decision/commit.ts` + `CommitCanicaScreen.tsx` (crisis → `/help-resources` pattern), `src/privacy/__tests__/deleteAllData.test.ts`, `src/i18n/locales/es.ts` (`activeDecisions`, `checkin`).
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md` (tracking, db), `docs/domain-model.md` (Decision, Reevaluation, 0..1 relationship), `CONTEXT.md`, `DESIGN.md` + `docs/design/source/stitch/3_active_decisions_dashboard.png` ("Re-evaluate" on the Stale card), `PROGRESS.md`, `docs/specs/checkin-reminders.md`.

### Existing Patterns To Follow

- Write guarded in the `WHERE` + single transaction (`changeState`, `checkinRepository.insert`); errors with a code and no content (`CheckinError`); append-only table via trigger (`checkin`).
- Crisis gate in service and screen (`commitTextsHaveCrisisSignal`); discard `Alert` dialog (`EvaluationScreen`).
- `renderRouter` flows over `node:sqlite` with `createFixedClock` and a fake scheduler (`src/__tests__/assumption-checkin.test.tsx`, `checkin-reminders.test.tsx`).

### Current Gaps

- No writer of `decision.status`, of `replaces_decision_id`, nor a store for the justification.

## Technical Approach

1. Migration v5 (D1) + `src/db/reevaluationRepository.ts` (guarded `insert`, `lastAction(decisionId)` of `maintain`/`reopen`, `listByDecision`), `decisionRepository.markReverted`, `dilemmaRepository.getActiveReplacement(decisionId)` (non-discarded linked one). Re-export from `src/db/index.ts`.
2. `src/tracking/reevaluation.ts` (D2, D5, D6) and `ReevaluationError` in `errors.ts`; `loadReevaluation(db, id)` → `ready | unavailable | not_found`. `src/tracking` imports `@/safety` (new edge; `src/safety` still imports nothing from the app).
3. `activeDecisions.ts`: `reevaluation` field (D8). UI D9/D10, route `app/reevaluation/[id].tsx` (same `parseId` as the Check-in) and `Stack.Screen` in `Stack.Protected`; note in the Draft editor.
4. ES/EN i18n, docs, tests.

## Expected File Changes

- `src/db/migrations.ts` (v5), `src/db/reevaluationRepository.ts` (new), `decisionRepository.ts`, `dilemmaRepository.ts`, `records.ts`, `index.ts`; tests `src/db/__tests__/{migrations,repositories,sealed-immutability}.test.ts`.
- `src/tracking/reevaluation.ts` (new), `errors.ts`, `activeDecisions.ts`, `index.ts`; `components/ReevaluationScreen.tsx` (new), `ActiveDecisionCard.tsx`, `CheckinScreen.tsx`; tests `src/tracking/__tests__/{reevaluation,activeDecisions}.test.ts`.
- `app/reevaluation/[id].tsx` (new), `app/_layout.tsx`; `src/intake/components/DilemmaDraftEditor.tsx` (note `draft-replaces-note`).
- `src/i18n/locales/{es,en}.ts`; `src/__tests__/stale-reevaluation.test.tsx` (new); minimal adjustments in `active-decisions.test.tsx`/`assumption-checkin.test.tsx` if the card structure changes; `src/privacy/__tests__/deleteAllData.test.ts`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (coral only for Stale/irreversible action; Decision Card with a 3px band; touch ≥ 44; ≥ 11px; families with weight). Mockup 3 illustrative (no P(RUIN), no "Archive").
- States: Stale card pending/muted, Stale Check-in, Reevaluation screen (loading, unavailable, error, form, kept, reverted, linked), note in the editor. No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update `src/tracking` (writes `decision.status` → `reverted`, `reevaluation` and creates linked Dilemmas; imports `@/safety`), schema v5 and local data inventory.
- `CONSTRAINTS.md`: update the shield rule (`ActiveDecisionSummary.reevaluation`, `ReevaluationView`); new MUST rule: `decision.status` only changes through `markReverted` from the Reevaluation with a guard in the `WHERE`; `reevaluation` is only inserted by its three services with the D2 guard in the `INSERT`; justification through the crisis gate; at most one non-discarded linked Dilemma.
- `docs/domain-model.md`: Reevaluation (D2–D7, 0..1 "non-discarded" relationship); `docs/architecture/modules.md`: tracking and db. `docs/risks-and-open-questions.md`: decisions D1–D10. `AGENTS.md`: not needed.
- `PROGRESS.md`: obligation for `blind-review-record`/`review-reminder`: `reverted` Decisions keep their Blind Review and must be listed and reminded.

## Product Rules Impact

- Deterministic Engine / LLM does not classify: n/a (nothing is evaluated; the reopened Dilemma will be evaluated by the normal flow).
- Ventana gate: n/a (the reopened Dilemma goes through the same gate when committed).
- Sealed Reasoning immutable and hidden: **applies**. `markReverted` only touches `status`/`updated_at` (outside `decision_sealed`); closed DTOs (D8); exact-keys tests of `ActiveDecisionSummary`/`ReevaluationView` and that the screen does not show the Criterion or non-broken Assumptions.
- No invented probabilities: applies (texts without figures or `%`; ES/EN test of the screen).
- Content on the device: applies (only SQLite; route with numeric id; errors with code; no `console`).
- Crisis signals: **applies** (justification, D5; service and `renderRouter` test).
- i18n ES/EN: applies — new keys `reevaluation.*` (title, alert, brokenLabel, lastAction.*, maintain.*, reopen.*, revert.* (dialog incl.), reverted.*, unavailable, loadError, errors.*), `activeDecisions.card.reevaluation.{pending,maintained,reopened,action}`, `checkin.reevaluate`, `intake.replacesNote`.
- `CONSTRAINTS.md` rules touched: new migrations (do not edit v1–v4), no SQL time functions, `?` parameters, sealing triggers intact, anti-hindsight shield, derived Validity, crisis gate, notifications only through `syncCheckinReminders`, `deleteAllData` + test, non-nested `withTransaction`, `Stack.Protected`, coral, i18n.

## Implementation Plan

1. v5 + repositories + DB tests (trigger, CHECK, unique index, guards).
2. Service `reevaluation.ts` + unit tests of the three transitions, guards and crisis.
3. Active DTO + card + Check-in + screen + route + editor note + i18n.
4. `renderRouter` test, negatives, docs, emulator.

## Implementation Tasks

- [ ] V5 in `MIGRATIONS`; `reevaluationRepository`; `markReverted`; `getActiveReplacement`.
- [ ] `ReevaluationError`; `loadReevaluation`, `maintainDecision`, `revertDecision`, `reopenDecision`.
- [ ] `ActiveDecisionSummary.reevaluation`; restructure `ActiveDecisionCard` (D9) keeping testIDs.
- [ ] `checkin-reevaluate`; `ReevaluationScreen`; `app/reevaluation/[id].tsx`; `_layout.tsx`; `draft-replaces-note`.
- [ ] ES/EN i18n; tests; `deleteAllData` test; docs (ARCHITECTURE, CONSTRAINTS, domain-model, modules, risks, PROGRESS).

## Verification Plan

- `npx jest src/db src/tracking src/__tests__/stale-reevaluation.test.tsx src/__tests__/active-decisions.test.tsx src/__tests__/assumption-checkin.test.tsx src/privacy` and gate `./init.sh` (exit 0).
- Unit (`reevaluation.test.ts`): scenarios 2–7 at service level; rollback (failure injected after creating the Dilemma → neither Dilemma nor row); exact copy of Options; `replaces_decision_id`; Reverted keeps `blind_review`.
- `renderRouter` flow (`src/__tests__/stale-reevaluation.test.tsx`): scenarios 1–6 with a `node:sqlite` database, `createFixedClock` and a `granted` fake scheduler (scenario 4 checks that `checkin-<id>` is canceled), in ES and one case in EN.
- DB: migration v4→v5 on a database with data; append-only trigger (and its exception: discarding and deleting the linked Dilemma leaves the `reopen` row with `dilemma_id` NULL and the deletion does not fail); CHECK on `justification`/`dilemma_id`; partial unique index.
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: commit a Canica, Check-in with Key Broken → alert; keep; reopen (editor with note); revert (leaves Active). Screenshots in `docs/evidence/stale-reevaluation/`. If the emulator database has another schema, `adb shell pm clear host.exp.exponent`. iOS unverified.

### Negative Checks

1. Remove the Broken Key Assumption condition from the `WHERE` of the `reevaluation` `insert` → the "not Stale" tests fail.
2. Remove `status IN ('active','pending_review')` from `markReverted` → reverting a `reviewed`/`reverted` one fails.
3. Skip `hasCrisisSignal` in `maintainDecision` → scenario 3 fails (service and flow).
4. Remove `replacesDecisionId` when creating the reopened Dilemma → the link tests fail.
5. Do not call `syncCheckinReminders` after reverting → flow scenario 4 fails.
6. Add `successCriterion` to `ActiveDecisionSummary` or `ReevaluationView` → the exact-keys tests fail.
7. Delete the v5 partial unique index → the second-linked test fails.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), negatives with number of failures and identical tree after reverting, ES/EN screenshots in `docs/evidence/stale-reevaluation/`, `evidence.md`.

## Validator Checklist

- [ ] Scope limited to Reevaluation from Stale; neither Sealed Reasoning nor justification shown.
- [ ] Scenarios 1–8 covered; `renderRouter` flow added.
- [ ] Guards in the `WHERE` and single transaction; new v5 without editing v1–v4; Validity never persisted.
- [ ] Crisis gate on the justification; reminder canceled on revert; `deleteAllData` covered.
- [ ] Negatives fail and are reverted; color/i18n/literal/purity guards green.
- [ ] `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/domain-model.md`, `modules.md`, `PROGRESS.md`, `feature_list.json` updated.
