# Progress Log

Estado verificado, pendientes abiertos y registro breve de las últimas sesiones. Las sesiones antiguas están en `docs/progress/`; la evidencia de cada feature, en `feature_list.json`.

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` o está desfasado + `node scripts/check-feature-list.mjs` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `blind-review-reveal` está `accepted` en la rama `feature/blind-review-reveal` (commit local, sin push ni PR todavía). `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer` y las seis reglas del Motor (`engine-reversibility-rule`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`), `dilemma-draft-capture`, `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction`, `delete-all-data`, `evaluation-screen`, `llm-facts-prefill`, `commit-canica-decision`, `llm-explanations`, `crisis-signal-interruption`, `commit-ventana-gate`, `decision-barbell-structure`, `active-decisions-list`, `assumption-checkin` , `checkin-reminders` , `stale-reevaluation` y `blind-review-record` (mergeadas en `main`) están `accepted`.
- Siguientes features listas: `review-reminder`.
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
- Última verificación de producto: 2026-12-14 — `./init.sh` exit 0: typecheck, lint y 95 suites / 1821 tests en verde (`feature/blind-review-reveal`, sesión 036 y su reparación). Último recorrido en emulador Android ES/EN: 2026-12-14 (`blind-review-reveal`: Canica Registrada -> Revelar -> comparación -> Reveladas; Ventana nueva -> compromiso -> reloj +31 d -> registrar -> Revelar -> comparación con Pre-mortem, Contención y chips; EN lista y comparación). iOS sin verificar.

## Pendientes y riesgos abiertos

Consolidado el 2026-12-02 a partir de los "Riesgos sin resolver" de las sesiones 001–015 (solo lo que sigue abierto). Quien cierre un punto lo borra de aquí y lo registra en su sesión. Los riesgos de producto viven en `docs/risks-and-open-questions.md`.

### Obligaciones de features futuras

- `review-reminder`: programar el recordatorio del día 30 solo por `src/notifications` (adaptador `expo-notifications` ya registrado al arrancar por `checkin-reminders`) con su propio prefijo de id (nunca `checkin-`), texto de plantilla sin contenido y `data` solo con códigos e ids; cubrir con test que `deleteAllData` lo cancela. La disponibilidad se deriva con `isReviewAvailable` (`src/review/schedule.ts`), no de `pending_review`; una Decisión con la Revisión vencida ya no tiene recordatorio de Check-in (D3 de `checkin-reminders`, D7 de `blind-review-record`): lo cubre este recordatorio, también para Revertidas (`REVIEWABLE_STATUSES`). Tocarlo debe abrir `/revisar/[id]`.
- Toda feature que añada un almacén local lo añade a `deleteAllData` y a su test (`CONSTRAINTS.md`).
- Editar el **texto u Opciones** de un Dilema `evaluated` (D9 de `evaluation-screen`): el editor sigue siendo solo `draft`; hoy solo se pueden corregir los Hechos. La feature que lo añada debe devolverlo a `draft` (o reevaluar en la misma transacción) y anular `facts_confirmed_at`.
- Escritores futuros: `option_facts` y `assumption` no tienen trigger de sellado en INSERT (D4 de `commit-canica-decision`, sin migración para no chocar con la v3 de `llm-explanations`); hoy solo insertan `confirmFacts` (estado en `markEvaluated`) y `sealDecision` (`commitCanicaDecision`/`commitVentanaDecision`, estado en `markCommitted`). `assumption-checkin` no inserta en esas tablas: solo hace `UPDATE` de `assumption.state` guardado (estado anterior + Decisión en curso + sin Resultado Real) e inserta en `assumption_change`. Todo escritor nuevo debe comprobar el estado en la misma transacción o añadir el trigger en una migración nueva.
- Toda feature que analice o evalúe texto nuevo del usuario (notas de Check-in/Revisión) pasa por el gate de crisis de `src/safety` (`CONSTRAINTS.md`); al comprometer ya se escanean Criterio, Supuestos, partes del Barbell, L_max, Pre-mortem y Contención.
- `overconfidence-index`: leer solo Revisiones con `revealed_at` no nulo (escritas únicamente por `revealBlindReview`); I_s, deltas y "gap" no se muestran en la comparación de `blind-review-reveal` y nunca se muestra la justificación de mantener (`reevaluation.justification`).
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

- Emulador: el Expo Go del emulador compartido tenía una base v3 (de la rama `llm-explanations`) y esta rama (v2) muestra `DatabaseVersionError`; para el recorrido de `commit-canica-decision` se borraron los datos de Expo Go (`adb shell pm clear host.exp.exponent`). Quien alterne ramas con distinto esquema en el mismo emulador tendrá que hacer lo mismo.
- Jest: en 1 de 3 ejecuciones completas apareció "A worker process has failed to exit gracefully" (sin fallos; no se reproduce en las suites nuevas por separado). Sin diagnosticar (`--detectOpenHandles`).
- "Confirmar Hechos" deshabilitado durante el análisis (`llm-facts-prefill`, I5) sin test automatizado: `fireEvent.press` de RNTL v14 espera al manejador asíncrono dentro de `act`.
- Guardas heurísticas: la de literales de UI es por línea (no ve JSX multilínea ni props con otros nombres) y la de pureza del Motor es por texto (no detectaría un import dinámico).
- Rutas tipadas: viven en `.expo/types` (ignorado) y solo se regeneran con `npx expo start`; sin ese fichero `tsc` acepta cualquier ruta.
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

Sesiones archivadas (texto literal en `docs/progress/sessions-001-013.md`, `docs/progress/sessions-014-015.md`, `docs/progress/sessions-016.md`, `docs/progress/sessions-017-019.md`, `docs/progress/sessions-020.md`, `docs/progress/sessions-021.md`, `docs/progress/sessions-022.md`, `docs/progress/sessions-023.md`, `docs/progress/sessions-024-030.md` y `docs/progress/sessions-031.md`):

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

### Sesión 032

- Fecha: 2026-12-12
- Objetivo: `assumption-checkin` (implementer; spec `docs/specs/assumption-checkin.md`, D1–D9; rama `feature/assumption-checkin`, en paralelo con `blind-review-record`).
- Completado: `assumptionRepository.changeState` (guardado, con historial); `src/tracking/checkin.ts` (`ASSUMPTION_STATES`, `isAllowedTransition`, `loadCheckin` con `CheckinView` cerrado, `saveCheckin` en una transacción) y `errors.ts` (`CheckinError`); `CheckinScreen` y ruta protegida `app/checkin/[id].tsx`; `ActiveDecisionCard` pulsable; i18n `checkin.*` y `activas.card.a11yCheckin` ES/EN; `deleteAllData` cubre `assumption_change` en sus tests. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (1 regla ampliada, 1 nueva), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D9 en Decided). Sin migración.
- Verificación ejecutada: `./init.sh` exit 0 (82 suites / 1591 tests, +56); negativas N1–N8 (+N2b, N3b, N5b) ejecutadas y revertidas (árbol idéntico); recorrido en emulador Android ES/EN (capturas en `docs/evidence/assumption-checkin/`). Detalle en `feature_list.json` y `docs/evidence/assumption-checkin/evidence.md`.
- Riesgos sin resolver: D1 (transiciones, Roto terminal) y D3 (`CheckinView` con texto de Supuestos) pendientes de revisión humana en la PR; clave `checkin.intro` añadida fuera de la lista de la spec; un error inesperado (no `CheckinError`) al guardar se muestra con el mensaje de `state_conflict`; conflicto probable con `blind-review-record` en `PROGRESS.md`, `feature_list.json`, i18n, `app/_layout.tsx` y docs; iOS sin verificar. En el Expo Go del emulador la Decisión ficticia "Pruebo un curso de ceramica?" queda STALE y el idioma en Español. Registro con 9 sesiones (024–032): archivado aplazado al merge, como en sesiones anteriores.
- Validación: 2026-12-12 validator (independiente): accept — `./init.sh` exit 0 (82 / 1591); negativas N1, N2, N3, N4 y N6 re-ejecutadas y revertidas; desviaciones menores aceptadas. Estado `accepted`, evidencia archivada en `docs/evidence/assumption-checkin/evidence.md`.
- Siguiente paso: revisión humana y merge de la PR (D1 y D3); siguiente feature lista `blind-review-record`.

### Sesión 033

- Fecha: 2026-12-12
- Objetivo: `checkin-reminders` (implementer; spec `docs/specs/checkin-reminders.md`, D1–D10; rama `feature/checkin-reminders`).
- Completado: `npx expo install expo-notifications` (~58.1.11, sin plugin en `app.json`); migración v4 (tabla append-only `checkin` con backfill desde `assumption_change`) y `checkinRepository` guardado; `saveCheckin` escribe la fila y `recordUnchangedCheckin` ("Todo sigue igual"); `checkinSchedule.ts` (puro) y `reminders.ts` (`syncCheckinReminders`, serializado, nunca lanza); adaptador `expoNotificationScheduler.ts` registrado en `app/_layout.tsx` y `useCheckinReminderNavigation` (tocar abre `/checkin/[id]`); `checkinDue` en el DTO de Activas, chip `CHECK-IN PENDIENTE` y aviso `activas-reminders-off`; i18n `reminders.*`, `checkin.confirmUnchanged`/`savedUnchanged`, `activas.card.checkinDue`, `activas.remindersOff.*` ES/EN. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D10 en Decided).
- Verificación ejecutada: `./init.sh` exit 0 (87 suites / 1660 tests, +69); negativas N1–N9 ejecutadas y revertidas (`cmp` idéntico); recorrido en emulador Android ES/EN con la notificación mostrada (reloj +15 d) y el aviso con permiso denegado (capturas en `docs/evidence/checkin-reminders/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D1, D3, D4 y D9 pendientes de revisión humana en la PR; desviaciones de D5 por el emulador (`denied` con `canAskAgain` = `undetermined`; canal Android best effort); tocar la notificación en Expo Go cierra la app (límite de Expo Go: navegación solo verificada por `renderRouter`, pendiente de development build); iOS sin verificar; conflicto probable con `blind-review-record` en migraciones (v4), `PROGRESS.md`, `feature_list.json`, i18n, `app/_layout.tsx` y docs. Registro con 10 sesiones (024–033): archivado aplazado al merge, como en sesiones anteriores.
- Validación: 2026-12-12 validator (independiente): accept — `./init.sh` exit 0 (87 / 1660); negativas N3 (variante), N4, N5 y N6 re-ejecutadas y revertidas; desviaciones 1–7 aceptadas. Estado `accepted`, evidencia archivada en `docs/evidence/checkin-reminders/evidence.md`.
- Siguiente paso: revisión humana y merge de la PR (D1, D3, D4, D9; probar tap-to-open en un development build antes de publicar); siguiente feature lista `stale-reevaluation`.

### Sesión 034

- Fecha: 2026-12-12
- Objetivo: `stale-reevaluation` (implementer; spec `docs/specs/stale-reevaluation.md`, D1–D10; rama `feature/stale-reevaluation`).
- Completado: migración v5 (tabla append-only `reevaluation` con CHECKs y trigger con única excepción para `deleteDiscarded`; índice único parcial `dilemma_one_active_replacement`); `reevaluationRepository` (INSERT guardado: Decisión en curso, sin Resultado Real, Supuesto Clave Roto), `decisionRepository.markReverted` y `dilemmaRepository.getActiveReplacement`; servicios `loadReevaluation`/`maintainDecision`/`revertDecision`/`reopenDecision` (`src/tracking/reevaluation.ts`, `ReevaluationView` cerrado, gate de crisis en la justificación); badge `reevaluation` en `ActiveDecisionSummary` y bloque de alerta en `ActiveDecisionCard`; botón "Reevaluar la Decisión" en el Check-in Stale; ruta `/reevaluacion/[id]` (`ReevaluationScreen`); nota `draft-replaces-note` en el editor de Borrador; i18n ES/EN. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md` (D1–D10 en Decided).
- Verificación ejecutada: `./init.sh` exit 0 (89 suites / 1732 tests, +72); negativas N1–N8 ejecutadas y revertidas (sha1 idéntico); recorrido en emulador Android ES/EN (capturas en `docs/evidence/stale-reevaluation/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D1, D3, D4, D5 y D8 pendientes de revisión humana en la PR; el gate de crisis de la justificación y la cancelación del recordatorio tras revertir solo verificados por tests; iOS sin verificar; un fallo en `stale-reevaluation.test.tsx` arrastra al resto del fichero (renderRouter compartido); conflicto probable con `blind-review-record` en migraciones (v5), `PROGRESS.md`, `feature_list.json`, i18n, `app/_layout.tsx` y docs. Registro con 11 sesiones (024–034): archivado aplazado al merge, como en sesiones anteriores.
- Validación: 2026-12-12 validator (independiente): accept — `./init.sh` exit 0 (89 / 1732); negativas N1, N3b, N5, N7 y excepción del trigger re-ejecutadas y revertidas; desviaciones aceptadas. Estado `accepted`, evidencia archivada en `docs/evidence/stale-reevaluation/evidence.md`.
- Siguiente paso: revisión humana y merge de la PR (D1, D3, D4, D5, D8); siguiente feature lista `blind-review-record`.

### Sesión 035

- Fecha: 2026-12-12
- Objetivo: `blind-review-record` (implementer; spec `docs/specs/blind-review-record.md`, D1–D10; rama `feature/blind-review-record`).
- Completado: `CONSTRAINTS.md` antes del código (escudo con `BlindReviewSummary`/`BlindReviewView` y la excepción D1 del Criterio, escritores de `decision.status`, regla nueva del registro, gate de crisis) y `docs/domain-model.md`; `blindReviewRepository.record`, `decisionRepository.markPendingReviewDue`/`markReviewed` (guardas en el `WHERE`); módulo `src/review` (`schedule.ts`, `blindReview.ts`, `errors.ts`, `BlindReviewListScreen`, `BlindReviewCard`, `FulfillmentSelector`, `BlindReviewScreen`); pestaña Revisión real y ruta protegida `/revisar/[id]`; `promoteDueReviews` al arrancar; D7 en `isReminderEligible(db, decision, now)`; i18n `review.*` ES/EN. Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md` (D1–D10 en Decided). Sesiones 024–030 archivadas en `docs/progress/sessions-024-030.md`. Sin migración.
- Verificación ejecutada: `./init.sh` exit 0 (92 suites / 1781 tests, +49); negativas N1–N7 (+N3b) ejecutadas y revertidas (sha1 idéntico); recorrido en emulador Android EN/ES con reloj +31 d sobre la Decisión Revertida del emulador (capturas en `docs/evidence/blind-review-record/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D1, D2, D4, D7 y D8 pendientes de revisión humana en la PR; en el emulador no había ninguna Decisión `active`, así que el registro de una Decisión en curso (→ `reviewed`, sale de Activas, se cancela `checkin-<id>`) y el gate de crisis en pantalla solo se verifican por tests; formulario en ES solo por tests; iOS sin verificar. En el Expo Go del emulador la Decisión Revertida ficticia queda registrada con fecha +31 d (reloj restaurado a automático).
- Validación: 2026-12-12 validator (independiente): accept — `./init.sh` exit 0 (92 / 1781); negativas N1–N7 (+N3b) re-ejecutadas y revertidas; desviaciones (a)–(g) aceptadas. Estado `accepted`, evidencia archivada en `docs/evidence/blind-review-record/evidence.md`.
- Siguiente paso: revisión humana y merge de la PR (D1, D2, D4, D7, D8); siguiente feature lista `blind-review-reveal`.

### Sesión 036

- Fecha: 2026-12-14
- Objetivo: `blind-review-reveal` (implementer; spec `docs/specs/blind-review-reveal.md`, D1–D9; rama `feature/blind-review-reveal`, worktree de `github-flow`).
- Completado: `CONSTRAINTS.md` antes del código (escudo con `BlindReviewRevealView` y la sección `revealed`, regla nueva del escritor de `revealed_at`, Evaluación sellada solo como chips vía `summarizeSealedEvaluation`) y `docs/domain-model.md`; `blindReviewRepository.markRevealed` (guardado); `src/review/sealedEvaluation.ts` (puro, defensivo, solo `import type` de `@/engine`), `src/review/reveal.ts` (`revealBlindReview`, `loadRevealedReview`), código `not_recorded`, `'revealed'` en `listBlindReviews` y `loadBlindReview`; UI `BlindReviewReveal`, botón Revelar en `BlindReviewScreen`, sección Reveladas en la lista; i18n `review.reveal.*`, `review.form.reveal*`, `review.list.revealedNote`/`sections.revealed`, `review.errors.not_recorded` ES/EN (y `review.list.recordedNote` reescrito: ya se puede revelar). Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md` (D1–D9 en Decided). Sesión 031 archivada en `docs/progress/sessions-031.md`. Sin migración.
- Verificación ejecutada: `./init.sh` exit 0 (95 suites / 1821 tests, +40); negativas N1–N7 y una de frontera ejecutadas y revertidas (sha256 idéntico). Detalle en `feature_list.json`.
- Reparación (validator `revise`): recorrido en emulador Android ES/EN hecho con datos de prueba (Canica y Ventana: Registrada -> Revelar -> comparación -> Reveladas; EN) y 13 capturas en `docs/evidence/blind-review-reveal/`; `SEALED_SIGNAL_SOURCES` con `satisfies` contra los tipos de Señal del Motor (negativa con tsc); `review.form.recorded` ES/EN sin "más adelante"/"later". `./init.sh` exit 0 (95 / 1821).
- Riesgos sin resolver: D2, D4, D6 y D7 pendientes de revisión humana en la PR; iOS sin verificar; "evaluación no disponible" solo por tests; la spec cita `decision.confidence.suffix`, la clave real es `commit.confidence.suffix` (N5 usó esta).
- Validación: 2026-12-14 validator (independiente) `accept` en la 2.ª pasada (la 1.ª fue `revise` por faltar el recorrido en dispositivo): `./init.sh` 95 / 1821, negativas re-ejecutadas, `satisfies` comprobado; detalle en `docs/evidence/blind-review-reveal/evidence.md`.
- Siguiente paso: push de `feature/blind-review-reveal` y PR cuando Victor lo apruebe; después, `review-reminder`.
