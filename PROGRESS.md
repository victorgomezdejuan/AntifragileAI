# Progress Log

Estado verificado, pendientes abiertos y registro breve de las últimas sesiones. Las sesiones antiguas están en `docs/progress/`; la evidencia de cada feature, en `feature_list.json`.

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` o está desfasado + `node scripts/check-feature-list.mjs` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `full-cycle-integration-test` está `accepted` en la rama `feature/full-cycle-integration-test` (`feature-flow`, sesión 040; validación independiente 2026-12-15, PR abierta por el orquestador). `beta-anonymous-events` está `accepted` (PR #40, mergeada en `main`). `overconfidence-index` está `accepted` (PR #39, mergeada en `main`). `review-reminder` está `accepted` en la rama `feature/review-reminder` (worktree de `github-flow`; validación independiente 2026-12-14, commit local, publica el orquestador). `blind-review-reveal` está `accepted` en la rama `feature/blind-review-reveal` (commit local, sin push ni PR todavía). `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer` y las seis reglas del Motor (`engine-reversibility-rule`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`), `dilemma-draft-capture`, `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction`, `delete-all-data`, `evaluation-screen`, `llm-facts-prefill`, `commit-canica-decision`, `llm-explanations`, `crisis-signal-interruption`, `commit-ventana-gate`, `decision-barbell-structure`, `active-decisions-list`, `assumption-checkin` , `checkin-reminders` , `stale-reevaluation` y `blind-review-record` (mergeadas en `main`) están `accepted`.
- Siguientes features listas: ver `node scripts/features.mjs ready` (no queda ninguna: las 33 features están `accepted` al mergear esta PR).
- Ciclo completo (`full-cycle-integration-test`, esta rama): `src/__tests__/full-cycle.test.tsx` recorre por la UI, en ES y EN, Dilema → Hechos → Evaluación Ventana → compromiso → Check-in día 14 (Clave Roto, Stale) → Revisión a Ciegas día 30 (registrar, revelar) → I_s +20 en Calibración, con `systemClock.now` delegado en un `FixedClock` (T0 = 2030-01-15) y sin sembrar nada; corre dentro de `./init.sh`. Herramienta E2E aplazada (D4): el recorrido en dispositivo es manual (emulador + Expo Go + hora por `adb`).
- Eventos anónimos de la beta (`beta-anonymous-events`, esta rama): Ajustes tiene la tarjeta "Eventos anónimos de la beta" (switch apagado por defecto; nota de que esta versión no tiene servidor). Con consentimiento (`antifragile.betaEventsConsent`) **y** endpoint `https://` en `expo.extra.betaEventsEndpoint` (hoy sin fijar, así que no se envía nada), la UI emite `dilema_evaluado`, `decision_comprometida` (clase), `checkin_completado` y `revision_revelada` por la puerta `getRecordBetaEvent()` (`src/telemetry`) con payload cerrado `{ schema: 1, event, betaId }` y un UUID aleatorio `antifragile.betaEventsId`; sin cola ni reintento. Desactivar o borrar todos los datos elimina ambas claves. `revealBlindReview` devuelve `{ revealed }`. Sin migración (v5).
- Calibración (`overconfidence-index`, esta rama): la pestaña Calibración muestra el Índice de Sobreconfianza de las Revisiones **reveladas** (Revertidas incluidas): I_s con signo en puntos ("+14 puntos"), dirección por signo, Confianza media y Cumplimiento medio como "N de 100" en dos barras planas, "Basado en N revisiones reveladas" y chip PROVISIONAL si n < 5; estado vacío con n = 0. Se recalcula al enfocar (`loadCalibration`, nunca persistido; borrar una Decisión la excluye). DTO cerrado `CalibrationView`; `PlaceholderScreen` retirado. Sin migración (v5).
- Recordatorio del día 30 (`review-reminder`, esta rama): toda Decisión en `REVIEWABLE_STATUSES` (también Revertidas) sin Resultado Real tiene una notificación local `review-<id>` en su `blind_review.scheduled_for` exacto (plantilla i18n sin contenido, `data` `{ kind: 'review', decisionId }`, canal `review`), programada solo por `syncReviewReminders` (`src/review/reminders.ts`) al arrancar, tras comprometer (encadenada tras la de Check-in), tras registrar y al enfocar Revisión; las vencidas no se reprograman pero se conservan; registrar la cancela. Tocarla abre `/revisar/[id]` vía el hook único `useReminderNavigation` (`src/navigation`, sustituye a `useCheckinReminderNavigation`).
- Revelado de la Revisión a Ciegas (`blind-review-reveal`, esta rama): una Revisión Registrada se revela desde `/revisar/[id]` (botón "Revelar mi razonamiento original", sin diálogo; `revealed_at` = Reloj una sola vez, idempotente, sin cambiar `decision.status`) y muestra "Lo que pensabas · Día 0" (Criterio, Confianza "N de 100" sin `%`, Pre-mortem y Contención si existen, Evaluación sellada como chips o "no disponible") junto a "Lo que ocurrió · Día N" (Resultado Real, Cumplimiento, shocks), de solo lectura; la pestaña Revisión gana la sección Reveladas. DTO cerrado `BlindReviewRevealView`. Sin migración.
- Revisión a Ciegas (`blind-review-record`): la pestaña Revisión lista Disponibles (desde `scheduled_for`, día 30 en ms fijos, sin límite posterior), Programadas (días que faltan) y Registradas sin revelar; `/revisar/[id]` registra una sola vez Resultado Real, Cumplimiento (cumplido/parcial/no cumplido) y 0–3 shocks tras un diálogo, con gate de crisis y sin mostrar el Razonamiento Sellado (excepción D1: el Criterio de Éxito; sin Barra Barbell). Una Decisión en curso pasa a `reviewed`; una Revertida sigue `reverted`. `promoteDueReviews` escribe `pending_review` (informativo) al arrancar y al enfocar Revisión; la Revisión vencida quita el recordatorio de Check-in aunque la Decisión siga `active` (D7). Sin migración (v5).
- Reevaluación (`stale-reevaluation`): una Decisión Stale (Supuesto Clave Roto) sin Resultado Real muestra la Alerta de Reevaluación en Activas (bloque coral + "Reevaluar") y en el Check-in; `/reevaluacion/[id]` ofrece mantener (justificación 1–500, gate de crisis, se guarda y no se vuelve a mostrar), reabrir (Borrador nuevo con `replaces_decision_id`, texto y Opciones copiados; como mucho uno no descartado) y revertir (diálogo; `active`/`pending_review` -> `reverted`, sale de Activas, recordatorios resincronizados, la Revisión a Ciegas se conserva). Registro append-only `reevaluation` (v5).
- Recordatorios de Check-in (`checkin-reminders`): cada Decisión `active` sin Resultado Real tiene una notificación local `checkin-<id>` (plantilla i18n sin contenido, `data` `{ kind, decisionId }`) en `ancla + k·14 d` (ancla = último Check-in o compromiso), sincronizada por `syncCheckinReminders` al arrancar, al enfocar Activas, tras un Check-in y tras comprometer; tocarla abre `/checkin/[id]`. Registro append-only `checkin` (v4), también para "Todo sigue igual". Activas marca `CHECK-IN PENDIENTE` y, con permiso denegado, muestra el aviso `activas-reminders-off`. Primer adaptador real `expo-notifications` (`~58.1.11`) en `src/notifications/expoNotificationScheduler.ts`.
- Check-in de Supuestos (`assumption-checkin`): pulsar una Tarjeta de Activas abre `/checkin/[id]`; el usuario marca cada Supuesto Intacto/Debilitado/Roto (Roto terminal), ve la Validez derivada en vivo y guarda en una transacción (`saveCheckin` → `assumptionRepository.changeState` guardado + fila `assumption_change` `checkin`). `CheckinView` cerrado (texto, peso y estado de los Supuestos además de lo de Activas). Sin migración (v3).
- Pestaña Activas (`active-decisions-list`): `src/tracking` lista las Decisiones `active`/`pending_review` como Tarjetas de Decisión (banda y chip de clase, chip de Validez derivada con `deriveValidity`, Opción elegida y texto del Dilema; Barra Barbell de plantilla si se selló Barbell) con filtros Todas/Fresh/Aging/Stale en memoria y estado vacío; `ActiveDecisionSummary` cerrado (nada sellado). Sin migración (v3).
- `ENGINE_VERSION = '0.6.0'` (reglas 1–6). `OptionFacts` sin campos provisionales (`ruinDomains` informativo).
- Bloqueo actual: ninguno. Remoto `origin` en GitHub y `gh` autenticado; `github-flow` disponible en `main`.
- Esquema de `antifragile.db`: v5 (v2: `option_facts`, `dilemma.facts_confirmed_at`; v3: caché `evaluation_explanation`; v4: registro de Check-ins `checkin`; v5: registro `reevaluation` + índice único `dilemma_one_active_replacement`; `blind-review-record` no añade migración).
- Confirmar los Hechos evalúa el Dilema (`draft`/`evaluated` -> `evaluated`); la Evaluación se recalcula al mostrarla (no se persiste) y solo se sella al comprometer. El cuerpo de Avisos y Señales puede venir del LLM (una llamada por confirmación, caché en `evaluation_explanation`) por la puerta real `getExplainEvaluation()`; sin `extra.explanationEndpoint` en `app.json` (hoy) responde `not_configured` sin red y se ven plantillas.
- Compromiso de una Ventana (`commit-ventana-gate`, esta rama): la Evaluación Ventana ofrece "Comprometer Ventana"; `/compromiso/[id]` añade L_max (acotada en los Hechos de la Opción elegida, texto prerrellenado), Pre-mortem y Plan de Contención y sella con pulsación larga (1,2 s) o diálogo alternativo (botón visible o acción accesible `activate`); `commitVentanaDecision` comparte la transacción con Canica (`sealDecision`). Criterio, Supuestos, L_max, Pre-mortem y Contención pasan por el gate de crisis (también en Canica).
- Estructura Barbell (`decision-barbell-structure`, esta rama): si la Opción elegida tiene Señal Barbell (firme o por duda) en la Evaluación recalculada, `/compromiso/[id]` ofrece la sección opcional `BarbellFields` (chip `BARBELL ~90/10`, Barra Barbell de plantilla, parte segura y apuesta convexa); se sella en `barbell_safe`/`barbell_bet` en la misma transacción (ambas o ninguna, vacío → `NULL`; el servicio rechaza `barbell_not_signaled`); las partes pasan por el gate de crisis; el estado comprometido solo muestra la barra. Sin migración (v3).
- Compromiso (`commit-canica-decision`, PR #24): Canica por `/compromiso/[id]`; en una transacción `evaluated -> committed`, Decisión `active` con Hechos y Evaluación sellados, Supuestos `intact` y Revisión a Ciegas a 30 días; sin migración propia. `withTransaction` serializa por conexión.
- Señales de crisis (`crisis-signal-interruption`, `src/safety`): patrones locales ES/EN (sin red) al guardar un Borrador (se guarda y se muestran los Recursos de ayuda), en `requestPrefill` antes de la puerta del LLM y en `confirmFacts` antes de `evaluate()`; `crisisSignal: true` del LLM descarta el resultado y marca el Dilema solo en memoria; ruta `/recursos-ayuda` con recursos por región (ES/US/GB + fallback, pendientes de revisión humana).
- Prefill del LLM: "Pedir análisis" en el formulario de Hechos de un Borrador, solo en memoria hasta "Confirmar Hechos"; la app llama al proxy solo por `getExtractDilemma()` y `getExplainEvaluation()`; token anónimo compartido en `antifragile.installationToken`; URLs del proxy sin fijar (`app.json` `extra.extractionEndpoint` / `extra.explanationEndpoint`).
- Última verificación de producto: 2026-12-15 — `./init.sh` exit 0: typecheck, lint y 106 suites / 1945 tests en verde (`feature/full-cycle-integration-test`, sesión 040). Último recorrido en emulador Android ES/EN: 2026-12-15 (`full-cycle-integration-test`: ciclo completo con la hora avanzada a día 14 y día 30; el Expo Go del emulador queda con una Decisión EN revelada e idioma English).

## Pendientes y riesgos abiertos

Consolidado el 2026-12-02 a partir de los "Riesgos sin resolver" de las sesiones 001–015 (solo lo que sigue abierto). Quien cierre un punto lo borra de aquí y lo registra en su sesión. Los riesgos de producto viven en `docs/risks-and-open-questions.md`.

### Obligaciones de features futuras

- Toda feature que añada un almacén local lo añade a `deleteAllData` y a su test (`CONSTRAINTS.md`).
- Eventos de la beta (`beta-anonymous-events`): antes de medir la beta hay que desplegar un receptor, fijar `expo.extra.betaEventsEndpoint` (`https://`) y revisar la política de privacidad de la beta (el aviso no menciona los eventos; D9). Todo evento o propiedad nueva cambia antes la regla de `CONSTRAINTS.md`.
- Editar el **texto u Opciones** de un Dilema `evaluated` (D9 de `evaluation-screen`): el editor sigue siendo solo `draft`; hoy solo se pueden corregir los Hechos. La feature que lo añada debe devolverlo a `draft` (o reevaluar en la misma transacción) y anular `facts_confirmed_at`.
- Escritores futuros: `option_facts` y `assumption` no tienen trigger de sellado en INSERT (D4 de `commit-canica-decision`, sin migración para no chocar con la v3 de `llm-explanations`); hoy solo insertan `confirmFacts` (estado en `markEvaluated`) y `sealDecision` (`commitCanicaDecision`/`commitVentanaDecision`, estado en `markCommitted`). `assumption-checkin` no inserta en esas tablas: solo hace `UPDATE` de `assumption.state` guardado (estado anterior + Decisión en curso + sin Resultado Real) e inserta en `assumption_change`. Todo escritor nuevo debe comprobar el estado en la misma transacción o añadir el trigger en una migración nueva.
- Toda feature que analice o evalúe texto nuevo del usuario (notas de Check-in/Revisión) pasa por el gate de crisis de `src/safety` (`CONSTRAINTS.md`); al comprometer ya se escanean Criterio, Supuestos, partes del Barbell, L_max, Pre-mortem y Contención.
- `decision.status` solo lo escriben `markReverted` (`revertDecision`), `markPendingReviewDue` (`promoteDueReviews`) y `markReviewed` (`recordBlindReview`); las filas de `reevaluation` solo las insertan `maintainDecision`/`revertDecision`/`reopenDecision` con su guarda (`CONSTRAINTS.md`). Archivar (`archived`) aún no tiene escritor.
- Toda feature sobre Decisiones: la Validez se deriva siempre con `deriveValidity` de `src/tracking` (no se persiste); toda pantalla nueva sobre Decisiones parte de un DTO cerrado como `ActiveDecisionSummary` (escudo anti-retrospectiva).
- Proxy LLM: adaptador de plataforma y despliegue pendientes (región UE, secretos gestionados; `proxy/README.md`); al desplegar, fijar las URL `https://` en `app.json` -> `expo.extra.extractionEndpoint` y `expo.extra.explanationEndpoint` y verificar en dispositivo el éxito real del prefill y de las explicaciones (hoy solo con dobles). El rate limiting es en memoria por instancia y el token es autogenerado (falsificable).
- Mantenimiento LLM (follow-up de `llm-explanations`): consolidar la llamada al upstream de `proxy/handler.ts` con `proxy/upstream.ts` y el cliente `src/llm/client.ts` con `src/llm/explanationClient.ts` (hoy duplicados y cubiertos por sus tests; no se hizo en la integración para no tocar el código aceptado de la extracción).
- Migraciones: `main` está en v5 (`reevaluation`); `blind-review-record` no añade migración; la siguiente que añada esquema usa v6 (o renumera la suya si choca con otra rama paralela).
- Borrar una Decisión deja su Dilema en `committed` sin Decisión (el trigger impide volver atrás); decidir cuando exista una feature que borre Decisiones.

### Producto y legal (no bloqueante)

- Recursos de ayuda (`crisis-signal-interruption`, D6): números y textos de `src/safety/resources.ts` (ES 024/112, US 988/911, GB Samaritans 116 123/999, fallback 112 UE + Find A Helpline) **pendientes de revisión humana** antes de publicar; LatAm sin recursos propios. La lista de patrones locales también merece revisión experta (falsos negativos/positivos).
- Flag de crisis del LLM solo en memoria (`crisis-signal-interruption`, D4): tras reiniciar la app, un Dilema marcado solo por el LLM (sin patrón local) puede evaluarse rellenando el formulario a mano. Decisión humana: persistirlo en una migración v4.
- Texto del aviso pendiente de revisión legal/usuario: mención de Anthropic sin verificar frente a su política de retención/entrenamiento; números de emergencia de ejemplo; RGPD y las tiendas pueden exigir una política de privacidad enlazada. Cualquier cambio de contenido sube `DISCLAIMER_VERSION`.
- "U >> L" (Upside acotado muy superior a una L_max pequeña) clasifica hoy como `linear`; diferido a beta (necesita magnitud de Upside y nueva versión del Motor).

### Calidad, guardas y plataforma

- Herramienta E2E aplazada (`full-cycle-integration-test`, D4, **pendiente de revisión humana**): sin Maestro/Detox; el ciclo lo cubre `full-cycle.test.tsx` y el recorrido en dispositivo es manual. Revisión humana opcional: convertir el patrón de reloj simulado (D1) en regla de `CONSTRAINTS.md` para tests de flujo nuevos (hoy varios tests siembran relativo a la hora real).
- Emulador: el Expo Go del emulador compartido tenía una base v3 (de la rama `llm-explanations`) y esta rama (v2) muestra `DatabaseVersionError`; para el recorrido de `commit-canica-decision` se borraron los datos de Expo Go (`adb shell pm clear host.exp.exponent`). Quien alterne ramas con distinto esquema en el mismo emulador tendrá que hacer lo mismo.
- Jest: en 1 de 3 ejecuciones completas apareció "A worker process has failed to exit gracefully" (sin fallos; no se reproduce en las suites nuevas por separado). Sin diagnosticar (`--detectOpenHandles`).
- "Confirmar Hechos" deshabilitado durante el análisis (`llm-facts-prefill`, I5) sin test automatizado: `fireEvent.press` de RNTL v14 espera al manejador asíncrono dentro de `act`.
- Guardas heurísticas: la de literales de UI es por línea (no ve JSX multilínea ni props con otros nombres) y la de pureza del Motor es por texto (no detectaría un import dinámico).
- Rutas tipadas: viven en `.expo/types` (ignorado) y solo se regeneran con `npx expo start`; sin ese fichero `tsc` acepta cualquier ruta.
- Accesibilidad (`overconfidence-index`): en el emulador, `font_scale` 1.3 no cambió el tamaño del texto en Expo Go ni tras reabrirlo, así que la Calibración con texto grande queda sin verificar (las barras usan `flexWrap` en la cabecera).
- Accesibilidad: con `font_scale` 1.3 la pestaña "Calibración"/"Calibration" se trunca ("Calibra…"); las etiquetas accesibles de pestaña ("…, tab, 1 of 4") las genera React Navigation en inglés.
- Dependencias: `npx expo-doctor` 19/20 por deriva de parches preexistente (arreglar con `npx expo install --check` en una tarea de mantenimiento); `npm audit` con vulnerabilidades moderadas transitivas del toolchain de Expo (no usar `npm audit fix --force`).
- Jest: en una ejecución con la caché de transformación fría, el primer test de `evaluation-screen.test.tsx` superó el `testTimeout` de 20 s y arrastró al resto de la suite (act solapados); tres ejecuciones completas posteriores y `./init.sh` en verde. Vigilar si se repite (subir el timeout de ese test o calentar la caché).
- Sin verificar: iOS (no hay macOS; tampoco `deleteDatabaseAsync` y sus ficheros WAL en iOS); el borrado de `delete-all-data` en dispositivo (solo tests: el Expo Go del emulador tenía datos de otra sesión); ausencia de destello blanco al arrancar en build nativa; `StartupErrorScreen` solo por tests. `node:sqlite` es experimental (solo tests).
- Nombre: el sufijo `-warning` de `engine-skin-in-the-game-warning` ya no describe la salida (es una Señal); solo afecta al id.

### Notas de entorno

- Notificaciones en Expo Go (Android, `checkin-reminders`): las locales se programan y se muestran (alarma `RTC_WAKEUP` inexacta, ventana +1 h), pero `setNotificationChannelAsync` falla con un NullPointerException (se usa el canal de reserva de Expo Go) y **tocar la notificación cierra Expo Go** (`LauncherActivity`: "Cannot access database on the main thread"). Verificar la apertura del Check-in al tocar en una development build. Para ver una notificación sin esperar 14 días: `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>` (y restaurar `auto_time 1`). `expo start` actualizó Expo Go a 58.0.7 reinstalándolo (se borran sus datos).
- Con Expo Go, cambiar `font_scale` (o cualquier cambio de configuración que recargue) con el modo avión activo hace fallar la recarga del bundle ("Failed to download remote update"): las pruebas offline se hacen con el bundle ya cargado y sin tocar la configuración. El arranque en frío sin red queda sin verificar hasta tener una build.
- Emulador Android (Medium_Phone_API_36.1 + Expo Go 58.0.6, actualizado por `expo start` desde 58.0.5): el primer `adb install`/`expo start --android` puede colgar el servicio package; se resuelve con arranque en frío del emulador. El botón flotante de Expo Go tapa la esquina superior derecha del header (solo Expo Go).

## Registro de sesiones

Sesiones archivadas (texto literal en `docs/progress/sessions-001-013.md`, `docs/progress/sessions-014-015.md`, `docs/progress/sessions-016.md`, `docs/progress/sessions-017-019.md`, `docs/progress/sessions-020.md`, `docs/progress/sessions-021.md`, `docs/progress/sessions-022.md`, `docs/progress/sessions-023.md`, `docs/progress/sessions-024-030.md`, `docs/progress/sessions-031.md`, `docs/progress/sessions-032.md`, `docs/progress/sessions-033.md`, `docs/progress/sessions-034.md`, `docs/progress/sessions-035.md` y `docs/progress/sessions-036.md`):

| Sesión | Fecha | Feature / objetivo | Resultado |
| --- | --- | --- | --- |
| 001 | 2026-11-09 | Descubrimiento y harness mínimo | Docs de descubrimiento, `AGENTS.md`, `init.sh`, `feature_list.json` (33 features) |
| 002 | 2026-11-09 | `bootstrap-expo-app` | accepted |
| 003 | 2026-11-20 | `design-theme-tokens` | accepted |
| 004 | 2026-11-20 | `i18n-es-en` | accepted |
| 005 | 2026-11-20/23 | `local-db-schema` | accepted |
| 006 | 2026-11-23 | `onboarding-disclaimer` | accepted |
| 007 | 2026-11-23 | `engine-reversibility-rule` | accepted |
| 008 | 2026-11-24 | `engine-asymmetry-profile` | accepted |
| 009 | 2026-11-24 | `engine-barbell-signal` | accepted |
| 010 | 2026-11-24 | `engine-via-negativa-signal` | accepted |
| 011 | 2026-11-24 | `engine-lindy-signal` | accepted |
| 012 | 2026-11-25 | `engine-skin-in-the-game-warning` | accepted |
| 013 | 2026-11-26 | `dilemma-draft-capture` | accepted (tras un revise de docs) |
| 014 | 2026-12-02 | Skill `github-flow` adaptada (tooling) | sin cambio de estado |
| 015 | 2026-12-02 | Revisión de skills y harness (`check-feature-list.mjs`) | sin cambio de estado |
| 016 | 2026-12-02 | Reducir el contexto de `PROGRESS.md`/`ARCHITECTURE.md` (docs) | sin cambio de estado |
| 017 | 2026-12-02 | Reducir `feature_list.json` (evidencia a `docs/evidence/`) | sin cambio de estado |
| 018 | 2026-12-02 | Retirar las skills de descubrimiento (tooling) | sin cambio de estado |
| 019 | 2026-12-02 | Permisos de Claude Code y publicación automática (push + PR) | sin cambio de estado |
| 020 | 2026-12-02 | `facts-manual-form` | accepted |
| 021 | 2026-12-08 | `dilemma-discard` | accepted |
| 022 | 2026-12-08 | `llm-proxy-extraction` | accepted |
| 023 | 2026-12-08 | `delete-all-data` | accepted |
| 024 | 2026-12-08 | `evaluation-screen` | accepted |
| 025 | 2026-12-09 | `llm-facts-prefill` | accepted |
| 026 | 2026-12-09 | `commit-canica-decision` | accepted |
| 027 | 2026-12-09 | `llm-explanations` | accepted |
| 028 | 2026-12-10 | `crisis-signal-interruption` | accepted |
| 029 | 2026-12-10 | `commit-ventana-gate` | accepted |
| 030 | 2026-12-10 | `decision-barbell-structure` | accepted |
| 031 | 2026-12-11 | `active-decisions-list` | accepted |
| 032 | 2026-12-12 | `assumption-checkin` | accepted |
| 033 | 2026-12-12 | `checkin-reminders` | accepted |
| 034 | 2026-12-12 | `stale-reevaluation` | accepted |
| 035 | 2026-12-12 | `blind-review-record` | accepted |
| 036 | 2026-12-14 | `blind-review-reveal` | accepted |

### Sesión 037

- Fecha: 2026-12-14
- Objetivo: `review-reminder` (implementer; spec `docs/specs/review-reminder.md`, D1–D7; rama `feature/review-reminder`, worktree de `github-flow`).
- Completado: `CONSTRAINTS.md` antes del código (regla de `syncReviewReminders` y del hook único de navegación); `src/review/reminders.ts` (`syncReviewReminders`, `buildReviewReminder`, `parseReviewReminderData`, prefijo `review-`, canal `review`) y export; `src/navigation/useReminderNavigation.ts` (despacho por `kind`) en `_layout`, eliminado `useCheckinReminderNavigation`; llamadas en arranque, `CommitCanicaScreen`, `BlindReviewScreen` y `BlindReviewListScreen`; claves i18n ES/EN; tests `src/review/__tests__/reminders.test.ts` (24, reloj simulado) y `src/__tests__/review-reminder.test.tsx` (6, `renderRouter`), caso nuevo en `deleteAllData.test.ts`; docs (`ARCHITECTURE.md`, `modules.md`, `domain-model.md`, `risks-and-open-questions.md`).
- Verificación ejecutada: `./init.sh` exit 0 (97 suites / 1852 tests); negativas 1–9 ejecutadas y revertidas (sha1 del árbol idéntico); recorrido en emulador Android ES/EN (alarmas a +14 d y +30 d exactos, notificación `review-1`/`review-2` con la plantilla sin contenido; capturas en `docs/evidence/review-reminder/`). Detalle en `feature_list.json`.
- Desviación: tres tests existentes usaban `review-*` como id "ajeno" o `kind: 'review'` como "inválido" (`checkin-reminders.test.tsx`, `blind-review-record.test.tsx`, `delete-all-data.test.tsx`); ahora son de esta feature, así que se cambiaron a `other-*`/`kind: 'otro'` con la misma intención (la spec pedía "sin cambios de aserción" en `checkin-reminders`, no era posible literalmente). En `delete-all-data.test.tsx` y `blind-review-record.test.tsx` se añadió además la aserción del `review-<id>` propio.
- Riesgos sin resolver: D2, D3, D5 y D7 pendientes de revisión humana en la PR; tocar la notificación no se verificó en dispositivo (Expo Go) y iOS sin verificar; `expectNothingDeleted` de `delete-all-data.test.tsx` depende de la fecha real (la Decisión sembrada en `FIXED_NOW` deja de ser elegible tras 2026-12-20, ya pasaba con `checkin-<id>`).
- Validación: 2026-12-14 validator (independiente) **accept** — `./init.sh` exit 0, negativas N1/N2/N3/N7/N8 re-ejecutadas y revertidas, capturas y dumpsys coherentes; renombrado de fixtures aceptado como desviación justificada. Evidencia archivada en `docs/evidence/review-reminder/evidence.md`.
- Siguiente paso: publicar la PR (orquestador de `github-flow`); siguiente feature `overconfidence-index` (planner).

### Sesión 038

- Fecha: 2026-12-15
- Objetivo: `overconfidence-index` (implementer; spec `docs/specs/overconfidence-index.md`, D1–D10; rama `feature/overconfidence-index`, `feature-flow`).
- Completado: `CONSTRAINTS.md` antes del código (escudo con `CalibrationView`, lectura única `listRevealedCalibrationSamples` sin persistir ni cachear, cifras en puntos sin `%` con n y provisional) y `docs/domain-model.md`; lector de solo lectura en `blindReviewRepository`; módulo `src/calibration` (`computeOverconfidenceIndex` puro, `toCalibrationView`, `loadCalibration`, `CalibrationScreen`, `OverconfidenceIndicator`); ruta `calibracion` real; `PlaceholderScreen` y `placeholder.*` retirados; `navigation.test.tsx` adaptado con los mismos casos; `ARCHITECTURE.md`, `modules.md`, `DESIGN.md` (indicador con barras; anillo diferido) y `risks-and-open-questions.md`.
- Verificación ejecutada: `./init.sh` exit 0 (100 suites / 1878 tests, +26); negativas N1–N7 ejecutadas y revertidas (md5 idéntico); recorrido en emulador Android EN/ES con Decisión nueva por la UI, reloj +31 d, registrar (sigue vacía) y revelar (1 y 2 reveladas). Detalle en `feature_list.json`.
- Desviación: el redondeo a puntos usa `toFixed(9)` antes de `Math.round` (sin él, p. ej. 29/2 = 14,5 salía 14 por coma flotante; test añadido). `font_scale` 1.3 no se pudo verificar en Expo Go.
- Riesgos sin resolver: D2, D4, D5 y D6 pendientes de revisión humana en la PR; iOS sin verificar; el emulador compartido queda con 2 Revisiones reveladas de prueba y el idioma en Español.
- Validación: 2026-12-15 validator (independiente) accept — `./init.sh` exit 0 (100 suites / 1878 tests), negativas N1, N2, N4, N5, N7 re-ejecutadas; nota menor: `ARCHITECTURE.md` dice que `src/calibration` solo lee de `@/db` pero importa el tipo `Clock`. Evidencia en `docs/evidence/overconfidence-index/evidence.md`.
- Siguiente paso: revisar y mergear la PR; siguiente feature `beta-anonymous-events` (planner).

### Sesión 039

- Fecha: 2026-12-15
- Objetivo: `beta-anonymous-events` (implementer; spec `docs/specs/beta-anonymous-events.md`, D1–D10; rama `feature/beta-anonymous-events`, `feature-flow`).
- Completado: módulo `src/telemetry` (payload cerrado y validador, consentimiento e id aleatorio en AsyncStorage, endpoint de `expo.extra`, cliente `https://` con timeout, puerta inyectable, `trackBetaEvent`, `BetaEventsConsentCard`); emisión con `void` en `FactsForm`, `CommitCanicaScreen`, `CheckinScreen` (con cambios y "Todo sigue igual") y `BlindReviewScreen` (solo si `revealBlindReview` devuelve `{ revealed: true }`, D8); tarjeta en `app/ajustes.tsx`; i18n ES/EN; tests nuevos (`events`, `consent`, `gateway`, `telemetry-boundaries`, flujo `beta-anonymous-events.test.tsx`) y ampliados (`reveal`, `deleteAllData`, copy de `delete-all-data.test.tsx`). Docs: `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, `technical-discovery.md`, `risks-and-open-questions.md`. Sesión 034 archivada en `docs/progress/sessions-034.md`.
- Verificación ejecutada: `./init.sh` exit 0 (105 suites / 1943 tests); negativas N1–N7 (+N5b, N6a/b, N7a/b) ejecutadas y revertidas (md5 idéntico); recorrido en emulador Android ES/EN con 7 capturas en `docs/evidence/beta-anonymous-events/`. Detalle en `feature_list.json`.
- Desviaciones: la comprobación 2xx del cliente usa `Math.floor(status / 100) === 2` porque la guarda de literales de UI (por línea) confundía `>= 200 && < 300 ?` con JSX; la tarjeta muestra el error de guardado como texto `accessibilityRole="alert"` (no `Alert.alert`); el flujo vigila la consola sin silenciarla (la base registra `[db] schema ...`) y comprueba que no aparezcan centinelas ni nada de la telemetría. En el emulador el idioma del sistema es inglés, así que la captura del onboarding tras borrar sale en EN.
- Riesgos sin resolver: D3, D7 y D9 pendientes de revisión humana en la PR; sin receptor ni endpoint el envío real solo se verifica con `fetch` falso; infraconteo sin red (sin cola, D7); iOS sin verificar; el emulador compartido queda sin datos (borrado) con idioma Español.
- Validación: 2026-12-15 validator (independiente) accept — `./init.sh` exit 0 (105 suites / 1943 tests), negativas N1, N2 y N5 re-ejecutadas; hallazgo menor: carrera en vuelo al revocar/borrar (puede recrearse el id y salir un evento). Evidencia en `docs/evidence/beta-anonymous-events/evidence.md`.
- Siguiente paso: revisar y mergear la PR; siguiente feature `full-cycle-integration-test` (planner).

### Sesión 040

- Fecha: 2026-12-15
- Objetivo: `full-cycle-integration-test` (implementer; spec `docs/specs/full-cycle-integration-test.md`, D1–D6; rama `feature/full-cycle-integration-test`, `feature-flow`).
- Completado: test nuevo `src/__tests__/full-cycle.test.tsx` (ciclo completo por la UI, `describe.each` ES/EN con literales a mano, spy de `systemClock.now` sobre un `FixedClock`, día 14 y día 30 en sus fronteras exactas, notificaciones y base solo leídas); recorrido en emulador ES/EN con 22 capturas e índice en `docs/evidence/full-cycle-integration-test/`; docs `ARCHITECTURE.md` (Tiempo), `docs/risks-and-open-questions.md` (Herramienta E2E aplazada, D4) y `docs/technical-discovery.md`. Sin cambios de producto. Sesión 035 archivada en `docs/progress/sessions-035.md`.
- Verificación ejecutada: el test 3 veces seguidas (2/2); `./init.sh` exit 0 (106 suites / 1945 tests); negativas N1–N5 de la spec ejecutadas y revertidas (2/2/2/2/1 fallos). Detalle en `feature_list.json`.
- Desviaciones: D6 no aplicado (`delete-all-data.test.tsx` pasa hoy). El primer toque tras el diálogo de permiso de notificaciones no llegó a la app en el emulador (se repitió; solo afecta al recorrido manual).
- Riesgos sin resolver: D4 pendiente de revisión humana; iOS sin verificar; `delete-all-data.test.tsx` sigue rompiéndose a partir del 2026-12-20 (fuera de alcance, ver Pendientes).
- Validación: 2026-12-15 validator (independiente) accept — test 2/2, `./init.sh` exit 0 (106 suites / 1945 tests), negativas N3, N4 y N5 re-ejecutadas; D4 pendiente de revisión humana. Evidencia en `docs/evidence/full-cycle-integration-test/evidence.md`.
- Siguiente paso: revisar y mergear la PR; arreglar `delete-all-data.test.tsx` antes del 2026-12-20.

### Sesión 041

- Fecha: 2026-12-15
- Objetivo: arreglo de soporte (sin feature): `src/__tests__/delete-all-data.test.tsx` dependía de la fecha real y fallaba desde el 2026-12-20 (rama `fix/delete-all-data-date-test`).
- Completado: el test fija `systemClock.now` a `FIXED_NOW + 15 d` (mismo patrón que `full-cycle.test.tsx`): la Decisión sembrada sigue `active` con Check-in (+28 d) y Revisión (+30 d) futuros. Sin cambios de producto. Riesgo cerrado en Pendientes. Sesión 036 archivada en `docs/progress/sessions-036.md`.
- Verificación ejecutada: con fecha simulada 2026-12-21 (fake timers solo de `Date`, inyectados temporalmente y revertidos) el test original falla (2 de 6) y el arreglado pasa (6/6); con la fecha real 6/6; `./init.sh` exit 0 (106 suites / 1945 tests).
- Siguiente paso: revisar y mergear la PR.
