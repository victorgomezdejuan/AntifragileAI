# Arquitectura

Estado: bootstrap + tema oscuro + i18n ES/EN + persistencia SQLite local + onboarding con aviso (features `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer`). Expo SDK 58, React Native 0.88, Expo Router, TypeScript estricto.

## Estructura

- `app/` — **solo rutas** de Expo Router (cada archivo es una pantalla o layout).
  - `app/_layout.tsx` — layout raíz (`Stack`). Importa `@/i18n` (init síncrono de i18next). Mantiene el splash (`SplashScreen.preventAutoHideAsync`) hasta que `useFonts(fontMap)` carga o falla **y** `restoreLanguagePreference()` lee la preferencia guardada (si falla, idioma del sistema) **y** `restoreDisclaimerAcceptance()` lee la aceptación del aviso (si falla, no aceptado) **y** `initDatabase()` abre y migra la base local (en paralelo; si falla oculta el splash y muestra `StartupErrorScreen`, sin reintento ni navegación, con prioridad sobre el onboarding), envuelve la navegación en `ThemeProvider` con `navigationTheme` y fija `StatusBar` clara.
  - **Gate del aviso** (`Stack.Protected` de expo-router): `(tabs)`, `ajustes` y `aviso` van dentro de `<Stack.Protected guard={accepted} redirectTo="/onboarding">`; `onboarding` dentro de `<Stack.Protected guard={!accepted} redirectTo="/">`. `accepted` sale de `useDisclaimerAccepted()`. Sin aceptación vigente ninguna URL (incluidos deep links) llega a las pestañas; al aceptar, el guard cambia y la navegación pasa a `/`.
  - `app/onboarding.tsx` — primer arranque (sin header): título, intro, `LanguageSelector`, `DisclaimerContent` y botón fijo "Entiendo y acepto" que llama `acceptDisclaimer(systemClock)`. Sin botón de rechazar.
  - `app/aviso.tsx` — "Aviso y privacidad" en modo lectura (Stack con título), abierta desde Ajustes; mismo `DisclaimerContent`, sin botón de aceptar.
  - `app/ajustes.tsx` — pantalla Ajustes (Stack), abierta desde el botón de texto del header de las pestañas: selector de idioma y fila `SettingsLinkRow` "Aviso y privacidad" -> `/aviso`. La reutilizará `delete-all-data`.
  - `app/(tabs)/_layout.tsx` — barra inferior con las 4 pestañas: `index` (Intake), `activas`, `revision`, `calibracion`; `screenOptions` oscuros (escena, barra, header) a partir de `@/theme`; títulos con `t(TAB_TITLE_KEYS[route])`; `headerRight` = `SettingsHeaderButton`.
  - Las pantallas de `app/` deben ser finas: componen piezas de `src/` y no contienen lógica de dominio.
  - No poner tests ni utilidades dentro de `app/`: Expo Router trataría cada archivo como ruta.
- `src/` — código de la aplicación importable con el alias `@/` (`@/*` → `./src/*`).
  - `src/theme/` — **única fuente de estilo** (`@/theme`): `tokens.ts` (colores, `semantic`, tipografía, radios, espaciado, componentes y `withAlpha`; TypeScript puro, réplica del front matter de `DESIGN.md`, verificada por `src/theme/__tests__/tokens.test.ts`), `fonts.ts` (`fontMap` para `useFonts`: Inter 400/500/600/700 y JetBrains Mono 500, importadas por subruta) y `navigationTheme.ts` (tema oscuro de React Navigation). Solo tema oscuro.
  - `src/i18n/` — textos de UI y idioma: `locales/es.ts` (catálogo fuente `as const`) y `locales/en.ts` (tipado `Catalog`: misma forma); `language.ts` (TS puro: `resolveSystemLanguage` toma el primer `es`/`en` de `getLocales()` por `languageCode`, si no `en`; `resolveLanguage`, `isLanguagePreference`); `preferenceStorage.ts` (AsyncStorage, clave `antifragile.languagePreference`, `es`/`en`; ausente, inválida o error = `system`); `index.ts` (instancia i18next propia con `initReactI18next`, `initAsync: false`, recursos inline, `fallbackLng: 'en'`; `restoreLanguagePreference`, `applyLanguagePreference` y hook `useLanguagePreference` sobre un store de módulo con `useSyncExternalStore`, sin Provider); `i18next.d.ts` (claves tipadas con `CustomTypeOptions`).
  - `src/db/` — **persistencia local** (no importa React). `antifragile.db` (`DATABASE_NAME`) es el único almacén de entidades de dominio; el contenido de los Dilemas no sale de este fichero.
    - `types.ts` — interfaz `SqlDatabase` (`exec`, `run`, `getFirst`, `getAll`, `close`), única puerta al SQL. `transaction.ts` — `withTransaction(db, fn)` (`BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`, sin guarda de concurrencia). `connection.ts` — `configureConnection` (`foreign_keys = ON`; WAL solo en dispositivo).
    - Adaptadores: `expoSqliteDatabase.ts` (`openExpoSqliteDatabase`, único import de `expo-sqlite`) y `testing/nodeSqliteDatabase.ts` (`createNodeSqliteDatabase(path)` sobre `node:sqlite`, solo Jest). `testing/fixtures.ts` — datos de prueba compartidos.
    - `migrations.ts` — `MIGRATIONS` (v1: `dilemma`, `option`, `decision`, `assumption`, `assumption_change`, `blind_review`, con CHECK y triggers que hacen inmutables el Razonamiento Sellado y el Resultado Real registrado) y `runMigrations` por `PRAGMA user_version`: cada versión en su transacción, idempotente, `DatabaseVersionError` si la base es de una versión futura. Hechos Extraídos y Evaluación no tienen tabla en v1 (se sellan como JSON en `decision`).
    - `records.ts` — tipos `*Record`/`New*` (camelCase, ids y fechas epoch ms, booleanos). Repositorios `create<X>Repository(db, clock)` para Dilema, Opción, Decisión, Supuesto (lee también `assumption_change`) y Revisión a Ciegas: solo `create`, `getById`, `list…`/`getBy…` por padre y `delete`; las transiciones de estado las añaden sus features.
    - `index.ts` — `initDatabase()` (memoizada: abre, configura, migra; en `__DEV__` registra `[db] schema v<from> -> v<to>`), `getDatabase()` (`DatabaseNotReadyError` antes de init), `resetDatabaseForTests()` y re-exportaciones.
  - `src/onboarding/` — aceptación del aviso. `disclaimerStorage.ts` (sin React): AsyncStorage, clave `antifragile.disclaimerAcceptance`, valor JSON `{"version": n, "acceptedAt": epoch ms}`; `DISCLAIMER_VERSION` (hoy 1); `parseDisclaimerAcceptance` pura (aceptado sii `version` entera `>= DISCLAIMER_VERSION`; ausente, inválido o error de lectura = no aceptado); `saveDisclaimerAcceptance(acceptedAt)` devuelve `false` sin lanzar. `index.ts`: store de módulo + `useSyncExternalStore` (`restoreDisclaimerAcceptance`, `acceptDisclaimer(clock)` — entra al momento y persiste con la hora del `Clock`; si la escritura falla vale solo en la sesión —, `useDisclaimerAccepted`). La huella sha256 del texto `disclaimer.*` ES+EN está fijada por versión en `__tests__/disclaimer-copy.test.ts`.
  - `src/components/` — componentes de UI reutilizables (`PlaceholderScreen`, `SettingsHeaderButton`, `LanguageSelector`, `StartupErrorScreen`, `DisclaimerContent`, `SettingsLinkRow`).
  - `src/components/ui/` — primitivas de `DESIGN.md`: `Card`, `Chip` (tonos `convex`/`heuristic`/`ruin`/`neutral`) y `PrimaryButton`.
  - `src/navigation/tabs.ts` — orden de las pestañas y clave i18n de cada título (`TAB_TITLE_KEYS`).
  - `src/navigation/headerOptions.ts` — estilo de header compartido por las pestañas y el `Stack` raíz.
  - `src/lib/clock.ts` — reloj inyectable (`Clock`, `systemClock`, `createFixedClock`, `DAY_MS`).
  - `src/__tests__/`, `src/**/__tests__/` — tests Jest.
- Futuro: el **Motor Heurístico** vivirá en `src/` como TypeScript puro, sin importar React, React Native ni Expo.

## Tiempo

`Clock` es la única fuente de tiempo para el código de dominio (cálculo de día 14/30, revisiones, etc.). El código de producción recibe un `Clock` (por parámetro o, más adelante, por contexto React); los tests usan `createFixedClock` y `advanceBy`.

## Verificación

- `npm run typecheck` (`tsc --noEmit`), `npm run lint` (ESLint flat config `eslint-config-expo`, `--max-warnings=0`), `npm test` (Jest con preset `jest-expo`, `@testing-library/react-native` y `expo-router/testing-library`).
- `jest.setup.ts` (`jest.setupFiles`): mock oficial de AsyncStorage (`@react-native-async-storage/async-storage/jest/async-storage-mock`) y `expo-localization` mockeado con `es-ES` por defecto (`jest.mocked(getLocales).mockReturnValue(...)` por test). `@/db/expoSqliteDatabase` mockeado: `openExpoSqliteDatabase` devuelve `createNodeSqliteDatabase(':memory:')`, de modo que `app/_layout.tsx` ejecuta las migraciones reales en los tests de navegación. Los tests de `src/db/` usan `node:sqlite` real (requiere Node >= 22.13, `engines` en `package.json`; el `ExperimentalWarning` de Node en la salida de Jest es esperado). Los tests de pantalla limpian AsyncStorage y fijan `i18n.changeLanguage('es')` en `beforeEach`; los que no prueban el onboarding siembran la aceptación con `saveDisclaimerAcceptance(0)` (si no, aterrizan en `/onboarding`). El mock oficial de AsyncStorage define `getItem`/`setItem` como `jest.fn`: `jest.spyOn(...).mockRejectedValue` modifica esa misma función y `jest.restoreAllMocks()` no lo deshace (restaurar la implementación a mano, como en `onboarding.test.tsx`).
- Las rutas tipadas (`experiments.typedRoutes`) se generan en `.expo/types/router.d.ts` (ignorado por git) al ejecutar `npx expo start`; tras añadir una ruta, arrancar Metro una vez para que `router.push('/nueva')` tipe.
- `./init.sh` ejecuta los tres (instala con `npm ci` si falta `node_modules/`).

## Datos locales (inventario)

- SQLite: `antifragile.db` (entidades de dominio).
- AsyncStorage: `antifragile.languagePreference` (idioma) y `antifragile.disclaimerAcceptance` (aceptación del aviso). `delete-all-data` debe borrar ambas y la base; tras borrar, la app vuelve al onboarding.
