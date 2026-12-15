# Feature Implementation Spec: La app avisa al día 30 de la Revisión a Ciegas

## Source Feature

- `id`: review-reminder
- `area`: review
- `depends_on`: blind-review-record (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "Al comprometer una Decisión se programa una notificación local para el día 30 que abre su Revisión." Verificación: "Test con reloj simulado de la programación de la notificación".

## Goal

Toda Decisión con la Revisión a Ciegas sin registrar (`active`, `pending_review` o `reverted`, `REVIEWABLE_STATUSES`) tiene una notificación local `review-<decisionId>` programada en su `blind_review.scheduled_for` (compromiso + 30 días en ms fijos). Comprometer la programa; registrar el Resultado Real la cancela; tocarla abre `/revisar/[id]`. Todo pasa por `src/notifications` con plantilla i18n sin contenido, y "Borrar todos mis datos" la cancela (ya lo hace `cancelAll`; se añade test). Sin migración, sin pantallas nuevas.

## Non-Goals

- Push remoto, tokens o red.
- Repetir el aviso si se ignora o avisar de Revisiones ya vencidas al sincronizar (ver D3).
- Aviso de "notificaciones desactivadas" en la pestaña Revisión (la lista ya muestra Disponibles, ver D6).
- Cambiar el calendario de la Revisión (`scheduled_for`), `promoteDueReviews`, el registro o el revelado.
- Recordatorios de Check-in (`checkin-reminders`): solo se toca su hook de navegación (D5) sin cambiar su comportamiento.
- Hora del día configurable u horas de silencio; reprogramar en caliente al cambiar idioma (se corrige en la siguiente sincronización).
- Archivar Decisiones, Calibración (`overconfidence-index`).

## Job Story

Cuando han pasado 30 días desde que comprometí una decisión y ya no me acuerdo de ella,
quiero que el móvil me avise, sin revelar de qué trata, de que toca la Revisión a Ciegas,
para registrar qué ocurrió antes de ver lo que pensaba y no saltarme la medición.

## Users And Permissions

- Usuario único local con el aviso aceptado. Permiso del sistema: se pide (si `undetermined`) solo cuando hay al menos una Revisión **futura** que programar; denegado nunca bloquea nada.

## Decisiones del planner (revisión humana)

Sesión no interactiva: se toma la opción recomendada; las marcadas **[revisión humana]** conviene confirmarlas en la PR.

- **D1 — Identidad y contenido.** Id `review-<decisionId>` (prefijo `review-`, ya usado como id ajeno en `deleteAllData.test.ts` y `reminders.test.ts`). `data` = `{ kind: 'review', decisionId }`. Título/cuerpo de plantilla i18n sin texto del Dilema, Opción ni clase (pantalla de bloqueo). Canal Android `review` con nombre i18n.
- **D2 [revisión humana] — Instante de disparo = `scheduled_for` exacto.** Misma frontera que `isReviewAvailable` (nunca avisa antes de que la Revisión esté disponible). Consecuencia: suena a la misma hora del día en que se comprometió (p. ej. 01:30 si se comprometió de madrugada). Alternativa descartada por ahora: desplazar a una hora local fija (exige zona horaria del dispositivo, y adelantarlo abriría una Revisión aún no disponible).
- **D3 [revisión humana] — Elegibles y Revisiones vencidas.** Elegible ⇔ `blind_review.recorded_at IS NULL` y `decision.status ∈ REVIEWABLE_STATUSES` (incluye Revertidas). Se **programa** solo si `scheduled_for > now`. Una elegible ya vencida (`now ≥ scheduled_for`) **no se reprograma** (no se insiste) pero su id **se conserva** si sigue programado (Android entrega con retraso inexacto; una sincronización justo después del día 30 no debe borrar el aviso aún no entregado). Se cancelan solo los `review-*` de Decisiones no elegibles o inexistentes.
- **D4 — Servicio `syncReviewReminders(db, clock, scheduler?)`** en `src/review/reminders.ts`, calcado de `syncCheckinReminders`: idempotente, serializado con su propia cola, nunca lanza (devuelve permiso o `null`, en `__DEV__` solo `'[review] reminder_sync_failed'`), nunca toca ids sin prefijo `review-`. Sin elegibles futuras no pide permiso. Con permiso no `granted` cancela los `review-*`. Puntos de llamada: arranque (`app/_layout.tsx`, encadenado **después** de `promoteDueReviews` y `syncCheckinReminders`), tras comprometer (`CommitCanicaScreen`, encadenado tras `syncCheckinReminders` para no pedir el permiso dos veces a la vez), tras registrar (`BlindReviewScreen`) y al enfocar la pestaña Revisión (tras `promoteDueReviews`).
- **D5 [revisión humana] — Navegación unificada.** `getLastResponseData()` se consume una sola vez, así que dos hooks independientes se pisarían en arranque en frío. Se sustituye `useCheckinReminderNavigation` por `useReminderNavigation(enabled)` en `src/navigation/useReminderNavigation.ts`, que despacha por `kind`: `parseCheckinReminderData` → `/checkin/[id]`, `parseReviewReminderData` → `/revisar/[id]`; datos inválidos se ignoran. `src/navigation` pasa a importar `@/tracking` y `@/review` (solo esos dos parsers). Se elimina `src/tracking/useCheckinReminderNavigation.ts` y su export.
- **D6 — Sin aviso de permiso denegado en Revisión.** El dominio ("Notificaciones denegadas: el dashboard muestra … Revisiones pendientes") ya se cumple con la sección Disponibles de la pestaña Revisión.
- **D7 [revisión humana] — Dependencia nueva `src/decision/components → @/review`** solo para `syncReviewReminders` (igual que hoy hacia `@/tracking`). `src/tracking` sigue sin importar `src/review`; `src/review` no importa `src/decision`.

## Acceptance Scenarios

### Scenario 1: comprometer programa el día 30 (reloj simulado)
Given una Decisión comprometida en `T` con `scheduled_for = T + 30·DAY_MS` y permiso `granted`
When `syncReviewReminders` corre con el reloj fijo en `T`, `T + 29 d` y `T + 30 d − 1 ms`
Then hay una petición `review-<id>` con `fireAt = T + 30·DAY_MS`, `data = { kind: 'review', decisionId }` y canal `review`.

### Scenario 2: frontera del día 30 y vencidas
Given la misma Decisión, reloj en `T + 30 d` (o `+31 d`)
When se sincroniza sin un `review-<id>` programado
Then no se programa nada; si ya estaba programado, se conserva (D3).

### Scenario 3: registrar cancela
Given una Revisión registrada (`recorded_at` no nulo; Decisión `reviewed` o `reverted`)
When se sincroniza
Then `review-<id>` desaparece; los `checkin-*` y otros ids ajenos siguen.

### Scenario 4: Revertida sigue avisando
Given una Decisión `reverted` sin Resultado Real con `scheduled_for` futuro
Then tiene `review-<id>`.

### Scenario 5: permiso
Given ninguna elegible futura → no se pide permiso. Given `undetermined` con una elegible futura → se pide una vez; si `denied` → no se programa y se cancelan los `review-*`.

### Scenario 6: privacidad
Given textos centinela en Dilema, Opción, Criterio y Supuestos
Then título, cuerpo y `data` de la notificación (ES y EN) no contienen ninguno; `data` solo tiene `kind` y `decisionId`.

### Scenario 7: tocar abre la Revisión (caliente y frío)
Given la app abierta, When `emitResponse({ kind: 'review', decisionId })` Then pathname `/revisar/<id>`. Given `setLastResponse(...)` antes de montar Then abre `/revisar/<id>`. Datos inválidos (`kind` desconocido, id no entero, ≤ 0, texto) no navegan. Los flujos de Check-in (`kind: 'checkin'`) siguen abriendo `/checkin/<id>`.

### Scenario 8: flujo completo y borrado
Given comprometer una Canica desde la UI → existen `checkin-<id>` y `review-<id>`. When se registra la Revisión desde `/revisar/[id]` (reloj del sistema simulado +30 d) Then `review-<id>` cancelado. When "Borrar todos mis datos" Then no queda ningún id programado.

## Repository Research

### Files Inspected

- `src/notifications/{scheduler,index,expoNotificationScheduler}.ts`, `testing/fakeNotificationScheduler.ts`, `__tests__/notifications-boundaries.test.ts` — interfaz `scheduleAt`/`cancel`/`listScheduledIds`, canal genérico (`ensureChannel` sirve para `review` sin cambios), fake con `requests()`, `emitResponse`, `setLastResponse`.
- `src/tracking/reminders.ts`, `useCheckinReminderNavigation.ts`, `__tests__/reminders.test.ts` — patrón a calcar (cola, permisos, prefijo, parser).
- `src/review/{schedule,blindReview,index}.ts` — `isReviewAvailable`, `REVIEWABLE_STATUSES`, `promoteDueReviews`, `loadBlindReview` (estados `scheduled`/`recorded`/`not_found` ya resuelven aperturas tardías).
- `src/review/components/{BlindReviewScreen,BlindReviewListScreen}.tsx`, `src/decision/components/CommitCanicaScreen.tsx`, `app/_layout.tsx` — puntos de sincronización actuales.
- `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/checkin-reminders.test.tsx` — patrones de test y prefijo `review-` ya previsto.
- `src/i18n/locales/{es,en}.ts` (`reminders.*`), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md` (obligación de `review-reminder`).
- No inspeccionado en detalle: `docs/architecture/modules.md` (solo se actualizan las secciones `src/review` y `src/notifications`), `DESIGN.md` (sin UI nueva).

### Existing Patterns To Follow

- Servicio sin React con `db`, `Clock` y `scheduler` inyectables; `READ_ONLY_CLOCK` para repositorios de solo lectura; ms fijos con `DAY_MS`.
- Tests de unidad con `createFixedClock` + `advanceBy` y `createFakeNotificationScheduler`; flujos con `renderRouter('./app')`.

### Current Gaps

- No hay ningún `review-*` programado; `blindReviewRepository` no tiene listado de Revisiones sin registrar con su Decisión: usar `decisionRepository.listByStatus(REVIEWABLE_STATUSES)` + `blindReviewRepository.getByDecision` (como `isReminderEligible`), sin SQL nuevo salvo que haga falta.

## Technical Approach

`src/review/reminders.ts` exporta `REVIEW_REMINDER_PREFIX = 'review-'`, `REVIEW_CHANNEL_ID = 'review'`, `reviewReminderId`, `buildReviewReminder(decisionId, fireAt)` (plantilla `reminders.review.title`/`body` con `{{days}} = 30`, canal `reminders.channel.review`), `parseReviewReminderData` (solo `kind === 'review'` e id entero seguro > 0) y `syncReviewReminders` (D3/D4): leer elegibles; `future = elegibles con scheduledFor > now`; si `future` vacío → cancelar `review-*` que no estén en `keep = ids de elegibles` y devolver `getPermission()` sin pedir; si no, pedir permiso si `undetermined`; sin `granted` cancelar todos los `review-*`; con `granted` `scheduleAt` cada `future` y cancelar los `review-*` fuera de `keep`. Exportar desde `src/review/index.ts`. Cableado según D4/D5. El cálculo de `fireAt` es `review.scheduledFor` (ya sellado), sin recalcular desde `committed_at`.

## Expected File Changes

- `src/review/reminders.ts` — crear.
- `src/review/index.ts` — exportar API nueva.
- `src/review/__tests__/reminders.test.ts` — crear (escenarios 1–6, reloj simulado).
- `src/navigation/useReminderNavigation.ts` — crear (D5).
- `src/tracking/useCheckinReminderNavigation.ts` — borrar; `src/tracking/index.ts` — quitar export.
- `app/_layout.tsx` — encadenar `syncReviewReminders`; usar `useReminderNavigation`.
- `src/decision/components/CommitCanicaScreen.tsx` — encadenar tras `syncCheckinReminders`.
- `src/review/components/BlindReviewScreen.tsx` — sincronizar tras registrar.
- `src/review/components/BlindReviewListScreen.tsx` — sincronizar al enfocar tras `promoteDueReviews`.
- `src/i18n/locales/{es,en}.ts` — claves nuevas.
- `src/__tests__/review-reminder.test.tsx` — crear (escenarios 7–8).
- `src/privacy/__tests__/deleteAllData.test.ts` — caso nuevo con `syncReviewReminders`.
- Docs: ver abajo. Sin migración ni dependencias nuevas.

## Visual Design Impact

- UI involved: solo el texto de la notificación del sistema (sin pantallas ni estilos nuevos). `DESIGN.md` no aplica.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `_layout` (sync de Revisión, `useReminderNavigation`), dependencias (`src/decision/components → @/review`, `src/navigation → @/tracking, @/review`), `src/review` programa por `src/notifications`, inventario de notificaciones (`review-<decisionId>`), canal `review`.
- `CONSTRAINTS.md`: update **antes del código** — la regla de notificaciones (línea "MUST programar y cancelar notificaciones locales…"): los recordatorios de Revisión se programan solo con `syncReviewReminders` con ids `review-<decisionId>` en `scheduled_for`, sin contenido, y **MUST NOT** tocar ids de otro prefijo; vigilado por `src/review/__tests__/reminders.test.ts`.
- `AGENTS.md`: not needed.
- `docs/architecture/modules.md`: update secciones `src/review`, `src/notifications`, `src/navigation`.
- `docs/domain-model.md`: update línea de la máquina de estados (día 30: notificación en `scheduled_for`, sin repetir; también Revertidas).
- `docs/risks-and-open-questions.md`: D1–D7 en Decided; ampliar el riesgo "apertura al tocar" a la Revisión; cerrar la fila "`review-reminder` debe programar por la misma puerta".
- `PROGRESS.md`: borrar la obligación `review-reminder` de Pendientes al terminar.

## Product Rules Impact

- Motor determinista / LLM no clasifica: n.a. (no se usa Motor ni LLM).
- Ventana sin Pre-mortem/Contención/L_max: n.a.
- Razonamiento Sellado oculto: **aplica** — la notificación no muestra nada sellado ni del Dilema (escenario 6); abre `/revisar/[id]`, que ya respeta el escudo.
- Sin probabilidades inventadas: aplica débilmente — el cuerpo no lleva `%` ni cifras salvo los 30 días (test de catálogo).
- Contenido del Dilema no sale del dispositivo: **aplica** — plantilla sin contenido, `data` solo `kind`/id, sin `console` con contenido, sin red (`notifications-boundaries`).
- Señales de crisis: n.a. (no se analiza texto nuevo).
- i18n ES/EN: **aplica** — claves nuevas `reminders.review.title`, `reminders.review.body`, `reminders.channel.review` (ES: "Revisión a Ciegas" / "Han pasado {{days}} días: registra qué ocurrió antes de ver lo que pensabas." / "Recordatorios de Revisión"; EN equivalentes con el término de la app para la Revisión a Ciegas). Guarda `catalogs`.

`CONSTRAINTS.md` tocadas: `Clock` inyectado (sin `Date.now()`/`new Date()`), notificaciones solo por `src/notifications` con prefijo propio, `deleteAllData` cubre todo almacén, contenido fuera de `antifragile.db` prohibido (logs/`data`), disponibilidad derivada de `scheduled_for` (no de `decision.status`), parámetros de ruta solo ids.

## Implementation Plan

1. Actualizar `CONSTRAINTS.md` (regla de notificaciones).
2. `src/review/reminders.ts` + tests de unidad con reloj simulado.
3. `useReminderNavigation` y retirada del hook de Check-in; `_layout` cableado.
4. Puntos de llamada (compromiso, registro, foco de Revisión).
5. i18n ES/EN; test de flujo y de `deleteAllData`.
6. Docs durables, negativas, emulador, `feature_list.json`/`PROGRESS.md`.

## Implementation Tasks

- [ ] `CONSTRAINTS.md` actualizado.
- [ ] `reminders.ts` (prefijo, builder, parser, sync serializado) y export.
- [ ] `reminders.test.ts`: escenarios 1–6, concurrencia (dos syncs no se intercalan), fallo del scheduler → `null` sin lanzar, ES/EN.
- [ ] `useReminderNavigation` + `_layout`; checkin-reminders.test.tsx sigue verde sin cambios de aserción.
- [ ] Llamadas en `CommitCanicaScreen`, `BlindReviewScreen`, `BlindReviewListScreen`.
- [ ] Claves i18n.
- [ ] `review-reminder.test.tsx` y caso en `deleteAllData.test.ts`.
- [ ] Docs.

## Verification Plan

- Focalizados: `npx jest src/review/__tests__/reminders.test.ts src/__tests__/review-reminder.test.tsx src/__tests__/checkin-reminders.test.tsx src/privacy src/notifications`.
- **Reloj simulado (verificación exigida)**: `reminders.test.ts` con `createFixedClock(T)` + `advanceBy` en `T`, `T+29 d`, `T+30 d − 1 ms`, `T+30 d`, `T+31 d`, comprobando `fireAt` exacto y la conservación/no programación tras el día 30.
- Flujo `renderRouter` (`src/__tests__/review-reminder.test.tsx`): (a) comprometer Canica por la UI → `review-<id>` con `fireAt = scheduled_for` leído de la base; (b) `emitResponse` y `setLastResponse` → `/revisar/<id>`; inválidos no navegan; (c) registrar la Revisión con la Decisión sembrada a −31 d → `review-<id>` cancelado, `checkin-*` ajenos intactos; (d) EN: cuerpo en inglés.
- Greps: `rg "expo-notifications" app src` → solo el adaptador; `rg "Date.now|new Date\(\)" src/review src/navigation` → nada nuevo.
- Gate estándar: `./init.sh` exit 0.
- **Evidencia de emulador: requerida (ligera).** Android + Expo Go (`npx expo start --android`), ES: comprometer una Canica de prueba → permiso concedido → `adb shell dumpsys alarm | grep -i exponent` (o `dumpsys notification`) muestra la alarma; adelantar el reloj del sistema (`adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <scheduled_for + 1 min>`), ver la notificación en la bandeja con la plantilla sin contenido y captura; restaurar `auto_time 1`. Repetir el aviso en EN con otra Decisión (idioma cambiado en Ajustes antes de comprometer). Capturas en `docs/evidence/review-reminder/` (`es-01-notificacion.png`, `en-01-notificacion.png`, salida de `dumpsys` en `evidence.md`). **Tocar** la notificación no es verificable en Expo Go (cierra la app, límite conocido de `checkin-reminders`): queda cubierto por `renderRouter` y pendiente de development build. Si el emulador no está disponible, registrarlo como bloqueo de evidencia (no se acepta sin justificación del validator). iOS sin verificar (sin macOS).

### Negative Checks

1. `fireAt` = `scheduledFor − 1` (o `committedAt + 29 d`) → falla escenario 1.
2. Programar también las vencidas (quitar `scheduledFor > now`) → falla escenario 2.
3. Cancelar `review-*` de elegibles vencidas (keep = solo futuras) → falla escenario 2 (conservación).
4. Excluir `reverted` de los elegibles → falla escenario 4.
5. Cancelar ids sin prefijo `review-` → falla escenario 3 (`checkin-*` ajenos).
6. Incluir `dilemmaText` en el cuerpo → falla escenario 6.
7. `parseReviewReminderData` acepta id no entero → falla flujo (b) inválido.
8. Volver a dos hooks independientes (o no despachar `review`) → falla flujo (b) en frío.
9. Quitar la llamada tras comprometer en `CommitCanicaScreen` → falla flujo (a).

Anotar el número de fallos de cada una y revertir con árbol idéntico (hash).

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), focalizados, negativas con nº de fallos, greps, capturas y `dumpsys` del emulador; en `feature_list.json` y, al aceptar, `docs/evidence/review-reminder/evidence.md`.

## Validator Checklist

- [ ] Alcance: sin migración, sin pantallas nuevas, sin cambios en registro/revelado ni en el calendario de Check-in.
- [ ] Escenarios 1–8 cubiertos por tests nombrados; reloj simulado en la programación.
- [ ] Solo `src/notifications`; prefijo `review-`; nunca toca otros prefijos.
- [ ] Notificación sin contenido (ES/EN); `data` solo `kind` + id.
- [ ] `checkin-reminders.test.tsx` verde sin relajar aserciones.
- [ ] `CONSTRAINTS.md` y `ARCHITECTURE.md` actualizados (dependencias D5/D7).
- [ ] Guardas (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `notifications-boundaries`) intactas.
- [ ] Evidencia de emulador o bloqueo justificado.
- [ ] `feature_list.json` y `PROGRESS.md` actualizados; D1–D7 registradas.
