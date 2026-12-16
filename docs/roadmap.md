# Roadmap — from MVP to a complete app

Status on 2026-12-16: the MVP backlog is complete (33/33 features `accepted` and merged into `main`). The full cycle Dilemma → Facts → Evaluation → Decision → Check-in → Blind Review → Calibration works in ES and EN, but only with test doubles for the network and only verified on Android with Expo Go.

This roadmap is a **proposal**. Phase 1 is in `feature_list.json` (6 `not_started` features, added 2026-12-16; order and dependencies there are authoritative). Items from later phases must be added there (with `depends_on` and verification) before they are implemented with `feature-flow`. Proposed feature ids are in `code`.

Sources: `PROGRESS.md` (Open items and risks), `docs/build-brief.md` (Goals, Non-goals, Success criteria), `docs/risks-and-open-questions.md` (Implementation-time questions, Later / Not MVP, Research tasks).

## Overview

| Phase | Goal | Gate to leave the phase |
| --- | --- | --- |
| 1. Shippable build | The app runs as a real installable build on iOS and Android, with its backend deployed | Development builds on both platforms pass the manual full-cycle walkthrough with the real proxy |
| 2. Safety, privacy and legal | Nothing blocks putting the app in front of real people | Human/legal sign-off on help resources, crisis patterns, disclaimer and privacy policy |
| 3. Close the product gaps | A user can live with the app for months without dead ends | Every Decision state is reachable and visible in the UI; data can be exported |
| 4. Closed beta | Validate the product with 5–10 reflective professionals for ≥ 6 weeks | Success criteria 2 and 3 of the build brief measured |
| 5. Post-beta product | The non-MVP features, prioritized with beta data | Decided after the beta |

Phases 1 and 2 can run in parallel; both must be done before phase 4. Phase 3 should be done before the beta, or the beta users will hit the gaps.

## Phase 1 — Shippable build

Today there is no build configuration, no deployed backend and no CI.

1. **`release-build-config`** — `eas.json` with `development`, `preview` and `production` profiles; `ios.bundleIdentifier` and `android.package` in `app.json`; real app icons and splash (the current adaptive icon background `#E6F4FE` looks like the Expo template default); versioning policy (`version`, `buildNumber`, `versionCode`).
   Done when: a development build installs on an Android device and an iOS simulator/device.
2. **`llm-proxy-deployment`** — platform adapter for `proxy/` (EU region, managed secrets, no request-body logs), deployment, and the `https://` URLs in `expo.extra.extractionEndpoint` and `expo.extra.explanationEndpoint`. Rate limiting moves from in-memory per instance to a shared store.
   Done when: prefill and explanations succeed on a device against the deployed proxy, and the proxy logs show no Dilemma content.
3. **`proxy-abuse-hardening`** — the anonymous token is self-generated and can be forged. Evaluate App Attest / Play Integrity, or a per-installation token issued by the proxy, plus a cost cap per day.
   Depends on: `llm-proxy-deployment`.
4. **`device-verification-pass`** — verify on development builds what Expo Go could not show:
   - tapping a Check-in or Review notification opens `/checkin/[id]` or `/blind-review/[id]` (Expo Go closes today);
   - cold start without network;
   - `delete-all-data` on a device, including on iOS (`deleteDatabaseAsync` and its WAL files);
   - no white flash on startup;
   - large text (`font_scale` 1.3) in Calibration and the tab bar.

   Depends on: `release-build-config`.
5. **`ci-gate`** — GitHub Actions running the `./init.sh` gate (feature-list check, typecheck, lint, tests) on every PR. Typed routes must be regenerated in CI so a stale `.expo/types/router.d.ts` cannot hide route errors.
6. **`dependency-maintenance`** — `npx expo install --check` to fix the patch drift (`expo-doctor` 19/20); review the moderate `npm audit` findings in the Expo toolchain without `--force`.

## Phase 2 — Safety, privacy and legal (beta gate)

These need people outside the team; the code changes are small.

1. **Help resources review** — review the numbers and texts in `src/safety/resources.ts` (ES, US, GB, EU fallback) and add LatAm resources (at least MX, AR, CO). Remove the `PENDING HUMAN REVIEW` marks.
2. **Crisis patterns review** — an expert reviews the local ES/EN patterns for false negatives and positives; extend the test battery with the reviewed phrases.
3. **`persist-llm-crisis-flag`** — today a Dilemma flagged only by the LLM can be evaluated by hand after restarting the app. Persist the flag (schema v6) and block evaluation and commitment for that Dilemma. Needs a human decision first (open item).
4. **Disclaimer and privacy policy** — verify Anthropic's data retention and training policy for API use; write a privacy policy (GDPR, store requirements) that also covers the anonymous beta events; link it from onboarding and Settings; bump `DISCLAIMER_VERSION`.
5. **Store requirements research** — App Store and Google Play rules for AI wellbeing apps with crisis detection (age rating, health disclaimers, data safety forms).
6. **`beta-events-receiver`** — deploy a minimal receiver for the closed payload `{ schema, event, betaId }` and set `expo.extra.betaEventsEndpoint`. Depends on the privacy policy (item 4).

## Phase 3 — Close the product gaps

Gaps a real user would hit within weeks of use.

1. **`decision-history`** — today a Decision disappears from Active once reviewed or reverted, and only the Review tab shows it. Add a history of all Decisions (active, reverted, reviewed, revealed) with a read-only detail screen that respects the anti-hindsight shield (sealed content hidden until revealed). Gives the `archived` status its first writer.
2. **`decision-delete`** — delete a single Decision consistently (today deleting it would leave its Dilemma `committed` with no Decision). Decide: delete the Dilemma too, or allow `committed → discarded`. Cancel its reminders; Calibration already excludes deleted Decisions.
3. **`evaluated-dilemma-edit`** — edit the text or Options of an `evaluated` Dilemma: move it back to `draft` (or reevaluate in the same transaction) and clear `facts_confirmed_at`. Today only the Facts can be corrected.
4. **`local-data-export`** — JSON export of all local data (Settings), the agreed mitigation for losing the phone in a local-first app. Decide whether the Sealed Reasoning of unrevealed Reviews is included (it would break the blindness if the user reads the file).
5. **`status-quo-hide`** — let the user hide the "do nothing" Option, as `docs/domain-model.md` describes (deferred since `dilemma-draft-capture`).
6. **`accessibility-pass`** — localized accessible tab labels (React Navigation generates them in English), no truncated "Calibración" tab at large text sizes, and a screen-reader walkthrough of the full cycle in ES and EN.
7. **`checkin-frequency-setting`** (optional, after beta data) — the 14-day Check-in interval is an assumption to validate in the beta; add a setting only if beta users find it annoying.

## Phase 4 — Closed beta

1. Recruit 5–10 reflective professionals; run for ≥ 6 weeks so the day-30 Review arrives.
2. Before starting, validate the Facts confirmation flow with 2–3 target users (open research task).
3. Measure the build brief's success criteria: ≥ 3 Decisions per user (criterion 2) and ≥ 50% completing a first Blind Review (criterion 3). Remember that beta events have no queue: offline events are lost (undercounting).
4. Questions to answer with beta data:
   - Is the 14-day Check-in too frequent?
   - Do Signals marked "by doubt" add too much noise when Facts are left as "I don't know"?
   - Do users understand Ventana vs Canica and the Overconfidence Index?

## Phase 5 — Post-beta product

From "Later / Not MVP", to prioritize with beta data:

- **`engine-upside-magnitude`** — "U >> L": a bounded but much larger Upside than a small L_max is `linear` today. Needs a declared Upside magnitude in `OptionFacts` and a new `ENGINE_VERSION`.
- **60- and 90-day Reviews** on top of the day-30 one.
- **Cumulative Convexity Ratio (R_c) and Learning Velocity (V_a)** in Calibration.
- **Automatic recalibration** of the assistant's rigor according to I_s.
- **Portfolio-level Barbell** across the user's time, money and energy.
- **End-to-end encrypted backup and multi-device sync** (would replace or extend `local-data-export`).
- **LLM inference of Assumption decay** from free-text news.
- Voice dictation, light mode, tablet layout.
- Monetization.

Non-goals that stay non-goals: concrete medical, legal or investment advice; invented probabilities; accounts for their own sake; shared or group decisions; gamification.

## Technical debt (any phase, small)

- Merge the duplicated LLM code: `proxy/handler.ts` with `proxy/upstream.ts`, and `src/llm/client.ts` with `src/llm/explanationClient.ts`.
- Make the heuristic guards robust: the UI-literals guard works per line and the Engine purity guard works on text; move both to AST-based checks.
- Diagnose the intermittent Jest "worker failed to exit gracefully" warning (`--detectOpenHandles`) and the cold-cache timeout in `evaluation-screen.test.tsx`.
- Decide on an E2E tool (Maestro or Detox, deferred in `full-cycle-integration-test`, D4) once development builds exist.
- Turn the simulated-clock pattern of `full-cycle.test.tsx` into a `CONSTRAINTS.md` rule for new flow tests.
- Add an insertion trigger on `option_facts` and `assumption` (sealing on INSERT), so future writers cannot bypass the status checks.
- Rename the id `engine-skin-in-the-game-warning` (it produces a Signal, not a Warning) if ids are ever migrated.
