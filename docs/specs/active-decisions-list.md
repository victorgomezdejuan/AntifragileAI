# Feature Implementation Spec: The Active tab lists Decisions with class and Validity

## Source Feature

- `id`: active-decisions-list
- `area`: tracking
- `depends_on`: commit-canica-decision (accepted). Actual base: `3f52fbb` (includes `commit-ventana-gate` and `decision-barbell-structure`, accepted and merged).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (verification: "Component test with Decisions in the three Validity states", "Screenshot"; note: references `3_active_decisions_dashboard.png`, without R_c or P(RUIN))
- Branch `feature/active-decisions-list`. Planned in parallel with `blind-review-record`.

## Goal

The **Active** tab (`app/(tabs)/active.tsx`, currently `PlaceholderScreen`) shows ongoing Decisions as **Decision Cards** (`DESIGN.md`): a 3px side band per class (emerald Canica / coral Ventana), a class chip, a **Validity** chip (Fresh emerald / Aging amber / Stale coral) derived from the states of its Assumptions, the chosen Option and the Dilemma text. A row of filters (All / Fresh / Aging / Stale, with counts) filters in memory. With no Decisions there is an empty state inviting the user to raise a Dilemma. Validity is **derived and never editable** (`docs/domain-model.md`): a pure function in `src/tracking/validity.ts` that `assumption-checkin` will reuse.

## Non-Goals

- Assumption Check-in, changing Assumption states, history (`assumption-checkin`, `checkin-reminders`).
- Reevaluation alert and Stale actions (keep / revert / reopen), the mockup's "Archive Decision".
- Decision detail screen: cards are **not** pressable in this feature.
- Review date, countdown ("Next Audit: in 12 days"), "Review pending" or any date: these belong to `blind-review-record` / `review-reminder`.
- R_c, P(RUIN), P(SURVIVAL), "% Asymmetry", "Exposure", "Portfolio Monitor", portfolio figures, closing heuristic quote, "+" FAB, the mockup's avatar/bell.
- Showing any sealed text (see Product Rules Impact).
- Migration, new store, network or LLM.
- Changing the "Decision committed" state (it still returns to Intake).

## Job Story

When I have already committed Decisions and want to know which ones still rest on healthy Assumptions,
I want to see them together with their class and Validity and be able to filter by Fresh, Aging or Stale,
so I can attend first to the ones that are rotting without rereading (or rewriting) my sealed reasoning.

## Users And Permissions

- Local user with the disclaimer accepted: the only actor. `active` is already a tab inside `Stack.Protected` (no new route). Read-only.

## Planner decisions (non-interactive session, recommended option)

- **D1 — What is listed**: Decisions with `status IN ('active', 'pending_review')` (both "ongoing": Pending review must not disappear from Active before being reviewed; `blind-review-record` may use that state). Excluded: `reviewed`, `archived`, `reverted`. Order `committed_at DESC, id DESC`.
- **D2 — Validity** (`deriveValidity(assumptions: { weight, state }[]) => 'fresh' | 'aging' | 'stale'`, pure, no I/O): `stale` if any `key` Assumption is `broken`; otherwise `aging` if any is `weakened` or any `secondary` is `broken`; otherwise `fresh` (also with an empty list: "all Intact" is vacuously true; a valid Decision always has 2–4). Never persisted (`records.ts`: Validity … derived: not stored).
- **D3 — Closed DTO, anti-hindsight shield [human review]**: the service returns `ActiveDecisionSummary = { id, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, validity, hasBarbell }` and **nothing else** (no Criterion, Confidence, Assumption texts, L_max, Pre-mortem, Containment, Barbell parts, sealed Facts/Evaluation or `committedAt`). The chosen Option and the Dilemma text are shown (they are the Decision and its context, not Sealed Reasoning per `CONTEXT.md`; the Dilemma text was already visible when committing). The class is `decision.reversibility_class` (the one sealed as the Decision's class), not a recomputation.
- **D4 — Barbell bar (closes D5 of `decision-barbell-structure`) [human review]**: if `barbell_safe IS NOT NULL`, the card shows the template `BarbellBar` (same `commit.barbell.bar.*` keys) with the note `activeDecisions.card.barbell`; **never** the text of `barbell_safe`/`barbell_bet` before the Actual Outcome. `hasBarbell` is a boolean: the text does not leave the service.
- **D5 — Filters**: `'all' | 'fresh' | 'aging' | 'stale'`, in-memory state (not AsyncStorage), default `all`, kept when the tab regains focus. Each filter: `Pressable` `accessibilityRole="button"`, `accessibilityState={{ selected }}`, label `"{{filter}} ({{count}})"`, height ≥ 44, integer counts without `%`. Filter with no results → text `activeDecisions.filterEmpty`. Filters are shown only if there is at least one Decision.
- **D6 — Empty state**: card `active-decisions-empty` with title, body (commit from a Dilemma's Evaluation) and a `PrimaryButton` reusing `intake.newDilemma` → `router.push('/dilemma/new')`. No illustration (open question in `DESIGN.md`, left open).
- **D7 — Load error**: text `activeDecisions.loadError` (`accessibilityRole="alert"`), without logging the error (it could contain content). Not confused with the empty state.
- **D8 — New module `src/tracking/`** (area `tracking`): `validity.ts`, `activeDecisions.ts` (`listActiveDecisions(db)`, no React), `index.ts` and `components/ActiveDecisionsScreen.tsx`, `components/ActiveDecisionCard.tsx`, `components/ValidityFilter.tsx`. Dependency `src/tracking -> src/db` (does not import `@/decision`, `@/intake`, `@/llm`, `@/engine`). Loads with `useFocusEffect` like `EvaluatedList`.
- **D9 — Repository**: single new function `decisionRepository.listByStatus(statuses: readonly DecisionStatus[])` (generated `?` placeholders, values as parameters, same order as D1). Chosen Option via `optionRepository.getById` and Assumptions via `assumptionRepository.listByDecision`; N+1 acceptable in the MVP. No editing functions.
- **D10 — Colors**: class band and chip `semantic.convex` (Canica) / `semantic.ruin` (Ventana); Validity chip `convex` / `heuristic` / `ruin` + text (does not depend on color). Coral only on Ventana and Stale (`CONSTRAINTS.md`). Band = `borderLeftWidth: 3` on the `card` token.
- **D11 — `navigation.test.tsx`**: the tests that used `/active` as a placeholder move to `/calibration` (not to `/review`, which `blind-review-record` may change in parallel).

## Acceptance Scenarios

### Scenario 1: three Decisions in the three Validity states
Given three `active` Decisions: A (Canica, Assumptions `key intact` + `secondary intact`), B (Canica, `key intact` + `secondary weakened`), C (Ventana, `key broken` + `secondary intact`)
When the user opens the Active tab
Then they see three cards in `committed_at DESC` order; A with chip `FRESH` (convex) and emerald band, B with `AGING` (heuristic), C with `STALE` (ruin), coral band and chip `VENTANA`; each card shows the chosen Option and the Dilemma text and no Criterion, Assumptions, L_max, Pre-mortem, Containment or `%` text.

### Scenario 2: Aging from a broken Secondary
Given a Decision with `key intact` + `secondary broken`
Then its chip is `AGING` (not `STALE`).

### Scenario 3: filters
Given scenario 1
When the user presses "Stale (1)"
Then only C is shown and the filter is `selected`; with "All (3)" the three come back; counts are Fresh 1 / Aging 1 / Stale 1.

### Scenario 4: filter with no results
Given only Fresh Decisions
When the user presses "Stale (0)"
Then `activeDecisions.filterEmpty` is shown and no card.

### Scenario 5: empty state
Given no Decision in `active`/`pending_review` (or only `reviewed`/`archived`/`reverted`, or only uncommitted Dilemmas)
Then `active-decisions-empty` is shown without filters; "Plantear un Dilema" (Raise a Dilemma) opens `/dilemma/new`.

### Scenario 6: sealed Barbell
Given a Decision with non-null `barbell_safe`/`barbell_bet`
Then its card shows the template Barbell Bar and the note; no `Text` contains the parts' text. Without a Barbell there is no bar.

### Scenario 7: real commit and refresh on focus
Given a Canica Dilemma committed through `/commit/[id]` (real flow)
When the user returns to Intake and presses the Active tab
Then the new `FRESH` card appears (refresh with `useFocusEffect`).

### Scenario 8: language
Given EN as the language
Then filters, chips, empty state and notes come from the EN catalog; user text (Dilemma, Option) is not translated.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (pending D5 Barbell), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Validity, Sealed Reasoning), `docs/domain-model.md` (Validity, Decision lifecycle), `DESIGN.md` (Decision Card, color semantics, empty state open), `docs/architecture/modules.md` (`src/decision`, `src/components/ui`, `src/db`).
- `docs/design/source/stitch/3_active_decisions_dashboard.png` — visual reference.
- `app/(tabs)/active.tsx` (placeholder), `app/(tabs)/index.tsx`, `src/intake/components/EvaluatedList.tsx` (list pattern with `useFocusEffect`), `src/intake/evaluation.ts` (`listEvaluated`, `READ_ONLY_CLOCK`).
- `src/db/decisionRepository.ts`, `assumptionRepository.ts`, `dilemmaRepository.ts` (`listByStatus`), `records.ts`, `migrations.ts` (CHECK on `assumption.state`, `assumption_sealed` trigger only on UPDATE: tests can insert `weakened`/`broken` Assumptions), `src/db/testing/fixtures.ts` (`repositories`, `committedDecision`, `canicaDecision`), `src/privacy/testing/seedUserData.ts`.
- `src/components/ui/Chip.tsx`, `BarbellBar.tsx`, `src/decision/components/CommitCanicaScreen.tsx` (committed state with bar), `src/i18n/locales/es.ts` (`evaluation.class.*.chip`, `intake.statusQuoChip`, `commit.barbell.bar.*`).
- `src/__tests__/navigation.test.tsx` (uses `/active` as a placeholder), `src/__tests__/commit-barbell.test.tsx` (pattern `renderRouter` + real database + watched `fetch`).

### Existing Patterns To Follow

- Service without React that receives `db` and reads through repositories; components in `src/<feature>/components/`; thin route in `app/`.
- Lists: `useFocusEffect` with an `active` flag and errors without logging (`EvaluatedList`).
- `Chip` tones `convex`/`heuristic`/`ruin`/`neutral`; `Card` token; typography and spacing from `@/theme`.

### Current Gaps

- There is no `src/tracking/` module nor Validity derivation; there is no listing of Decisions by status.
- There is no writer of Assumption states: on device only Fresh can be produced. Aging/Stale are covered by tests seeding Assumptions with `state`.

## Technical Approach

1. `src/tracking/validity.ts`: type `Validity`, `VALIDITY_VALUES = ['fresh','aging','stale'] as const`, `deriveValidity` (D2).
2. `decisionRepository.listByStatus` (D9).
3. `src/tracking/activeDecisions.ts`: `ACTIVE_DECISION_STATUSES = ['active','pending_review'] as const`; `listActiveDecisions(db)` builds `ActiveDecisionSummary[]` field by field (D3) with repositories over a read-only `Clock` (like `READ_ONLY_CLOCK`; no `Date.now`). Pure `countByValidity(items)` for the counts.
4. Components: `ActiveDecisionsScreen` (loading, error, empty, filters, list in a `ScrollView` testID `active-decisions-screen`), `ValidityFilter` (row with `flexWrap`), `ActiveDecisionCard` (testID `active-decision-<id>`, band `active-decision-band-<id>`, chips `active-decision-class-<id>` / `active-decision-validity-<id>`, `STATU QUO` chip when applicable, bar `active-decision-barbell-<id>`).
5. `app/(tabs)/active.tsx` renders `ActiveDecisionsScreen`.
6. i18n, tests, docs.

## Expected File Changes

- `src/tracking/validity.ts`, `src/tracking/activeDecisions.ts`, `src/tracking/index.ts` — create.
- `src/tracking/components/ActiveDecisionsScreen.tsx`, `ActiveDecisionCard.tsx`, `ValidityFilter.tsx` — create.
- `src/db/decisionRepository.ts` — modify: `listByStatus`.
- `app/(tabs)/active.tsx` — modify: replaces the placeholder.
- `src/i18n/locales/es.ts`, `en.ts` — modify: `activeDecisions.*` keys.
- Tests: `src/tracking/__tests__/validity.test.ts`, `src/tracking/__tests__/activeDecisions.test.ts`, `src/db/__tests__/repositories.test.ts` (modify: `listByStatus` cases), `src/__tests__/active-decisions.test.tsx` (create, `renderRouter`), `src/__tests__/navigation.test.tsx` (modify, D11).
- Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`, `docs/evidence/active-decisions-list/`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (Decision Card, mono pill chips, 16px cards, ≥ 44pt) and mockup 3 only as structure (card with band, class/Validity chips, filters with counts).
- States: loading (nothing or neutral empty), error, empty, list, filter with no results, card with/without Barbell, with/without status quo. ES is longer: chips and filters wrap (`flexWrap`), no fixed widths and no truncation of the Option (Dilemma text `numberOfLines={2}`).
- No animations or glows. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — new module `src/tracking` in the layers (`src/tracking -> src/db`) and in the module list.
- `CONSTRAINTS.md`: update — in the anti-hindsight shield rule, spell out the Active exception: the card shows only the chosen Option, Dilemma text, class, derived Validity and template Barbell Bar (closed `ActiveDecisionSummary`; guarded by `src/tracking/__tests__/activeDecisions.test.ts` and `src/__tests__/active-decisions.test.tsx`); Validity **MUST** be derived with `deriveValidity` and **MUST NOT** be persisted.
- `AGENTS.md`: not needed — the workflow does not change.
- `docs/architecture/modules.md`: update — `src/tracking/` section and `listByStatus` in `src/db`.
- `docs/domain-model.md`: update — which states Active lists (D1) and Validity with an empty list (D2).
- `docs/risks-and-open-questions.md`: update — decisions D1–D11 (mark D3/D4 as human review).
- `PROGRESS.md`: close the D5 open item for Active (it stays open for `blind-review-record`).

## Product Rules Impact

- Deterministic Heuristic Engine / LLM does not classify: n/a (neither the Engine nor the LLM is called; the class is the sealed one).
- Ventana without Pre-mortem/Containment/L_max: n/a (read-only).
- Sealed Reasoning hidden until the Actual Outcome: **applies**. Closed DTO (D3), Barbell only as a template (D4). Guards: exact-keys test of `ActiveDecisionSummary` and a screen test that seeds sentinel texts in Criterion, Assumptions, L_max, Pre-mortem, Containment and Barbell parts and checks that no `Text` contains them.
- No invented probabilities: **applies**. No R_c, P(RUIN), P(SURVIVAL), Initial Confidence or `%`; only integer counts. Guard: screen test without `%`.
- Dilemma content off the device: **applies**. No network (watched `fetch` in the test), no `console`, no AsyncStorage for the filter, errors without content.
- Crisis: n/a (no new user text is analyzed).
- i18n ES/EN: **applies**. New keys (`es.ts`/`en.ts`): `activeDecisions.validity.{fresh,aging,stale}` (chip `FRESH`/`AGING`/`STALE`, same terms in both languages), `activeDecisions.filters.{label,all,fresh,aging,stale,option}` (`option`: `"{{filter}} ({{count}})"`), `activeDecisions.card.{chosenOption,barbell}`, `activeDecisions.empty.{title,body}`, `activeDecisions.filterEmpty` (`{{filter}}`), `activeDecisions.loadError`. Reused: `evaluation.class.{canica,ventana}.chip`, `intake.statusQuoChip`, `intake.newDilemma`, `commit.barbell.bar.{a11y,safeLegend,betLegend}`.
- `CONSTRAINTS.md` rules touched: anti-hindsight shield ("except what the Check-in/Active features enable"), coral only on Ventana/Stale, colors from `@/theme`, text ≥ 11px and no `fontWeight` with Inter/Mono, i18n and untranslated user text, SQL with `?`, injected `Clock` (no `Date.now`), no `expo-sqlite` outside the adapter, no tests of components in `app/`, `await` on `renderRouter`/`fireEvent`, repositories without functions that edit sealed data.

## Implementation Plan

1. `validity.ts` + test table.
2. `listByStatus` + repository test.
3. `activeDecisions.ts` (DTO, counts) + service tests.
4. ES/EN i18n keys.
5. Components and route.
6. `renderRouter` test and adjustment of `navigation.test.tsx`.
7. Negative checks, `./init.sh`, ES/EN emulator, docs and evidence.

## Implementation Tasks

- [ ] `deriveValidity` and `VALIDITY_VALUES`; table: all intact → fresh; `secondary weakened` → aging; `key weakened` → aging; `secondary broken` → aging; `key broken` → stale; `key broken` + `secondary weakened` → stale; empty → fresh.
- [ ] `decisionRepository.listByStatus(statuses)` with `IN (?, …)`; empty list of states → `[]` without SQL.
- [ ] `listActiveDecisions`: excludes `reviewed`/`archived`/`reverted`, includes `pending_review`, D1 order, `hasBarbell`, status quo; exact `Object.keys` of the DTO.
- [ ] `countByValidity`.
- [ ] `ActiveDecisionsScreen`, `ValidityFilter`, `ActiveDecisionCard`; thin `active.tsx`.
- [ ] ES/EN i18n.
- [ ] `src/__tests__/active-decisions.test.tsx` (scenarios 1–8) and `navigation.test.tsx` (D11).
- [ ] Docs and evidence.

## Verification Plan

- Unit: `npx jest src/tracking src/db` — Validity table, `listByStatus`, closed DTO, listed states and order.
- Flow (`renderRouter`, `src/__tests__/active-decisions.test.tsx`, real `node:sqlite` database, `fetch` mock that fails and is checked as not called): seeds with `repositories(...)`/`committedDecision` and Assumptions with `state`; scenarios 1–6 and 8 on `/active` (scenario 1 also checks the band's `borderLeftColor` with `StyleSheet.flatten`: `semantic.convex` for Canica, `semantic.ruin` for Ventana); scenario 7 with the real flow `createDraft` → `confirmFacts` → `/commit/[id]` → Active tab (or `commitCanicaDecision` and tab focus). Sealed sentinel texts absent; no `%`.
- `npx jest src/__tests__/navigation.test.tsx` green after D11.
- Standard gate: `./init.sh` (feature list + `npm run typecheck` + `npm run lint` + `npm test`), exit 0; guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs` green without relaxing them.
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: (1) empty Active; (2) commit a Canica and a Ventana (with Barbell if the Option has a Signal) and see the `FRESH` cards with emerald/coral band and bar; (3) press filters (Stale (0) → message). Screenshots in `docs/evidence/active-decisions-list/` (`activas-empty-es.png`, `activas-list-es.png`, `activas-filter-empty-es.png`, `activas-list-en.png`). Aging/Stale cannot be produced on device until `assumption-checkin` (tests only). iOS not verified (no macOS). If the emulator's Expo Go has a database from another branch with a different schema, `adb shell pm clear host.exp.exponent`.

### Negative Checks

Apply, run, watch it fail (note the number of tests) and revert:

1. In `deriveValidity`, treat `secondary broken` as `stale` → the `validity.test.ts` table and scenario 2 fail.
2. Add `successCriterion` (or `barbellSafe`) to `ActiveDecisionSummary` and render it on the card → the exact-keys test and the sentinel-texts test fail.
3. Remove `'pending_review'` from `ACTIVE_DECISION_STATUSES` (or add `'reverted'`) → the listed-states test fails.
4. Use `semantic.ruin` for the Canica band → the band color test of scenario 1 fails.
5. Write a UI literal in `ActiveDecisionCard` → `no-hardcoded-ui-strings` fails.
6. Ignore the filter (always show all) → scenario 3 fails.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), count of new tests, result of each negative check, ES/EN emulator screenshots, in `docs/evidence/active-decisions-list/evidence.md` and a validation line in `feature_list.json`; session entry in `PROGRESS.md`.

## Validator Checklist

- [ ] Scope: no Check-in, Reevaluation, detail, dates or FAB.
- [ ] Scenarios 1–8 covered by green tests.
- [ ] Closed `ActiveDecisionSummary`; no sealed text nor Barbell part text on screen; no `%` or probabilities.
- [ ] Validity derived by `deriveValidity`, not persisted or editable.
- [ ] Coral only on Ventana and Stale; colors and typography from `@/theme`.
- [ ] `renderRouter` added; `navigation.test.tsx` adjusted without losing placeholder coverage.
- [ ] Negative checks fail and the tree is unchanged after reverting.
- [ ] Guards not relaxed; `./init.sh` exit 0.
- [ ] `feature_list.json`, `PROGRESS.md` and durable docs updated; ES/EN screenshots.
