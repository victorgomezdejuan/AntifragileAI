# Feature Implementation Spec: Las entidades de dominio se persisten en SQLite local con migraciones

## Source Feature

- `id`: local-db-schema
- `area`: persistence
- `depends_on`: [`bootstrap-expo-app`] (accepted)
- `status`: not_started (al planificar, 2026-11-20; HEAD 869e659)
- `source`: `feature_list.json`

## Goal

Crear la base de persistencia local: un fichero SQLite en el dispositivo (`expo-sqlite`), un mecanismo de migraciones versionado que crea/actualiza el esquema al arrancar **antes de ocultar el splash**, el esquema v1 de Dilema, Opción, Decisión, Supuesto (con historial) y Revisión a Ciegas, y repositorios finos para crear, leer y borrar esas cinco entidades. El Razonamiento Sellado y el Resultado Real registrado se protegen con triggers en la propia base. Todo es testeable con `npm test` en Node, sin dispositivo.

## Decisiones

- **Librería en dispositivo**: `expo-sqlite` (SDK 58, incluido en Expo Go) con `npx expo install expo-sqlite`. Fichero `antifragile.db` (constante `DATABASE_NAME`). Sin ORM.
- **Interfaz `SqlDatabase`** (`src/db/types.ts`), única puerta al SQL; ningún código fuera de `src/db/expoSqliteDatabase.ts` importa `expo-sqlite`:
  ```ts
  type SqlValue = string | number | null;
  interface RunResult { changes: number; lastInsertRowId: number }
  interface SqlDatabase {
    exec(sql: string): Promise<void>;                       // varias sentencias, sin parámetros
    run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
    getFirst<T>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
    getAll<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
    close(): Promise<void>;
  }
  ```
  `withTransaction(db, fn)` (`src/db/transaction.ts`) es común a ambos adaptadores: `exec('BEGIN IMMEDIATE')` → `fn()` → `COMMIT`, o `ROLLBACK` y relanza.
- **Adaptador de tests**: `node:sqlite` (`DatabaseSync`, integrado en Node ≥ 22.13, SQLite 3.51) en `src/db/testing/nodeSqliteDatabase.ts` (`createNodeSqliteDatabase(path = ':memory:')`). Sin dependencias nuevas ni binarios nativos. **Verificado al planificar** (fuera del repo): bajo el preset `jest-expo` del repo abre la base, ejecuta triggers con `RAISE(ABORT, …)` y lee `PRAGMA user_version`; `tsc --noEmit` y `eslint --max-warnings=0` aceptan `import { DatabaseSync } from 'node:sqlite'`. Node emite un `ExperimentalWarning` en la salida de Jest: se acepta, no es un fallo. Se descarta `better-sqlite3` (compilación nativa en Windows) y `sql.js` (WASM, dependencia extra); un mock no probaría SQL real ni triggers.
- **Jest de pantallas**: `jest.setup.ts` mockea `@/db/expoSqliteDatabase` para que `openExpoSqliteDatabase` devuelva `createNodeSqliteDatabase(':memory:')` (con `require` dentro de la factoría). Así `app/_layout.tsx` ejecuta las migraciones reales en los tests de navegación.
- **Configuración de conexión** (`configureConnection(db)` en `src/db/connection.ts`, la llaman ambos adaptadores al abrir): `PRAGMA foreign_keys = ON;` y, solo en dispositivo, `PRAGMA journal_mode = WAL;`.
- **Migraciones**: `PRAGMA user_version` (sin tabla de migraciones). `src/db/migrations.ts` exporta `MIGRATIONS: readonly { version: number; sql: string }[]` (v1 = esquema de abajo). `runMigrations(db, migrations = MIGRATIONS): Promise<{ from: number; to: number }>`: valida que las versiones son contiguas desde 1; lee `user_version`; si es mayor que la última, lanza `DatabaseVersionError` sin tocar nada (base de una versión futura); aplica cada migración pendiente **en su propia transacción** junto con `PRAGMA user_version = N` (es transaccional en SQLite): si una falla, se revierte y `user_version` queda en la última aplicada. Idempotente: con la base al día no ejecuta nada. Las migraciones publicadas nunca se editan; los cambios van en una versión nueva.
- **Arranque**: `src/db/index.ts` expone `initDatabase(): Promise<SqlDatabase>` (memoizada: abre, configura y migra una sola vez) y `getDatabase(): SqlDatabase` (lanza `DatabaseNotReadyError` si se llama antes). `app/_layout.tsx` llama a `initDatabase()` en paralelo a fuentes y preferencia de idioma; `ready = fontsReady && prefsLoaded && dbSettled`. En `__DEV__` registra `console.info('[db] schema v<from> -> v<to>')` (nunca contenido). Si `initDatabase` falla: se oculta el splash y se muestra `StartupErrorScreen` (texto i18n `startup.databaseError.title/body` en ES y EN, sin reintentar; el usuario reinicia). No se queda en blanco ni continúa con la base rota.
- **Identificadores**: `INTEGER PRIMARY KEY AUTOINCREMENT` (sin reutilizar ids tras borrar: las notificaciones futuras guardan ids de Decisión). Sin UUID ni `expo-crypto`.
- **Tiempo**: columnas `*_at` / `scheduled_for` en `INTEGER` (epoch ms) escritas por los repositorios con `clock.now().getTime()`. **Ningún** `DEFAULT CURRENT_TIMESTAMP`, `datetime()`, `strftime()`, `julianday()`, `unixepoch()` ni `'now'` en el SQL; lo vigila un test.
- **Nombres**: tablas/columnas y TS en inglés `snake_case`/`camelCase`; los códigos de enumeración guardados son ingleses salvo los nombres propios de Taleb (`ventana`/`canica`). Booleanos `INTEGER` con `CHECK (x IN (0,1))`.
- **Hechos Extraídos y Evaluación**: **sin tabla en v1**. El borrador de Hechos y la Evaluación vigente los añadirá `facts-manual-form`/`evaluation-screen` como migración v2+, cuando exista su tipo TS (lo define `engine-reversibility-rule`). Lo que se sella se copia a la Decisión como JSON (`sealed_facts_json`, `sealed_evaluation_json`), de modo que el sellado no depende de tablas editables.
- **Validez, estado de Revisión e I_s**: derivados, no se guardan columnas para ellos.
- **Preferencia de idioma**: sigue en AsyncStorage (`antifragile.languagePreference`); no se migra a SQLite. El contenido de los Dilemas solo vive en este fichero local.

## Esquema v1

| Tabla | Columnas (todas `NOT NULL` salvo indicación) | Restricciones y triggers |
| --- | --- | --- |
| `dilemma` | `id`, `text`, `archetype` (null), `language` `('es','en')`, `status` `('draft','evaluated','committed','discarded')`, `replaces_decision_id` (null, FK `decision` ON DELETE SET NULL), `created_at`, `updated_at` | Trigger: `status` no sale de `committed`/`discarded`; `text` no cambia si `OLD.status = 'committed'`. |
| `option` | `id`, `dilemma_id` (FK CASCADE), `position`, `description`, `is_status_quo` (0/1), `hidden` (0/1), `created_at` | `UNIQUE(dilemma_id, position)`; índice único parcial: una Opción statu quo por Dilema. Trigger: no `UPDATE` si el Dilema está `committed`. |
| `decision` | `id`, `dilemma_id` (UNIQUE, FK CASCADE), `chosen_option_id` (FK `option`, NO ACTION), `reversibility_class` `('ventana','canica')`, `success_criterion`, `initial_confidence` (0–100 entero), `l_max`, `pre_mortem` (null), `containment_plan` (null), `barbell_safe` (null), `barbell_bet` (null), `sealed_facts_json`, `sealed_evaluation_json`, `engine_version`, `committed_at`, `status` `('active','pending_review','reviewed','archived','reverted')`, `updated_at` | `CHECK`: si `ventana` → `pre_mortem` y `containment_plan` no nulos ni vacíos; `barbell_safe`/`barbell_bet` ambos nulos o ambos no nulos. Trigger `BEFORE UPDATE OF <todas salvo status, updated_at>` → `RAISE(ABORT, 'sealed_reasoning_immutable')`. |
| `assumption` | `id`, `decision_id` (FK CASCADE), `position`, `text`, `weight` `('key','secondary')`, `state` `('intact','weakened','broken')`, `created_at`, `updated_at` | `UNIQUE(decision_id, position)`. Trigger `BEFORE UPDATE OF decision_id, position, text, weight, created_at` → `RAISE(ABORT, 'sealed_reasoning_immutable')`. |
| `assumption_change` | `id`, `assumption_id` (FK CASCADE), `from_state`, `to_state` (mismos códigos), `source` `('checkin','manual')`, `changed_at` | Solo inserción: trigger que aborta cualquier `UPDATE`. |
| `blind_review` | `id`, `decision_id` (UNIQUE, FK CASCADE), `scheduled_for`, `recorded_at` (null), `actual_outcome` (null), `fulfillment` (null, `('met','partial','not_met')`), `unforeseen_shocks_json` (null), `revealed_at` (null) | `CHECK`: `recorded_at`, `actual_outcome`, `fulfillment` todos nulos o todos no nulos; `revealed_at IS NULL OR recorded_at IS NOT NULL`. Triggers: `scheduled_for` inmutable; si `OLD.recorded_at IS NOT NULL`, no cambian `recorded_at`/`actual_outcome`/`fulfillment`/`unforeseen_shocks_json` (`'actual_outcome_immutable'`); si `OLD.revealed_at IS NOT NULL`, no cambia `revealed_at`. |

Índices además de los implícitos: `option(dilemma_id)`, `assumption(decision_id)`, `assumption_change(assumption_id)`, `decision(status)`, `blind_review(scheduled_for)`. `DELETE` siempre permitido (el usuario puede borrar; cascada a hijos). Las reglas de recuento (2–4 Supuestos, ≥ 1 Clave) son del gate de compromiso, no de la base.

## Non-Goals

- Pantallas, flujos de captura/compromiso/check-in/revisión, notificaciones.
- Operaciones de actualización de estado (Dilema, ciclo de Decisión, Supuesto, registro/revelado de Revisión): las añaden sus features. Los repositorios de esta feature solo crean, leen, listan por padre y borran.
- Tablas de Hechos Extraídos y Evaluación (ver Decisiones), Motor Heurístico, cálculo de I_s.
- `delete-all-data`, exportación JSON, cifrado, backup, sincronización.
- Mover la preferencia de idioma a SQLite. E2E en dispositivo (no hay harness E2E).

## Job Story

Cuando registro Dilemas y Decisiones en AntifragileAI,
quiero que sigan ahí al cerrar y reabrir la app, sin cuenta ni servidor,
para poder revisarlos a ciegas al cabo de 30 días con mi razonamiento intacto.

## Users And Permissions

- Usuario anónimo único del dispositivo. Sin roles. Los datos no salen del dispositivo.

## Acceptance Scenarios

### Scenario 1: Migración desde base vacía
Given una base nueva (`user_version = 0`)
When se ejecuta `runMigrations`
Then devuelve `{ from: 0, to: 1 }`, `user_version = 1` y `sqlite_master` contiene las 6 tablas, los índices y los triggers del esquema v1.

### Scenario 2: Idempotencia y versión futura
Given una base ya en v1 con datos → `runMigrations` devuelve `{ from: 1, to: 1 }` y los datos siguen.
Given `user_version = 99` → lanza `DatabaseVersionError` y no modifica la base.
Given una lista de migraciones de prueba cuya v2 tiene SQL inválido → lanza, `user_version` sigue en 1 y no queda ningún objeto parcial de v2.
Given una lista con versiones no contiguas (1, 3) → lanza antes de aplicar nada.

### Scenario 3: Repositorios
Given un reloj fijo y la base migrada
When creo un Dilema con dos Opciones (una statu quo), una Decisión, tres Supuestos y su Revisión a Ciegas
Then cada `get…`/`list…` devuelve los mismos valores (camelCase, booleanos `boolean`, fechas en ms del reloj fijo, JSON parseado)
And al borrar el Dilema desaparecen en cascada sus Opciones, Decisión, Supuestos, cambios y Revisión; al borrar una Decisión desaparecen sus Supuestos y Revisión.

### Scenario 4: Integridad
Then insertar una Opción con `dilemma_id` inexistente falla (FK activas); una segunda Opción statu quo en el mismo Dilema falla; una Decisión `ventana` sin Pre-mortem falla; `initial_confidence = 101` falla.

### Scenario 5: Razonamiento Sellado inmutable en la base
Given una Decisión comprometida
When se ejecuta SQL crudo `UPDATE decision SET pre_mortem = 'x'` (o `initial_confidence`, `sealed_evaluation_json`, `success_criterion`, …)
Then falla con `sealed_reasoning_immutable` y el valor no cambia
And `UPDATE decision SET status = 'reverted', updated_at = ?` funciona
And `UPDATE assumption SET text = …` falla, `SET state = 'broken'` funciona; `UPDATE assumption_change` falla
And en `blind_review`: fijar `revealed_at` sin `recorded_at` falla; tras registrar, cambiar `actual_outcome` o `fulfillment` falla; registrar con los tres campos a la vez funciona. Los repositorios no exponen ninguna función que edite estos campos.

### Scenario 6: Persistencia entre aperturas
Given una base en fichero temporal (`os.tmpdir()`) con un Dilema creado
When se cierra, se reabre con `createNodeSqliteDatabase(ruta)` y se migra
Then `runMigrations` devuelve `{ from: 1, to: 1 }` y el Dilema se lee igual. El fichero se borra en `afterEach`.

### Scenario 7: Arranque
Given la app arranca (test `renderRouter` con el adaptador mockeado)
Then la primera pantalla aparece solo tras `initDatabase()` y los tests de navegación/idioma existentes siguen en verde.
Given `openExpoSqliteDatabase` rechaza → se muestra el texto de `startup.databaseError.title` en ES (y EN con idioma inglés), no las pestañas.

## Repository Research

### Files Inspected
- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`, `CONTEXT.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md`, `docs/specs/i18n-es-en.md`.
- `app/_layout.tsx` — splash gateado por fuentes + preferencia; aquí se añade la base.
- `src/lib/clock.ts` — `Clock`, `createFixedClock`, `DAY_MS`.
- `jest.setup.ts`, `package.json` (jest-expo, `setupFiles`), `tsconfig.json` (`@/*`, `types: ["jest"]`), `eslint.config.js`, `init.sh`.
- `node_modules/jest-expo/src/preset/withTypescriptMapping.js` — mapea `@/*` en Jest, por lo que `jest.mock('@/db/…')` resuelve.
- `npm view expo-sqlite@58` — existe 58.0.x para el SDK. Node local: v22.23.1.

### Existing Patterns To Follow
- `app/` solo rutas; código y tests en `src/` con alias `@/`. Tests en `src/**/__tests__/` (no poner helpers ahí: Jest los trataría como tests; por eso el adaptador va en `src/db/testing/`).
- Dependencias con `npx expo install`. Tiempo solo vía `Clock`. Texto de UI solo vía `t()` con clave en `es.ts` y `en.ts`; las guardas `no-hardcoded-ui-strings` y `no-hardcoded-colors` escanean `src/` (evitar literales `title:`/`label:` con texto en código de `src/db/`).

### Current Gaps
- No hay `expo-sqlite`, ni `src/db/`, ni tipos de dominio. No hay harness E2E.

## Technical Approach

`src/db/` es la capa de persistencia; no importa React. Repositorios como factorías `create<X>Repository(db: SqlDatabase, clock: Clock)` con funciones `create`, `getById`, `listBy<Padre>` y `delete`; entradas y salidas son tipos de `src/db/records.ts` (`DilemmaRecord`, `NewDilemma`, …) con `id`/fechas numéricas y booleanos `boolean`. Mapeo fila ↔ registro dentro de cada repositorio; JSON con `JSON.stringify`/`JSON.parse` (el contenido JSON es opaco para esta capa). `createDecision` recibe la Decisión y la inserta; insertar Decisión + Supuestos + Revisión de forma atómica lo orquestará `commit-canica-decision` con `withTransaction`. Todas las sentencias con parámetros `?`, nunca interpolación de valores.

## Expected File Changes

- `package.json`, `package-lock.json` — modify; `expo-sqlite` vía `npx expo install`; `"engines": { "node": ">=22.13" }` (requisito de `node:sqlite`).
- `app.json` — modify solo si `expo install` añade el plugin.
- `src/db/{types.ts,connection.ts,transaction.ts,migrations.ts,expoSqliteDatabase.ts,index.ts,records.ts,errors.ts}` — create.
- `src/db/{dilemmaRepository,optionRepository,decisionRepository,assumptionRepository,blindReviewRepository}.ts` — create (`assumptionRepository` también lee `assumption_change` por Supuesto; no escribe cambios).
- `src/db/testing/nodeSqliteDatabase.ts` — create.
- `src/db/__tests__/{migrations.test.ts,repositories.test.ts,sealed-immutability.test.ts,persistence.test.ts,no-db-time-defaults.test.ts}` — create.
- `jest.setup.ts` — modify (mock de `@/db/expoSqliteDatabase`).
- `app/_layout.tsx` — modify (gate del splash + pantalla de error).
- `src/components/StartupErrorScreen.tsx` — create; `src/i18n/locales/{es,en}.ts` — modify (`startup.databaseError.{title,body}`).
- `src/__tests__/startup-database.test.tsx` — create (escenario 7).

## Visual Design Impact

- UI: solo `StartupErrorScreen` (estado de fallo). Fuente `DESIGN.md`: fondo `background`, `headlineSm`/`bodyLg` en `onSurface`/`onSurfaceVariant`, margen 16, sin coral, sin artefacto nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — sección `src/db/` (interfaz `SqlDatabase`, adaptadores, migraciones por `user_version`, `initDatabase` en el gate del splash, mock en `jest.setup.ts`, fichero `antifragile.db` como único almacén de entidades).
- `CONSTRAINTS.md`: update — MUST NOT importar `expo-sqlite` fuera de `src/db/expoSqliteDatabase.ts`; MUST NOT editar una migración publicada (añadir versión nueva); MUST NOT usar defaults de tiempo de SQLite (fechas desde `Clock`); MUST usar parámetros `?`; MUST NOT relajar los triggers de sellado sin cambiar `docs/domain-model.md`.
- `AGENTS.md`: not needed — flujo sin cambios.
- `docs/risks-and-open-questions.md`: update — en Decided: SQLite con `user_version`, ids autoincrementales, Hechos/Evaluación diferidos a v2+ con sellado por JSON en Decisión.

## Implementation Plan

1. `npx expo install expo-sqlite`; `npx expo-doctor`.
2. Interfaz, `connection.ts`, `transaction.ts`, adaptador `node:sqlite` (TDD con test mínimo).
3. `migrations.ts` + `migrations.test.ts` (escenarios 1–2) y guarda de defaults de tiempo.
4. `records.ts` + cinco repositorios + tests (escenarios 3–4, 6).
5. Triggers/CHECK + `sealed-immutability.test.ts` (escenario 5).
6. Adaptador Expo, `index.ts`, mock en `jest.setup.ts`, gate en `app/_layout.tsx`, `StartupErrorScreen` + claves i18n + test (escenario 7).
7. Documentación durable, `./init.sh`, prueba en emulador, evidencia.

## Verification Plan

- `./init.sh` (typecheck, lint, test) exit 0; los 90 tests previos siguen pasando.
- Guarda negativa 1: añadir temporalmente `DEFAULT CURRENT_TIMESTAMP` a una columna de v1 → `no-db-time-defaults.test.ts` falla citando la migración; revertir.
- Guarda negativa 2: comentar temporalmente el trigger de `decision` → `sealed-immutability.test.ts` falla; revertir.
- `npx expo-doctor` sin problemas nuevos.
- Manual en emulador Android con Expo Go (`npx expo start`): primer arranque muestra en Metro `[db] schema v0 -> v1` y la app llega a las pestañas; forzar cierre y reabrir → `[db] schema v1 -> v1`, sin errores. La persistencia de entidades en dispositivo no es observable sin UI todavía; queda cubierta por `persistence.test.ts` (mismo SQL) y se verificará de extremo a extremo con `dilemma-draft-capture`.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), nombres de los tests nuevos, resultado de las dos guardas negativas, salida de `expo-doctor`, líneas de log `[db]` de los dos arranques en emulador. Registrar en `feature_list.json` (`evidence`) y `PROGRESS.md`.

## Validator Checklist

- [ ] Solo `src/db/expoSqliteDatabase.ts` importa `expo-sqlite`; los tests usan `node:sqlite` real, no un mock de SQL.
- [ ] Migración v1 aplicada en transacción con `user_version`; idempotente; versión futura y fallo parcial cubiertos.
- [ ] Sin defaults de tiempo en SQL; repositorios usan `Clock`.
- [ ] Triggers y CHECK del esquema presentes y probados con SQL crudo; repositorios sin edición de campos sellados.
- [ ] Splash espera a la base; fallo muestra `StartupErrorScreen` i18n ES/EN.
- [ ] Sin pantallas ni operaciones de features posteriores; sin tablas de Hechos/Evaluación.
- [ ] Docs durables actualizadas; evidencia registrada; `./init.sh` verde.
