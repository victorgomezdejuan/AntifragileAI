# Feature Implementation Spec: Behaviors that Expo Go could not show are verified on development builds

## Source Feature

- `id`: device-verification-pass
- `area`: verification
- `depends_on`: release-build-config, checkin-reminders, review-reminder, delete-all-data (all `accepted`)
- `status`: not_started (planning time, 2026-12-21)
- `source`: `feature_list.json`

## Goal

Verify on a real native build (not Expo Go) the behaviours that until now were covered only by tests or failed because of Expo Go limits: the app's own identity (name, icon, splash), the full cycle in ES and EN, opening a Check-in or Blind Review by tapping its reminder (from a backgrounded app and from a killed one), a cold start with no network and no white flash, Delete all my data removing every local store on the device, and Calibration plus the tab bar at font scale 1.3. The result is screenshots and command output under `docs/evidence/device-verification-pass/`, closed open items in `PROGRESS.md` and a `passing` status backed by Android evidence.

Platform scope (user decision, 2026-12-21): **Android only**. The machine is Windows with no Mac and no Apple developer account, so H3, the iOS notification tap and the iOS WAL-file check are **out of scope** (see D1). This is a verification feature: it produces no product code unless a blocker needs a minimal supporting fix.

## Non-Goals

- iOS builds or checks of any kind (D1).
- Fixing truncated text at font scale 1.3: `accessibility-pass` already owns that fix (its verification item 3 is the same check). Here it is only observed and recorded (D4).
- The `production` profile / H5, store submission, OTA, `expo-updates`.
- LLM proxy deployment (`llm-proxy-deployment`): the build has no `extractionEndpoint`/`explanationEndpoint`, so the prefill answers `not_configured` and the Evaluation uses templates. This is the expected state.
- A Detox/Maestro E2E harness (D4 of `full-cycle-integration-test` stays deferred).
- Changes to `eas.json`, `app.json` (beyond the `eas init` commit `fc8b99c` that is already in place), the notification adapter, `deleteAllData` or the startup sequence, unless a verified defect needs a minimal fix (see "Fix policy").

## Job Story

When I am about to put the app in testers' hands,
I want to see the native build doing what the tests only simulate (reminder taps, offline start, full deletion, large text),
so I can trust the beta build and know exactly what is still unverified (iOS).

## Users And Permissions

- Agent (implementer): runs `eas build`/`eas build:list` (account already logged in by the user), installs APKs with `adb`, drives the emulator with `adb shell` (`am`, `input`, `screencap`, `uiautomator dump`, `settings`, `cmd connectivity`, `cmd alarm`, `run-as`), runs `npx expo start`. It never commits APKs and never commits to git (the coordinator publishes).
- User: already did `eas login`. May need to glance at the cold-start recording if the agent cannot judge the white flash (D3).

## Decisions

- **D1 (resolved 2026-12-21) — iOS out of scope.** User decision, verbatim: "Let's remove everything about iOS from the features list. The focus should be on delivering the Android app". Applied by the orchestrator in commit `c08cf56` (`docs: scope the roadmap to Android only`): this entry's verification items already say Android only, and no `device-verification-ios` feature is created. The implementer makes no further D1 change; iOS is not an open item of this feature.
- **D2 — Two builds.** The `development` APK (currently building on EAS) is used for H4, notifications, Delete all my data (debuggable, so `run-as` works) and font scale. A `preview` APK (`eas build --profile preview --platform android --non-interactive`, release bundle embedded, `__DEV__ = false`) is used for the cold start in airplane mode and the white-flash check. Reason: a development client cannot start without fetching its JS bundle from Metro, so "starts without network" is only fully meaningful on a build that embeds the bundle. Both share `com.antifragileai.app` and the EAS Android keystore, so `adb install -r` replaces one with the other keeping data; if the install fails with a signature mismatch, `adb uninstall com.antifragileai.app` first and redo the onboarding (record it). Approved by the user on 2026-12-21; the orchestrator started the preview build: EAS build `d2fc46b7-b29a-4f0f-a388-2e756be10840`. Development build: `5b4b9555-bb41-43b3-ae55-257f33a82d50`.
- **D2b — Fallback if the preview build is impossible** (EAS quota, build failure): run the offline cold start on the development build with Metro on the host reached through `adb reverse tcp:8081 tcp:8081` and the dev client opened at `http://localhost:8081` (`npx expo start --dev-client --localhost`). `adb reverse` goes over the adb channel, not the emulated network, so airplane mode still cuts all network the app could use; record the limitation (dev bundle, `__DEV__ = true`, not a release-like start) in the evidence and keep "release-like offline start" as an open item in `PROGRESS.md`.
- **D3 — White flash.** There is no `ffmpeg` on the host. Evidence: (a) `adb shell screenrecord --time-limit 6` of the cold start, pulled to `docs/evidence/device-verification-pass/` only if under 2 MB, otherwise kept in the scratchpad; (b) a burst of `adb exec-out screencap -p` captures during the start (a few fps), checking that no frame is predominantly white (a short Node script reading the PNG is acceptable if it lives in the scratchpad, not in the repo); (c) the native window/splash background read from the APK with `%LOCALAPPDATA%/Android/Sdk/build-tools/36.1.0/aapt2 dump resources <apk>` (splash background colour `#10141a`). If (b) is inconclusive, ask the user to watch the recording; record who judged it.
- **D4 — Large text.** At `font_scale 1.3` the agent records the tab bar and Calibration (with data) in ES and EN. A truncated "Calibración"/"Calibration" label or clipped Calibration bars is recorded as a finding routed to `accessibility-pass` (open item in `PROGRESS.md`), not fixed here; the verification item counts as satisfied by "verified and routed" (the item itself allows "become their own feature").
- **D5 — Reminder timing.** Notifications are reached by moving the emulator clock (`settings put global auto_time 0`, `cmd alarm set-time <ms>`), as in `checkin-reminders`. Jump to the target instant **plus 2 h**, because the Android alarm may be inexact (+1 h window observed). Always restore with `settings put global auto_time 1` at the end and record it.
- **D6 — "Closed app"** means the process is dead but the app is not force-stopped: HOME, then `adb shell am kill com.antifragileai.app`, confirm `adb shell pidof com.antifragileai.app` prints nothing, then tap. `am force-stop` must not be used before a tap: it cancels the app's alarms and notifications.

## Fix Policy

A defect found on device gets a minimal supporting fix here only if it blocks a check and the fix is local (one module, no schema/migration, no new dependency, no new UI text), with a regression test and its own negative check. Anything else is recorded in `PROGRESS.md` "Open items and risks" and proposed as a new `not_started` feature for human review (do not add it without approval). Never relax a test or a check to make an item pass.

## Acceptance Scenarios (Android emulator `Medium_Phone_API_36.1`)

### S1: Own identity and full cycle in ES and EN (H2, H4)

Given the `development` APK installed with `adb install -r` and `npx expo start` serving its bundle
When the app is launched from the launcher
Then the launcher shows "AntifragileAI" with the emerald curve icon (not Expo Go), the splash is the mark on `#10141a`, there is no Expo Go floating button; and a Dilemma A (ES, Canica) and a Dilemma B (EN, Ventana with Pre-mortem, Containment Plan and bounded L_max) go through Dilemma, Facts, Evaluation and commitment; after the clock jumps (S2, S3) each gets a Check-in, a recorded and revealed Blind Review, and Calibration shows the I_s with n = 2 and PROVISIONAL.

### S2: Check-in reminder tap (backgrounded and closed)

Given A and B committed on the same day and notification permission granted
When the clock jumps to commitment + 14 d + 2 h and both `checkin-<id>` notifications appear
Then tapping A's with the app in background opens `/checkin/[A]`, and tapping B's after killing the process (D6) opens `/checkin/[B]`; the app does not crash; the notification title/body contain no user content and no `%`; `dumpsys notification` lists the `checkin` channel with the app's localized name.

### S3: Review reminder tap (backgrounded and closed)

Given A and B with their Check-ins done
When the clock jumps to commitment + 30 d + 2 h
Then tapping A's `review-<id>` notification with the app in background opens `/blind-review/[A]` and B's with the process killed opens `/blind-review/[B]`; the Sealed Reasoning is not visible before recording (only the Success Criterion, exception D1 of `blind-review-record`); the `review` channel exists.

### S4: Cold start in airplane mode, no white flash (preview APK, D2)

Given the `preview` APK with the disclaimer accepted and at least one Decision
When airplane mode is enabled (`adb shell cmd connectivity airplane-mode enable`), the network is confirmed down (`adb shell ping -c 1 -W 2 8.8.8.8` fails), the app is force-stopped and launched with `adb shell monkey -p com.antifragileai.app 1` (or `am start`)
Then it reaches the tabs (Dilemmas tab, Active shows the Decision) with no error screen and no `StartupErrorScreen`, `adb logcat -d` for the app shows no fatal exception, and no frame of the start is white (D3). Airplane mode is disabled afterwards.

### S5: Delete all my data on the device (development APK)

Given data in the app (Decisions, language set, disclaimer accepted, scheduled reminders, possibly an export file)
When Settings -> Delete all my data is confirmed
Then the app returns to onboarding; `run-as com.antifragileai.app` shows the `antifragile.db` file (and any `-wal`/`-shm`) absent or recreated empty at schema v12 with zero user rows; the AsyncStorage store (`databases/RKStorage`, copied out with `run-as ... cat` and read with `node:sqlite` in the scratchpad) has no `antifragile.*` key except those written again by the fresh first launch (none expected before onboarding is accepted); `adb shell dumpsys alarm` / the notification store show no pending alarm for the app; the export cache directory is empty. Each "absent" result is preceded by the same command showing "present" before the deletion (N2).

### S6: Font scale 1.3

Given `adb shell settings put system font_scale 1.3` and the app relaunched
When the tab bar and Calibration (with the two revealed Reviews) are shown in ES and EN
Then text is visibly larger than at 1.0 (N4) and the screenshots record whether "Calibración"/"Calibration" and the Calibration bars are readable; truncation is routed per D4. `font_scale` is restored to 1.0.

### S7: Gate

Given the branch after the evidence is recorded
When `./init.sh` runs
Then it exits 0 and `node scripts/check-feature-list.mjs` passes.

## Repository Research

### Files Inspected

- `feature_list.json` (via `node scripts/features.mjs show device-verification-pass`, `show closed-beta`, `show accessibility-pass`) — verification items, dependencies, overlap with `accessibility-pass`.
- `PROGRESS.md` — open items this feature closes: notification tap closes Expo Go, offline cold start unverified, delete on device unverified, no white flash unverified, `font_scale` ineffective in Expo Go, truncated Calibration tab, iOS unverified; environment notes on `auto_time`/`cmd alarm set-time`, inexact alarms, emulator hangs on first `adb install` (cold boot fixes it).
- `docs/release-builds.md` — profiles and human steps H1–H5.
- `app.json`, `eas.json` — identity `com.antifragileai.app`, scheme `antifragileai`, splash/background `#10141a`, `extra.eas.projectId` (commit `fc8b99c`), `development` = APK dev client, `preview` = internal APK.
- `app/_layout.tsx` — splash kept until fonts, language, disclaimer and DB are ready; `StartupErrorScreen` on DB failure; reminders synced on startup; `useReminderNavigation`.
- `app/(tabs)/_layout.tsx`, `src/navigation/tabs.ts` — tab labels with `typography.labelLg`, no icons.
- `src/navigation/useReminderNavigation.ts` — `getLastResponseData()` (cold start) and response listener (background) dispatch to `/checkin/[id]` and `/blind-review/[id]`.
- `src/notifications/expoNotificationScheduler.ts` — Android channels created best effort (failed in Expo Go).
- `src/privacy/deleteAllData.ts`, `src/db/expoSqliteDatabase.ts` — deletion order (db file, export dir, notifications, `antifragile.*` keys, memory); `deleteDatabaseAsync`.
- `CONSTRAINTS.md` — rules listed below.
- Host: `adb.exe` present at `%LOCALAPPDATA%/Android/Sdk/platform-tools/`; build-tools 34/35/36.1 (for `aapt2`); Node 22.23 (`node:sqlite`); no `ffmpeg`, no host `sqlite3`.

### Existing Patterns To Follow

- Evidence layout of earlier features: `docs/evidence/<id>/` with `es-NN-*.png` / `en-NN-*.png` and `evidence.md` (written by the validator flow on acceptance; the implementer records detailed evidence in `feature_list.json`).
- Clock jumps with `auto_time 0` + `cmd alarm set-time`, restored afterwards (`checkin-reminders`, `canica-experiment-framing`).

### Current Gaps

- No APK downloaded yet; the `development` build is in progress on EAS. No `preview` build exists.
- `uiautomator dump` is the only way to find tap coordinates by text; notification rows may be grouped (expand the group before tapping).

## Technical Approach

Pure verification run, ordered to reuse state: (1) get and install the development APK; (2) S1 creation steps in ES then EN; (3) S2 and S3 clock jumps with taps, then complete Check-ins and Reviews and reveal; (4) S6 font scale with Calibration populated; (5) S5 deletion with before/after inspection; (6) build and install the preview APK, accept the disclaimer, create one Decision, S4 offline cold start; (7) restore emulator settings (`auto_time 1`, `font_scale 1.0`, airplane off); (8) docs and feature list.

APK download: `npx eas-cli build:list --platform android --profile development --limit 1 --json --non-interactive` -> `artifacts.buildUrl`; download into a new empty scratchpad directory; record build id, EAS URL, SDK/app version and the APK `sha256sum`. APKs are never copied into the repo.

## Expected File Changes

- `docs/evidence/device-verification-pass/*.png` — create; screenshots (naming below), optional small `.mp4`.
- `feature_list.json` — modify this entry only (status, evidence lines).
- `PROGRESS.md` — session entry; close the open items verified on Android; remove the iOS-unverified items (out of scope, D1) and add any findings (e.g. truncation routed to `accessibility-pass`).
- `docs/release-builds.md` — mark H1/H2/H4 done on Android (date, build ids), H3 out of scope (D1), and add a short "Android device verification recipe" (install, clock jump, kill-vs-force-stop, airplane mode, `run-as` inspection) for future runs.
- No `app/` or `src/` change expected (Fix Policy otherwise).

## Visual Design Impact

- UI involved: observed only, not changed. Check against `DESIGN.md`: background `#10141a` on splash and first frame, emerald mark, no coral outside Ventana/Ruin/Stale. New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: not needed — no layer, adapter or store change.
- `CONSTRAINTS.md`: not needed — no new rule (unless a fix introduces one, then the fix becomes its own feature).
- `AGENTS.md`: not needed — startup path unchanged.
- `docs/release-builds.md`: update (see above). `docs/risks-and-open-questions.md`: not needed unless a product risk is found.

## Product Rules Impact

- Heuristic Engine deterministic / LLM never classifies: n.a. (no code); the walkthrough runs without proxy, Evaluation from templates.
- No Ventana without Pre-mortem, Containment Plan and bounded L_max: applies as an observation — Dilemma B commits only with all three (S1).
- Sealed Reasoning immutable and hidden until the Actual Outcome: applies as an observation — Check-in and Blind Review before recording show nothing sealed (S2, S3).
- No invented probabilities / `%`: applies as an observation — commit screen shows "de 100"/"out of 100", notifications and Calibration show no `%`.
- Dilemma content never leaves the device: applies — S4 runs with no network; notifications carry no user content (S2/S3); no device data is copied into the repo (`run-as` dumps stay in the scratchpad, evidence records only key names and counts, never row contents).
- Crisis signals: n.a. (walkthrough text is neutral; not re-verified here).
- i18n ES/EN: applies as an observation (walkthrough in both languages, notification and channel names localized); new keys: none.

`CONSTRAINTS.md` rules touched (verified, not changed): local notifications only via `src/notifications` with content-free i18n templates; `deleteAllData` covers every local store; `antifragile.db` deleted with `wipeDatabase()`, not row by row; AsyncStorage keys only `antifragile.*`; app identity `com.antifragileai.app` must not change; no `buildNumber`/`versionCode` in `app.json`; `init.sh` must not start long-running processes (Metro/emulator stay manual); commit screen without `%`; Overconfidence Index in points with `n` and PROVISIONAL.

## Implementation Plan

1. Run `./init.sh` (baseline). Set this feature `in_progress`.
2. Obtain, verify and install the development APK; start Metro; S1 identity screenshots.
3. S1 creation of A (ES) and B (EN); S2; S3; finish Check-ins, Reviews, reveals; Calibration screenshots.
4. S6, then S5 with before/after inspection.
5. Preview build and S4 (fallback D2b if needed).
6. Restore emulator settings; record evidence; update docs; `./init.sh`; set `passing` only if every Android item passes.

## Implementation Tasks

- [ ] Baseline `./init.sh`; status `in_progress`.
- [ ] Download dev APK to scratchpad, `sha256sum`, `adb install -r`, `npx expo start` (dev client), grant `POST_NOTIFICATIONS` via the in-app prompt.
- [ ] S1 identity: `en-01-launcher.png`, `es-01-splash.png`, `es-02-tabs.png`.
- [ ] Commit A (ES Canica) and B (EN Ventana): `es-03-commit-canica.png`, `en-02-commit-ventana.png`.
- [ ] S2: jump +14 d +2 h, `es-04-checkin-notifications.png`, background tap -> `es-05-checkin-from-background.png`, kill + tap -> `en-03-checkin-from-closed.png`; `dumpsys notification` channel excerpt.
- [ ] S3: jump +30 d +2 h, `es-06-review-notifications.png`, `es-07-review-from-background.png`, `en-04-review-from-closed.png`; record, reveal both; `es-08-calibration.png`, `en-05-calibration.png`.
- [ ] S6: `es-09-tabs-font13.png`, `es-10-calibration-font13.png`, `en-06-tabs-font13.png`, `en-07-calibration-font13.png`; restore `font_scale 1.0`.
- [ ] S5: before/after command output; `es-11-onboarding-after-delete.png`.
- [ ] S4: preview build id, `aapt2` splash colour, airplane on + ping fail, cold start screenshots `en-08-offline-cold-start.png`, frame check, logcat excerpt; airplane off.
- [ ] Restore `auto_time 1`; record final emulator state.
- [ ] `PROGRESS.md`, `docs/release-builds.md`, `feature_list.json`; `./init.sh`.

## Verification Plan

- Commands above per scenario; every device result is recorded with the exact command and its observed output summary.
- Standard gate: `./init.sh` exit 0 (typecheck, lint, tests, feature-list check).
- Flow coverage: no new `renderRouter` test — no product behaviour changes; the flows are already covered by `src/__tests__/full-cycle.test.tsx` and the reminder-navigation tests. A Fix Policy fix must add its own test.
- Device: Android emulator only, development and preview APKs (not Expo Go). iOS not verified (D1).

### Negative Checks

Each check proves the observation is not vacuous; record the result and confirm `git status` is clean afterwards:

1. **N1 routing breakage**: with the dev client on Metro, temporarily make `openReminder` in `src/navigation/useReminderNavigation.ts` return immediately; tapping a reminder lands on the tabs instead of `/checkin/[id]`; `npx jest src/navigation` fails (record the count). Revert; tap works again.
2. **N2 inspection presence**: before S5 the same `run-as` listing, RKStorage query and `dumpsys alarm` filter show `antifragile.db`, the `antifragile.*` keys and the app's alarms; after S5 they do not.
3. **N3 offline is real**: with airplane mode on, `ping` fails (and, in D2b, stopping Metro makes the dev client fail to load, proving the bundle came only from `localhost`).
4. **N4 font scale applied**: the 1.3 screenshots differ visibly from the 1.0 ones (text height), unlike in Expo Go.
5. **N5 closed means closed**: `pidof` is empty before the "closed" taps; record its output.

## Evidence To Capture

- EAS build ids/URLs and APK sha256 for development and preview; app version 1.0.0.
- Screenshots listed in the tasks under `docs/evidence/device-verification-pass/`.
- Command excerpts: `dumpsys notification` channels, `pidof`, `ping`, `run-as` listings before/after, RKStorage key names (no values), `dumpsys alarm` filter, `aapt2` splash colour, logcat with no fatal exception, frame-check result.
- D1 outcome with the user's words and date; D3 judge (agent or user); findings routed to `accessibility-pass` or new features.
- `./init.sh` exit status and test counts.

## Validator Checklist

- [ ] Evidence comes from native APKs (`com.antifragileai.app`), not Expo Go.
- [ ] S1–S7 each have a screenshot or command output; both notification kinds tapped from background and from a killed (not force-stopped) process.
- [ ] Offline start ran on the preview APK, or the D2b limitation is recorded as an open item.
- [ ] Deletion "absent" results are paired with "present" results before deletion (N2).
- [ ] Negative checks recorded; no leftover code change; `git status` shows only docs, evidence and `feature_list.json`/`PROGRESS.md`.
- [ ] No APK, `run-as` dump or user row content committed.
- [ ] iOS out of scope per D1 (resolved 2026-12-21); verification items unchanged by the implementer.
- [ ] Emulator restored (`auto_time 1`, `font_scale 1.0`, airplane off).
- [ ] `./init.sh` passes; `PROGRESS.md` open items updated (closed ones removed, findings kept).
