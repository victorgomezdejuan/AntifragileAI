# Feature Implementation Spec: El primer arranque muestra onboarding con disclaimer

## Source Feature

- `id`: onboarding-disclaimer
- `area`: onboarding
- `depends_on`: [`design-theme-tokens`, `i18n-es-en`, `local-db-schema`] (todas `accepted`, HEAD 851e5c9)
- `status`: not_started (al planificar, 2026-11-23)
- `source`: `feature_list.json` (nota: "Informar de que el texto del Dilema viaja al LLM vía proxy sin persistirse")

## Goal

En el primer arranque, tras el splash (fuentes, idioma, base local), el usuario ve una pantalla breve que explica qué hace y qué no hace AntifragileAI (sin consejo médico, legal, financiero ni de inversión), cómo se tratan sus datos (local, sin cuenta, el texto del Dilema pasa por el proxy al LLM sin guardarse, riesgo de pérdida sin backup) y qué hacer ante una crisis. Debe pulsar "Entiendo y acepto" para llegar a las pestañas; la aceptación se guarda con versión y fecha y no vuelve a pedirse salvo que cambie la versión del texto. El texto sigue disponible en modo lectura desde Ajustes.

## Decisiones

- **Dónde vive la aceptación: AsyncStorage**, clave `antifragile.disclaimerAcceptance`, valor JSON `{"version": <entero >= 1>, "acceptedAt": <epoch ms>}`. Motivo: es estado de UI/consentimiento, no entidad de dominio (`CONSTRAINTS.md`: entidades en SQLite, preferencias en AsyncStorage con prefijo `antifragile.`); no requiere migración v2 del esquema ni acopla el gate al fichero SQLite; `delete-all-data` ya debe borrar todas las claves `antifragile.*` y la base, con lo que la app vuelve al primer arranque y se re-pide la aceptación (comportamiento deseado).
- **Versionado**: `DISCLAIMER_VERSION = 1` en `src/onboarding/disclaimerStorage.ts`. Aceptado sii el valor guardado parsea, `version` es entero y `version >= DISCLAIMER_VERSION`. Un cambio material del texto (`disclaimer.*` en los catálogos) **sube la versión** y re-pide la aceptación a todos. Lo recuerda un test de huella (sha256 del texto `disclaimer.*` ES+EN fijado junto a la versión).
- **Fallos**: valor ausente, JSON inválido, forma inválida, versión antigua o error de lectura → **no aceptado** (se muestra el onboarding; fallar hacia mostrar el aviso). Error de escritura al aceptar → el usuario entra igualmente en esta sesión (estado en memoria) y se le volverá a pedir en el siguiente arranque; `console.warn` solo en `__DEV__`, sin contenido.
- **`acceptedAt`** sale del `Clock` inyectado (`acceptDisclaimer(clock)`; la pantalla pasa `systemClock`). No se muestra en UI; existe para trazabilidad y futuras migraciones.
- **Routing: `Stack.Protected`** de expo-router (presente en la versión instalada, `redirectTo` opcional) en `app/_layout.tsx`: `(tabs)`, `ajustes` y `aviso` dentro de `guard={accepted}` con `redirectTo="/onboarding"`; `onboarding` dentro de `guard={!accepted}` con `redirectTo="/"`. Ninguna URL (incluidos deep links `/activas`, `/ajustes`) alcanza las pestañas sin aceptar. Al aceptar, el guard cambia y la navegación pasa a `/`. Contingencia obligatoria solo si `Stack.Protected` no redirige en `renderRouter` o en el emulador: `<Redirect href="/onboarding" />` al principio de `app/(tabs)/_layout.tsx`, `app/ajustes.tsx` y `app/aviso.tsx` cuando no hay aceptación (y `router.replace('/')` tras aceptar); registrar el motivo en `PROGRESS.md`.
- **Splash**: `RootLayout` añade `restoreDisclaimerAcceptance()` (nunca lanza) en paralelo a fuentes, idioma y base; `ready` espera también a que termine. `StartupErrorScreen` (fallo de base) sigue teniendo prioridad sobre el onboarding.
- **Idioma en el onboarding**: la pantalla incluye el `LanguageSelector` existente (`DESIGN.md`: "qué hace y qué no hace la app; idioma"), porque Ajustes no es accesible antes de aceptar.
- **Sin botón "Rechazar"**: no aceptar = no entrar (back de Android sale de la app al ser la única ruta). Un único botón primario.
- **Reaccesible**: nueva fila "Aviso y privacidad" en Ajustes → ruta `app/aviso.tsx` (Stack, header con título) con el mismo contenido y sin botón de aceptar.
- **Recursos de crisis**: el onboarding solo incluye una nota genérica (no es servicio de emergencias + número local, ej. 112/911). La lista por idioma/país es de `crisis-signal-interruption`; esta feature no la define.

## Non-Goals

- Detección de crisis, pantalla de crisis o lista de recursos por país (`crisis-signal-interruption`).
- Llamadas al LLM/proxy, consentimiento de analítica (`beta-anonymous-events`), borrado de datos (`delete-all-data`).
- Migraciones SQLite: no se toca `src/db/`.
- Mostrar `acceptedAt`, historial de versiones o un flujo multi-paso/carrusel.
- Iconos, logotipo o ilustraciones (pregunta abierta de diseño).
- E2E en dispositivo (no hay harness E2E; ver Verification Plan).

## Job Story

Cuando abro AntifragileAI por primera vez,
quiero entender en un minuto qué hace, qué no hace y adónde van mis datos,
para decidir con conocimiento si confío en ella mis dilemas.

## Users And Permissions

- Usuario final único, sin cuenta. Debe aceptar para usar la app. La aceptación vive solo en el dispositivo.

## Acceptance Scenarios

### Scenario 1: Primer arranque bloquea hasta aceptar
Given AsyncStorage vacío y sistema `es-ES`
When arranca la app (URL inicial `/`)
Then la ruta es `/onboarding`, se ve el título "Antes de empezar", las secciones "Qué hace", "Qué no hace", "Tus datos", "Si estás en crisis", el selector de idioma y el botón "Entiendo y acepto"; **no** existe ningún botón de pestaña ("Intake, tab, 1 of 4") ni el botón "Ajustes".

### Scenario 2: Deep link sin aceptar (negativo)
Given AsyncStorage vacío
When la URL inicial es `/activas` o `/ajustes` o `/aviso`
Then se muestra el onboarding y no las pestañas ni Ajustes.

### Scenario 3: Aceptar
Given el onboarding visible y un reloj que devuelve 2026-11-23T10:00:00Z
When pulso "Entiendo y acepto"
Then veo las pestañas con Intake seleccionada y `antifragile.disclaimerAcceptance` = `{"version":1,"acceptedAt":1795428000000}`.

### Scenario 4: No vuelve a aparecer (negativo)
Given una aceptación `{version: 1}` guardada
When arranca la app
Then aparecen directamente las pestañas y no hay texto "Antes de empezar" ni botón "Entiendo y acepto".

### Scenario 5: Re-prompt por versión o dato inválido
Given guardado `{version: 0, ...}`, `"true"`, `"{roto"` o un `getItem` que lanza
When arranca la app
Then se muestra el onboarding.

### Scenario 6: Inglés
Given sistema `en-US` sin preferencia → título "Before you start", botón "I understand and accept".
Given sistema `es-ES`, en el onboarding pulso "English" → el contenido pasa a inglés sin recargar y se guarda `antifragile.languagePreference = en`.

### Scenario 7: Releer desde Ajustes
Given aceptación guardada
When pulso "Ajustes" → "Aviso y privacidad"
Then la ruta es `/aviso`, se ven las cuatro secciones y **no** hay botón "Entiendo y acepto".

### Scenario 8: Error de escritura
Given `AsyncStorage.setItem` lanza
When pulso "Entiendo y acepto"
Then entro en las pestañas en esta sesión; al re-montar la app se vuelve a mostrar el onboarding.

## Repository Research

### Files Inspected

- `app/_layout.tsx` — gate de splash (fuentes + `restoreLanguagePreference` + `initDatabase`), `Stack` con `(tabs)` y `ajustes`, `unstable_settings.anchor = '(tabs)'`.
- `app/ajustes.tsx`, `src/components/LanguageSelector.tsx` — Ajustes con un `Card`; patrón de filas accesibles ≥ 44.
- `app/(tabs)/_layout.tsx`, `src/components/SettingsHeaderButton.tsx` — header y botón Ajustes.
- `src/i18n/index.ts`, `src/i18n/preferenceStorage.ts` — patrón store de módulo + `useSyncExternalStore`; AsyncStorage tolerante a errores; clave `antifragile.languagePreference`.
- `src/i18n/locales/es.ts`, `en.ts`, `src/i18n/__tests__/{catalogs,no-hardcoded-ui-strings}.test.ts` — catálogos tipados y guardas.
- `src/components/ui/{Card,PrimaryButton}.tsx`, `src/theme/tokens.ts` (`MIN_TOUCH_TARGET`, `typography`, `spacing`, `colors`).
- `src/lib/clock.ts` — `Clock`, `systemClock`, `createFixedClock`.
- `src/__tests__/{navigation,settings-language,startup-database}.test.tsx`, `jest.setup.ts` — `renderRouter('./app')`, AsyncStorage mock, `beforeEach` que limpia AsyncStorage.
- `node_modules/expo-router/build/views/Protected.d.ts` — `Protected` con `guard` y `redirectTo`.
- `DESIGN.md` (pantalla "Onboarding + disclaimer", accesibilidad), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/risks-and-open-questions.md`, `docs/technical-discovery.md`, `docs/domain-model.md`, `CONTEXT.md`, `docs/build-brief.md`. Mockups Stitch: no hay pantalla de onboarding (no aplican).

### Existing Patterns To Follow

- Persistencia de preferencias: módulo `*Storage.ts` con funciones que nunca lanzan + store en `index.ts` con `useSyncExternalStore`, sin Provider.
- Tests de pantalla con `await renderRouter('./app', { initialUrl })`, `await fireEvent.press`, `AsyncStorage.clear()` e `i18n.changeLanguage('es')` en `beforeEach`.
- Todo texto vía `t()`; estilos de `@/theme`; peso en la familia de fuente.

### Current Gaps

- Los tests existentes (`navigation`, `settings-language`, `startup-database` si renderiza pestañas) limpian AsyncStorage: tras esta feature aterrizarían en el onboarding. Deben sembrar la aceptación en `beforeEach` con `saveDisclaimerAcceptance(0)`.
- No hay contexto React de `Clock`: se pasa `systemClock` desde la pantalla y en tests se espía `systemClock.now`.

## Technical Approach

1. **`src/onboarding/disclaimerStorage.ts`** (sin React): `DISCLAIMER_ACCEPTANCE_KEY`, `DISCLAIMER_VERSION = 1`, tipo `DisclaimerAcceptance = { version: number; acceptedAt: number }`, `parseDisclaimerAcceptance(raw: string | null): DisclaimerAcceptance | null` (pura), `isAcceptanceCurrent(a)`, `loadDisclaimerAcceptance()` (nunca lanza → `null`), `saveDisclaimerAcceptance(acceptedAt: number): Promise<boolean>` (escribe la versión actual; nunca lanza).
2. **`src/onboarding/index.ts`**: store `accepted: boolean`; `restoreDisclaimerAcceptance()` (lee y fija, siempre sobrescribe el estado: los tests re-montan); `acceptDisclaimer(clock: Clock)` (fija `true`, notifica y guarda `clock.now().getTime()`; warn en `__DEV__` si falla); hook `useDisclaimerAccepted()`.
3. **`src/components/DisclaimerContent.tsx`**: cuatro `Card` (does, doesNot, data, crisis) con título `accessibilityRole="header"` y cuerpo; compartido por onboarding y aviso. `data` tiene dos párrafos (`body`, `loss`).
4. **`app/onboarding.tsx`** (fina): `SafeAreaView` (`react-native-safe-area-context`), `ScrollView` con título (`headline-lg`, role header), intro, `LanguageSelector`, `DisclaimerContent`; pie fijo fuera del scroll con `PrimaryButton` (`testID="onboarding-accept"`, `accessibilityHint`) que llama `acceptDisclaimer(systemClock)`. Header oculto.
5. **`app/aviso.tsx`**: `ScrollView` con `DisclaimerContent`; título de Stack `t('disclaimer.screenTitle')`.
6. **`app/ajustes.tsx`**: añadir bajo el selector una fila `SettingsLinkRow` (`accessibilityRole="link"`, alto ≥ 44, solo la etiqueta `t('settings.disclaimerLink')` dentro de un `Card`, sin icono) → `router.push('/aviso')`.
7. **`app/_layout.tsx`**: `disclaimerLoaded` en el gate; `Stack.Protected` según Decisiones; `onboarding` con `headerShown: false`.
8. **Catálogos** `es.ts`/`en.ts`: claves `onboarding.{title,intro,accept,acceptHint}`, `disclaimer.{screenTitle,does.{title,body},doesNot.{title,body},data.{title,body,loss},crisis.{title,body}}`, `settings.disclaimerLink`.

### Texto (fuente; cambios menores de redacción permitidos, no de contenido)

| Clave | ES | EN |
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

("Título — cuerpo" indica claves `title` y `body` separadas.) Ninguna cadena contiene porcentajes ni probabilidades.

## Expected File Changes

- `src/onboarding/disclaimerStorage.ts`, `src/onboarding/index.ts` — create.
- `src/components/DisclaimerContent.tsx`, `src/components/SettingsLinkRow.tsx` — create.
- `app/onboarding.tsx`, `app/aviso.tsx` — create (rutas finas).
- `app/_layout.tsx`, `app/ajustes.tsx` — modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — modify.
- `src/onboarding/__tests__/disclaimerStorage.test.ts`, `src/onboarding/__tests__/disclaimer-copy.test.ts`, `src/__tests__/onboarding.test.tsx` — create.
- `src/__tests__/navigation.test.tsx`, `src/__tests__/settings-language.test.tsx`, `src/__tests__/startup-database.test.tsx` — modify solo para sembrar la aceptación en `beforeEach` (sin cambiar sus aserciones).
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/risks-and-open-questions.md`, `feature_list.json`, `PROGRESS.md` — update.
- Sin dependencias nuevas (`react-native-safe-area-context` ya instalado).

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes); no hay mockup de onboarding.
- Fondo `background`; tarjetas `Card`; título `headline-lg` `on-surface`; títulos de sección `headline-sm` `on-surface`; cuerpo `body-lg` `on-surface-variant`; margen 16, separación 12–16; botón primario anclado abajo con padding `md` sobre `surface-container-low` + hairline superior.
- **Sin coral ni `error`** (la sección de crisis es calma y neutra, `CONSTRAINTS.md`); sin chips, iconos, porcentajes ni gamificación.
- Accesibilidad: título y secciones con `accessibilityRole="header"`; orden de lectura título → intro → idioma → secciones → botón; botón y fila de Ajustes ≥ 44 pt; texto sin alturas fijas (escala de fuente 1.3 sin cortes: el contenido hace scroll y el botón sigue visible); etiquetas en ES/EN vía `t()`.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/onboarding/`, rutas `onboarding`/`aviso`, `Stack.Protected` en el layout raíz, gate de splash ampliado, inventario de claves AsyncStorage.
- `CONSTRAINTS.md`: update — (1) añadir `antifragile.disclaimerAcceptance` a las claves documentadas; (2) **MUST** subir `DISCLAIMER_VERSION` ante cambios de contenido de `disclaimer.*` (y actualizar la huella del test); (3) **MUST** declarar toda ruta nueva de la app dentro del `Stack.Protected guard={accepted}` (salvo `onboarding`).
- `AGENTS.md`: not needed — no cambia el flujo de agentes.
- `docs/risks-and-open-questions.md`: update — Decided (aceptación en AsyncStorage versionada) y riesgo de revisión legal del texto.

## Implementation Plan

1. Storage + store + tests unitarios.
2. Catálogos ES/EN y test de copia (huella + sin porcentajes).
3. `DisclaimerContent`, `SettingsLinkRow`, rutas `onboarding` y `aviso`, fila en Ajustes.
4. `Stack.Protected` y gate en `app/_layout.tsx`; sembrar aceptación en suites existentes.
5. Test de integración `onboarding.test.tsx`; `./init.sh`; negativas; emulador; docs y evidencia.

## Implementation Tasks

- [ ] `disclaimerStorage.ts` con parse puro, load/save tolerantes a errores.
- [ ] `src/onboarding/index.ts` (store, `restoreDisclaimerAcceptance`, `acceptDisclaimer(clock)`, `useDisclaimerAccepted`).
- [ ] Claves de catálogo ES/EN según la tabla.
- [ ] `DisclaimerContent`, `SettingsLinkRow`, `app/onboarding.tsx`, `app/aviso.tsx`, fila en `app/ajustes.tsx`.
- [ ] `app/_layout.tsx`: gate + `Stack.Protected` (o contingencia documentada).
- [ ] Sembrar aceptación en `beforeEach` de las suites existentes que renderizan pestañas.
- [ ] Tests nuevos y negativas; docs; evidencia.

## Verification Plan

- `./init.sh` → exit 0; los 155 tests previos siguen en verde más los nuevos.
- `disclaimerStorage.test.ts`: `null`/`"true"`/`"{roto"`/`{version:0}`/`{version:"1"}`/`{acceptedAt}` sin versión → no aceptado; `{version:1}` y `{version:2}` → aceptado; `getItem` lanza → `null`; `saveDisclaimerAcceptance(t)` escribe `{"version":1,"acceptedAt":t}`; `setItem` lanza → `false`.
- `disclaimer-copy.test.ts`: sha256 de `JSON.stringify({es: es.disclaimer, en: en.disclaimer})` igual a la huella fijada para `DISCLAIMER_VERSION` (mensaje de fallo: "sube DISCLAIMER_VERSION o actualiza la huella si el cambio no es material"); ninguna cadena de `onboarding.*`/`disclaimer.*` coincide con `/\d\s*%|%\s*\d/`.
- `onboarding.test.tsx` (renderRouter): escenarios 1–8, con aserciones negativas `queryByRole('button', { name: /, tab,/ })` nulo en 1, 2 y 5, y `queryByText('Antes de empezar')` nulo en 4 y 7; reloj con `jest.spyOn(systemClock, 'now')`.
- Negativas manuales (revertir tras observar): (a) en `app/_layout.tsx` poner `guard={true}` en el grupo protegido → escenarios 1/2 fallan; (b) cambiar una palabra de `es.disclaimer.doesNot.body` → falla la huella; (c) añadir "90%" a `en.onboarding.intro` → falla la regla de porcentajes.
- Emulador Android + Expo Go (`npx expo start --android`): `adb shell pm clear host.exp.exponent` (limpia AsyncStorage) → onboarding en ES; back de Android no lleva a pestañas; cambiar a English en el onboarding; aceptar → pestañas; force-stop y reabrir → pestañas directamente; Ajustes → Aviso y privacidad; `font_scale 1.3` en el onboarding con botón visible; con app-locale en-US tras otro `pm clear` → onboarding en inglés. iOS no verificable (sin macOS).
- E2E persistente: no existe harness; `renderRouter` cubre el guard y el flujo.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultado de las tres negativas.
- Capturas en `docs/evidence/onboarding-disclaimer/`: `onboarding-es`, `onboarding-en`, `onboarding-font-scale-1.3-es`, `tabs-after-accept`, `relaunch-no-onboarding`, `aviso-es` (`-android.png`).
- Valor de `antifragile.disclaimerAcceptance` observado en test (escenario 3).
- Registro en `feature_list.json → onboarding-disclaimer.evidence` y sesión en `PROGRESS.md`.

## Validator Checklist

- [ ] Sin aceptación vigente ninguna ruta muestra pestañas, Ajustes ni Aviso (tests negativos presentes y en verde).
- [ ] Clave `antifragile.disclaimerAcceptance`, `version` + `acceptedAt` desde `Clock`; no se toca `src/db/`.
- [ ] Texto ES/EN cubre: qué hace, no consejo médico/legal/financiero/inversión, sin probabilidades, proxy sin persistencia, local-first sin backup, nota de crisis; sin coral.
- [ ] Aviso reaccesible desde Ajustes sin botón de aceptar.
- [ ] Huella del texto ligada a `DISCLAIMER_VERSION`; guardas de i18n y colores en verde.
- [ ] Sin detección de crisis, llamadas LLM ni analítica.
- [ ] Docs, `feature_list.json`, `PROGRESS.md` y capturas actualizados.

## Riesgos

- **Texto pendiente de revisión legal/usuario** (no bloquea): afirmaciones sobre el proxy (cifrado en tránsito, no registro) anticipan `llm-proxy-extraction`; mencionar a Anthropic y su retención/uso para entrenamiento está sin verificar (research task); números de emergencia de ejemplo; RGPD/App Store pueden exigir política de privacidad enlazada. Si cambia el contenido, subir `DISCLAIMER_VERSION`.
- `Stack.Protected` con `unstable_settings.anchor = '(tabs)'` protegido: comportamiento de redirección a verificar en tests y emulador (contingencia definida).
- La aceptación es borrable con "borrar datos de Expo Go"/desinstalar: se re-pide (aceptable).
