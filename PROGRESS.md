# Progress Log

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `bootstrap-expo-app` está `accepted` (validación independiente 2026-11-09).
- Siguiente feature lista: `design-theme-tokens` (dependencias aceptadas; le falta spec).
- Bloqueo actual: ninguno
- Última verificación: 2026-11-09 — `./init.sh` desde `node_modules` vacío: typecheck, lint y 11 tests en verde; app abierta en emulador Android con Expo Go.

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
