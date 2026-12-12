# Feature Implementation Spec: Al día 30 el usuario registra el Resultado Real sin ver su razonamiento

## Source Feature

- `id`: blind-review-record
- `area`: review
- `depends_on`: commit-canica-decision (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "A partir del día 30 la Decisión pasa a Pendiente de revisión; el usuario registra Resultado Real, Cumplimiento y shocks imprevistos mientras el Razonamiento Sellado permanece oculto." Verificación: "Test con reloj simulado: no disponible el día 29, disponible el día 30" y "Test: el Razonamiento Sellado no se renderiza antes del registro". Notas: "Referencia visual: 4_blind_retrospective_audit.png. También aplica a Decisiones Revertidas. Revisión tardía siempre disponible."

## Goal

La pestaña **Revisión** deja de ser un marcador de posición: lista las Revisiones a Ciegas **Disponibles** (desde `scheduled_for`, día 30 en ms fijos, sin límite posterior), **Programadas** (con los días que faltan) y **Registradas** (pendientes de revelar). Desde una Disponible, la pantalla `/revisar/[id]` permite registrar, una sola vez y de forma irreversible, el **Resultado Real** (texto), el **Cumplimiento** del Criterio de Éxito (cumplido / parcial / no cumplido) y los **shocks imprevistos** (0–3 textos), sin mostrar el Razonamiento Sellado. Aplica igual a Decisiones `active`, `pending_review` y `reverted`. Al registrar, una Decisión en curso pasa a `reviewed`; una Revertida sigue `reverted`. La transición `active → pending_review` se escribe con una actualización guardada al arrancar y al abrir Revisión, pero toda la lógica deriva la disponibilidad de `scheduled_for` y el Reloj (nunca del estado guardado).

## Non-Goals

- Revelar el Razonamiento Sellado o compararlo con el Resultado Real, editar el Resultado Real (lo cubre `blind-review-reveal`; aquí el registro ya es inmutable por trigger).
- Notificación del día 30 (`review-reminder`), marca de Revisión pendiente en Activas o aviso de notificaciones denegadas para Revisiones.
- Índice de Sobreconfianza, pestaña Calibración, eventos de beta.
- Archivar Decisiones (`archived`), borrar Decisiones, Revisiones a 60/90 días.
- Migración de esquema (ver D5) o almacén nuevo.

## Job Story

Cuando han pasado 30 días (o más) desde que comprometí una decisión,
quiero dejar constancia de lo que realmente ocurrió y de si cumplí mi criterio antes de ver qué confianza y qué razonamiento tenía,
para que mi memoria no reescriba lo que pensé y mi calibración se mida con honestidad.

## Users And Permissions

- Usuario único local con el aviso aceptado (rutas dentro de `Stack.Protected`).

## Decisiones del planner

Sesión no interactiva: opción recomendada; las **[revisión humana]** conviene confirmarlas en la PR.

- **D1 [revisión humana] — El Criterio de Éxito SÍ se muestra en el formulario de registro.** El Cumplimiento es "del Criterio de Éxito" (`CONTEXT.md`); sin verlo el usuario juzgaría contra lo que hoy cree que era el éxito (mover la portería = sesgo retrospectivo). `CONTEXT.md` define el Razonamiento Sellado como Evaluación, Hechos, Pre-mortem y Confianza Inicial (el Criterio no está), pero la regla del escudo de `CONSTRAINTS.md` lo lista: el implementer **MUST** actualizar antes esa regla con la excepción `BlindReviewView.successCriterion`. **Nunca** se muestran Confianza Inicial, Supuestos (texto, peso o estado), L_max, Pre-mortem, Plan de Contención, partes del Barbell, Hechos ni Evaluación sellados, `engineVersion` ni la justificación de mantener. Alternativa si la PR lo rechaza: quitar el campo del DTO y su render (un cambio local) y revertir la excepción.
- **D2 [revisión humana] — Sin Barra Barbell en Revisión** (cierra D5 de `decision-barbell-structure` para Revisión): el formulario a ciegas muestra lo mínimo para reconocer la Decisión; `hasBarbell` no entra en ningún DTO de `src/review`.
- **D3 — Disponibilidad derivada.** Disponible ⇔ `blind_review.recorded_at IS NULL` y `now >= scheduled_for` (`scheduled_for = committed_at + 30·DAY_MS`, ya sellado) y Decisión `active`/`pending_review`/`reverted`. Sin límite superior (revisión tardía). Día 29 (o `scheduled_for − 1 ms`) no disponible; día 30 exacto disponible. Función pura `isReviewAvailable(scheduledFor, recordedAt, now)` y `daysUntilAvailable(scheduledFor, now) = ceil((scheduledFor − now)/DAY_MS)`.
- **D4 [revisión humana] — Quién escribe `pending_review`.** `promoteDueReviews(db, clock)` (`src/review`) ejecuta **un** `UPDATE` guardado `decisionRepository.markPendingReviewDue(now)`: `SET status='pending_review', updated_at=? WHERE status='active' AND EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = decision.id AND r.recorded_at IS NULL AND r.scheduled_for <= ?)` (devuelve el número de filas). Se llama al arrancar (`app/_layout.tsx`, antes de `syncCheckinReminders`, con las mismas condiciones) y al enfocar la pestaña Revisión; nunca lanza (en desarrollo solo un código). Nunca toca `reverted`. Como la lógica es derivada (D3), el estado guardado es informativo y un fallo del `UPDATE` no bloquea el registro.
- **D5 — Sin migración (v6 no se usa).** Las columnas, CHECK y triggers de `blind_review` existen desde v1 (`blind_review_outcome_immutable` ya impide editar el Resultado Real). Los escritores nuevos comprueban estado en el `WHERE` de su propia escritura y dentro de una transacción.
- **D6 — Registro (`recordBlindReview(db, clock, decisionId, input)`).** Orden: (1) `assertId`; (2) gate de crisis `hasCrisisSignal([actualOutcome, ...shocks])` **antes** de validar y de abrir la transacción → `CrisisSignalError('local')`, nada se escribe; (3) validación pura `validateBlindReviewInput`: `actualOutcome` 1–1000 tras `trim` (`invalid_outcome`), `fulfillment ∈ {met, partial, not_met}` sin valor por defecto (`invalid_fulfillment`), `shocks`: se recortan, los vacíos se descartan, como mucho 3 (`too_many_shocks`) y cada uno ≤ 160 (`shock_too_long`); (4) en **una** transacción: Decisión existente (`not_found`), `blindReviewRepository.record(decisionId, { recordedAt: now, actualOutcome, fulfillment, unforeseenShocks }, now)` = `UPDATE blind_review SET recorded_at, actual_outcome, fulfillment, unforeseen_shocks_json WHERE decision_id = ? AND recorded_at IS NULL AND scheduled_for <= ? AND EXISTS (decision d con d.id = blind_review.decision_id AND d.status IN ('active','pending_review','reverted'))`; si no escribe, se relee para devolver `already_recorded` / `not_available` / `not_eligible` y ROLLBACK; (5) si la Decisión estaba `active`/`pending_review`, `decisionRepository.markReviewed(id)` (`SET status='reviewed', updated_at WHERE id = ? AND status IN ('active','pending_review') AND EXISTS (review registrada)`; `false` → `state_conflict` y ROLLBACK). Una `reverted` no cambia de estado. Shocks como JSON `string[]` (`[]` = "ninguno"; nunca `NULL` tras registrar). `recorded_at` = Reloj (fecha real, también tardía). `BlindReviewError` con código e id, sin contenido.
- **D7 [revisión humana] — Recordatorios de Check-in.** `isReminderEligible(db, decision, now)` (`src/tracking/reminders.ts`) añade `now < review.scheduledFor`: una Decisión con la Revisión vencida ya es "Pendiente de revisión" aunque su `status` siga `active`, así que deja de tener recordatorio de Check-in y chip `checkinDue` (coherente con D3 de `checkin-reminders`) sin depender de D4. Tras registrar, la pantalla llama a `syncCheckinReminders` (como tras revertir). No se programa ninguna notificación nueva (`review-reminder`).
- **D8 [revisión humana] — DTOs cerrados (`src/review/blindReview.ts`).** `BlindReviewSummary = { decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, isReverted, availability: 'available' | 'scheduled' | 'recorded', daysUntilAvailable: number | null }` (solo `scheduled` lleva días). `BlindReviewView = { decisionId, dilemmaText, chosenOption, reversibilityClass, isReverted, dayNumber, successCriterion }` (`dayNumber = floor((now − committedAt)/DAY_MS)`, entero). `loadBlindReview` → `not_found | scheduled { daysUntilAvailable } | recorded | not_eligible | ready { view }`; los estados no `ready` no llevan contenido. Tests de claves exactas.
- **D9 — Lista (`listBlindReviews(db, clock)`).** Incluye Decisiones `active`/`pending_review`/`reverted` sin Resultado Real (Disponibles por `scheduled_for ASC`; Programadas por `scheduled_for ASC`) y las registradas no reveladas (`revealed_at IS NULL`, Decisión `reviewed`/`reverted`, por `recorded_at DESC`). Excluye `archived`. Revertidas llevan chip `REVERTIDA` neutro.
- **D10 — UI.** Pestaña `app/(tabs)/revision.tsx` → `BlindReviewListScreen` (`review-screen`, header `Revisión` con `accessibilityRole="header"`, `useFocusEffect`: `promoteDueReviews` y después `listBlindReviews`): secciones `review-section-available|scheduled|recorded`, tarjetas `review-item-<decisionId>` (chip clase, `STATU QUO` si aplica, Opción, Dilema 2 líneas, chip `REVERTIDA`; Disponible y Registrada pulsables → `/revisar/[id]`; Programada no pulsable con "Disponible en {{count}} días"), vacío `review-empty`, error `review-load-error`. Ruta nueva `app/revisar/[id].tsx` → `BlindReviewScreen` (`blind-review-screen`): cabecera (clase, Opción, Dilema, "Día {{day}}", chip `REVERTIDA`), bloque escudo `blind-review-shield` ("Tu razonamiento original está oculto hasta que registres lo que ocurrió", sin hash ni cifras), Criterio `blind-review-criterion` (D1), `TextField` `blind-review-outcome` con contador, selector `blind-review-fulfillment-met|partial|not_met` (`accessibilityRole="radio"`, `accessibilityState.checked`, sin valores numéricos, sin coral en "No cumplido"), shocks `blind-review-shock-<i>` (hasta 3, `GhostButton` `blind-review-add-shock`, quitar `blind-review-remove-shock-<i>`), `PrimaryButton` `blind-review-submit` → validación y crisis en pantalla (crisis → `router.push('/recursos-ayuda')` sin escribir) → `Alert` de confirmación ("Registrar es definitivo", Cancelar / Registrar) → `recordBlindReview` → `syncCheckinReminders` → estado `blind-review-recorded` (polite: "Resultado Real registrado; podrás compararlo con tu razonamiento original más adelante" + `GhostButton` "Volver a Revisión"). Estados `blind-review-loading`, `blind-review-scheduled` (con días), `blind-review-already-recorded`, `blind-review-unavailable`, `blind-review-error` (alert, por código). Coral prohibido aquí salvo el chip de clase Ventana.

## Acceptance Scenarios

### Scenario 1: día 29 no, día 30 sí (reloj simulado)
Given una Decisión comprometida en T (Revisión `scheduled_for = T + 30 d`)
When el Reloj marca T + 29 d (y T + 30 d − 1 ms)
Then `listBlindReviews` la da `scheduled` (1 día), `loadBlindReview` → `scheduled`, `recordBlindReview` → `not_available` sin escribir y `promoteDueReviews` no cambia nada.
When el Reloj marca T + 30 d exacto
Then es `available`, se puede registrar y `promoteDueReviews` la pasa a `pending_review`.

### Scenario 2: registro feliz de una Decisión en curso
Given una Revisión Disponible
When el usuario escribe el Resultado Real, elige "Parcial", añade un shock, pulsa Registrar y confirma el diálogo
Then `blind_review` queda con `recorded_at` = Reloj, texto recortado, `fulfillment='partial'`, `["shock"]`; la Decisión pasa a `reviewed`, sale de Activas, se cancela `checkin-<id>` y la lista la muestra en Registradas.

### Scenario 3: Revertida y revisión tardía
Given una Decisión `reverted` con la Revisión vencida hace 200 días
Then aparece en Disponibles con chip `REVERTIDA`; al registrar sigue `reverted` y su `blind_review` queda registrada. `promoteDueReviews` nunca la toca.

### Scenario 4: Razonamiento Sellado oculto (centinelas)
Given una Decisión con centinelas en L_max, Pre-mortem, Contención, partes del Barbell, Supuestos, textos de L_max/Upside de los Hechos, justificación de mantener y Confianza Inicial 87
When se renderizan la lista, el formulario, el diálogo y el estado registrado
Then no aparece ningún centinela, ni "87", ni `%`, ni la Barra Barbell; sí aparecen la Opción, el Dilema y el Criterio (D1).

### Scenario 5: crisis
Given el formulario
When el Resultado Real o un shock contiene una Señal de crisis
Then se navega a `/recursos-ayuda`, no se muestra el diálogo ni se escribe nada (y el servicio lanza `CrisisSignalError` si se le llama directamente).

### Scenario 6: validación y doble registro
Given el formulario
When el texto está vacío, falta el Cumplimiento, hay 4 shocks o uno > 160
Then error por código sin escribir. Given una Revisión ya registrada, `recordBlindReview` → `already_recorded` sin cambios (y el trigger sigue abortando cualquier `UPDATE` directo).

### Scenario 7: ES/EN y deep link
Given idioma EN
Then lista y formulario en inglés; `/revisar/abc` o un id inexistente muestran `blind-review-unavailable`.

## Repository Research

### Files Inspected

- `src/db/migrations.ts` — `blind_review` v1 (CHECK todo-o-nada, triggers `blind_review_schedule_immutable`, `blind_review_outcome_immutable`, `blind_review_revealed_immutable`), `decision.status` CHECK incluye `pending_review`/`reviewed`.
- `src/db/blindReviewRepository.ts` — solo `create/getById/getByDecision/delete`; `unforeseenShocks` ya se parsea de JSON.
- `src/db/decisionRepository.ts` — `listByStatus`, `markReverted` (patrón de `UPDATE` guardado con `NOT EXISTS` sobre `blind_review`).
- `src/db/records.ts`, `src/db/testing/fixtures.ts` (`canicaDecision`, `committedDecision`, `FIXED_NOW`).
- `src/tracking/reminders.ts` (`isReminderEligible`, `syncCheckinReminders`), `src/tracking/activeDecisions.ts` (usa `isReminderEligible` para `checkinDue`), `src/tracking/reevaluation.ts` y `components/ReevaluationScreen.tsx` (patrón de servicio + errores por código + gate de crisis + `Alert` + sync), `src/tracking/index.ts`.
- `app/(tabs)/revision.tsx` (placeholder), `app/_layout.tsx` (rutas protegidas, sync al arrancar), `app/reevaluacion/[id].tsx` (`parseId`).
- `src/__tests__/navigation.test.tsx` (pestaña Revisión debe seguir mostrando header "Revisión"), `src/__tests__/stale-reevaluation.test.tsx` (centinelas, fake scheduler, `Alert` spy, fetch mock).
- `src/lib/clock.ts` (`DAY_MS`, `createFixedClock`), `src/safety/index.ts` (`hasCrisisSignal`, `CrisisSignalError`), `src/privacy/deleteAllData.ts`.
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/domain-model.md` (máquinas de estado de Decisión y Revisión), `CONTEXT.md`, `PROGRESS.md` (obligaciones), `docs/design/source/stitch/4_blind_retrospective_audit.png`.

### Existing Patterns To Follow

- Servicio sin React + escrituras guardadas en el `WHERE` dentro de `withTransaction` (sin anidar) y error de dominio con código (`ReevaluationError`).
- Pantallas con `getDatabase()` + `systemClock`; tests de integración siembran con `createFixedClock` en fechas relativas a la hora real (p. ej. `Date.now() − 31·DAY_MS`) o con `jest.setSystemTime` si el implementer lo prefiere (justificarlo).
- `parseId` en la ruta; estados `loading/unavailable/error`; `Alert` espiado en tests.

### Current Gaps

- No hay módulo `src/review`, ni escritores de `recorded_at`, `pending_review` o `reviewed`.
- Integración: las pantallas usan `systemClock` (no inyectable en `renderRouter`); el test día 29/30 se hace con reloj fijo en unitarios y con fechas sembradas relativas en integración.

## Technical Approach

Módulo nuevo `src/review` (importa `@/db`, `@/lib`, `@/safety`; sus componentes importan `@/tracking` solo para `syncCheckinReminders`; `src/review` no importa `src/decision`, `src/intake`, `src/llm` ni `src/engine`; `src/tracking` no importa `src/review`). `schedule.ts` puro (D3), `blindReview.ts` (lista, carga, `promoteDueReviews`, `validateBlindReviewInput`, `recordBlindReview`), `errors.ts` (`BlindReviewError`). Repositorios: `blindReviewRepository.record`, `decisionRepository.markPendingReviewDue` y `markReviewed`. UI según D10. Ajuste en `isReminderEligible` (D7).

## Expected File Changes

- `src/db/blindReviewRepository.ts` — modify; `record(...)` guardado (D6); comentario actualizado.
- `src/db/decisionRepository.ts` — modify; `markPendingReviewDue(now)`, `markReviewed(id)`.
- `src/db/__tests__/repositories.test.ts` — modify; guardas de las tres escrituras (día 29/30, reverted, ya registrada, trigger).
- `src/review/{schedule,blindReview,errors,index}.ts` — create.
- `src/review/__tests__/{schedule,blindReview}.test.ts` — create (reloj simulado, DTO claves exactas, transacción, crisis, Revertida, tardía).
- `src/review/components/{BlindReviewListScreen,BlindReviewCard,BlindReviewScreen,FulfillmentSelector}.tsx` — create.
- `app/(tabs)/revision.tsx` — modify (usa `BlindReviewListScreen`); `app/revisar/[id].tsx` — create; `app/_layout.tsx` — modify (ruta `revisar/[id]` en `Stack.Protected`, título `review.form.title`; `promoteDueReviews` al arrancar).
- `src/tracking/reminders.ts`, `src/tracking/activeDecisions.ts`, `src/tracking/__tests__/reminders.test.ts` (y `activeDecisions.test.ts` si aplica) — modify (D7).
- `src/i18n/locales/es.ts`, `en.ts` — bloque `review.*`.
- `src/__tests__/blind-review-record.test.tsx` — create (`renderRouter`).
- `src/__tests__/navigation.test.tsx` — solo si el header de Revisión cambia (no debería).

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes) y `4_blind_retrospective_audit.png` (ilustrativo: tarjeta de la Decisión, escudo anti-retrospectiva, 01 Resultado Real, 02 Cumplimiento, 03 shocks). Del mockup **no** se toma: hash "ENCRYPTED_PAYLOAD", rojo en "worse", chips de categorías de shock predefinidas, botón "Reveal", I_s, nada de la mitad inferior.
- Componentes existentes: `Card`, `Chip`, `TextField`, `PrimaryButton`, `GhostButton`. Selector de Cumplimiento segmentado como el de Check-in (neutro/primario). Texto ≥ 11px, fuentes sin `fontWeight`.
- Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — módulo `src/review` y su dirección de dependencias; ruta `revisar/[id]` y pestaña Revisión; inventario de datos (escritores de `blind_review.recorded_*`, `decision.status` `pending_review`/`reviewed`, sin migración).
- `CONSTRAINTS.md`: update — (a) regla del escudo: añadir `BlindReviewSummary`/`BlindReviewView` cerrados con la excepción del Criterio (D1) y sin Barbell (D2), tests que la vigilan; (b) regla de `decision.status`: escritores permitidos `markReverted`, `markPendingReviewDue` (solo desde `promoteDueReviews`) y `markReviewed` (solo dentro de `recordBlindReview`); (c) regla nueva: el Resultado Real se registra solo con `recordBlindReview` → `blindReviewRepository.record` con las guardas de D6 en el `WHERE` y en una transacción; (d) regla del gate de crisis: añadir Resultado Real y shocks.
- `AGENTS.md`: not needed.
- `docs/architecture/modules.md`: update (sección `src/review`, rutas). `docs/domain-model.md`: update (concreción de la Revisión: disponibilidad derivada, D4, D6, D1). `docs/risks-and-open-questions.md`: añadir entrada de decisiones D1–D10. `CONTEXT.md`: not needed.

## Product Rules Impact

- Motor determinista / LLM no clasifica: n.a. (no se usa Motor ni LLM; sin red: el test falla si se llama a `fetch`).
- Ventana sin Pre-mortem/Contención/L_max: n.a. (no se compromete nada).
- Razonamiento Sellado inmutable y oculto: **aplica** — DTOs cerrados con claves exactas, test de centinelas en lista/formulario/registrado (Scenario 4), sin funciones de edición; triggers de `blind_review` y `decision_sealed` intactos. Excepción explícita D1 (Criterio) en `CONSTRAINTS.md`.
- Sin probabilidades inventadas: **aplica** — sin `%` ni cifras de confianza; Cumplimiento sin 1/0,5/0 en la UI; solo enteros de días.
- Contenido fuera del dispositivo: **aplica** — todo en `antifragile.db`; errores y `console` solo con códigos; ruta solo con id numérico; sin red.
- Señales de crisis: **aplica** — Resultado Real y shocks por `hasCrisisSignal` en servicio y pantalla antes de escribir (Scenario 5).
- i18n ES/EN: **aplica** — claves nuevas bajo `review.*`: `list.{sections.available,sections.scheduled,sections.recorded,empty.title,empty.body,availableIn,loadError,recordedNote}`, `card.{reverted,statusQuo}`, `form.{title,day,shieldTitle,shieldBody,criterionLabel,outcomeLabel,outcomeHint,fulfillmentLabel,fulfillment.met,fulfillment.partial,fulfillment.not_met,shocksLabel,shocksHint,addShock,removeShock,submit,confirmTitle,confirmBody,confirmCancel,confirmRecord,recorded,backToList,scheduled,alreadyRecorded,unavailable,loadError}`, `errors.<código>` (lista final la fija el implementer; mismas claves y placeholders en ES y EN).

Reglas de `CONSTRAINTS.md` tocadas: `Clock` inyectado; SQL con `?`; sin funciones de tiempo SQLite; migraciones (ninguna nueva); triggers de sellado `blind_review_*` (no se relajan); escudo anti-retrospectiva; escritores de `decision.status`; gate de crisis; notificaciones solo por `src/notifications` y sin tocar otros prefijos; `deleteAllData` (sin almacén nuevo: cubierto por `wipeDatabase`); no anidar `withTransaction`; rutas en `Stack.Protected`; nada en `app/` salvo rutas; tokens y coral; i18n; contenido no fuera de `antifragile.db`.

## Implementation Plan

1. Actualizar `CONSTRAINTS.md` (escudo con D1/D2, escritores de `status`, registro, gate) y `docs/domain-model.md`.
2. Repositorios + tests de guardas.
3. `src/review` (puro + servicio + errores) con tests de reloj simulado, DTOs, transacción, crisis.
4. D7 en `src/tracking` con sus tests.
5. UI, rutas, i18n, `promoteDueReviews` al arrancar.
6. Test `renderRouter`, negativas, docs restantes, emulador y evidencia.

## Implementation Tasks

- [ ] `CONSTRAINTS.md` y `docs/domain-model.md` (antes del código).
- [ ] `blindReviewRepository.record`, `decisionRepository.markPendingReviewDue`/`markReviewed` + `repositories.test.ts`.
- [ ] `src/review/schedule.ts` (`isReviewAvailable`, `daysUntilAvailable`, `dayNumber`) + tests día 29/30/tardía.
- [ ] `src/review/blindReview.ts` (`listBlindReviews`, `loadBlindReview`, `promoteDueReviews`, `validateBlindReviewInput`, `recordBlindReview`) + `errors.ts` + tests.
- [ ] `isReminderEligible(db, decision, now)` y llamadas; tests de recordatorio con Revisión vencida.
- [ ] Componentes, `app/(tabs)/revision.tsx`, `app/revisar/[id].tsx`, `_layout.tsx`, i18n ES/EN.
- [ ] `src/__tests__/blind-review-record.test.tsx`.
- [ ] `ARCHITECTURE.md`, `modules.md`, `risks-and-open-questions.md`; `PROGRESS.md` (cerrar las obligaciones de `blind-review-record`; dejar la de `review-reminder`) y `feature_list.json` (solo esta entrada).

## Verification Plan

- Unitarios (`src/review/__tests__`, `src/db/__tests__/repositories.test.ts`, `src/tracking/__tests__/reminders.test.ts`) con `createFixedClock`: Scenario 1 (T+29 d, T+30 d−1 ms, T+30 d, T+400 d), Scenarios 2, 3, 5, 6; claves exactas de `BlindReviewSummary`/`BlindReviewView`; `promoteDueReviews` no toca `reverted`/`reviewed` ni Revisiones futuras; ROLLBACK si `markReviewed` falla (simulado); `isReminderEligible` falso con Revisión vencida.
- Integración `src/__tests__/blind-review-record.test.tsx` (`renderRouter`, fake scheduler, `fetch` que falla si se llama, `Alert` espiado): lista con las tres secciones (sembradas con `committed_at` relativo a la hora real: −31 d, −29 d, Revertida −230 d, registrada); registro feliz con diálogo → estado registrado, `reviewed`, `checkin-<id>` cancelado, sale de Activas; Cancelar en el diálogo no escribe; centinelas (Scenario 4) en lista, formulario y registrado, sin `%` ni "87"; crisis → `/recursos-ayuda` sin escribir; deep link Programada → `blind-review-scheduled`; EN.
- `navigation.test.tsx` sigue verde (header "Revisión").
- Gate: `./init.sh` (feature_list check + typecheck + lint + test).
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: comprometer una Canica y forzar el día 30 (`adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>`; restaurar `auto_time 1`) o sembrar; capturas en `docs/evidence/blind-review-record/`: lista con Disponible/Programada, formulario con escudo (sin Confianza), diálogo, estado registrado, Activas sin la Decisión; EN de la lista y el formulario. iOS no verificado. Si el esquema del emulador es de otra rama: `adb shell pm clear host.exp.exponent`.

### Negative Checks

1. Quitar `scheduled_for <= ?` del `WHERE` de `blindReviewRepository.record` → fallan los tests día 29 (repositorio y servicio).
2. Añadir `initialConfidence` (o `preMortem`) a `BlindReviewView` y renderizarlo → fallan claves exactas y centinelas.
3. Quitar el gate de crisis de `recordBlindReview` → falla el test de crisis del servicio (y el de pantalla si también se quita allí).
4. No llamar a `markReviewed` → fallan estado `reviewed` y "sale de Activas".
5. Quitar `now < scheduledFor` de `isReminderEligible` → falla el test de recordatorio con Revisión vencida.
6. Cambiar `status='active'` por `status IN ('active','reverted')` en `markPendingReviewDue` → falla "Revertida sigue reverted".
7. Usar `>` en lugar de `>=` en `isReviewAvailable` → falla "disponible el día 30 exacto".

Registrar cuántos tests fallan en cada una y comprobar el árbol idéntico tras revertir.

## Evidence To Capture

- `./init.sh` exit 0 con número de suites/tests; resultado de N1–N7; capturas del emulador ES/EN; nota de iOS sin verificar. Detalle en `docs/evidence/blind-review-record/evidence.md`; línea de validación en `feature_list.json`; sesión breve en `PROGRESS.md`.

## Validator Checklist

- [ ] Alcance: sin revelar, sin notificación del día 30, sin I_s, sin migración.
- [ ] Día 29 no / día 30 sí con reloj simulado; tardía y Revertidas disponibles.
- [ ] Ningún dato sellado (salvo el Criterio, D1) en lista, formulario, diálogo ni registrado; DTOs con claves exactas; sin Barra Barbell; sin justificación de mantener.
- [ ] Escrituras guardadas en el `WHERE`, en una transacción; triggers intactos; `CONSTRAINTS.md` actualizado antes del código.
- [ ] Gate de crisis en servicio y pantalla; sin red; sin contenido en errores/logs.
- [ ] Recordatorios de Check-in coherentes (D7); `syncCheckinReminders` tras registrar; ningún id con otro prefijo tocado.
- [ ] i18n ES/EN y guardas (`catalogs`, `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `no-db-time-defaults`) verdes y sin relajar.
- [ ] `renderRouter` test añadido; negativas ejecutadas y revertidas; evidencia y docs actualizados; decisiones [revisión humana] listadas en la PR.
