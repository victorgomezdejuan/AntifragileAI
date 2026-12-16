# Feature Implementation Spec: The Expo app starts with four-tab navigation

## Source Feature

- `id`: bootstrap-expo-app
- `area`: platform
- `depends_on`: [] (none)
- `status`: not_started (at planning time, 2026-11-09)
- `source`: `feature_list.json`

## Goal

Initialize the AntifragileAI mobile app as an **Expo + TypeScript + Expo Router** project at the repository root, with bottom navigation of four tabs (**Intake**, **Active**, **Review**, **Calibration**) showing empty placeholder screens.

Also leave installed the standard verification gate (`npm run typecheck`, `npm run lint`, `npm test` with Jest + `jest-expo`), an **injectable clock** utility (`Clock`) with its tests, and `init.sh` replaced by the bootstrapped variant that runs that gate in a non-blocking way.

## Non-Goals

- Theme tokens, colors, Inter/JetBrains Mono fonts or styles from `DESIGN.md` (feature `design-theme-tokens`). Expo Router default styles are accepted.
- i18n / ES-EN catalogs (feature `i18n-es-en`). Tab labels are provisionally written literally in Spanish.
- SQLite, migrations or any persistence (feature `local-db-schema`).
- Heuristic Engine, domain entities, onboarding, notifications, LLM proxy.
- EAS configuration, native builds (`expo prebuild`), Maestro/E2E, remote CI.
- Web support: not a goal; `expo start --web` does not need to work.
- Custom tab icons beyond what the template or `@expo/vector-icons` provide effortlessly.

## Job Story

When I start building AntifragileAI as an agent or developer,
I want an Expo app that starts with its main navigation and a reproducible verification gate,
so I can add features one by one knowing at all times whether the repo is still healthy.

## Users And Permissions

- End user: opens the app and navigates between the four empty tabs. No login or permissions.
- Agents (implementer/validator): run `./init.sh` and the npm scripts as the gate.

## Acceptance Scenarios

### Scenario 1: Clean verification gate

Given a clean clone of the repo with Node 22 and npm 10
When `npm ci && npm run typecheck && npm run lint && npm test` is run
Then the four commands finish with exit code 0, with no TypeScript errors, no ESLint errors and all tests green.

### Scenario 2: Four tabs visible and navigable

Given the app started with `npx expo start` on an Android emulator, iOS simulator or Expo Go
When the app is opened
Then a bottom bar is shown with the tabs, in this order, **Intake**, **Active**, **Review** and **Calibration**, and the Intake tab is selected by default
And pressing each tab shows its screen with a title that matches the tab name and no other functional content.

### Scenario 3: Automated navigation test

Given the Jest suite
When `npm test` is run
Then there is at least one test that renders the tabs layout (e.g. with `renderRouter` from `expo-router/testing-library` or `@testing-library/react-native`) and checks that the four tab names appear and that pressing a tab shows its screen.

### Scenario 4: Injectable clock

Given the `src/lib/clock.ts` module
When a test uses a fixed clock created with `createFixedClock(date)` and advances it (e.g. `advanceBy` days/ms)
Then `now()` returns exactly the expected date, and `systemClock.now()` returns a date close to `Date.now()`.

### Scenario 5: bootstrapped init.sh

Given dependencies installed
When `./init.sh` is run from Git Bash
Then it prints the repo root and node/npm versions, runs typecheck, lint and test, exits with code 0 if everything passes and non-zero if any fails, **without** starting `expo start` or any long-running process; at the end it prints `npx expo start` as the next manual step.

### Scenario 6: init.sh without dependencies

Given that `node_modules/` does not exist
When `./init.sh` is run
Then the script runs `npm ci` (or clearly states that it must be run and exits with an error) before the gate. Chosen behavior: run `npm ci` automatically.

## Repository Research

### Files Inspected

- `AGENTS.md` — working rules, startup flow, rule "all UI text goes through i18n" (temporary exception here, see Risks).
- `PROGRESS.md` — pre-bootstrap state; planned gate `npm run typecheck && npm run lint && npm test`.
- `feature_list.json` — the feature's entry and neighboring features (`design-theme-tokens`, `i18n-es-en`, `local-db-schema`) that delimit the scope.
- `init.sh` — pre-bootstrap variant that only prints messages; must be replaced.
- `docs/technical-discovery.md` — stack (Expo + TS + Expo Router), need for an injectable clock for day 14/30, EAS outside this feature.
- `DESIGN.md` — Layout section: bottom navigation with 4 tabs with those names and order.
- `.gitignore` — already ignores `node_modules/`, `.expo/`, `dist/`, `web-build/`, `.env*`.
- `.gitattributes` — `*.sh text eol=lf` (init.sh must keep LF).
- `docs/specs/` — did not exist; this is the first spec. There is no accepted reference spec.

### Existing Patterns To Follow

- Documentation and texts in Spanish (at the time); domain terms from `CONTEXT.md` (Intake, Active, Review, Calibration).
- `init.sh` with `#!/usr/bin/env bash` and `set -euo pipefail`.
- There is no previous application code.

### Current Gaps

- There is no `package.json`, `tsconfig.json`, ESLint or Jest.
- There are no routes, components or tests.
- Environment: Windows 11 + Git Bash, Node v22.23.1, npm 10.9.8 (verified). Git on `main`, clean tree.

## Technical Approach

1. **Scaffold**: generate the project with the current stable Expo SDK version through `npx create-expo-app@latest` in a temporary directory **outside** the repo (e.g. the scratchpad) using the tabs and TypeScript template (`--template tabs`) or `default`, and copy to the root only what is needed (`package.json`, `package-lock.json`, `app.json`, `tsconfig.json`, `app/`, minimal `assets/`, `expo-env.d.ts` if applicable). Reason: `create-expo-app` does not write into non-empty directories and may initialize another git repo. Remove template screens/examples that are not the 4 tabs (modal, `+not-found` may be kept, demo components, `scripts/reset-project.js`).
   - Acceptable alternative: manual installation (`expo`, `expo-router`, `react`, `react-native`, peer dependencies via `npx expo install`). The result must be equivalent.
2. **Routes** (Expo Router, `app/` folder):
   - `app/_layout.tsx` — root layout (Stack) that mounts the tabs group.
   - `app/(tabs)/_layout.tsx` — `Tabs` with 4 `Tabs.Screen` in order: `index` (title "Intake"), `active` ("Activas", provisional Spanish label), `review` ("Revisión"), `calibration` ("Calibración"). ASCII file names.
   - `app/(tabs)/index.tsx`, `active.tsx`, `review.tsx`, `calibration.tsx` — empty screens that show only the title. They may share a `src/components/PlaceholderScreen.tsx` component.
   - The literal labels are centralized in a single place (e.g. a `TAB_TITLES` constant in `app/(tabs)/_layout.tsx` or `src/navigation/tabs.ts`) to ease the migration to i18n.
3. **TypeScript**: `tsconfig.json` extending `expo/tsconfig.base` with `"strict": true`. Script `"typecheck": "tsc --noEmit"`.
4. **ESLint**: flat configuration `eslint.config.js` with `eslint-config-expo` (the one generated by `npx expo lint`). Script `"lint": "eslint ."` (or `expo lint`) that fails on errors. Ignore `node_modules`, `.expo`, `dist`.
5. **Jest**: `jest-expo` as preset (in `package.json` or `jest.config.js`), `@testing-library/react-native` and `@types/jest` types. Non-interactive `"test": "jest"` script (no `--watch`). Compatible versions via `npx expo install jest-expo jest @types/jest -- --save-dev`.
6. **Injectable clock** `src/lib/clock.ts`:
   - `export interface Clock { now(): Date }`
   - `export const systemClock: Clock`
   - `export function createFixedClock(initial: Date): Clock & { set(d: Date): void; advanceBy(ms: number): void }`
   - No React or Expo dependencies (pure TypeScript). Optionally a `DAY_MS` helper. No React context provider is created yet (the first feature that consumes it will add it).
7. **Bootstrapped init.sh**: prints context; checks `node`/`npm`; if `node_modules` is missing, runs `npm ci`; runs `npm run typecheck`, `npm run lint`, `npm test` (failure → non-zero exit); prints "OK" and `npx expo start` as a manual step. Never starts servers. LF required.
8. Optional: aggregate script `"verify": "npm run typecheck && npm run lint && npm test"`.

## Expected File Changes

Provisional paths (the repo is not yet bootstrapped):

- `package.json`, `package-lock.json` — create; Expo dependencies and scripts `start`, `android`, `ios`, `typecheck`, `lint`, `test`.
- `app.json` — create; `name: "AntifragileAI"`, `slug: "antifragile-ai"`, `scheme: "antifragileai"`, `userInterfaceStyle: "dark"` acceptable, no EAS config.
- `tsconfig.json`, `expo-env.d.ts` — create.
- `eslint.config.js` — create.
- `jest.config.js` (or a `jest` block in `package.json`) — create.
- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/active.tsx`, `app/(tabs)/review.tsx`, `app/(tabs)/calibration.tsx` — create.
- `src/components/PlaceholderScreen.tsx` — create (optional).
- `src/lib/clock.ts` — create.
- `src/lib/__tests__/clock.test.ts` — create.
- `app/__tests__/tabs.test.tsx` (or `src/__tests__/navigation.test.tsx`) — create.
- `assets/` — create; only the template's minimal icons/splash.
- `init.sh` — modify; bootstrapped variant.
- `.gitignore` — modify only if the template adds necessary entries (e.g. `ios/`, `android/`, `*.tsbuildinfo`, `coverage/`).
- `PROGRESS.md`, `feature_list.json` — modify; status, evidence and real gate.

## Visual Design Impact

- UI involved: yes, minimal.
- Design source: `DESIGN.md` (Layout section: 4 tabs, names and order).
- Screens or states affected: the 4 empty screens and the tab bar.
- New design artifact required: no. Colors and typography are left for `design-theme-tokens`; do not invent custom styles.

## Durable Documentation Impact

- `ARCHITECTURE.md`: create — brief: `app/` structure (Expo Router routes) vs `src/` (lib, components), injectable clock as the only source of time, future Engine package in `src/` without UI dependencies. At most ~40 lines.
- `CONSTRAINTS.md`: create — durable rules: domain code does not call `Date.now()`/`new Date()` directly but an injected `Clock`; `npm run typecheck && npm run lint && npm test` is the mandatory gate; `init.sh` does not start long-running processes.
- `AGENTS.md`: update — minimal: state that the real gate is `./init.sh` (runs typecheck/lint/test) and that the app is started with `npx expo start`; link `ARCHITECTURE.md` and `CONSTRAINTS.md`.
- `PROGRESS.md`: update — "Standard verification path" is no longer provisional.
- Other docs: none.

## Implementation Plan

1. Scaffold Expo in a temporary directory and copy to the root; `npm install`; clean up template examples.
2. Define the `(tabs)` group routes and the 4 placeholder screens.
3. Configure strict TypeScript, ESLint and Jest with `jest-expo`; add scripts.
4. Implement `src/lib/clock.ts` and its test; add the navigation test.
5. Replace `init.sh` and verify with Git Bash.
6. Manual start with `npx expo start` on an emulator/Expo Go and navigation through the 4 tabs.
7. Update durable docs, `PROGRESS.md` and `feature_list.json` with evidence.

## Implementation Tasks

- [ ] Scaffold with `create-expo-app@latest` outside the repo and copy the necessary files to the root.
- [ ] Remove the template's demo screens/components and `reset-project`.
- [ ] Create `app/(tabs)/_layout.tsx` with Intake, Active, Review, Calibration in order.
- [ ] Create the 4 placeholder screens.
- [ ] `tsconfig.json` with `strict: true`; `typecheck` script.
- [ ] `eslint.config.js` with `eslint-config-expo`; `lint` script.
- [ ] Jest + `jest-expo` + Testing Library; `test` script.
- [ ] `src/lib/clock.ts` + `clock.test.ts`.
- [ ] Tab navigation test.
- [ ] Rewrite `init.sh` (LF, `set -euo pipefail`, no long-running processes).
- [ ] Create `ARCHITECTURE.md`, `CONSTRAINTS.md`; update `AGENTS.md`.
- [ ] Record evidence in `PROGRESS.md` and `feature_list.json` (status `passing` only after running the verification).

## Verification Plan

Commands (Git Bash, repo root):

- `rm -rf node_modules && npm ci` → installs without errors (checks that the lockfile is reproducible).
- `npm run typecheck` → exit code 0.
- `npm run lint` → exit code 0, 0 errors.
- `npm test` → exit code 0; includes `clock.test.ts` and the tabs test.
- `./init.sh` → runs the gate and exits with 0; leaves no processes alive.
- Negative test of `init.sh`: temporarily introduce a type error, check non-zero exit, revert.
- `npx expo start` (manual) → open on an Android emulator, iOS simulator or Expo Go; see the 4 tabs and navigate between them. If no emulator is available, at least `npx expo export --platform android` (or `ios`) must build the bundle without errors, and it must be explicitly recorded as a partial substitute.
- `npx expo-doctor` (recommended) → no incompatible version problems.
- E2E: there is no persistent harness (Maestro arrives with `full-cycle-integration-test`); the Jest navigation test covers routing in this feature.

## Evidence To Capture

- Summarized output of `npm run typecheck`, `npm run lint`, `npm test` (number of suites/tests passed).
- Output of `./init.sh` (final lines) and of the negative test.
- Result of the manual test on the emulator (platform, Expo SDK version) or, if it was not possible, the output of `expo export` and the reason.
- Installed Expo SDK version.

## Validator Checklist

- [ ] Only this feature's work exists: no theme, i18n, SQLite, engine or notifications.
- [ ] The 4 tabs appear with those names and order; Intake by default.
- [ ] `npm ci && npm run typecheck && npm run lint && npm test` passes cleanly.
- [ ] There is a navigation test and a clock test; the clock is pure TypeScript.
- [ ] `init.sh` runs the gate, fails if the gate fails, does not start long-running processes and keeps LF.
- [ ] Tab labels are centralized in a single place (ready for i18n).
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md` created and `AGENTS.md` minimally updated.
- [ ] `feature_list.json` and `PROGRESS.md` updated with real evidence; there are no commits or leftover template artifacts.

## Risks And Open Points

- **`AGENTS.md` i18n rule**: literal Spanish labels temporarily violate it; accepted by scope and mitigated by centralizing them. `i18n-es-en` must migrate them.
- **Scaffold in a non-empty directory**: `create-expo-app` fails or creates a nested git repo; use an external temporary directory.
- **Versions**: use `npx expo install` to align `jest-expo`, `react`, `react-native` with the SDK; misalignments break Jest.
- **Testing Expo Router in Jest**: `renderRouter` requires the `jest-expo` preset; if it causes problems, test the layout with `@testing-library/react-native` and document it.
- **Windows/Git Bash**: paths with parentheses `(tabs)` must be quoted in the shell; `init.sh` must have LF; Metro may be slow on first start.
- **Manual verification**: there may be no emulator in the implementer's session; the fallback (`expo export`) must be recorded as such, not as a full test.
- **Minor harness discrepancy**: `AGENTS.md` talks about dependencies in `passing`, the skill about `accepted`; it does not block this feature (no dependencies).
