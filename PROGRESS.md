# Progress Log

Estado verificado, pendientes abiertos y registro breve de las últimas sesiones. Las sesiones antiguas están en `docs/progress/`; la evidencia de cada feature, en `feature_list.json`.

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` o está desfasado + `node scripts/check-feature-list.mjs` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer` y las seis reglas del Motor (`engine-reversibility-rule`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`), `dilemma-draft-capture`, `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction`, `delete-all-data`, `evaluation-screen` y `llm-facts-prefill` están `accepted`.
- Siguientes features listas: `crisis-signal-interruption`, `llm-explanations`, `commit-canica-decision`.
- `ENGINE_VERSION = '0.6.0'` (reglas 1–6). `OptionFacts` sin campos provisionales (`ruinDomains` informativo).
- Bloqueo actual: ninguno. Remoto `origin` en GitHub y `gh` autenticado; `github-flow` disponible en `main`.
- Esquema de `antifragile.db`: v2 (`option_facts`, `dilemma.facts_confirmed_at`).
- Confirmar los Hechos evalúa el Dilema (`draft`/`evaluated` -> `evaluated`); la Evaluación se recalcula al mostrarla (no se persiste).
- Última verificación de producto: 2026-12-09 — `./init.sh` exit 0: typecheck, lint y 55 suites / 1020 tests en verde (`llm-facts-prefill`, rama de feature). Último recorrido en emulador Android ES/EN: 2026-12-09 (`llm-facts-prefill`, formulario de Hechos y prefill sin endpoint).
- Prefill del LLM: "Pedir análisis" en el formulario de Hechos de un Borrador, solo en memoria hasta "Confirmar Hechos"; la app llama al proxy solo por `getExtractDilemma()`; token anónimo en `antifragile.installationToken`; URL del proxy sin fijar (`app.json` `extra.extractionEndpoint`).

## Pendientes y riesgos abiertos

Consolidado el 2026-12-02 a partir de los "Riesgos sin resolver" de las sesiones 001–015 (solo lo que sigue abierto). Quien cierre un punto lo borra de aquí y lo registra en su sesión. Los riesgos de producto viven en `docs/risks-and-open-questions.md`.

### Obligaciones de features futuras

- `checkin-reminders` / `review-reminder`: instalar `expo-notifications` (`npx expo install`) y aportar su adaptador de `NotificationScheduler` (`src/notifications`, `cancelAll` = `cancelAllScheduledNotificationsAsync`) con `setNotificationScheduler` al arrancar; programar solo por ese módulo y cubrir con test que `deleteAllData` las cancela.
- Toda feature que añada un almacén local lo añade a `deleteAllData` y a su test (`CONSTRAINTS.md`).
- Editar el **texto u Opciones** de un Dilema `evaluated` (D9 de `evaluation-screen`): el editor sigue siendo solo `draft`; hoy solo se pueden corregir los Hechos. La feature que lo añada debe devolverlo a `draft` (o reevaluar en la misma transacción) y anular `facts_confirmed_at`.
- `commit-canica-decision`: `option_facts` no tiene trigger de sellado en INSERT (igual que `option_sealed`); hoy solo escribe `confirmFacts`, que comprueba `status IN ('draft','evaluated')` en `markEvaluated` antes del `upsert`. Todo escritor nuevo debe comprobar el estado o añadir el trigger. Sellar la Evaluación con `evaluate()` (`src/engine/evaluate.ts`) y `ENGINE_VERSION` en `decision.sealed_evaluation_json`.
- `commit-canica-decision`: añadir un mutex a `withTransaction` (`src/db/transaction.ts`) antes de usar transacciones concurrentes; hoy dos a la vez fallarían en `BEGIN` (mitigado en el editor deshabilitando el guardado en curso).
- `crisis-signal-interruption`: hasta entonces el texto sensible se persiste antes de cualquier detección de crisis (solo en el dispositivo), y el prefill (`requestPrefill`) devuelve `crisisSignal` sin interrumpir: la interrupción debe engancharse ahí, antes de aplicar las respuestas.
- Proxy LLM: adaptador de plataforma y despliegue pendientes (región UE, secretos gestionados; `proxy/README.md`); al desplegar, fijar la URL `https://` en `app.json` -> `expo.extra.extractionEndpoint` y verificar en dispositivo el éxito real del prefill (hoy solo con dobles). El rate limiting es en memoria por instancia y el token es autogenerado (falsificable).
- Borrar una Decisión deja su Dilema en `committed` sin Decisión (el trigger impide volver atrás); decidir cuando exista una feature que borre Decisiones.

### Producto y legal (no bloqueante)

- Texto del aviso pendiente de revisión legal/usuario: mención de Anthropic sin verificar frente a su política de retención/entrenamiento; números de emergencia de ejemplo; RGPD y las tiendas pueden exigir una política de privacidad enlazada. Cualquier cambio de contenido sube `DISCLAIMER_VERSION`.
- "U >> L" (Upside acotado muy superior a una L_max pequeña) clasifica hoy como `linear`; diferido a beta (necesita magnitud de Upside y nueva versión del Motor).

### Calidad, guardas y plataforma

- Jest: en 1 de 3 ejecuciones completas apareció "A worker process has failed to exit gracefully" (sin fallos; no se reproduce en las suites nuevas por separado). Sin diagnosticar (`--detectOpenHandles`).
- "Confirmar Hechos" deshabilitado durante el análisis (`llm-facts-prefill`, I5) sin test automatizado: `fireEvent.press` de RNTL v14 espera al manejador asíncrono dentro de `act`.
- Guardas heurísticas: la de literales de UI es por línea (no ve JSX multilínea ni props con otros nombres) y la de pureza del Motor es por texto (no detectaría un import dinámico).
- Rutas tipadas: viven en `.expo/types` (ignorado) y solo se regeneran con `npx expo start`; sin ese fichero `tsc` acepta cualquier ruta.
- Accesibilidad: con `font_scale` 1.3 la pestaña "Calibración"/"Calibration" se trunca ("Calibra…"); las etiquetas accesibles de pestaña ("…, tab, 1 of 4") las genera React Navigation en inglés.
- Dependencias: `npx expo-doctor` 19/20 por deriva de parches preexistente (arreglar con `npx expo install --check` en una tarea de mantenimiento); `npm audit` con vulnerabilidades moderadas transitivas del toolchain de Expo (no usar `npm audit fix --force`).
- Sin verificar: iOS (no hay macOS; tampoco `deleteDatabaseAsync` y sus ficheros WAL en iOS); el borrado de `delete-all-data` en dispositivo (solo tests: el Expo Go del emulador tenía datos de otra sesión); ausencia de destello blanco al arrancar en build nativa; `StartupErrorScreen` solo por tests. `node:sqlite` es experimental (solo tests).
- Nombre: el sufijo `-warning` de `engine-skin-in-the-game-warning` ya no describe la salida (es una Señal); solo afecta al id.

### Notas de entorno

- Con Expo Go, cambiar `font_scale` (o cualquier cambio de configuración que recargue) con el modo avión activo hace fallar la recarga del bundle ("Failed to download remote update"): las pruebas offline se hacen con el bundle ya cargado y sin tocar la configuración. El arranque en frío sin red queda sin verificar hasta tener una build.
- Emulador Android (Medium_Phone_API_36.1 + Expo Go 58.0.6, actualizado por `expo start` desde 58.0.5): el primer `adb install`/`expo start --android` puede colgar el servicio package; se resuelve con arranque en frío del emulador. El botón flotante de Expo Go tapa la esquina superior derecha del header (solo Expo Go).

## Registro de sesiones

Sesiones archivadas (texto literal en `docs/progress/sessions-001-013.md`, `docs/progress/sessions-014-015.md` y `docs/progress/sessions-016.md`):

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

### Sesión 017

- Fecha: 2026-12-02
- Objetivo: reducir `feature_list.json` (~73 KB, dos tercios evidencia de features ya aceptadas) y evitar que los agentes lo lean entero. Solo tooling y docs; ninguna feature cambia de estado.
- Completado: la evidencia de las 12 features `accepted` pasa literal a `docs/evidence/<id>/evidence.md` (con su lista `verification`); en la lista queda la línea de la validación independiente y el campo `evidence_file`. `scripts/features.mjs` para consultas de solo lectura (resumen, `ready`, `next`, `show <id>`, `list`, `--file`). `check-feature-list.mjs` valida `evidence_file`. Skills, `AGENTS.md`, `ARCHITECTURE.md` y `CONSTRAINTS.md` usan el comando y describen el archivado al aceptar (lo hace `feature-flow`).
- Verificación ejecutada: script que compara la lista de `main` con la nueva: 0 líneas de evidencia perdidas y ningún otro campo cambiado. Negativas del chequeo: `evidence_file` inexistente, `evidence_file` en una feature no aceptada y feature `accepted` sin `evidence_file` -> exit 1; el chequeo resuelve `evidence_file` desde la raíz del repo, así que una copia de la lista en otra carpeta pasa igual. `./init.sh` exit 0 (33 features, 599 tests). `feature_list.json` 73 -> 31 KB.
- Riesgos sin resolver: ninguno nuevo. El chequeo exige `evidence_file` en toda feature `accepted` (decisión del usuario), así que aceptar y archivar van en el mismo commit.
- Siguiente paso: `facts-manual-form`.

### Sesión 018

- Fecha: 2026-12-02
- Objetivo: retirar las skills de la fase de descubrimiento, que ya terminó. Solo tooling; ninguna feature cambia de estado.
- Completado: eliminadas `.claude/skills/build-brief/` y `.claude/skills/harness-starter/`. Sus artefactos siguen vigentes (`docs/build-brief.md`, `CONTEXT.md`, `docs/domain-model.md`, `AGENTS.md`, `init.sh`, `feature_list.json`); la fuente original está en `devexpert-io/ai-expert-project` y en el historial de git (commit anterior a esta sesión). `feature-spec` ya no remite a la skill de harness si falta `feature_list.json`.
- Verificación ejecutada: búsqueda de referencias a ambas skills fuera de su carpeta (solo quedan menciones al documento `docs/build-brief.md` y registros históricos); `./init.sh` exit 0.
- Riesgos sin resolver: si llega un cambio de producto grande (post-MVP), no hay skill de entrevista; recuperarla del historial o del repo de origen.
- Siguiente paso: `facts-manual-form`.

### Sesión 019

- Fecha: 2026-12-02
- Objetivo: permisos de Claude Code y publicación automática: el agente hace push y abre la PR; los únicos pasos humanos son revisar y mergear (decisión del usuario). Solo tooling; ninguna feature cambia de estado.
- Completado: `.claude/settings.json` (compartido) con **deny** (push forzado, push directo a `main`, `--no-verify`, `gh pr merge`, aprobar PRs, `npm audit fix --force`, leer/editar `.env` reales) y **ask** (`git reset --hard`, `git clean`, borrar ramas/worktrees, cerrar issues/PRs, `npm install`). Sin reglas allow (decisión personal en `.claude/settings.local.json`, ahora en `.gitignore`). `github-flow`: `execute` publica (push + PR) cada feature aceptada sin permiso por ejecución; `publish` vuelve a publicar y resuelve conflictos con un merge normal de `main` (revalidando si toca código de producto). `feature-flow` fuera de `github-flow`: trabaja en `feature/<id>`, nunca en `main`, y al aceptar hace push y abre la PR. `AGENTS.md` actualizado.
- Verificación ejecutada: JSON válido; sintaxis de reglas contrastada con la documentación oficial de permisos. Las reglas no se han probado en vivo: los ajustes se cargan al iniciar sesión.
- Riesgos sin resolver: las reglas de Bash casan por texto (`git push` sin argumentos estando en `main` no lo detectan); la protección real de `main` es la regla de rama en GitHub (paso manual recomendado). Sin reglas allow, la sesión puede pedir confirmación para el push según su modo de permisos.
- Siguiente paso: activar la protección de `main` en GitHub y abrir una sesión nueva para comprobar las reglas; después, `facts-manual-form`.

### Sesión 020

- Fecha: 2026-12-02
- Objetivo: `facts-manual-form` (implementer; spec `docs/specs/facts-manual-form.md`, D1–D10, Q8 decidida).
- Completado: migración v2 (`option_facts` con CHECK y cascada, `dilemma.facts_confirmed_at`, triggers `option_facts_sealed_update`/`_delete`); `saveDraft` actualiza las Opciones en sitio por id (Q8) y anula la confirmación; servicio `src/intake/facts.ts` (aplicabilidad condicional, obligatorias con "No lo sé" -> `null`, `confirmFacts` en transacción solo en `draft`, `loadConfirmedFacts` para `evaluation-screen`); UI `FactsForm`/`FactQuestion`, ruta protegida `/hechos/[id]`, sección "Hechos" en el editor y chip `HECHOS CONFIRMADOS` en Intake; i18n ES/EN. Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md` (3 reglas), `docs/domain-model.md`. Sesiones 014–015 archivadas en `docs/progress/sessions-014-015.md`.
- Verificación ejecutada: `./init.sh` exit 0 (32 suites / 692 tests); 8 negativas de la spec ejecutadas y revertidas (todas fallan donde deben; árbol idéntico); recorrido en emulador Android con modo avión (capturas en `docs/evidence/facts-manual-form/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: formulario largo (hasta 6 Opciones x 12 preguntas) pendiente de validar con usuarios; renombrar una Opción hasta cambiar su sentido conserva sus Hechos (mitigado: hay que reconfirmar); arranque en frío offline sin verificar (Expo Go).
- Validación: validator independiente ACCEPT (2026-12-02): `./init.sh` 32 suites / 692 tests, negativos N1, N2, N4, N5 re-ejecutados; evidencia en `docs/evidence/facts-manual-form/evidence.md`.
- Siguiente paso: `evaluation-screen`.

### Sesión 021

- Fecha: 2026-12-08
- Objetivo: `dilemma-discard` (implementer; spec `docs/specs/dilemma-discard.md`, D1–D8; worktree propio, issue #11).
- Completado: `dilemmaRepository.discard`/`deleteDiscarded` con el estado en el `WHERE`; servicio `src/intake/discard.ts` (`discardDilemma`, `deleteDiscardedDilemma`, `listDiscarded`) y errores `DilemmaNotDiscardableError`/`DilemmaNotDeletableError`; tarjeta "Descartar Dilema" en el editor de Borradores; sección "Descartados" (`DiscardedList`) en Intake con "Borrar"; prop opcional `accessibilityLabel` en `GhostButton`; i18n ES/EN. Sin migración. Docs: `CONSTRAINTS.md` (1 regla), `ARCHITECTURE.md`, `modules.md`, `domain-model.md`, `docs/risks-and-open-questions.md` (D1–D8, Q6).
- Verificación ejecutada: `./init.sh` exit 0 (34 suites / 723 tests); 9 negativas ejecutadas y revertidas (árbol idéntico); smoke en emulador Android ES y EN (capturas en `docs/evidence/dilemma-discard/`). Detalle en `docs/evidence/dilemma-discard/evidence.md`.
- Riesgos sin resolver: los Dilemas `evaluated` no tienen entrada de UI para descartar hasta `evaluation-screen` (obligación registrada); `repos.dilemmas.delete` sigue borrando cualquier estado (reservado a `delete-all-data`). Conflictos probables con ramas paralelas en `es.ts`/`en.ts`, `PROGRESS.md` y `modules.md`.
- Validación: validator (independiente) ACCEPT 2026-12-08 — `./init.sh` 34 suites / 723 tests; negativas N1, N3, N4, N5 re-ejecutadas y revertidas. Evidencia en `docs/evidence/dilemma-discard/evidence.md`.
- Registro con 6 sesiones (016–021): archivado de la 016 en `docs/progress/` aplazado al merge para no generar conflictos con ramas paralelas.

### Sesión 022

- Fecha: 2026-12-08
- Objetivo: `llm-proxy-extraction` (implementer; spec `docs/specs/llm-proxy-extraction.md`, D1–D14; worktree de `github-flow`, issue #12).
- Completado: contrato y validador estrictos compartidos en `src/llm/extraction/` (sin campos numéricos ni claves extra), cliente HTTPS `requestExtraction` y mapeo `toOptionFactsAnswers` (`null` del LLM = sin responder) en `src/llm/`; proxy independiente de plataforma en `proxy/` (tool use forzado `record_extraction`, prompt ES/EN con los doce hechos, rate limiting en memoria, logs solo `ProxyLogEvent`, errores con código). Fixtures de la Messages API redactadas a mano. Docs: `ARCHITECTURE.md`, `modules.md`, `CONSTRAINTS.md` (excepción del cliente + 3 reglas), `technical-discovery.md`, `proxy/README.md`. Cierra las obligaciones del prompt y del aviso de cifrado/no registro.
- Verificación ejecutada: `./init.sh` exit 0 (41 suites / 870 tests); `npx jest src/llm proxy/__tests__` 9 suites / 178 tests; 9 negativas de la spec ejecutadas y revertidas (todas fallan donde deben; árbol idéntico); greps de `console.` y de la key. Sin red ni key real. Detalle en `feature_list.json`.
- Riesgos sin resolver: despliegue y adaptador pendientes; rate limiting por instancia; calidad real de la extracción sin medir (no hay key: las fixtures son a mano). Registro de sesiones con 6 entradas: no se archiva la 016 en esta rama para no chocar con los worktrees paralelos (pendiente para la siguiente sesión en `main`).
- Validación: validator independiente ACCEPT (2026-12-08): `./init.sh` 41 suites / 870 tests, negativos N1, N2, N4, N5, N6, N7, N9 re-ejecutados; evidencia en `docs/evidence/llm-proxy-extraction/evidence.md`.
- Siguiente paso: `evaluation-screen` (o `llm-facts-prefill` cuando sus dependencias estén `accepted`).

### Sesión 023

- Fecha: 2026-12-08
- Objetivo: `delete-all-data` (implementer; spec `docs/specs/delete-all-data.md`, D1–D6; worktree propio, issue #13).
- Completado: `deleteExpoSqliteDatabase` y `wipeDatabase()` (borra el fichero `antifragile.db` y lo recrea vacío y migrado; recuperación si falla); `src/notifications/` (`NotificationScheduler`, adaptador sin efecto, registro y planificador falso de tests); `src/privacy/` (`deleteAllData`: base -> notificaciones -> claves `antifragile.*` -> estado en memoria; `DeleteAllDataError` solo con el paso; `DeleteAllDataScreen`); ruta protegida `/borrar-datos` y fila en Ajustes; i18n ES/EN; mock de borrado en `jest.setup.ts`. Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (3 reglas), `docs/architecture/modules.md`. Sesión 016 archivada en `docs/progress/sessions-016.md`.
- Verificación ejecutada: `./init.sh` exit 0 (36 suites / 709 tests); 8 negativas de la spec ejecutadas y revertidas (todas fallan donde deben; ficheros idénticos); emulador Android: confirmación ES/EN y "Cancelar" (capturas en `docs/evidence/delete-all-data/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: el borrado no se ejecutó en el dispositivo (el Expo Go del emulador tenía datos de otra sesión; cubierto por tests con fichero real); iOS sin verificar; notificaciones reales sin verificar hasta `checkin-reminders`.
- Validación: validator (independiente) 2026-12-08: ACCEPT — `./init.sh` exit 0 (36/709), tests focalizados 17/17, negativas N1/N3/N6 re-ejecutadas y revertidas. Evidencia en `docs/evidence/delete-all-data/evidence.md`.
- Siguiente paso: `evaluation-screen`.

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
