# Feature Implementation Spec: The first launch shows onboarding with a disclaimer

## Source Feature

- `id`: onboarding-disclaimer
- `area`: onboarding
- `depends_on`: [`design-theme-tokens`, `i18n-es-en`, `local-db-schema`] (all `accepted`, HEAD 851e5c9)
- `status`: not_started (at planning time, 2026-11-23)
- `source`: `feature_list.json` (note: "Inform that the Dilemma text travels to the LLM via the proxy without being persisted")

## Goal

On the first launch, after the splash (fonts, language, local database), the user sees a short screen that explains what AntifragileAI does and does not do (no medical, legal, financial or investment advice), how their data is handled (local, no account, the Dilemma text goes through the proxy to the LLM without being stored, risk of loss without backup) and what to do in a crisis. They must tap "Entiendo y acepto" (I understand and accept) to reach the tabs; the acceptance is stored with a version and date and is not asked again unless the text version changes. The text remains available in read-only mode from Settings.

## Decisions

- **Where the acceptance lives: AsyncStorage**, key `antifragile.disclaimerAcceptance`, JSON value `{"version": <integer >= 1>, "acceptedAt": <epoch ms>}`. Reason: it is UI/consent state, not a domain entity (`CONSTRAINTS.md`: entities in SQLite, preferences in AsyncStorage with the `antifragile.` prefix); it does not require a v2 schema migration nor couples the gate to the SQLite file; `delete-all-data` must already delete all `antifragile.*` keys and the database, so the app returns to the first launch and acceptance is asked again (desired behavior).
- **Versioning**: `DISCLAIMER_VERSION = 1` in `src/onboarding/disclaimerStorage.ts`. Accepted iff the stored value parses, `version` is an integer and `version >= DISCLAIMER_VERSION`. A material change of the text (`disclaimer.*` in the catalogs) **bumps the version** and asks everyone to accept again. A fingerprint test reminds of this (sha256 of the ES+EN `disclaimer.*` text pinned alongside the version).
- **Failures**: absent value, invalid JSON, invalid shape, old version or read error → **not accepted** (the onboarding is shown; fail towards showing the disclaimer). Write error on acceptance → the user still gets in for this session (in-memory state) and will be asked again on the next launch; `console.warn` only in `__DEV__`, without content.
- **`acceptedAt`** comes from the injected `Clock` (`acceptDisclaimer(clock)`; the screen passes `systemClock`). It is not shown in the UI; it exists for traceability and future migrations.
- **Routing: expo-router's `Stack.Protected`** (present in the installed version, optional `redirectTo`) in `app/_layout.tsx`: `(tabs)`, `settings` and `disclaimer` inside `guard={accepted}` with `redirectTo="/onboarding"`; `onboarding` inside `guard={!accepted}` with `redirectTo="/"`. No URL (including deep links `/active`, `/settings`) reaches the tabs without accepting. On acceptance, the guard changes and navigation goes to `/`. Mandatory contingency only if `Stack.Protected` does not redirect in `renderRouter` or on the emulator: `<Redirect href="/onboarding" />` at the top of `app/(tabs)/_layout.tsx`, `app/settings.tsx` and `app/disclaimer.tsx` when there is no acceptance (and `router.replace('/')` after accepting); record the reason in `PROGRESS.md`.
- **Splash**: `RootLayout` adds `restoreDisclaimerAcceptance()` (never throws) in parallel with fonts, language and database; `ready` also waits for it to finish. `StartupErrorScreen` (database failure) still takes priority over the onboarding.
- **Language in the onboarding**: the screen includes the existing `LanguageSelector` (`DESIGN.md`: "what the app does and does not do; language"), because Settings is not accessible before accepting.
- **No "Reject" button**: not accepting = not entering (Android back exits the app as it is the only route). A single primary button.
- **Re-accessible**: new row "Aviso y privacidad" (Notice and privacy) in Settings → route `app/disclaimer.tsx` (Stack, header with title) with the same content and without the accept button.
- **Crisis resources**: the onboarding only includes a generic note (it is not an emergency service + local number, e.g. 112/911). The per-language/country list belongs to `crisis-signal-interruption`; this feature does not define it.

## Non-Goals

- Crisis detection, crisis screen or per-country resource list (`crisis-signal-interruption`).
- LLM/proxy calls, analytics consent (`beta-anonymous-events`), data deletion (`delete-all-data`).
- SQLite migrations: `src/db/` is not touched.
- Showing `acceptedAt`, version history or a multi-step/carousel flow.
- Icons, logo or illustrations (open design question).
- On-device E2E (there is no E2E harness; see Verification Plan).

## Job Story

When I open AntifragileAI for the first time,
I want to understand in a minute what it does, what it does not do and where my data goes,
so I can make an informed decision about whether to trust it with my dilemmas.

## Users And Permissions

- Single end user, no account. Must accept to use the app. The acceptance lives only on the device.

## Acceptance Scenarios

### Scenario 1: First launch blocks until accepted
Given empty AsyncStorage and system `es-ES`
When the app starts (initial URL `/`)
Then the route is `/onboarding`, the title "Antes de empezar" is visible, the sections "Qué hace", "Qué no hace", "Tus datos", "Si estás en crisis", the language selector and the "Entiendo y acepto" button; there is **no** tab button ("Intake, tab, 1 of 4") nor the "Ajustes" button.

### Scenario 2: Deep link without accepting (negative)
Given empty AsyncStorage
When the initial URL is `/active` or `/settings` or `/disclaimer`
Then the onboarding is shown and not the tabs or Settings.

### Scenario 3: Accept
Given the onboarding visible and a clock that returns 2026-11-23T10:00:00Z
When I tap "Entiendo y acepto"
Then I see the tabs with Intake selected and `antifragile.disclaimerAcceptance` = `{"version":1,"acceptedAt":1795428000000}`.

### Scenario 4: Does not appear again (negative)
Given a stored acceptance `{version: 1}`
When the app starts
Then the tabs appear directly and there is no "Antes de empezar" text nor "Entiendo y acepto" button.

### Scenario 5: Re-prompt due to version or invalid data
Given stored `{version: 0, ...}`, `"true"`, `"{roto"` or a `getItem` that throws
When the app starts
Then the onboarding is shown.

### Scenario 6: English
Given system `en-US` without preference → title "Before you start", button "I understand and accept".
Given system `es-ES`, on the onboarding I tap "English" → the content switches to English without reloading and `antifragile.languagePreference = en` is stored.

### Scenario 7: Re-read from Settings
Given a stored acceptance
When I tap "Ajustes" → "Aviso y privacidad"
Then the route is `/disclaimer`, the four sections are visible and there is **no** "Entiendo y acepto" button.

### Scenario 8: Write error
Given `AsyncStorage.setItem` throws
When I tap "Entiendo y acepto"
Then I get into the tabs for this session; when the app is remounted the onboarding is shown again.

## Repository Research

### Files Inspected

- `app/_layout.tsx` — splash gate (fonts + `restoreLanguagePreference` + `initDatabase`), `Stack` with `(tabs)` and `settings`, `unstable_settings.anchor = '(tabs)'`.
- `app/settings.tsx`, `src/components/LanguageSelector.tsx` — Settings with a `Card`; accessible-row pattern ≥ 44.
- `app/(tabs)/_layout.tsx`, `src/components/SettingsHeaderButton.tsx` — header and Settings button.
- `src/i18n/index.ts`, `src/i18n/preferenceStorage.ts` — module store pattern + `useSyncExternalStore`; error-tolerant AsyncStorage; key `antifragile.languagePreference`.
- `src/i18n/locales/es.ts`, `en.ts`, `src/i18n/__tests__/{catalogs,no-hardcoded-ui-strings}.test.ts` — typed catalogs and guards.
- `src/components/ui/{Card,PrimaryButton}.tsx`, `src/theme/tokens.ts` (`MIN_TOUCH_TARGET`, `typography`, `spacing`, `colors`).
- `src/lib/clock.ts` — `Clock`, `systemClock`, `createFixedClock`.
- `src/__tests__/{navigation,settings-language,startup-database}.test.tsx`, `jest.setup.ts` — `renderRouter('./app')`, AsyncStorage mock, `beforeEach` that clears AsyncStorage.
- `node_modules/expo-router/build/views/Protected.d.ts` — `Protected` with `guard` and `redirectTo`.
- `DESIGN.md` ("Onboarding + disclaimer" screen, accessibility), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/risks-and-open-questions.md`, `docs/technical-discovery.md`, `docs/domain-model.md`, `CONTEXT.md`, `docs/build-brief.md`. Stitch mockups: there is no onboarding screen (not applicable).

### Existing Patterns To Follow

- Preference persistence: `*Storage.ts` module with functions that never throw + store in `index.ts` with `useSyncExternalStore`, without a Provider.
- Screen tests with `await renderRouter('./app', { initialUrl })`, `await fireEvent.press`, `AsyncStorage.clear()` and `i18n.changeLanguage('es')` in `beforeEach`.
- All text via `t()`; styles from `@/theme`; weight in the font family.

### Current Gaps

- The existing tests (`navigation`, `settings-language`, `startup-database` if it renders tabs) clear AsyncStorage: after this feature they would land on the onboarding. They must seed the acceptance in `beforeEach` with `saveDisclaimerAcceptance(0)`.
- There is no React `Clock` context: `systemClock` is passed from the screen and tests spy on `systemClock.now`.

## Technical Approach

1. **`src/onboarding/disclaimerStorage.ts`** (no React): `DISCLAIMER_ACCEPTANCE_KEY`, `DISCLAIMER_VERSION = 1`, type `DisclaimerAcceptance = { version: number; acceptedAt: number }`, `parseDisclaimerAcceptance(raw: string | null): DisclaimerAcceptance | null` (pure), `isAcceptanceCurrent(a)`, `loadDisclaimerAcceptance()` (never throws → `null`), `saveDisclaimerAcceptance(acceptedAt: number): Promise<boolean>` (writes the current version; never throws).
2. **`src/onboarding/index.ts`**: store `accepted: boolean`; `restoreDisclaimerAcceptance()` (reads and sets, always overwrites the state: tests remount); `acceptDisclaimer(clock: Clock)` (sets `true`, notifies and saves `clock.now().getTime()`; warn in `__DEV__` if it fails); hook `useDisclaimerAccepted()`.
3. **`src/components/DisclaimerContent.tsx`**: four `Card`s (does, doesNot, data, crisis) with a title `accessibilityRole="header"` and body; shared by onboarding and disclaimer. `data` has two paragraphs (`body`, `loss`).
4. **`app/onboarding.tsx`** (thin): `SafeAreaView` (`react-native-safe-area-context`), `ScrollView` with title (`headline-lg`, role header), intro, `LanguageSelector`, `DisclaimerContent`; fixed footer outside the scroll with a `PrimaryButton` (`testID="onboarding-accept"`, `accessibilityHint`) that calls `acceptDisclaimer(systemClock)`. Header hidden.
5. **`app/disclaimer.tsx`**: `ScrollView` with `DisclaimerContent`; Stack title `t('disclaimer.screenTitle')`.
6. **`app/settings.tsx`**: add below the selector a `SettingsLinkRow` row (`accessibilityRole="link"`, height ≥ 44, only the label `t('settings.disclaimerLink')` inside a `Card`, no icon) → `router.push('/disclaimer')`.
7. **`app/_layout.tsx`**: `disclaimerLoaded` in the gate; `Stack.Protected` per Decisions; `onboarding` with `headerShown: false`.
8. **Catalogs** `es.ts`/`en.ts`: keys `onboarding.{title,intro,accept,acceptHint}`, `disclaimer.{screenTitle,does.{title,body},doesNot.{title,body},data.{title,body,loss},crisis.{title,body}}`, `settings.disclaimerLink`.

### Text (source; minor wording changes allowed, not content changes)

| Key | ES | EN |
| --- | --- | --- |
| onboarding.title | Antes de empezar | Before you start |
| onboarding.intro | AntifragileAI te ayuda a pensar tus decisiones. Léelo una vez. | AntifragileAI helps you think through your decisions. Read this once. |
| disclaimer.does | Qué hace — Estructura tus Dilemas con las heurísticas de Taleb: distingue decisiones reversibles (Canicas) de irreversibles (Ventanas), te pide acotar la pérdida máxima y revisa tus Decisiones a ciegas para medir tu calibración. La clasificación la hacen reglas fijas, no la IA. La decisión siempre es tuya. | What it does — Structures your Dilemmas with Taleb's heuristics: separates reversible decisions (Canicas) from irreversible ones (Ventanas), asks you to cap your maximum loss and reviews your Decisions blind to measure your calibration. Fixed rules do the classification, not the AI. The decision is always yours. |
| disclaimer.doesNot | Qué no hace — No da consejo médico, legal, financiero ni de inversión, y no sustituye a un profesional. No te dice qué elegir ni calcula probabilidades de éxito o de ruina. | What it doesn't do — It gives no medical, legal, financial or investment advice and does not replace a professional. It does not tell you what to choose or calculate odds of success or ruin. |
| disclaimer.data.body | Tus datos — No hay cuentas: tus Dilemas y Decisiones se guardan solo en este dispositivo. Para analizarlo, el texto de un Dilema viaja cifrado a nuestro servidor intermedio, que lo envía a un proveedor de IA (Anthropic) y te devuelve el resultado. Ese servidor no guarda ni registra el texto. | Your data — There are no accounts: your Dilemmas and Decisions are stored only on this device. To analyse a Dilemma, its text travels encrypted to our intermediary server, which sends it to an AI provider (Anthropic) and returns the result. That server does not store or log the text. |
| disclaimer.data.loss | No hay copia en la nube: si pierdes el móvil o desinstalas la app, perderás tu historial. | There is no cloud copy: if you lose your phone or uninstall the app, your history is gone. |
| disclaimer.crisis | Si estás en crisis — AntifragileAI no es un servicio de emergencias. Si piensas en hacerte daño o alguien corre peligro, llama ahora a tu número local de emergencias (por ejemplo, 112 en España y la UE). | If you are in crisis — AntifragileAI is not an emergency service. If you are thinking of harming yourself or someone is in danger, call your local emergency number now (for example, 911 in the US or 999 in the UK). |
| onboarding.accept / acceptHint | Entiendo y acepto / Guarda tu aceptación y abre la app | I understand and accept / Saves your acceptance and opens the app |
| disclaimer.screenTitle, settings.disclaimerLink | Aviso y privacidad | Notice and privacy |

("Title — body" denotes separate `title` and `body` keys.) No string contains percentages or probabilities.

## Expected File Changes

- `src/onboarding/disclaimerStorage.ts`, `src/onboarding/index.ts` — create.
- `src/components/DisclaimerContent.tsx`, `src/components/SettingsLinkRow.tsx` — create.
- `app/onboarding.tsx`, `app/disclaimer.tsx` — create (thin routes).
- `app/_layout.tsx`, `app/settings.tsx` — modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — modify.
- `src/onboarding/__tests__/disclaimerStorage.test.ts`, `src/onboarding/__tests__/disclaimer-copy.test.ts`, `src/__tests__/onboarding.test.tsx` — create.
- `src/__tests__/navigation.test.tsx`, `src/__tests__/settings-language.test.tsx`, `src/__tests__/startup-database.test.tsx` — modify only to seed the acceptance in `beforeEach` (without changing their assertions).
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/risks-and-open-questions.md`, `feature_list.json`, `PROGRESS.md` — update.
- No new dependencies (`react-native-safe-area-context` already installed).

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding tokens); there is no onboarding mockup.
- `background` background; `Card` cards; title `headline-lg` `on-surface`; section titles `headline-sm` `on-surface`; body `body-lg` `on-surface-variant`; margin 16, spacing 12–16; primary button anchored at the bottom with `md` padding over `surface-container-low` + top hairline.
- **No coral or `error`** (the crisis section is calm and neutral, `CONSTRAINTS.md`); no chips, icons, percentages or gamification.
- Accessibility: title and sections with `accessibilityRole="header"`; reading order title → intro → language → sections → button; button and Settings row ≥ 44 pt; text without fixed heights (font scale 1.3 without clipping: the content scrolls and the button stays visible); labels in ES/EN via `t()`.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/onboarding/`, routes `onboarding`/`disclaimer`, `Stack.Protected` in the root layout, extended splash gate, AsyncStorage key inventory.
- `CONSTRAINTS.md`: update — (1) add `antifragile.disclaimerAcceptance` to the documented keys; (2) **MUST** bump `DISCLAIMER_VERSION` on content changes to `disclaimer.*` (and update the test fingerprint); (3) **MUST** declare every new app route inside the `Stack.Protected guard={accepted}` (except `onboarding`).
- `AGENTS.md`: not needed — the agent workflow does not change.
- `docs/risks-and-open-questions.md`: update — Decided (versioned acceptance in AsyncStorage) and risk of legal review of the text.

## Implementation Plan

1. Storage + store + unit tests.
2. ES/EN catalogs and copy test (fingerprint + no percentages).
3. `DisclaimerContent`, `SettingsLinkRow`, routes `onboarding` and `disclaimer`, row in Settings.
4. `Stack.Protected` and gate in `app/_layout.tsx`; seed acceptance in existing suites.
5. Integration test `onboarding.test.tsx`; `./init.sh`; negatives; emulator; docs and evidence.

## Implementation Tasks

- [ ] `disclaimerStorage.ts` with pure parse, error-tolerant load/save.
- [ ] `src/onboarding/index.ts` (store, `restoreDisclaimerAcceptance`, `acceptDisclaimer(clock)`, `useDisclaimerAccepted`).
- [ ] ES/EN catalog keys per the table.
- [ ] `DisclaimerContent`, `SettingsLinkRow`, `app/onboarding.tsx`, `app/disclaimer.tsx`, row in `app/settings.tsx`.
- [ ] `app/_layout.tsx`: gate + `Stack.Protected` (or documented contingency).
- [ ] Seed acceptance in `beforeEach` of the existing suites that render tabs.
- [ ] New tests and negatives; docs; evidence.

## Verification Plan

- `./init.sh` → exit 0; the 155 previous tests stay green plus the new ones.
- `disclaimerStorage.test.ts`: `null`/`"true"`/`"{roto"`/`{version:0}`/`{version:"1"}`/`{acceptedAt}` without version → not accepted; `{version:1}` and `{version:2}` → accepted; `getItem` throws → `null`; `saveDisclaimerAcceptance(t)` writes `{"version":1,"acceptedAt":t}`; `setItem` throws → `false`.
- `disclaimer-copy.test.ts`: sha256 of `JSON.stringify({es: es.disclaimer, en: en.disclaimer})` equal to the fingerprint pinned for `DISCLAIMER_VERSION` (failure message: "bump DISCLAIMER_VERSION or update the fingerprint if the change is not material"); no string in `onboarding.*`/`disclaimer.*` matches `/\d\s*%|%\s*\d/`.
- `onboarding.test.tsx` (renderRouter): scenarios 1–8, with negative assertions `queryByRole('button', { name: /, tab,/ })` null in 1, 2 and 5, and `queryByText('Antes de empezar')` null in 4 and 7; clock with `jest.spyOn(systemClock, 'now')`.
- Manual negatives (revert after observing): (a) in `app/_layout.tsx` set `guard={true}` on the protected group → scenarios 1/2 fail; (b) change one word of `es.disclaimer.doesNot.body` → the fingerprint fails; (c) add "90%" to `en.onboarding.intro` → the percentages rule fails.
- Android emulator + Expo Go (`npx expo start --android`): `adb shell pm clear host.exp.exponent` (clears AsyncStorage) → onboarding in ES; Android back does not lead to the tabs; switch to English on the onboarding; accept → tabs; force-stop and reopen → tabs directly; Settings → Notice and privacy; `font_scale 1.3` on the onboarding with the button visible; with app-locale en-US after another `pm clear` → onboarding in English. iOS not verifiable (no macOS).
- Persistent E2E: there is no harness; `renderRouter` covers the guard and the flow.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), result of the three negatives.
- Screenshots in `docs/evidence/onboarding-disclaimer/`: `onboarding-es`, `onboarding-en`, `onboarding-font-scale-1.3-es`, `tabs-after-accept`, `relaunch-no-onboarding`, `aviso-es` (`-android.png`).
- Value of `antifragile.disclaimerAcceptance` observed in the test (scenario 3).
- Record in `feature_list.json → onboarding-disclaimer.evidence` and session in `PROGRESS.md`.

## Validator Checklist

- [ ] Without a current acceptance no route shows the tabs, Settings or Disclaimer (negative tests present and green).
- [ ] Key `antifragile.disclaimerAcceptance`, `version` + `acceptedAt` from `Clock`; `src/db/` not touched.
- [ ] ES/EN text covers: what it does, no medical/legal/financial/investment advice, no probabilities, proxy without persistence, local-first without backup, crisis note; no coral.
- [ ] Disclaimer re-accessible from Settings without the accept button.
- [ ] Text fingerprint tied to `DISCLAIMER_VERSION`; i18n and color guards green.
- [ ] No crisis detection, LLM calls or analytics.
- [ ] Docs, `feature_list.json`, `PROGRESS.md` and screenshots updated.

## Risks

- **Text pending legal/user review** (non-blocking): claims about the proxy (encryption in transit, no logging) anticipate `llm-proxy-extraction`; mentioning Anthropic and its retention/use for training is unverified (research task); example emergency numbers; GDPR/App Store may require a linked privacy policy. If the content changes, bump `DISCLAIMER_VERSION`.
- `Stack.Protected` with a protected `unstable_settings.anchor = '(tabs)'`: redirect behavior to be verified in tests and on the emulator (contingency defined).
- The acceptance can be deleted with "clear Expo Go data"/uninstall: it is asked again (acceptable).
