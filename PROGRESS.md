# Progress Log

Verified state, open items and a short log of the latest sessions. Older sessions are in `docs/progress/`; each feature's evidence, in `feature_list.json`.

## Current verified state

- Repository root: `C:\Training\DevExpert\AntifragileAI`
- Standard startup path: `./init.sh`
- Standard verification path: `./init.sh` (= `npm ci` if `node_modules/` is missing or stale + `node scripts/check-feature-list.mjs` + typed routes regeneration with `npx expo customize tsconfig.json` + `npm run typecheck && npm run lint && npm test`). Manual app startup: `npx expo start`.
- CI (`ci-gate`, accepted and merged in PR #45): `.github/workflows/ci.yml` runs the same gate on every PR to `main` and push to `main` (job `gate`, `ubuntu-latest`, Node from `engines.node`); parity with `init.sh` guarded by `scripts/__tests__/ci-workflow.test.ts`.
- MVP backlog complete: the 33 MVP features in `feature_list.json` are `accepted` and merged into `main` (last feature PR: `full-cycle-integration-test`); no feature in progress, no open PRs. After the backlog, PR #43 translated the technical docs, code comments and tests to English and renamed the Spanish routes, i18n keys and the Engine facts type to English (no behavior change).
- Next work: the post-MVP roadmap is in `feature_list.json` as 38 `not_started` features; the phase is the first sentence of each `notes`: phase 1 shippable build (`dependency-maintenance`, `ci-gate`, `release-build-config`, `device-verification-pass`, `llm-proxy-deployment`, `proxy-abuse-hardening`), phase 2 safety/privacy/legal, phase 3 product gaps, technical debt, phase 4 `facts-flow-user-validation` and `closed-beta` (depends on every phase 1–3 gate), phase 5 post-beta (all depend on `closed-beta`). Query with `node scripts/features.mjs ready`; `ci-gate` is `accepted` and merged (PR #45); `dependency-maintenance` is `accepted` and merged (PR #44); `store-requirements-research` is `accepted` (session 045, PR pending merge); next ready in order: `llm-proxy-deployment` (human steps), first fully agent-doable: `decision-history`. Several features need human steps (accounts, deployments, legal/expert reviews, user sessions): see their `notes`.
- Store requirements (`store-requirements-research`, `accepted`, session 045, PR pending merge): `docs/risks-and-open-questions.md` → "Store Requirements (App Store and Google Play)" lists 32 sourced App Store / Google Play rules (SR-01..SR-32, accessed 2026-12-17) with outcome `met:` / `change:` / `n/a:`; three new `not_started` phase 2 features gate `closed-beta`: `ai-sharing-consent`, `ai-content-reporting`, `store-submission-declarations` (74 features now).
- Full cycle (`full-cycle-integration-test`): `src/__tests__/full-cycle.test.tsx` walks through the UI, in ES and EN, Dilemma → Facts → Ventana Evaluation → commitment → day-14 Check-in (Key Broken, Stale) → day-30 Blind Review (record, reveal) → I_s +20 in Calibration, with `systemClock.now` delegated to a `FixedClock` (T0 = 2030-01-15) and without seeding anything; it runs inside `./init.sh`. E2E tool deferred (D4): the on-device walkthrough is manual (emulator + Expo Go + time via `adb`).
- Anonymous beta events (`beta-anonymous-events`): Settings has the "Eventos anónimos de la beta" ("Anonymous beta events") card (switch off by default; note that this version has no server). With consent (`antifragile.betaEventsConsent`) **and** an `https://` endpoint in `expo.extra.betaEventsEndpoint` (unset today, so nothing is sent), the UI emits `dilema_evaluado`, `decision_comprometida` (class), `checkin_completado` and `revision_revelada` through the `getRecordBetaEvent()` gateway (`src/telemetry`) with the closed payload `{ schema: 1, event, betaId }` and a random UUID `antifragile.betaEventsId`; no queue or retry. Disabling or deleting all data removes both keys. `revealBlindReview` returns `{ revealed }`. No migration (v5).
- Calibration (`overconfidence-index`): the Calibration tab shows the Overconfidence Index of the **revealed** Reviews (Reverted included): signed I_s in points ("+14 puntos" / "+14 points"), direction by sign, average Confidence and average Fulfilment as "N de 100" ("N out of 100") in two flat bars, "Basado en N revisiones reveladas" ("Based on N revealed reviews") and a PROVISIONAL chip if n < 5; empty state with n = 0. It is recomputed on focus (`loadCalibration`, never persisted; deleting a Decision excludes it). Closed DTO `CalibrationView`; `PlaceholderScreen` removed. No migration (v5).
- Day-30 reminder (`review-reminder`): every Decision in `REVIEWABLE_STATUSES` (Reverted ones too) without an Actual Outcome has a local notification `review-<id>` at its exact `blind_review.scheduled_for` (content-free i18n template, `data` `{ kind: 'review', decisionId }`, channel `review`), scheduled only by `syncReviewReminders` (`src/review/reminders.ts`) on startup, after committing (chained after the Check-in one), after recording and when Review gains focus; due ones are not rescheduled but are kept; recording cancels it. Tapping it opens `/blind-review/[id]` through the single hook `useReminderNavigation` (`src/navigation`, replaces `useCheckinReminderNavigation`).
- Blind Review reveal (`blind-review-reveal`): a Recorded Review is revealed from `/blind-review/[id]` ("Revelar mi razonamiento original" / "Reveal my original reasoning" button, no dialog; `revealed_at` = Clock once, idempotent, without changing `decision.status`) and shows "Lo que pensabas · Día 0" ("What you thought · Day 0": Criterion, Confidence "N out of 100" without `%`, Pre-mortem and Containment if present, sealed Evaluation as chips or "not available") next to "Lo que ocurrió · Día N" ("What happened · Day N": Actual Outcome, Fulfilment, shocks), read-only; the Review tab gains the Revealed section. Closed DTO `BlindReviewRevealView`. No migration.
- Blind Review (`blind-review-record`): the Review tab lists Available (from `scheduled_for`, day 30 in fixed ms, no upper limit), Scheduled (days remaining) and Recorded-not-revealed; `/blind-review/[id]` records, once, the Actual Outcome, Fulfilment (met/partial/not met) and 0–3 shocks after a dialog, with a crisis gate and without showing the Sealed Reasoning (exception D1: the Success Criterion; no Barbell Bar). An in-progress Decision moves to `reviewed`; a Reverted one stays `reverted`. `promoteDueReviews` writes `pending_review` (informative) on startup and when Review gains focus; a due Review removes the Check-in reminder even if the Decision is still `active` (D7). No migration (v5).
- Reevaluation (`stale-reevaluation`): a Stale Decision (Key Assumption Broken) without an Actual Outcome shows the Reevaluation Alert in Active (coral block + "Reevaluar" / "Re-evaluate") and in the Check-in; `/reevaluation/[id]` offers keep (justification 1–500, crisis gate, stored and not shown again), reopen (new Draft with `replaces_decision_id`, text and Options copied; at most one non-discarded) and revert (dialog; `active`/`pending_review` -> `reverted`, leaves Active, reminders resynced, the Blind Review is kept). Append-only `reevaluation` log (v5).
- Check-in reminders (`checkin-reminders`): each `active` Decision without an Actual Outcome has a local notification `checkin-<id>` (content-free i18n template, `data` `{ kind, decisionId }`) at `anchor + k·14 d` (anchor = last Check-in or commitment), synced by `syncCheckinReminders` on startup, when Active gains focus, after a Check-in and after committing; tapping it opens `/checkin/[id]`. Append-only `checkin` log (v4), also for "Todo sigue igual" ("Nothing has changed"). Active marks `CHECK-IN PENDIENTE` (`CHECK-IN DUE`) and, with permission denied, shows the `active-decisions-reminders-off` notice. First real `expo-notifications` adapter (`~58.1.11`) in `src/notifications/expoNotificationScheduler.ts`.
- Assumption Check-in (`assumption-checkin`): tapping an Active card opens `/checkin/[id]`; the user marks each Assumption Intact/Weakened/Broken (Broken terminal), sees the derived Validity live and saves in one transaction (`saveCheckin` → guarded `assumptionRepository.changeState` + `assumption_change` row `checkin`). Closed `CheckinView` (text, weight and state of the Assumptions on top of what Active has). No migration (v3).
- Active tab (`active-decisions-list`): `src/tracking` lists the `active`/`pending_review` Decisions as Decision cards (class band and chip, derived Validity chip with `deriveValidity`, chosen Option and Dilemma text; template Barbell Bar if Barbell was sealed) with All/Fresh/Aging/Stale in-memory filters and an empty state; closed `ActiveDecisionSummary` (nothing sealed). No migration (v3).
- `ENGINE_VERSION = '0.6.0'` (rules 1–6). `OptionFacts` without provisional fields (`ruinDomains` informative).
- Current blocker: none. `origin` remote on GitHub and `gh` authenticated; `github-flow` available on `main`.
- `antifragile.db` schema: v5 (v2: `option_facts`, `dilemma.facts_confirmed_at`; v3: `evaluation_explanation` cache; v4: `checkin` Check-in log; v5: `reevaluation` log + unique index `dilemma_one_active_replacement`; `blind-review-record` adds no migration).
- Confirming the Facts evaluates the Dilemma (`draft`/`evaluated` -> `evaluated`); the Evaluation is recomputed when shown (not persisted) and is only sealed on commitment. The body of Warnings and Signals may come from the LLM (one call per confirmation, cached in `evaluation_explanation`) through the real `getExplainEvaluation()` gateway; without `extra.explanationEndpoint` in `app.json` (today) it answers `not_configured` without network and templates are shown.
- Ventana commitment (`commit-ventana-gate`): the Ventana Evaluation offers "Comprometer Ventana" ("Commit Window"); `/commit/[id]` adds L_max (bounded in the chosen Option's Facts, prefilled text), Pre-mortem and Containment Plan and seals with a long press (1.2 s) or an alternative dialog (visible button or accessible action `activate`); `commitVentanaDecision` shares the transaction with Canica (`sealDecision`). Criterion, Assumptions, L_max, Pre-mortem and Containment go through the crisis gate (also in Canica).
- Barbell structure (`decision-barbell-structure`): if the chosen Option has a Barbell Signal (firm or by doubt) in the recomputed Evaluation, `/commit/[id]` offers the optional `BarbellFields` section (`BARBELL ~90/10` chip, template Barbell Bar, safe part and convex bet); it is sealed in `barbell_safe`/`barbell_bet` in the same transaction (both or neither, empty → `NULL`; the service rejects `barbell_not_signaled`); the parts go through the crisis gate; the committed state only shows the bar. No migration (v3).
- Commitment (`commit-canica-decision`): Canica through `/commit/[id]`; in one transaction `evaluated -> committed`, `active` Decision with sealed Facts and Evaluation, `intact` Assumptions and Blind Review at 30 days; no migration of its own. `withTransaction` serializes per connection.
- Crisis signals (`crisis-signal-interruption`, `src/safety`): local ES/EN patterns (no network) when saving a Draft (it is saved and the Help resources are shown), in `requestPrefill` before the LLM gateway and in `confirmFacts` before `evaluate()`; the LLM's `crisisSignal: true` discards the result and flags the Dilemma in memory only; route `/help-resources` with resources by region (ES/US/GB + fallback, pending human review).
- LLM prefill: "Pedir análisis" ("Request analysis") in a Draft's Facts form, in memory only until "Confirmar Hechos" ("Confirm Facts"); the app calls the proxy only through `getExtractDilemma()` and `getExplainEvaluation()`; shared anonymous token in `antifragile.installationToken`; proxy URLs unset (`app.json` `extra.extractionEndpoint` / `extra.explanationEndpoint`).
- Last product verification: 2026-12-16 — `dependency-maintenance` (accepted): dependencies aligned with SDK 58 (`npx expo install --check` up to date, `npx expo-doctor` 20/20), `npm audit` without critical/high; `./init.sh` exit 0 (106 suites / 1945 tests), `npx expo export --platform android` exit 0 and Android emulator walkthrough ES/EN of the full cycle (session 044). The emulator's Expo Go is left with a revealed EN Decision and the language set to English.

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
- Disclaimer text pending legal/user review: the Anthropic mention is not verified against its retention/training policy; example emergency numbers; GDPR may require a linked privacy policy and both stores require one in the store metadata and inside the app (SR-12, SR-13). Any content change bumps `DISCLAIMER_VERSION`.
- Store requirements (`store-requirements-research`): `conditional` rows SR-03, SR-04, SR-06, SR-18, SR-28, SR-29 depend on how App Review / Play classify the app (medical, health features, AI content creation app) or on human decisions (developer account type, category, EU trader status), resolved in `store-submission-declarations`; the Google Play equivalent of the EU DSA trader status was not researched. Google Play personal accounts created after 2023-11-13 need a closed test with 12 testers for 14 days before production (SR-24), more than the beta's 5–10 (internal testing is enough for the beta itself). Store rules change: recheck the SR sources before the first submission.
- "U >> L" (bounded Upside far greater than a small L_max) is classified as `linear` today; deferred to the beta (needs an Upside magnitude and a new Engine version).

### Quality, guards and platform

- Human step (`ci-gate`): make `CI / gate` a required status check on `main` (branch protection or ruleset). The API returns HTTP 403 on this private repo with the current plan (needs GitHub Pro or a public repo); owner's decision.
- Node in CI (`ci-gate`, Q1): `setup-node` resolves the newest Node satisfying `engines.node` (`>=22.13`): v26.13.1 on 2026-12-17 while local is 22.x (gate green on both); if a run fails only for that reason, narrow the range in `dependency-maintenance` (do not change it in `ci-gate`).
- E2E tool deferred (`full-cycle-integration-test`, D4, **pending human review**): no Maestro/Detox; the cycle is covered by `full-cycle.test.tsx` and the on-device walkthrough is manual. Optional human review: turn the simulated clock pattern (D1) into a `CONSTRAINTS.md` rule for new flow tests (today several tests seed relative to the real time).
- Emulator: the shared emulator's Expo Go had a v3 database (from the `llm-explanations` branch) and the `commit-canica-decision` branch (v2) showed `DatabaseVersionError`; for the `commit-canica-decision` walkthrough Expo Go's data was cleared (`adb shell pm clear host.exp.exponent`). Whoever alternates branches with different schemas on the same emulator will have to do the same.
- Jest: in 1 of 3 full runs "A worker process has failed to exit gracefully" appeared (no failures; it does not reproduce in the new suites on their own). Not diagnosed (`--detectOpenHandles`).
- "Confirmar Hechos" ("Confirm Facts") disabled during the analysis (`llm-facts-prefill`, I5) without an automated test: RNTL v14's `fireEvent.press` waits for the async handler inside `act`.
- Heuristic guards: the UI-literals one works per line (it does not see multi-line JSX or props with other names) and the Engine purity one works on text (it would not detect a dynamic import).
- Accessibility (`overconfidence-index`): on the emulator, `font_scale` 1.3 did not change the text size in Expo Go even after reopening it, so Calibration with large text remains unverified (the bars use `flexWrap` in the header).
- Accessibility: with `font_scale` 1.3 the "Calibración"/"Calibration" tab is truncated ("Calibra…"); the accessible tab labels ("…, tab, 1 of 4") are generated by React Navigation in English.
- Dependencies (`dependency-maintenance`): 22 residual **moderate** `npm audit` findings accepted, all dev/build-time: `minimatch` ≤11.0.7 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) through `@expo/fingerprint` → `expo` and Jest's `glob`; `glob` ≤14.0.5 (GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g) through `test-exclude`/`babel-plugin-istanbul`/`@jest/*`/`jest-expo`. The only fixes npm offers are downgrades (`expo@52`, `jest-expo@56`, `jest@30.4.2`): never apply them nor `npm audit fix --force`. Revisit with each Expo SDK patch/upgrade (re-run `npm audit fix` without force). `npx expo install --fix` adds `expo-status-bar` to `app.json` `plugins` (no-op without props); it was reverted, so a future `--fix` will propose it again.
- expo-router 58.1 warns in Metro that `redirectTo` of a `Stack.Protected` in `app/_layout.tsx` (`/onboarding`, `/`) is a link and is deprecated ("use the name of a route in the same layout"); no behaviour change today, it must be migrated before an expo-router release removes it.
- Jest (seen again in `ci-gate`, 2026-12-17: 5 of 7 local full runs with default workers, also without `CI=1`; `evaluation-screen`, `facts-form`, `assumption-checkin`, `blind-review-reveal`, `stale-reevaluation`; green alone and with `--maxWorkers=3`): in one run with a cold transform cache, the first test in `evaluation-screen.test.tsx` exceeded the 20 s `testTimeout` and dragged down the rest of the suite (overlapping acts); three later full runs and `./init.sh` green. Watch whether it repeats (raise that test's timeout or warm the cache).
- Unverified: iOS (no macOS; nor `deleteDatabaseAsync` and its WAL files on iOS); the `delete-all-data` deletion on device (tests only: the emulator's Expo Go had data from another session); absence of a white flash on startup in a native build; `StartupErrorScreen` only through tests. `node:sqlite` is experimental (tests only).
- Naming: the `-warning` suffix of `engine-skin-in-the-game-warning` no longer describes the output (it is a Signal); it only affects the id.

### Environment notes

- Notifications in Expo Go (Android, `checkin-reminders`): local ones are scheduled and shown (inexact `RTC_WAKEUP` alarm, +1 h window), but `setNotificationChannelAsync` fails with a NullPointerException (Expo Go's fallback channel is used) and **tapping the notification closes Expo Go** (`LauncherActivity`: "Cannot access database on the main thread"). Verify opening the Check-in on tap in a development build. To see a notification without waiting 14 days: `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>` (and restore `auto_time 1`). `expo start` updated Expo Go to 58.0.7 by reinstalling it (its data is wiped).
- With Expo Go, changing `font_scale` (or any configuration change that reloads) with airplane mode on makes the bundle reload fail ("Failed to download remote update"): offline tests are done with the bundle already loaded and without touching the configuration. Cold start without network remains unverified until there is a build.
- Android emulator (Medium_Phone_API_36.1 + Expo Go 58.0.6, updated by `expo start` from 58.0.5): the first `adb install`/`expo start --android` may hang the package service; a cold boot of the emulator solves it. Expo Go's floating button covers the top-right corner of the header (Expo Go only).

## Session log

Archived sessions (verbatim text in `docs/progress/sessions-001-013.md`, `docs/progress/sessions-014-015.md`, `docs/progress/sessions-016.md`, `docs/progress/sessions-017-019.md`, `docs/progress/sessions-020.md`, `docs/progress/sessions-021.md`, `docs/progress/sessions-022.md`, `docs/progress/sessions-023.md`, `docs/progress/sessions-024-030.md`, `docs/progress/sessions-031.md`, `docs/progress/sessions-032.md`, `docs/progress/sessions-033.md`, `docs/progress/sessions-034.md`, `docs/progress/sessions-035.md`, `docs/progress/sessions-036.md`, `docs/progress/sessions-037.md`, `docs/progress/sessions-038.md`, `docs/progress/sessions-039.md` and `docs/progress/sessions-040.md`):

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
| 037 | 2026-12-14 | `review-reminder` | accepted |
| 038 | 2026-12-15 | `overconfidence-index` | accepted |
| 039 | 2026-12-15 | `beta-anonymous-events` | accepted |
| 040 | 2026-12-15 | `full-cycle-integration-test` | accepted |

### Session 041

- Date: 2026-12-15
- Goal: supporting fix (no feature): `src/__tests__/delete-all-data.test.tsx` depended on the real date and failed from 2026-12-20 (branch `fix/delete-all-data-date-test`).
- Done: the test pins `systemClock.now` to `FIXED_NOW + 15 d` (same pattern as `full-cycle.test.tsx`): the seeded Decision stays `active` with future Check-in (+28 d) and Review (+30 d). No product changes. Risk closed in Open items. Session 036 archived in `docs/progress/sessions-036.md`.
- Verification run: with the simulated date 2026-12-21 (fake timers for `Date` only, injected temporarily and reverted) the original test fails (2 of 6) and the fixed one passes (6/6); with the real date 6/6; `./init.sh` exit 0 (106 suites / 1945 tests).
- Next step: review and merge the PR.

### Session 042

- Date: 2026-12-16
- Goal: tidy `PROGRESS.md` after the MVP backlog was completed and merged (docs, no feature).
- Done: "Current verified state" rewritten (all 33 features `accepted` and merged, no open PRs, next work in Open items); stale "this branch" references removed; typed routes note in Open items extended. Session 037 archived in `docs/progress/sessions-037.md`. Post-MVP roadmap (5 phases + technical debt) drafted and added to `feature_list.json` as 38 `not_started` features; the temporary `docs/roadmap.md` was removed. Only the id rename of `engine-skin-in-the-game-warning` stays as an open item (not a feature).
- Verification run: first `./init.sh` failed in typecheck (stale local `.expo/types/router.d.ts` with the old Spanish routes); regenerated with `npx expo start --offline` and `./init.sh` exit 0 (106 suites / 1945 tests).
- Next step: `dependency-maintenance` with `feature-flow` (or the ready phase 1 features in parallel with `github-flow`).

### Session 043

- Date: 2026-12-17
- Goal: `ci-gate` (implementer; spec `docs/specs/ci-gate.md`, D1–D5; branch `feature/ci-gate`, `feature-flow`).
- Done: `.github/workflows/ci.yml` (workflow `CI`, job `gate`, PR + push on `main`, `contents: read`, Node from `engines.node`, typed routes regenerated with `npx expo customize tsconfig.json` and checked before typecheck); `init.sh` runs the same typegen step; guard `scripts/__tests__/ci-workflow.test.ts`; docs `ARCHITECTURE.md`, `CONSTRAINTS.md` (parity rule), `AGENTS.md`. "Typed routes" open item closed. Session 038 archived in `docs/progress/sessions-038.md`.
- Verification run: `./init.sh` exit 0 twice (107 suites / 1955 tests, the first from deleted `.expo/types`); clean-clone run of the workflow steps with `CI=1` green (npm test with `--maxWorkers=3`); actionlint 0 errors; negatives N1–N7 run and reverted. Details in `feature_list.json`.
- Unresolved risks: Jest first-test timeouts under full local parallelism (5 of 7 runs, see Open items) may make CI flaky; required check is a human step.
- Remote CI (orchestrator, 2026-12-17, draft PR #45): run 50015296032 green (Node v26.13.1 from `engines.node`, 107 suites / 1955 tests); R1 wrong route (`app/settings.tsx:18`) -> run 50016076044 failed at Typecheck (TS2345), `git revert` -> run 50016392916 green.
- Validation: 2026-12-17 validator (independent): accept — remote runs re-checked with `gh run view` (green, Typecheck failure on the wrong route, green after revert, green on HEAD), `./init.sh` from a missing `.expo/types` exit 0, guard mutations N2–N4 + secrets fail as expected; evidence archived in `docs/evidence/ci-gate/evidence.md`. Follow-ups suggested: upper bound for `engines.node` (or `.nvmrc`); Jest first-test timeout fix.
- Next step: merge PR #45 (and #44, renumbering one of the two session-043 entries on merge); then the next ready phase 1 feature.

### Session 044

- Date: 2026-12-16
- Goal: `dependency-maintenance` (implementer; spec `docs/specs/dependency-maintenance.md`; branch `feature/dependency-maintenance`, `feature-flow`).
- Done: `npx expo install --fix` aligned the 10 drifted packages with SDK 58 (expo ~58.1.4, expo-router ~58.1.1, react-native 0.88.2, react-native-screens ~4.31.0, jest-expo ~58.0.17 and 5 expo-* patches); the `expo-status-bar` config plugin it auto-added to `app.json` was reverted (no-op without props, outside the spec's scope). `npm audit fix` (no `--force`) fixed the critical `cross-spawn` and high `ws` findings in the lockfile only; no `overrides`. The 22 residual moderate findings (`minimatch`, `glob`; dev/build-time) are triaged in `feature_list.json` and listed in Open items.
- Verification run: before/after `expo install --check` (outdated → up to date), `expo-doctor` 19/20 → 20/20, `npm audit` 31 (1 critical, 1 high) → 22 (moderate only); `./init.sh` exit 0 (106 suites / 1945 tests); `npx expo export --platform android` exit 0; negatives N1–N3 (N1/N2 as written are no-ops because the checks read installed versions; variant with the baseline lockfile + `npm ci` fails 19/20 as expected, restored with identical md5); Android emulator full cycle ES/EN, 30 screenshots in `docs/evidence/dependency-maintenance/`.
- Unresolved risks: residual moderate audit findings (Open items); expo-router 58.1 deprecation warning for `Protected redirectTo` links; iOS unverified. The emulator's Expo Go is left with a revealed EN Decision and the language set to English.
- Validation: 2026-12-16 validator (independent): accept — `./init.sh`, `expo install --check`, `expo-doctor` 20/20, `npm audit --audit-level=high` exit 0 and Android export re-run; N1/N2 deviation accepted; evidence archived in `docs/evidence/dependency-maintenance/evidence.md`.
- Merge: renumbered from 043 to 044 when merging `main` (PR #45, `ci-gate`, took 043 and archived session 038); session 039 archived in `docs/progress/sessions-039.md`.
- Next step: merge PR #44; then the next ready phase 1 feature.

### Session 045

- Date: 2026-12-17
- Goal: `store-requirements-research` (implementer; spec `docs/specs/store-requirements-research.md`, D1–D6; branch `feature/store-requirements-research`, `feature-flow`).
- Done: new "Store Requirements (App Store and Google Play)" section in `docs/risks-and-open-questions.md` (32 SR rows, official Apple/Google sources only, fetched with curl on 2026-12-17); Research Tasks line and disclaimer risk row updated (D5); new `not_started` features `ai-sharing-consent`, `ai-content-reporting`, `store-submission-declarations`, appended to `closed-beta.depends_on` (D4 exception 1). D4 exception 2 not applied (orchestrator decision: notes of existing entries untouched; the SR Outcome column is the mapping record). Documentation only. Session 040 archived in `docs/progress/sessions-040.md`.
- Verification run: table check "32 rows, 0 bad" exit 0; `node scripts/check-feature-list.mjs` OK (74 features); negatives N1–N3 failed as expected and were reverted; `./init.sh` exit 0 (107 suites / 1955 tests). Details in `feature_list.json`.
- Unresolved risks: six `conditional` rows and the store human steps (see Open items); paraphrases need the validator's spot-check.
- Validation: 2026-12-17 validator (independent): accept — table check, sources, mapping, N1/N2, `./init.sh` (107 suites / 1955 tests) re-run; curl spot-check of 5 Apple and 5 Google rows matched; privacy rows checked against the code. Exception 1 (`closed-beta.depends_on`) flagged for human review. Evidence archived in `docs/evidence/store-requirements-research/evidence.md`.
- Next step: review and merge the PR; next feature in order `llm-proxy-deployment` (needs human steps; first fully agent-doable: `decision-history`).
