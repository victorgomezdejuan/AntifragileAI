# Feature Implementation Spec: La interfaz cambia entre español e inglés

## Source Feature

- `id`: i18n-es-en
- `area`: platform
- `depends_on`: [`bootstrap-expo-app`] (accepted 2026-11-09)
- `status`: not_started (al planificar, 2026-11-20)
- `source`: `feature_list.json`

## Goal

Externalizar **todo** el texto de UI a catálogos tipados ES y EN servidos con i18next, de forma que la regla de `AGENTS.md` "todo texto de UI va por i18n en ES y EN" sea cierta y quede vigilada por tests. El usuario elige idioma en una pantalla mínima de **Ajustes** y toda la UI (pestañas, headers, placeholders, Ajustes) cambia al momento, sin reiniciar. Por defecto se usa el idioma del sistema; la elección se recuerda entre arranques.

Migra los literales actuales de `src/navigation/tabs.ts` (títulos de pestaña) y `src/navigation/placeholderCopy.ts` ("PRÓXIMAMENTE", prosa, "Plantear un Dilema"), que se elimina.

## Decisiones

- **Librerías**: `i18next` + `react-i18next` (sugerido en `docs/technical-discovery.md`; JS puro, funciona en Expo Go) y `expo-localization` para leer los idiomas del sistema.
- **Idioma por defecto**: se recorre la lista ordenada de idiomas preferidos del sistema (`getLocales()`) y se toma el **primero que sea `es` o `en`** (por `languageCode`, ignorando región: `es-MX` → `es`). Si ninguno lo es → **`en`**. Motivo: un usuario con `ca-ES, es-ES` o `fr-FR, en-GB` recibe el idioma que ha declarado entender; si no declaró ninguno, el inglés es la lengua franca más probable para un hablante de un tercer idioma. `fallbackLng` de i18next = `en` por coherencia (en la práctica nunca se usa: los catálogos tienen las mismas claves).
- **Preferencia**: `'system' | 'es' | 'en'`. El selector ofrece tres opciones ("Idioma del sistema", "Español", "English") para que elegir idioma no sea una puerta de una vía. Los nombres de idioma se muestran como endónimos (iguales en ambos catálogos).
- **Ubicación del selector**: nueva ruta Stack `app/ajustes.tsx` (pantalla "Ajustes"/"Settings") abierta desde un botón de texto a la derecha del header de las pestañas. Motivo: `DESIGN.md` fija 4 pestañas (no cabe una quinta); un selector dentro de un placeholder desaparecería cuando la pestaña tenga contenido real; `delete-all-data` y `onboarding-disclaimer` necesitarán una pantalla de ajustes y reutilizarán esta. Botón de texto y no icono: los iconos siguen siendo pregunta abierta de diseño (ver `tabBarIcon: null`).
- **Persistencia**: `@react-native-async-storage/async-storage` con una única clave `antifragile.languagePreference` (valores `es`/`en`; ausente o inválida = `system`). Motivo: SQLite llega con `local-db-schema` y adelantar `expo-sqlite` aquí invadiría su alcance (esquema, migraciones). AsyncStorage está en Expo Go, trae mock oficial de Jest y es un almacén separado del fichero SQLite, así que no hay conflicto. La preferencia es configuración de UI, no entidad de dominio. Si más adelante se quiere en SQLite, se migra leyendo esta clave (ver riesgos).
- **Arranque sin parpadeo**: i18next se inicializa síncrono con el idioma del sistema; `app/_layout.tsx` además espera a leer la preferencia guardada (junto a las fuentes) antes de ocultar el splash. Si la lectura falla, sigue con el idioma del sistema.

## Non-Goals

- Traducir texto introducido por el usuario o prompts del LLM (`llm-proxy-extraction`).
- Formateo de fechas/números por idioma (no hay fechas en UI todavía).
- Seguir en caliente un cambio de idioma del sistema con la app abierta: se reevalúa al arrancar.
- Resto de Ajustes (borrado de datos, disclaimer, etc.), onboarding y SQLite.
- Iconos de pestaña y el truncado de "Calibración" con escala de fuente 1.3 (ver Verification Plan: solo se observa y registra).
- Tests E2E en dispositivo (Maestro): no hay harness E2E en el repo; se cubre con tests de integración `renderRouter` + prueba manual.

## Job Story

Cuando uso AntifragileAI y prefiero leerla en inglés (o en español),
quiero elegir el idioma en Ajustes y que la app cambie al instante y lo recuerde,
para pensar mis dilemas en el idioma en que razono mejor.

## Users And Permissions

- Usuario final: elige Sistema/ES/EN. Sin cuenta ni permisos; la preferencia vive solo en el dispositivo.

## Acceptance Scenarios

### Scenario 1: Idioma del sistema por defecto
Given no hay preferencia guardada y el sistema está en `es-ES`
When arranca la app
Then las pestañas son Intake, Activas, Revisión, Calibración, el chip dice "PRÓXIMAMENTE" y el botón de Intake "Plantear un Dilema".
Given el sistema en `en-US` → pestañas Intake, Active, Review, Calibration; chip "COMING SOON"; botón "Raise a Dilemma".

### Scenario 2: Fallback
Given el sistema con locales `['fr-FR']` (o lista vacía, o `languageCode` nulo) → la UI está en inglés.
Given `['ca-ES', 'es-ES']` → español. Given `['de-DE', 'en-GB', 'es-ES']` → inglés.

### Scenario 3: Cambio sin reiniciar
Given la app en español en la pestaña Intake
When pulso "Ajustes" en el header y elijo "English"
Then el header de Ajustes pasa a "Settings" y la opción "English" queda marcada (accesibilidad `radio` con `checked`, y marca visual no solo por color)
And al volver, la barra muestra Intake, Active, Review, Calibration y la tarjeta "COMING SOON", sin recargar la app.

### Scenario 4: Persistencia
Given elegí "English"
When se cierra y reabre la app (en test: nuevo `renderRouter` con AsyncStorage conteniendo `en` y sistema `es-ES`)
Then la primera pantalla visible ya está en inglés.
Given elijo "Idioma del sistema" → se borra la clave y la UI vuelve al idioma del sistema.

### Scenario 5: Almacenamiento corrupto o fallido
Given la clave contiene `"fr"` o AsyncStorage lanza error al leer
When arranca la app
Then la preferencia efectiva es `system`, la app arranca y no se muestra error. Si falla la escritura, el idioma cambia igualmente en la sesión.

### Scenario 6: Catálogos y guardas
When se ejecuta `npm test`
Then un test compara las claves aplanadas de ES y EN (idénticas, ninguna vacía, mismos placeholders `{{x}}` por clave)
And otro test falla con `archivo:línea` si aparece texto de UI literal en `app/` o `src/` fuera de `src/i18n/`
And `npm run typecheck` falla si se usa una clave inexistente en `t(...)`.

## Repository Research

### Files Inspected
- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md`, `docs/technical-discovery.md`, `docs/domain-model.md` (regla "Cambio de idioma"), `docs/specs/design-theme-tokens.md`.
- `src/navigation/tabs.ts`, `src/navigation/placeholderCopy.ts` — literales a migrar.
- `app/_layout.tsx` (splash + `useFonts`), `app/(tabs)/_layout.tsx` (títulos, estilos de header), `app/(tabs)/*.tsx`, `src/components/PlaceholderScreen.tsx`, `src/components/ui/*`.
- `src/__tests__/navigation.test.tsx` — asserts con literales ES; `src/theme/__tests__/no-hardcoded-colors.test.ts` — patrón de guarda por escaneo a imitar.
- `package.json` (Jest preset `jest-expo`, sin `setupFiles`; no hay deps i18n/AsyncStorage/localization), `tsconfig.json`, `eslint.config.js`, `app.json`.

### Existing Patterns To Follow
- `app/` solo rutas finas; código y tests en `src/` con alias `@/`.
- Estilos solo de `@/theme`; sin literales de color; peso en la familia, sin `fontWeight`.
- `await renderRouter(...)` y `await fireEvent.*` (RNTL v14).
- Guardas como tests Jest que escanean `app/` y `src/` y reportan `archivo:línea`.
- Deps con `npx expo install`.

### Current Gaps
- Sin pantalla de ajustes, sin almacenamiento clave-valor, sin setup de Jest.
- Las etiquetas accesibles de pestaña ("…, tab, 1 of 4") las genera React Navigation en inglés; no son texto nuestro y quedan fuera.

## Technical Approach

- `src/i18n/locales/es.ts`: objeto `as const` anidado por área (`tabs.{index,activas,revision,calibracion}`, `placeholder.{comingSoon,body,intakePrimaryAction}`, `settings.{open,title,languageSection,languageSystem,languageEs,languageEn}`). ES es el catálogo fuente; `src/i18n/locales/en.ts` se tipa como `Catalog` (misma forma, hojas `string`) para que falte/sobre una clave falle en typecheck.
- `src/i18n/language.ts` (TS puro, sin React/Expo): tipos `SupportedLanguage`, `LanguagePreference`; `resolveSystemLanguage(locales: { languageCode: string | null }[])`; `resolveLanguage(pref, locales)`; `isLanguagePreference(value)`.
- `src/i18n/preferenceStorage.ts`: `loadLanguagePreference()` / `saveLanguagePreference(pref)` sobre AsyncStorage (`system` = `removeItem`); capturan errores y devuelven `system`.
- `src/i18n/index.ts`: instancia i18next con `initReactI18next`, recursos inline, init síncrono (`initAsync: false` o equivalente en la versión instalada), `lng` = `resolveSystemLanguage(getLocales())`, `fallbackLng: 'en'`, `interpolation.escapeValue: false`. Exporta `i18n`, `applyLanguagePreference(pref)` (cambia idioma y persiste) y un hook `useLanguagePreference()` que expone la preferencia actual y el setter (estado en un contexto o módulo pequeño; la implementación elige, documentándolo).
- `src/i18n/i18next.d.ts`: `CustomTypeOptions` con `resources: { translation: typeof es }` para claves tipadas.
- `src/navigation/tabs.ts`: conserva `TAB_ORDER`; sustituye `TAB_TITLES` por `TAB_TITLE_KEYS` (ruta → clave i18n). Eliminar `placeholderCopy.ts`.
- `app/(tabs)/_layout.tsx`: `useTranslation()`; `title: t(TAB_TITLE_KEYS[route])`; `headerRight` = `SettingsHeaderButton` (`src/components/SettingsHeaderButton.tsx`, `Pressable` + `Text` `labelLg` `onSurface`, `accessibilityRole="button"`, etiqueta `t('settings.open')`, `router.push('/ajustes')`, área táctil ≥ 44).
- Estilos de header compartidos: extraer los de `(tabs)/_layout.tsx` a `src/navigation/headerOptions.ts` y usarlos también en el `Stack` raíz para `ajustes`.
- `app/_layout.tsx`: importar `@/i18n` (side-effect), cargar preferencia en paralelo a fuentes, `ready = fontsReady && prefsLoaded`; `<Stack.Screen name="ajustes" options={{ title: t('settings.title') }} />` (con `useTranslation` para que el título cambie en caliente).
- `app/ajustes.tsx`: fina, renderiza `LanguageSelector` (`src/components/LanguageSelector.tsx`): `Card` con encabezado de sección y tres filas `Pressable` `accessibilityRole="radio"` + `accessibilityState={{ checked }}`, con indicador circular relleno dibujado con `View` (forma, no solo color: `DESIGN.md`). Colores/tipografía de `@/theme`.
- `PlaceholderScreen` y pantallas de pestaña usan `useTranslation()`.
- Guarda `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` (mismo esqueleto que la de colores; escanea `app/` y `src/` `.tsx?` excepto `__tests__/` y `src/i18n/`): marca (a) texto JSX entre etiquetas con alguna letra (`/>[^<>{}]*\p{L}[^<>{}]*</u`) y (b) literales de cadena con letras asignados a props/opciones de UI: `title`, `label`, `headerTitle`, `tabBarLabel`, `accessibilityLabel`, `accessibilityHint`, `placeholder` (`/\b(title|label|...)\s*[:=]\s*\{?\s*['"`][^'"`]*\p{L}/u`). Es heurística: documentar sus límites en el propio test. Debe incluir un caso negativo verificado a mano (ver Verification Plan).
- Jest: `jest.setup.ts` en la raíz (añadir `"setupFiles"` al bloque `jest` de `package.json`) con el mock oficial de AsyncStorage y `jest.mock('expo-localization', ...)` devolviendo `es-ES` por defecto (sobrescribible por test). Tests de pantalla: `beforeEach` limpia AsyncStorage y fija `i18n.changeLanguage('es')`.

## Expected File Changes

- `package.json`, `package-lock.json` — modify; deps `i18next`, `react-i18next`, `expo-localization`, `@react-native-async-storage/async-storage` (todas con `npx expo install`); `jest.setupFiles`.
- `app.json` — modify solo si `expo install` añade el plugin de `expo-localization`.
- `jest.setup.ts` — create.
- `src/i18n/{index.ts,language.ts,preferenceStorage.ts,i18next.d.ts}`, `src/i18n/locales/{es.ts,en.ts}` — create.
- `src/i18n/__tests__/{catalogs.test.ts,language.test.ts,preferenceStorage.test.ts,no-hardcoded-ui-strings.test.ts}` — create.
- `src/components/{LanguageSelector.tsx,SettingsHeaderButton.tsx}`, `src/navigation/headerOptions.ts`, `app/ajustes.tsx` — create.
- `src/navigation/tabs.ts`, `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/{index,activas,revision,calibracion}.tsx`, `src/components/PlaceholderScreen.tsx` — modify.
- `src/navigation/placeholderCopy.ts` — delete.
- `src/__tests__/navigation.test.tsx` — modify (sin import de `placeholderCopy`; ES por defecto y un caso EN).
- `src/__tests__/settings-language.test.tsx` — create (escenarios 3–5).

## Visual Design Impact

- UI involved: sí. Fuente: `DESIGN.md` (tokens vinculantes). No hay mockup de Ajustes; no hace falta artefacto nuevo: lista simple en `Card`, `bodyLg`/`labelLg`, margen 16, filas ≥ 44 de alto, seleccionado con indicador relleno `primary` + borde, no seleccionado `outlineVariant`.
- Estados: Ajustes con cada una de las 3 opciones marcada; pestañas y placeholders en ES y EN; header con botón Ajustes/Settings.
- No usar coral. Soportar escala de fuente (sin `allowFontScaling={false}`).

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — añadir `src/i18n/` (catálogos, resolución de idioma, persistencia AsyncStorage), ruta `app/ajustes.tsx`, `headerOptions.ts`, `jest.setup.ts`; quitar `placeholderCopy.ts` y el "pendiente de migrar a i18n".
- `CONSTRAINTS.md`: update — MUST: todo texto de UI vía `t()` con clave en `es.ts` y `en.ts` (vigilado por `catalogs.test.ts` y `no-hardcoded-ui-strings.test.ts`); MUST NOT traducir texto del usuario; preferencias de UI en AsyncStorage solo con claves prefijadas `antifragile.` y documentadas (las debe borrar `delete-all-data`).
- `AGENTS.md`: not needed — la regla i18n ya existe; el flujo no cambia.
- `docs/risks-and-open-questions.md`: update — fallback `en` decidido; AsyncStorage como almacén de preferencias fuera de SQLite.

## Implementation Plan

1. Instalar deps con `npx expo install`; crear `jest.setup.ts` y registrar `setupFiles`.
2. Crear `language.ts` + tests (TDD), catálogos + test de claves, `preferenceStorage.ts` + tests.
3. Crear `src/i18n/index.ts` y la augmentación de tipos.
4. Migrar pestañas, placeholders y layouts a `t()`; borrar `placeholderCopy.ts`; extraer `headerOptions.ts`.
5. Crear `SettingsHeaderButton`, `LanguageSelector`, `app/ajustes.tsx`; gatear el splash con la preferencia.
6. Escribir la guarda de literales y comprobar el caso negativo.
7. Actualizar tests de navegación y añadir `settings-language.test.tsx`.
8. `./init.sh`, prueba manual en emulador, docs, `feature_list.json`, `PROGRESS.md`.

## Implementation Tasks

- [ ] `npx expo install i18next react-i18next expo-localization @react-native-async-storage/async-storage`
- [ ] `jest.setup.ts` con mocks de AsyncStorage y `expo-localization`
- [ ] `language.ts` + `language.test.ts` (casos del Escenario 2 y prioridad de preferencia)
- [ ] `locales/es.ts`, `locales/en.ts` + `catalogs.test.ts`
- [ ] `preferenceStorage.ts` + test (roundtrip, `system` borra, valor inválido, error de lectura/escritura)
- [ ] `src/i18n/index.ts`, `i18next.d.ts`
- [ ] Migración de `tabs.ts`, layouts, pantallas, `PlaceholderScreen`; borrar `placeholderCopy.ts`
- [ ] `headerOptions.ts`, `SettingsHeaderButton`, `LanguageSelector`, `app/ajustes.tsx`
- [ ] `no-hardcoded-ui-strings.test.ts` + negativa manual
- [ ] `navigation.test.tsx` actualizado + `settings-language.test.tsx`
- [ ] Docs duraderas, `feature_list.json` (evidencia), `PROGRESS.md`

## Verification Plan

- `./init.sh` → exit 0 (typecheck, lint `--max-warnings=0`, todos los tests). No arranca procesos largos.
- Negativas (revertir después): (1) borrar una clave de `en.ts` → falla `catalogs.test.ts` nombrando la clave (y typecheck); (2) poner `<Text>Hola</Text>` en `PlaceholderScreen.tsx` → falla la guarda con `archivo:línea`; (3) `title: 'Activas'` en `(tabs)/_layout.tsx` → falla la guarda; (4) `t('tabs.noExiste')` → `npm run typecheck` falla.
- `npx expo-doctor` — sin checks nuevos fallidos respecto al 19/20 conocido.
- Manual (emulador Android + Expo Go, `npx expo start`): sistema en español → 4 pestañas en ES; Ajustes → English → las 4 pestañas, headers, chip y botón en EN sin recargar; cerrar Expo Go y reabrir → sigue EN; Idioma del sistema → vuelve a ES; cambiar el sistema a inglés con preferencia `system` y reabrir → EN; sistema en francés → EN. Observar con `font_scale` 1.3 "Calibración"/"Calibration" y registrar (no se corrige aquí).
- E2E: sin harness persistente; cubierto por `renderRouter` + manual (ver Non-Goals).

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultado de las 4 negativas, `expo-doctor`.
- Capturas en `docs/evidence/i18n-es-en/`: Intake ES, Intake EN, Ajustes con English marcado, Calibración EN; nota del truncado a 1.3.
- Registro en `feature_list.json` → `i18n-es-en.evidence` y sesión en `PROGRESS.md`.

## Validator Checklist

- [ ] No quedan literales de UI fuera de `src/i18n/` (grep + guarda) y `placeholderCopy.ts` no existe.
- [ ] Escenarios 1–6 cubiertos por tests que pasan; cambio de idioma sin recarga verificado en test y manual.
- [ ] Fallback `en` y resolución por lista de locales implementados como se especifica.
- [ ] Persistencia solo en AsyncStorage con la clave documentada; sin `expo-sqlite`.
- [ ] Estilos solo desde `@/theme`; sin coral; selector accesible (`radio` + `checked`) y no solo por color.
- [ ] Deps instaladas con `npx expo install`; `ARCHITECTURE.md`, `CONSTRAINTS.md`, riesgos actualizados.
- [ ] Evidencia en `feature_list.json` y `PROGRESS.md`; sin trabajo de otras features (onboarding, borrado, SQLite).
