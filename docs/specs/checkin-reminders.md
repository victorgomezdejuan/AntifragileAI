# Feature Implementation Spec: La app recuerda el Check-in cada 14 días por notificación local

## Source Feature

- `id`: checkin-reminders
- `area`: tracking
- `depends_on`: assumption-checkin (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "Cada Decisión Activa programa una notificación local de Check-in cada 14 días que abre su Check-in; si las notificaciones están denegadas, Activas muestra los Check-ins pendientes." Notas: "Sin push remoto."

## Goal

Cada Decisión `active` sin Resultado Real tiene un recordatorio local de Check-in 14 días después de su último Check-in (o del compromiso si no hubo ninguno), que se repite cada 14 días mientras no se haga. Tocar la notificación abre `/checkin/[id]`. Para saber cuándo fue el último Check-in, la app registra cada Check-in completado, **también sin cambios** (hoy no queda rastro). La pestaña Activas marca las Decisiones con Check-in pendiente y, si las notificaciones están denegadas, lo explica. Toda programación pasa por `src/notifications` con el primer adaptador real (`expo-notifications`), y "Borrar todos mis datos" las cancela.

## Non-Goals

- Push remoto, tokens de dispositivo o servidor (ninguna red).
- El recordatorio del día 30 de la Revisión (`review-reminder`) y la transición `active → pending_review`.
- Alerta de Reevaluación / acciones en Stale (`stale-reevaluation`).
- Frecuencia configurable, horas de silencio, agrupar notificaciones o insignia (badge) del icono.
- Reprogramar al cambiar el idioma en caliente (se corrige en la siguiente sincronización: arranque, Activas o Check-in).
- Notas o texto libre en el Check-in (no hay gate de crisis nuevo).
- Filtro "Pendientes" en Activas o cambiar el orden de la lista.

## Job Story

Cuando llevo dos semanas sin mirar una decisión comprometida,
quiero que el móvil me recuerde revisar sus Supuestos sin revelar de qué trata,
para detectar a tiempo si se está quedando obsoleta, aunque haya denegado las notificaciones.

## Users And Permissions

- Usuario único local, con el aviso aceptado. Permiso del sistema de notificaciones: se pide (si está `undetermined`) solo cuando existe al menos una Decisión elegible; denegado nunca bloquea nada.

## Decisiones del planner

Tomadas en sesión no interactiva siguiendo la opción recomendada; las **[revisión humana]** conviene confirmarlas en la PR.

- **D1 [revisión humana] — Registro de Check-in, migración v4.** Tabla nueva `checkin` (`id`, `decision_id` FK `ON DELETE CASCADE`, `completed_at` INTEGER, `changed_count` INTEGER ≥ 0, índice `(decision_id, completed_at)`, trigger `checkin_append_only` que aborta todo `UPDATE`). `saveCheckin` inserta una fila (`changed_count` = cambios, mismo `changedAt`) en su transacción; nuevo `recordUnchangedCheckin` inserta `changed_count = 0`. La v4 rellena el histórico desde `assumption_change` (`source = 'checkin'`, agrupado por Decisión y `changed_at`). Descartado: AsyncStorage (prohíbe entidades de dominio) y derivar solo de `assumption_change` (no ve "sin cambios"). Si `blind-review-record` mergea antes otra v4, esta rama renumera a v5.
- **D2 — Ancla y calendario.** `anchor = max(checkin.completed_at)` de la Decisión o, si no hay, `decision.committed_at`. `CHECKIN_INTERVAL_MS = 14 * DAY_MS` (ms fijos, como la Revisión a 30 días). Pendiente ⇔ `now ≥ anchor + 14 d`. Próximo disparo = `anchor + k·14 d` con el menor `k ≥ 1` tal que sea `> now` (si se ignora, vuelve a avisar cada 14 días). Funciones puras en `src/tracking/checkinSchedule.ts`.
- **D3 [revisión humana] — Elegibles.** Solo Decisiones `active` sin `blind_review.recorded_at`. `pending_review` no recibe recordatorio ni marca de pendiente (la llevará `review-reminder`), aunque sigue admitiendo Check-in (D2 de `assumption-checkin`).
- **D4 [revisión humana] — Privacidad en pantalla de bloqueo.** Título y cuerpo genéricos de plantilla i18n, sin texto del Dilema, Opción, Supuestos ni clase. `data` = `{ kind: 'checkin', decisionId }` (solo id numérico). Identificador `checkin-<decisionId>`.
- **D5 — Interfaz `NotificationScheduler` ampliada** (`src/notifications/scheduler.ts`): `cancelAll`, `getPermission`, `requestPermission` (`'granted' | 'denied' | 'undetermined'`), `scheduleAt({ id, fireAt /*epoch ms*/, title, body, data, channel: { id, name } })` (sustituye un id existente: cancelar y programar), `cancel(id)`, `listScheduledIds()`, `addResponseListener(fn) → unsubscribe`, `getLastResponseData()`. `noopNotificationScheduler`: permiso `undetermined`, todo sin efecto, lista vacía. Adaptador real `src/notifications/expoNotificationScheduler.ts`: único import de `expo-notifications`; `cancelAll` = `cancelAllScheduledNotificationsAsync`; trigger de tipo fecha (`SchedulableTriggerInputTypes.DATE`); canal Android `checkin` (`setNotificationChannelAsync`, nombre i18n) antes de programar; `setNotificationHandler` para mostrar en primer plano sin sonido; exporta `registerExpoNotificationScheduler()` (llama a `setNotificationScheduler`). El implementer comprueba los nombres exactos de la API en la versión instalada.
- **D6 — Sincronización idempotente.** `syncCheckinReminders(db, clock, scheduler = getNotificationScheduler())` en `src/tracking/reminders.ts`: elegibles → si no hay, cancela los `checkin-*` y termina (sin pedir permiso); si permiso `undetermined`, lo pide; si no es `granted`, cancela los `checkin-*` y devuelve el permiso; si `granted`, `scheduleAt` por elegible y `cancel` de los `checkin-*` sobrantes. Nunca toca ids sin prefijo `checkin-` (los de `review-reminder`). Serializada con una cola en módulo. Nunca lanza a la UI ni registra contenido (en `__DEV__`, solo un código). Se invoca: al arrancar (base lista y aviso aceptado, `app/_layout.tsx`), al enfocar Activas, tras guardar un Check-in (con o sin cambios) y tras comprometer (Canica o Ventana) en `CommitCanicaScreen` (nueva arista `src/decision/components → @/tracking`; `src/tracking` sigue sin importar `src/decision`).
- **D7 — Abrir el Check-in al tocar.** Hook `useCheckinReminderNavigation(enabled)` (`src/tracking/useCheckinReminderNavigation.ts`) usado en `app/_layout.tsx` con `enabled = ready && dbState === 'ready' && accepted`: al activarse lee una vez `getLastResponseData()` (arranque en frío) y se suscribe con `addResponseListener`; `parseCheckinReminderData(data)` acepta solo `kind === 'checkin'` y `decisionId` entero seguro > 0 (cualquier otra cosa se ignora) y hace `router.push({ pathname: '/checkin/[id]', params: { id } })`. Una Decisión ya no elegible muestra el "no disponible" existente.
- **D8 — Check-in sin cambios.** `CheckinScreen` añade `GhostButton` `checkin-confirm-unchanged` ("Todo sigue igual") visible solo sin cambios pendientes; `checkin-save` mantiene su comportamiento (deshabilitado sin cambios). Éxito → `checkin-saved-unchanged` (`polite`). Errores con los códigos de `CheckinError` (`not_found`, `not_in_progress`).
- **D9 [revisión humana] — Activas.** `ActiveDecisionSummary` gana `checkinDue: boolean` (no es Razonamiento Sellado; exige actualizar antes la regla del escudo en `CONSTRAINTS.md`). `listActiveDecisions(db, clock)` (reloj obligatorio). Tarjeta con chip ámbar `active-decision-checkin-due-<id>` ("CHECK-IN PENDIENTE"). Si el permiso es `denied` y hay ≥ 1 pendiente, tarjeta `activas-reminders-off` encima de los filtros con el número de pendientes y que se revisan aquí. Siempre visible el chip (con o sin permiso).
- **D10 — Arranque del adaptador.** `app/_layout.tsx` llama a `registerExpoNotificationScheduler()` en su efecto de montaje. En Jest, `jest.setup.ts` mockea `@/notifications/expoNotificationScheduler` (como el adaptador de SQLite): los tests registran su planificador falso.

## Acceptance Scenarios

### Scenario 1: se programa al comprometer
Given permiso `undetermined` y ninguna Decisión
When el usuario compromete una Canica en T0
Then se pide el permiso y, concedido, queda una notificación `checkin-<id>` en T0 + 14 d, con título/cuerpo de plantilla y `data = { kind: 'checkin', decisionId }`.

### Scenario 2: reprogramación tras un Check-in (reloj simulado)
Given una Decisión comprometida en T0 con recordatorio en T0 + 14 d
When en T0 + 10 d se guarda un Check-in (con o sin cambios)
Then se inserta una fila `checkin` y el recordatorio pasa a T0 + 24 d.

### Scenario 3: recordatorio ignorado se repite
Given ancla T0 y ningún Check-in
When se sincroniza en T0 + 15 d
Then la Decisión está pendiente y el próximo disparo es T0 + 28 d.

### Scenario 4: Check-in pendiente visible sin permisos
Given permiso `denied` y una Decisión comprometida hace 15 días
When se abre Activas
Then la tarjeta muestra `active-decision-checkin-due-<id>`, aparece `activas-reminders-off` con "1" y no hay nada programado.

### Scenario 5: tocar la notificación abre el Check-in
Given la app con aviso aceptado y una Decisión elegible
When llega la respuesta a una notificación con `{ kind: 'checkin', decisionId }`
Then se muestra `checkin-screen` de esa Decisión; con datos inválidos no se navega.

### Scenario 6: deja de recordarse
Given recordatorios para dos Decisiones
When una pasa a tener Resultado Real (o deja de ser `active`) y se sincroniza
Then su `checkin-<id>` se cancela y los ids no `checkin-*` siguen programados.

### Scenario 7: "Borrar todos mis datos"
Given recordatorios programados por `syncCheckinReminders` y filas en `checkin`
When se ejecuta `deleteAllData`
Then no queda ninguna notificación programada y la tabla `checkin` está vacía.

### Scenario 8: privacidad
Given un Dilema con texto y Opción reconocibles
When se programa su recordatorio
Then ni título, ni cuerpo, ni `data` contienen ese texto (ES y EN).

## Repository Research

### Files Inspected

- `src/notifications/{scheduler,index}.ts`, `testing/fakeNotificationScheduler.ts`, `__tests__/registry.test.ts` — interfaz solo con `cancelAll`, registro y falso con `schedule(id)`/`scheduled()`.
- `src/privacy/deleteAllData.ts` y sus tests (`src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/delete-all-data.test.tsx`) — ya llaman a `cancelAll` con el falso.
- `src/tracking/{checkin,activeDecisions,index}.ts`, `components/{CheckinScreen,ActiveDecisionsScreen,ActiveDecisionCard}.tsx` — `saveCheckin` lanza `empty` sin cambios; `admitsCheckin`; DTO cerrado.
- `src/db/migrations.ts` (v1–v3, `assumption_change`, `blind_review`), `src/db/index.ts`, `records.ts` (`committedAt`).
- `src/decision/components/CommitCanicaScreen.tsx` — estado `commit-done` tras `commitCanicaDecision`/`commitVentanaDecision`.
- `app/_layout.tsx`, `jest.setup.ts`, `app.json`, `package.json` (sin `expo-notifications`), `src/lib/clock.ts` (`DAY_MS`, `createFixedClock`).
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md` (notifications, tracking, privacy), `docs/domain-model.md` §Supuestos, `docs/technical-discovery.md`, `DESIGN.md`, `PROGRESS.md` (obligaciones), `docs/risks-and-open-questions.md`.
- No inspeccionado: la API concreta de `expo-notifications` para SDK 58 (no instalada).

### Existing Patterns To Follow

- Puerta registrable con falso en tests (`setNotificationScheduler`, `setExtractDilemma`); adaptador nativo mockeado en `jest.setup.ts` (SQLite).
- Escritura guardada en el `WHERE` + transacción única (`changeState`); errores con código sin contenido.
- Flujo `renderRouter` con base `node:sqlite` y `createFixedClock` (`src/__tests__/assumption-checkin.test.tsx`).

### Current Gaps

- Sin `expo-notifications`, sin registro de Check-ins, sin noción de "pendiente", sin manejo de respuestas de notificación.

## Technical Approach

1. `npx expo install expo-notifications` (añade el plugin a `app.json` si procede; nunca `npm install`). `npx expo-doctor` no debe empeorar (hoy 19/20).
2. v4 + `src/db/checkinRepository.ts`: `insert({ decisionId, completedAt, changedCount })` guardado (`INSERT … SELECT … WHERE` Decisión `active`/`pending_review` y sin `recorded_at`, devuelve si escribió) y `lastCompletedAt(decisionId): number | null`.
3. `src/tracking/checkinSchedule.ts` (puro, sin `Date`): `CHECKIN_INTERVAL_MS`, `checkinAnchor`, `isCheckinDue`, `nextCheckinReminderAt`.
4. `checkin.ts`: fila `checkin` dentro de la transacción de `saveCheckin` (si no escribe → `state_conflict`, ROLLBACK) y `recordUnchangedCheckin(db, clock, id)` (`not_found`/`not_in_progress`).
5. `src/notifications`: interfaz D5, noop, falso ampliado (mantiene `schedule(id)`/`scheduled()`; añade `requests()`, `setPermission()`, `emitResponse(data)`, `setLastResponse(data)`), adaptador expo.
6. `src/tracking/reminders.ts` (D6, D4) y `useCheckinReminderNavigation.ts` (D7).
7. UI: `CheckinScreen` (D8, y sincroniza tras guardar), `ActiveDecisionsScreen`/`ActiveDecisionCard` (D9, sincroniza al enfocar y lee el permiso), `CommitCanicaScreen` (sincroniza tras comprometer), `app/_layout.tsx` (D10, arranque y hook).

## Expected File Changes

- `package.json`, `package-lock.json`, `app.json` — modify (vía `npx expo install`).
- `src/db/migrations.ts` (V4), `src/db/checkinRepository.ts` (create), `src/db/index.ts`, `src/db/records.ts` — modify/create.
- `src/notifications/scheduler.ts`, `index.ts`, `testing/fakeNotificationScheduler.ts` — modify; `expoNotificationScheduler.ts` — create.
- `src/tracking/checkinSchedule.ts`, `reminders.ts`, `useCheckinReminderNavigation.ts` — create; `checkin.ts`, `activeDecisions.ts`, `index.ts`, `components/{CheckinScreen,ActiveDecisionsScreen,ActiveDecisionCard}.tsx` — modify.
- `src/decision/components/CommitCanicaScreen.tsx`, `app/_layout.tsx`, `jest.setup.ts` — modify.
- `src/i18n/locales/{es,en}.ts` — modify.
- Tests: `src/db/__tests__/{migrations,repositories}.test.ts`, `src/notifications/__tests__/{registry,expoNotificationScheduler,notifications-boundaries}.test.ts`, `src/tracking/__tests__/{checkinSchedule,reminders,checkin,activeDecisions}.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/checkin-reminders.test.tsx` (nuevo), `src/__tests__/{assumption-checkin,active-decisions,delete-all-data}.test.tsx` — create/modify.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes; "notificaciones pocas y sobrias"; mockup `3_active_decisions_dashboard.png`: mostrar Check-ins pendientes).
- Chip `CHECK-IN PENDIENTE` tono `heuristic` (ámbar = aviso no crítico), JetBrains Mono del `Chip`; nunca coral. Tarjeta `activas-reminders-off` con `Card` y `bodyMd` `onSurfaceVariant`, sin coral. `checkin-confirm-unchanged` = `GhostButton`, alto ≥ 44. Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — esquema v4 (`checkin`) en el inventario; "Notificaciones locales: recordatorios `checkin-<id>`"; `src/notifications` con adaptador real; arista `src/decision/components → @/tracking`; descripción de `src/tracking` (escribe también `checkin`, programa por `src/notifications`).
- `CONSTRAINTS.md`: update — (a) escudo: `ActiveDecisionSummary` incluye `checkinDue`; (b) la regla de `src/notifications`: `expo-notifications` solo en `expoNotificationScheduler.ts` (guardada por test) y los recordatorios de Check-in solo por `syncCheckinReminders`, con ids `checkin-*` y sin tocar otros prefijos; (c) **nueva**: el texto de una notificación es plantilla i18n sin contenido del usuario; `data` solo `kind` e ids; (d) `saveCheckin`/`recordUnchangedCheckin` insertan la fila `checkin` en la misma transacción (append-only).
- `AGENTS.md`: not needed.
- Otros: `docs/architecture/modules.md` (notifications, tracking, db, `_layout`, configuración de tests), `docs/domain-model.md` (registro de Check-in y calendario; quitar "no hay registro sin cambios"), `docs/risks-and-open-questions.md` (D1–D10 en Decided; cerrar la fila de notificaciones fuera de `src/notifications`), `PROGRESS.md` (cerrar las dos obligaciones de `checkin-reminders`; dejar la de `review-reminder` con la interfaz ya creada).

## Product Rules Impact

- Motor determinista; el LLM no clasifica: n.a. (no se toca `src/engine` ni `src/llm`).
- Ventana sin Pre-mortem/Contención/L_max acotada: n.a. (el compromiso solo añade una llamada posterior a `syncCheckinReminders`; gate intacto, `commit-ventana.test.tsx` en verde).
- Razonamiento Sellado inmutable y oculto: aplica — `checkinDue` y la notificación no exponen nada sellado; `CheckinView` no cambia. Guardas: `activeDecisions.test.ts`, `reminders.test.ts`.
- Sin probabilidades inventadas: aplica — textos sin `%` ni confianza; el único número es `{{days}}` (14) o el recuento entero de pendientes.
- Contenido del Dilema no sale del dispositivo: aplica — notificaciones locales sin red; texto de plantilla y `data` con id (D4), visible en pantalla de bloqueo. Guarda: escenario 8 en `reminders.test.ts`.
- Señales de crisis: n.a. (sin texto libre nuevo).
- i18n ES/EN: aplica — claves nuevas: `reminders.checkin.title`, `reminders.checkin.body` (`{{days}}`), `reminders.channel.checkin`, `activas.card.checkinDue`, `activas.remindersOff.title`, `activas.remindersOff.body` (`{{count}}`), `checkin.confirmUnchanged`, `checkin.savedUnchanged`.
- Reglas de `CONSTRAINTS.md` tocadas: `Clock` inyectado; `npx expo install`; migración nueva contigua (no editar v1–v3); sin funciones de tiempo SQL; parámetros `?`; notificaciones solo por `src/notifications`; todo almacén nuevo en `deleteAllData` y su test; escudo anti-retrospectiva (`ActiveDecisionSummary`); `saveCheckin`/`changeState`; no anidar `withTransaction`; rutas en `Stack.Protected` (sin ruta nueva); tokens de `@/theme`; coral restringido; i18n; no registrar contenido; `await` con `renderRouter`/`fireEvent`.

## Implementation Plan

1. Dependencia y v4 + repositorio (con tests de migración, backfill y append-only).
2. Calendario puro y registro de Check-in en `checkin.ts`.
3. Interfaz, noop, falso y adaptador de `src/notifications`; mock en `jest.setup.ts`.
4. `syncCheckinReminders`, `parseCheckinReminderData` y el hook.
5. UI (Check-in, Activas, Compromiso, layout) e i18n.
6. Tests de flujo, negativas, docs, emulador.

## Implementation Tasks

- [ ] `npx expo install expo-notifications`; revisar `app.json`; `npx expo-doctor`.
- [ ] V4 `checkin` + backfill + trigger; `checkinRepository` y export.
- [ ] `checkinSchedule.ts` con tests (bordes: exactamente 14 d, 15 d, 28 d, ancla futura).
- [ ] `saveCheckin` inserta fila; `recordUnchangedCheckin`; tests de rollback.
- [ ] `NotificationScheduler` D5, noop, falso ampliado, adaptador con test mockeando `expo-notifications`; `registerExpoNotificationScheduler`.
- [ ] Guarda `notifications-boundaries.test.ts`: `expo-notifications` solo en el adaptador (escanea `app/` y `src/`).
- [ ] `reminders.ts` (D6, D4) con tests de reloj simulado; hook D7.
- [ ] `listActiveDecisions(db, clock)` con `checkinDue`; chip y tarjeta `activas-reminders-off`.
- [ ] `CheckinScreen` D8 + sync; `CommitCanicaScreen` sync; `app/_layout.tsx` D10 + hook.
- [ ] i18n ES/EN; `deleteAllData` tests con recordatorios reales y tabla `checkin`.
- [ ] `src/__tests__/checkin-reminders.test.tsx`; docs durables.

## Verification Plan

- `./init.sh` (feature_list + typecheck + lint + test) en verde.
- Focalizados: `npx jest src/tracking src/notifications src/db src/privacy src/__tests__/checkin-reminders.test.tsx src/__tests__/assumption-checkin.test.tsx src/__tests__/active-decisions.test.tsx src/__tests__/delete-all-data.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx`.
- Unitarios: escenarios 2, 3, 6, 8 en `reminders.test.ts` con `createFixedClock` y falso (permiso `undetermined` → se pide una vez; `denied` → nada programado; sin elegibles → no se pide); `checkinSchedule.test.ts`; `migrations.test.ts` (v4 desde una base v3 con `assumption_change` → filas backfill; `UPDATE` aborta); adaptador (`cancelAll` → `cancelAllScheduledNotificationsAsync`, trigger fecha con `fireAt`, identificador, canal).
- Flujo `renderRouter` (`src/__tests__/checkin-reminders.test.tsx`): (a) compromiso Canica → falso con `checkin-<id>` a +14 d; (b) Check-in "Todo sigue igual" → reprogramado; (c) permiso `denied` + Decisión de hace 15 d → chip y `activas-reminders-off`; (d) `emitResponse` → `checkin-screen`; datos inválidos → no navega; (e) `setLastResponse` antes de montar → abre el Check-in (arranque en frío). `delete-all-data.test.tsx`: recordatorios del sync cancelados.
- Greps: `rg "expo-notifications" app src` → solo el adaptador (y el mock de `jest.setup.ts`, fuera de `src`); `rg "Date.now|new Date\(\)" src/tracking src/notifications` → nada nuevo.
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: comprometer Canica → diálogo de permiso (concedido); con el reloj del sistema no se puede simular 14 d: verificar en `adb shell dumpsys notification`/`dumpsys alarm` que hay una alarma programada, o una build de depuración temporal NO commiteada con intervalo corto para ver la notificación en pantalla de bloqueo sin contenido y tocarla → Check-in. Denegar el permiso (Ajustes del sistema) → Activas muestra el aviso. Capturas en `docs/evidence/checkin-reminders/` (`es-01-permiso.png`, `es-02-activas-pendiente.png`, `en-…`, `notificacion-bloqueo.png` si se logra). Si Expo Go no permite notificaciones locales en SDK 58, registrarlo como limitación (cubierto por tests). iOS sin verificar (sin macOS).

### Negative Checks

1. `nextCheckinReminderAt` sin el `k`-ésimo salto (siempre `anchor + 14 d`) → fallan escenario 3 en `checkinSchedule.test.ts`/`reminders.test.ts`.
2. Quitar la inserción de `checkin` en `saveCheckin` → fallan el test de fila `checkin` de `saveCheckin` (`checkin.test.ts`) y el escenario 2 con cambios (`reminders.test.ts`).
3. Incluir `dilemmaText` en el cuerpo de la notificación → falla escenario 8.
4. `syncCheckinReminders` programa aunque el permiso sea `denied` → fallan unitario y flujo (c).
5. `sync` cancela todos los ids (no solo `checkin-*`) → falla escenario 6.
6. `deleteAllData` sin el paso de notificaciones → fallan `deleteAllData.test.ts` y `delete-all-data.test.tsx`.
7. `parseCheckinReminderData` acepta `decisionId` no entero → falla flujo (d) inválido.
8. Importar `expo-notifications` en `reminders.ts` → falla `notifications-boundaries.test.ts`.
9. `checkinDue` calculado para `pending_review` → falla `activeDecisions.test.ts`.

Anotar el número de fallos de cada una y revertir con árbol idéntico.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), focalizados, negativas con nº de fallos, greps, `npx expo-doctor`, capturas del emulador; todo en `feature_list.json` (y luego `docs/evidence/checkin-reminders/evidence.md` al aceptar).

## Validator Checklist

- [ ] Alcance: sin push remoto, sin `review-reminder` ni Reevaluación.
- [ ] Escenarios 1–8 cubiertos por tests nombrados.
- [ ] `expo-notifications` instalado con `npx expo install` y solo importado en el adaptador; `cancelAll` = `cancelAllScheduledNotificationsAsync`; registrado al arrancar.
- [ ] v4 nueva y contigua, v1–v3 intactas, sin funciones de tiempo SQL; `checkin` cubierta por el test de `deleteAllData`.
- [ ] Notificación sin contenido del usuario (ES/EN); `data` solo `kind` + id.
- [ ] `Clock` inyectado en todo cálculo; ms fijos de 14 días.
- [ ] `renderRouter` añadido; negativas ejecutadas y revertidas.
- [ ] Docs durables y `CONSTRAINTS.md` actualizadas antes de ampliar `ActiveDecisionSummary`.
- [ ] Guardas (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`) intactas.
- [ ] `feature_list.json` y `PROGRESS.md` actualizados.
