# Arquitectura

Estado: bootstrap + tema oscuro (features `bootstrap-expo-app`, `design-theme-tokens`). Expo SDK 58, React Native 0.88, Expo Router, TypeScript estricto.

## Estructura

- `app/` — **solo rutas** de Expo Router (cada archivo es una pantalla o layout).
  - `app/_layout.tsx` — layout raíz (`Stack`) que monta el grupo de pestañas. Mantiene el splash (`SplashScreen.preventAutoHideAsync`) hasta que `useFonts(fontMap)` carga o falla (si falla, sigue con fuentes del sistema), envuelve la navegación en `ThemeProvider` con `navigationTheme` y fija `StatusBar` clara.
  - `app/(tabs)/_layout.tsx` — barra inferior con las 4 pestañas: `index` (Intake), `activas`, `revision`, `calibracion`; `screenOptions` oscuros (escena, barra, header) a partir de `@/theme`.
  - Las pantallas de `app/` deben ser finas: componen piezas de `src/` y no contienen lógica de dominio.
  - No poner tests ni utilidades dentro de `app/`: Expo Router trataría cada archivo como ruta.
- `src/` — código de la aplicación importable con el alias `@/` (`@/*` → `./src/*`).
  - `src/theme/` — **única fuente de estilo** (`@/theme`): `tokens.ts` (colores, `semantic`, tipografía, radios, espaciado, componentes y `withAlpha`; TypeScript puro, réplica del front matter de `DESIGN.md`, verificada por `src/theme/__tests__/tokens.test.ts`), `fonts.ts` (`fontMap` para `useFonts`: Inter 400/500/600/700 y JetBrains Mono 500, importadas por subruta) y `navigationTheme.ts` (tema oscuro de React Navigation). Solo tema oscuro.
  - `src/components/` — componentes de UI reutilizables (p. ej. `PlaceholderScreen`).
  - `src/components/ui/` — primitivas de `DESIGN.md`: `Card`, `Chip` (tonos `convex`/`heuristic`/`ruin`/`neutral`) y `PrimaryButton`.
  - `src/navigation/tabs.ts` — títulos y orden de las pestañas (punto único, pendiente de migrar a i18n).
  - `src/navigation/placeholderCopy.ts` — textos provisionales de las pantallas placeholder (pendiente de migrar a i18n).
  - `src/lib/clock.ts` — reloj inyectable (`Clock`, `systemClock`, `createFixedClock`, `DAY_MS`).
  - `src/__tests__/`, `src/**/__tests__/` — tests Jest.
- Futuro: el **Motor Heurístico** vivirá en `src/` como TypeScript puro, sin importar React, React Native ni Expo.

## Tiempo

`Clock` es la única fuente de tiempo para el código de dominio (cálculo de día 14/30, revisiones, etc.). El código de producción recibe un `Clock` (por parámetro o, más adelante, por contexto React); los tests usan `createFixedClock` y `advanceBy`.

## Verificación

- `npm run typecheck` (`tsc --noEmit`), `npm run lint` (ESLint flat config `eslint-config-expo`, `--max-warnings=0`), `npm test` (Jest con preset `jest-expo`, `@testing-library/react-native` y `expo-router/testing-library`).
- `./init.sh` ejecuta los tres (instala con `npm ci` si falta `node_modules/`).
