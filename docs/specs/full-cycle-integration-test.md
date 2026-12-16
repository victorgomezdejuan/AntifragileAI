# Feature Implementation Spec: An integration test walks through the full cycle with a simulated clock

## Source Feature

- `id`: full-cycle-integration-test
- `area`: verification
- `depends_on`: commit-ventana-gate, stale-reevaluation, overconfidence-index (all `accepted`)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (note: "Success criterion 1 of the brief")
- `verification`: (1) "The test passes within the standard ./init.sh gate"; (2) "E2E walkthrough on an emulator (e.g. Maestro) in both languages"

## Goal

Close success criterion 1 of `docs/build-brief.md`: a single flow test (`renderRouter` over `./app`, within `npm test` and therefore `./init.sh`) walks **only through the UI** Dilemma → Facts → Ventana Evaluation → Ventana commitment → day-14 Check-in that leaves the Decision Stale → day-30 Blind Review (record and reveal) → I_s in Calibration, once in ES and once in EN, with all time controlled by a simulated clock (never the real date). In addition, an Android emulator walkthrough in ES and EN with screenshots.

It is a **verification** feature: it does not change product behavior.

## Non-Goals

- Changing product code (`app/`, `src/` outside `src/__tests__/`), schema, i18n, Engine or rules. If the test uncovers a product bug, stop and report it (it is not fixed here).
- Introducing a `ClockProvider`/React context or changing how screens get `systemClock`.
- Reevaluating the Stale Decision (keep/reopen/revert): already covered by `stale-reevaluation.test.tsx`. Here the Stale Decision stays `active` until the Review.
- LLM (prefill/explanations), Barbell, Canica, crisis signals, beta events and data deletion: covered by their own tests.
- Adding Maestro, Detox or another E2E tool (npm dependency, flow files or step in `init.sh`). See D4.
- Fixing `src/__tests__/delete-all-data.test.tsx` (date bug from `PROGRESS.md`), except for the bounded exception in D6.

## Job Story

When I change any piece of the cycle (Engine, commitment, Check-in, Review, Calibration),
I want a test to walk through the full cycle as a user would, in ES and EN, skipping 14 and 30 days without waiting,
so I know the product still fulfills its central promise without depending on the day the test runs.

## Users And Permissions

- Developer/agent: runs `./init.sh` or `npx jest src/__tests__/full-cycle.test.tsx`. No network, no special permissions.

## Planner decisions

- **D1 — Simulated clock without touching product.** Screens use the `systemClock` object from `src/lib/clock.ts` and pass it to the services (`clock.now()` on every call). The test creates `const clock = createFixedClock(T0)` and does `jest.spyOn(systemClock, 'now').mockImplementation(() => clock.now())` **before** `renderRouter` (precedent: `onboarding.test.tsx` scenario 3). Time is advanced only with `clock.advanceBy(...)`/`clock.set(...)`. The spy is restored in `afterEach`. Forbidden in this file: `Date.now()`, `new Date()` without an argument, `jest.useFakeTimers`/`setSystemTime` (they break RNTL's async waits) and seeds relative to the real time. `T0 = 2030-01-15T09:00:00.000Z`, deliberately far from today: the test gives the same result any day.
- **D2 — Everything through the UI.** Nothing is seeded with repositories or SQL: Draft from "Plantear un Dilema" (Raise a Dilemma), Facts with the form, commitment with the Ventana Button, Check-in, recording, reveal and Calibration. The database is only **read** for state assertions (`decision.status`, `blind_review`). Navigation uses presses (tabs, cards, buttons); `router.push` only if a screen offers no visible entry at that point (justify it in a comment).
- **D3 — ES and EN with the same walkthrough.** `describe.each` over a `{ lang, ...literals }` table with the anchor texts hand-written in each language (not `i18n.t(...)`, so that a broken translation fails). Language: `await i18n.changeLanguage('es')` in `beforeEach` and, for EN, `await act(async () => applyLanguagePreference('en'))` after startup (pattern from `overconfidence-index.test.tsx`). The EN Dilemma is created in EN (its status quo is "Do nothing / keep things as they are").
- **D4 — Emulator walkthrough without Maestro (HUMAN REVIEW).** Maestro is not installed (`which maestro` empty; Java 25 and Android SDK are). Installing it is external software on the user's machine, its YAML flow would not run in `./init.sh` or CI, and it cannot simulate the app's clock except by changing the device time. The verification says "e.g. Maestro": it is satisfied with a **manual walkthrough on Android emulator + Expo Go in ES and EN**, advancing the device time with `adb` for days 14 and 30 (method already used in `checkin-reminders`), with screenshots in `docs/evidence/full-cycle-integration-test/`. No unexecuted Maestro flow is versioned. The "E2E tool" question in `docs/risks-and-open-questions.md` moves to "Decided" as *deferred*, marked **pending human review**. If the environment does not allow changing the time (Expo Go crashes, emulator without `adb`), the implementer documents how far they got and the validator decides; it is not a reason to relax verification (1).
- **D5 — Walkthrough values.** One irreversible user Option with bounded L_max (firm Ventana), Confidence 70, one Key and one Secondary Assumption; day-14 Check-in with Key Broken (→ STALE); day-30 Review with partial Fulfillment (0.5) → I_s = 70 − 50 = **+20 puntos / +20 points**, n = 1, PROVISIONAL.
- **D6 — `delete-all-data.test.tsx`.** Out of scope. Minimal support exception: if on the implementation or validation date (from 2026-12-20 on) that test breaks `./init.sh`, the fix described in `PROGRESS.md` is allowed (do not filter by `status = 'active'`, or seed relative to the time used by the screens), in a separate change recorded in the session, without touching other assertions. **HUMAN REVIEW**: preferably fix it beforehand, separately.

## Acceptance Scenarios

All in `src/__tests__/full-cycle.test.tsx`, run for `es` and `en`, without network (`fetch` rejected and `expect(fetchMock).not.toHaveBeenCalled()`), with `createFakeNotificationScheduler('granted')`.

### Scenario 1: day 0, Dilemma → Ventana Evaluation

Given the freshly installed app with the disclaimer accepted and the clock at T0
When the user raises a Dilemma with one Option, saves it, opens "Completar Hechos" (Complete Facts), answers (user Option: reversible "no", bounded L_max with text and magnitude, the rest without opening conditionals; status quo: Canica) and taps "Confirmar Hechos" (Confirm Facts)
Then `/evaluation/<id>` opens with the VENTANA class and the button "Comprometer Ventana" / "Commit Window"; `dilemma.status = 'evaluated'`.

### Scenario 2: day 0, Ventana commitment

Given the Ventana Evaluation
When the user opens the commitment, chooses the Option (L_max prefilled), writes Pre-mortem, Containment Plan, Criterion, Confidence 70, Key and Secondary Assumption and seals with a long press
Then `commit-done` appears; the Decision is `active`, `reversibility_class = 'ventana'`, `committed_at = T0`; `blind_review.scheduled_for = T0 + 30·DAY_MS`; the fake scheduler has `checkin-<id>` with `fireAt = T0 + 14·DAY_MS` and `review-<id>` with `fireAt = T0 + 30·DAY_MS` (with `waitFor`, the sync is `void`); no sealed text is visible on screen.

### Scenario 3: day 14, Check-in → Stale

Given the clock at T0 + 14·DAY_MS − 1 ms
When the user opens Active
Then the Card is FRESH and does not show "CHECK-IN PENDIENTE" / "CHECK-IN DUE"
And after advancing 1 ms and focusing Active again, it does show it
When the user opens the Card, marks the Key Assumption as Broken and saves
Then they see `checkin-stale-note`; on returning, the Card has the STALE chip and the Reevaluation Alert; the Decision stays `active`; the Review tab lists it under Scheduled with "Disponible en 16 días" / "Available in 16 days".

### Scenario 4: day 30, Blind Review (exact boundary)

Given the clock at T0 + 30·DAY_MS − 1 ms
When the user focuses Review
Then the Review is still Scheduled (not Available)
When the clock reaches T0 + 30·DAY_MS and Review is focused again
Then it appears under Available; `decision.status = 'pending_review'` (promoted); on opening it they see "Día 30" / "Day 30", the Criterion (D1 of `blind-review-record`) and no other sealed data
When they record the Actual Outcome, partial Fulfillment and confirm the dialog (spied `Alert.alert`, button "Registrar"/"Record")
Then `blind-review-recorded`; `decision.status = 'reviewed'`; `checkin-<id>` and `review-<id>` are no longer scheduled.

### Scenario 5: reveal and I_s

Given the recorded Review
When the user taps "Revelar mi razonamiento original" / "Reveal my original reasoning"
Then they see "Lo que pensabas · Día 0" with Criterion, Confidence "70 de 100" / "70 out of 100", Pre-mortem and Containment, and "Lo que ocurrió · Día 30" / "What happened · Day 30"; `revealed_at = T0 + 30·DAY_MS`
When they open the Calibration tab
Then they see "+20 puntos"/"+20 points", "Sobreconfianza"/"Overconfidence", "Confianza media 70 de 100", "Cumplimiento medio 50 de 100", "Basado en 1 revisión revelada"/"Based on 1 revealed review" and PROVISIONAL; no text contains `%`.

### Scenario 6: independence from the real date

Given the real system date is anything (today, or after 2026-12-20)
When the test runs
Then it passes the same; negative 4 proves it.

## Repository Research

### Files Inspected

- `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md` (Time, Verification), `docs/build-brief.md` (criterion 1), `docs/technical-discovery.md` (Testing), `docs/risks-and-open-questions.md` ("E2E tool").
- `src/lib/clock.ts` — `systemClock`, `createFixedClock` (`set`, `advanceBy`), `DAY_MS`.
- `app/_layout.tsx`, `ActiveDecisionsScreen.tsx`, `CheckinScreen.tsx`, `CommitCanicaScreen.tsx`, `FactsForm.tsx`, `BlindReviewListScreen.tsx`, `BlindReviewScreen.tsx` — all use the module's `systemClock`; no `Date.now()`/`new Date()` in product code outside `clock.ts` (grep).
- `src/__tests__/onboarding.test.tsx` (spy on `systemClock.now`), `dilemma-draft.test.tsx` (Draft via UI), `facts-form.test.tsx` (`fact-<optionId>-<field>-<key>`, `fact-<id>-lMaxText`), `commit-ventana.test.tsx` (`fillValidForm`, `commit-ventana-submit`), `assumption-checkin.test.tsx`, `stale-reevaluation.test.tsx`, `blind-review-record.test.tsx` (record dialog), `blind-review-reveal.test.tsx`, `overconfidence-index.test.tsx` (Calibration texts, EN), `review-reminder.test.tsx`.
- `src/notifications/testing/fakeNotificationScheduler.ts` (`requests()` with `fireAt`), `src/tracking/checkinSchedule.ts` (`now >= anchor + 14 d`), `src/review/blindReview.ts` (availability by `scheduled_for`), `src/calibration/overconfidence.ts` (weights 1/0.5/0).
- `jest.setup.ts`, `package.json` (`testTimeout: 20000`).
- Environment: `maestro` and `adb` are not on the PATH; `adb` exists in `%LOCALAPPDATA%\Android\Sdk\platform-tools`; Java 25.

### Existing Patterns To Follow

- Standard flow-test header: `resetDatabaseForTests()`, `AsyncStorage.clear()`, `saveDisclaimerAcceptance(0)`, `fetch` rejected, fake scheduler, spies restored one by one (never `jest.restoreAllMocks()`: it would empty the global `openExpoSqliteDatabase` mock).
- `await` on `renderRouter` and `fireEvent.*` (`CONSTRAINTS.md`); helpers `tabButton`, `textOf`, `allText` copied locally (there is no shared flow-helpers module; do not create one).

### Current Gaps

- No test walks through the whole cycle via the UI: the existing ones seed Decisions with repositories, and several with dates relative to the real time (`Date.now() - daysAgo`).
- There is no E2E tool (D4).

## Technical Approach

A new file `src/__tests__/full-cycle.test.tsx` with `describe.each(LANGS)` and one `it` per language (the cycle is a single stateful walkthrough; splitting it into several `it` would force seeding). Local per-step helpers (`createDilemma`, `answerFacts`, `commitVentana`, `checkinToStale`, `recordReview`, `revealAndCalibrate`) so the body reads like the cycle. Test-specific timeout (`it(..., 90_000)` or the minimum needed), without changing the global `testTimeout`. Date assertions compare with `T0 + k·DAY_MS`, never with the real time.

## Expected File Changes

- `src/__tests__/full-cycle.test.tsx` — create.
- `docs/evidence/full-cycle-integration-test/evidence.md` + PNG screenshots (ES and EN) — create.
- `ARCHITECTURE.md` — update "Time": flow tests that cross days simulate time with a `FixedClock` to which `jest.spyOn(systemClock, 'now')` delegates (not `Date.now()` nor fake timers); cite `full-cycle.test.tsx`.
- `docs/risks-and-open-questions.md` — move "E2E tool" to Decided (D4, deferred, human review).
- `docs/technical-discovery.md` — E2E line: refer to D4.
- `feature_list.json` (this entry only), `PROGRESS.md`.
- No file in `app/` or production `src/`.

## Visual Design Impact

- UI involved: no (it is only walked through). The emulator screenshots document, they do not change design.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — simulated-clock pattern in flow tests.
- `CONSTRAINTS.md`: not needed — the `Clock` rule already exists; no rule is added that existing tests violate (debt in `PROGRESS.md`). **Optional human review**: turn D1 into a rule for new flow tests.
- `AGENTS.md`: not needed.
- `docs/risks-and-open-questions.md`, `docs/technical-discovery.md`: update (D4).
- `docs/architecture/modules.md`: not needed (no module changes).

## Product Rules Impact

- Deterministic Engine; the LLM does not classify: applies (verifies) — the VENTANA class comes from the Engine without network; `fetch` never called.
- No Ventana without Pre-mortem, Containment and bounded L_max: applies (verifies) — the commitment is made with all three; the negative gate is already covered by `commit-ventana.test.tsx`.
- Sealed Reasoning immutable and hidden until the Actual Outcome: applies (verifies) — after committing, in Active, Check-in and Review before recording, Pre-mortem, Containment, L_max, Assumptions (except in Check-in, which shows them by design) and Confidence do not appear; only after the reveal.
- No invented probabilities: applies (verifies) — no `%` in Calibration or the reveal.
- Dilemma content on the device: applies (verifies) — no network; notifications without user text (assertion on `title`/`body` of `requests()`).
- Crisis signals: not applicable (neutral texts; covered by `crisis-interruption.test.tsx`).
- i18n ES/EN: applies (verifies) — the whole walkthrough in both languages; new keys: none.

`CONSTRAINTS.md` rules touched: injected `Clock` (D1), `await` with `renderRouter`/`fireEvent`, `MUST NOT` tests inside `app/`, gate `npm run typecheck && lint && test`, consistent `feature_list.json` (`evidence_file` on acceptance), `init.sh` without long-running processes (the emulator is manual), notifications only through `src/notifications` with content-free templates (verified), Index in points with `n` and "provisional" (verified), `revealed_at` only with `revealBlindReview` and Actual Outcome only with `recordBlindReview` (exercised through the UI).

## Implementation Plan

1. Run `./init.sh` (green baseline; if it fails because of D6, apply the exception).
2. Write the test in ES step by step (scenarios 1→5), running it with `npx jest src/__tests__/full-cycle.test.tsx` after each step.
3. Parameterize with the ES/EN table and make EN pass.
4. Negatives, revert, full `./init.sh`.
5. Emulator walkthrough in ES and EN (D4), screenshots and `evidence.md`.
6. Documentation (ARCHITECTURE, risks, discovery), `feature_list.json`, `PROGRESS.md`.

## Implementation Tasks

- [ ] Header, `systemClock.now` spy → `clock.now()`, fake scheduler, `fetch` rejected.
- [ ] Step helpers and ES/EN literals table.
- [ ] Scenarios 1–5 with UI and database assertions.
- [ ] Notification assertion (`fireAt` and templates without user text).
- [ ] Negatives 1–5 recorded.
- [ ] ES/EN emulator with screenshots.
- [ ] Docs and artifacts.

## Verification Plan

- `npx jest src/__tests__/full-cycle.test.tsx` → 2 green tests (ES, EN); run it 3 times in a row to rule out flakiness.
- `./init.sh` → exit 0; expected count 106 suites / 1945 tests (baseline 105 / 1943 + 2).
- Real date irrelevant: negative 4 proves that without the spy it fails; with it, it does not depend on the day.
- Emulator (manual, D4): Android emulator + Expo Go (`npx expo start --android`), Expo Go data cleared (`adb shell pm clear host.exp.exponent`). Per language: raise Dilemma → Facts → VENTANA Evaluation → commit; `adb shell settings put global auto_time 0` and `adb shell cmd alarm set-time <T+14d ms>` → Active CHECK-IN DUE → Check-in Key Broken → STALE; `set-time <T+30d ms>` → Review Available "Day 30" → record → reveal → Calibration +20. Restore `auto_time 1`. Minimum screenshots per language: Evaluation, commitment done, Active STALE, Review day 30, reveal, Calibration. iOS not verified (no macOS).

### Negative Checks

Apply, run `npx jest src/__tests__/full-cycle.test.tsx`, note failing tests, revert and check empty `git diff` on product:

1. `src/decision/commit.ts`: `REVIEW_HORIZON_DAYS = 31` instead of 30 → scenario 2/4 fails (2 tests).
2. `src/calibration/overconfidence.ts`: `partial` weight 0.5 → 0.6 → the I_s fails (2 tests).
3. `src/tracking/validity.ts`: do not derive STALE with a Key Broken → scenario 3 fails (2 tests).
4. Remove the `jest.spyOn(systemClock, 'now')` from the test → it fails (the real date is not T0+14/30 d) (2 tests).
5. `src/i18n/locales/en.ts`: `review.form.day` `'Day {{day}}'` → `'Día {{day}}'` → only EN fails (1 test); `catalogs.test.ts` does not detect it, the cycle does.

## Evidence To Capture

- Output of `npx jest src/__tests__/full-cycle.test.tsx` (3 runs) and of `./init.sh` (suites/tests).
- Negatives with number of failing tests.
- ES/EN screenshots in `docs/evidence/full-cycle-integration-test/` and the time-change method used; what could not be verified on the emulator.

## Validator Checklist

- [ ] Only the test, the evidence and the listed documentation change; nothing in product (`git diff --stat`).
- [ ] The test walks through the cycle via the UI without seeding with repositories/SQL (D2).
- [ ] No `Date.now()`, `new Date()` without an argument, fake timers or seed relative to the real time in the test (grep).
- [ ] ES and EN pass; hand-written literals, not `i18n.t`.
- [ ] Negatives fail as described and the tree is left clean.
- [ ] `./init.sh` green; global `testTimeout` unchanged.
- [ ] ES/EN emulator walkthrough with screenshots, or documented limitations (D4, human review).
- [ ] D4 and D6 recorded as pending human review in `PROGRESS.md`/risks.
- [ ] `feature_list.json` and `PROGRESS.md` updated.
