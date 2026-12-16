# Progress Log

Verified state, open items and a short log of the latest sessions. Older sessions are in `docs/progress/`; each feature's evidence, in `feature_list.json`.

## Current verified state

- Repository root: `C:\Training\DevExpert\AntifragileAI`
- Standard startup path: `./init.sh`
- Standard verification path: `./init.sh` (= `npm ci` if `node_modules/` is missing or stale + `node scripts/check-feature-list.mjs` + `npm run typecheck && npm run lint && npm test`). Manual app startup: `npx expo start`.
- Feature in progress: none. `full-cycle-integration-test` is `accepted` on branch `feature/full-cycle-integration-test` (`feature-flow`, session 040; independent validation 2026-12-15, PR opened by the orchestrator). `beta-anonymous-events` is `accepted` (PR #40, merged into `main`). `overconfidence-index` is `accepted` (PR #39, merged into `main`). `review-reminder` is `accepted` on branch `feature/review-reminder` (`github-flow` worktree; independent validation 2026-12-14, local commit, the orchestrator publishes). `blind-review-reveal` is `accepted` on branch `feature/blind-review-reveal` (local commit, no push or PR yet). `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer` and the six Engine rules (`engine-reversibility-rule`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`), `dilemma-draft-capture`, `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction`, `delete-all-data`, `evaluation-screen`, `llm-facts-prefill`, `commit-canica-decision`, `llm-explanations`, `crisis-signal-interruption`, `commit-ventana-gate`, `decision-barbell-structure`, `active-decisions-list`, `assumption-checkin`, `checkin-reminders`, `stale-reevaluation` and `blind-review-record` (merged into `main`) are `accepted`.
- Next ready features: see `node scripts/features.mjs ready` (none left: all 33 features are `accepted` once this PR is merged).
- Full cycle (`full-cycle-integration-test`, this branch): `src/__tests__/full-cycle.test.tsx` walks through the UI, in ES and EN, Dilemma → Facts → Ventana Evaluation → commitment → day-14 Check-in (Key Broken, Stale) → day-30 Blind Review (record, reveal) → I_s +20 in Calibration, with `systemClock.now` delegated to a `FixedClock` (T0 = 2030-01-15) and without seeding anything; it runs inside `./init.sh`. E2E tool deferred (D4): the on-device walkthrough is manual (emulator + Expo Go + time via `adb`).
- Anonymous beta events (`beta-anonymous-events`, this branch): Settings has the "Eventos anónimos de la beta" ("Anonymous beta events") card (switch off by default; note that this version has no server). With consent (`antifragile.betaEventsConsent`) **and** an `https://` endpoint in `expo.extra.betaEventsEndpoint` (unset today, so nothing is sent), the UI emits `dilema_evaluado`, `decision_comprometida` (class), `checkin_completado` and `revision_revelada` through the `getRecordBetaEvent()` gateway (`src/telemetry`) with the closed payload `{ schema: 1, event, betaId }` and a random UUID `antifragile.betaEventsId`; no queue or retry. Disabling or deleting all data removes both keys. `revealBlindReview` returns `{ revealed }`. No migration (v5).
- Calibration (`overconfidence-index`, this branch): the Calibration tab shows the Overconfidence Index of the **revealed** Reviews (Reverted included): signed I_s in points ("+14 puntos" / "+14 points"), direction by sign, average Confidence and average Fulfilment as "N de 100" ("N out of 100") in two flat bars, "Basado en N revisiones reveladas" ("Based on N revealed reviews") and a PROVISIONAL chip if n < 5; empty state with n = 0. It is recomputed on focus (`loadCalibration`, never persisted; deleting a Decision excludes it). Closed DTO `CalibrationView`; `PlaceholderScreen` removed. No migration (v5).
- Day-30 reminder (`review-reminder`, this branch): every Decision in `REVIEWABLE_STATUSES` (Reverted ones too) without an Actual Outcome has a local notification `review-<id>` at its exact `blind_review.scheduled_for` (content-free i18n template, `data` `{ kind: 'review', decisionId }`, channel `review`), scheduled only by `syncReviewReminders` (`src/review/reminders.ts`) on startup, after committing (chained after the Check-in one), after recording and when Review gains focus; due ones are not rescheduled but are kept; recording cancels it. Tapping it opens `/blind-review/[id]` through the single hook `useReminderNavigation` (`src/navigation`, replaces `useCheckinReminderNavigation`).
- Blind Review reveal (`blind-review-reveal`, this branch): a Recorded Review is revealed from `/blind-review/[id]` ("Revelar mi razonamiento original" / "Reveal my original reasoning" button, no dialog; `revealed_at` = Clock once, idempotent, without changing `decision.status`) and shows "Lo que pensabas · Día 0" ("What you thought · Day 0": Criterion, Confidence "N out of 100" without `%`, Pre-mortem and Containment if present, sealed Evaluation as chips or "not available") next to "Lo que ocurrió · Día N" ("What happened · Day N": Actual Outcome, Fulfilment, shocks), read-only; the Review tab gains the Revealed section. Closed DTO `BlindReviewRevealView`. No migration.
- Blind Review (`blind-review-record`): the Review tab lists Available (from `scheduled_for`, day 30 in fixed ms, no upper limit), Scheduled (days remaining) and Recorded-not-revealed; `/blind-review/[id]` records, once, the Actual Outcome, Fulfilment (met/partial/not met) and 0–3 shocks after a dialog, with a crisis gate and without showing the Sealed Reasoning (exception D1: the Success Criterion; no Barbell Bar). An in-progress Decision moves to `reviewed`; a Reverted one stays `reverted`. `promoteDueReviews` writes `pending_review` (informative) on startup and when Review gains focus; a due Review removes the Check-in reminder even if the Decision is still `active` (D7). No migration (v5).
- Reevaluation (`stale-reevaluation`): a Stale Decision (Key Assumption Broken) without an Actual Outcome shows the Reevaluation Alert in Active (coral block + "Reevaluar" / "Re-evaluate") and in the Check-in; `/reevaluation/[id]` offers keep (justification 1–500, crisis gate, stored and not shown again), reopen (new Draft with `replaces_decision_id`, text and Options copied; at most one non-discarded) and revert (dialog; `active`/`pending_review` -> `reverted`, leaves Active, reminders resynced, the Blind Review is kept). Append-only `reevaluation` log (v5).
- Check-in reminders (`checkin-reminders`): each `active` Decision without an Actual Outcome has a local notification `checkin-<id>` (content-free i18n template, `data` `{ kind, decisionId }`) at `anchor + k·14 d` (anchor = last Check-in or commitment), synced by `syncCheckinReminders` on startup, when Active gains focus, after a Check-in and after committing; tapping it opens `/checkin/[id]`. Append-only `checkin` log (v4), also for "Todo sigue igual" ("Nothing has changed"). Active marks `CHECK-IN PENDIENTE` (`CHECK-IN DUE`) and, with permission denied, shows the `active-decisions-reminders-off` notice. First real `expo-notifications` adapter (`~58.1.11`) in `src/notifications/expoNotificationScheduler.ts`.
- Assumption Check-in (`assumption-checkin`): tapping an Active card opens `/checkin/[id]`; the user marks each Assumption Intact/Weakened/Broken (Broken terminal), sees the derived Validity live and saves in one transaction (`saveCheckin` → guarded `assumptionRepository.changeState` + `assumption_change` row `checkin`). Closed `CheckinView` (text, weight and state of the Assumptions on top of what Active has). No migration (v3).
- Active tab (`active-decisions-list`): `src/tracking` lists the `active`/`pending_review` Decisions as Decision cards (class band and chip, derived Validity chip with `deriveValidity`, chosen Option and Dilemma text; template Barbell Bar if Barbell was sealed) with All/Fresh/Aging/Stale in-memory filters and an empty state; closed `ActiveDecisionSummary` (nothing sealed). No migration (v3).
- `ENGINE_VERSION = '0.6.0'` (rules 1–6). `OptionFacts` without provisional fields (`ruinDomains` informative).
- Current blocker: none. `origin` remote on GitHub and `gh` authenticated; `github-flow` available on `main`.
- `antifragile.db` schema: v5 (v2: `option_facts`, `dilemma.facts_confirmed_at`; v3: `evaluation_explanation` cache; v4: `checkin` Check-in log; v5: `reevaluation` log + unique index `dilemma_one_active_replacement`; `blind-review-record` adds no migration).
- Confirming the Facts evaluates the Dilemma (`draft`/`evaluated` -> `evaluated`); the Evaluation is recomputed when shown (not persisted) and is only sealed on commitment. The body of Warnings and Signals may come from the LLM (one call per confirmation, cached in `evaluation_explanation`) through the real `getExplainEvaluation()` gateway; without `extra.explanationEndpoint` in `app.json` (today) it answers `not_configured` without network and templates are shown.
- Ventana commitment (`commit-ventana-gate`, this branch): the Ventana Evaluation offers "Comprometer Ventana" ("Commit Window"); `/commit/[id]` adds L_max (bounded in the chosen Option's Facts, prefilled text), Pre-mortem and Containment Plan and seals with a long press (1.2 s) or an alternative dialog (visible button or accessible action `activate`); `commitVentanaDecision` shares the transaction with Canica (`sealDecision`). Criterion, Assumptions, L_max, Pre-mortem and Containment go through the crisis gate (also in Canica).
- Barbell structure (`decision-barbell-structure`, this branch): if the chosen Option has a Barbell Signal (firm or by doubt) in the recomputed Evaluation, `/commit/[id]` offers the optional `BarbellFields` section (`BARBELL ~90/10` chip, template Barbell Bar, safe part and convex bet); it is sealed in `barbell_safe`/`barbell_bet` in the same transaction (both or neither, empty → `NULL`; the service rejects `barbell_not_signaled`); the parts go through the crisis gate; the committed state only shows the bar. No migration (v3).
- Commitment (`commit-canica-decision`, PR #24): Canica through `/commit/[id]`; in one transaction `evaluated -> committed`, `active` Decision with sealed Facts and Evaluation, `intact` Assumptions and Blind Review at 30 days; no migration of its own. `withTransaction` serializes per connection.
- Crisis signals (`crisis-signal-interruption`, `src/safety`): local ES/EN patterns (no network) when saving a Draft (it is saved and the Help resources are shown), in `requestPrefill` before the LLM gateway and in `confirmFacts` before `evaluate()`; the LLM's `crisisSignal: true` discards the result and flags the Dilemma in memory only; route `/help-resources` with resources by region (ES/US/GB + fallback, pending human review).
- LLM prefill: "Pedir análisis" ("Request analysis") in a Draft's Facts form, in memory only until "Confirmar Hechos" ("Confirm Facts"); the app calls the proxy only through `getExtractDilemma()` and `getExplainEvaluation()`; shared anonymous token in `antifragile.installationToken`; proxy URLs unset (`app.json` `extra.extractionEndpoint` / `extra.explanationEndpoint`).
- Last product verification: 2026-12-15 — `./init.sh` exit 0: typecheck, lint and 106 suites / 1945 tests green (`feature/full-cycle-integration-test`, session 040). Last Android emulator walkthrough ES/EN: 2026-12-15 (`full-cycle-integration-test`: full cycle with the time advanced to day 14 and day 30; the emulator's Expo Go is left with a revealed EN Decision and the language set to English).

## Open items and risks

Consolidated on 2026-12-02 from the "Unresolved risks" of sessions 001–015 (only what is still open). Whoever closes an item removes it from here and records it in their session. Product risks live in `docs/risks-and-open-questions.md`.

### Obligations for future features

- Every feature that adds a local store adds it to `deleteAllData` and its test (`CONSTRAINTS.md`).
- Beta events (`beta-anonymous-events`): before measuring the beta, a receiver must be deployed, `expo.extra.betaEventsEndpoint` (`https://`) set and the beta's privacy policy reviewed (the disclaimer does not mention the events; D9). Every new event or property changes the `CONSTRAINTS.md` rule first.
- Editing the **text or Options** of an `evaluated` Dilemma (D9 of `evaluation-screen`): the editor is still `draft`-only; today only the Facts can be corrected. The feature that adds it must move it back to `draft` (or reevaluate in the same transaction) and clear `facts_confirmed_at`.
- Future writers: `option_facts` and `assumption` have no sealing trigger on INSERT (D4 of `commit-canica-decision`, no migration so as not to clash with `llm-explanations`' v3); today only `confirmFacts` (status in `markEvaluated`) and `sealDecision` (`commitCanicaDecision`/`commitVentanaDecision`, status in `markCommitted`) insert. `assumption-checkin` does not insert into those tables: it only does a guarded `UPDATE` of `assumption.state` (previous state + Decision in progress + no Actual Outcome) and inserts into `assumption_change`. Every new writer must check the status in the same transaction or add the trigger in a new migration.
- Every feature that analyses or evaluates new user text (Check-in/Review notes) goes through the `src/safety` crisis gate (`CONSTRAINTS.md`); on commitment, Criterion, Assumptions, Barbell parts, L_max, Pre-mortem and Containment are already scanned.
- `decision.status` is only written by `markReverted` (`revertDecision`), `markPendingReviewDue` (`promoteDueReviews`) and `markReviewed` (`recordBlindReview`); `reevaluation` rows are only inserted by `maintainDecision`/`revertDecision`/`reopenDecision` with their guard (`CONSTRAINTS.md`). Archiving (`archived`) has no writer yet.
- Every feature on Decisions: Validity is always derived with `deriveValidity` from `src/tracking` (not persisted); every new screen on Decisions starts from a closed DTO like `ActiveDecisionSummary` (anti-hindsight shield).
- LLM proxy: platform adapter and deployment pending (EU region, managed secrets; `proxy/README.md`); on deployment, set the `https://` URLs in `app.json` -> `expo.extra.extractionEndpoint` and `expo.extra.explanationEndpoint` and verify on device the real success of the prefill and explanations (today only with doubles). Rate limiting is in memory per instance and the token is self-generated (forgeable).
- LLM maintenance (follow-up of `llm-explanations`): consolidate the upstream call in `proxy/handler.ts` with `proxy/upstream.ts` and the client `src/llm/client.ts` with `src/llm/explanationClient.ts` (duplicated today and covered by their tests; not done during integration so as not to touch the accepted extraction code).
- Migrations: `main` is on v5 (`reevaluation`); `blind-review-record` adds no migration; the next one that adds schema uses v6 (or renumbers its own if it clashes with another parallel branch).
- Deleting a Decision leaves its Dilemma `committed` without a Decision (the trigger prevents going back); decide when a feature that deletes Decisions exists.

### Product and legal (non-blocking)

- Help resources (`crisis-signal-interruption`, D6): numbers and texts in `src/safety/resources.ts` (ES 024/112, US 988/911, GB Samaritans 116 123/999, fallback 112 EU + Find A Helpline) **pending human review** before publishing; LatAm has no resources of its own. The list of local patterns also deserves expert review (false negatives/positives).
- LLM crisis flag in memory only (`crisis-signal-interruption`, D4): after restarting the app, a Dilemma flagged only by the LLM (without a local pattern) can be evaluated by filling in the form by hand. Human decision: persist it in a v4 migration.
- Disclaimer text pending legal/user review: the Anthropic mention is not verified against its retention/training policy; example emergency numbers; GDPR and the stores may require a linked privacy policy. Any content change bumps `DISCLAIMER_VERSION`.
- "U >> L" (bounded Upside far greater than a small L_max) is classified as `linear` today; deferred to the beta (needs an Upside magnitude and a new Engine version).

### Quality, guards and platform

- E2E tool deferred (`full-cycle-integration-test`, D4, **pending human review**): no Maestro/Detox; the cycle is covered by `full-cycle.test.tsx` and the on-device walkthrough is manual. Optional human review: turn the simulated clock pattern (D1) into a `CONSTRAINTS.md` rule for new flow tests (today several tests seed relative to the real time).
- Emulator: the shared emulator's Expo Go had a v3 database (from the `llm-explanations` branch) and this branch (v2) showed `DatabaseVersionError`; for the `commit-canica-decision` walkthrough Expo Go's data was cleared (`adb shell pm clear host.exp.exponent`). Whoever alternates branches with different schemas on the same emulator will have to do the same.
- Jest: in 1 of 3 full runs "A worker process has failed to exit gracefully" appeared (no failures; it does not reproduce in the new suites on their own). Not diagnosed (`--detectOpenHandles`).
- "Confirmar Hechos" ("Confirm Facts") disabled during the analysis (`llm-facts-prefill`, I5) without an automated test: RNTL v14's `fireEvent.press` waits for the async handler inside `act`.
- Heuristic guards: the UI-literals one works per line (it does not see multi-line JSX or props with other names) and the Engine purity one works on text (it would not detect a dynamic import).
- Typed routes: they live in `.expo/types` (ignored) and are only regenerated with `npx expo start`; without that file `tsc` accepts any route.
- Accessibility (`overconfidence-index`): on the emulator, `font_scale` 1.3 did not change the text size in Expo Go even after reopening it, so Calibration with large text remains unverified (the bars use `flexWrap` in the header).
- Accessibility: with `font_scale` 1.3 the "Calibración"/"Calibration" tab is truncated ("Calibra…"); the accessible tab labels ("…, tab, 1 of 4") are generated by React Navigation in English.
- Dependencies: `npx expo-doctor` 19/20 because of pre-existing patch drift (fix with `npx expo install --check` in a maintenance task); `npm audit` with moderate transitive vulnerabilities in the Expo toolchain (do not use `npm audit fix --force`).
- Jest: in one run with a cold transform cache, the first test in `evaluation-screen.test.tsx` exceeded the 20 s `testTimeout` and dragged down the rest of the suite (overlapping acts); three later full runs and `./init.sh` green. Watch whether it repeats (raise that test's timeout or warm the cache).
- Unverified: iOS (no macOS; nor `deleteDatabaseAsync` and its WAL files on iOS); the `delete-all-data` deletion on device (tests only: the emulator's Expo Go had data from another session); absence of a white flash on startup in a native build; `StartupErrorScreen` only through tests. `node:sqlite` is experimental (tests only).
- Naming: the `-warning` suffix of `engine-skin-in-the-game-warning` no longer describes the output (it is a Signal); it only affects the id.

### Environment notes

- Notifications in Expo Go (Android, `checkin-reminders`): local ones are scheduled and shown (inexact `RTC_WAKEUP` alarm, +1 h window), but `setNotificationChannelAsync` fails with a NullPointerException (Expo Go's fallback channel is used) and **tapping the notification closes Expo Go** (`LauncherActivity`: "Cannot access database on the main thread"). Verify opening the Check-in on tap in a development build. To see a notification without waiting 14 days: `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>` (and restore `auto_time 1`). `expo start` updated Expo Go to 58.0.7 by reinstalling it (its data is wiped).
- With Expo Go, changing `font_scale` (or any configuration change that reloads) with airplane mode on makes the bundle reload fail ("Failed to download remote update"): offline tests are done with the bundle already loaded and without touching the configuration. Cold start without network remains unverified until there is a build.
- Android emulator (Medium_Phone_API_36.1 + Expo Go 58.0.6, updated by `expo start` from 58.0.5): the first `adb install`/`expo start --android` may hang the package service; a cold boot of the emulator solves it. Expo Go's floating button covers the top-right corner of the header (Expo Go only).

## Session log

Archived sessions (verbatim text in `docs/progress/sessions-001-013.md`, `docs/progress/sessions-014-015.md`, `docs/progress/sessions-016.md`, `docs/progress/sessions-017-019.md`, `docs/progress/sessions-020.md`, `docs/progress/sessions-021.md`, `docs/progress/sessions-022.md`, `docs/progress/sessions-023.md`, `docs/progress/sessions-024-030.md`, `docs/progress/sessions-031.md`, `docs/progress/sessions-032.md`, `docs/progress/sessions-033.md`, `docs/progress/sessions-034.md`, `docs/progress/sessions-035.md` and `docs/progress/sessions-036.md`):

| Session | Date | Feature / goal | Result |
| --- | --- | --- | --- |
| 001 | 2026-11-09 | Discovery and minimal harness | Discovery docs, `AGENTS.md`, `init.sh`, `feature_list.json` (33 features) |
| 002 | 2026-11-09 | `bootstrap-expo-app` | accepted |
| 003 | 2026-11-20 | `design-theme-tokens` | accepted |
| 004 | 2026-11-20 | `i18n-es-en` | accepted |
| 005 | 2026-11-20/23 | `local-db-schema` | accepted |
| 006 | 2026-11-23 | `onboarding-disclaimer` | accepted |
| 007 | 2026-11-23 | `engine-reversibility-rule` | accepted |
| 008 | 2026-11-24 | `engine-asymmetry-profile` | accepted |
| 009 | 2026-11-24 | `engine-barbell-signal` | accepted |
| 010 | 2026-11-24 | `engine-via-negativa-signal` | accepted |
| 011 | 2026-11-24 | `engine-lindy-signal` | accepted |
| 012 | 2026-11-25 | `engine-skin-in-the-game-warning` | accepted |
| 013 | 2026-11-26 | `dilemma-draft-capture` | accepted (after a docs revise) |
| 014 | 2026-12-02 | `github-flow` skill adapted (tooling) | no status change |
| 015 | 2026-12-02 | Review of skills and harness (`check-feature-list.mjs`) | no status change |
| 016 | 2026-12-02 | Reduce the context of `PROGRESS.md`/`ARCHITECTURE.md` (docs) | no status change |
| 017 | 2026-12-02 | Reduce `feature_list.json` (evidence to `docs/evidence/`) | no status change |
| 018 | 2026-12-02 | Retire the discovery skills (tooling) | no status change |
| 019 | 2026-12-02 | Claude Code permissions and automatic publishing (push + PR) | no status change |
| 020 | 2026-12-02 | `facts-manual-form` | accepted |
| 021 | 2026-12-08 | `dilemma-discard` | accepted |
| 022 | 2026-12-08 | `llm-proxy-extraction` | accepted |
| 023 | 2026-12-08 | `delete-all-data` | accepted |
| 024 | 2026-12-08 | `evaluation-screen` | accepted |
| 025 | 2026-12-09 | `llm-facts-prefill` | accepted |
| 026 | 2026-12-09 | `commit-canica-decision` | accepted |
| 027 | 2026-12-09 | `llm-explanations` | accepted |
| 028 | 2026-12-10 | `crisis-signal-interruption` | accepted |
| 029 | 2026-12-10 | `commit-ventana-gate` | accepted |
| 030 | 2026-12-10 | `decision-barbell-structure` | accepted |
| 031 | 2026-12-11 | `active-decisions-list` | accepted |
| 032 | 2026-12-12 | `assumption-checkin` | accepted |
| 033 | 2026-12-12 | `checkin-reminders` | accepted |
| 034 | 2026-12-12 | `stale-reevaluation` | accepted |
| 035 | 2026-12-12 | `blind-review-record` | accepted |
| 036 | 2026-12-14 | `blind-review-reveal` | accepted |

### Session 037

- Date: 2026-12-14
- Goal: `review-reminder` (implementer; spec `docs/specs/review-reminder.md`, D1–D7; branch `feature/review-reminder`, `github-flow` worktree).
- Done: `CONSTRAINTS.md` before the code (rule for `syncReviewReminders` and the single navigation hook); `src/review/reminders.ts` (`syncReviewReminders`, `buildReviewReminder`, `parseReviewReminderData`, prefix `review-`, channel `review`) and export; `src/navigation/useReminderNavigation.ts` (dispatch by `kind`) in `_layout`, `useCheckinReminderNavigation` removed; calls on startup, `CommitCanicaScreen`, `BlindReviewScreen` and `BlindReviewListScreen`; ES/EN i18n keys; tests `src/review/__tests__/reminders.test.ts` (24, simulated clock) and `src/__tests__/review-reminder.test.tsx` (6, `renderRouter`), new case in `deleteAllData.test.ts`; docs (`ARCHITECTURE.md`, `modules.md`, `domain-model.md`, `risks-and-open-questions.md`).
- Verification run: `./init.sh` exit 0 (97 suites / 1852 tests); negatives 1–9 run and reverted (identical tree sha1); Android emulator walkthrough ES/EN (alarms at exactly +14 d and +30 d, notification `review-1`/`review-2` with the content-free template; screenshots in `docs/evidence/review-reminder/`). Details in `feature_list.json`.
- Deviation: three existing tests used `review-*` as a "foreign" id or `kind: 'review'` as "invalid" (`checkin-reminders.test.tsx`, `blind-review-record.test.tsx`, `delete-all-data.test.tsx`); they now belong to this feature, so they were changed to `other-*`/`kind: 'otro'` with the same intent (the spec asked for "no assertion changes" in `checkin-reminders`, which was not literally possible). In `delete-all-data.test.tsx` and `blind-review-record.test.tsx` the assertion for the feature's own `review-<id>` was also added.
- Unresolved risks: D2, D3, D5 and D7 pending human review in the PR; tapping the notification was not verified on device (Expo Go) and iOS is unverified; `expectNothingDeleted` in `delete-all-data.test.tsx` depends on the real date (the Decision seeded at `FIXED_NOW` stops being eligible after 2026-12-20, this already happened with `checkin-<id>`).
- Validation: 2026-12-14 validator (independent) **accept** — `./init.sh` exit 0, negatives N1/N2/N3/N7/N8 re-run and reverted, screenshots and dumpsys consistent; fixture renaming accepted as a justified deviation. Evidence archived in `docs/evidence/review-reminder/evidence.md`.
- Next step: publish the PR (`github-flow` orchestrator); next feature `overconfidence-index` (planner).

### Session 038

- Date: 2026-12-15
- Goal: `overconfidence-index` (implementer; spec `docs/specs/overconfidence-index.md`, D1–D10; branch `feature/overconfidence-index`, `feature-flow`).
- Done: `CONSTRAINTS.md` before the code (shield with `CalibrationView`, single read `listRevealedCalibrationSamples` without persisting or caching, figures in points without `%`, with n and provisional) and `docs/domain-model.md`; read-only reader in `blindReviewRepository`; module `src/calibration` (pure `computeOverconfidenceIndex`, `toCalibrationView`, `loadCalibration`, `CalibrationScreen`, `OverconfidenceIndicator`); real `calibration` route (then `calibracion`); `PlaceholderScreen` and `placeholder.*` removed; `navigation.test.tsx` adapted with the same cases; `ARCHITECTURE.md`, `modules.md`, `DESIGN.md` (indicator with bars; ring deferred) and `risks-and-open-questions.md`.
- Verification run: `./init.sh` exit 0 (100 suites / 1878 tests, +26); negatives N1–N7 run and reverted (identical md5); Android emulator walkthrough EN/ES with a new Decision through the UI, clock +31 d, record (still empty) and reveal (1 and 2 revealed). Details in `feature_list.json`.
- Deviation: rounding to points uses `toFixed(9)` before `Math.round` (without it, e.g. 29/2 = 14.5 came out as 14 because of floating point; test added). `font_scale` 1.3 could not be verified in Expo Go.
- Unresolved risks: D2, D4, D5 and D6 pending human review in the PR; iOS unverified; the shared emulator is left with 2 revealed test Reviews and the language set to Spanish.
- Validation: 2026-12-15 validator (independent) accept — `./init.sh` exit 0 (100 suites / 1878 tests), negatives N1, N2, N4, N5, N7 re-run; minor note: `ARCHITECTURE.md` says `src/calibration` only reads from `@/db` but it imports the `Clock` type. Evidence in `docs/evidence/overconfidence-index/evidence.md`.
- Next step: review and merge the PR; next feature `beta-anonymous-events` (planner).

### Session 039

- Date: 2026-12-15
- Goal: `beta-anonymous-events` (implementer; spec `docs/specs/beta-anonymous-events.md`, D1–D10; branch `feature/beta-anonymous-events`, `feature-flow`).
- Done: module `src/telemetry` (closed payload and validator, consent and random id in AsyncStorage, endpoint from `expo.extra`, `https://` client with timeout, injectable gateway, `trackBetaEvent`, `BetaEventsConsentCard`); emission with `void` in `FactsForm`, `CommitCanicaScreen`, `CheckinScreen` (with changes and "Todo sigue igual" / "Nothing has changed") and `BlindReviewScreen` (only if `revealBlindReview` returns `{ revealed: true }`, D8); card in `app/settings.tsx` (then `app/ajustes.tsx`); ES/EN i18n; new tests (`events`, `consent`, `gateway`, `telemetry-boundaries`, flow `beta-anonymous-events.test.tsx`) and extended ones (`reveal`, `deleteAllData`, copy in `delete-all-data.test.tsx`). Docs: `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, `technical-discovery.md`, `risks-and-open-questions.md`. Session 034 archived in `docs/progress/sessions-034.md`.
- Verification run: `./init.sh` exit 0 (105 suites / 1943 tests); negatives N1–N7 (+N5b, N6a/b, N7a/b) run and reverted (identical md5); Android emulator walkthrough ES/EN with 7 screenshots in `docs/evidence/beta-anonymous-events/`. Details in `feature_list.json`.
- Deviations: the client's 2xx check uses `Math.floor(status / 100) === 2` because the (per-line) UI-literals guard mistook `>= 200 && < 300 ?` for JSX; the card shows the save error as text with `accessibilityRole="alert"` (not `Alert.alert`); the flow watches the console without silencing it (the database logs `[db] schema ...`) and checks that no sentinels or anything from telemetry appear. On the emulator the system language is English, so the onboarding screenshot after deleting comes out in EN.
- Unresolved risks: D3, D7 and D9 pending human review in the PR; without a receiver or endpoint the real sending is only verified with a fake `fetch`; undercounting without network (no queue, D7); iOS unverified; the shared emulator is left without data (deleted) with the language set to Spanish.
- Validation: 2026-12-15 validator (independent) accept — `./init.sh` exit 0 (105 suites / 1943 tests), negatives N1, N2 and N5 re-run; minor finding: in-flight race when revoking/deleting (the id may be recreated and an event sent). Evidence in `docs/evidence/beta-anonymous-events/evidence.md`.
- Next step: review and merge the PR; next feature `full-cycle-integration-test` (planner).

### Session 040

- Date: 2026-12-15
- Goal: `full-cycle-integration-test` (implementer; spec `docs/specs/full-cycle-integration-test.md`, D1–D6; branch `feature/full-cycle-integration-test`, `feature-flow`).
- Done: new test `src/__tests__/full-cycle.test.tsx` (full cycle through the UI, `describe.each` ES/EN with hand-written literals, spy on `systemClock.now` over a `FixedClock`, day 14 and day 30 at their exact boundaries, notifications and database read only); emulator walkthrough ES/EN with 22 screenshots and an index in `docs/evidence/full-cycle-integration-test/`; docs `ARCHITECTURE.md` (Time), `docs/risks-and-open-questions.md` (E2E tool deferred, D4) and `docs/technical-discovery.md`. No product changes. Session 035 archived in `docs/progress/sessions-035.md`.
- Verification run: the test 3 times in a row (2/2); `./init.sh` exit 0 (106 suites / 1945 tests); the spec's negatives N1–N5 run and reverted (2/2/2/2/1 failures). Details in `feature_list.json`.
- Deviations: D6 not applied (`delete-all-data.test.tsx` passes today). The first tap after the notifications permission dialog did not reach the app on the emulator (repeated; only affects the manual walkthrough).
- Unresolved risks: D4 pending human review; iOS unverified; `delete-all-data.test.tsx` keeps breaking from 2026-12-20 (out of scope, see Open items).
- Validation: 2026-12-15 validator (independent) accept — test 2/2, `./init.sh` exit 0 (106 suites / 1945 tests), negatives N3, N4 and N5 re-run; D4 pending human review. Evidence in `docs/evidence/full-cycle-integration-test/evidence.md`.
- Next step: review and merge the PR; fix `delete-all-data.test.tsx` before 2026-12-20.

### Session 041

- Date: 2026-12-15
- Goal: supporting fix (no feature): `src/__tests__/delete-all-data.test.tsx` depended on the real date and failed from 2026-12-20 (branch `fix/delete-all-data-date-test`).
- Done: the test pins `systemClock.now` to `FIXED_NOW + 15 d` (same pattern as `full-cycle.test.tsx`): the seeded Decision stays `active` with future Check-in (+28 d) and Review (+30 d). No product changes. Risk closed in Open items. Session 036 archived in `docs/progress/sessions-036.md`.
- Verification run: with the simulated date 2026-12-21 (fake timers for `Date` only, injected temporarily and reverted) the original test fails (2 of 6) and the fixed one passes (6/6); with the real date 6/6; `./init.sh` exit 0 (106 suites / 1945 tests).
- Next step: review and merge the PR.
