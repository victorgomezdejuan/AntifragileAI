# Feature Implementation Spec: Una Decisión Stale ofrece mantener, revertir o reabrir

## Source Feature

- `id`: stale-reevaluation
- `area`: tracking
- `depends_on`: assumption-checkin (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "Al pasar a Stale aparece la Alerta de Reevaluación; el usuario mantiene (con justificación), revierte (→ Revertida) o reabre (crea un Dilema vinculado)." Verificación: "Tests de las tres transiciones y del vínculo 'reemplaza a'". Notas: "La Decisión original sigue su ciclo hasta la Revisión."

## Goal

Cuando una Decisión en curso (`active`/`pending_review`, sin Resultado Real) tiene la Validez derivada **Stale** (algún Supuesto Clave Roto), la app muestra la **Alerta de Reevaluación** (Activas y Check-in) y una pantalla `/reevaluacion/[id]` con tres respuestas: **mantener** (justificación obligatoria, pasa el gate de crisis; la Decisión sigue Stale con aviso atenuado), **revertir** (Decisión → `reverted`, sale de Activas, se cancela su recordatorio de Check-in; la Revisión a Ciegas sigue programada) o **reabrir** (crea un Dilema `draft` vinculado con `replaces_decision_id`; la Decisión original sigue `active` hasta su Revisión). Cada respuesta queda en un registro append-only `reevaluation` (migración v5).

## Non-Goals

- Revertir o reabrir Decisiones que no estén Stale (el dominio permite revertir desde `active`/`pending_review`, pero esta feature solo lo ofrece desde Stale; ver D3).
- Mostrar la justificación guardada, el historial de Reevaluaciones o el Razonamiento Sellado (Criterio, Confianza, L_max, Pre-mortem, Contención, Barbell, Hechos/Evaluación sellados).
- Copiar Hechos, Evaluación o Supuestos al Dilema reabierto; navegar del Dilema nuevo a la Decisión original.
- Revisión a Ciegas, pestaña Revisión, recordatorio del día 30, Calibración (las Revertidas se revisarán allí: obligación para `blind-review-record`/`review-reminder`).
- Notificación de "pasó a Stale" (la Alerta es en la app); deshacer una Reversión; borrar Decisiones.

## Job Story

Cuando un Supuesto Clave de una decisión comprometida se rompe,
quiero decidir conscientemente si la mantengo, la deshago o la replanteo como un Dilema nuevo,
para no seguir por inercia una decisión cuyo fundamento ya no existe, sin reescribir lo que pensé al comprometerla.

## Users And Permissions

- Usuario único local, con el aviso aceptado (ruta dentro de `Stack.Protected`).

## Decisiones del planner

Sesión no interactiva: opción recomendada; las **[revisión humana]** conviene confirmarlas en la PR.

- **D1 [revisión humana] — Registro v5.** Tabla `reevaluation` (`id`, `decision_id` FK `ON DELETE CASCADE`, `action` CHECK `('maintain','revert','reopen')`, `justification TEXT` (no nula y `trim <> ''` solo si `maintain`, nula en otro caso, CHECK), `dilemma_id` FK a `dilemma` `ON DELETE SET NULL` (CHECK `action = 'reopen' OR dilemma_id IS NULL`; que un `reopen` lleve id al insertar lo exige el repositorio, porque borrar un vinculado descartado lo anula), `created_at` INTEGER; índice `(decision_id, created_at)`; trigger `reevaluation_append_only` que aborta todo `UPDATE` **salvo** el que solo pone `dilemma_id` a `NULL` (el `SET NULL` de la FK al borrar un Dilema descartado desde Intake; sin esa excepción `deleteDiscarded` fallaría — test obligatorio). Más un índice único parcial `dilemma_one_active_replacement ON dilemma (replaces_decision_id) WHERE replaces_decision_id IS NOT NULL AND status <> 'discarded'`. La columna `dilemma.replaces_decision_id` ya existe (v1) y nadie la escribe hoy. Si otra rama mergea antes una v5, renumerar a v6.
- **D2 — Elegibilidad (Stale en curso).** Una Decisión admite Reevaluación si `status IN ('active','pending_review')`, sin `blind_review.recorded_at` y con algún Supuesto `weight='key' AND state='broken'` (equivale a `deriveValidity === 'stale'`; la Validez se sigue derivando, nunca se guarda). Se comprueba en la pantalla y, **dentro de la transacción**, en el `WHERE` de la escritura guardada.
- **D3 [revisión humana] — Las tres acciones solo desde Stale**, repetibles mientras siga Stale y en curso: mantener puede registrarse varias veces (cada una con su justificación); revertir es terminal; reabrir solo si no hay un Dilema vinculado no descartado (si lo hay, la pantalla ofrece abrirlo: `draft` → `/dilema/[id]`, `evaluated` → `/evaluacion/[id]`; `committed` → nota sin botón). Un Dilema vinculado descartado permite reabrir otro.
- **D4 [revisión humana] — Contenido del Dilema reabierto.** Copia del original: texto, arquetipo, idioma y Opciones con su descripción y posición (statu quo incluido, `is_status_quo` y `hidden` iguales, sin traducir). **No** copia Hechos (`facts_confirmed_at` nulo): el contexto ha cambiado y hay que redeclararlos. Tras crearlo se navega a `/dilema/[nuevoId]` (editor de Borradores), que muestra la nota `draft-replaces-note`.
- **D5 [revisión humana] — Justificación de mantener**: 1–500 caracteres tras `trim`; pasa por `hasCrisisSignal` (servicio y pantalla) **antes** de validar y de abrir la transacción: con señal, `CrisisSignalError('local')`, nada se escribe y la pantalla navega a `/recursos-ayuda`. No se vuelve a mostrar en la UI (solo el código de estado).
- **D6 — Escrituras guardadas en una transacción** (`src/tracking/reevaluation.ts`, sin React): `maintainDecision(db, clock, id, justification)`, `revertDecision(db, clock, id)`, `reopenDecision(db, clock, id) → { dilemmaId }`. Primero `reevaluationRepository.insert` guardado (`INSERT … SELECT … WHERE` D2 en SQL, devuelve si escribió; si no, `ReevaluationError('not_eligible')` y ROLLBACK). Revertir: además `decisionRepository.markReverted(id)` (`UPDATE decision SET status='reverted', updated_at WHERE id = ? AND status IN ('active','pending_review') AND NOT EXISTS (blind_review con recorded_at)`; `false` → `state_conflict`). Reabrir: comprueba que no hay vinculado no descartado (`already_reopened`), crea Dilema (`dilemmaRepository.create` con `replacesDecisionId`) y Opciones, e inserta la fila con su `dilemma_id` (el insert de la fila va tras crear el Dilema; su guarda sigue en el `WHERE`). Mismo `created_at` del Clock. Errores `ReevaluationError` con código (`not_found | not_eligible | invalid_justification | already_reopened | state_conflict`) e id, sin contenido.
- **D7 — Efectos colaterales.** Tras revertir, la pantalla llama a `syncCheckinReminders` (cancela `checkin-<id>`: solo `active` es elegible). El Dilema original sigue `committed` (terminal; el trigger lo impide y no hace falta tocarlo). Una Revertida no admite Check-in (ya lo garantiza `admitsCheckin`) y desaparece de Activas (no está en `ACTIVE_DECISION_STATUSES`). Su `blind_review` queda intacta.
- **D8 [revisión humana] — DTOs cerrados.** `ActiveDecisionSummary` gana `reevaluation: 'none' | 'pending' | 'maintained' | 'reopened'` (`none` si no es Stale; si es Stale, la última acción registrada o `pending`). Nuevo `ReevaluationView = { decisionId, dilemmaText, chosenOption, reversibilityClass, brokenKeyAssumptions: { id, text }[], lastAction: 'maintain' | 'reopen' | null, linkedDilemma: { id, status } | null }`: el texto de los Supuestos Clave Rotos es la causa de la Alerta (misma excepción que el Check-in). Ambos exigen actualizar antes la regla del escudo en `CONSTRAINTS.md`.
- **D9 — UI.** Tarjeta de Activas: con `reevaluation !== 'none'` muestra dentro de la tarjeta el bloque `active-decision-reevaluation-<id>` (coral si `pending`: "ALERTA DE REEVALUACIÓN" + texto; neutro atenuado si `maintained`/`reopened`) y un botón **hermano** del `Pressable` (no anidado, por accesibilidad) `active-decision-reevaluate-<id>` (`PrimaryButton` si `pending`, `GhostButton` si atenuado) que hace `router.push('/reevaluacion/[id]')`. Para ello la tarjeta pasa a ser un `View` con el estilo y la banda (`active-decision-band-<id>`) que contiene el `Pressable` `active-decision-<id>` (contenido, navega al Check-in) y la fila de acción. `CheckinScreen`: si la Validez de lo **guardado** es Stale, botón `checkin-reevaluate` junto a `checkin-stale-note` (que se conserva).
- **D10 — `ReevaluationScreen`** (`reevaluation-screen`, ruta `reevaluacion/[id]`): estados `reevaluation-loading`, `reevaluation-unavailable`, `reevaluation-load-error` (alert). Cabecera como el Check-in (chip clase, `STATU QUO`, Opción, Dilema 2 líneas, chip Validez Stale), alerta coral `reevaluation-alert` con la lista `reevaluation-broken-<assumptionId>`, nota de la última acción (`reevaluation-last-maintain`/`-reopen`). Tres `Card`: **Mantener** (`TextField` `reevaluation-justification`, contador, `PrimaryButton` `reevaluation-maintain`, éxito `reevaluation-maintained` polite); **Reabrir** (`GhostButton` `reevaluation-reopen` → `router.replace('/dilema/[id]')`, o `reevaluation-open-linked`, o nota `reevaluation-linked-committed`); **Revertir** (`GhostButton` `reevaluation-revert` → `Alert` Cancelar/Revertir con estilo `destructive`; éxito: estado `reevaluation-reverted` con `GhostButton` "Volver a Activas" `router.dismissTo('/activas')`). Errores `reevaluation-error` (alert) por código. Sin cifras ni `%`.

## Acceptance Scenarios

### Scenario 1: Alerta en Activas y Check-in
Given una Decisión `active` con un Supuesto Clave `broken` y sin Reevaluaciones
When se abre Activas (o se guarda un Check-in que la deja Stale)
Then su tarjeta muestra `active-decision-reevaluation-<id>` (coral) y `active-decision-reevaluate-<id>`, y el Check-in muestra `checkin-reevaluate`; ambos abren `reevaluation-screen`. Una Decisión Fresh/Aging no muestra nada de esto.

### Scenario 2: mantener con justificación
Given la pantalla de Reevaluación de una Decisión Stale
When el usuario escribe "Sigo porque X" y pulsa Mantener
Then se inserta una fila `maintain` con la justificación recortada, la Decisión sigue `active` y Stale, y en Activas el bloque es atenuado (`maintained`, sin coral) con el botón en `GhostButton`. Vacío o > 500 → `invalid_justification` sin escribir.

### Scenario 3: mantener con Señal de crisis
Given una justificación con un patrón de crisis local
When pulsa Mantener
Then se navega a `/recursos-ayuda` y no hay ninguna fila nueva en `reevaluation`.

### Scenario 4: revertir
Given una Decisión Stale `active` con recordatorio `checkin-<id>` y su Revisión a Ciegas programada
When confirma Revertir en el diálogo
Then la Decisión queda `reverted` con fila `revert`, desaparece de Activas, `checkin-<id>` se cancela, `blind_review` sigue igual, el Dilema original sigue `committed` y `/checkin/<id>` muestra "no disponible". Cancelar el diálogo no escribe nada.

### Scenario 5: reabrir (vínculo "reemplaza a")
Given una Decisión Stale cuyo Dilema tiene texto T, arquetipo A y Opciones O1, O2 + statu quo
When pulsa Reabrir
Then se crea un Dilema `draft` con `replaces_decision_id = id`, texto T, arquetipo A, el mismo idioma y las mismas Opciones en el mismo orden, sin Hechos; fila `reopen` con su `dilemma_id`; se abre su editor con `draft-replaces-note`; la Decisión original sigue `active` y Stale, con bloque atenuado `reopened`.

### Scenario 6: reabrir dos veces
Given una Decisión ya reabierta con Dilema vinculado `draft` (o `evaluated`)
When vuelve a la Reevaluación
Then no aparece `reevaluation-reopen` sino `reevaluation-open-linked`, que abre ese Dilema; el servicio lanza `already_reopened` y el índice único rechaza un segundo vinculado no descartado. Si el vinculado está `discarded`, se puede reabrir otro.

### Scenario 7: no elegible / carreras
Given una Decisión Fresh, `reverted`, `reviewed` o con Resultado Real (o un id inexistente)
When se abre `/reevaluacion/<id>` o se llama a cualquiera de los tres servicios
Then la pantalla muestra `reevaluation-unavailable` y los servicios lanzan `not_found`/`not_eligible` sin escribir (también si el estado cambia entre la carga y la escritura: la guarda está en el `WHERE`).

### Scenario 8: borrar todos mis datos
Given filas en `reevaluation` y un Dilema vinculado
When se ejecuta `deleteAllData`
Then la tabla `reevaluation` queda vacía (base recreada en v5).

## Repository Research

### Files Inspected

- `src/db/migrations.ts` (v1–v4: `dilemma.replaces_decision_id` FK `ON DELETE SET NULL`; `decision.status` ya admite `reverted`; `decision_sealed` no cubre `status`/`updated_at`; `dilemma_status_final`), `decisionRepository.ts` (sin transición de estado), `dilemmaRepository.ts`/`records.ts` (`replacesDecisionId` en `create`), `src/db/__tests__/sealed-immutability.test.ts` (borrar Decisión anula el vínculo).
- `src/tracking/{checkin,activeDecisions,reminders,validity,errors,index}.ts`, `components/{CheckinScreen,ActiveDecisionCard,ActiveDecisionsScreen}.tsx`, `app/checkin/[id].tsx`, `app/_layout.tsx`.
- `src/intake/drafts.ts` (`createDraft` abre su propia transacción: no reutilizable dentro de otra), `src/intake/components/DilemmaDraftEditor.tsx` (solo nombre), `src/safety/index.ts`/`errors.ts`, `src/decision/commit.ts` + `CommitCanicaScreen.tsx` (patrón crisis → `/recursos-ayuda`), `src/privacy/__tests__/deleteAllData.test.ts`, `src/i18n/locales/es.ts` (`activas`, `checkin`).
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md` (tracking, db), `docs/domain-model.md` (Decisión, Reevaluación, relación 0..1), `CONTEXT.md`, `DESIGN.md` + `docs/design/source/stitch/3_active_decisions_dashboard.png` ("Re-evaluate" en la tarjeta Stale), `PROGRESS.md`, `docs/specs/checkin-reminders.md`.

### Existing Patterns To Follow

- Escritura guardada en el `WHERE` + transacción única (`changeState`, `checkinRepository.insert`); errores con código sin contenido (`CheckinError`); tabla append-only por trigger (`checkin`).
- Gate de crisis en servicio y pantalla (`commitTextsHaveCrisisSignal`); diálogo `Alert` de descarte (`EvaluationScreen`).
- Flujos `renderRouter` sobre `node:sqlite` con `createFixedClock` y planificador falso (`src/__tests__/assumption-checkin.test.tsx`, `checkin-reminders.test.tsx`).

### Current Gaps

- Ningún escritor de `decision.status`, de `replaces_decision_id` ni almacén para la justificación.

## Technical Approach

1. Migración v5 (D1) + `src/db/reevaluationRepository.ts` (`insert` guardado, `lastAction(decisionId)` de `maintain`/`reopen`, `listByDecision`), `decisionRepository.markReverted`, `dilemmaRepository.getActiveReplacement(decisionId)` (vinculado no descartado). Re-exportar desde `src/db/index.ts`.
2. `src/tracking/reevaluation.ts` (D2, D5, D6) y `ReevaluationError` en `errors.ts`; `loadReevaluation(db, id)` → `ready | unavailable | not_found`. `src/tracking` importa `@/safety` (nueva arista; `src/safety` sigue sin importar nada de la app).
3. `activeDecisions.ts`: campo `reevaluation` (D8). UI D9/D10, ruta `app/reevaluacion/[id].tsx` (mismo `parseId` que el Check-in) y `Stack.Screen` en `Stack.Protected`; nota en el editor de Borradores.
4. i18n ES/EN, docs, tests.

## Expected File Changes

- `src/db/migrations.ts` (v5), `src/db/reevaluationRepository.ts` (nuevo), `decisionRepository.ts`, `dilemmaRepository.ts`, `records.ts`, `index.ts`; tests `src/db/__tests__/{migrations,repositories,sealed-immutability}.test.ts`.
- `src/tracking/reevaluation.ts` (nuevo), `errors.ts`, `activeDecisions.ts`, `index.ts`; `components/ReevaluationScreen.tsx` (nuevo), `ActiveDecisionCard.tsx`, `CheckinScreen.tsx`; tests `src/tracking/__tests__/{reevaluation,activeDecisions}.test.ts`.
- `app/reevaluacion/[id].tsx` (nuevo), `app/_layout.tsx`; `src/intake/components/DilemmaDraftEditor.tsx` (nota `draft-replaces-note`).
- `src/i18n/locales/{es,en}.ts`; `src/__tests__/stale-reevaluation.test.tsx` (nuevo); ajustes mínimos en `active-decisions.test.tsx`/`assumption-checkin.test.tsx` si cambia la estructura de la tarjeta; `src/privacy/__tests__/deleteAllData.test.ts`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (coral solo Stale/acción irreversible; Tarjeta de Decisión con banda 3px; touch ≥ 44; ≥ 11px; familias con peso). Mockup 3 ilustrativo (sin P(RUIN), sin "Archive").
- Estados: tarjeta Stale pendiente/atenuada, Check-in Stale, pantalla de Reevaluación (carga, no disponible, error, formulario, mantenida, revertida, vinculado), nota en el editor. Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: actualizar `src/tracking` (escribe `decision.status` → `reverted`, `reevaluation` y crea Dilemas vinculados; importa `@/safety`), esquema v5 e inventario de datos locales.
- `CONSTRAINTS.md`: actualizar la regla del escudo (`ActiveDecisionSummary.reevaluation`, `ReevaluationView`); nueva regla MUST: `decision.status` solo cambia por `markReverted` desde la Reevaluación con guarda en el `WHERE`; `reevaluation` solo se inserta por sus tres servicios con la guarda D2 en el `INSERT`; justificación por el gate de crisis; como mucho un Dilema vinculado no descartado.
- `docs/domain-model.md`: Reevaluación (D2–D7, relación 0..1 "no descartado"); `docs/architecture/modules.md`: tracking y db. `docs/risks-and-open-questions.md`: decisiones D1–D10. `AGENTS.md`: no necesario.
- `PROGRESS.md`: obligación para `blind-review-record`/`review-reminder`: las Decisiones `reverted` conservan su Revisión a Ciegas y deben listarse y recordarse.

## Product Rules Impact

- Motor determinista / LLM no clasifica: n.a. (no se evalúa nada; el Dilema reabierto se evaluará por el flujo normal).
- Gate Ventana: n.a. (el Dilema reabierto pasa por el mismo gate al comprometerse).
- Razonamiento Sellado inmutable y oculto: **aplica**. `markReverted` solo toca `status`/`updated_at` (fuera de `decision_sealed`); DTOs cerrados (D8); tests de claves exactas de `ActiveDecisionSummary`/`ReevaluationView` y de que la pantalla no muestra Criterio ni Supuestos no rotos.
- Sin probabilidades inventadas: aplica (textos sin cifras ni `%`; test en ES/EN de la pantalla).
- Contenido en el dispositivo: aplica (solo SQLite; ruta con id numérico; errores con código; sin `console`).
- Señales de crisis: **aplica** (justificación, D5; test de servicio y `renderRouter`).
- i18n ES/EN: aplica — claves nuevas `reevaluation.*` (título, alerta, brokenLabel, lastAction.*, maintain.*, reopen.*, revert.* (dialog incl.), reverted.*, unavailable, loadError, errors.*), `activas.card.reevaluation.{pending,maintained,reopened,action}`, `checkin.reevaluate`, `intake.replacesNote`.
- `CONSTRAINTS.md` tocadas: migraciones nuevas (no editar v1–v4), sin funciones de tiempo SQL, parámetros `?`, triggers de sellado intactos, escudo anti-retrospectiva, Validez derivada, gate de crisis, notificaciones solo por `syncCheckinReminders`, `deleteAllData` + test, `withTransaction` no anidado, `Stack.Protected`, coral, i18n.

## Implementation Plan

1. v5 + repositorios + tests de DB (trigger, CHECK, índice único, guardas).
2. Servicio `reevaluation.ts` + tests unitarios de las tres transiciones, guardas y crisis.
3. DTO de Activas + tarjeta + Check-in + pantalla + ruta + nota del editor + i18n.
4. Test `renderRouter`, negativas, docs, emulador.

## Implementation Tasks

- [ ] V5 en `MIGRATIONS`; `reevaluationRepository`; `markReverted`; `getActiveReplacement`.
- [ ] `ReevaluationError`; `loadReevaluation`, `maintainDecision`, `revertDecision`, `reopenDecision`.
- [ ] `ActiveDecisionSummary.reevaluation`; reestructurar `ActiveDecisionCard` (D9) conservando testIDs.
- [ ] `checkin-reevaluate`; `ReevaluationScreen`; `app/reevaluacion/[id].tsx`; `_layout.tsx`; `draft-replaces-note`.
- [ ] i18n ES/EN; tests; `deleteAllData` test; docs (ARCHITECTURE, CONSTRAINTS, domain-model, modules, risks, PROGRESS).

## Verification Plan

- `npx jest src/db src/tracking src/__tests__/stale-reevaluation.test.tsx src/__tests__/active-decisions.test.tsx src/__tests__/assumption-checkin.test.tsx src/privacy` y gate `./init.sh` (exit 0).
- Unit (`reevaluation.test.ts`): escenarios 2–7 a nivel de servicio; rollback (fallo inyectado tras crear el Dilema → ni Dilema ni fila); copia exacta de Opciones; `replaces_decision_id`; Revertida conserva `blind_review`.
- Flujo `renderRouter` (`src/__tests__/stale-reevaluation.test.tsx`): escenarios 1–6 con base `node:sqlite`, `createFixedClock` y planificador falso `granted` (escenario 4 comprueba que se cancela `checkin-<id>`), en ES y un caso en EN.
- DB: migración v4→v5 sobre una base con datos; trigger append-only (y su excepción: descartar y borrar el Dilema vinculado deja la fila `reopen` con `dilemma_id` NULL y el borrado no falla); CHECK de `justification`/`dilemma_id`; índice único parcial.
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: comprometer Canica, Check-in con Clave Roto → alerta; mantener; reabrir (editor con nota); revertir (sale de Activas). Capturas en `docs/evidence/stale-reevaluation/`. Si la base del emulador es de otro esquema, `adb shell pm clear host.exp.exponent`. iOS sin verificar.

### Negative Checks

1. Quitar la condición de Supuesto Clave Roto del `WHERE` del `insert` de `reevaluation` → fallan los tests de "no Stale".
2. Quitar `status IN ('active','pending_review')` de `markReverted` → falla revertir una `reviewed`/`reverted`.
3. Saltarse `hasCrisisSignal` en `maintainDecision` → fallan escenario 3 (servicio y flujo).
4. Quitar `replacesDecisionId` al crear el Dilema reabierto → fallan los tests del vínculo.
5. No llamar a `syncCheckinReminders` tras revertir → falla el escenario 4 del flujo.
6. Añadir `successCriterion` a `ActiveDecisionSummary` o `ReevaluationView` → fallan los tests de claves exactas.
7. Borrar el índice único parcial de v5 → falla el test de segundo vinculado.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), negativas con nº de fallos y árbol idéntico tras revertir, capturas ES/EN en `docs/evidence/stale-reevaluation/`, `evidence.md`.

## Validator Checklist

- [ ] Alcance limitado a la Reevaluación desde Stale; sin mostrar Razonamiento Sellado ni justificación.
- [ ] Escenarios 1–8 cubiertos; flujo `renderRouter` añadido.
- [ ] Guardas en el `WHERE` y transacción única; v5 nueva sin editar v1–v4; Validez nunca persistida.
- [ ] Gate de crisis sobre la justificación; recordatorio cancelado al revertir; `deleteAllData` cubierto.
- [ ] Negativas fallan y se revierten; guardas de color/i18n/literales/pureza en verde.
- [ ] `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/domain-model.md`, `modules.md`, `PROGRESS.md`, `feature_list.json` actualizados.
