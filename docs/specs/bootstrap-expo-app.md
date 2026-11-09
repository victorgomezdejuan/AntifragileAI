# Feature Implementation Spec: La app Expo arranca con navegación de cuatro pestañas

## Source Feature

- `id`: bootstrap-expo-app
- `area`: platform
- `depends_on`: [] (ninguna)
- `status`: not_started (al planificar, 2026-11-09)
- `source`: `feature_list.json`

## Goal

Inicializar la app móvil AntifragileAI como proyecto **Expo + TypeScript + Expo Router** en la raíz del repositorio, con una navegación inferior de cuatro pestañas (**Intake**, **Activas**, **Revisión**, **Calibración**) que muestran pantallas vacías de marcador de posición.

Dejar además instalado el gate de verificación estándar (`npm run typecheck`, `npm run lint`, `npm test` con Jest + `jest-expo`), una utilidad de **reloj inyectable** (`Clock`) con sus tests, y `init.sh` sustituido por la variante bootstrapped que ejecuta ese gate de forma no bloqueante.

## Non-Goals

- Tokens de tema, colores, fuentes Inter/JetBrains Mono o estilos de `DESIGN.md` (feature `design-theme-tokens`). Se aceptan los estilos por defecto de Expo Router.
- i18n / catálogos ES-EN (feature `i18n-es-en`). Las etiquetas de las pestañas se escriben literalmente en español de forma provisional.
- SQLite, migraciones o cualquier persistencia (feature `local-db-schema`).
- Motor Heurístico, entidades de dominio, onboarding, notificaciones, proxy LLM.
- Configuración de EAS, builds nativos (`expo prebuild`), Maestro/E2E, CI remota.
- Soporte web: no es objetivo; no hace falta que `expo start --web` funcione.
- Iconos personalizados de pestaña más allá de lo que el template o `@expo/vector-icons` den sin esfuerzo.

## Job Story

Cuando empiezo a construir AntifragileAI como agente o desarrollador,
quiero una app Expo que arranque con su navegación principal y un gate de verificación reproducible,
para poder añadir features una a una sabiendo en todo momento si el repo sigue sano.

## Users And Permissions

- Usuario final: abre la app y navega entre las cuatro pestañas vacías. Sin login ni permisos.
- Agentes (implementer/validator): ejecutan `./init.sh` y los scripts npm como gate.

## Acceptance Scenarios

### Scenario 1: Gate de verificación en limpio

Given un clon limpio del repo con Node 22 y npm 10
When se ejecuta `npm ci && npm run typecheck && npm run lint && npm test`
Then los cuatro comandos terminan con código 0, sin errores de TypeScript, sin errores de ESLint y con todos los tests en verde.

### Scenario 2: Cuatro pestañas visibles y navegables

Given la app arrancada con `npx expo start` en emulador Android, simulador iOS o Expo Go
When se abre la app
Then se ve una barra inferior con las pestañas, en este orden, **Intake**, **Activas**, **Revisión** y **Calibración**, y la pestaña Intake está seleccionada por defecto
And al pulsar cada pestaña se muestra su pantalla con un título que coincide con el nombre de la pestaña y ningún otro contenido funcional.

### Scenario 3: Test automatizado de navegación

Given la suite Jest
When se ejecuta `npm test`
Then existe al menos un test que renderiza el layout de pestañas (p. ej. con `renderRouter` de `expo-router/testing-library` o `@testing-library/react-native`) y comprueba que los cuatro nombres de pestaña aparecen y que pulsar una pestaña muestra su pantalla.

### Scenario 4: Reloj inyectable

Given el módulo `src/lib/clock.ts`
When un test usa un reloj fijo creado con `createFixedClock(fecha)` y lo avanza (p. ej. `advanceBy` días/ms)
Then `now()` devuelve exactamente la fecha esperada, y `systemClock.now()` devuelve una fecha próxima a `Date.now()`.

### Scenario 5: init.sh bootstrapped

Given dependencias instaladas
When se ejecuta `./init.sh` desde Git Bash
Then imprime la raíz del repo, versiones de node/npm, ejecuta typecheck, lint y test, termina con código 0 si todo pasa y distinto de 0 si cualquiera falla, **sin** arrancar `expo start` ni ningún proceso de larga duración; al final imprime `npx expo start` como siguiente paso manual.

### Scenario 6: init.sh sin dependencias

Given que no existe `node_modules/`
When se ejecuta `./init.sh`
Then el script ejecuta `npm ci` (o indica claramente que hay que ejecutarlo y sale con error) antes del gate. Comportamiento elegido: ejecutar `npm ci` automáticamente.

## Repository Research

### Files Inspected

- `AGENTS.md` — reglas de trabajo, flujo de arranque, regla "todo texto de UI va por i18n" (excepción temporal aquí, ver Riesgos).
- `PROGRESS.md` — estado pre-bootstrap; gate previsto `npm run typecheck && npm run lint && npm test`.
- `feature_list.json` — entrada de la feature y features vecinas (`design-theme-tokens`, `i18n-es-en`, `local-db-schema`) que delimitan el alcance.
- `init.sh` — variante pre-bootstrap que solo imprime mensajes; debe sustituirse.
- `docs/technical-discovery.md` — stack (Expo + TS + Expo Router), necesidad de reloj inyectable para día 14/30, EAS fuera de esta feature.
- `DESIGN.md` — sección Layout: navegación inferior de 4 pestañas con esos nombres y orden.
- `.gitignore` — ya ignora `node_modules/`, `.expo/`, `dist/`, `web-build/`, `.env*`.
- `.gitattributes` — `*.sh text eol=lf` (init.sh debe seguir con LF).
- `docs/specs/` — no existía; este es el primer spec. No hay spec de referencia aceptado.

### Existing Patterns To Follow

- Documentación y textos en español; términos de dominio de `CONTEXT.md` (Intake, Activas, Revisión, Calibración).
- `init.sh` con `#!/usr/bin/env bash` y `set -euo pipefail`.
- No hay código de aplicación previo.

### Current Gaps

- No hay `package.json`, `tsconfig.json`, ESLint ni Jest.
- No hay rutas, componentes ni tests.
- Entorno: Windows 11 + Git Bash, Node v22.23.1, npm 10.9.8 (verificado). Git en `main`, árbol limpio.

## Technical Approach

1. **Scaffold**: generar el proyecto con la versión estable actual de Expo SDK mediante `npx create-expo-app@latest` en un directorio temporal **fuera** del repo (p. ej. el scratchpad) usando el template con pestañas y TypeScript (`--template tabs`) o `default`, y copiar a la raíz solo lo necesario (`package.json`, `package-lock.json`, `app.json`, `tsconfig.json`, `app/`, `assets/` mínimos, `expo-env.d.ts` si aplica). Motivo: `create-expo-app` no escribe en directorios no vacíos y puede inicializar otro repo git. Eliminar pantallas/ejemplos del template que no sean las 4 pestañas (modal, `+not-found` puede mantenerse, componentes demo, `scripts/reset-project.js`).
   - Alternativa aceptable: instalación manual (`expo`, `expo-router`, `react`, `react-native`, dependencias peer vía `npx expo install`). El resultado debe ser equivalente.
2. **Rutas** (Expo Router, carpeta `app/`):
   - `app/_layout.tsx` — layout raíz (Stack) que monta el grupo de pestañas.
   - `app/(tabs)/_layout.tsx` — `Tabs` con 4 `Tabs.Screen` en orden: `index` (título "Intake"), `activas` ("Activas"), `revision` ("Revisión"), `calibracion` ("Calibración"). Nombres de archivo ASCII.
   - `app/(tabs)/index.tsx`, `activas.tsx`, `revision.tsx`, `calibracion.tsx` — pantallas vacías que muestran solo el título. Pueden compartir un componente `src/components/PlaceholderScreen.tsx`.
   - Las etiquetas literales se centralizan en un único sitio (p. ej. constante `TAB_TITLES` en `app/(tabs)/_layout.tsx` o `src/navigation/tabs.ts`) para facilitar la migración a i18n.
3. **TypeScript**: `tsconfig.json` extendiendo `expo/tsconfig.base` con `"strict": true`. Script `"typecheck": "tsc --noEmit"`.
4. **ESLint**: configuración flat `eslint.config.js` con `eslint-config-expo` (la que genera `npx expo lint`). Script `"lint": "eslint ."` (o `expo lint`) que falle con errores. Ignorar `node_modules`, `.expo`, `dist`.
5. **Jest**: `jest-expo` como preset (en `package.json` o `jest.config.js`), `@testing-library/react-native` y tipos `@types/jest`. Script `"test": "jest"` no interactivo (sin `--watch`). Versiones compatibles vía `npx expo install jest-expo jest @types/jest -- --save-dev`.
6. **Reloj inyectable** `src/lib/clock.ts`:
   - `export interface Clock { now(): Date }`
   - `export const systemClock: Clock`
   - `export function createFixedClock(initial: Date): Clock & { set(d: Date): void; advanceBy(ms: number): void }`
   - Sin dependencias de React ni de Expo (TypeScript puro). Opcionalmente un helper `DAY_MS`. No se crea todavía un proveedor de contexto React (lo añadirá la primera feature que lo consuma).
7. **init.sh** bootstrapped: imprime contexto; comprueba `node`/`npm`; si falta `node_modules`, ejecuta `npm ci`; ejecuta `npm run typecheck`, `npm run lint`, `npm test` (fallo → salida ≠ 0); imprime "OK" y `npx expo start` como paso manual. Nunca arranca servidores. LF obligatorio.
8. Opcional: script agregado `"verify": "npm run typecheck && npm run lint && npm test"`.

## Expected File Changes

Rutas provisionales (el repo aún no está bootstrapped):

- `package.json`, `package-lock.json` — create; dependencias Expo y scripts `start`, `android`, `ios`, `typecheck`, `lint`, `test`.
- `app.json` — create; `name: "AntifragileAI"`, `slug: "antifragile-ai"`, `scheme: "antifragileai"`, `userInterfaceStyle: "dark"` aceptable, sin config de EAS.
- `tsconfig.json`, `expo-env.d.ts` — create.
- `eslint.config.js` — create.
- `jest.config.js` (o bloque `jest` en `package.json`) — create.
- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/activas.tsx`, `app/(tabs)/revision.tsx`, `app/(tabs)/calibracion.tsx` — create.
- `src/components/PlaceholderScreen.tsx` — create (opcional).
- `src/lib/clock.ts` — create.
- `src/lib/__tests__/clock.test.ts` — create.
- `app/__tests__/tabs.test.tsx` (o `src/__tests__/navigation.test.tsx`) — create.
- `assets/` — create; solo los iconos/splash mínimos del template.
- `init.sh` — modify; variante bootstrapped.
- `.gitignore` — modify solo si el template añade entradas necesarias (p. ej. `ios/`, `android/`, `*.tsbuildinfo`, `coverage/`).
- `PROGRESS.md`, `feature_list.json` — modify; estado, evidencia y gate real.

## Visual Design Impact

- UI involved: sí, mínimo.
- Design source: `DESIGN.md` (sección Layout: 4 pestañas, nombres y orden).
- Screens or states affected: las 4 pantallas vacías y la barra de pestañas.
- New design artifact required: no. Colores y tipografía quedan para `design-theme-tokens`; no inventar estilos propios.

## Durable Documentation Impact

- `ARCHITECTURE.md`: create — breve: estructura `app/` (rutas Expo Router) vs `src/` (lib, componentes), reloj inyectable como única fuente de tiempo, futuro paquete del Motor en `src/` sin dependencias de UI. Máximo ~40 líneas.
- `CONSTRAINTS.md`: create — reglas duraderas: el código de dominio no llama a `Date.now()`/`new Date()` directamente sino a un `Clock` inyectado; `npm run typecheck && npm run lint && npm test` es el gate obligatorio; `init.sh` no arranca procesos largos.
- `AGENTS.md`: update — mínimo: indicar que el gate real es `./init.sh` (ejecuta typecheck/lint/test) y que la app se arranca con `npx expo start`; enlazar `ARCHITECTURE.md` y `CONSTRAINTS.md`.
- `PROGRESS.md`: update — "Ruta estándar de verificación" deja de ser provisional.
- Otros docs: ninguno.

## Implementation Plan

1. Scaffold Expo en directorio temporal y copiar a la raíz; `npm install`; limpiar ejemplos del template.
2. Definir rutas del grupo `(tabs)` y las 4 pantallas placeholder.
3. Configurar TypeScript estricto, ESLint y Jest con `jest-expo`; añadir scripts.
4. Implementar `src/lib/clock.ts` y su test; añadir el test de navegación.
5. Sustituir `init.sh` y verificar con Git Bash.
6. Arranque manual con `npx expo start` en emulador/Expo Go y navegación por las 4 pestañas.
7. Actualizar docs duraderos, `PROGRESS.md` y `feature_list.json` con evidencia.

## Implementation Tasks

- [ ] Scaffold con `create-expo-app@latest` fuera del repo y copiar archivos necesarios a la raíz.
- [ ] Eliminar pantallas/componentes demo y `reset-project` del template.
- [ ] Crear `app/(tabs)/_layout.tsx` con Intake, Activas, Revisión, Calibración en orden.
- [ ] Crear las 4 pantallas placeholder.
- [ ] `tsconfig.json` con `strict: true`; script `typecheck`.
- [ ] `eslint.config.js` con `eslint-config-expo`; script `lint`.
- [ ] Jest + `jest-expo` + Testing Library; script `test`.
- [ ] `src/lib/clock.ts` + `clock.test.ts`.
- [ ] Test de navegación de pestañas.
- [ ] Reescribir `init.sh` (LF, `set -euo pipefail`, sin procesos largos).
- [ ] Crear `ARCHITECTURE.md`, `CONSTRAINTS.md`; actualizar `AGENTS.md`.
- [ ] Registrar evidencia en `PROGRESS.md` y `feature_list.json` (status `passing` solo tras ejecutar la verificación).

## Verification Plan

Comandos (Git Bash, raíz del repo):

- `rm -rf node_modules && npm ci` → instala sin errores (comprueba que el lockfile es reproducible).
- `npm run typecheck` → código 0.
- `npm run lint` → código 0, 0 errores.
- `npm test` → código 0; incluye `clock.test.ts` y el test de pestañas.
- `./init.sh` → ejecuta el gate y termina con 0; no deja procesos vivos.
- Prueba negativa de `init.sh`: introducir temporalmente un error de tipos, comprobar salida ≠ 0, revertir.
- `npx expo start` (manual) → abrir en emulador Android, simulador iOS o Expo Go; ver las 4 pestañas y navegar entre ellas. Si no hay emulador disponible, como mínimo `npx expo export --platform android` (o `ios`) debe compilar el bundle sin errores, y registrarlo explícitamente como sustituto parcial.
- `npx expo-doctor` (recomendado) → sin problemas de versiones incompatibles.
- E2E: no existe harness persistente (Maestro llega con `full-cycle-integration-test`); el test Jest de navegación cubre el routing en esta feature.

## Evidence To Capture

- Salida resumida de `npm run typecheck`, `npm run lint`, `npm test` (número de suites/tests pasados).
- Salida de `./init.sh` (líneas finales) y de la prueba negativa.
- Resultado de la prueba manual en emulador (plataforma, versión de Expo SDK) o, si no fue posible, la salida de `expo export` y la razón.
- Versión de Expo SDK instalada.

## Validator Checklist

- [ ] Solo existe lo de esta feature: sin tema, i18n, SQLite, motor ni notificaciones.
- [ ] Las 4 pestañas aparecen con esos nombres y orden; Intake por defecto.
- [ ] `npm ci && npm run typecheck && npm run lint && npm test` pasa en limpio.
- [ ] Hay test de navegación y test del reloj; el reloj es TypeScript puro.
- [ ] `init.sh` ejecuta el gate, falla si falla el gate, no arranca procesos largos y conserva LF.
- [ ] Las etiquetas de pestaña están centralizadas en un único sitio (preparadas para i18n).
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md` creados y `AGENTS.md` actualizado de forma mínima.
- [ ] `feature_list.json` y `PROGRESS.md` actualizados con evidencia real; no hay commits ni artefactos de template sobrantes.

## Risks And Open Points

- **Regla i18n de `AGENTS.md`**: las etiquetas literales en español la incumplen temporalmente; aceptado por alcance y mitigado centralizándolas. `i18n-es-en` debe migrarlas.
- **Scaffold en directorio no vacío**: `create-expo-app` falla o crea un repo git anidado; usar directorio temporal externo.
- **Versiones**: usar `npx expo install` para alinear `jest-expo`, `react`, `react-native` con el SDK; desalineaciones rompen Jest.
- **Testing de Expo Router en Jest**: `renderRouter` requiere el preset `jest-expo`; si da problemas, probar el layout con `@testing-library/react-native` y documentarlo.
- **Windows/Git Bash**: rutas con paréntesis `(tabs)` deben citarse en shell; `init.sh` debe tener LF; Metro puede ser lento en el primer arranque.
- **Verificación manual**: puede no haber emulador en la sesión del implementer; el fallback (`expo export`) debe registrarse como tal, no como prueba completa.
- **Discrepancia menor de harness**: `AGENTS.md` habla de dependencias en `passing`, la skill de `accepted`; no bloquea esta feature (sin dependencias).
