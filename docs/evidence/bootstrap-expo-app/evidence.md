# Evidence: bootstrap-expo-app

The Expo app starts with four-tab navigation. Status: `accepted`. Spec: `docs/specs/bootstrap-expo-app.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-02 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file.

## Requested verification

- npm run typecheck && npm run lint && npm test passes cleanly
- npx expo start opens the app in the emulator and you can navigate between the 4 tabs
- init.sh updated to the bootstrapped variant and ./init.sh passes

## Recorded evidence

- 2026-11-09 Expo SDK 58.0.23 (react-native 0.88.1, react 19.3.0, expo-router 58.0.30, TypeScript 6.0.3), create-expo-app --template tabs scaffold outside the repo
- rm -rf node_modules && ./init.sh: npm ci (1296 packages) + typecheck 0 errors + lint 0 problems (--max-warnings=0) + jest 2 suites / 11 tests passed; exit 0, leaves no live processes
- Negative tests of ./init.sh: type error -> exit 2; ESLint warning -> exit 1; failing test -> exit 1
- npx expo-doctor: 20/20 checks passed
- Android emulator Medium_Phone_API_36.1 + Expo Go 58.0.5 via npx expo start: Android Bundled (1263 modules); bar with Intake, Active, Review, Calibration in that order, Intake selected by default; when each tab is pressed uiautomator shows the tab selected=true and the header/screen with its title
- Tests: src/__tests__/navigation.test.tsx (renderRouter over ./app, order, default selection, navigation by press) and src/lib/__tests__/clock.test.ts
- 2026-11-09 validator (independent): accept. ./init.sh clean exit 0 (2 suites / 11 tests), negative type test exit 2, expo-doctor 20/20, expo export android OK; implementer's emulator evidence reviewed, not re-run.
