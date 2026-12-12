# Feature Implementation Spec: El usuario actualiza sus Supuestos y la Validez se recalcula

## Source Feature

- `id`: assumption-checkin
- `area`: tracking
- `depends_on`: active-decisions-list (accepted). Base real: `12ebad4` (`origin/main`, esquema v3).
- `status`: not_started (al planificar)
- `source`: `feature_list.json` (verificación: "Tabla de tests de la regla de Validez (docs/domain-model.md)", "Test: Validez nunca es editable directamente")
- Rama `feature/assumption-checkin`. Puede ejecutarse en paralelo con `blind-review-record` (ver riesgos).

## Goal

Desde la pestaña **Activas**, pulsar una Tarjeta de Decisión abre su **Check-in de Supuestos** (`/checkin/[id]`). La pantalla lista los Supuestos de la Decisión (texto, peso Clave/Secundario, estado actual) y para cada uno un selector **Intacto / Debilitado / Roto**. Mientras el usuario marca, ve la **Validez resultante** (Fresh/Aging/Stale) derivada en memoria con `deriveValidity`. "Guardar Check-in" escribe en **una** transacción el nuevo estado de cada Supuesto cambiado y una fila de historial (`assumption_change`, `source = 'checkin'`). Al volver, la tarjeta de Activas refleja la nueva Validez. La Validez nunca se guarda ni se edita: solo se deriva.

## Non-Goals

- Notificaciones o recordatorios de Check-in, "Check-in pendiente", fecha del último Check-in (`checkin-reminders`).
- Alerta de Reevaluación con acciones mantener / revertir / reabrir (`stale-reevaluation`): aquí solo una nota informativa al quedar Stale.
- Notas o texto libre en el Check-in (D6): sin texto nuevo del usuario, sin migración.
- Edición manual de estados fuera del Check-in (`source = 'manual'`), editar texto/peso o añadir/quitar Supuestos.
- Mostrar el historial de cambios en la UI (se guarda; mostrarlo queda para más adelante).
- Mostrar Criterio de Éxito, Confianza Inicial, L_max, Pre-mortem, Contención, partes del Barbell, Hechos/Evaluación sellados o fechas.
- Migración v4, almacén nuevo, red o LLM.

## Job Story

Cuando el entorno de una Decisión que comprometí ha cambiado,
quiero marcar qué Supuestos siguen intactos, cuáles se han debilitado y cuáles se han roto,
para ver de inmediato si la Decisión sigue Fresh o se está pudriendo, sin poder maquillar mi razonamiento sellado.

## Users And Permissions

- Usuario local con aviso aceptado: único actor. La ruta nueva `checkin/[id]` se declara dentro de `<Stack.Protected guard={accepted}>` en `app/_layout.tsx`. Parámetro: solo el id numérico de la Decisión.

## Decisiones del planner (sesión no interactiva, opción recomendada)

- **D1 — Transiciones del Supuesto [revisión humana]** (`docs/domain-model.md`: `Intacto ⇄ Debilitado → Roto`): permitidas `intact → weakened`, `weakened → intact`, `intact → broken`, `weakened → broken`. **`broken` es terminal** (sin salida). Mismo estado = sin cambio (no se escribe). Función pura `isAllowedTransition(from, to)` en `src/tracking/checkin.ts`, usada por servicio y UI. `intact → broken` directo se permite (escenario "Decay": un Check-in a 14 días puede encontrarlo roto sin pasar por Debilitado).
- **D2 — Qué Decisiones admiten Check-in**: `status IN ('active','pending_review')` (las mismas que lista Activas) **y** sin Resultado Real registrado (`NOT EXISTS (SELECT 1 FROM blind_review WHERE decision_id = ? AND recorded_at IS NOT NULL)`), defensivo frente a `blind-review-record` en paralelo. Otra Decisión → pantalla de "no disponible" sin selector.
- **D3 — DTO cerrado del Check-in [revisión humana]**: `loadCheckin(db, decisionId)` devuelve `{ status: 'ready'; view: CheckinView } | { status: 'unavailable' } | { status: 'not_found' }` (`unavailable` = no cumple D2, sin datos), con `CheckinView = { decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, assumptions: { id, position, text, weight, state }[] }` y **nada más**. Es la excepción que ya prevé `CONSTRAINTS.md` ("salvo lo que habiliten explícitamente las features de Check-in/Activas sobre el estado de los Supuestos"): sin el texto del Supuesto no se puede marcar su estado. Nunca Criterio, Confianza, L_max, Pre-mortem, Contención, Barbell (ni siquiera `hasBarbell`), Hechos/Evaluación sellados ni fechas. La Validez no viaja en el DTO: la pantalla la deriva con `deriveValidity` sobre los estados (persistidos o seleccionados).
- **D4 — Escritura guardada (cierra para esta feature la obligación de "escritores futuros")**: `saveCheckin(db, clock, decisionId, changes: { assumptionId, state }[])`:
  1. Valida fuera de la transacción: lista no vacía (`empty`), ids únicos (`invalid_input`), estados del conjunto.
  2. En **una** `withTransaction`: lee la Decisión y los Supuestos; `not_found` si no existe; `not_in_progress` si no cumple D2; `invalid_input` si un `assumptionId` no es de esa Decisión; descarta cambios a mismo estado (si no queda ninguno → `empty`); `invalid_transition` si `!isAllowedTransition(actual, nuevo)`.
  3. Por cada cambio, `assumptionRepository.changeState({ assumptionId, decisionId, from, to, source: 'checkin', changedAt })` hace `UPDATE assumption SET state = ?, updated_at = ? WHERE id = ? AND decision_id = ? AND state = ? AND EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active','pending_review')) AND NOT EXISTS (… blind_review recorded_at IS NOT NULL)` y, solo si `changes === 1`, `INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at)`. Si `changes === 0` lanza `state_conflict` (ROLLBACK de todo).
  - `changedAt = clock.now().getTime()` (mismo instante para todo el Check-in). No toca `decision` ni ningún campo sellado. Sin migración: `assumption.state`/`updated_at` no están en `assumption_sealed` y `assumption_change` es append-only (v1).
- **D5 — Errores**: `CheckinError` en `src/tracking/errors.ts` con `code: 'not_found' | 'not_in_progress' | 'empty' | 'invalid_input' | 'invalid_transition' | 'state_conflict'` y sin contenido (ni textos de Supuestos). La UI muestra un mensaje i18n por código, `accessibilityRole="alert"`, sin `console`.
- **D6 — Sin texto libre**: el Check-in no tiene notas. Por eso el gate de crisis de `src/safety` **no aplica** (no se analiza ni guarda texto nuevo). Una feature que añada notas debe pasarlas por `hasCrisisSignal` antes de escribir y añadir su columna/tabla en una migración v4.
- **D7 — UI de la pantalla** (`src/tracking/components/CheckinScreen.tsx`):
  - Cabecera: chip de clase (como Activas), Opción elegida (`headlineSm`), texto del Dilema (`numberOfLines={2}`).
  - Fila "Validez tras el Check-in": chip `checkin-validity` con `deriveValidity(estados seleccionados)` (tonos de Activas: convex/heuristic/ruin). **No es pulsable** ni tiene rol de control.
  - Una tarjeta por Supuesto en orden `position`: texto del usuario (sin traducir), chip de peso (`commit.assumptions.weightKey` / `weightSecondary`, tono `neutral`), y `radiogroup` con tres `radio` (`checkin-assumption-<id>-intact|weakened|broken`, alto ≥ 44, estilo segmentado igual que el peso en `CommitCanicaScreen`, seleccionado con el estilo neutro `selected`). Opciones no permitidas por D1 → `disabled` + `accessibilityState.disabled`. Un Supuesto ya `broken` muestra su selector entero deshabilitado y la nota `checkin.brokenFinal`.
  - Al seleccionar `broken` (cambio pendiente) aparece la nota `checkin.brokenWarning` ("Roto es definitivo…").
  - `PrimaryButton` "Guardar Check-in" (`checkin-save`) deshabilitado sin cambios pendientes, con la pista `checkin.noChanges`. Mientras guarda, deshabilitado.
  - Tras guardar: recarga desde la base, muestra `checkin.saved` (`accessibilityLiveRegion="polite"`) y la Validez derivada de lo persistido; si es Stale, nota `checkin.staleNote` (texto coral permitido: Stale) sin acciones. `GhostButton` "Volver a Activas" (`router.back()`).
  - Estados: cargando, `unavailable`/`not_found` (`checkin.unavailable`), error de carga (`checkin.loadError`).
- **D8 — Entrada desde Activas**: `ActiveDecisionCard` pasa a ser un `Pressable` (`accessibilityRole="button"`, `accessibilityLabel={t('activas.card.a11yCheckin', { option })}`, `testID` `active-decision-<id>` conservado) que hace `router.push({ pathname: '/checkin/[id]', params: { id: String(id) } })`. Activas ya refresca con `useFocusEffect`.
- **D9 — Coral**: solo chip Stale, banda/chip Ventana y la nota Stale. Debilitado/Roto en los segmentos no usan coral ni ámbar (neutros); el color de riesgo lo lleva el chip de Validez.

## Acceptance Scenarios

### Scenario 1: tabla de Validez (servicio + pantalla)
Given una Decisión `active` con Supuestos `key intact` + `secondary intact`
When el usuario abre su Check-in y marca combinaciones
Then la Validez mostrada sigue la tabla: todos intactos → FRESH; `secondary weakened` → AGING; `key weakened` → AGING; `secondary broken` → AGING; `key broken` → STALE; `key broken` + `secondary weakened` → STALE. (La tabla completa de `deriveValidity` vive en `validity.test.ts`; aquí se añaden los casos derivados de estados guardados por `saveCheckin`.)

### Scenario 2: guardar un Check-in con Decay
Given la Decisión del escenario 1 y Activas mostrando FRESH
When marca el Supuesto Clave como Roto y pulsa "Guardar Check-in"
Then el Supuesto queda `broken` en la base, hay una fila `assumption_change` (`intact → broken`, `checkin`, `changed_at` = reloj), aparece `checkin.saved` y la nota Stale; al volver, la tarjeta de Activas muestra STALE.

### Scenario 3: varios cambios en una transacción
Given Supuestos `key intact`, `secondary intact`, `secondary weakened`
When marca el primero Debilitado y el tercero Intacto y guarda
Then se escriben dos filas de historial con el mismo `changed_at`; el segundo Supuesto no tiene fila; Validez AGING.

### Scenario 4: Roto es terminal
Given un Supuesto `broken`
Then su selector está deshabilitado con `checkin.brokenFinal`; `saveCheckin` con `broken → intact` o `broken → weakened` lanza `invalid_transition` y no escribe nada.

### Scenario 5: sin cambios
Given nada marcado distinto del estado actual
Then "Guardar Check-in" está deshabilitado; `saveCheckin` con `[]` o solo cambios a mismo estado lanza `empty`.

### Scenario 6: Decisión no disponible
Given una Decisión `reviewed`/`archived`/`reverted`, o `pending_review` con `blind_review.recorded_at` no nulo, o un id inexistente
Then `/checkin/<id>` muestra `checkin.unavailable` sin selectores; `saveCheckin` lanza `not_in_progress` / `not_found` y no escribe.

### Scenario 7: conflicto y atomicidad
Given dos cambios, el segundo con un `assumptionId` de otra Decisión (o un Supuesto cuyo estado cambió entre la carga y el guardado)
Then `saveCheckin` lanza `invalid_input` / `state_conflict` y **ningún** Supuesto ni historial cambia (ROLLBACK).

### Scenario 8: Validez nunca editable
Then ninguna tabla tiene una columna de Validez (`PRAGMA table_info` de todas las tablas sin `validity`), `src/db/` no contiene la palabra `validity`, `saveCheckin` no acepta Validez (solo `{ assumptionId, state }`), el chip de Validez de la pantalla no es pulsable ni `radio`/`button`, y la tarjeta de Activas solo navega.

### Scenario 9: escudo anti-retrospectiva
Given textos centinela en Criterio, L_max, Pre-mortem, Contención y partes del Barbell
Then ningún `Text` del Check-in los contiene; `Object.keys` de `CheckinView` y de cada Supuesto son exactamente los de D3; sin `%` ni Confianza.

### Scenario 10: idioma
Given EN
Then títulos, estados, botones, notas y errores salen del catálogo EN; el texto de Supuestos, Opción y Dilema no se traduce.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (obligaciones: Validez derivada, DTO cerrado, escritores sin trigger en INSERT, gate de crisis, `deleteAllData`, migración v4), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Supuesto, Check-in, Validez), `docs/domain-model.md` (máquina del Supuesto, Validez, Reevaluación), `docs/risks-and-open-questions.md` (D1–D11 de Activas), `DESIGN.md` (tabla de pantallas: "Decisiones activas + Check-in"), `docs/design/source/stitch/3_active_decisions_dashboard.html` (solo estructura).
- `src/db/migrations.ts` (v1: `assumption`, trigger `assumption_sealed` excluye `state`/`updated_at`; `assumption_change` append-only con `source IN ('checkin','manual')`; v3 actual), `src/db/assumptionRepository.ts` (`listByDecision`, `listChangesByAssumption`, sin escritor de estado), `src/db/decisionRepository.ts` (`listByStatus`), `src/db/records.ts`, `src/db/testing/fixtures.ts`, `src/db/__tests__/sealed-immutability.test.ts`.
- `src/tracking/validity.ts`, `activeDecisions.ts` (`READ_ONLY_CLOCK`), `index.ts`, `components/ActiveDecisionCard.tsx` (no pulsable), `src/__tests__/active-decisions.test.tsx` (siembra con `CENTINELA-SUPUESTO`).
- `src/decision/components/CommitCanicaScreen.tsx` (selector segmentado `radiogroup` de peso, `getDatabase()`, `systemClock`), `app/compromiso/[id].tsx` (ruta fina con `useLocalSearchParams`), `app/_layout.tsx` (rutas protegidas), `src/i18n/locales/es.ts` (`activas.*`, `commit.assumptions.weight*`), `src/privacy/__tests__/deleteAllData.test.ts`, `src/privacy/testing/seedUserData.ts`.

### Existing Patterns To Follow

- Servicio sin React con `db` + `Clock`, `withTransaction`, errores con código; componentes en `src/<feature>/components/`; ruta fina en `app/`.
- Escrituras con estado en el `WHERE` del propio `UPDATE` dentro de la transacción (`markCommitted`, `markEvaluated`).
- `useFocusEffect` con bandera `active`; errores sin log.

### Current Gaps

- No hay escritor de estados de Supuestos ni de `assumption_change`; en dispositivo solo existe Fresh.
- No hay registro de "Check-in sin cambios" (no hay tabla de Check-ins): lo necesitará `checkin-reminders`.

## Technical Approach

1. `assumptionRepository.changeState(...)` (D4, guardado; devuelve `boolean`). Sin otra función de escritura.
2. `src/tracking/checkin.ts`: `ASSUMPTION_STATES`, `isAllowedTransition`, `loadCheckin` (DTO D3, `READ_ONLY_CLOCK` o reutilizar el de `activeDecisions.ts`), `saveCheckin` (D4). `src/tracking/errors.ts` (`CheckinError`). Exportar en `index.ts`.
3. `CheckinScreen` (+ opcional `AssumptionStateSelector` en `src/tracking/components/`), ruta `app/checkin/[id].tsx` y `Stack.Screen name="checkin/[id]"` con `title: t('checkin.title')`.
4. `ActiveDecisionCard` pulsable (D8).
5. i18n, tests, docs.

## Expected File Changes

- `src/tracking/checkin.ts`, `src/tracking/errors.ts`, `src/tracking/components/CheckinScreen.tsx` (y `AssumptionStateSelector.tsx` si se separa) — create.
- `src/tracking/index.ts`, `src/tracking/components/ActiveDecisionCard.tsx` — modify.
- `src/db/assumptionRepository.ts` — modify: `changeState`; actualizar el comentario de cabecera.
- `app/checkin/[id].tsx` — create; `app/_layout.tsx` — modify.
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- Tests: `src/tracking/__tests__/checkin.test.ts` (create), `src/tracking/__tests__/validity.test.ts` (sin cambios salvo que falte algún caso de la tabla de `docs/domain-model.md`), `src/db/__tests__/repositories.test.ts` (modify: `changeState`), `src/__tests__/assumption-checkin.test.tsx` (create, `renderRouter`), `src/__tests__/active-decisions.test.tsx` (modify: la tarjeta navega al Check-in), `src/privacy/testing/seedUserData.ts` + `deleteAllData.test.ts` (modify: sembrar una fila `assumption_change` y exigir `assumption_change` en la lista de tablas no vacías antes y vacías después).
- Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`, `docs/evidence/assumption-checkin/`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tarjetas 16px, chips mono en píldora, ≥ 44pt, coral restringido) y el mockup 3 solo como referencia de estructura ("Assumption Audit"); sin R_c, P(RUIN), "decay telemetry" ni cifras.
- Estados: cargando, no disponible, error de carga, edición, guardando, guardado (Fresh/Aging/Stale), error de guardado por código, Supuesto Roto bloqueado. ES más largo: segmentos envuelven o se apilan (`flexWrap`), sin anchos fijos; el texto del Supuesto no se trunca.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/tracking` ya no "solo lee": escribe estados de Supuestos e historial (`checkin.ts`), sigue dependiendo solo de `src/db`; ruta `checkin/[id]`; inventario de datos: `assumption_change` se escribe desde esta feature (en `antifragile.db`, cubierto por `wipeDatabase`).
- `CONSTRAINTS.md`: update — (a) regla del escudo: concretar la excepción del Check-in (`CheckinView` cerrado: texto, peso y estado de los Supuestos además de lo de Activas; nada más; lo vigilan `checkin.test.ts` y `assumption-checkin.test.tsx`); (b) regla nueva: cambiar el estado de un Supuesto solo con `saveCheckin`/`changeState`, con el estado anterior y el estado en curso de la Decisión (D2) en el `WHERE` del propio `UPDATE` y la fila de `assumption_change` en la misma transacción; `broken` es terminal; nunca sin historial.
- `AGENTS.md`: not needed — no cambia el flujo ni las reglas de producto.
- `docs/architecture/modules.md`: update — sección `src/tracking/` (checkin, errores, pantalla) y `changeState` en `src/db`.
- `docs/domain-model.md`: update — transiciones concretas (D1), Decisiones que admiten Check-in (D2), Check-in sin notas (D6).
- `docs/risks-and-open-questions.md`: update — decisiones D1–D9 (D1 y D3 **[revisión humana]**).
- `PROGRESS.md`: reescribir la obligación de "escritores futuros" (`assumption-checkin` no inserta en `option_facts`/`assumption`; su `UPDATE` va guardado); añadir a obligaciones de `checkin-reminders` que no existe registro de Check-in sin cambios (posible tabla en v4).

## Product Rules Impact

- Motor determinista / LLM no clasifica: n.a. (ni Motor ni LLM; la clase es la sellada).
- Ventana sin Pre-mortem/Contención/L_max: n.a. (no se compromete nada).
- Razonamiento Sellado inmutable y oculto: **aplica**. Solo cambia `assumption.state`/`updated_at` (permitido por `assumption_sealed`); DTO cerrado D3; guardas de claves exactas y textos centinela; negative check sobre el trigger.
- Sin probabilidades inventadas: **aplica**. Ni Confianza ni `%`; Validez cualitativa.
- Contenido fuera del dispositivo: **aplica**. Sin red (`fetch` vigilado en el test de flujo), sin `console`, errores sin texto, parámetro de ruta solo id.
- Crisis: n.a. por D6 (sin texto nuevo). Si se añaden notas, aplica `CONSTRAINTS.md` (gate de `src/safety`).
- i18n ES/EN: **aplica**. Claves nuevas: `checkin.title`, `checkin.validityLabel`, `checkin.assumptionsLabel`, `checkin.state.{intact,weakened,broken}`, `checkin.a11yState` (`{{n}}`), `checkin.brokenWarning`, `checkin.brokenFinal`, `checkin.noChanges`, `checkin.save`, `checkin.saved`, `checkin.staleNote`, `checkin.back`, `checkin.unavailable`, `checkin.loadError`, `checkin.errors.{not_found,not_in_progress,empty,invalid_input,invalid_transition,state_conflict}`, `activas.card.a11yCheckin` (`{{option}}`). Reutilizadas: `activas.validity.*`, `evaluation.class.*.chip`, `intake.statusQuoChip`, `commit.assumptions.weightKey|weightSecondary`.
- `CONSTRAINTS.md` tocadas: escudo anti-retrospectiva; Validez derivada con `deriveValidity` y nunca persistida/editable; triggers de sellado sin relajar y repositorios sin edición de lo sellado; escritores nuevos con estado en el `WHERE` (no hay trigger en INSERT; aquí no se inserta en `assumption`/`option_facts`); no anidar `withTransaction`; `Clock` inyectado; SQL con `?`; sin defaults de tiempo; no editar migraciones publicadas (no hay migración); ruta en `Stack.Protected`; nada en `app/` salvo rutas; colores/tipografía de `@/theme`, coral solo Ventana/Stale, ≥ 11px, sin `fontWeight` con Inter; i18n y texto del usuario sin traducir; `deleteAllData` cubre todo almacén (aquí ninguno nuevo; se añade cobertura de `assumption_change`); gate de crisis para texto nuevo (n.a. por D6); `await` en `renderRouter`/`fireEvent`.

## Implementation Plan

1. `changeState` + tests de repositorio (guarda de estado y de Decisión).
2. `checkin.ts` + `errors.ts` + tests de servicio (transiciones, D2, atomicidad, DTO).
3. i18n ES/EN.
4. `CheckinScreen`, ruta, `_layout`, tarjeta pulsable.
5. Test `renderRouter` y ajuste de `active-decisions.test.tsx`; cobertura `deleteAllData`.
6. Negative checks, `./init.sh`, emulador, docs y evidencia.

## Implementation Tasks

- [ ] `assumptionRepository.changeState` con `WHERE` guardado (D4) + `INSERT` de historial solo si `changes === 1`.
- [ ] `isAllowedTransition` (tabla 3×3 completa) y `ASSUMPTION_STATES`.
- [ ] `loadCheckin` (resultado `ready`/`unavailable`/`not_found` de D3, DTO exacto, Supuestos por `position`).
- [ ] `saveCheckin` (validación, transacción única, códigos D5).
- [ ] `CheckinScreen` (D7), `app/checkin/[id].tsx`, `Stack.Screen`, `ActiveDecisionCard` pulsable (D8).
- [ ] Claves i18n ES/EN.
- [ ] Tests: `checkin.test.ts`, `repositories.test.ts`, `assumption-checkin.test.tsx`, `active-decisions.test.tsx`, `deleteAllData`.
- [ ] Docs y evidencia.

## Verification Plan

- Unit: `npx jest src/tracking src/db` — `isAllowedTransition` (9 pares), `saveCheckin` (escenarios 2–7 sobre `node:sqlite` con `createFixedClock`), `loadCheckin` (claves exactas, orden por `position`, D2), Validez derivada tras guardar (escenario 1), guardas de Validez no persistida (escenario 8: `PRAGMA table_info` de todas las tablas de `sqlite_master` y lectura de los fuentes de `src/db/` sin `validity`).
- Flujo (`src/__tests__/assumption-checkin.test.tsx`, `renderRouter`, base real, `fetch` mock comprobado no llamado): Activas → pulsar tarjeta → Check-in → marcar Clave Roto → Validez STALE en vivo → guardar → `checkin.saved` + nota Stale → volver → tarjeta STALE (escenario 2); botón deshabilitado sin cambios (5); Roto bloqueado (4); no disponible (6); centinelas ausentes y sin `%` (9); EN (10). Estado `accessibilityState` de radios y `disabled`.
- `npx jest src/__tests__/active-decisions.test.tsx src/privacy` en verde.
- Gate: `./init.sh` exit 0 (feature list + `npm run typecheck` + `npm run lint` + `npm test`); guardas `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `no-db-time-defaults`, `sealed-immutability` sin relajar.
- Emulador Android + Expo Go (`npx expo start --android`; arrancar Metro una vez regenera las rutas tipadas), ES y EN: comprometer una Canica; en Activas pulsar la tarjeta; marcar un Secundario Debilitado → AGING → guardar → Activas AGING; nuevo Check-in, Clave Roto → STALE → guardar → nota Stale y Activas STALE; reabrir y ver el Roto bloqueado. Capturas en `docs/evidence/assumption-checkin/` (`checkin-edit-es.png`, `checkin-stale-saved-es.png`, `activas-stale-es.png`, `checkin-broken-locked-es.png`, `checkin-edit-en.png`). iOS no verificable (sin macOS). Si el Expo Go tiene una base de otra rama con esquema distinto: `adb shell pm clear host.exp.exponent`.

### Negative Checks

Aplicar, ejecutar, ver fallar (anotar nº de tests) y revertir:

1. Permitir `broken → intact` en `isAllowedTransition` → fallan la tabla de transiciones y el escenario 4.
2. Quitar `AND state = ?` (o la condición de estado de la Decisión) del `UPDATE` de `changeState` → fallan los tests de `state_conflict` / `not_in_progress` del repositorio.
3. Insertar el historial fuera de la transacción (o antes de comprobar `changes`) → falla el test de atomicidad del escenario 7.
4. Añadir `successCriterion` (o `hasBarbell`) a `CheckinView` y renderizarlo → fallan claves exactas y centinelas.
5. Añadir en `src/db/decisionRepository.ts` un método `setValidity` (o una consulta que mencione `validity`) → falla la guarda de fuentes del escenario 8; hacer el chip de Validez de `CheckinScreen` un `Pressable` con `accessibilityRole="button"` → falla el test de chip no pulsable.
6. Calcular la Validez de la pantalla con una lógica propia (p. ej. solo mirar Supuestos Clave) en lugar de `deriveValidity` → falla el caso `secondary broken` → AGING del escenario 1.
7. Literal de UI en `CheckinScreen` → falla `no-hardcoded-ui-strings`.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), recuento de tests nuevos, resultado de cada negative check y capturas ES/EN en `docs/evidence/assumption-checkin/evidence.md`; línea de validación en `feature_list.json`; entrada de sesión en `PROGRESS.md`.

## Validator Checklist

- [ ] Alcance: sin recordatorios, Reevaluación con acciones, notas, edición manual, historial en UI ni migración.
- [ ] Escenarios 1–10 cubiertos por tests en verde.
- [ ] Transiciones D1 (Roto terminal) en servicio y UI.
- [ ] Escritura en una transacción, `WHERE` guardado (estado anterior + Decisión en curso + sin Resultado Real), historial `checkin` por cambio.
- [ ] `CheckinView` cerrado; ningún texto sellado salvo texto/peso/estado de Supuestos; sin `%`.
- [ ] Validez solo derivada (`deriveValidity`), no persistida ni editable.
- [ ] Coral solo Ventana/Stale; tokens de `@/theme`; segmentos ≥ 44pt con roles accesibles.
- [ ] Ruta en `Stack.Protected`, solo id en parámetros, sin red ni `console`.
- [ ] `deleteAllData` cubre `assumption_change` en su test.
- [ ] Negative checks fallan y el árbol queda igual tras revertir; guardas sin relajar; `./init.sh` exit 0.
- [ ] `feature_list.json`, `PROGRESS.md` y docs durables actualizados; capturas ES/EN.
