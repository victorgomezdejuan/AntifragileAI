# Feature Implementation Spec: The full cycle is usable with a screen reader and large text

## Source Feature

- `id`: accessibility-pass
- `area`: design
- `depends_on`: release-build-config (`accepted`)
- `status`: not_started (planning time, 2026-12-21)
- `source`: `feature_list.json`
- Verification items: (V1) localized accessible tab labels in ES and EN, with a test; (V2) screen-reader walkthrough of the full cycle on a development build in ES and EN, findings fixed or recorded; (V3) at `font_scale` 1.3 the Calibración/Calibration tab and the Calibration bars are not truncated (screenshots); (V4) `./init.sh` passes.

## Goal

A TalkBack user hears every tab in the app language ("Calibración, 4 de 4" / "Calibration, 4 of 4") and can complete the full cycle (Dilemma, Facts, Evaluation, commitment, Check-in, Blind Review, Calibration) with the screen reader. With the system font scale at 1.3, no tab label is truncated (today "Calibra…" in ES and EN, `device-verification-pass` S6) and no UI copy relies on fixed truncation. Automated guards keep these properties from regressing. Platform scope: Android only (iOS out of scope since 2026-12-21).

## Non-Goals

- Tab icons (open design question in `DESIGN.md`), a tablet layout (`tablet-layout`), light mode (`light-mode`).
- A Detox/Maestro E2E harness (`e2e-tool-adoption`).
- A full WCAG contrast audit or redesign; `colors` tokens do not change.
- Localizing strings that Android itself speaks (TalkBack role words "Pestaña"/"Tab", "seleccionado", the native-stack "Navigate up" button): they follow the device locale; see D1 and Current Gaps.
- New EAS builds: the change is JS-only and runs on the installed development build through Metro.
- Fixes that need a schema change, a new dependency or a new screen (fix policy below).

## Job Story

When I use the app with TalkBack or with large system text,
I want to hear the navigation in my language and read every label whole,
so I can assess and review my decisions without depending on sight or small print.

## Users And Permissions

- User with TalkBack and/or a larger font scale: same capabilities as any user; no new data or permission.
- Agent (implementer): drives the Android emulator with `adb` (TalkBack is installed on `Medium_Phone_API_36.1`; `adb` at `%LOCALAPPDATA%/Android/Sdk/platform-tools/adb.exe`, emulator `emulator-5554` was online at planning time; the development build `com.antifragileai.app` is installed). Never commits.

## Decisions

- **D1 [human review] — Tab accessible label format.** Set `tabBarAccessibilityLabel` explicitly from the new key `tabs.a11yLabel`: ES `"{{title}}, {{position}} de {{total}}"`, EN `"{{title}}, {{position}} of {{total}}"`. No role word in the label: on Android, React Native already sets the role description from its own resources (`rn_tab_description`: "Pestaña"/"Tab", device locale) and TalkBack adds the selected state, so "tab" in the label would be spoken twice. Today the bundled React Navigation (`expo-router/build/react-navigation/bottom-tabs/views/BottomTabBar.js:339`) builds `"<label>, tab, N of M"` in English only on iOS (the Jest platform), and leaves it undefined on Android. Known limitation (record it): if the app language differs from the device language, the role word and "selected" follow the device.
- **D2 [human review] — Tab label typography and fit.** `tabBarLabel` becomes a render function returning a new `TabLabel` component (`src/navigation/TabLabel.tsx`): Inter (not JetBrains Mono: tab names are navigation words, not quantitative labels), with a new `typography.tabLabel` token (`fontFamilies.inter.medium`, 13/16, letterSpacing 0), `numberOfLines={1}`, `adjustsFontSizeToFit` and `minimumFontScale={0.85}` (13 × 0.85 ≈ 11 px, the `DESIGN.md` minimum), font scaling allowed. Reason: the mono face is ~0.6 em per glyph, so "Calibración" at 13 × 1.3 px exceeds the ~103 dp tab on a 411 dp screen; Inter fits it at 1.3 without shrinking, and the auto-fit is a safety net for larger scales and 360 dp screens. Acceptance at 1.3 requires the label to be whole **and** visibly larger than at 1.0. If `adjustsFontSizeToFit` misbehaves on the device (Fabric), keep Inter alone and record it.
- **D3 — Allowed truncation.** Only user-content previews may be clamped (the existing `numberOfLines={2}` on Dilemma excerpts in 11 files: `HistoryCard`, `HistoryDetailScreen`, `DiscardedList`, `DraftList`, `EvaluatedList`, `BlindReviewCard`, `BlindReviewReveal`, `BlindReviewScreen`, `ActiveDecisionCard`, `CheckinScreen`, `ReevaluationScreen`), plus `TabLabel` (auto-fit, never ellipsized). Any other `numberOfLines`, `ellipsizeMode`, `adjustsFontSizeToFit`, `allowFontScaling={false}` or `maxFontSizeMultiplier` in `app/` or `src/` fails a new guard.
- **D4 — Screen-reader walkthrough method (honest recording).** On the development build (Metro, `docs/release-builds.md` recipe) with TalkBack enabled by `adb` (commands below). Accessibility focus is moved with TalkBack keyboard shortcuts (`adb shell input keycombination KEYCODE_ALT_LEFT KEYCODE_DPAD_RIGHT` = next, `... KEYCODE_DPAD_LEFT` = previous, `... KEYCODE_ENTER` = activate) or swipes; each step records a screenshot (focus rectangle visible) and the focused node from `adb shell uiautomator dump` (text, content-desc, class, selected, checked). If TalkBack's developer option "Display speech output" or verbose logcat can be enabled, the spoken text is captured too. Every screen is tagged in the evidence table as **spoken** (TalkBack output observed), **focused** (TalkBack focus driven, announcement derived from the node) or **tree only** (uiautomator dump without TalkBack). V2 is satisfied only if every screen of the cycle is at least **focused** in ES and EN. If TalkBack cannot be driven at all, the implementer stops at **tree only**, does **not** mark the feature `passing`, records a human step "H-A11Y: TalkBack walkthrough" with a per-screen checklist in `docs/evidence/accessibility-pass/evidence.md` and an open item in `PROGRESS.md`.
- **D5 — Fix policy.** A walkthrough finding is fixed here if it is local (a missing/incorrect `accessibilityRole`, `accessibilityLabel`, `accessibilityState`, `accessibilityHint`, grouping with `accessible`, focus order, a wrapping style), uses i18n keys in ES and EN, and gets a regression test. Anything bigger is recorded in `PROGRESS.md` "Open items and risks" and proposed (not added) as a new feature.

## Acceptance Scenarios

### Scenario 1: Localized tab labels (V1)
Given the app in Spanish
When the tab bar renders
Then the buttons expose the accessible names "Intake, 1 de 4", "Activas, 2 de 4", "Revisión, 3 de 4", "Calibración, 4 de 4", the focused one with `selected`; in English "Intake, 1 of 4", "Active, 2 of 4", "Review, 3 of 4", "Calibration, 4 of 4"; switching the language in Settings updates them without a restart.

### Scenario 2: Tab label at large text (V3)
Given the development build at `font_scale` 1.3 in ES and in EN
When the tab bar and the Calibration tab (with at least one revealed Review) are shown
Then "Calibración"/"Calibration" and the other three labels are whole (no "…"), larger than at 1.0, and the Calibration bars, values and exposure/class rows wrap instead of clipping.

### Scenario 3: Full cycle with TalkBack (V2)
Given TalkBack on and the app in ES (then EN)
When the user goes through onboarding, Intake, new Dilemma, Facts, Evaluation, commits a Canica and a Ventana (the Ventana Button double-tap triggers the `activate` action and opens the confirmation dialog, never a silent commit), Active, Check-in, Review, Blind Review record and reveal, Calibration and Decision history
Then every control is announced with a localized name and a role (button, tab, radio/checkbox, header), selected/checked/disabled states are announced, no announcement contains "%" or unrevealed Sealed Reasoning, and every step can be completed.

### Scenario 4: Automated accessibility audit
Given the `full-cycle` flow test in ES and EN
When each screen of the cycle is rendered
Then every pressable host element has a role and a non-empty accessible name, and no accessible name contains "%".

### Scenario 5: No fixed truncation guard
Given the source in `app/` and `src/`
When the guard test runs
Then only the D3 allowlist uses truncation or font-scaling limits.

## Repository Research

### Files Inspected

- `app/(tabs)/_layout.tsx` — `Tabs` with `title: t(...)`, `tabBarIcon: noIcon`, `tabBarLabelStyle: typography.labelLg` (mono); no accessible label.
- `src/navigation/tabs.ts` — `TAB_TITLE_KEYS`, `TAB_ORDER`.
- `node_modules/expo-router/build/react-navigation/bottom-tabs/views/BottomTabBar.js` (l. 339) and `BottomTabItem.js` — default label iOS-only English; role `tab` on Android, `button` on iOS; string labels go through `Label` (`elements/Label/Label.js`: hard `numberOfLines: 1`); a function label is rendered as returned.
- `node_modules/react-native/ReactAndroid/.../ReactAccessibilityDelegate.kt` (l. 705) and `res/views/uimanager/values-es/strings.xml` — "Pestaña" role description from device locale.
- `src/theme/tokens.ts` — `labelLg` (mono 13/16), `MIN_TOUCH_TARGET`.
- `src/calibration/components/OverconfidenceIndicator.tsx` — bar header already `flexWrap: 'wrap'`; grouped `accessibilityLabel`s.
- `src/components/ui/VentanaButton.tsx` — `activate` action already present (CONSTRAINTS rule).
- `src/__tests__/navigation.test.tsx` and 15 other flow tests — match tabs with `/^<title>, tab,/` (22 occurrences); `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — UI prop list without `tabBarAccessibilityLabel`.
- `src/__tests__/full-cycle.test.tsx` — ES/EN cycle walk, place for the audit.
- `DESIGN.md` (Typography, Responsive and Accessibility Baseline), `CONSTRAINTS.md`, `docs/release-builds.md` (Android device verification recipe), `docs/evidence/device-verification-pass/evidence.md` (S6), `PROGRESS.md` (accessibility open item).
- Audit grep: every file with `Pressable`/`TextInput` already declares roles; `LanguageSelector`, `SettingsHeaderButton`, `SettingsLinkRow`, `VentanaButton`, `DeleteAllDataScreen` rely on child text for the name (to confirm in the audit).

### Existing Patterns To Follow

- Shared test helpers live in `src/<module>/testing/` (e.g. `src/notifications/testing/`), not in `__tests__`.
- Source-scanning guards: `no-hardcoded-colors`, `no-hardcoded-ui-strings` (per-line heuristic with self-tests via `it.each`).
- Device work: `docs/release-builds.md` recipe (`npx expo start --dev-client --localhost`, `adb reverse tcp:8081 tcp:8081`, clock jumps with `auto_time 0` + `cmd alarm set-time`, `font_scale`), `MSYS_NO_PATHCONV=1` in Git Bash.

### Current Gaps

- Jest runs as iOS, so Android-only behavior (role description, TalkBack speech, real text layout) cannot be asserted in tests; layout/truncation is verified only on device.
- The native-stack back button ("Navigate up") is labeled by Android in the device locale: observe and record, no fix planned.
- `adjustsFontSizeToFit` on Android with the new architecture is unverified in this repo.

## Technical Approach

1. `tabs.a11yLabel` keys; in `_layout.tsx` compute per route `tabBarAccessibilityLabel: t('tabs.a11yLabel', { title, position: i + 1, total: TAB_ORDER.length })` and `tabBarLabel: ({ color, children }) => <TabLabel color={color}>{children}</TabLabel>`; drop `tabBarLabelStyle`.
2. `TabLabel` + `typography.tabLabel` token (D2).
3. Shared test helper `src/navigation/testing/tabs.ts` (`tabButton(title)`, `anyTab()` by the localized pattern) and migrate the 16 flow tests to it; `navigation.test.tsx` keeps literal ES/EN expectations.
4. Guards: `src/theme/__tests__/no-fixed-truncation.test.ts` (D3 allowlist by file and count, with self-tests); add `tabBarAccessibilityLabel` to `UI_PROP_LITERAL` in `no-hardcoded-ui-strings`.
5. Audit helper `src/components/testing/accessibilityAudit.ts` (`expectAccessibleControls(screen)`: walks host elements from `screen.root`; for each with `onPress`/`onLongPress` or `accessible` + actions, requires `accessibilityRole`/`role` and a non-empty name from `accessibilityLabel`/`aria-label` or text children; rejects `%` in names); call it on each screen of `full-cycle.test.tsx` (ES and EN) and in `crisis-interruption.test.tsx`. Fix whatever it reveals (D5).
6. Device: large-text screenshots, TalkBack walkthrough (D4), fixes (D5), docs.

## Expected File Changes

- `app/(tabs)/_layout.tsx` — modify (accessible label, label renderer).
- `src/navigation/TabLabel.tsx` — create; `src/navigation/__tests__/TabLabel.test.tsx` — create (props: `numberOfLines` 1, `adjustsFontSizeToFit`, `minimumFontScale` 0.85, Inter token, no `allowFontScaling={false}`, full text).
- `src/theme/tokens.ts` — modify (`tabLabel` token).
- `src/i18n/locales/es.ts`, `en.ts` — modify (`tabs.a11yLabel`, plus any D5 keys).
- `src/navigation/testing/tabs.ts` — create; 16 files in `src/__tests__/` using `, tab,` — modify to the helper.
- `src/components/testing/accessibilityAudit.ts` — create; `src/__tests__/full-cycle.test.tsx`, `crisis-interruption.test.tsx` — modify.
- `src/theme/__tests__/no-fixed-truncation.test.ts` — create; `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — modify (prop list + self-test case).
- Components flagged by the audit/walkthrough — modify (D5, minimal).
- `docs/evidence/accessibility-pass/` — screenshots, `device-commands.txt`, walkthrough table, `evidence.md` on acceptance.

## Visual Design Impact

- UI involved: yes. Source: `DESIGN.md` (Typography, Responsive Baseline, Accessibility Baseline).
- Tab bar labels change from JetBrains Mono to Inter (D2); colors, order and the no-icon bar stay. All other screens: only accessibility props or wrapping fixes, no visual redesign.
- New design artifact: no; `DESIGN.md` text update.

## Durable Documentation Impact

- `DESIGN.md`: update — Typography: tab labels use Inter `tabLabel`, never ellipsized (auto-fit ≥ 11 px); Accessibility Baseline: tab accessible label format (D1) and the allowed truncation of user-content previews (D3).
- `CONSTRAINTS.md`: update — new MUST NOT: no `numberOfLines`/`ellipsizeMode`/`adjustsFontSizeToFit`/`allowFontScaling={false}`/`maxFontSizeMultiplier` on UI copy outside the D3 allowlist (guarded by `no-fixed-truncation.test.ts`); extend the i18n rule's guard mention to `tabBarAccessibilityLabel`.
- `docs/release-builds.md`: update — TalkBack recipe (enable/disable via `adb`, keyboard shortcuts, capture).
- `ARCHITECTURE.md`: not needed (no layer or boundary change; `TabLabel` stays in `src/navigation`). `AGENTS.md`: not needed.
- `PROGRESS.md`: close the accessibility open item; record D1 limitation and any H-A11Y step.

## Product Rules Impact

- Heuristic Engine deterministic; LLM never classifies: not applicable (no `src/engine` change; `purity` guard stays green).
- No Ventana without Pre-mortem, Containment Plan, bounded L_max: applies to the walkthrough only — the TalkBack double-tap on the Ventana Button must open the dialog with the same validation (CONSTRAINTS `VentanaButton` rule; `VentanaButton.test.tsx`, `commit-ventana.test.tsx` stay green and unchanged in intent).
- Sealed Reasoning hidden until the Actual Outcome: applies — no accessibility label may expose sealed fields before the reveal; walkthrough checks the Blind Review before recording; existing `blind-review-*` tests guard it.
- No invented probabilities: applies — the audit rejects `%` in accessible names (Scenario 4).
- Dilemma content on device: not applicable (no network or storage change).
- Crisis interruption: applies — the crisis screen is included in the audit (`crisis-interruption.test.tsx`) and its help resources must be reachable with TalkBack.
- i18n ES/EN: applies — new key `tabs.a11yLabel` (+ D5 keys); `catalogs`, `no-hardcoded-ui-strings` (extended) guard it.
- `CONSTRAINTS.md` rules touched: i18n of visible and accessible text (incl. `accessibilityLabel`); `VentanaButton` alternative confirmation; no `%`/confidence figures; not translating user content (previews interpolated in labels stay raw); `no-hardcoded-colors` (TabLabel uses the `color` from the navigator / tokens).

## Implementation Tasks

- [ ] Run `./init.sh`; set `feature_list.json` status `in_progress`.
- [ ] Add `tabs.a11yLabel` ES/EN; wire `tabBarAccessibilityLabel` in `_layout.tsx`.
- [ ] Create `typography.tabLabel` and `TabLabel` with its unit test; wire `tabBarLabel`.
- [ ] Create `src/navigation/testing/tabs.ts`; migrate the 16 flow tests; update `navigation.test.tsx` with literal ES/EN names and a language-switch case.
- [ ] Create `no-fixed-truncation.test.ts`; extend `no-hardcoded-ui-strings`.
- [ ] Create `accessibilityAudit.ts`; call it in `full-cycle` (ES/EN) and `crisis-interruption`; fix findings (D5).
- [ ] Device: start Metro + dev client; screenshots at font 1.0 and 1.3 (tabs, Calibration with data) ES/EN; restore `font_scale 1.0`.
- [ ] Device: TalkBack walkthrough ES and EN (D4), fixes (D5), walkthrough table; disable TalkBack; restore `auto_time 1`.
- [ ] Negative checks; docs (`DESIGN.md`, `CONSTRAINTS.md`, `docs/release-builds.md`); `PROGRESS.md`, `feature_list.json`; `./init.sh`.

## Verification Plan

- Focused: `npx jest src/navigation src/theme src/i18n src/__tests__/navigation.test.tsx src/__tests__/full-cycle.test.tsx src/__tests__/crisis-interruption.test.tsx src/__tests__/settings-language.test.tsx`, then all 16 migrated suites.
- Standard gate: `./init.sh` (feature list check, typed routes, `npm run typecheck`, `npm run lint`, `npm test`); must not start Metro or emulators.
- Flow coverage: `navigation.test.tsx` (Scenario 1), `full-cycle.test.tsx` with the audit (Scenario 4); layout cannot be tested in Jest, so Scenario 2 is device-only.
- Device (Android emulator, development build via Metro; `ADB=$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe`):
  - Large text: `adb shell settings put system font_scale 1.3` / `1.0`; screenshots `es|en-tabs-font10.png`, `es|en-tabs-font13.png`, `es|en-calibration-font13.png` (with a revealed Review; clock jumps as in the recipe).
  - TalkBack on: `adb shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService` and `adb shell settings put secure accessibility_enabled 1`; off: `adb shell settings delete secure enabled_accessibility_services` and `accessibility_enabled 0`. Record exact commands in `device-commands.txt`.
  - Walkthrough table per screen × language: method tag (D4), announcement, finding, fix/record.
- iOS not verified (out of scope).

### Negative Checks

1. Remove `tabBarAccessibilityLabel` -> `navigation.test.tsx` and migrated flow tests fail (names fall back to English "…, tab, N of 4").
2. Set EN `tabs.a11yLabel` to the ES text -> EN tab assertions fail (`catalogs` stays green: same placeholders).
3. In `TabLabel`, drop `adjustsFontSizeToFit` or switch to `typography.labelLg` -> `TabLabel.test.tsx` fails.
4. Add `numberOfLines={1}` to `barLabel` in `OverconfidenceIndicator` -> `no-fixed-truncation` fails.
5. Add `maxFontSizeMultiplier={1}` to `PrimaryButton` text -> `no-fixed-truncation` fails.
6. Remove `accessibilityRole` from `GhostButton` -> the audit in `full-cycle.test.tsx` fails.
7. Append `%` to `calibration.a11y.index` (ES) -> the audit fails.
8. Write `tabBarAccessibilityLabel: 'Calibration, tab'` in `_layout.tsx` -> `no-hardcoded-ui-strings` fails.

Record failing counts; tree identical after each revert (`git diff` hash).

## Evidence To Capture

- Focused and full gate outputs (suites/tests), negative-check counts.
- `docs/evidence/accessibility-pass/`: the six large-text screenshots, TalkBack screenshots per screen (ES/EN), `device-commands.txt`, walkthrough table with D4 tags, findings and fixes, emulator restored state (`font_scale 1.0`, TalkBack off, `auto_time 1`, `adb reverse` removed).
- `feature_list.json` evidence lines; `PROGRESS.md` session entry and open items (D1 limitation, "Navigate up", any H-A11Y step).

## Validator Checklist

- [ ] Scope limited to accessible labels, tab label fit, guards, audit and local D5 fixes.
- [ ] Scenarios 1–5 pass; ES and EN literal tab names asserted.
- [ ] Screenshots show whole, larger tab labels at 1.3 in ES and EN; Calibration not clipped.
- [ ] Every walkthrough screen is at least "focused" in ES and EN, or the feature is not `passing` and H-A11Y is recorded.
- [ ] Ventana double-tap opens the dialog; no sealed text or `%` announced.
- [ ] Negative checks fail as described and were reverted; guards not relaxed (only extended).
- [ ] `DESIGN.md`, `CONSTRAINTS.md`, `docs/release-builds.md`, `PROGRESS.md`, `feature_list.json` updated; `./init.sh` exit 0.
