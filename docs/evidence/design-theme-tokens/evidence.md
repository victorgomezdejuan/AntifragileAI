# Evidence: design-theme-tokens

The UI uses the dark theme from DESIGN.md. Status: `accepted`. Spec: `docs/specs/design-theme-tokens.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-02 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file.

## Requested verification

- Unit test that compares the theme module with the tokens in the DESIGN.md front matter
- Screenshot of a tab with a card, a chip and a primary button

## Recorded evidence

- 2026-11-20 implementer. Deps via npx expo install: expo-font 58.0.12, expo-system-ui 58.0.7, @expo-google-fonts/inter 0.4.2, @expo-google-fonts/jetbrains-mono 0.4.1 (added the expo-font plugin to app.json); devDeps: yaml 2.9.1 (test parser), @types/node ^26.6.6 (fs/path in tests, referenced with triple-slash so Node types are not exposed to app code).
- ./init.sh -> exit 0: typecheck 0 errors, lint 0 problems (--max-warnings=0), jest 5 suites / 38 tests passed (before 2 / 11). useFonts resolves under jest-expo without a mock.
- src/theme/__tests__/tokens.test.ts reads DESIGN.md (front matter with yaml) and compares colors, semantic, typography (px, letterSpacing em*fontSize, family loaded per weight, no fontWeight), rounded, spacing and components; >= 11px and 10 WCAG contrast pairs >= 4.5:1, all green.
- Tokens negative: colors.primary -> #4edea4 => 3 tests fail showing primary #4edea3 vs #4edea4 and button-primary; reverted.
- Guard negative: borderColor '#ffffff' in PlaceholderScreen.tsx => no-hardcoded-colors fails with 'srccomponentsPlaceholderScreen.tsx:38'; reverted.
- npx expo export --platform android -> exit 0, 1183 modules, exactly 5 .ttf bundled (Inter 400/500/600/700, JetBrainsMono 500).
- npx expo-doctor -> 19/20: the only failure is pre-existing patch mismatches in packages not touched by this feature (expo 58.0.23 vs ~58.0.26, expo-constants, expo-linking, expo-router, expo-splash-screen, expo-status-bar, jest-expo); the new packages do not appear. Not updated here for scope reasons.
- Android emulator Medium_Phone_API_36.1 + Expo Go (npx expo start --android, Android Bundled 1318 modules): screenshots docs/evidence/design-theme-tokens/{intake,activas,calibracion}-android.png. Pixel sampling (pngjs): status bar, header and scene #10141a, card #1c2026, tab bar #181c22, button #4edea3 115 px tall (~44 dp at 420 dpi). Light status icons, active tab emerald, inactive ones on-surface-variant, labels and PRÓXIMAMENTE chip monospaced, Inter titles. Active/Calibration without a button.
- font_scale 1.3 (restored to 1.0): prose wraps onto two lines and the button grows; the 'Calibración' label is truncated to 'Calibra…' in the bar.
- Not verified: white flash at startup in a native build (in Expo Go the splash is Expo Go's; app.json sets splash and root backgroundColor to #10141a); iOS (no macOS).
- 2026-11-20 validator (independent): accept. ./init.sh exit 0 (5 suites / 38 tests); tokens and color-guard negatives fail as expected and are reverted; expo-doctor 19/20 only due to pre-existing patch drift (non-blocking); screenshots reviewed. Not verified: white flash in native build, iOS.
