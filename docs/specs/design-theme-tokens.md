# Feature Implementation Spec: La UI usa el tema oscuro de DESIGN.md

## Source Feature

- `id`: design-theme-tokens
- `area`: design
- `depends_on`: [`bootstrap-expo-app`] (accepted 2026-11-09)
- `status`: not_started (al planificar, 2026-11-20)
- `source`: `feature_list.json`

## Goal

Hacer que toda la app use el **tema oscuro** definido en el front matter de `DESIGN.md`: un módulo de tema tipado en `src/theme/` que replica los tokens (colores, semántica convex/heuristic/ruin, tipografía, radios, espaciado y componentes), aplicado a la navegación de Expo Router (barra de pestañas, headers, fondo de las escenas) y a las pantallas placeholder existentes, con las fuentes **Inter** y **JetBrains Mono** cargadas de verdad.

Resuelve el desajuste conocido: `app.json` declara `userInterfaceStyle: "dark"`, pero la navegación usa el tema claro por defecto de React Navigation (barra y headers blancos). Además añade tres primitivas mínimas (`Card`, `Chip`, `PrimaryButton`) porque la verificación de la feature exige una captura con tarjeta, chip y botón primario.

## Non-Goals

- i18n (feature `i18n-es-en`): los textos nuevos son literales en español centralizados, como los títulos de pestaña.
- SQLite, Motor Heurístico, dominio, onboarding, notificaciones.
- Pantallas o rutas nuevas, y contenido funcional en las pestañas. Nada de muestrario o "storybook" como ruta.
- Otros componentes de `DESIGN.md` (Tarjeta de Decisión con banda, selector Ventana/Canica, barra Barbell, mini-curva, botón Ventana con pulsación larga, escudo, indicador de I_s, `button-ghost`). Sus tokens sí van en el módulo de tema; los componentes, no.
- Iconos de pestaña, logotipo e icono de app (pregunta abierta de diseño). `tabBarIcon` sigue devolviendo `null`.
- Tema claro o cambio de tema según el sistema: la app es solo oscura (`docs/technical-discovery.md`).
- Layout de tablet y soporte web.

## Job Story

Cuando abro AntifragileAI,
quiero ver la interfaz oscura, mate y tipográficamente precisa de `DESIGN.md` en todas las pestañas,
para que las features siguientes construyan sobre tokens vinculantes en lugar de estilos por defecto.

## Users And Permissions

- Usuario final: ve las cuatro pestañas con el tema oscuro. Sin login ni permisos.
- Agentes: importan colores, tipografía, radios y espaciado solo desde `@/theme`.

## Acceptance Scenarios

### Scenario 1: El módulo de tema coincide con DESIGN.md

Given el front matter YAML de `DESIGN.md`
When se ejecuta `npm test`
Then un test parsea el front matter (leyendo el archivo, sin copiarlo a mano) y comprueba que `src/theme/tokens.ts` coincide en:
- todos los `colors` (mismo conjunto de claves y valores, sin distinguir mayúsculas en hex; `hairline*` como cadena `rgba(...)` idéntica),
- `semantic` con las referencias `{colors.x}` resueltas (`convex` = `#4edea3`, `heuristic` = `#ffb95f`, `ruin` = `#ffb3ad`),
- cada estilo de `typography`: `fontSize` y `lineHeight` en px, `letterSpacing` convertido de `em` a px (`em × fontSize`, 0 si no hay valor) y `fontFamily` igual a la fuente cargada para la familia y el peso del token (p. ej. Inter 600 → `Inter_600SemiBold`, JetBrains Mono 500 → `JetBrainsMono_500Medium`),
- `rounded` (`sm`, `DEFAULT`, `md`, `lg`, `xl`, `full`) y `spacing` (incluido `screen-margin`) como números,
- `components` `button-primary`, `button-ghost`, `button-ventana`, `card` y `chip` con referencias resueltas (colores, radio, opacidades de chip 0.12/0.25, `confirm` 1200 ms).

### Scenario 2: Tamaño mínimo y contraste

Given el módulo de tema
When se ejecuta `npm test`
Then todos los `fontSize` de la tipografía son ≥ 11
And los pares de texto definidos (on-surface y on-surface-variant sobre background, surface-container y surface-container-high; primary, secondary y tertiary sobre background; on-primary sobre primary) tienen contraste WCAG ≥ 4.5:1.

### Scenario 3: Navegación oscura

Given la app arrancada con `npx expo start` en el emulador Android
When se abre cualquiera de las cuatro pestañas
Then el fondo de la escena es `#10141a`, la barra de pestañas y el header son superficies oscuras (sin blanco en ninguna parte), la pestaña activa usa `primary` (`#4edea3`) y las inactivas `on-surface-variant`, el borde superior de la barra y el inferior del header son hairline, y la barra de estado tiene iconos claros
And no hay destello blanco al arrancar (splash y fondo raíz en `#10141a`).

### Scenario 4: Fuentes cargadas

Given la app arrancada
When se muestran los textos
Then los títulos y la prosa se ven en Inter y las etiquetas de pestaña y el chip en JetBrains Mono (comprobable a simple vista en la captura: el chip es monoespaciado)
And el splash se mantiene hasta que las fuentes cargan; si fallan, la app sigue con las fuentes del sistema, sin quedarse en blanco.

### Scenario 5: Captura con tarjeta, chip y botón primario

Given la pestaña Intake
When se abre
Then se ve una `Card` (`surface-container`, borde hairline, radio 16) con el título "Intake" (headline-md), una línea de prosa body-md, un `Chip` neutro "PRÓXIMAMENTE" (label-md, píldora) y un `PrimaryButton` "Plantear un Dilema" (fondo `primary`, texto `on-primary`, radio 8, alto ≥ 44)
And las pestañas Activas, Revisión y Calibración muestran la misma tarjeta con su título y chip, sin botón.

### Scenario 6: Sin regresiones de navegación

Given la suite actual `src/__tests__/navigation.test.tsx`
When se ejecuta `./init.sh`
Then sigue en verde sin cambiar las aserciones de orden, selección y navegación (las etiquetas accesibles "<Título>, tab, N of 4" no cambian), y typecheck y lint (`--max-warnings=0`) pasan.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`: estado, reglas y entrada de la feature (verificación: test contra el front matter y captura con tarjeta, chip y botón; nota: mínimo 11px).
- `DESIGN.md`: tokens vinculantes del front matter, reglas de color, tipografía (tabular-nums en mono), formas y accesibilidad.
- `docs/design/source/stitch/stitch-design-system.md` y `1_decision_intake.png`: referencia visual (barra inferior oscura con etiquetas mono y activa en esmeralda, tarjetas tonales). Sus tokens extra (`surface-bright`, `*-fixed`, `label-sm` 9px, `headline-lg` 26px) **no** se usan: manda `DESIGN.md`.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`: `app/` solo rutas, código en `src/` con alias `@/`, `npx expo install` obligatorio, `await` con `renderRouter`/`fireEvent`.
- `docs/technical-discovery.md`: "Solo tema oscuro".
- `app/_layout.tsx`: `Stack` raíz sin tema ni carga de fuentes.
- `app/(tabs)/_layout.tsx`: `Tabs` sin `screenOptions`; `tabBarIcon: noIcon`.
- `app/(tabs)/*.tsx`, `src/components/PlaceholderScreen.tsx`: placeholder con `Text` 20 bold sin colores.
- `src/navigation/tabs.ts`: títulos literales centralizados.
- `src/__tests__/navigation.test.tsx`: `renderRouter('./app')` monta también el layout raíz, así que la carga de fuentes afecta a este test.
- `app.json`: `userInterfaceStyle: "dark"`, splash `backgroundColor: "#ffffff"`, sin `backgroundColor` raíz.
- `package.json`: SDK 58; **no** hay dependencias directas de `expo-font`, `@expo-google-fonts/*` ni `expo-system-ui` (`expo-font@58.0.11` solo está como transitiva de `expo`). `js-yaml` solo es transitiva (eslint, jest), así que no se debe usar.
- `node_modules/expo-router/build/exports.d.ts`: exporta `ThemeProvider`, `DarkTheme`, `DefaultTheme`, `useTheme` (React Navigation viene integrado en expo-router; no hay `@react-navigation/*` en el nivel superior).

### Existing Patterns To Follow

- Tests en `src/**/__tests__/`, nunca en `app/`. Pantallas de `app/` finas.
- Literales de UI centralizados en un único módulo, pendientes de migrar a i18n.
- Dependencias Expo con `npx expo install`; comprobar con `npx expo-doctor`.

### Current Gaps

- No hay módulo de tema, fuentes, `ThemeProvider` ni primitivas de UI.
- No hay parser YAML como dependencia directa.
- iOS no se puede verificar en este entorno (Windows, sin macOS).

## Technical Approach

1. **Dependencias**: `npx expo install expo-font expo-system-ui @expo-google-fonts/inter @expo-google-fonts/jetbrains-mono`. Parser YAML para el test: `npm install -D yaml` (no es paquete Expo; trae sus propios tipos).
2. **`src/theme/tokens.ts`** (TypeScript puro, sin React): `colors` (claves en camelCase, p. ej. `surfaceContainerHigh`, `onSurfaceVariant`, `hairlineStrong`; el test mapea kebab ↔ camel), `semantic` (`convex`, `heuristic`, `ruin` como referencias a `colors`), `fontFamilies` (nombres de las fuentes cargadas), `typography` (por estilo: `fontFamily`, `fontSize`, `lineHeight`, `letterSpacing`; los estilos `label-*` añaden `fontVariant: ['tabular-nums']`), `radii`, `spacing`, `components` y el helper `withAlpha(hex, alpha)` → `rgba(...)`. **No se pone `fontWeight`** en los estilos: cada peso es una familia distinta (en Android, combinar familia personalizada y `fontWeight` provoca negrita sintética o vuelta a la fuente del sistema). Se exporta `as const`.
3. **`src/theme/fonts.ts`**: mapa para `useFonts` con `Inter_400Regular`, `Inter_500Medium`, `Inter_600SemiBold`, `Inter_700Bold` y `JetBrainsMono_500Medium`. Es la única fuente de los nombres que usan los tokens.
4. **`src/theme/navigationTheme.ts`**: `Theme` basado en `DarkTheme` de `expo-router` con `dark: true`; `colors.background` = background, `card` = surfaceContainerLow, `text` = onSurface, `border` = hairline, `primary` = primary, `notification` = secondary (el coral queda reservado a Ventana/Ruina/Stale); `fonts` regular/medium/bold/heavy → Inter 400/500/600/700.
5. **`app/_layout.tsx`**: `SplashScreen.preventAutoHideAsync()` a nivel de módulo; `useFonts(fontMap)`; ocultar el splash cuando `loaded || error`; devolver `null` mientras no haya ninguno de los dos. Envolver el `Stack` en `<ThemeProvider value={navigationTheme}>` con `contentStyle`/fondo en `background`, y añadir `<StatusBar style="light" />` (`expo-status-bar`). Si hay error de fuentes, renderizar igualmente.
6. **`app/(tabs)/_layout.tsx`** con `screenOptions`: `sceneStyle` en background; `tabBarStyle` en surfaceContainerLow con `borderTopColor` hairline; `tabBarActiveTintColor` primary e inactiva onSurfaceVariant; `tabBarLabelStyle` = label-lg (JetBrains Mono 13); `headerStyle` en surface con borde inferior hairline; `headerTintColor` onSurface; `headerTitleStyle` = headline-sm. Se mantienen `title` y `tabBarIcon: noIcon`.
7. **Primitivas en `src/components/ui/`**:
   - `Card`: `View` con `components.card` y padding `spacing.md`.
   - `Chip`: `tone: 'convex' | 'heuristic' | 'ruin' | 'neutral'`. Relleno = color del tono al 12 %, borde al 25 %, texto en el color del tono (neutral usa `onSurfaceVariant`), label-md, píldora, padding horizontal `sm`.
   - `PrimaryButton`: `Pressable` con `accessibilityRole="button"`, `label`, `onPress`, `disabled`; `minHeight: 44`; texto body-md en Inter 600; estado pulsado con opacidad.
   - Ninguna desactiva `allowFontScaling`. Todas aceptan `testID`.
8. **`PlaceholderScreen`**: fondo `background`, margen `screen-margin`; tarjeta con título (headline-md, `accessibilityRole="header"`, el mismo texto que ahora), una línea de prosa, chip neutro y `PrimaryButton` opcional (prop `primaryAction?: { label; onPress }`). Intake pasa la acción "Plantear un Dilema" con un `onPress` vacío y un comentario `TODO(dilemma-draft-capture)`. Los literales nuevos ("PRÓXIMAMENTE", la prosa y la etiqueta del botón) van a `src/navigation/tabs.ts` (o a un `src/navigation/placeholderCopy.ts` hermano), marcados para `i18n-es-en`. El chip es neutro porque "próximamente" no es convexo ni de riesgo.
9. **`app.json`**: `"backgroundColor": "#10141a"` en la raíz (lo usa `expo-system-ui`); splash `backgroundColor` a `#10141a`; añadir `"expo-font"` a `plugins` solo si `npx expo install` o `expo-doctor` lo piden. No tocar los iconos.
10. **Guarda de colores**: test que recorre `app/**` y `src/**` (`.ts`/`.tsx`, excepto `src/theme/**` y `__tests__`) y falla si encuentra literales `#rgb`/`#rrggbb` o `rgba(`. Así nadie se salta los tokens.

## Expected File Changes

- `package.json` / `package-lock.json`: modificar; `expo-font`, `expo-system-ui` y `@expo-google-fonts/{inter,jetbrains-mono}` (vía expo install) y el devDependency `yaml`.
- `app.json`: modificar; fondo raíz y splash oscuros.
- `src/theme/tokens.ts`, `src/theme/fonts.ts`, `src/theme/navigationTheme.ts`, `src/theme/index.ts`: crear.
- `src/theme/__tests__/tokens.test.ts`: crear; escenarios 1 y 2 (parseo del front matter con `yaml`, ruta vía `path.resolve(__dirname, '../../../DESIGN.md')`).
- `src/theme/__tests__/no-hardcoded-colors.test.ts`: crear; guarda del paso 10.
- `src/components/ui/{Card,Chip,PrimaryButton}.tsx`, `src/components/ui/index.ts`: crear.
- `src/components/__tests__/ui.test.tsx`: crear; el chip aplica relleno y borde del tono, el botón dispara `onPress`, tiene rol `button` y alto ≥ 44.
- `src/components/PlaceholderScreen.tsx`: modificar.
- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx` y las otras 3 pestañas si cambia la firma: modificar.
- `src/navigation/tabs.ts` (o `placeholderCopy.ts` nuevo): literales del placeholder.
- `src/__tests__/navigation.test.tsx`: añadir aserciones (Intake muestra el botón "Plantear un Dilema" y el chip; el fondo del placeholder es `colors.background`). Las existentes no cambian.
- `docs/evidence/design-theme-tokens/*.png`: crear; capturas del emulador.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `PROGRESS.md`, `feature_list.json`: actualizar.

## Visual Design Impact

- UI involved: sí.
- Design source: front matter de `DESIGN.md` (vinculante); `docs/design/source/stitch/1_decision_intake.png` como referencia de barra inferior y tarjetas.
- Screens affected: las 4 pestañas placeholder, la barra de pestañas, los headers, la barra de estado y el splash.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: actualizar. Añadir `src/theme/` (tokens, fuentes y tema de navegación; `@/theme` como única fuente de estilo), `src/components/ui/` y la carga de fuentes con el splash en `app/_layout.tsx`.
- `CONSTRAINTS.md`: actualizar con reglas duraderas: MUST tomar colores, tipografía, radios y espaciado de `@/theme`, y MUST NOT poner literales de color fuera de `src/theme/` (lo vigila un test); MUST NOT usar texto < 11px; MUST NOT combinar `fontWeight` con familias Inter/JetBrains Mono (el peso va en la familia); MUST NOT usar coral (`tertiary`/`ruin`) fuera de Ventana/Ruina/Stale; si cambian los tokens, se cambia `DESIGN.md` y el test los vuelve a sincronizar.
- `AGENTS.md`: no hace falta; ni el flujo ni el arranque cambian.
- `DESIGN.md`: no hace falta; no cambia ningún token.
- `PROGRESS.md`: sesión, evidencia y quitar de "riesgos sin resolver" el tema claro por defecto.

## Implementation Plan

1. Instalar dependencias y ejecutar `npx expo-doctor`.
2. Escribir primero `tokens.test.ts` (rojo) y después `tokens.ts`, `fonts.ts` y `navigationTheme.ts` hasta ponerlo en verde.
3. Integrar en los layouts (fuentes, splash, `ThemeProvider`, `StatusBar`, `screenOptions`) y en `app.json`.
4. Crear las primitivas con sus tests, actualizar `PlaceholderScreen` y las pestañas.
5. Añadir la guarda de colores y ampliar el test de navegación.
6. `./init.sh`, emulador, capturas, docs y artefactos del harness.

## Implementation Tasks

- [ ] `npx expo install expo-font expo-system-ui @expo-google-fonts/inter @expo-google-fonts/jetbrains-mono`; `npm install -D yaml`.
- [ ] `src/theme/tokens.ts`, `fonts.ts`, `navigationTheme.ts`, `index.ts`.
- [ ] `src/theme/__tests__/tokens.test.ts` (paridad, ≥ 11px, contraste AA).
- [ ] `app/_layout.tsx`: `useFonts`, splash, `ThemeProvider`, `StatusBar` claro.
- [ ] `app/(tabs)/_layout.tsx`: `screenOptions` oscuros.
- [ ] `app.json`: `backgroundColor` raíz y splash en `#10141a`.
- [ ] `Card`, `Chip`, `PrimaryButton` y `ui.test.tsx`.
- [ ] `PlaceholderScreen` con tarjeta y chip; Intake con botón primario; literales centralizados.
- [ ] `no-hardcoded-colors.test.ts`; ampliar `navigation.test.tsx`.
- [ ] Si `useFonts` no resuelve bajo Jest, mockear `expo-font` de forma explícita y documentada (p. ej. `jest.mock('expo-font', ...)` en un setup referenciado desde `package.json#jest.setupFiles`) en lugar de saltarse la carga en producción.
- [ ] Capturas en `docs/evidence/design-theme-tokens/`; actualizar `ARCHITECTURE.md`, `CONSTRAINTS.md`, `PROGRESS.md` y `feature_list.json`.

## Verification Plan

- `./init.sh` (Git Bash) → exit 0: typecheck 0 errores, lint 0 problemas, todas las suites en verde (las 11 existentes más las nuevas).
- `npx expo-doctor` → todos los checks pasan (sin avisos de `userInterfaceStyle`/`expo-system-ui` ni de versiones).
- `npx expo export --platform android` → bundle OK, con las fuentes incluidas.
- Prueba negativa del test de tokens: cambiar temporalmente `colors.primary` en `tokens.ts` → `npm test` falla nombrando la clave; revertir.
- Prueba negativa de la guarda: añadir `'#ffffff'` en `PlaceholderScreen.tsx` → falla; revertir.
- Manual en el emulador Android (`npx expo start`, Expo Go): recorrer las 4 pestañas comprobando los escenarios 3 a 5; capturas con `adb exec-out screencap -p > docs/evidence/design-theme-tokens/<pestaña>-android.png` (al menos Intake y otra pestaña). Opcional: `adb shell settings put system font_scale 1.3` para comprobar que no hay recortes; después, volver a 1.0.
- E2E: el repo no tiene harness E2E persistente (Maestro llega con `full-cycle-integration-test`); bastan los tests de componente y router más la captura manual.
- iOS: no verificable en este entorno; anotarlo como pendiente.

## Evidence To Capture

- Salida resumida de `./init.sh` (número de suites y tests), `expo-doctor` y `expo export`.
- Resultado de las dos pruebas negativas.
- Rutas de las capturas y descripción breve (fondo, barra, chip mono, botón esmeralda).
- Versiones instaladas de `expo-font`, `expo-system-ui`, `@expo-google-fonts/*` y `yaml`.

## Validator Checklist

- [ ] `src/theme/tokens.ts` coincide con `DESIGN.md` por test (no por copia revisada a ojo) y el test lee el archivo real.
- [ ] Ningún texto < 11px; ningún literal de color fuera de `src/theme/`; ningún `fontWeight` junto a familias personalizadas.
- [ ] La navegación (barra, headers, escena) es oscura; no hay blanco en la captura ni destello en el arranque.
- [ ] Las fuentes se cargan con `useFonts` y el splash, y un fallo de carga no bloquea la app.
- [ ] Solo `Card`, `Chip` y `PrimaryButton` como primitivas nuevas; sin rutas ni pantallas nuevas; sin i18n, SQLite ni dominio.
- [ ] Dependencias Expo añadidas con `npx expo install`; `expo-doctor` en verde.
- [ ] `navigation.test.tsx` conserva sus aserciones originales.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `PROGRESS.md` y `feature_list.json` actualizados con evidencia real.

## Risks

- **`useFonts` en Jest**: `renderRouter('./app')` monta el layout raíz; si `jest-expo` no resuelve `expo-font`, el árbol se queda en `null` y fallan los tests de navegación. Mitigación: el mock explícito descrito en las tareas.
- **Versiones de `@expo-google-fonts/*`**: no van versionadas por el SDK; `npx expo install` instala la última. Comprobar con `expo-doctor`.
- **Literales en español temporales** ("PRÓXIMAMENTE", la prosa y "Plantear un Dilema"): incumplen la regla de i18n igual que los títulos de pestaña, hasta `i18n-es-en`.
- **Botón primario sin acción** en Intake: placeholder deliberado para la captura; lo sustituye `dilemma-draft-capture`.
- **Contraste**: si algún par no llega a 4.5:1, no se cambia el token; se registra y se consulta, porque `DESIGN.md` manda.
- **iOS sin verificar** (no hay macOS).
