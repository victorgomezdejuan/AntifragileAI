# Feature Implementation Spec: The user can see all their Decisions, past and present

## Source Feature

- `id`: decision-history
- `area`: tracking
- `depends_on`: `blind-review-reveal`, `stale-reevaluation`, `overconfidence-index` (all `accepted`)
- `status`: `not_started` at planning time
- `source`: `feature_list.json`

## Goal

Today a Decision leaves the Active tab once reviewed or reverted and only the Review tab shows it; nothing lists every Decision. This feature adds a **Decision history** (`/history`, reached from the Calibration tab) that lists every committed Decision, plus a **read-only detail** (`/history/[id]`) that shows the revealed comparison only when the Blind Review has been revealed. It also gives `archived` its first writer: the user can **archive a finished Decision** (Review revealed) through a guarded status transition. Archived Decisions keep counting in Calibration, because archiving is not deleting.

## Non-Goals

- Unarchiving, deleting Decisions, editing anything sealed or recorded, exporting.
- Showing Validity, Assumptions, Check-ins, the Reevaluation log or justification, dates, `engineVersion` or any sealed field before the reveal.
- New beta events (the `CONSTRAINTS.md` rule requires changing it first), notifications, or changes to reminders.
- Filters, search, pagination, Brier score, per-Decision Calibration charts.
- A schema migration: `decision.status` already allows `'archived'` (v1 CHECK). Schema stays at v5.
- Changing the Active tab or the recording/reveal flows (`/blind-review/[id]`), except the small read-side widening in D5.

## Job Story

When I want to look back at what I decided and how it turned out,
I want to see all my Decisions in one place and open each one read-only,
so I can learn from them without my memory rewriting what I thought, and tidy away the finished ones.

## Users And Permissions

- Single local user with the disclaimer accepted: both new routes go inside the `Stack.Protected guard={accepted}` group in `app/_layout.tsx`.

## Planner decisions

Non-interactive session: recommended option taken; items marked **[human review]** should be confirmed in the PR.

- **D1 — New module `src/history`** (`@/history`): `history.ts` (reads + closed DTOs, no React), `archive.ts` (the only archive writer), `errors.ts` (`HistoryError` with code + id, no content), `components/`. It imports `@/db`, `@/lib/clock`, `@/review` (for `loadRevealedReview` and the `BlindReviewReveal` component), `@/theme`, `@/i18n`, `@/components/ui`. It does not import `@/engine`, `@/llm`, `@/intake`, `@/decision`, `@/telemetry` or `@/safety`. `src/review` and `src/tracking` do not import `src/history`.
- **D2 [human review] — Lifecycle code, derived from the Review first.** `HistoryLifecycle = 'in_progress' | 'reverted' | 'reviewed' | 'revealed'`: `revealed` if `blind_review.revealed_at` is not null; else `reviewed` if `recorded_at` is not null; else `reverted` if the Decision is reverted; else `in_progress` (`active`/`pending_review`; a missing Review row counts as unrecorded). Plus two booleans: `isReverted` (D4) and `isArchived` (`status = 'archived'`).
- **D3 [human review] — Archiving = guarded transition `reviewed | reverted` → `archived`, only with the Review revealed.** New `decisionRepository.markArchived(id)`: `UPDATE decision SET status = 'archived', updated_at = ? WHERE id = ? AND status IN ('reviewed','reverted') AND EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = decision.id AND r.recorded_at IS NOT NULL AND r.revealed_at IS NOT NULL)` → `boolean`. "Finished" = revealed, because `markRevealed` excludes `archived` (an archived unrevealed Decision could never be revealed). Archived is terminal (no unarchive). Only `archiveDecision` calls it. The `decision_sealed` trigger already allows `status`/`updated_at`.
- **D4 [human review] — `isReverted` survives archiving, derived from the Reevaluation log.** Archiving overwrites `reverted`, but `revertDecision` always inserts a `reevaluation` row with `action = 'revert'` in the same transaction. New read-only `reevaluationRepository.hasRevert(decisionId): Promise<boolean>` (`SELECT 1 … action = 'revert' LIMIT 1`; never returns the justification). Shared helper `isRevertedDecision(db, decision)` = `status === 'reverted' || (status === 'archived' && hasRevert)`, used by `headerOf` in `src/review/blindReview.ts` and by `src/history`. No migration, no new column.
- **D5 — Revealed comparison readable for archived Decisions.** `loadRevealedReview` accepts `archived` besides `reviewed`/`reverted` (new constant `REVEAL_VIEW_STATUSES`); `RECORDED_STATUSES`, `listBlindReviews` (still excludes `archived`) and `markRevealed` (still excludes `archived`) do not change. Effect: archiving removes the Decision from the Review tab's Revealed section; `/blind-review/[id]` and `/history/[id]` still show its comparison.
- **D6 — Archived Decisions count in Calibration** (recorded decision; already stated in `docs/domain-model.md` "archiving is not deleting"). `listRevealedCalibrationSamples` is not touched; a test proves `n` is unchanged after archiving.
- **D7 — Closed list DTO `DecisionHistorySummary`** = `{ decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, lifecycle, isReverted, isArchived }`. `listDecisionHistory(db)` returns `{ current: DecisionHistorySummary[]; archived: DecisionHistorySummary[] }`, each `committed_at DESC, id DESC` (`listByStatus` order; current = every status but `archived`). N+1 reads accepted (as in `listBlindReviews`). Exact-keys test.
- **D8 — Closed detail DTO.** `loadDecisionHistory(db, id)` → `{ status: 'not_found' } | { status: 'ready'; view: DecisionHistoryView; reveal: BlindReviewRevealView | null }` with `DecisionHistoryView = DecisionHistorySummary & { canArchive: boolean }` (`canArchive` = `lifecycle === 'revealed' && !isArchived`). `reveal` is non-null **only** if `lifecycle === 'revealed'` and comes from `loadRevealedReview` (`ready`), so it inherits that rule's closed shape; otherwise `null`. Invalid/non-integer id → `not_found`. Exact-keys test of `view` for every lifecycle.
- **D9 — `archiveDecision(db, clock, id)` → `{ archived: boolean }`.** Non-safe-integer id → `HistoryError('not_found')`; one `withTransaction`: `getById` (missing → `not_found`), `markArchived` → `{ archived: true }`; if it did not write: already `archived` → `{ archived: false }` (idempotent, no write); otherwise → `HistoryError('not_archivable')` (not revealed, or in progress). No crisis gate (no text), no reminder sync (a revealed Decision has no reminders), no beta event.
- **D10 — UI.** Entry: `SettingsLinkRow`-style row `calibration-history-link` (`calibration.historyLink`) at the bottom of `CalibrationScreen`, always visible (also in the empty state), `router.push('/history')`. `/history` (`HistoryListScreen`, `history-screen`, loads on focus with `useFocusEffect`): intro, section `history-section-current` and, if non-empty, `history-section-archived`; empty state `history-empty` when both are empty; error `history-load-error` (`alert`). Card `history-item-<id>` (`Pressable`, `button`, `history.item.a11yOpen`): class chip (`REVIEW_CLASS_TONES`, coral only for Ventana), `STATU QUO`, lifecycle chip `history-item-lifecycle-<id>` (neutral), `history-item-reverted-<id>` and `history-item-archived-<id>` when true (neutral), Option, Dilemma (2 lines). `/history/[id]` (`HistoryDetailScreen`): `history-detail-loading`, `history-detail-unavailable` (not_found), `history-detail-error`. Revealed → renders the existing `BlindReviewReveal` (with a new optional `footer?: ReactNode` prop rendered before its back button; `onBackToList` = `router.back()`), footer = archive block when `canArchive` (`history-archive-button`, `GhostButton`, note `history.detail.archiveNote`, confirmation `Alert` Cancel/Archive → `archiveDecision` → reload; neutral, no coral) or chip `history-detail-archived` when archived. Not revealed → header only (chips, Option, Dilemma) + shield note `history-detail-sealed` (`history.detail.sealedNote`) and, only for `reviewed`, `history-detail-go-to-review` → `/blind-review/[id]` to reveal there. Archive error → `history-detail-error-message` (`alert`) by code.

## Acceptance Scenarios

### Scenario 1: history lists every Decision
Given Decisions in `active`, `pending_review`, `reverted` (unrecorded), `reviewed` (recorded, unrevealed), `reviewed` revealed, `reverted` revealed and `archived`
When the user opens Calibration → "Historial de decisiones"
Then `/history` lists the first six in `history-section-current` (newest committed first) with lifecycle chips `En curso / Revertida / Revisada / Revelada` (EN `In progress / Reverted / Reviewed / Revealed`), the reverted ones with the Reverted chip, and the archived one in `history-section-archived` with the Archived chip.

### Scenario 2: anti-hindsight shield on unrevealed detail
Given Decisions `in_progress`, `reverted` and `reviewed` (recorded, unrevealed) whose Criterion, Confidence, L_max, Pre-mortem, Containment, Barbell parts, Assumptions, Actual Outcome and shocks hold distinctive strings
When the user opens each `/history/[id]`
Then only the header and `history-detail-sealed` render; none of those strings or the Confidence number appear; `reveal` is `null`; no archive button.

### Scenario 3: revealed detail is read-only
Given a revealed Decision
When the user opens `/history/[id]`
Then the `BlindReviewReveal` comparison renders (Criterion, "N de 100", Pre-mortem/Containment if Ventana, sealed Evaluation chips, Actual Outcome, Fulfillment label, shocks) with no editable field, plus `history-archive-button`.

### Scenario 4: archive a finished Decision
Given a revealed `reviewed` (and, separately, a revealed `reverted` via `revertDecision`) Decision
When the user taps Archive and confirms
Then `decision.status = 'archived'`, only `status`/`updated_at` change, the detail shows `history-detail-archived`, the list moves it to the Archived section, the Review tab no longer lists it, the comparison still opens from history and `/blind-review/[id]`, and the reverted one keeps its Reverted chip (D4). Cancel writes nothing.

### Scenario 5: guarded writer
Given Decisions `active`, `pending_review`, `reverted`/`reviewed` unrevealed, nonexistent, non-integer id and already `archived`
When `archiveDecision` runs
Then the first group throws `not_archivable` and nothing changes; missing/non-integer → `not_found`; already archived → `{ archived: false }` without writing.

### Scenario 6: Calibration keeps counting archived Decisions
Given two revealed Decisions (Calibration `n = 2`)
When one is archived
Then Calibration still shows `n = 2` and the same points.

### Scenario 7: EN
Given the language is English
When scenarios 1, 3 and 4 run
Then every label, chip, dialog and note is in English; user content is untranslated.

## Repository Research

### Files Inspected

- `src/db/decisionRepository.ts` — status writers (`markReverted`, `markPendingReviewDue`, `markReviewed`), `listByStatus`; no archive writer.
- `src/db/migrations.ts` (status CHECK includes `archived`), `src/db/records.ts` (`DecisionStatus`, `ReevaluationAction`).
- `src/db/reevaluationRepository.ts` — append-only log; `revert` row written by `revertDecision`.
- `src/review/blindReview.ts` (`headerOf`, `RECORDED_STATUSES`, `listBlindReviews` excludes archived), `src/review/reveal.ts` (`loadRevealedReview` rejects archived; `markRevealed` guard), `src/review/components/BlindReviewReveal.tsx`, `src/review/index.ts`.
- `src/tracking/activeDecisions.ts` — closed-DTO pattern.
- `src/calibration/components/CalibrationScreen.tsx`, `docs/specs/overconfidence-index.md` (D2: archived counts).
- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/settings.tsx`, `src/components/SettingsLinkRow.tsx`, `src/navigation/tabs.ts`.
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/domain-model.md` (Decision lifecycle, Overconfidence), `docs/architecture/modules.md` (`src/review`), `DESIGN.md`, mockup `3_active_decisions_dashboard.html` ("Archive Decision" button; its `P(RUIN)` is not taken), `PROGRESS.md` obligations.
- Not inspected in depth: `src/db/testing/fixtures.ts`, `src/__tests__/blind-review-reveal.test.tsx` seeding helpers (reuse them).

### Existing Patterns To Follow

- Guarded `UPDATE` with the condition in the `WHERE`, re-read for the code on no-write (`revealBlindReview`); `withTransaction` without nesting.
- Closed DTOs with exact `Object.keys` tests; `READ_ONLY_CLOCK` for reads.
- Screens with `useFocusEffect` + `getDatabase()`, `loading | error | ready`; errors never logged with content.
- `renderRouter` flow tests over `./app` seeding a node SQLite DB (`blind-review-reveal.test.tsx`, `overconfidence-index.test.tsx`).

### Current Gaps

- No writer for `archived`; `isReverted` would be lost on archive without D4; `loadRevealedReview` rejects archived.

## Technical Approach

Data layer: add `markArchived` and `hasRevert`. Review layer: export `isRevertedDecision`, use it in `headerOf`, widen `loadRevealedReview` to `REVEAL_VIEW_STATUSES`, add `footer` prop to `BlindReviewReveal`. New `src/history` with `listDecisionHistory`, `loadDecisionHistory`, `archiveDecision`, `HistoryError` and two screens; two thin routes; link in Calibration. Update `CONSTRAINTS.md` first (shield DTOs, status writers, reveal statuses), then code and tests.

## Expected File Changes

- `src/db/decisionRepository.ts` — modify: `markArchived` + doc comment. `src/db/reevaluationRepository.ts` — modify: `hasRevert`.
- `src/review/blindReview.ts`, `src/review/reveal.ts`, `src/review/index.ts`, `src/review/components/BlindReviewReveal.tsx` — modify (D4, D5, `footer`).
- `src/history/{history.ts,archive.ts,errors.ts,index.ts}`, `src/history/components/{HistoryListScreen.tsx,HistoryCard.tsx,HistoryDetailScreen.tsx}` — create.
- `app/history/index.tsx`, `app/history/[id].tsx` — create; `app/_layout.tsx` — register both in `Stack.Protected` (`history.title`, `history.detail.title`).
- `src/calibration/components/CalibrationScreen.tsx` — modify: history link.
- `src/i18n/locales/es.ts`, `en.ts` — new keys (below).
- Tests: `src/db/__tests__/repositories.test.ts` (markArchived per status, only status/updated_at, hasRevert), `src/review/__tests__/reveal.test.ts` (archived readable; `markRevealed` still refuses archived; isReverted after archive), `src/history/__tests__/{history,archive}.test.ts`, `src/__tests__/decision-history.test.tsx` (renderRouter ES+EN), `src/__tests__/overconfidence-index.test.tsx` or the new flow test (scenario 6), `src/review/__tests__/blindReview.test.ts` (Review list excludes archived unchanged).
- Docs: `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `DESIGN.md` (Layout line), `PROGRESS.md`, `feature_list.json`.

## Visual Design Impact

- UI involved: yes. Source: `DESIGN.md` binding tokens; card pattern of `BlindReviewCard`; mockup 3 only for the "Archive Decision" secondary button style (`GhostButton`, neutral).
- States: list (current, archived, empty, error), detail (loading, unavailable, sealed header, revealed + archive, archived, error message), confirmation dialog.
- No new design artifact; no figures, no `%`, coral only on the Ventana class chip and the sealed concave/Ventana chips already in `BlindReviewReveal`.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update — (a) shield rule: add `DecisionHistorySummary` / `DecisionHistoryView` (+ `reveal` only when revealed, from `loadRevealedReview`), widening requires changing the rule; (b) `decision.status` writers: add `markArchived` (→ `archived`, only from `archiveDecision`, `reviewed`/`reverted` with Review revealed in the `WHERE`); (c) reveal rule: `loadRevealedReview` also reads `archived`, `markRevealed` still does not; archived counts in Calibration.
- `ARCHITECTURE.md`: update — new `src/history` layer line and module entry; `src/calibration` components may navigate to `/history`; `src/review` exports `isRevertedDecision`. Data inventory unchanged (no new store).
- `AGENTS.md`: not needed (no workflow change).
- `docs/domain-model.md`: update lifecycle (`Reviewed`/`Reverted` → `Archived`, manual, only after reveal, terminal; Reverted mark derived from the log) and History section. `docs/architecture/modules.md`: add `src/history`, update `src/review`. `docs/risks-and-open-questions.md`: record D2–D4/D10 decisions. `DESIGN.md`: Layout line "the history is deferred" → reached from Calibration. `PROGRESS.md`: replace the "Archiving has no writer" obligation.

## Product Rules Impact

- Engine deterministic / LLM never classifies: not applicable (no Engine or LLM change; sealed Evaluation shown only via existing `summarizeSealedEvaluation` chips).
- Ventana gate: not applicable (no commit).
- Sealed Reasoning immutable and hidden until the Actual Outcome: **applies** — no writer touches sealed columns (`markArchived` only `status`/`updated_at`, trigger `decision_sealed`); unrevealed detail carries no sealed field (stricter than "recorded": we wait for the reveal). Guarded by exact-keys tests, scenario 2 flow test and repository test.
- No invented probabilities: **applies** — no `%`, Confidence only as "N de 100" inside the revealed comparison; guarded by the no-`%` assertion in the flow test.
- Dilemma content on device: **applies** — no network, no beta event, no logging of content; `HistoryError` carries only code + id.
- Crisis interruption: not applicable — no new user text is entered.
- i18n ES/EN: **applies** — new keys: `calibration.historyLink`; `history.title`, `history.intro`, `history.empty.{title,body}`, `history.loadError`, `history.section.{current,archived}`, `history.lifecycle.{in_progress,reverted,reviewed,revealed}`, `history.revertedChip`, `history.archivedChip`, `history.item.a11yOpen`, `history.detail.{title,unavailable,loadError,sealedNote,goToReview,archive,archiveNote}`, `history.archiveDialog.{title,body,cancel,confirm}`, `history.errors.{not_found,not_archivable,generic}`. Guards: `catalogs`, `no-hardcoded-ui-strings`.

`CONSTRAINTS.md` rules touched: injected `Clock` (`updated_at`), shield/closed DTOs, `decision.status` writers, `revealed_at`/Calibration reader, sealing triggers (must not be relaxed), no nested `withTransaction`, i18n, no domain data in AsyncStorage, `deleteAllData` (no new store → unchanged), beta events (none added), gate rule.

## Implementation Plan

1. Update `CONSTRAINTS.md` rules (a)–(c).
2. Repository: `markArchived`, `hasRevert` + tests.
3. Review: `isRevertedDecision`, `headerOf`, `REVEAL_VIEW_STATUSES`, `footer` prop + tests.
4. `src/history` services and DTOs + unit tests.
5. Screens, routes, Calibration link, i18n.
6. `renderRouter` flow test ES/EN; run negatives; docs; emulator walkthrough.

## Implementation Tasks

- [ ] `markArchived` guarded `UPDATE`; tests per status (`active`, `pending_review`, unrevealed `reviewed`/`reverted` → false; revealed `reviewed`/`reverted` → true; sealed columns unchanged).
- [ ] `hasRevert` read-only; never selects `justification`.
- [ ] `isRevertedDecision` exported from `@/review`; `headerOf` uses it; `loadRevealedReview` reads archived.
- [ ] `listDecisionHistory`, `loadDecisionHistory`, `archiveDecision`, `HistoryError`; exact-keys tests per lifecycle; JSON of every unrevealed DTO free of seeded sealed strings.
- [ ] `HistoryListScreen`, `HistoryCard`, `HistoryDetailScreen`, routes, `_layout` entries, Calibration link, ES/EN keys.
- [ ] `src/__tests__/decision-history.test.tsx`: scenarios 1–7 (ES, and EN for 1/3/4), dialog cancel, Review tab exclusion, Calibration `n` unchanged.
- [ ] Docs, `PROGRESS.md`, `feature_list.json` evidence.

## Verification Plan

- `./init.sh` exit 0 (feature list check, typed routes regen, typecheck, lint, test).
- Targeted: `npx jest src/history src/review src/db src/__tests__/decision-history.test.tsx src/__tests__/overconfidence-index.test.tsx src/__tests__/blind-review-reveal.test.tsx`.
- Flow coverage: new `renderRouter` test `src/__tests__/decision-history.test.tsx`.
- Device smoke (Android emulator, `npx expo start --go --android`; clear Expo Go data if the DB is from another branch): ES and EN — Calibration → history list (sections), unrevealed detail (shield note), revealed detail, archive dialog → Archived section, Review tab without it, Calibration `n` unchanged. Screenshots in `docs/evidence/decision-history/`. iOS not verified.

### Negative Checks

1. Remove `AND r.revealed_at IS NOT NULL` from `markArchived` → repository and archive tests (unrevealed archivable) fail.
2. Add `'active'` to `markArchived`'s status list → repository/archive tests fail.
3. Add `successCriterion` to `DecisionHistoryView` (or return `reveal` for `reviewed`) → exact-keys and scenario 2 tests fail.
4. Make `headerOf` use `decision.status === 'reverted'` again → archived-reverted isReverted tests (unit + flow) fail.
5. Filter `d.status != 'archived'` in `listRevealedCalibrationSamples` → scenario 6 fails.
6. Revert `loadRevealedReview` to `RECORDED_STATUSES` → archived revealed detail tests fail.
7. Remove an ES key of `history.*` → `catalogs` test fails.

Record failing-test counts and check an identical tree after reverting.

## Evidence To Capture

- `./init.sh` suites/tests; N1–N7 counts; ES/EN screenshots; iOS unverified note. Detail in `docs/evidence/decision-history/evidence.md`; validation line in `feature_list.json`; short session in `PROGRESS.md`.

## Validator Checklist

- [ ] Scope: no unarchive, deletion, migration, beta events, reminders or Active changes.
- [ ] `markArchived` is the only new `decision.status` writer, guarded in its `WHERE`, called only from `archiveDecision`; sealing triggers untouched.
- [ ] No sealed field reaches an unrevealed Decision (DTO keys, JSON scan, flow test); revealed detail read-only.
- [ ] Archived Decisions: count in Calibration, out of the Review tab, keep the Reverted chip, comparison still viewable.
- [ ] `CONSTRAINTS.md` updated before the code; guards green; negatives run and reverted; docs and evidence; [human review] items (D2, D3, D4) listed in the PR.
