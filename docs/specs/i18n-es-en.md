# Feature Implementation Spec: The interface switches between Spanish and English

## Source Feature

- `id`: i18n-es-en
- `area`: platform
- `depends_on`: [`bootstrap-expo-app`] (accepted 2026-11-09)
- `status`: not_started (at planning time, 2026-11-20)
- `source`: `feature_list.json`

## Goal

Externalize **all** UI text to typed ES and EN catalogs served with i18next, so that the `AGENTS.md` rule "all UI text goes through i18n in ES and EN" becomes true and is guarded by tests. The user chooses the language on a minimal **Settings** screen and the whole UI (tabs, headers, placeholders, Settings) changes instantly, without restarting. By default the system language is used; the choice is remembered across launches.

It migrates the current literals of `src/navigation/tabs.ts` (tab titles) and `src/navigation/placeholderCopy.ts` ("PRÓXIMAMENTE", prose, "Plantear un Dilema"), which is deleted.

## Decisions

- **Libraries**: `i18next` + `react-i18next` (suggested in `docs/technical-discovery.md`; pure JS, works in Expo Go) and `expo-localization` to read the system languages.
- **Default language**: walk the ordered list of the system's preferred languages (`getLocales()`) and take the **first one that is `es` or `en`** (by `languageCode`, ignoring region: `es-MX` → `es`). If none is → **`en`**. Reason: a user with `ca-ES, es-ES` or `fr-FR, en-GB` gets the language they declared they understand; if they declared none, English is the most likely lingua franca for a speaker of a third language. i18next `fallbackLng` = `en` for consistency (in practice it is never used: the catalogs have the same keys).
- **Preference**: `'system' | 'es' | 'en'`. The selector offers three options ("Idioma del sistema", "Español", "English") so that choosing a language is not a one-way door. Language names are shown as endonyms (identical in both catalogs).
- **Selector location**: new Stack route `app/settings.tsx` ("Ajustes"/"Settings" screen) opened from a text button on the right of the tabs header. Reason: `DESIGN.md` fixes 4 tabs (a fifth does not fit); a selector inside a placeholder would disappear once the tab has real content; `delete-all-data` and `onboarding-disclaimer` will need a settings screen and will reuse this one. Text button and not an icon: icons are still an open design question (see `tabBarIcon: null`).
- **Persistence**: `@react-native-async-storage/async-storage` with a single key `antifragile.languagePreference` (values `es`/`en`; absent or invalid = `system`). Reason: SQLite arrives with `local-db-schema`, and bringing `expo-sqlite` in here would invade its scope (schema, migrations). AsyncStorage is in Expo Go, ships an official Jest mock and is a store separate from the SQLite file, so there is no conflict. The preference is UI configuration, not a domain entity. If it is later wanted in SQLite, it is migrated by reading this key (see risks).
- **Flicker-free startup**: i18next is initialized synchronously with the system language; `app/_layout.tsx` additionally waits to read the saved preference (together with the fonts) before hiding the splash. If the read fails, it continues with the system language.

## Non-Goals

- Translating user-entered text or LLM prompts (`llm-proxy-extraction`).
- Per-language date/number formatting (there are no dates in the UI yet).
- Following a system language change live with the app open: it is re-evaluated at startup.
- The rest of Settings (data deletion, disclaimer, etc.), onboarding and SQLite.
- Tab icons and the truncation of "Calibración" with font scale 1.3 (see Verification Plan: only observed and recorded).
- On-device E2E tests (Maestro): there is no E2E harness in the repo; covered with `renderRouter` integration tests + manual testing.

## Job Story

When I use AntifragileAI and prefer to read it in English (or in Spanish),
I want to choose the language in Settings and have the app change instantly and remember it,
so I can think through my dilemmas in the language I reason best in.

## Users And Permissions

- End user: chooses System/ES/EN. No account or permissions; the preference lives only on the device.

## Acceptance Scenarios

### Scenario 1: System language by default
Given there is no saved preference and the system is in `es-ES`
When the app starts
Then the tabs are Intake, Activas, Revisión, Calibración, the chip says "PRÓXIMAMENTE" and the Intake button "Plantear un Dilema".
Given the system in `en-US` → tabs Intake, Active, Review, Calibration; chip "COMING SOON"; button "Raise a Dilemma".

### Scenario 2: Fallback
Given the system with locales `['fr-FR']` (or an empty list, or a null `languageCode`) → the UI is in English.
Given `['ca-ES', 'es-ES']` → Spanish. Given `['de-DE', 'en-GB', 'es-ES']` → English.

### Scenario 3: Change without restarting
Given the app in Spanish on the Intake tab
When I tap "Ajustes" in the header and choose "English"
Then the Settings header becomes "Settings" and the "English" option is marked (accessibility `radio` with `checked`, and a visual mark not only by color)
And on going back, the bar shows Intake, Active, Review, Calibration and the "COMING SOON" card, without reloading the app.

### Scenario 4: Persistence
Given I chose "English"
When the app is closed and reopened (in tests: a new `renderRouter` with AsyncStorage containing `en` and system `es-ES`)
Then the first visible screen is already in English.
Given I choose "Idioma del sistema" (System language) → the key is deleted and the UI goes back to the system language.

### Scenario 5: Corrupt or failing storage
Given the key contains `"fr"` or AsyncStorage throws an error on read
When the app starts
Then the effective preference is `system`, the app starts and no error is shown. If the write fails, the language still changes for the session.

### Scenario 6: Catalogs and guards
When `npm test` runs
Then a test compares the flattened keys of ES and EN (identical, none empty, same `{{x}}` placeholders per key)
And another test fails with `file:line` if literal UI text appears in `app/` or `src/` outside `src/i18n/`
And `npm run typecheck` fails if a non-existent key is used in `t(...)`.

## Repository Research

### Files Inspected
- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md`, `docs/technical-discovery.md`, `docs/domain-model.md` ("Language change" rule), `docs/specs/design-theme-tokens.md`.
- `src/navigation/tabs.ts`, `src/navigation/placeholderCopy.ts` — literals to migrate.
- `app/_layout.tsx` (splash + `useFonts`), `app/(tabs)/_layout.tsx` (titles, header styles), `app/(tabs)/*.tsx`, `src/components/PlaceholderScreen.tsx`, `src/components/ui/*`.
- `src/__tests__/navigation.test.tsx` — asserts with ES literals; `src/theme/__tests__/no-hardcoded-colors.test.ts` — scan-guard pattern to imitate.
- `package.json` (Jest preset `jest-expo`, no `setupFiles`; no i18n/AsyncStorage/localization deps), `tsconfig.json`, `eslint.config.js`, `app.json`.

### Existing Patterns To Follow
- `app/` only thin routes; code and tests in `src/` with the `@/` alias.
- Styles only from `@/theme`; no color literals; weight in the family, no `fontWeight`.
- `await renderRouter(...)` and `await fireEvent.*` (RNTL v14).
- Guards as Jest tests that scan `app/` and `src/` and report `file:line`.
- Deps with `npx expo install`.

### Current Gaps
- No settings screen, no key-value storage, no Jest setup.
- The accessible tab labels ("…, tab, 1 of 4") are generated by React Navigation in English; they are not our text and stay out of scope.

## Technical Approach

- `src/i18n/locales/es.ts`: `as const` object nested by area (`tabs.{index,active,review,calibration}`, `placeholder.{comingSoon,body,intakePrimaryAction}`, `settings.{open,title,languageSection,languageSystem,languageEs,languageEn}`). ES is the source catalog; `src/i18n/locales/en.ts` is typed as `Catalog` (same shape, `string` leaves) so that a missing/extra key fails typecheck.
- `src/i18n/language.ts` (pure TS, no React/Expo): types `SupportedLanguage`, `LanguagePreference`; `resolveSystemLanguage(locales: { languageCode: string | null }[])`; `resolveLanguage(pref, locales)`; `isLanguagePreference(value)`.
- `src/i18n/preferenceStorage.ts`: `loadLanguagePreference()` / `saveLanguagePreference(pref)` over AsyncStorage (`system` = `removeItem`); they catch errors and return `system`.
- `src/i18n/index.ts`: i18next instance with `initReactI18next`, inline resources, synchronous init (`initAsync: false` or equivalent in the installed version), `lng` = `resolveSystemLanguage(getLocales())`, `fallbackLng: 'en'`, `interpolation.escapeValue: false`. Exports `i18n`, `applyLanguagePreference(pref)` (changes language and persists) and a hook `useLanguagePreference()` that exposes the current preference and the setter (state in a context or small module; the implementation chooses, documenting it).
- `src/i18n/i18next.d.ts`: `CustomTypeOptions` with `resources: { translation: typeof es }` for typed keys.
- `src/navigation/tabs.ts`: keeps `TAB_ORDER`; replaces `TAB_TITLES` with `TAB_TITLE_KEYS` (route → i18n key). Delete `placeholderCopy.ts`.
- `app/(tabs)/_layout.tsx`: `useTranslation()`; `title: t(TAB_TITLE_KEYS[route])`; `headerRight` = `SettingsHeaderButton` (`src/components/SettingsHeaderButton.tsx`, `Pressable` + `Text` `labelLg` `onSurface`, `accessibilityRole="button"`, label `t('settings.open')`, `router.push('/settings')`, touch area ≥ 44).
- Shared header styles: extract those of `(tabs)/_layout.tsx` to `src/navigation/headerOptions.ts` and also use them in the root `Stack` for `settings`.
- `app/_layout.tsx`: import `@/i18n` (side effect), load the preference in parallel with fonts, `ready = fontsReady && prefsLoaded`; `<Stack.Screen name="settings" options={{ title: t('settings.title') }} />` (with `useTranslation` so the title changes live).
- `app/settings.tsx`: thin, renders `LanguageSelector` (`src/components/LanguageSelector.tsx`): `Card` with a section heading and three `Pressable` rows `accessibilityRole="radio"` + `accessibilityState={{ checked }}`, with a filled circular indicator drawn with `View` (shape, not just color: `DESIGN.md`). Colors/typography from `@/theme`.
- `PlaceholderScreen` and the tab screens use `useTranslation()`.
- Guard `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` (same skeleton as the color one; scans `app/` and `src/` `.tsx?` except `__tests__/` and `src/i18n/`): flags (a) JSX text between tags with any letter (`/>[^<>{}]*\p{L}[^<>{}]*</u`) and (b) string literals with letters assigned to UI props/options: `title`, `label`, `headerTitle`, `tabBarLabel`, `accessibilityLabel`, `accessibilityHint`, `placeholder` (`/\b(title|label|...)\s*[:=]\s*\{?\s*['"`][^'"`]*\p{L}/u`). It is a heuristic: document its limits in the test itself. It must include a negative case verified by hand (see Verification Plan).
- Jest: `jest.setup.ts` at the root (add `"setupFiles"` to the `jest` block of `package.json`) with the official AsyncStorage mock and `jest.mock('expo-localization', ...)` returning `es-ES` by default (overridable per test). Screen tests: `beforeEach` clears AsyncStorage and sets `i18n.changeLanguage('es')`.

## Expected File Changes

- `package.json`, `package-lock.json` — modify; deps `i18next`, `react-i18next`, `expo-localization`, `@react-native-async-storage/async-storage` (all with `npx expo install`); `jest.setupFiles`.
- `app.json` — modify only if `expo install` adds the `expo-localization` plugin.
- `jest.setup.ts` — create.
- `src/i18n/{index.ts,language.ts,preferenceStorage.ts,i18next.d.ts}`, `src/i18n/locales/{es.ts,en.ts}` — create.
- `src/i18n/__tests__/{catalogs.test.ts,language.test.ts,preferenceStorage.test.ts,no-hardcoded-ui-strings.test.ts}` — create.
- `src/components/{LanguageSelector.tsx,SettingsHeaderButton.tsx}`, `src/navigation/headerOptions.ts`, `app/settings.tsx` — create.
- `src/navigation/tabs.ts`, `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/{index,active,review,calibration}.tsx`, `src/components/PlaceholderScreen.tsx` — modify.
- `src/navigation/placeholderCopy.ts` — delete.
- `src/__tests__/navigation.test.tsx` — modify (no `placeholderCopy` import; ES by default and one EN case).
- `src/__tests__/settings-language.test.tsx` — create (scenarios 3–5).

## Visual Design Impact

- UI involved: yes. Source: `DESIGN.md` (binding tokens). There is no Settings mockup; no new artifact needed: simple list in a `Card`, `bodyLg`/`labelLg`, margin 16, rows ≥ 44 high, selected with a filled `primary` indicator + border, unselected `outlineVariant`.
- States: Settings with each of the 3 options marked; tabs and placeholders in ES and EN; header with the Ajustes/Settings button.
- Do not use coral. Support font scaling (no `allowFontScaling={false}`).

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — add `src/i18n/` (catalogs, language resolution, AsyncStorage persistence), route `app/settings.tsx`, `headerOptions.ts`, `jest.setup.ts`; remove `placeholderCopy.ts` and the "pending migration to i18n".
- `CONSTRAINTS.md`: update — MUST: all UI text via `t()` with a key in `es.ts` and `en.ts` (guarded by `catalogs.test.ts` and `no-hardcoded-ui-strings.test.ts`); MUST NOT translate user text; UI preferences in AsyncStorage only with `antifragile.`-prefixed, documented keys (`delete-all-data` must delete them).
- `AGENTS.md`: not needed — the i18n rule already exists; the workflow does not change.
- `docs/risks-and-open-questions.md`: update — `en` fallback decided; AsyncStorage as the preference store outside SQLite.

## Implementation Plan

1. Install deps with `npx expo install`; create `jest.setup.ts` and register `setupFiles`.
2. Create `language.ts` + tests (TDD), catalogs + keys test, `preferenceStorage.ts` + tests.
3. Create `src/i18n/index.ts` and the type augmentation.
4. Migrate tabs, placeholders and layouts to `t()`; delete `placeholderCopy.ts`; extract `headerOptions.ts`.
5. Create `SettingsHeaderButton`, `LanguageSelector`, `app/settings.tsx`; gate the splash on the preference.
6. Write the literals guard and check the negative case.
7. Update the navigation tests and add `settings-language.test.tsx`.
8. `./init.sh`, manual emulator test, docs, `feature_list.json`, `PROGRESS.md`.

## Implementation Tasks

- [ ] `npx expo install i18next react-i18next expo-localization @react-native-async-storage/async-storage`
- [ ] `jest.setup.ts` with AsyncStorage and `expo-localization` mocks
- [ ] `language.ts` + `language.test.ts` (Scenario 2 cases and preference priority)
- [ ] `locales/es.ts`, `locales/en.ts` + `catalogs.test.ts`
- [ ] `preferenceStorage.ts` + test (roundtrip, `system` deletes, invalid value, read/write error)
- [ ] `src/i18n/index.ts`, `i18next.d.ts`
- [ ] Migration of `tabs.ts`, layouts, screens, `PlaceholderScreen`; delete `placeholderCopy.ts`
- [ ] `headerOptions.ts`, `SettingsHeaderButton`, `LanguageSelector`, `app/settings.tsx`
- [ ] `no-hardcoded-ui-strings.test.ts` + manual negative
- [ ] Updated `navigation.test.tsx` + `settings-language.test.tsx`
- [ ] Durable docs, `feature_list.json` (evidence), `PROGRESS.md`

## Verification Plan

- `./init.sh` → exit 0 (typecheck, lint `--max-warnings=0`, all tests). It does not start long-running processes.
- Negatives (revert afterwards): (1) delete a key from `en.ts` → `catalogs.test.ts` fails naming the key (and typecheck); (2) put `<Text>Hola</Text>` in `PlaceholderScreen.tsx` → the guard fails with `file:line`; (3) `title: 'Activas'` in `(tabs)/_layout.tsx` → the guard fails; (4) `t('tabs.noExiste')` → `npm run typecheck` fails.
- `npx expo-doctor` — no new failing checks relative to the known 19/20.
- Manual (Android emulator + Expo Go, `npx expo start`): system in Spanish → 4 tabs in ES; Settings → English → the 4 tabs, headers, chip and button in EN without reloading; close Expo Go and reopen → still EN; System language → back to ES; switch the system to English with preference `system` and reopen → EN; system in French → EN. Observe "Calibración"/"Calibration" with `font_scale` 1.3 and record it (not fixed here).
- E2E: no persistent harness; covered by `renderRouter` + manual (see Non-Goals).

## Evidence To Capture

- Output of `./init.sh` (suites/tests), result of the 4 negatives, `expo-doctor`.
- Screenshots in `docs/evidence/i18n-es-en/`: Intake ES, Intake EN, Settings with English marked, Calibration EN; note about the truncation at 1.3.
- Record in `feature_list.json` → `i18n-es-en.evidence` and session in `PROGRESS.md`.

## Validator Checklist

- [ ] No UI literals remain outside `src/i18n/` (grep + guard) and `placeholderCopy.ts` does not exist.
- [ ] Scenarios 1–6 covered by passing tests; language change without reload verified in test and manually.
- [ ] `en` fallback and resolution by locale list implemented as specified.
- [ ] Persistence only in AsyncStorage with the documented key; no `expo-sqlite`.
- [ ] Styles only from `@/theme`; no coral; accessible selector (`radio` + `checked`) and not only by color.
- [ ] Deps installed with `npx expo install`; `ARCHITECTURE.md`, `CONSTRAINTS.md`, risks updated.
- [ ] Evidence in `feature_list.json` and `PROGRESS.md`; no work from other features (onboarding, deletion, SQLite).
