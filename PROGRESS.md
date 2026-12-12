# Progress Log

Estado verificado, pendientes abiertos y registro breve de las últimas sesiones. Las sesiones antiguas están en `docs/progress/`; la evidencia de cada feature, en `feature_list.json`.

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` o está desfasado + `node scripts/check-feature-list.mjs` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer` y las seis reglas del Motor (`engine-reversibility-rule`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`), `dilemma-draft-capture`, `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction`, `delete-all-data`, `evaluation-screen`, `llm-facts-prefill`, `commit-canica-decision`, `llm-explanations`, `crisis-signal-interruption`, `commit-ventana-gate`, `decision-barbell-structure`, `active-decisions-list`, `assumption-checkin` y `checkin-reminders` están `accepted` (esta última pendiente de merge: rama `feature/checkin-reminders`).
- Siguientes features listas: `stale-reevaluation`, `blind-review-record`.
- Recordatorios de Check-in (`checkin-reminders`, esta rama): cada Decisión `active` sin Resultado Real tiene una notificación local `checkin-<id>` (plantilla i18n sin contenido, `data` `{ kind, decisionId }`) en `ancla + k·14 d` (ancla = último Check-in o compromiso), sincronizada por `syncCheckinReminders` al arrancar, al enfocar Activas, tras un Check-in y tras comprometer; tocarla abre `/checkin/[id]`. Registro append-only `checkin` (v4), también para "Todo sigue igual". Activas marca `CHECK-IN PENDIENTE` y, con permiso denegado, muestra el aviso `activas-reminders-off`. Primer adaptador real `expo-notifications` (`~58.1.11`) en `src/notifications/expoNotificationScheduler.ts`.
- Check-in de Supuestos (`assumption-checkin`): pulsar una Tarjeta de Activas abre `/checkin/[id]`; el usuario marca cada Supuesto Intacto/Debilitado/Roto (Roto terminal), ve la Validez derivada en vivo y guarda en una transacción (`saveCheckin` → `assumptionRepository.changeState` guardado + fila `assumption_change` `checkin`). `CheckinView` cerrado (texto, peso y estado de los Supuestos además de lo de Activas). Sin migración (v3).
- Pestaña Activas (`active-decisions-list`): `src/tracking` lista las Decisiones `active`/`pending_review` como Tarjetas de Decisión (banda y chip de clase, chip de Validez derivada con `deriveValidity`, Opción elegida y texto del Dilema; Barra Barbell de plantilla si se selló Barbell) con filtros Todas/Fresh/Aging/Stale en memoria y estado vacío; `ActiveDecisionSummary` cerrado (nada sellado). Sin migración (v3).
- `ENGINE_VERSION = '0.6.0'` (reglas 1–6). `OptionFacts` sin campos provisionales (`ruinDomains` informativo).
- Bloqueo actual: ninguno. Remoto `origin` en GitHub y `gh` autenticado; `github-flow` disponible en `main`.
- Esquema de `antifragile.db`: v4 (v2: `option_facts`, `dilemma.facts_confirmed_at`; v3: caché `evaluation_explanation`; v4: registro de Check-ins `checkin`, esta rama).
- Confirmar los Hechos evalúa el Dilema (`draft`/`evaluated` -> `evaluated`); la Evaluación se recalcula al mostrarla (no se persiste) y solo se sella al comprometer. El cuerpo de Avisos y Señales puede venir del LLM (una llamada por confirmación, caché en `evaluation_explanation`) por la puerta real `getExplainEvaluation()`; sin `extra.explanationEndpoint` en `app.json` (hoy) responde `not_configured` sin red y se ven plantillas.
- Compromiso de una Ventana (`commit-ventana-gate`, esta rama): la Evaluación Ventana ofrece "Comprometer Ventana"; `/compromiso/[id]` añade L_max (acotada en los Hechos de la Opción elegida, texto prerrellenado), Pre-mortem y Plan de Contención y sella con pulsación larga (1,2 s) o diálogo alternativo (botón visible o acción accesible `activate`); `commitVentanaDecision` comparte la transacción con Canica (`sealDecision`). Criterio, Supuestos, L_max, Pre-mortem y Contención pasan por el gate de crisis (también en Canica).
- Estructura Barbell (`decision-barbell-structure`, esta rama): si la Opción elegida tiene Señal Barbell (firme o por duda) en la Evaluación recalculada, `/compromiso/[id]` ofrece la sección opcional `BarbellFields` (chip `BARBELL ~90/10`, Barra Barbell de plantilla, parte segura y apuesta convexa); se sella en `barbell_safe`/`barbell_bet` en la misma transacción (ambas o ninguna, vacío → `NULL`; el servicio rechaza `barbell_not_signaled`); las partes pasan por el gate de crisis; el estado comprometido solo muestra la barra. Sin migración (v3).
- Compromiso (`commit-canica-decision`, PR #24): Canica por `/compromiso/[id]`; en una transacción `evaluated -> committed`, Decisión `active` con Hechos y Evaluación sellados, Supuestos `intact` y Revisión a Ciegas a 30 días; sin migración propia. `withTransaction` serializa por conexión.
- Señales de crisis (`crisis-signal-interruption`, `src/safety`): patrones locales ES/EN (sin red) al guardar un Borrador (se guarda y se muestran los Recursos de ayuda), en `requestPrefill` antes de la puerta del LLM y en `confirmFacts` antes de `evaluate()`; `crisisSignal: true` del LLM descarta el resultado y marca el Dilema solo en memoria; ruta `/recursos-ayuda` con recursos por región (ES/US/GB + fallback, pendientes de revisión humana).
- Prefill del LLM: "Pedir análisis" en el formulario de Hechos de un Borrador, solo en memoria hasta "Confirmar Hechos"; la app llama al proxy solo por `getExtractDilemma()` y `getExplainEvaluation()`; token anónimo compartido en `antifragile.installationToken`; URLs del proxy sin fijar (`app.json` `extra.extractionEndpoint` / `extra.explanationEndpoint`).
- Última verificación de producto: 2026-12-12 — `./init.sh` exit 0: typecheck, lint y 87 suites / 1660 tests en verde (`feature/checkin-reminders`, sesión 033). Último recorrido en emulador Android ES/EN: 2026-12-12 (`checkin-reminders`: permiso, alarma a +14 d, "Todo sigue igual" reprograma, notificación mostrada con el reloj +15 d, chip pendiente y aviso con permiso denegado).

## Pendientes y riesgos abiertos

Consolidado el 2026-12-02 a partir de los "Riesgos sin resolver" de las sesiones 001–015 (solo lo que sigue abierto). Quien cierre un punto lo borra de aquí y lo registra en su sesión. Los riesgos de producto viven en `docs/risks-and-open-questions.md`.

### Obligaciones de features futuras

- `review-reminder`: programar el recordatorio del día 30 solo por `src/notifications` (adaptador `expo-notifications` ya registrado al arrancar por `checkin-reminders`) con su propio prefijo de id (nunca `checkin-`), texto de plantilla sin contenido y `data` solo con códigos e ids; cubrir con test que `deleteAllData` lo cancela. `pending_review` no tiene recordatorio de Check-in (D3 de `checkin-reminders`): lo cubre este recordatorio.
- Toda feature que añada un almacén local lo añade a `deleteAllData` y a su test (`CONSTRAINTS.md`).
- Editar el **texto u Opciones** de un Dilema `evaluated` (D9 de `evaluation-screen`): el editor sigue siendo solo `draft`; hoy solo se pueden corregir los Hechos. La feature que lo añada debe devolverlo a `draft` (o reevaluar en la misma transacción) y anular `facts_confirmed_at`.
- Escritores futuros: `option_facts` y `assumption` no tienen trigger de sellado en INSERT (D4 de `commit-canica-decision`, sin migración para no chocar con la v3 de `llm-explanations`); hoy solo insertan `confirmFacts` (estado en `markEvaluated`) y `sealDecision` (`commitCanicaDecision`/`commitVentanaDecision`, estado en `markCommitted`). `assumption-checkin` no inserta en esas tablas: solo hace `UPDATE` de `assumption.state` guardado (estado anterior + Decisión en curso + sin Resultado Real) e inserta en `assumption_change`. Todo escritor nuevo debe comprobar el estado en la misma transacción o añadir el trigger en una migración nueva.
- Toda feature que analice o evalúe texto nuevo del usuario (notas de Check-in/Revisión) pasa por el gate de crisis de `src/safety` (`CONSTRAINTS.md`); al comprometer ya se escanean Criterio, Supuestos, partes del Barbell, L_max, Pre-mortem y Contención.
- `blind-review-record`: decide si muestra la Barra Barbell de una Decisión con `barbell_safe` no nulo (D5 de `decision-barbell-structure`; Activas ya la muestra como plantilla, D4 de `active-decisions-list`); nunca el texto de las partes antes del Resultado Real.
- `stale-reevaluation` parte de la nota Stale informativa de `CheckinScreen` (sin acciones).
- Toda feature sobre Decisiones: la Validez se deriva siempre con `deriveValidity` de `src/tracking` (no se persiste); toda pantalla nueva sobre Decisiones parte de un DTO cerrado como `ActiveDecisionSummary` (escudo anti-retrospectiva).
- Proxy LLM: adaptador de plataforma y despliegue pendientes (región UE, secretos gestionados; `proxy/README.md`); al desplegar, fijar las URL `https://` en `app.json` -> `expo.extra.extractionEndpoint` y `expo.extra.explanationEndpoint` y verificar en dispositivo el éxito real del prefill y de las explicaciones (hoy solo con dobles). El rate limiting es en memoria por instancia y el token es autogenerado (falsificable).
- Mantenimiento LLM (follow-up de `llm-explanations`): consolidar la llamada al upstream de `proxy/handler.ts` con `proxy/upstream.ts` y el cliente `src/llm/client.ts` con `src/llm/explanationClient.ts` (hoy duplicados y cubiertos por sus tests; no se hizo en la integración para no tocar el código aceptado de la extracción).
- Migraciones: `main` queda en v3 (`evaluation_explanation`) al mergear esta rama; la siguiente que añada esquema usa v4 (o renumera la suya si choca con otra rama paralela).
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

Sesiones archivadas (texto literal en `docs/progress/sessions-001-013.md`, `docs/progress/sessions-014-015.md`, `docs/progress/sessions-016.md`, `docs/progress/sessions-017-019.md`, `docs/progress/sessions-020.md`, `docs/progress/sessions-021.md`, `docs/progress/sessions-022.md` y `docs/progress/sessions-023.md`):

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

### Sesión 024

- Fecha: 2026-12-08
- Objetivo: `evaluation-screen` (implementer; spec `docs/specs/evaluation-screen.md`, D1–D11; issue #10, worktree `../AntifragileAI-worktrees/evaluation-screen`).
- Completado: `src/engine/evaluate.ts` (composición R1–R6, sin subir `ENGINE_VERSION`); `markFactsConfirmed` -> `markEvaluated` (`draft`/`evaluated` -> `evaluated` en el `UPDATE`); `confirmFacts` ejecuta el Motor antes de escribir y evalúa en la misma transacción; `loadFactsForm` acepta `evaluated`; `src/intake/evaluation.ts` (`loadEvaluation`, `buildEvaluationView` con prioridad D4, `listEvaluated`, mapas exhaustivos de códigos); UI `EvaluationScreen`, `EvaluatedList`, ruta protegida `/evaluacion/[id]`; `FactsForm` deja la pila Intake -> Evaluación; bloque i18n `evaluation` ES/EN. Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md` (1 regla actualizada, 2 nuevas), `docs/domain-model.md`. Sesión 016 archivada en `docs/progress/sessions-016.md`.
- Verificación ejecutada: `./init.sh` exit 0 (35 suites / 725 tests); negativas N1–N8 ejecutadas y revertidas (árbol idéntico); recorrido en emulador Android ES/EN con modo avión (capturas en `docs/evidence/evaluation-screen/`). Detalle en `docs/evidence/evaluation-screen/evidence.md`.
- Riesgos sin resolver: ruido de Señales por duda (Skin in the Game casi universal) pendiente de validar con usuarios; recalcular con el `ENGINE_VERSION` actual puede cambiar la Evaluación de un `evaluated` tras actualizar la app (aún no sellada); el chip `HECHOS CONFIRMADOS` del editor/lista de Borradores solo aparece ya en datos heredados (D9).
- Validación: validator independiente ACCEPT (2026-12-08): `./init.sh` exit 0 (35 suites / 725 tests), negativas N1/N2/N4/N7 re-ejecutadas, capturas ES/EN revisadas. Evidencia en `docs/evidence/evaluation-screen/evidence.md`.
- Reparación tras el merge de `main` (2026-12-09, validator REVISE F1/F4): confirmar Hechos deja el Dilema `evaluated` y el único "Descartar Dilema" estaba en el editor de Borradores; `EvaluationScreen` ofrece ahora "Descartar Dilema" (`GhostButton`, `Alert` Cancelar/Descartar con cuerpo propio `evaluation.discardBody` ES/EN, `discardDilemma` + `router.dismissTo('/')`, "no disponible" si ya no es descartable). 3 tests `renderRouter` nuevos en `dilemma-discard.test.tsx`; `discard.test.ts` renombra el caso Evaluado -> Descartado y añade Borrador -> Descartado. `./init.sh` exit 0 (37 suites / 760 tests); negativa (quitar `discardDilemma`) -> 3 fallan, revertida con fichero idéntico. Sin recorrido en emulador.
- Integración de `delete-all-data` (2026-12-09, merge de `main`): `app/_layout.tsx` declara `evaluacion/[id]` y `borrar-datos` dentro de `Stack.Protected`; el escenario 4 de `delete-all-data.test.tsx` busca la fila de Evaluados (el Dilema sembrado tiene Hechos confirmados y queda `evaluated`). `./init.sh` exit 0 (50 suites / 955 tests); validator independiente ACCEPT con negativa del gate de rutas re-ejecutada y revertida.
- Siguiente paso: `dilemma-discard`.

### Sesión 025

- Fecha: 2026-12-09
- Objetivo: `llm-facts-prefill` (implementer; spec `docs/specs/llm-facts-prefill.md`, D1–D12 del planner; issue #19, worktree `../AntifragileAI-worktrees/llm-facts-prefill`).
- Completado: `INSTALLATION_TOKEN_PATTERN` al contrato (el proxy lo importa); `platformFetch`, `src/llm/config.ts` (URL de `app.json`), `installationToken.ts` (`expo-crypto`, `antifragile.installationToken`) y `gateway.ts` (`get/setExtractDilemma`); servicio `src/intake/prefill.ts` (casado normalizado, solo Opciones en blanco, propuestas, `requestPrefill` sin escrituras, `addProposedOptions` por `saveDraft`); tarjeta "Análisis de tu texto" en `FactsForm` (también sin Opciones propias) con avisos ES/EN. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (1 regla ampliada, 2 nuevas), `docs/architecture/modules.md`, `docs/domain-model.md`, `proxy/README.md`, spec (I1–I5) y riesgos.
- Verificación ejecutada: `./init.sh` exit 0 (55 suites / 1020 tests); focalizados 15 suites / 249; 8 negativas de la spec ejecutadas y revertidas (árbol idéntico); `npx expo-doctor` 19/20 (deriva previa); smoke en emulador Android ES/EN sin endpoint (capturas en `docs/evidence/llm-facts-prefill/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: éxito real sin verificar en dispositivo (no hay proxy desplegado); `crisisSignal` sin interrumpir hasta `crisis-signal-interruption`; I5 sin test automatizado (limitación de la librería de tests, confirmada por el validator); aviso intermitente de worker de Jest.
- Registro con 9 sesiones (017–025): archivado aplazado al merge, como en la sesión 021, para no generar conflictos con ramas paralelas.
- Validación independiente (validator, 2026-12-09): ACCEPT — `./init.sh` exit 0 (55/1020), negativas 1/2/3 re-ejecutadas, I5 por revisión de código. Evidencia en `docs/evidence/llm-facts-prefill/evidence.md`.
- Siguiente paso: `crisis-signal-interruption`.

### Sesión 026

- Fecha: 2026-12-09
- Objetivo: `commit-canica-decision` (implementer; spec `docs/specs/commit-canica-decision.md`, D1–D10 del planner e I1–I5; issue #21, worktree `../AntifragileAI-worktrees/commit-canica-decision`).
- Completado: cola por conexión en `withTransaction` (D9); `dilemmaRepository.markCommitted` (estado y `facts_confirmed_at` en el `WHERE`); módulo `src/decision/` (`commitCanicaDecision`, `loadCommitForm`, `validateCommitInput`, `parseConfidence`, errores con código) y `CommitCanicaScreen`; ruta protegida `/compromiso/[id]`; "Comprometer Decisión" en la Evaluación solo con Canica y nota para Ventana; i18n ES/EN (`commit.*`, `evaluation.commit.*`). Sin migración (esquema v2) ni almacén nuevo. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (4 reglas), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (fila de transacciones concurrentes cerrada), spec (I1–I5).
- Verificación ejecutada: `./init.sh` exit 0 (58 suites / 1084 tests); focalizados 10 suites / 169; 10 negativas (N1–N9) ejecutadas y revertidas (árbol idéntico); rutas tipadas regeneradas con Metro (puerto 8082); recorrido en emulador Android ES/EN (capturas en `docs/evidence/commit-canica-decision/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: Supuestos u `option_facts` sin trigger de INSERT (residual de D4); la Decisión comprometida no se ve en ninguna lista hasta `active-decisions-list`; iOS sin verificar. Si `llm-explanations` (v3) se mergea antes, esta rama no necesita renumerar (no añade migración).
- Registro con 7 sesiones (020–026): archivado aplazado al merge, como en las sesiones 021 y 025, para no generar conflictos con ramas paralelas.
- Validación independiente (validator, 2026-12-09): ACCEPT — `./init.sh` exit 0 (58/1084), negativas N1/N3/N4/N7/N8 re-ejecutadas con los mismos fallos; emulador revisado por capturas. Evidencia en `docs/evidence/commit-canica-decision/evidence.md`.
- Siguiente paso: `crisis-signal-interruption`.

### Sesión 027

- Fecha: 2026-12-09
- Objetivo: `llm-explanations` (implementer; spec `docs/specs/llm-explanations.md`, D1–D12; issue #20, worktree `../AntifragileAI-worktrees/llm-explanations`).
- Completado: contrato cerrado `src/llm/explanation/` (huecos `warning:o<n>`/`signal:o<n>:<código>`, sin claves extra ni cifras); proxy `explanationHandler.ts` + `explanationPrompt.ts` + `explanationToolSchema.ts` + `upstream.ts` (`handler.ts` intacto), `ANTHROPIC_EXPLANATION_MODEL` opcional, evento de log `explanation`; cliente `requestExplanations` y puerta `getExplainEvaluation`/`setExplainEvaluation` (por defecto `not_configured`; `client.ts` intacto); migración v3 `evaluation_explanation` y `explanationRepository`; servicio `src/intake/explanations.ts` (una llamada por confirmación reservada antes de llamar, reintento solo sin consumo, idioma y `byDoubt`); `EvaluationScreen` usa el texto del LLM solo en el cuerpo de Avisos/Señales con nota `llmNote` ES/EN. Docs: `ARCHITECTURE.md`, `modules.md`, `CONSTRAINTS.md`, `domain-model.md`, `technical-discovery.md`, `proxy/README.md`, spec (notas) y riesgos. Sesión 020 archivada en `docs/progress/sessions-020.md`.
- Verificación ejecutada: `./init.sh` exit 0 (57 suites / 1136 tests); jest focalizado; negativas N1–N10 ejecutadas y revertidas (N4 solo falla combinada con la guarda de la reserva, ver spec; árbol idéntico); greps; emulador Android ES/EN en modo avión con capturas `docs/evidence/llm-explanations/{es,en}-01-fallback.png`. Detalle en `feature_list.json`.
- Riesgos sin resolver: puerta sin cablear hasta PR #22 (en dispositivo solo plantillas); calidad real de la redacción sin medir (fixtures a mano, sin key); el LLM podría contradecir en prosa la conclusión (mitigado por prompt, chips y nota); posible choque de numeración v3 con otras ramas; timeout de Jest con caché fría (ver Calidad).
- Validación: 2026-12-09 validator independiente ACCEPT (`./init.sh` 57 suites / 1136 tests; negativas N2, N3, N6, N9, N4+N4b re-ejecutadas y revertidas). Evidencia en `docs/evidence/llm-explanations/evidence.md`.
- Integración con `llm-facts-prefill` (2026-12-09, merge de `origin/main` tras PR #22): conflictos de docs y `src/llm/index.ts` resueltos conservando ambas features; `main` seguía en v2 (la v3 no se renumera). Puerta de explicaciones cableada por defecto como la de extracción: `getExplanationEndpoint` (`app.json` `extra.explanationEndpoint`, clave propia), token de instalación compartido y `platformFetch`; sin URL `not_configured` sin token ni red; `token_unavailable` nuevo, en `NO_CALL_ERROR_CODES`. `CONSTRAINTS.md`: la regla de la puerta única cubre las dos puertas. Sesión 021 archivada en `docs/progress/sessions-021.md`. `./init.sh` exit 0 (63 suites / 1219 tests); negativas W1–W3 ejecutadas y revertidas; sin emulador (sin cambio de UI). Consolidar `handler.ts`/`upstream.ts` y `client.ts`/`explanationClient.ts` queda pendiente. Detalle en `docs/evidence/llm-explanations/evidence.md`.
- Integración con `commit-canica-decision` (2026-12-09, merge de `origin/main` tras PR #24): la sesión se renumera de 026 a 027; conflictos de docs (`ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `PROGRESS.md`) y del comentario de cabecera de `EvaluationScreen.tsx` resueltos conservando ambas features; `main` seguía en v2 (la v3 no se renumera); se archiva la sesión 022.
- Siguiente paso: revisar y mergear la PR de `llm-explanations`; después `crisis-signal-interruption`.

### Sesión 028

- Fecha: 2026-12-10
- Objetivo: `crisis-signal-interruption` (implementer; spec `docs/specs/crisis-signal-interruption.md`, D1–D8; issue #25, worktree `../AntifragileAI-worktrees/crisis-signal-interruption`).
- Completado: módulo `src/safety/` (patrones ES/EN, `hasCrisisSignal`/`detectCrisisCategories`, flags del LLM en memoria con huella hash, `CrisisSignalError`, `resourcesForRegion`, `CrisisResourcesScreen`); ruta protegida `/recursos-ayuda`; gate en `requestPrefill` (local antes de la puerta; flag del LLM -> `crisis_signal`) y en `confirmFacts` (antes de `evaluate()`); `DilemmaDraftEditor` y `FactsForm` navegan a los Recursos; `deleteAllData` vacía los flags; `PrimaryButton` admite `accessibilityLabel`; i18n `crisis.*` ES/EN. El test D10 de `llm-facts-prefill` se sustituye (cambio de requisito). Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (1 regla), `CONTEXT.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`. Sesión 023 archivada en `docs/progress/sessions-023.md`.
- Verificación ejecutada: `./init.sh` exit 0 (71 suites / 1384 tests); 7 negativas de la spec ejecutadas y revertidas (árbol idéntico); smoke en emulador Android ES/EN (capturas en `docs/evidence/crisis-signal-interruption/`). Detalle en `docs/evidence/crisis-signal-interruption/evidence.md`.
- Validación: 2026-12-10 validator (independiente) **accept** — `./init.sh` exit 0 (71 / 1384), negativas NC1/NC3/NC5 re-ejecutadas y coincidentes; feature `accepted`.
- Riesgos sin resolver: recursos pendientes de revisión humana (D6); flag del LLM perdido al reiniciar (D4); textos de otras pantallas sin escanear; falsos negativos de patrones; región ES/GB/fallback solo por tests; iOS sin verificar; en el Expo Go del emulador quedan dos Borradores de prueba con frases ficticias.
- Siguiente paso: revisar y mergear la PR de `crisis-signal-interruption`; después `commit-ventana-gate`.

### Sesión 029

- Fecha: 2026-12-10
- Objetivo: `commit-ventana-gate` (implementer; spec `docs/specs/commit-ventana-gate.md`, D1–D12; issue #27, worktree `../AntifragileAI-worktrees/commit-ventana-gate`).
- Completado: `src/decision/commit.ts` con `VentanaCommitInput`, `validateVentanaCommitInput`, `commitTextsHaveCrisisSignal`, `commitVentanaDecision` y núcleo `sealDecision`; `loadCommitForm` con `dilemmaClass` y `lMaxByOption`; 8 códigos nuevos y `not_ventana`; `VentanaButton` (pulsación larga del token y acción `activate`); `VentanaGateFields`/`VentanaCommitActions` y `CommitCanicaScreen` ampliada sin renombrar; "Comprometer Ventana" en la Evaluación (borrada `ventanaPending`); gate de crisis también en el compromiso de Canica; i18n ES/EN. Sin migración ni almacén nuevo. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (3 reglas ampliadas, 1 nueva), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D12 en Decided).
- Verificación ejecutada: `./init.sh` exit 0 (74 suites / 1448 tests); focalizados 17 suites / 284; negativas N1–N9 ejecutadas y restauradas (árbol idéntico); recorrido en emulador Android ES/EN en el puerto 8084 (capturas en `docs/evidence/commit-ventana-gate/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D1/D2/D3/D7/D8 pendientes de revisión humana en la PR; conflictos esperables con `decision-barbell-structure`; compromiso por pulsación larga y TalkBack sin probar en dispositivo (cubiertos por tests); iOS sin verificar. En el Expo Go del emulador queda un Dilema ficticio comprometido ("Monto un estudio de diseno propio"). Registro con 6 sesiones (024–029): archivado aplazado al merge, como en las sesiones 021, 025 y 026, para no chocar con ramas paralelas.
- Validación: 2026-12-10 validator (independiente): accept — `./init.sh` exit 0 (74 suites / 1448 tests); negativas N1, N6, N7 y N8 re-ejecutadas y revertidas (coinciden); reglas de producto y seguridad limpias. Feature `accepted`; evidencia archivada en `docs/evidence/commit-ventana-gate/evidence.md`.
- Siguiente paso: revisar y mergear la PR de `commit-ventana-gate` (publica `github-flow`); después `decision-barbell-structure`, `active-decisions-list` o `blind-review-record`.

### Sesión 030

- Fecha: 2026-12-10
- Objetivo: `decision-barbell-structure` (implementer; spec `docs/specs/decision-barbell-structure.md`, D1–D10; issue #29, worktree `../AntifragileAI-worktrees/decision-barbell-structure`). Continuación de una sesión de implementer que se quedó sin tokens: su código y tests sin commitear se conservaron tal cual.
- Completado: (heredado y revisado contra la spec) `CommitBarbellInput`, `validateBarbellInput`, límites 300, crisis con las partes del Barbell, `barbellSignalByOption`, `sealDecision` con `barbellSafe`/`barbellBet` (vacío → `NULL`), 4 códigos nuevos, `BarbellBar` (`src/components/ui`), `BarbellFields`, sección condicionada y `commit-done-barbell` en `CommitCanicaScreen`, i18n ES/EN y 3 suites de tests. (Esta sesión) verificación, negativas, recorrido en emulador y docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (3 reglas ampliadas), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D10 en Decided). Sin migración ni almacén nuevo.
- Verificación ejecutada: `./init.sh` exit 0 (77 suites / 1504 tests); focalizados 14 suites / 239; negativas N1–N8 ejecutadas y restauradas (hash del árbol idéntico); recorrido en emulador Android ES/EN en el puerto 8085 (capturas en `docs/evidence/decision-barbell-structure/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D1 (Señal por duda también ofrece Barbell) y D5 (barra de plantilla en el estado comprometido) pendientes de revisión humana en la PR; `active-decisions-list`/`blind-review-record` deciden si muestran la barra; iOS sin verificar. En el Expo Go del emulador quedan dos Dilemas ficticios comprometidos con Barbell ("Monto una tienda online de ceramica", "Abro un taller de encuadernacion"). Registro con 7 sesiones (024–030): archivado aplazado al merge, como en las sesiones 021, 025, 026 y 029, para no chocar con ramas paralelas.
- Siguiente paso: validación independiente de `decision-barbell-structure`; después `active-decisions-list` o `blind-review-record`.
- Validación independiente (2026-12-10): **accept**. `./init.sh` exit 0 (77 suites / 1504 tests); negativas N1/N3/N4/N7 re-ejecutadas (3/5/9/3 fallos) con árbol idéntico tras revertir; reglas de producto, esquema, i18n, tokens y alcance limpios. Evidencia movida a `docs/evidence/decision-barbell-structure/evidence.md`.

### Sesión 031

- Fecha: 2026-12-11
- Objetivo: `active-decisions-list` (implementer; spec `docs/specs/active-decisions-list.md`, D1–D11; rama `feature/active-decisions-list`, en paralelo con `blind-review-record`).
- Completado: módulo `src/tracking/` (`deriveValidity`, `listActiveDecisions` con DTO cerrado `ActiveDecisionSummary`, `countByValidity`; `ActiveDecisionsScreen`, `ActiveDecisionCard`, `ValidityFilter`); `decisionRepository.listByStatus` (solo lectura); `app/(tabs)/activas.tsx` sustituye el marcador de posición; i18n `activas.*` ES/EN; `navigation.test.tsx` usa `/calibracion` como marcador de posición (D11). Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (1 regla ampliada, 1 nueva), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D11 en Decided).
- Verificación ejecutada: `./init.sh` exit 0 (80 suites / 1535 tests, +31); negativas N1–N6 ejecutadas y revertidas (hash del árbol idéntico); recorrido en emulador Android ES/EN (capturas en `docs/evidence/active-decisions-list/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D3 (Opción elegida y texto del Dilema visibles) y D4 (Barra Barbell en Activas) pendientes de revisión humana en la PR; Ventana, Aging/Stale y Barbell en Activas solo por tests (en dispositivo solo se produce Fresh hasta `assumption-checkin`); N+1 consultas por Decisión (aceptado en MVP); iOS sin verificar. Posible conflicto con `blind-review-record` en `PROGRESS.md`, `feature_list.json`, i18n y docs. En el Expo Go del emulador queda un Dilema ficticio comprometido ("Pruebo un curso de ceramica?") y el idioma de la app en English. Registro con 8 sesiones (024–031): archivado aplazado al merge, como en sesiones anteriores, para no chocar con ramas paralelas.
- Validación: 2026-12-11 validator (independiente) accept — ./init.sh exit 0 (80 suites / 1535 tests), negativas N1–N4 y N6 re-ejecutadas; evidencia en `docs/evidence/active-decisions-list/evidence.md`.
- Siguiente paso: revisar y mergear la PR de `active-decisions-list`; después `blind-review-record`.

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
