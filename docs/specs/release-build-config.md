# Feature Implementation Spec: The app can be built and installed as a development and release build

## Source Feature

- `id`: release-build-config
- `area`: platform
- `depends_on`: `dependency-maintenance` (accepted)
- `status`: not_started (at planning time, 2026-12-17)
- `source`: `feature_list.json`

## Goal

Make AntifragileAI buildable as its own app, not inside Expo Go. That means: EAS build profiles (`development`, `preview`, `production`), a fixed app identity (`com.antifragileai.app` on both platforms), a documented versioning policy, and real icon, adaptive icon and splash assets that follow `DESIGN.md` and come from a reproducible generator. The iOS store-build settings that `store-requirements-research` assigned to this feature also go into the config: privacy manifest (SR-10), export compliance key (SR-25), build image and deployment target (SR-26), and the Android target API level check (SR-30). A Jest guard test protects all of this.

Building and installing on devices needs accounts and tools this environment does not have. Those steps stay human (see "Human Steps" and "Feature Status Handling").

## Decisions

- **D1 (human, user, 2026-12-17)**: `expo.ios.bundleIdentifier` = `expo.android.package` = `com.antifragileai.app`. This is permanent once published. The guard test pins it, and a new `CONSTRAINTS.md` rule forbids changing it.
- **D2 Versioning**: `expo.version` (semver, e.g. `1.0.0`) is the marketing version for both stores. It is bumped by hand in `app.json` for each user-visible release. The iOS `buildNumber` and Android `versionCode` are **remote**: `eas.json` `cli.appVersionSource: "remote"`, and the `production` profile has `autoIncrement: true`. `app.json` **must not** contain `ios.buildNumber` or `android.versionCode`, because EAS ignores them in remote mode and they would mislead. No `runtimeVersion` (no `expo-updates` / OTA).
- **D3 Profiles**: `development` (`developmentClient: true`, `distribution: "internal"`, Android `buildType: "apk"`, iOS `simulator: true`); `development-device` (`extends: "development"`, iOS `simulator: false`, for a physical iPhone, which needs an Apple account); `preview` (`distribution: "internal"`, Android `apk`); `production` (store, `autoIncrement: true`, Android app bundle by default). Every iOS profile sets `"image": "latest"` so EAS builds with Xcode 26 or later (SR-26). Note that `latest` floats; this is recorded as a risk. `cli.version` is `">= <current eas-cli major>.0.0"`, taken from `npm view eas-cli version` (read-only, no install). No secrets, endpoints or `env` with values in `eas.json`.
- **D4 Development client**: add `expo-dev-client` with `npx expo install expo-dev-client` (never `npm install`). Side effect: `npx expo start` now targets the development build, and Expo Go needs `npx expo start --go`. Document this wherever the docs say "open the app".
- **D5 Icon mark (provisional, replaceable)**: DESIGN.md still lists "Final icon and logo" as open. This feature ships a first real mark: an emerald (`colors.primary` `#4edea3`) rising convex curve (convexity / antifragility) with round caps, on `colors.background` `#10141a`, with no text, no coral and no gradients. The final logo stays a human design decision. Replacing it means editing the generator and regenerating.
- **D6 Reproducible assets**: `scripts/generate-app-assets.mjs` is dependency-free (only `node:zlib` `deflateSync`/`crc32`, `node:fs`, `node:path`). It renders the mark geometrically with analytic anti-aliasing (smoothstep on the distance to the curve, no randomness, no timestamps, no supersampling loops over the whole canvas) and writes byte-identical PNGs on every run. The CLI is `node scripts/generate-app-assets.mjs [--out <dir>]`, defaulting to `assets/images`. Its colour constants must equal the `src/theme/tokens.ts` values, and the test checks this.
- **D7 Privacy manifest (SR-10)**: `expo.ios.privacyManifests` sets `NSPrivacyTracking: false`, `NSPrivacyTrackingDomains: []`, and `NSPrivacyAccessedAPITypes` with the union of the required-reason APIs declared by the installed iOS dependencies. Planner scan (2026-12-17): `UserDefaults` CA92.1; `FileTimestamp` C617.1, 0A2A.1, 3B52.1; `DiskSpace` E174.1, 85F4.1; `SystemBootTime` 35F9.1. `NSPrivacyCollectedDataTypes` is **not** declared here. Its honest content depends on SR-09 and Anthropic retention, so it is left to `store-submission-declarations`. Record that hand-off in the doc.
- **D8 Export compliance (SR-25)**: set `expo.ios.config.usesNonExemptEncryption: false`. The app only uses OS HTTPS and `expo-crypto` hashing/random. The legal claim stays human (`store-submission-declarations`).
- **D9 Platform levels (SR-26, SR-30)**: Do not add `expo-build-properties`. The defaults already comply: RN 0.88 `min_ios_version_supported` is `15.1` (requirement: iOS 13 or later) and `targetSdk` is `36` in `node_modules/react-native/gradle/libs.versions.toml` (requirement: 36 or later). The guard test reads both files, so a dependency change that drops below the requirement fails the gate.

## Non-Goals

- No EAS login, `eas init`, `eas build`, submissions, credentials, TestFlight or Play tracks. These are human steps (see below) or belong to `closed-beta` / `store-submission-declarations`.
- No `expo prebuild` committed (`/ios` and `/android` stay git-ignored), no `expo-updates`, no `runtimeVersion`.
- No on-device behaviour checks (notification tap, offline cold start, large text). Those are `device-verification-pass`.
- No App Privacy / Data safety answers, no `NSPrivacyCollectedDataTypes`, no store listing.
- No localized app display name, no iOS dark or tinted icon variants, no `supportsTablet` change (iPad screenshots are a store concern, recorded as a risk).
- No product code, UI copy or i18n changes.

## Job Story

When I want to give the app to a beta tester or install it outside Expo Go,
I want a correctly identified, branded build that can be produced reproducibly,
so I can verify and ship it without one-off manual setup.

## Acceptance Scenarios

1. **Identity and profiles.** Given the repo, when `npx expo config --type public` runs, then it shows `ios.bundleIdentifier` and `android.package` = `com.antifragileai.app`, `ios.config.usesNonExemptEncryption: false`, `ios.privacyManifests` with the D7 reasons, and no `buildNumber`/`versionCode`. `eas.json` parses and has the D3 profiles.
2. **Branded assets.** Given a clean checkout, when `node scripts/generate-app-assets.mjs --out <tmp>` runs, then every PNG is byte-identical to `assets/images/*`. `app.json` references only generated files, and the adaptive icon background colour is `#10141a` (the template `#E6F4FE` is gone).
3. **Dependency drift.** Given a future dependency update that adds a required-reason API in some `PrivacyInfo.xcprivacy`, or lowers `targetSdk` below 36 or the iOS minimum below 13, when `npm test` runs, then the guard test fails and names the missing reason or level.
4. **Bundles still export.** When `npx expo export --platform android --platform ios --output-dir <scratch>` runs, then it succeeds.
5. **Gate.** `./init.sh` is green. The device install and walkthrough are recorded as pending human steps, never as done.

## Repository Research

### Files Inspected

- `app.json`: name `AntifragileAI`, slug `antifragile-ai`, version `1.0.0`, `userInterfaceStyle: dark`. No bundle id/package. Adaptive icon uses the template `#E6F4FE` and template images. Splash plugin already uses `#10141a`. No privacy manifest.
- `assets/images/`: Expo template files (`icon.png` 1024², `android-icon-foreground/background.png` 512², `android-icon-monochrome.png` 432², `splash-icon.png` 1024², `favicon.png` 48²).
- `package.json`: Expo ~58.1.4, RN 0.88.2; no `expo-dev-client`, no `expo-build-properties`; `eas.json` absent; Jest preset `jest-expo` also runs `scripts/__tests__/`.
- `node_modules/**/ios/PrivacyInfo.xcprivacy` (13 files: async-storage, expo-application/constants/file-system/localization/notifications/system-ui, react-native core and third-party podspecs): source of D7.
- `node_modules/react-native/gradle/libs.versions.toml` (`targetSdk = "36"`, `minSdk = "24"`), `node_modules/react-native/scripts/cocoapods/helpers.rb` (`min_ios_version_supported` `'15.1'`).
- `node_modules/@expo/config-types/build/ExpoConfig.d.ts`: `ios.privacyManifests`, `ios.config.usesNonExemptEncryption` exist.
- `DESIGN.md` (tokens; open question "Final icon and logo"), `src/theme/tokens.ts`.
- `docs/risks-and-open-questions.md` SR-10, SR-25, SR-26, SR-30 (outcome `change: release-build-config`).
- `scripts/__tests__/ci-workflow.test.ts` (pattern for repo-config guard tests), `init.sh`, `.gitignore` (`/ios`, `/android`, `dist/`), `eslint.config.js`.
- `feature_list.json` entries `release-build-config`, `device-verification-pass` (depends on this one), `docs/specs/ci-gate.md` (human-step precedent).

### Current Gaps

- No EAS CLI, no `adb` on PATH, no Expo/EAS or Apple account, no macOS in this environment.
- `npx expo-doctor` downloads itself, so it needs network.

## Technical Approach

1. `npx expo install expo-dev-client` (D4).
2. Write `scripts/generate-app-assets.mjs` (D5, D6). Outputs: `icon.png` 1024² opaque, mark about 60% of the width, centred. `android-icon-foreground.png` 1024² transparent, mark inside the adaptive safe zone (central 66/108). `android-icon-monochrome.png` 1024² transparent, mark in white. `splash-icon.png` 1024² transparent, mark only. `favicon.png` 48² opaque. Delete `android-icon-background.png`, use `adaptiveIcon.backgroundColor: "#10141a"`, and add `"imageWidth": 200` to the splash plugin. Run the generator and commit its output.
3. Edit `app.json`: D1 ids, D7 `privacyManifests`, D8 `ios.config`, adaptive icon changes. Keep everything else.
4. Create `eas.json` (D2, D3).
5. Create `scripts/__tests__/release-config.test.ts`. It reads `app.json`/`eas.json` with `fs` and asserts:
   - D1 ids.
   - No `ios.buildNumber`/`android.versionCode`; `version` matches semver.
   - `eas.json`: `cli.appVersionSource === "remote"`; profiles `development` (`developmentClient: true`, internal), `preview` (internal) and `production` (`autoIncrement: true`) exist; every profile resolves iOS `image` to `latest` or an Xcode ≥ 26 image; no `env` values that look like URLs or keys.
   - `expo-dev-client` is in `dependencies`.
   - Privacy manifest: scan `node_modules/<pkg>/ios/PrivacyInfo.xcprivacy`, `node_modules/@<scope>/<pkg>/ios/PrivacyInfo.xcprivacy` and `node_modules/react-native/**/PrivacyInfo.xcprivacy`. Extract category and reason codes with regex. Every pair must be in `app.json`, and `NSPrivacyTracking === false`.
   - `usesNonExemptEncryption === false`.
   - Assets: every path referenced from `app.json` exists; IHDR sizes as listed; `adaptiveIcon.backgroundColor === colors.background`; no `#E6F4FE`.
   - Generator: run it with `child_process.execFileSync(process.execPath, [script, '--out', tmp])` into `os.tmpdir()` and expect byte equality with `assets/images`. Regex-check that its colour constants equal `colors.background` and `colors.primary` from `@/theme`.
   - Levels: `targetSdk` ≥ 36 and `min_ios_version_supported` ≥ 13 parsed from the RN files; `expo-build-properties` is absent or does not lower them.

   Keep the runtime under the 20 s Jest timeout.
6. Write the docs (see "Durable Documentation Impact"), including `docs/release-builds.md`: decisions D1–D9, profiles, versioning policy, how to regenerate assets, and numbered human steps with exact commands.

## Expected File Changes

- `package.json`, `package-lock.json`: modify (only via `npx expo install expo-dev-client`).
- `app.json`, `eas.json` (create), `scripts/generate-app-assets.mjs` (create), `scripts/__tests__/release-config.test.ts` (create).
- `assets/images/{icon,android-icon-foreground,android-icon-monochrome,splash-icon,favicon}.png`: regenerated. `assets/images/android-icon-background.png`: delete.
- `docs/release-builds.md` (create), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `AGENTS.md`, `DESIGN.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md` (SR-10/25/26/30 outcome text), `PROGRESS.md`, `feature_list.json` (this entry only), `docs/evidence/release-build-config/` (screenshots of the generated assets are optional).

## Visual Design Impact

- UI involved: yes, launcher icon and splash only. No screens change.
- Source: `DESIGN.md` tokens (`background`, `primary`). Rules: emerald only for convex/positive, never coral, never pure black, no text in the icon.
- New design artifact: the generator is the artifact. The final logo remains an open human design question (D5).

## Durable Documentation Impact

- `ARCHITECTURE.md`: update. Add a short "Build and distribution" note: app identity, EAS profiles, development client vs Expo Go, asset generator, privacy manifest location.
- `CONSTRAINTS.md`: update with new rules, each with its reason and the guard test:
  (a) **MUST NOT** change `ios.bundleIdentifier`/`android.package` (D1);
  (b) **MUST NOT** set `ios.buildNumber`/`android.versionCode` in `app.json`, because versioning is remote (D2);
  (c) **MUST** regenerate the launcher/splash PNGs only with `scripts/generate-app-assets.mjs`, never by hand;
  (d) **MUST** keep `ios.privacyManifests` covering every required-reason API of the installed dependencies, so after a dependency update the guard test tells you what to add.
- `AGENTS.md`: update the "To open the app" line to `npx expo start` (development build) / `npx expo start --go` (Expo Go). The startup flow is otherwise unchanged.
- `DESIGN.md`: update the open question. A provisional mark is generated by the script; the final logo is still open.
- `docs/technical-discovery.md`: point "Builds with EAS" to `docs/release-builds.md`.
- `docs/risks-and-open-questions.md`: append to the SR-10/25/26/30 outcome text that the config is in place (`release-build-config`); store-side checks stay with `store-submission-declarations`.

## Product Rules Impact

- Engine determinism: n.a. (no engine change).
- Ventana gate: n.a.
- Sealed Reasoning: n.a.
- No invented probabilities: n.a. The icon carries no numbers or percentages.
- Dilemma content on device: applies indirectly. No new network egress. `eas.json` holds no endpoints or secrets. The privacy manifest declares no tracking. `NSPrivacyCollectedDataTypes` is deferred so the config does not make an unverified claim (D7).
- Crisis interruption: n.a.
- i18n: n.a. No new UI text. The app name `AntifragileAI` is a proper noun shared by ES and EN, and no `t()` keys are added.

`CONSTRAINTS.md` rules touched:
- `npx expo install` for dependencies (and `expo-doctor`).
- `init.sh` must not start long-running processes. `init.sh` is unchanged; `expo export` and `expo-doctor` are not added to it, to keep CI parity.
- `init.sh`/CI parity. No new gate step: the guard is a Jest test, so it runs in both.
- No colour literals in `app/`/`src/`. The generator lives in `scripts/`, and its literals are pinned to the tokens by the test.
- The gate must pass before `passing`.
- `feature_list.json` consistency.

Existing guards that must stay green: `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, engine `purity`, `ci-workflow`.

## Implementation Tasks

- [ ] `npx expo install expo-dev-client`. Check `npx expo install --check`.
- [ ] Write the generator, run it, delete the template background PNG, and look at the outputs (Read the PNGs).
- [ ] Edit `app.json` (D1, D7, D8, adaptive icon, splash `imageWidth`). Create `eas.json` (D2, D3).
- [ ] Write `release-config.test.ts` and run it green.
- [ ] Run the negative checks.
- [ ] Write the docs, `PROGRESS.md` and the feature entry evidence.
- [ ] Run `./init.sh`.

## Verification Plan

Run by the agent:
- `./init.sh` is green (suite and test counts recorded).
- `npx jest scripts/__tests__/release-config.test.ts`.
- `npx expo config --type public` and `npx expo config --type introspect`. Record the ids, `ITSAppUsesNonExemptEncryption`, the privacy manifest and the Android `package`.
- `npx expo export --platform android --platform ios --output-dir <scratchpad>/export` exits 0. Use the scratchpad, never `dist/` in the repo.
- `npx expo-doctor` all checks pass. If there is no network, record the reason instead.
- `npx expo install --check` reports no mismatches.
- The generator run twice produces identical SHA-256 hashes.
- Visual inspection of the 5 PNGs, recorded as a description in the evidence.

Human (cannot run here: no EAS CLI, adb, accounts or macOS):
- H1 `npm i -g eas-cli` (or `npx eas-cli`), then `eas login`, then `eas init`. This writes `extra.eas.projectId`/`owner` to `app.json`, and the guard test must tolerate those keys.
- H2 `eas build --profile development --platform android`, then install the APK on the emulator (`adb install` or the EAS QR code), then `npx expo start`.
- H3 iOS: `eas build --profile development --platform ios` (simulator, needs a Mac to run) or `--profile development-device` (Apple developer account, register the device).
- H4 On each build: own name, icon and splash (not Expo Go). Walk through the full cycle in ES and EN (Dilemma, Facts, Evaluation, commit, Check-in, Blind Review, Calibration). Save screenshots to `docs/evidence/device-verification-pass/` (moved there by user decision, 2026-12-17).
- H5 (optional) `eas build --profile production` once, to confirm remote `autoIncrement` and the Xcode 26 image in the build log.

### Feature Status Handling

> **Decision applied (user, 2026-12-17):** the alternative below was chosen. Verification item 3 now lives in `device-verification-pass` (recorded in both entries' `notes`), and this feature went `passing` on its remaining items (identity/profiles/versioning, assets, `./init.sh`). The text below is kept as the original plan.

Verification item 3 (development build installs on Android and iOS and walks through the cycle in ES and EN) **cannot be executed by the agent**. The verification list must not be edited, reworded or moved to another feature without an explicit human decision, and substitutes (`expo export`, `expo config`, `expo-doctor`) must not be reported as satisfying it. So:

- After the agent-run items pass, set the entry to **`blocked`**. In its `notes`/evidence, write: "agent-verifiable items 1, 2 and 4 done with evidence; item 3 blocked on human steps H1–H4 (EAS account, device builds, ES/EN walkthrough)". Mirror this in `PROGRESS.md` "Open items and risks". Do **not** mark it `passing`, and the validator must not accept it while item 3 has no evidence.
- The branch still holds the finished config, and the orchestrator reports it to the user. When a human runs H1–H4 and records the evidence, the feature goes to `passing` and then to validation.
- Alternative, only if the user explicitly decides it: move item 3 into `device-verification-pass`, which already needs development builds, recording the decision and date in both entries' `notes`. Then this feature can go `passing` on items 1, 2 and 4. The implementer must not do this on its own.

### Negative Checks (apply, run the guard test, see the failure, revert; record the failing test count)

1. `android.package` set to `com.antifragileai` causes the D1 id test to fail.
2. Adding `"buildNumber": "1"` to `ios` causes the versioning test to fail.
3. Removing `35F9.1` from `privacyManifests` causes the manifest-coverage test to fail and name `SystemBootTime/35F9.1`.
4. `usesNonExemptEncryption: true` causes the encryption test to fail.
5. Changing one colour constant in the generator, or overwriting `icon.png` with the old template, causes the byte-equality and token tests to fail.
6. Restoring `adaptiveIcon.backgroundColor: "#E6F4FE"` causes the asset test to fail.
7. Setting `production.autoIncrement` to false, or dropping `appVersionSource`, causes the `eas.json` test to fail.
8. Temporarily setting `targetSdk = "35"` in the parsed RN file (revert immediately) causes the level test to fail.

After reverting, `git status` and `git diff` show only intended changes.

## Evidence To Capture

- Command outputs or summaries for every agent-run item, generator SHA-256 hashes, negative check results (1–8), `./init.sh` counts.
- A `blocked` reason naming H1–H4. The human-step list in `PROGRESS.md`. (Superseded on 2026-12-17: item 3 moved to `device-verification-pass` by user decision; H1–H4 stay in `docs/release-builds.md`.)

## Risks And Open Questions

- `image: "latest"` floats, and EAS defaults for SDK 58 were not verified here (no CLI). H5 confirms Xcode ≥ 26 in the log.
- `expo-dev-client` changes `npx expo start` behaviour for every later session (D4). Docs must be updated, or the Expo Go smoke steps in other specs break.
- Privacy manifest union is static. Autolinking may include pods without a manifest in `node_modules` paths scanned here; Xcode's privacy report (`store-submission-declarations`) is the final check.
- `supportsTablet: true` implies iPad screenshots at submission (left as is; flag to `store-submission-declarations`).
- The provisional icon may be replaced by a human-designed logo later. Regenerating keeps the test green only if the generator is edited too.
- `expo-doctor` needs network.

## Validator Checklist

- [ ] D1 ids exactly `com.antifragileai.app`. D2 to D9 implemented as specified, and every assertion in the guard test exists.
- [ ] Assets are generated, byte-reproducible and token-pinned, with no template leftovers.
- [ ] Negative checks 1 to 8 recorded, and the tree is clean after reverts.
- [ ] Dependency added only via `npx expo install`, with no other package changes.
- [ ] Docs updated as listed. The `CONSTRAINTS.md` rules (a) to (d) are present with reasons.
- [ ] Status is `blocked` (or `passing` only with human H1–H4 evidence or a recorded user decision), with no silent verification change.
- [ ] `./init.sh` green, and guard tests were not relaxed.

## Implementation Notes (implementer, 2026-12-17)

- Generator comparison (D6 / scenario 2): the guard test compares the **decoded** images (IHDR + inflated scanlines) of a fresh generator run with `assets/images`, not the compressed bytes. Node bundles Chromium's zlib (`process.versions.zlib` `1.3.1-e00f703` locally), whose deflate output may differ between Node versions and CPU features, and CI resolves a newer Node than local (see `PROGRESS.md`). Byte identity is still recorded as evidence on this machine (two runs and the committed files share the same SHA-256). Pixel equality keeps negative check 5 failing as specified.
- `npx expo config --type public` strips `ios.config`; `usesNonExemptEncryption` is verified through `--type introspect` (`ios.infoPlist.ITSAppUsesNonExemptEncryption: false`).
- `expo-dev-client` (~58.0.23) adds no `PrivacyInfo.xcprivacy`, so the D7 union is unchanged.
- Status (2026-12-17): by user decision, item 3 (device install + ES/EN walkthrough) was moved to `device-verification-pass`; this feature is `passing` on items 1, 2 and `./init.sh` and goes to validation without device evidence.
- D4 follow-up: the Expo Go device-smoke command in `.claude/skills/feature-spec/` now reads `npx expo start --go --android`.
