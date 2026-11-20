# Arquitectura

Estado: bootstrap + tema oscuro + i18n ES/EN (features `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`). Expo SDK 58, React Native 0.88, Expo Router, TypeScript estricto.

## Estructura

- `app/` — **solo rutas** de Expo Router (cada archivo es una pantalla o layout).
  - `app/_layout.tsx` — layout raíz (`Stack`) que monta el grupo de pestañas y la ruta `ajustes`. Importa `@/i18n` (init síncrono de i18next). Mantiene el splash (`SplashScreen.preventAutoHideAsync`) hasta que `useFonts(fontMap)` carga o falla **y** `restoreLanguagePreference()` lee la preferencia guardada (si falla, idioma del sistema), envuelve la navegación en `ThemeProvider` con `navigationTheme` y fija `StatusBar` clara.
  - `app/ajustes.tsx` — pantalla Ajustes (Stack), abierta desde el botón de texto del header de las pestañas; hoy solo contiene el selector de idioma. La reutilizarán `delete-all-data` y `onboarding-disclaimer`.
  - `app/(tabs)/_layout.tsx` — barra inferior con las 4 pestañas: `index` (Intake), `activas`, `revision`, `calibracion`; `screenOptions` oscuros (escena, barra, header) a partir de `@/theme`; títulos con `t(TAB_TITLE_KEYS[route])`; `headerRight` = `SettingsHeaderButton`.
  - Las pantallas de `app/` deben ser finas: componen piezas de `src/` y no contienen lógica de dominio.
  - No poner tests ni utilidades dentro de `app/`: Expo Router trataría cada archivo como ruta.
- `src/` — código de la aplicación importable con el alias `@/` (`@/*` → `./src/*`).
  - `src/theme/` — **única fuente de estilo** (`@/theme`): `tokens.ts` (colores, `semantic`, tipografía, radios, espaciado, componentes y `withAlpha`; TypeScript puro, réplica del front matter de `DESIGN.md`, verificada por `src/theme/__tests__/tokens.test.ts`), `fonts.ts` (`fontMap` para `useFonts`: Inter 400/500/600/700 y JetBrains Mono 500, importadas por subruta) y `navigationTheme.ts` (tema oscuro de React Navigation). Solo tema oscuro.
  - `src/i18n/` — textos de UI y idioma: `locales/es.ts` (catálogo fuente `as const`) y `locales/en.ts` (tipado `Catalog`: misma forma); `language.ts` (TS puro: `resolveSystemLanguage` toma el primer `es`/`en` de `getLocales()` por `languageCode`, si no `en`; `resolveLanguage`, `isLanguagePreference`); `preferenceStorage.ts` (AsyncStorage, clave `antifragile.languagePreference`, `es`/`en`; ausente, inválida o error = `system`); `index.ts` (instancia i18next propia con `initReactI18next`, `initAsync: false`, recursos inline, `fallbackLng: 'en'`; `restoreLanguagePreference`, `applyLanguagePreference` y hook `useLanguagePreference` sobre un store de módulo con `useSyncExternalStore`, sin Provider); `i18next.d.ts` (claves tipadas con `CustomTypeOptions`).
  - `src/components/` — componentes de UI reutilizables (`PlaceholderScreen`, `SettingsHeaderButton`, `LanguageSelector`).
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
- `jest.setup.ts` (`jest.setupFiles`): mock oficial de AsyncStorage (`@react-native-async-storage/async-storage/jest/async-storage-mock`) y `expo-localization` mockeado con `es-ES` por defecto (`jest.mocked(getLocales).mockReturnValue(...)` por test). Los tests de pantalla limpian AsyncStorage y fijan `i18n.changeLanguage('es')` en `beforeEach`.
- Las rutas tipadas (`experiments.typedRoutes`) se generan en `.expo/types/router.d.ts` (ignorado por git) al ejecutar `npx expo start`; tras añadir una ruta, arrancar Metro una vez para que `router.push('/nueva')` tipe.
- `./init.sh` ejecuta los tres (instala con `npm ci` si falta `node_modules/`).
