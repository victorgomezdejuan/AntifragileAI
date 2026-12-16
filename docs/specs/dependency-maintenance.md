# Feature Implementation Spec: Expo dependencies are aligned with the SDK and audited

## Source Feature

- `id`: dependency-maintenance
- `area`: platform
- `depends_on`: `bootstrap-expo-app` (accepted)
- `status`: not_started (at planning time, 2026-12-16)
- `source`: `feature_list.json`

## Goal

Bring every Expo-managed dependency back to the versions SDK 58 expects, so `npx expo install --check` reports no mismatches and `npx expo-doctor` passes 20/20. Then triage every `npm audit` finding: fix it without breaking changes, or record why it is accepted. `npm audit fix --force` is never used. The app must behave exactly as before. The gate (`./init.sh`) stays green, and the full cycle still works on the Android emulator in ES and EN.

## Non-Goals

- No SDK upgrade (no SDK 59) and no major bumps of `jest`, `typescript`, `eslint`, `i18next`, `react-i18next`, `@testing-library/react-native` or `@types/*`.
- No downgrades. The audit's "fix" suggestions `expo@52.0.49`, `jest-expo@56.0.0` and `jest@30.4.2` are semver-major or out-of-SDK and are rejected.
- No new dependencies, no product code changes, no `app.json` behaviour changes.
- No CI workflow (`ci-gate`), no EAS/release build (`release-build-config`) and no development-build checks (`device-verification-pass`).
- `proxy/` has no `package.json`, so it is out of scope.

## Job Story

When I prepare the first shippable build,
I want the dependencies to match the Expo SDK and the known vulnerabilities to be triaged,
so I can build on a supported, auditable toolchain without regressions.

## Users And Permissions

- End user: no visible change.
- Agents: change dependencies only with `npx expo install` (`--fix` / `<pkg>`) and with `npm audit fix` **without** `--force`. `npm audit fix --force` is denied in `.claude/settings.json`. `npm install` / `npm i` are in ask and **MUST NOT** be used.

## Current Findings (read-only, 2026-12-16, node v22.23.1, npm 10.9.8)

`npx expo install --check` (exit 0, "Found outdated dependencies") and `npx expo-doctor` (**19/20**; failed check: "packages match versions required by installed Expo SDK"):

| package | found | expected | kind |
|---|---|---|---|
| expo | 58.0.23 | ~58.1.4 | minor |
| expo-router | 58.0.30 | ~58.1.1 | minor |
| react-native-screens | 4.30.1 | ~4.31.0 | minor |
| expo-linking | 58.0.16 | ~58.0.17 | patch |
| expo-notifications | 58.1.11 | ~58.1.12 | patch |
| expo-splash-screen | 58.0.13 | ~58.0.15 | patch |
| expo-sqlite | 58.0.18 | ~58.0.19 | patch |
| expo-status-bar | 58.0.4 | ~58.0.6 | patch |
| react-native | 0.88.1 | 0.88.2 | patch |
| jest-expo (dev) | 58.0.14 | ~58.0.17 | patch |

`npm audit --json`: **31** findings (1 critical, 1 high, 28 moderate, 1 low). With `--omit=dev`: 24 (1 critical, 1 high, 21 moderate, 1 low). All are transitive. The direct packages are flagged only through their dependencies (`expo`, `jest`, `jest-expo`).

- critical `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f, Windows command/argument injection). Pulled in through eslint, `@expo/spawn-async`, `@react-native/debugger-shell`, `foreground-child` and `execa`. `fixAvailable: true`.
- high `ws` 7.5.13 / 8.22.2 (GHSA-37g9-w4hg-h9qr, pong DoS). Pulled in through react-native, metro, `@expo/cli`, `@react-native/dev-middleware` and jsdom. `fixAvailable: true`.
- low `node-forge` 1.4.3 (GHSA-w73w-hhm4-q25p). Pulled in through `@expo/cli` / code-signing. `fixAvailable: true`.
- moderate `terser` 5.51.2 (GHSA-6jpm-p5cq-9q44, sourcemap `sourcesContent` leak). Pulled in through `metro-minify-terser`. `fixAvailable: true`.
- moderate `@typescript-eslint/*` 6.16–8.72.2, through `minimatch`. `fixAvailable: true`.
- moderate `minimatch` 7–11.0.7 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) through `@expo/fingerprint`. The only fix offered is `expo@52` (major downgrade), so it is rejected.
- moderate `glob` ≤14.0.5 (GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g) through `test-exclude` / `babel-plugin-istanbul` / `babel-jest` / `@jest/*` / `jest-*` / `@react-native/jest-preset`. The only fixes offered are `jest@30.4.2` / `jest-expo@56.0.0`, so they are rejected.

These numbers are the baseline. The implementer re-runs the commands and uses the fresh output if the registry has moved.

## Acceptance Scenarios

### Scenario 1: SDK alignment
Given the baseline above
When the implementer runs `npx expo install --fix` (then `npx expo install --check`)
Then `--check` prints "Dependencies are up to date" and `npx expo-doctor` reports 20/20 checks passed, and only `package.json` and `package-lock.json` changed.

### Scenario 2: Audit triaged without force
Given the aligned tree
When the implementer runs `npm audit fix` (no `--force`) and then `npm audit --json`
Then every remaining finding is listed in the evidence triage table with package, advisory, path, dev/runtime reach and a decision (fixed / accepted with reason / blocked upstream). The critical `cross-spawn` and high `ws` findings are fixed. If they cannot be fixed without `--force` or a downgrade, they stay listed as explicitly justified residuals in PROGRESS "Open items and risks".

### Scenario 3: No alignment regression from the audit fix
Given `npm audit fix` has touched `package-lock.json`
When `npx expo install --check` and `npx expo-doctor` are re-run
Then both are still clean. If they are not, the audit fix is reverted (`git checkout -- package.json package-lock.json` followed by `npx expo install --fix` again) and the findings are recorded as accepted.

### Scenario 4: Behaviour unchanged
Given the new lockfile
When `./init.sh` runs (it does `npm ci` because the lockfile is newer than `node_modules`)
Then feature_list check, typecheck, lint and test pass with the same suites (106) and tests (1945) as the baseline. The Android bundle exports successfully (`npx expo export --platform android`).

### Scenario 5: Device smoke (manual)
Given the Android emulator + Expo Go (SDK 58)
When the app is opened with `npx expo start --android` and the full cycle is walked in ES and in EN
Then each step behaves as recorded in `docs/evidence/full-cycle-integration-test/evidence.md`, or the step is recorded as a pending human step (see Verification Plan).

## Repository Research

### Files Inspected

- `package.json`: SDK 58 deps (`expo ~58.0.23`, RN 0.88.1, `jest-expo ~58.0.14`). No `overrides`, no `expo.install.exclude`.
- `package-lock.json`: last changed by `checkin-reminders`. It will be regenerated.
- `init.sh`: runs `npm ci` when `package-lock.json` is newer than `node_modules/.package-lock.json`, then the gate. It does not start Metro.
- `.claude/settings.json`: deny `npm audit fix *--force*`; ask `npm install *`, `npm i *`.
- `CONSTRAINTS.md`, `PROGRESS.md` (Open items), `AGENTS.md`.
- `docs/evidence/full-cycle-integration-test/evidence.md`: the emulator walkthrough procedure (adb from `%LOCALAPPDATA%\Android\Sdk\platform-tools`, `Medium_Phone_API_36.1`, time control with `cmd alarm set-time`).
- `.gitignore`: `dist/` and `.expo/` are ignored.
- Feature entries `ci-gate` and `device-verification-pass` (scope boundaries).

### Existing Patterns To Follow

- Dependencies go through `npx expo install` (`CONSTRAINTS.md`) and are checked with `npx expo-doctor`.
- Detailed evidence goes in `docs/evidence/<id>/evidence.md` at acceptance. Before that, it goes in the feature's `evidence` array.
- Boundary guard tests already pin the native modules being bumped: `notifications-boundaries.test.ts` (expo-notifications) and the `expo-sqlite` import rule (`src/db/expoSqliteDatabase.ts` only). They must stay green and must not be edited.

### Current Gaps

- `adb` is not on the bash `PATH`. Use the full SDK path. Whether an emulator can be started in the implementer's session is unknown.
- `.expo/types/router.d.ts` is absent in this worktree. The expo-router minor bump (58.0 → 58.1) may change typed-route generation. If typecheck fails on routes, regenerate with `npx expo start --offline` (then stop it), as in session 042. Do not edit `tsconfig`.

## Technical Approach

1. Record the baseline: run `npx expo install --check`, `npx expo-doctor`, and `npm audit --json`, saving the audit output to the scratchpad and not to the repo.
2. Run `npx expo install --fix`. This updates the 10 packages to the SDK-expected ranges in `package.json` and the lockfile. If `--fix` proposes anything beyond the table above, stop and record it.
3. Run `npm audit fix` (no `--force`, no `--legacy-peer-deps`). Then re-run `npx expo install --check`, `npx expo-doctor` and `npm audit --json`. If alignment broke, apply Scenario 3.
4. Fallback for the critical/high findings only, if step 3 leaves them: add a targeted `overrides` entry in `package.json` (for example `"cross-spawn": "^7.0.<patched>"` or `"ws"` per major) pinning the **patched version from the advisory, within the same major**. Run `npm ci` through `./init.sh` and re-check doctor. Every override is listed in the evidence with its advisory and a removal condition ("drop when Expo ships ≥ X"). No overrides for the moderate/low findings. Those are accepted as dev/build-toolchain-only with their justification.
5. Run `./init.sh`, then `npx expo export --platform android --output-dir <scratchpad>/export` (non-interactive Metro bundle that proves the upgraded runtime bundles; output outside the repo).
6. Device smoke (Scenario 5) and evidence.

Classification guideline for "reach": a package is **runtime** only if it ends up in the app JS bundle or native binary. `ws`, `terser`, `node-forge`, `cross-spawn`, `minimatch`, `glob` and `@typescript-eslint` live in the CLI/Metro/dev-server/test/lint toolchain, so they are **dev/build-time**. Most `--omit=dev` findings reach production deps only through `expo` → `@expo/cli`/`@expo/metro`, which is still tooling. State this per row.

## Expected File Changes

- `package.json`: modify. Bumped version ranges; possibly an `overrides` block (step 4 only).
- `package-lock.json`: modify. Regenerated.
- `feature_list.json`: modify only this entry (`status`, `evidence`).
- `PROGRESS.md`: session entry; the accepted residual audit findings go under "Open items and risks / Quality, guards and platform".
- `docs/evidence/dependency-maintenance/`: screenshots of the smoke. `evidence.md` is created at acceptance.
- No changes in `app/`, `src/`, `proxy/`, `app.json`, `init.sh`, tests or `.claude/settings.json`.

## Visual Design Impact

- UI involved: no (no UI change). Design source: not applicable. The smoke only confirms nothing regressed visually. New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: not needed. Layers and boundaries are unchanged.
- `CONSTRAINTS.md`: update **only if** step 4 adds `overrides`. In that case, add one rule: overrides **MUST** stay within the same major, cite their advisory and be removed once Expo ships the fix, and `npm audit fix --force` **MUST NOT** be used. Otherwise not needed (the existing `npx expo install` rule already covers this).
- `AGENTS.md`: not needed. The workflow and permissions are unchanged.
- `docs/technical-discovery.md`: not needed. No pinned versions are documented there.
- `PROGRESS.md`: update (state + residual audit risks).

## Product Rules Impact

- Heuristic Engine deterministic/pure, LLM never classifies: n.a. (no code change). `purity.test.ts` must stay green.
- Ventana gate (Pre-mortem, Containment, bounded L_max): n.a. Guarded by the existing commit tests and the full-cycle test.
- Sealed Reasoning immutable/hidden: n.a. Guarded by the existing triggers/tests (expo-sqlite bump must not change SQL behaviour; the db tests run on `node:sqlite`, so the device smoke is the real check).
- No invented probabilities: n.a.
- Dilemma content on-device; proxy logs no bodies: n.a. `npm audit fix` must not add any package that phones home. Check that `git diff package.json` contains only version ranges (and possibly overrides).
- Crisis interruption: n.a.
- i18n ES/EN: n.a. No new keys. Guarded by `catalogs.test.ts` and `no-hardcoded-ui-strings.test.ts`.

`CONSTRAINTS.md` rules touched: "MUST add Expo/React Native dependencies with `npx expo install` … check with `npx expo-doctor`"; "MUST pass typecheck/lint/test (or `./init.sh`) before `passing`"; "MUST NOT make `init.sh` start long-running processes"; "MUST leave `feature_list.json` consistent"; the `expo-notifications` and `expo-sqlite` single-import boundaries (the packages being bumped); "MUST keep `*.sh` LF" (do not touch `init.sh`).

## Implementation Plan

1. Mark the feature `in_progress`. Capture the baseline outputs (summaries in `evidence`).
2. `npx expo install --fix` → `--check` + `expo-doctor` clean.
3. `npm audit fix` (no force) → re-check alignment → triage table. Use `overrides` only for unfixed critical/high findings.
4. `./init.sh` + `npx expo export --platform android` (scratchpad output).
5. Negative checks.
6. Device smoke ES/EN, or record it as a pending human step.
7. Update `feature_list.json` evidence and `PROGRESS.md`.

## Implementation Tasks

- [ ] Baseline: `npx expo install --check`, `npx expo-doctor`, `npm audit --json` (scratchpad).
- [ ] `npx expo install --fix`, then confirm `git diff --stat` touches only `package.json`/`package-lock.json`.
- [ ] `npx expo install --check` clean; `npx expo-doctor` 20/20.
- [ ] `npm audit fix` (no `--force`); re-run `--check`/doctor; revert if they regress.
- [ ] Triage table (every residual advisory: package, GHSA, path, dev/runtime, decision, revisit condition).
- [ ] Optional `overrides` for critical/high only, plus the `CONSTRAINTS.md` rule if used.
- [ ] `./init.sh` exit 0 (106 suites / 1945 tests or justify any delta, which should be none).
- [ ] `npx expo export --platform android --output-dir <scratchpad>/export` succeeds.
- [ ] Negative checks N1–N3 run and reverted.
- [ ] Device smoke ES + EN with screenshots, or a recorded pending human step.
- [ ] `feature_list.json` evidence and `PROGRESS.md` (session entry + residual risks).

## Verification Plan

- `npx expo install --check` → "Dependencies are up to date".
- `npx expo-doctor` → "20/20 checks passed".
- `npm audit --json` → metadata counts recorded before/after. No critical/high findings remain unless they are justified in the triage table and PROGRESS.
- `git diff --stat main -- . ':!feature_list.json' ':!PROGRESS.md' ':!docs/'` → only `package.json`, `package-lock.json` (plus `CONSTRAINTS.md` if overrides are used).
- Standard gate: `./init.sh` (runs `npm ci` due to the newer lockfile + check + typecheck + lint + test).
- Bundle: `npx expo export --platform android --output-dir <scratchpad>/export` exit 0.
- Flow coverage: no new `renderRouter` test. No behaviour changes. The existing `src/__tests__/full-cycle.test.tsx` (ES + EN) already runs the whole cycle against the upgraded expo-router/RN and is the regression guard.
- Device smoke (manual): Android emulator `Medium_Phone_API_36.1` + Expo Go (SDK 58), `npx expo start --android`. Use `adb` from `%LOCALAPPDATA%\Android\Sdk\platform-tools`. Walk the full cycle in ES and in EN following `docs/evidence/full-cycle-integration-test/evidence.md`: onboarding → Dilemma → Facts → Ventana Evaluation → commit → Check-in (time advanced to day 14) → Blind Review record + reveal (day 30) → Calibration. Restore `auto_time 1` and stop Metro and the emulator at the end. Save at least one screenshot per step group per language to `docs/evidence/dependency-maintenance/` (`es-NN-*.png`, `en-NN-*.png`). iOS is not verified (no macOS).
- **If the implementer cannot run the emulator** (no SDK/emulator, or no display), it **MUST NOT** fake or infer the walkthrough. It writes in `evidence` the line `PENDING HUMAN: Android emulator full-cycle walkthrough ES/EN (Scenario 5) not run — <reason>`, adds the same item to PROGRESS "Open items and risks", and leaves the feature `in_progress` (not `passing`). It then reports this to the orchestrator, so a human can run the walkthrough and append the result before validation. Automated checks (gate, export, doctor) never substitute for this step.

### Negative Checks

Run each, see it fail, revert (`git checkout -- package.json package-lock.json` and then `npm ci`, or `./init.sh`), and confirm that `git diff` is empty for those files afterwards:

1. In `package.json`, set `"expo-sqlite": "~58.0.18"` (the old patch) without touching the lockfile → `npx expo install --check` and `npx expo-doctor` report the mismatch (doctor 19/20).
2. In `package.json`, set `"jest-expo": "~58.0.14"` and `"react-native": "0.88.1"` → doctor lists both under patch mismatches (proves the check is live, not cached).
3. Temporarily remove one line from the `overrides` block (only if step 4 added one) → `npm audit` shows that advisory again. If there are no overrides, instead record that `npm audit --audit-level=critical` exits 0 after the fix and exited non-0 at baseline.

## Evidence To Capture

- Before/after outputs of `expo install --check`, `expo-doctor` (counts) and `npm audit` metadata (`{critical, high, moderate, low, total}`, all and `--omit=dev`).
- The list of packages changed by `--fix` and by `npm audit fix` (from `git diff package.json` and the lockfile summary).
- Triage table of residual advisories (moved to `docs/evidence/dependency-maintenance/evidence.md` at acceptance).
- `./init.sh` result (suites/tests), the `expo export` result, and the negative check results.
- Emulator walkthrough: environment, steps, screenshot index, or the `PENDING HUMAN` line.

## Validator Checklist

- [ ] `npx expo install --check` clean and `npx expo-doctor` 20/20, re-run by the validator.
- [ ] `npm audit fix --force`, `npm install` and `npm i` were not used (check the session commands/evidence). No downgrades. No major bumps outside the SDK expectation.
- [ ] Diff limited to `package.json`, `package-lock.json`, `feature_list.json`, `PROGRESS.md`, `docs/evidence/dependency-maintenance/` (plus `CONSTRAINTS.md` only with overrides).
- [ ] Every residual audit finding is triaged with a reason. Critical/high are fixed or explicitly justified.
- [ ] `./init.sh` exit 0 with the same suite/test counts. The guard tests are untouched.
- [ ] The Android export succeeds.
- [ ] Negative checks failed as described and the files are identical after reverting.
- [ ] The device smoke ES/EN has screenshots, or a `PENDING HUMAN` line exists and the feature is not marked `passing`/`accepted` on automated evidence alone.
- [ ] `feature_list.json` (this entry only) and `PROGRESS.md` updated correctly.
