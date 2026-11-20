# Progress Log

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `bootstrap-expo-app`, `design-theme-tokens` e `i18n-es-en` están `accepted`.
- Siguiente feature lista: `local-db-schema`.
- Bloqueo actual: ninguno
- Última verificación: 2026-11-20 — `./init.sh` exit 0: typecheck, lint y 10 suites / 90 tests en verde; app en emulador Android con Expo Go cambiando ES/EN sin recargar (capturas en `docs/evidence/i18n-es-en/`).

## Registro de sesiones

### Sesión 001

- Fecha: 2026-11-09
- Objetivo: descubrimiento del producto y harness mínimo.
- Completado: documentos de descubrimiento (`CONTEXT.md`, `DESIGN.md`, `docs/*`, assets de Stitch en `docs/design/source/stitch/`); harness (`AGENTS.md`, `init.sh`, `PROGRESS.md`, `feature_list.json` con 33 features).
- Verificación ejecutada: `./init.sh` (pre-bootstrap) pasa; script de Node valida que `feature_list.json` es JSON válido, que tiene los campos obligatorios, que no hay ids duplicados y que las dependencias no tienen ciclos.
- Evidencia: salida "OK 33 features, ids unique: true".
- Archivos actualizados: los listados arriba.
- Riesgos sin resolver: modelo LLM, plataforma del proxy, recursos de crisis por país y exportación local (ver `docs/risks-and-open-questions.md`).
- Siguiente paso: implementar `bootstrap-expo-app` y sustituir `init.sh` por su variante real.

### Sesión 002

- Fecha: 2026-11-09
- Objetivo: implementar `bootstrap-expo-app` (spec `docs/specs/bootstrap-expo-app.md`).
- Completado: proyecto Expo SDK 58 + TypeScript estricto + Expo Router en la raíz (scaffold `create-expo-app --template tabs` en el scratchpad y copiado a mano; sin repo git anidado). Pestañas Intake/Activas/Revisión/Calibración en `app/(tabs)/` con pantallas placeholder; títulos y orden centralizados en `src/navigation/tabs.ts`. ESLint flat (`eslint-config-expo`, `--max-warnings=0`), Jest (`jest-expo`, `testTimeout` 20 s). Reloj inyectable `src/lib/clock.ts`. `init.sh` bootstrapped. `ARCHITECTURE.md` y `CONSTRAINTS.md` creados; `AGENTS.md` actualizado.
- Verificación ejecutada: `rm -rf node_modules && ./init.sh` → exit 0 (npm ci, typecheck 0 errores, lint 0 problemas, 2 suites / 11 tests). Negativas de `init.sh`: error de tipos → exit 2, warning ESLint → exit 1, test fallido → exit 1. `npx expo-doctor` 20/20. Emulador Android (Medium_Phone_API_36.1, Expo Go 58.0.5) con `npx expo start`: la app carga, muestra las 4 pestañas en orden con Intake por defecto y navega entre ellas (capturas y `uiautomator dump`).
- Evidencia: `feature_list.json` → `bootstrap-expo-app.evidence`.
- Decisiones: sin iconos de pestaña (`tabBarIcon` devuelve `null`) para evitar el glifo de reserva "⏷" que React Navigation pinta y anuncia por accesibilidad; `expo-env.d.ts` es generado y está en `.gitignore` (como en el template); tests en `src/`, nunca en `app/`; se quitaron del template `expo-font`, `expo-symbols`, `expo-web-browser`, `react-native-reanimated`, `react-native-worklets`, el modal, `+html`, `+not-found` y los componentes demo.
- Riesgos sin resolver: etiquetas de pestaña literales en español (incumplen temporalmente la regla i18n; migrar en `i18n-es-en`); `npm audit` reporta 31 vulnerabilidades (1 baja, 30 moderadas) transitivas del toolchain de Expo, sin `npm audit fix --force` para no romper la alineación con el SDK; iOS no verificado (sin macOS); un fallo puntual no reproducido de la suite de navegación mientras el emulador cargaba la máquina (10+ ejecuciones posteriores en verde, también con caché fría), mitigado con `testTimeout` 20 s; `app.json` declara `userInterfaceStyle: "dark"` pero la UI usa el tema claro por defecto hasta `design-theme-tokens`.
- Siguiente paso: validación independiente de `bootstrap-expo-app` (feature-validator).
- Validación independiente (2026-11-09): **accept**. El validador re-ejecutó `./init.sh` desde limpio (exit 0, 11 tests), la prueba negativa de tipos (exit 2), `expo-doctor` 20/20 y `expo export --platform android` OK. Notas no bloqueantes: `react-dom`/`react-native-web` siguen instalados desde el template; tema oscuro pendiente de `design-theme-tokens`.

### Sesión 003

- Fecha: 2026-11-20
- Objetivo: implementar `design-theme-tokens` (spec `docs/specs/design-theme-tokens.md`).
- Completado: módulo de tema `src/theme/` (`tokens.ts`, `fonts.ts`, `navigationTheme.ts`, `index.ts`); fuentes Inter 400/500/600/700 y JetBrains Mono 500 con `useFonts` y splash retenido en `app/_layout.tsx` (si fallan, sigue con fuentes del sistema); `ThemeProvider` + `StatusBar` clara; `screenOptions` oscuros en `app/(tabs)/_layout.tsx`; primitivas `Card`, `Chip`, `PrimaryButton` en `src/components/ui/`; `PlaceholderScreen` con tarjeta, prosa, chip neutro "PRÓXIMAMENTE" y botón opcional (Intake: "Plantear un Dilema", `onPress` vacío con `TODO(dilemma-draft-capture)`); textos en `src/navigation/placeholderCopy.ts`; `app.json` con `backgroundColor` raíz y splash `#10141a` (plugin `expo-font` añadido por `expo install`). `ARCHITECTURE.md` y `CONSTRAINTS.md` actualizados.
- Verificación ejecutada: `./init.sh` exit 0 (5 suites / 38 tests). Negativas: token `primary` alterado -> tokens.test falla nombrando la clave; `'#ffffff'` en `PlaceholderScreen.tsx` -> guarda de colores falla con archivo:línea; ambas revertidas. `npx expo export --platform android` OK con exactamente 5 `.ttf`. `npx expo-doctor` 19/20 (ver riesgos). Emulador Android + Expo Go: capturas de Intake, Activas y Calibración; muestreo de píxeles confirma `#10141a`/`#1c2026`/`#181c22`/`#4edea3`.
- Evidencia: `feature_list.json` -> `design-theme-tokens.evidence`; capturas en `docs/evidence/design-theme-tokens/`.
- Decisiones: dependencias de dev `yaml` (parser del test, la spec lo pide) y `@types/node` (no estaba en la spec: necesario para `fs`/`path` en los tests; se referencia con `/// <reference types="node" />` en los dos tests para no exponer tipos Node a `app/`); fuentes importadas por subruta; en `navigationTheme` `fontWeight: 'normal'` porque React Navigation lo exige; no hizo falta mockear `expo-font` en Jest.
- Riesgos sin resolver: `expo-doctor` falla 1 check por desajustes de parche preexistentes (expo 58.0.23 -> ~58.0.26, expo-constants, expo-linking, expo-router, expo-splash-screen, expo-status-bar, jest-expo) en paquetes que esta feature no toca; arreglar con `npx expo install --check` en una tarea de mantenimiento. Con `font_scale` 1.3 la etiqueta "Calibración" se trunca a "Calibra…" (la etiqueta accesible no cambia); revisar al añadir iconos o en `i18n-es-en`. Ausencia de destello blanco al arrancar solo verificable en build nativa (Expo Go muestra su propio splash). iOS no verificado. Literales temporales en español ("PRÓXIMAMENTE", prosa, "Plantear un Dilema") hasta `i18n-es-en`. `npm audit`: 28 moderadas transitivas del toolchain.
- Resuelto: el tema claro por defecto de React Navigation (riesgo de la sesión 002).
- Siguiente paso: validación independiente de `design-theme-tokens`.
- Validación independiente de `design-theme-tokens` (2026-11-20): **accept**. El validador re-ejecutó `./init.sh` (exit 0, 38 tests) y las dos negativas. No bloqueante: `expo-doctor` 19/20 por deriva de parches de paquetes Expo preexistentes (tarea de mantenimiento `npx expo install --check`); destello blanco solo verificable en build nativa; `@types/node` podría fijarse a `^22`.

### Sesión 004

- Fecha: 2026-11-20
- Objetivo: implementar `i18n-es-en` (spec `docs/specs/i18n-es-en.md`).
- Completado: `src/i18n/` (catálogos `locales/es.ts` fuente y `locales/en.ts` tipado `Catalog`; `language.ts` puro con fallback `en`; `preferenceStorage.ts` en AsyncStorage con clave `antifragile.languagePreference`; `index.ts` con instancia i18next síncrona y store de preferencia con `useSyncExternalStore`; `i18next.d.ts` con claves tipadas). Pantalla `app/ajustes.tsx` con `LanguageSelector` (radios accesibles con indicador relleno) abierta desde `SettingsHeaderButton` en el header de las pestañas; `headerOptions.ts` compartido. Pestañas, placeholders y layouts migrados a `t()`; `placeholderCopy.ts` eliminado. Splash retenido hasta cargar fuentes y preferencia. `jest.setup.ts` con mocks de AsyncStorage y `expo-localization`. Guarda `no-hardcoded-ui-strings.test.ts`. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (3 reglas i18n/AsyncStorage), `docs/risks-and-open-questions.md` (sección Decided).
- Verificación ejecutada: `./init.sh` exit 0 (10 suites / 90 tests). 4 negativas de la spec fallan como se espera y se revierten. `npx expo-doctor` 19/20 (fallo preexistente). Emulador Android + Expo Go: ES por defecto, cambio a EN sin recarga, persistencia tras force-stop, vuelta a sistema, en-US -> EN, fr-FR -> EN; font_scale 1.3 observado.
- Evidencia: `feature_list.json` -> `i18n-es-en.evidence`; capturas en `docs/evidence/i18n-es-en/`.
- Decisiones: instancia propia con `createInstance()` (el default import de i18next disparaba `import/no-named-as-default-member` con `--max-warnings=0`); en `jest.setup.ts` `jest.requireActual` en lugar de `require` (regla `no-require-imports`); la preferencia se lee en `RootLayout` y re-evalúa `getLocales()` en cada arranque; idioma de prueba en el emulador fijado por app con `cmd locale set-app-locales host.exp.exponent` (restaurado a vacío al terminar).
- Riesgos sin resolver: "Calibración"/"Calibration" truncados a "Calibra…" con font_scale 1.3 (pendiente de iconos/diseño); las rutas tipadas viven en `.expo/types` (ignorado) y solo se regeneran con `npx expo start` (sin ese fichero tsc acepta cualquier ruta); la guarda de literales es heurística por línea (no ve texto JSX multilínea ni props con otros nombres); etiquetas accesibles de pestaña ("…, tab, 1 of 4") las genera React Navigation en inglés; `delete-all-data` debe borrar `antifragile.languagePreference`; `expo-doctor` 19/20 por deriva de parches preexistente; iOS no verificado. Durante la sesión un `adb reboot` dejó el emulador offline y hubo que hacer arranque en frío (sin impacto en el repo).
- Siguiente paso: validación independiente de `i18n-es-en`.
- Validación independiente de `i18n-es-en` (2026-11-20): **accept**. El validador re-ejecutó `./init.sh` (exit 0, 90 tests) y las 4 negativas de la spec (revertidas, diff idéntico antes/después); confirmó `PlaceholderScreen.tsx` limpio, la clave `antifragile.languagePreference` y las 7 capturas. No bloqueante: los riesgos ya listados arriba.
