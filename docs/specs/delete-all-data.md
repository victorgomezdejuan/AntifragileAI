# Feature Implementation Spec: El usuario borra todos sus datos desde ajustes

## Source Feature

- `id`: delete-all-data
- `area`: privacy
- `depends_on`: [`local-db-schema`, `onboarding-disclaimer`] (ambas `accepted`; comprobado con `node scripts/features.mjs show delete-all-data`, HEAD 9f394d2)
- `status`: not_started (al planificar, 2026-12-08)
- `source`: `feature_list.json`. Verificación exigida: "Test: tras borrar, la base está vacía y no quedan notificaciones programadas".
- Issue GitHub #13, rama `feature/delete-all-data` (worktree propio; otras features avanzan en paralelo).

## Goal

Desde Ajustes, el usuario abre "Borrar todos mis datos", ve qué se borra y que no se puede deshacer, y confirma con un botón explícito. La app borra el fichero `antifragile.db` (todas las entidades de dominio, incluidos Borradores y Hechos, y su WAL) y lo recrea vacío y migrado, cancela todas las notificaciones locales programadas y borra todas las claves de AsyncStorage `antifragile.*` (idioma y aceptación del aviso). Después la app queda como en el primer arranque: onboarding en el idioma del sistema; al aceptar, Intake vacío.

## Decisiones (tomadas en sesión no interactiva; registradas también en `docs/risks-and-open-questions.md`, "Decided")

- **D1. Borrar el fichero, no las filas.** `wipeDatabase()` cierra la conexión, borra `antifragile.db` con `deleteDatabaseAsync` de `expo-sqlite` (en Android borra también `-wal`, `-shm`, `-journal`; exige la conexión cerrada) y vuelve a llamar a `initDatabase()` (base nueva v2 vacía). Motivo: `DELETE FROM` choca con los triggers de sellado (`option_facts_sealed_delete` aborta en Dilemas `committed`; los triggers son intocables por `CONSTRAINTS.md`) y dejaría contenido en páginas libres/WAL. Descartado: `DELETE` + `VACUUM` y `PRAGMA secure_delete`.
- **D2. Notificaciones detrás de una abstracción, sin instalar `expo-notifications`.** Hoy ninguna feature programa notificaciones y la dependencia no está instalada. Se crea `src/notifications/` con la interfaz `NotificationScheduler { cancelAll(): Promise<void> }`, un adaptador por defecto sin efecto (no hay nada programado) y un registro (`getNotificationScheduler`/`setNotificationScheduler`). `checkin-reminders`/`review-reminder` aportarán el adaptador real (`cancelAllScheduledNotificationsAsync`) y deben programar solo por este módulo (nueva regla en `CONSTRAINTS.md`). Motivo: no añadir una dependencia nativa sin uso ni tocar `package.json`/`package-lock.json`, compartidos con otras features en paralelo. Descartado: `npx expo install expo-notifications` ahora.
- **D3. AsyncStorage por prefijo.** Se borran todas las claves que empiezan por `antifragile.` (`getAllKeys` + `multiRemove`), no una lista fija; las ajenas al prefijo no se tocan. Motivo: `CONSTRAINTS.md` ya obliga a prefijar y documentar las claves; el barrido cubre claves que añadan features paralelas. Las dos claves actuales se nombran en el test.
- **D4. El idioma también vuelve a "sistema".** "Estado de primer arranque" incluye la preferencia de idioma; tras borrar, el onboarding sale en el idioma del sistema.
- **D5. Confirmación explícita = pantalla dedicada.** Fila en Ajustes -> ruta protegida `/borrar-datos` con la lista de lo que se borra, el aviso de irreversibilidad, "Cancelar" (ghost) y "Borrar todo" (borde y texto coral, token `components.buttonVentana`, pulsación simple). Dos pasos deliberados y testeables con `renderRouter`. Descartados: `Alert.alert` (difícil de probar y sin estilo de `DESIGN.md`), escribir una palabra (fricción y problemas de i18n) y pulsación larga de 1,2 s (reservada al Botón Ventana y menos accesible).
- **D6. Orden y fallos.** 1) base, 2) notificaciones, 3) AsyncStorage, 4) estado en memoria (`restoreLanguagePreference()` y luego `restoreDisclaimerAcceptance()`, que nunca lanzan y dejan `accepted = false`; el `Stack.Protected` redirige a `/onboarding`). Se para en el primer fallo y lanza `DeleteAllDataError` con `step` (`database` | `notifications` | `storage`), sin contenido. La base va primero porque guarda el contenido sensible; si falla, nada más cambia. La aceptación se borra la última: el usuario solo sale de la app si todo fue bien. Reintentar es idempotente. Si `wipeDatabase` falla tras cerrar, intenta `initDatabase()` para que la app siga funcionando y relanza.

## Non-Goals

- Instalar `expo-notifications`, pedir permisos o programar notificaciones (`checkin-reminders`, `review-reminder`).
- Exportación/backup de datos, borrado selectivo de un Dilema o Decisión (`dilemma-discard` u otras).
- Borrar datos fuera del dispositivo (no existen: sin cuenta ni servidor; el proxy no guarda nada).
- Cambiar el esquema o las migraciones, o relajar triggers de sellado.
- Rediseñar Ajustes (solo se añade una fila).
- Telemetría del borrado (`beta-anonymous-events`).

## Job Story

Cuando quiero dejar de usar AntifragileAI o empezar de cero,
quiero borrar todo lo que la app guarda sobre mí con una confirmación clara,
para estar seguro de que no queda nada de mis Dilemas en el dispositivo.

## Users And Permissions

- Usuario local único (sin cuenta). Solo con el aviso aceptado llega a Ajustes y a `/borrar-datos` (gate `Stack.Protected`).

## Acceptance Scenarios

### Escenario 1: borrado completo
Given aviso aceptado, idioma `en` guardado, un Borrador con Hechos confirmados, un Dilema `committed` con Decisión, Supuesto y Revisión a Ciegas, y 2 notificaciones programadas (planificador falso)
When abre Ajustes -> "Borrar todos mis datos" y pulsa "Borrar todo"
Then todas las tablas de usuario de `antifragile.db` tienen 0 filas, `PRAGMA user_version` es la última de `MIGRATIONS`, no quedan notificaciones programadas, no queda ninguna clave `antifragile.*` en AsyncStorage, y la app muestra `/onboarding` en el idioma del sistema (es-ES en Jest).

### Escenario 2: tras borrar, la app vuelve a funcionar
Given el escenario 1 terminado
When acepta el aviso
Then llega a `/` e Intake muestra "Aún no tienes borradores…"; crear un Borrador funciona sobre la base nueva.

### Escenario 3: cancelar no borra nada
Given datos y claves como en el escenario 1
When abre `/borrar-datos` y pulsa "Cancelar"
Then vuelve a `/ajustes` y la base, las claves y las notificaciones siguen intactas.

### Escenario 4: fallo al borrar la base
Given `deleteExpoSqliteDatabase` falla
When pulsa "Borrar todo"
Then sigue en `/borrar-datos` con el error "No se pudieron borrar todos los datos. Inténtalo de nuevo." (`accessibilityLiveRegion`), el botón se rehabilita, las claves y las notificaciones siguen intactas, la base sigue abierta y usable (el Borrador aparece en Intake) y el error no contiene texto del usuario.

### Escenario 5: fallo en notificaciones o AsyncStorage
Given `cancelAll` (o `multiRemove`) falla
When pulsa "Borrar todo"
Then se muestra el mismo error y la app no sale al onboarding (la aceptación sigue); reintentar con éxito completa el borrado.

### Escenario 6: deep link sin aviso aceptado
Given sin aceptación
When se abre `/borrar-datos`
Then redirige a `/onboarding`.

## Repository Research

### Files Inspected

- `app/_layout.tsx` — gate `Stack.Protected`, arranque (`initDatabase`, `restoreLanguagePreference`, `restoreDisclaimerAcceptance`).
- `app/ajustes.tsx`, `src/components/SettingsLinkRow.tsx`, `src/components/SettingsHeaderButton.tsx` — Ajustes ya existe (idioma + "Aviso y privacidad").
- `src/db/index.ts` (`initDatabase` memoizada, `getDatabase`, `resetDatabaseForTests`), `src/db/expoSqliteDatabase.ts` (único import de `expo-sqlite`), `src/db/connection.ts` (`DATABASE_NAME`), `src/db/migrations.ts` (triggers de sellado; `option_facts_sealed_delete`), `src/db/transaction.ts`, `src/db/testing/*`.
- `node_modules/expo-sqlite/build/SQLiteDatabase.d.ts` (`deleteDatabaseAsync(name, directory?)`) y `android/.../SQLiteModule.kt`/`SQLiteHelpers.kt` (exige conexión cerrada: `DeleteDatabaseException`; borra `-wal/-shm/-journal`; `DatabaseNotFoundException` si no existe).
- `src/onboarding/index.ts`, `src/onboarding/disclaimerStorage.ts`, `src/i18n/index.ts`, `src/i18n/preferenceStorage.ts` — stores de módulo y claves.
- `jest.setup.ts` — mock de `@/db/expoSqliteDatabase` y AsyncStorage.
- `src/__tests__/settings-language.test.tsx`, `src/__tests__/dilemma-draft.test.tsx` (patrón de base en fichero temporal y "reinicio").
- `src/components/ui/*`, `src/theme/tokens.ts` (`components.buttonVentana`, `colors.tertiary`), `DESIGN.md` (coral = acciones irreversibles).
- `package.json` — `expo-notifications` **no** instalado. `feature_list.json`: `checkin-reminders` y `review-reminder` programarán notificaciones.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`.

### Existing Patterns To Follow

- Servicio sin React en `src/<feature>/` + componente en `src/<feature>/components/` + ruta fina en `app/` (referencia `src/intake/`).
- Errores con código y sin contenido (`DraftValidationError`).
- Store de módulo + `useSyncExternalStore` (aviso e idioma): `restore*()` relee y notifica.
- Tests de flujo con `await renderRouter('./app', …)` y `await fireEvent.*`.

### Current Gaps

- No hay módulo de notificaciones ni dependencia; no hay forma de cerrar y borrar la base; `jest.setup.ts` no mockea un borrado.

## Technical Approach

1. **`src/db/expoSqliteDatabase.ts`**: `deleteExpoSqliteDatabase(name = DATABASE_NAME)` -> `deleteDatabaseAsync(name)`.
2. **`src/db/index.ts`**: `wipeDatabase(): Promise<SqlDatabase>`: espera `initPromise` si existe; si hay base, `PRAGMA wal_checkpoint(TRUNCATE)` (best effort), pone `database = null` e `initPromise = null` **antes** de `close()` (nadie usa la conexión cerrada), `close()`, `deleteExpoSqliteDatabase(DATABASE_NAME)`, `return initDatabase()`. Si `close`/borrado falla: `await initDatabase().catch(() => undefined)` y relanza el error original.
3. **`src/notifications/`**: `scheduler.ts` (interfaz + `noopNotificationScheduler`), `index.ts` (registro `getNotificationScheduler`, `setNotificationScheduler`), `testing/fakeNotificationScheduler.ts` (`createFakeNotificationScheduler()` con `schedule(id)`, `scheduled()`, `cancelAll()`; solo tests). Sin React.
4. **`src/privacy/deleteAllData.ts`**: `deleteAllData(): Promise<void>` con el orden de D6; `src/privacy/errors.ts`: `DeleteAllDataError` (`code: 'delete_failed'`, `step`); el mensaje solo nombra el paso. `APP_STORAGE_PREFIX = 'antifragile.'`. `console.warn` solo en `__DEV__` y solo con el paso.
5. **`src/privacy/components/DeleteAllDataScreen.tsx`**: `ScrollView` con intro, lista de 3 elementos, aviso de irreversibilidad (coral solo en el botón), footer fijo con `GhostButton` "Cancelar" (`router.back()`) y botón destructivo "Borrar todo" (`accessibilityRole="button"`, `accessibilityHint`, alto >= 44, `components.buttonVentana`). Estado `idle | deleting | error`; durante el borrado el botón se deshabilita y dice "Borrando…". En éxito no navega: lo hace el guard (contingencia solo si `renderRouter` no redirige: `router.replace('/onboarding')`, documentar en `PROGRESS.md`).
6. **Rutas**: `app/borrar-datos.tsx` fina; declarada en `app/_layout.tsx` dentro de `Stack.Protected guard={accepted}` con `title: t('deleteData.title')`. `app/ajustes.tsx`: `SettingsLinkRow` `settings.deleteDataLink` -> `/borrar-datos`, `testID="settings-delete-data-link"`, debajo de "Aviso y privacidad".
7. **`jest.setup.ts`**: añadir `deleteExpoSqliteDatabase: jest.fn(async () => undefined)` al mock existente (una línea; con `:memory:` reabrir ya da una base nueva).

## Expected File Changes

- `src/db/expoSqliteDatabase.ts`, `src/db/index.ts` — modify (borrado y `wipeDatabase`).
- `src/notifications/scheduler.ts`, `src/notifications/index.ts`, `src/notifications/testing/fakeNotificationScheduler.ts` — create.
- `src/privacy/deleteAllData.ts`, `src/privacy/errors.ts`, `src/privacy/index.ts`, `src/privacy/components/DeleteAllDataScreen.tsx` — create.
- `app/borrar-datos.tsx` — create; `app/ajustes.tsx`, `app/_layout.tsx` — modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` — modify (solo claves nuevas).
- `jest.setup.ts` — modify (una línea en el mock).
- Tests: `src/db/__tests__/wipe-database.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/delete-all-data.test.tsx` — create.
- Docs: ver "Durable Documentation Impact"; `feature_list.json` (solo esta entrada) y `PROGRESS.md`.
- **No** cambian: `package.json`, `package-lock.json`, `src/db/migrations.ts`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (coral `tertiary` = acciones irreversibles; botones 8 px; acción principal abajo; mínimo 44 pt; texto >= 11 px). Sin mockup Stitch específico; no hace falta artefacto nuevo.
- Estados: Ajustes con fila nueva; `/borrar-datos` en reposo, borrando y error. Colores solo de `@/theme`.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — línea de estado; `src/privacy/` y `src/notifications/` en capas; inventario de datos locales: borrado por prefijo, notificaciones vía `NotificationScheduler`.
- `CONSTRAINTS.md`: update — (a) **MUST** programar y cancelar notificaciones locales solo a través de `src/notifications` (`NotificationScheduler`); `expo-notifications` se importará solo en su adaptador; (b) **MUST** que todo almacén local nuevo (clave, fichero, base, SecureStore) quede cubierto por `deleteAllData` y su test; ajustar la regla de AsyncStorage para decir que `delete-all-data` borra todas las `antifragile.*`.
- `AGENTS.md`: not needed (no cambia el flujo de agentes).
- `docs/architecture/modules.md`: update — rutas `ajustes`/`borrar-datos`, `src/privacy/`, `src/notifications/`, `wipeDatabase`/`deleteExpoSqliteDatabase`, mock en "Configuración de tests".
- `docs/risks-and-open-questions.md`: update (hecho por el planner: D1–D6 y riesgos).
- `docs/domain-model.md`, `CONTEXT.md`, `docs/technical-discovery.md`: not needed.

## Product Rules Impact

- Motor Heurístico determinista: n.a. (no se toca `src/engine/`).
- Ventana sin Pre-mortem/Plan de Contención/L_max: n.a.
- Razonamiento Sellado inmutable: **aplica** — no se relajan triggers ni se añade ningún `UPDATE`/`DELETE` de filas selladas; el borrado es del fichero completo (D1). Guarda: `sealed-immutability.test.ts` sigue verde sin cambios.
- Sin probabilidades inventadas: n.a. (no se muestran cifras).
- Contenido del Dilema solo en el dispositivo: **aplica** — el borrado elimina el fichero y su WAL; `DeleteAllDataError` y los logs llevan solo el paso. Guarda: test de que el mensaje/JSON del error no contiene el texto sembrado.
- Crisis: n.a.
- i18n ES/EN: **aplica** — claves nuevas: `settings.deleteDataLink`, `deleteData.title`, `deleteData.intro`, `deleteData.items.content`, `deleteData.items.preferences`, `deleteData.items.reminders`, `deleteData.irreversible`, `deleteData.confirm`, `deleteData.confirmHint`, `deleteData.deleting`, `deleteData.cancel`, `deleteData.error`. Guardas: `catalogs.test.ts`, `no-hardcoded-ui-strings.test.ts`, typecheck.
  - ES: "Borrar todos mis datos"; "Se borrará todo lo que AntifragileAI guarda en este dispositivo:"; "Tus Dilemas, Borradores, Hechos, Decisiones, Supuestos y Revisiones."; "Tu preferencia de idioma y la aceptación del aviso."; "Los recordatorios programados."; "No se puede deshacer: no hay ninguna copia en un servidor. La app volverá a la pantalla de bienvenida."; "Borrar todo"; "Borra todos tus datos de este dispositivo para siempre"; "Borrando…"; "Cancelar"; "No se pudieron borrar todos los datos. Inténtalo de nuevo."
  - EN: "Delete all my data"; "Everything AntifragileAI keeps on this device will be deleted:"; "Your Dilemmas, Drafts, Facts, Decisions, Assumptions and Reviews."; "Your language preference and the acceptance of the notice."; "Scheduled reminders."; "This can't be undone: there is no copy on any server. The app will go back to the welcome screen."; "Delete everything"; "Permanently deletes all your data from this device"; "Deleting…"; "Cancel"; "Not all data could be deleted. Try again."

Reglas de `CONSTRAINTS.md` tocadas: `expo-sqlite` solo en `expoSqliteDatabase.ts`; no importar `src/db/testing/` desde la app (el planificador falso vive en `src/notifications/testing/`, misma regla); triggers de sellado intactos; migraciones publicadas intactas; AsyncStorage con prefijo `antifragile.`; toda ruta nueva dentro de `Stack.Protected guard={accepted}`; colores de `@/theme` y coral solo en la acción irreversible; sin `fontWeight` con Inter; texto >= 11 px; todo texto por `t()`; contenido del Dilema fuera de logs/errores; `await` con `renderRouter`/`fireEvent`; dependencias con `npx expo install` (no se añade ninguna).

## Implementation Plan

1. Base: `deleteExpoSqliteDatabase` + `wipeDatabase` + mock en `jest.setup.ts` + `wipe-database.test.ts`.
2. `src/notifications/` (interfaz, noop, registro, falso).
3. `src/privacy/` servicio + error + tests unitarios.
4. UI: claves i18n, pantalla, ruta, fila en Ajustes, `_layout.tsx`; test de flujo.
5. Negativas, `./init.sh`, emulador, docs, `feature_list.json` (solo esta entrada) y `PROGRESS.md` (borrar la obligación `delete-all-data` de "Pendientes"; añadir la de `checkin-reminders`/`review-reminder`: adaptador `expo-notifications` de `NotificationScheduler`).

## Implementation Tasks

- [ ] `deleteExpoSqliteDatabase` y `wipeDatabase` (orden: checkpoint, olvidar memo, close, delete, init; recuperación en fallo).
- [ ] `wipe-database.test.ts`: con `openExpoSqliteDatabase` sobre un fichero temporal (patrón de `dilemma-draft.test.tsx`) y `deleteExpoSqliteDatabase` mockeado a `fs.rmSync` del fichero y sus `-wal/-shm`: tras `wipeDatabase` la base nueva está vacía y en la última versión; `close` ocurre antes del borrado; `getDatabase()` devuelve la conexión nueva; si el borrado falla, relanza y `getDatabase()` sigue usable con los datos.
- [ ] `src/notifications/*` y test mínimo del registro (por defecto noop; `setNotificationScheduler` lo sustituye).
- [ ] `deleteAllData` + `DeleteAllDataError`; `deleteAllData.test.ts` (escenarios 1, 4, 5 a nivel de servicio, clave ajena `third.party` intacta, ninguna tabla con filas recorriendo `sqlite_master` sin `sqlite_%`, error sin contenido sembrado, `restoreDisclaimerAcceptance()` -> `false`, idioma `system`).
- [ ] Claves ES/EN, `DeleteAllDataScreen`, `app/borrar-datos.tsx`, fila en Ajustes, `_layout.tsx`.
- [ ] `src/__tests__/delete-all-data.test.tsx` con escenarios 1–6 (planificador falso vía `setNotificationScheduler`, restaurado en `afterEach`).
- [ ] Docs duraderos, evidencia, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/db/__tests__/wipe-database.test.ts src/privacy src/__tests__/delete-all-data.test.tsx` en verde.
- Gate: `./init.sh` (check de `feature_list.json` + `npm run typecheck` + `npm run lint` + `npm test`); guardas `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults` y `sealed-immutability` verdes sin tocarlas.
- Flujo: `src/__tests__/delete-all-data.test.tsx` (`renderRouter`) cubre la verificación de la feature ("tras borrar, la base está vacía y no quedan notificaciones programadas").
- Dispositivo (Android emulator + Expo Go, `npx expo start --android`): crear un Borrador con Hechos; Ajustes -> "Borrar todos mis datos" (captura ES `01-confirm-es.png`); cambiar a EN y repetir (`02-confirm-en.png`); "Cancelar" vuelve a Ajustes; "Delete everything" -> onboarding en idioma del sistema (`03-onboarding-after-delete.png`); aceptar -> Intake vacío (`04-intake-empty.png`); cerrar Expo Go y reabrir el proyecto: sigue vacío y sin onboarding (la nueva aceptación persiste). Capturas en `docs/evidence/delete-all-data/`. iOS no verificado (sin macOS). Las notificaciones reales no se pueden verificar (no hay ninguna programada hasta `checkin-reminders`).

### Negative Checks

Aplicar, ejecutar, ver fallar, revertir (anotar nº de tests que fallan) y comprobar `git diff` idéntico:

1. Quitar la llamada a `cancelAll()` en `deleteAllData` -> fallan el test de servicio y el de flujo ("no quedan notificaciones").
2. Quitar `deleteExpoSqliteDatabase` de `wipeDatabase` -> falla `wipe-database.test.ts` (los datos siguen en el fichero).
3. Llamar al borrado antes de `close()` -> falla el test de orden.
4. Filtrar solo `antifragile.languagePreference` en vez del prefijo -> fallan servicio y flujo (no vuelve a `/onboarding`).
5. Hacer el paso AsyncStorage antes que la base (con la base fallando) -> falla el escenario 4 (claves borradas).
6. Sacar `borrar-datos` de `Stack.Protected guard={accepted}` -> falla el escenario 6.
7. Borrar `deleteData.confirm` de `en.ts` -> fallan `catalogs.test.ts` y el typecheck.
8. Incluir el texto del Dilema en el mensaje de `DeleteAllDataError` -> falla el test de privacidad del error.

`./init.sh` sigue siendo un gate no bloqueante y no arranca Metro ni emuladores.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultados de las 8 negativas, capturas de `docs/evidence/delete-all-data/`, y en `PROGRESS.md` la sesión con el riesgo residual de notificaciones reales.

## Riesgos abiertos

- Sin `expo-notifications`, "cancelar notificaciones" solo se verifica contra la abstracción; si `checkin-reminders` programa sin `src/notifications`, el borrado no las cancelaría (mitigado con la regla de `CONSTRAINTS.md`).
- iOS: `deleteDatabaseAsync` no revisado en código nativo iOS (sidecars WAL); el checkpoint `TRUNCATE` previo lo mitiga. Sin verificar por falta de macOS.
- Borrado parcial si falla un paso intermedio (D6): mensaje de error y reintento idempotente.
- Pantallas montadas bajo Ajustes (Intake en las pestañas) no usan la base durante el borrado: no tienen foco; al volver del onboarding se remontan. Si una feature futura escribe en segundo plano, debe tolerar `DatabaseNotReadyError` durante `wipeDatabase`.
- Almacenes futuros fuera de AsyncStorage/SQLite (p. ej. token anónimo de `llm-proxy-extraction` en SecureStore) deben añadirse a `deleteAllData` (regla nueva en `CONSTRAINTS.md`).

## Validator Checklist

- [ ] Solo esta feature; sin `expo-notifications` ni cambios de `package*.json`, esquema o triggers.
- [ ] Escenarios 1–6 cubiertos por tests y en verde; `./init.sh` exit 0.
- [ ] `wipe-database.test.ts` usa un fichero real y prueba el borrado y el orden close -> delete -> init.
- [ ] Negativas 1–8 ejecutadas y revertidas, árbol idéntico.
- [ ] Ruta en `Stack.Protected`, textos por `t()` ES/EN, coral solo en "Borrar todo", colores de `@/theme`.
- [ ] Errores y logs sin contenido del usuario.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md` actualizados; capturas en `docs/evidence/delete-all-data/`.
- [ ] `feature_list.json` (solo esta entrada) y `PROGRESS.md` correctos; guardas sin relajar.
