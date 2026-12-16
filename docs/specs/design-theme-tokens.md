# Feature Implementation Spec: The UI uses the DESIGN.md dark theme

## Source Feature

- `id`: design-theme-tokens
- `area`: design
- `depends_on`: [`bootstrap-expo-app`] (accepted 2026-11-09)
- `status`: not_started (at planning time, 2026-11-20)
- `source`: `feature_list.json`

## Goal

Make the whole app use the **dark theme** defined in the `DESIGN.md` front matter: a typed theme module in `src/theme/` that replicates the tokens (colors, convex/heuristic/ruin semantics, typography, radii, spacing and components), applied to Expo Router navigation (tab bar, headers, scene background) and to the existing placeholder screens, with the **Inter** and **JetBrains Mono** fonts actually loaded.

It fixes the known mismatch: `app.json` declares `userInterfaceStyle: "dark"`, but navigation uses React Navigation's default light theme (white bar and headers). It also adds three minimal primitives (`Card`, `Chip`, `PrimaryButton`) because the feature's verification requires a screenshot with a card, a chip and a primary button.

## Non-Goals

- i18n (feature `i18n-es-en`): the new texts are centralized Spanish literals, like the tab titles.
- SQLite, Heuristic Engine, domain, onboarding, notifications.
- New screens or routes, and functional content in the tabs. No showcase or "storybook" as a route.
- Other `DESIGN.md` components (Decision Card with band, Ventana/Canica selector, Barbell bar, mini-curve, Ventana button with long press, shield, I_s indicator, `button-ghost`). Their tokens do go into the theme module; the components do not.
- Tab icons, logo and app icon (open design question). `tabBarIcon` keeps returning `null`.
- Light theme or theme switching based on the system: the app is dark only (`docs/technical-discovery.md`).
- Tablet layout and web support.

## Job Story

When I open AntifragileAI,
I want to see the dark, matte and typographically precise interface of `DESIGN.md` on every tab,
so that the following features build on binding tokens instead of default styles.

## Users And Permissions

- End user: sees the four tabs with the dark theme. No login or permissions.
- Agents: import colors, typography, radii and spacing only from `@/theme`.

## Acceptance Scenarios

### Scenario 1: The theme module matches DESIGN.md

Given the YAML front matter of `DESIGN.md`
When `npm test` runs
Then a test parses the front matter (reading the file, without copying it by hand) and checks that `src/theme/tokens.ts` matches in:
- all `colors` (same set of keys and values, case-insensitive for hex; `hairline*` as an identical `rgba(...)` string),
- `semantic` with the `{colors.x}` references resolved (`convex` = `#4edea3`, `heuristic` = `#ffb95f`, `ruin` = `#ffb3ad`),
- each `typography` style: `fontSize` and `lineHeight` in px, `letterSpacing` converted from `em` to px (`em × fontSize`, 0 if there is no value) and `fontFamily` equal to the loaded font for the token's family and weight (e.g. Inter 600 → `Inter_600SemiBold`, JetBrains Mono 500 → `JetBrainsMono_500Medium`),
- `rounded` (`sm`, `DEFAULT`, `md`, `lg`, `xl`, `full`) and `spacing` (including `screen-margin`) as numbers,
- `components` `button-primary`, `button-ghost`, `button-ventana`, `card` and `chip` with resolved references (colors, radius, chip opacities 0.12/0.25, `confirm` 1200 ms).

### Scenario 2: Minimum size and contrast

Given the theme module
When `npm test` runs
Then every typography `fontSize` is ≥ 11
And the defined text pairs (on-surface and on-surface-variant over background, surface-container and surface-container-high; primary, secondary and tertiary over background; on-primary over primary) have WCAG contrast ≥ 4.5:1.

### Scenario 3: Dark navigation

Given the app started with `npx expo start` on the Android emulator
When any of the four tabs is opened
Then the scene background is `#10141a`, the tab bar and header are dark surfaces (no white anywhere), the active tab uses `primary` (`#4edea3`) and inactive ones `on-surface-variant`, the bar's top border and the header's bottom border are hairline, and the status bar has light icons
And there is no white flash on startup (splash and root background at `#10141a`).

### Scenario 4: Fonts loaded

Given the app started
When texts are shown
Then titles and prose render in Inter and tab labels and the chip in JetBrains Mono (checkable by eye in the screenshot: the chip is monospaced)
And the splash stays until the fonts load; if they fail, the app continues with system fonts, without going blank.

### Scenario 5: Screenshot with card, chip and primary button

Given the Intake tab
When it is opened
Then a `Card` (`surface-container`, hairline border, radius 16) is shown with the title "Intake" (headline-md), a body-md line of prose, a neutral `Chip` "PRÓXIMAMENTE" (label-md, pill) and a `PrimaryButton` "Plantear un Dilema" (`primary` background, `on-primary` text, radius 8, height ≥ 44)
And the Active, Review and Calibration tabs show the same card with their title and chip, without a button.

### Scenario 6: No navigation regressions

Given the current suite `src/__tests__/navigation.test.tsx`
When `./init.sh` runs
Then it stays green without changing the order, selection and navigation assertions (the accessible labels "<Title>, tab, N of 4" do not change), and typecheck and lint (`--max-warnings=0`) pass.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`: status, rules and feature entry (verification: test against the front matter and screenshot with card, chip and button; note: minimum 11px).
- `DESIGN.md`: binding front matter tokens, color rules, typography (tabular-nums in mono), shapes and accessibility.
- `docs/design/source/stitch/stitch-design-system.md` and `1_decision_intake.png`: visual reference (dark bottom bar with mono labels and active in emerald, tonal cards). Its extra tokens (`surface-bright`, `*-fixed`, `label-sm` 9px, `headline-lg` 26px) are **not** used: `DESIGN.md` rules.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`: `app/` routes only, code in `src/` with `@/` alias, `npx expo install` mandatory, `await` with `renderRouter`/`fireEvent`.
- `docs/technical-discovery.md`: "Dark theme only".
- `app/_layout.tsx`: root `Stack` without theme or font loading.
- `app/(tabs)/_layout.tsx`: `Tabs` without `screenOptions`; `tabBarIcon: noIcon`.
- `app/(tabs)/*.tsx`, `src/components/PlaceholderScreen.tsx`: placeholder with bold 20 `Text` without colors.
- `src/navigation/tabs.ts`: centralized literal titles.
- `src/__tests__/navigation.test.tsx`: `renderRouter('./app')` also mounts the root layout, so font loading affects this test.
- `app.json`: `userInterfaceStyle: "dark"`, splash `backgroundColor: "#ffffff"`, no root `backgroundColor`.
- `package.json`: SDK 58; there are **no** direct dependencies on `expo-font`, `@expo-google-fonts/*` or `expo-system-ui` (`expo-font@58.0.11` is only a transitive dependency of `expo`). `js-yaml` is only transitive (eslint, jest), so it must not be used.
- `node_modules/expo-router/build/exports.d.ts`: exports `ThemeProvider`, `DarkTheme`, `DefaultTheme`, `useTheme` (React Navigation is bundled into expo-router; there is no top-level `@react-navigation/*`).

### Existing Patterns To Follow

- Tests in `src/**/__tests__/`, never in `app/`. Thin screens in `app/`.
- UI literals centralized in a single module, pending migration to i18n.
- Expo dependencies with `npx expo install`; check with `npx expo-doctor`.

### Current Gaps

- There is no theme module, fonts, `ThemeProvider` or UI primitives.
- There is no YAML parser as a direct dependency.
- iOS cannot be verified in this environment (Windows, no macOS).

## Technical Approach

1. **Dependencies**: `npx expo install expo-font expo-system-ui @expo-google-fonts/inter @expo-google-fonts/jetbrains-mono`. YAML parser for the test: `npm install -D yaml` (not an Expo package; ships its own types).
2. **`src/theme/tokens.ts`** (pure TypeScript, no React): `colors` (camelCase keys, e.g. `surfaceContainerHigh`, `onSurfaceVariant`, `hairlineStrong`; the test maps kebab ↔ camel), `semantic` (`convex`, `heuristic`, `ruin` as references to `colors`), `fontFamilies` (names of the loaded fonts), `typography` (per style: `fontFamily`, `fontSize`, `lineHeight`, `letterSpacing`; the `label-*` styles add `fontVariant: ['tabular-nums']`), `radii`, `spacing`, `components` and the helper `withAlpha(hex, alpha)` → `rgba(...)`. **No `fontWeight`** in the styles: each weight is a different family (on Android, combining a custom family and `fontWeight` causes synthetic bold or a fallback to the system font). Exported `as const`.
3. **`src/theme/fonts.ts`**: map for `useFonts` with `Inter_400Regular`, `Inter_500Medium`, `Inter_600SemiBold`, `Inter_700Bold` and `JetBrainsMono_500Medium`. It is the single source of the names used by the tokens.
4. **`src/theme/navigationTheme.ts`**: `Theme` based on `expo-router`'s `DarkTheme` with `dark: true`; `colors.background` = background, `card` = surfaceContainerLow, `text` = onSurface, `border` = hairline, `primary` = primary, `notification` = secondary (coral stays reserved for Ventana/Ruin/Stale); `fonts` regular/medium/bold/heavy → Inter 400/500/600/700.
5. **`app/_layout.tsx`**: `SplashScreen.preventAutoHideAsync()` at module level; `useFonts(fontMap)`; hide the splash when `loaded || error`; return `null` while neither is set. Wrap the `Stack` in `<ThemeProvider value={navigationTheme}>` with `contentStyle`/background in `background`, and add `<StatusBar style="light" />` (`expo-status-bar`). If there is a font error, render anyway.
6. **`app/(tabs)/_layout.tsx`** with `screenOptions`: `sceneStyle` in background; `tabBarStyle` in surfaceContainerLow with hairline `borderTopColor`; `tabBarActiveTintColor` primary and inactive onSurfaceVariant; `tabBarLabelStyle` = label-lg (JetBrains Mono 13); `headerStyle` in surface with hairline bottom border; `headerTintColor` onSurface; `headerTitleStyle` = headline-sm. `title` and `tabBarIcon: noIcon` are kept.
7. **Primitives in `src/components/ui/`**:
   - `Card`: `View` with `components.card` and padding `spacing.md`.
   - `Chip`: `tone: 'convex' | 'heuristic' | 'ruin' | 'neutral'`. Fill = tone color at 12 %, border at 25 %, text in the tone color (neutral uses `onSurfaceVariant`), label-md, pill, horizontal padding `sm`.
   - `PrimaryButton`: `Pressable` with `accessibilityRole="button"`, `label`, `onPress`, `disabled`; `minHeight: 44`; body-md text in Inter 600; pressed state with opacity.
   - None disables `allowFontScaling`. All accept `testID`.
8. **`PlaceholderScreen`**: `background` background, `screen-margin` margin; card with title (headline-md, `accessibilityRole="header"`, the same text as now), a line of prose, a neutral chip and an optional `PrimaryButton` (prop `primaryAction?: { label; onPress }`). Intake passes the "Plantear un Dilema" action with an empty `onPress` and a `TODO(dilemma-draft-capture)` comment. The new literals ("PRÓXIMAMENTE", the prose and the button label) go to `src/navigation/tabs.ts` (or to a sibling `src/navigation/placeholderCopy.ts`), marked for `i18n-es-en`. The chip is neutral because "coming soon" is neither convex nor risk.
9. **`app.json`**: `"backgroundColor": "#10141a"` at the root (used by `expo-system-ui`); splash `backgroundColor` to `#10141a`; add `"expo-font"` to `plugins` only if `npx expo install` or `expo-doctor` ask for it. Do not touch the icons.
10. **Color guard**: a test that walks `app/**` and `src/**` (`.ts`/`.tsx`, except `src/theme/**` and `__tests__`) and fails if it finds `#rgb`/`#rrggbb` or `rgba(` literals. That way nobody bypasses the tokens.

## Expected File Changes

- `package.json` / `package-lock.json`: modify; `expo-font`, `expo-system-ui` and `@expo-google-fonts/{inter,jetbrains-mono}` (via expo install) and the `yaml` devDependency.
- `app.json`: modify; dark root background and splash.
- `src/theme/tokens.ts`, `src/theme/fonts.ts`, `src/theme/navigationTheme.ts`, `src/theme/index.ts`: create.
- `src/theme/__tests__/tokens.test.ts`: create; scenarios 1 and 2 (front matter parsing with `yaml`, path via `path.resolve(__dirname, '../../../DESIGN.md')`).
- `src/theme/__tests__/no-hardcoded-colors.test.ts`: create; guard from step 10.
- `src/components/ui/{Card,Chip,PrimaryButton}.tsx`, `src/components/ui/index.ts`: create.
- `src/components/__tests__/ui.test.tsx`: create; the chip applies the tone's fill and border, the button fires `onPress`, has role `button` and height ≥ 44.
- `src/components/PlaceholderScreen.tsx`: modify.
- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx` and the other 3 tabs if the signature changes: modify.
- `src/navigation/tabs.ts` (or new `placeholderCopy.ts`): placeholder literals.
- `src/__tests__/navigation.test.tsx`: add assertions (Intake shows the "Plantear un Dilema" button and the chip; the placeholder background is `colors.background`). Existing ones do not change.
- `docs/evidence/design-theme-tokens/*.png`: create; emulator screenshots.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `PROGRESS.md`, `feature_list.json`: update.

## Visual Design Impact

- UI involved: yes.
- Design source: `DESIGN.md` front matter (binding); `docs/design/source/stitch/1_decision_intake.png` as reference for the bottom bar and cards.
- Screens affected: the 4 placeholder tabs, the tab bar, headers, status bar and splash.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update. Add `src/theme/` (tokens, fonts and navigation theme; `@/theme` as the single source of style), `src/components/ui/` and font loading with the splash in `app/_layout.tsx`.
- `CONSTRAINTS.md`: update with durable rules: MUST take colors, typography, radii and spacing from `@/theme`, and MUST NOT put color literals outside `src/theme/` (guarded by a test); MUST NOT use text < 11px; MUST NOT combine `fontWeight` with Inter/JetBrains Mono families (the weight lives in the family); MUST NOT use coral (`tertiary`/`ruin`) outside Ventana/Ruin/Stale; if tokens change, `DESIGN.md` is changed and the test resyncs them.
- `AGENTS.md`: not needed; neither the workflow nor startup change.
- `DESIGN.md`: not needed; no token changes.
- `PROGRESS.md`: session, evidence, and remove the default light theme from "unresolved risks".

## Implementation Plan

1. Install dependencies and run `npx expo-doctor`.
2. Write `tokens.test.ts` first (red) and then `tokens.ts`, `fonts.ts` and `navigationTheme.ts` until it is green.
3. Integrate into the layouts (fonts, splash, `ThemeProvider`, `StatusBar`, `screenOptions`) and into `app.json`.
4. Create the primitives with their tests, update `PlaceholderScreen` and the tabs.
5. Add the color guard and extend the navigation test.
6. `./init.sh`, emulator, screenshots, docs and harness artifacts.

## Implementation Tasks

- [ ] `npx expo install expo-font expo-system-ui @expo-google-fonts/inter @expo-google-fonts/jetbrains-mono`; `npm install -D yaml`.
- [ ] `src/theme/tokens.ts`, `fonts.ts`, `navigationTheme.ts`, `index.ts`.
- [ ] `src/theme/__tests__/tokens.test.ts` (parity, ≥ 11px, AA contrast).
- [ ] `app/_layout.tsx`: `useFonts`, splash, `ThemeProvider`, light `StatusBar`.
- [ ] `app/(tabs)/_layout.tsx`: dark `screenOptions`.
- [ ] `app.json`: root and splash `backgroundColor` at `#10141a`.
- [ ] `Card`, `Chip`, `PrimaryButton` and `ui.test.tsx`.
- [ ] `PlaceholderScreen` with card and chip; Intake with primary button; centralized literals.
- [ ] `no-hardcoded-colors.test.ts`; extend `navigation.test.tsx`.
- [ ] If `useFonts` does not resolve under Jest, mock `expo-font` explicitly and in a documented way (e.g. `jest.mock('expo-font', ...)` in a setup referenced from `package.json#jest.setupFiles`) instead of skipping loading in production.
- [ ] Screenshots in `docs/evidence/design-theme-tokens/`; update `ARCHITECTURE.md`, `CONSTRAINTS.md`, `PROGRESS.md` and `feature_list.json`.

## Verification Plan

- `./init.sh` (Git Bash) → exit 0: typecheck 0 errors, lint 0 problems, all suites green (the 11 existing plus the new ones).
- `npx expo-doctor` → all checks pass (no `userInterfaceStyle`/`expo-system-ui` or version warnings).
- `npx expo export --platform android` → bundle OK, with fonts included.
- Negative test of the tokens test: temporarily change `colors.primary` in `tokens.ts` → `npm test` fails naming the key; revert.
- Negative test of the guard: add `'#ffffff'` in `PlaceholderScreen.tsx` → fails; revert.
- Manual on the Android emulator (`npx expo start`, Expo Go): go through the 4 tabs checking scenarios 3 to 5; screenshots with `adb exec-out screencap -p > docs/evidence/design-theme-tokens/<tab>-android.png` (at least Intake and one other tab). Optional: `adb shell settings put system font_scale 1.3` to check there is no clipping; afterwards, set it back to 1.0.
- E2E: the repo has no persistent E2E harness (Maestro arrives with `full-cycle-integration-test`); component and router tests plus the manual screenshot are enough.
- iOS: not verifiable in this environment; record it as pending.

## Evidence To Capture

- Summarized output of `./init.sh` (number of suites and tests), `expo-doctor` and `expo export`.
- Result of the two negative tests.
- Screenshot paths and a short description (background, bar, mono chip, emerald button).
- Installed versions of `expo-font`, `expo-system-ui`, `@expo-google-fonts/*` and `yaml`.

## Validator Checklist

- [ ] `src/theme/tokens.ts` matches `DESIGN.md` by test (not by eyeballed copy) and the test reads the real file.
- [ ] No text < 11px; no color literal outside `src/theme/`; no `fontWeight` next to custom families.
- [ ] Navigation (bar, headers, scene) is dark; no white in the screenshot nor flash on startup.
- [ ] Fonts load with `useFonts` and the splash, and a loading failure does not block the app.
- [ ] Only `Card`, `Chip` and `PrimaryButton` as new primitives; no new routes or screens; no i18n, SQLite or domain.
- [ ] Expo dependencies added with `npx expo install`; `expo-doctor` green.
- [ ] `navigation.test.tsx` keeps its original assertions.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `PROGRESS.md` and `feature_list.json` updated with real evidence.

## Risks

- **`useFonts` in Jest**: `renderRouter('./app')` mounts the root layout; if `jest-expo` does not resolve `expo-font`, the tree stays `null` and the navigation tests fail. Mitigation: the explicit mock described in the tasks.
- **`@expo-google-fonts/*` versions**: they are not versioned by the SDK; `npx expo install` installs the latest. Check with `expo-doctor`.
- **Temporary Spanish literals** ("PRÓXIMAMENTE", the prose and "Plantear un Dilema"): they break the i18n rule just like the tab titles, until `i18n-es-en`.
- **Primary button without action** in Intake: deliberate placeholder for the screenshot; replaced by `dilemma-draft-capture`.
- **Contrast**: if a pair does not reach 4.5:1, the token is not changed; it is recorded and consulted, because `DESIGN.md` rules.
- **iOS unverified** (no macOS).
