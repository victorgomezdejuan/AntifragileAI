# Feature Implementation Spec: El usuario compromete una Canica como Decisión

## Source Feature

- `id`: commit-canica-decision
- `area`: decision
- `depends_on`: [`evaluation-screen`] (`accepted`; base `a367ae5`, `./init.sh` 55 suites / 1020 tests)
- `status`: not_started (al planificar, 2026-12-09; issue GitHub #21, rama `feature/commit-canica-decision`, worktree `../AntifragileAI-worktrees/commit-canica-decision`)
- `source`: `feature_list.json` (verificación: "Tests del gate: rechaza 1 o 5 Supuestos, ninguno Clave o sin Criterio", "Test: el Razonamiento Sellado no puede editarse tras el compromiso"; nota: "Referencia visual: 2_convexity_debiasing_lab.png con horizonte fijo de 30 días.")

## Goal

Desde la Evaluación de un Dilema `evaluated` cuya clase es **Canica**, el usuario abre "Comprometer Decisión", elige una Opción (incluido el statu quo), escribe el Criterio de Éxito, su Confianza Inicial (entero 0–100, la teclea él) y 2–4 Supuestos con Peso Clave/Secundario (al menos uno Clave). Al pulsar "Sellar y comprometer", en **una** transacción: el Dilema pasa a `committed`, se crea la Decisión `active` con el Razonamiento Sellado (Hechos confirmados y Evaluación recalculada con el `ENGINE_VERSION` actual, en JSON), sus Supuestos `intact` y su Revisión a Ciegas `Programada` para el día 30. A partir de ahí nada del Razonamiento Sellado se puede editar ni se muestra en la app (lo mostrará `blind-review-reveal`). Una Ventana **no** puede comprometerse por esta vía.

## Decisiones (sesión no interactiva: opción recomendada + motivo; también en `docs/risks-and-open-questions.md`)

- **D1 — Solo Canica; el gate se recalcula en el servicio.** `commitCanicaDecision` recarga los Hechos confirmados, ejecuta `evaluate()` y exige `evaluation.reversibility.class === 'canica'` (Dilema Canica = todas sus Opciones Canica, R1); si es Ventana lanza `DecisionNotCommittableError('not_canica')` sin escribir. La UI solo ofrece el botón con clase Canica, pero el servicio no se fía de la UI. **Motivo**: regla no negociable "ninguna Ventana sin Pre-mortem, Contención y L_max acotada"; el CHECK de la tabla solo cubre Pre-mortem/Contención, no L_max. En la Evaluación de una Ventana se muestra una nota (`evaluation.commit.ventanaPending`) y ningún botón; `commit-ventana-gate` la sustituirá.
- **D2 — Estado en el `WHERE`.** Nuevo `dilemmaRepository.markCommitted(id, factsConfirmedAt)`: `UPDATE dilemma SET status = 'committed', updated_at = ? WHERE id = ? AND status = 'evaluated' AND facts_confirmed_at = ?`, ejecutado **primero** dentro de la transacción; si no cambia ninguna fila → `DecisionNotCommittableError('not_evaluated')` y ROLLBACK. `facts_confirmed_at` debe ser el leído al evaluar: si los Hechos se reconfirmaron entre medias, no se sella una Evaluación obsoleta. **Motivo**: patrón de `markEvaluated`/`discard`; tras ese `UPDATE`, los triggers `option_sealed`, `option_facts_sealed_*` y `dilemma_text_sealed` ya protegen lo sellado.
- **D3 — Qué se sella.** `sealed_facts_json` = los `HechosExtraidos` de `loadConfirmedFacts` (todas las Opciones, entrada exacta del Motor); `sealed_evaluation_json` = `evaluate(hechos)` íntegro; `engine_version` = `evaluation.engineVersion`; `reversibility_class = 'canica'`; `l_max` = `lMax.text` de los Hechos de la Opción elegida (trim; puede ser `''`, la columna es `NOT NULL`); `pre_mortem`, `containment_plan`, `barbell_*` = `NULL` (Barbell es `decision-barbell-structure`). Sin cambiar `ENGINE_VERSION`.
- **D4 — Sin migración.** El esquema v1 ya tiene `decision`, `assumption`, `blind_review` con sus triggers de sellado. No se añaden triggers de INSERT (Supuestos u `option_facts` tras el compromiso): el único escritor nuevo es este servicio y lo sellado es la copia JSON, no las tablas editables. **Motivo**: evitar chocar con `llm-explanations` (PR #23, añade v3 `evaluation_explanation`). Si el implementer descubre que una migración es imprescindible, usa **v3** contigua en esta base y registra en `PROGRESS.md` que la que se mergee segunda (esta o `llm-explanations`) renumera a v4.
- **D5 — Revisión a Ciegas programada al comprometer.** En la misma transacción: `blind_review` con `scheduled_for = decision.committedAt + REVIEW_HORIZON_DAYS * DAY_MS` (`REVIEW_HORIZON_DAYS = 30`, `DAY_MS` de `src/lib/clock.ts`; ms fijos, sin calendario ni zona horaria). Sin notificación (`review-reminder`). **Motivo**: el estado `Programada` empieza al comprometer y `scheduled_for` es inmutable por trigger: el día 30 se fija una sola vez desde el `Clock`.
- **D6 — Validación (pura, `validateCommitInput`, primer código).** Opción: obligatoria y del Dilema (`option_missing`, `option_not_in_dilemma`). Criterio: trim, 1–300 caracteres (`criterion_empty`, `criterion_too_long`). Confianza: entero 0–100 (`confidence_missing`, `confidence_invalid`; la UI convierte el texto con `parseConfidence`: solo `^\d{1,3}$` y ≤ 100; sin valor por defecto para no anclar). Supuestos: 2–4 (`assumptions_count`), cada texto trim 1–200 (`assumption_empty`, `assumption_too_long`), ≥ 1 `key` (`assumption_key_missing`). Se guardan los textos con trim, en orden (`position` 0..n-1), estado `intact`. Error `CommitValidationError(code, index?)` sin contenido.
- **D7 — UI de Supuestos.** Empieza con 2 filas vacías; "Añadir Supuesto" hasta 4; "Quitar" deshabilitado con 2. Peso por fila con selector segmentado Clave/Secundario (`accessibilityRole="radio"`, por defecto Secundario: el usuario marca la Clave, sin empujones). Los Supuestos candidatos del LLM **no** se prerrellenan (el prefill vive solo en memoria y no se persiste; fuera de alcance).
- **D8 — Ruta y salida.** `app/compromiso/[id].tsx` (solo id numérico, dentro de `Stack.Protected`, título `commit.title`). Tras comprometer, la misma pantalla pasa a un estado "Decisión comprometida" (Escudo anti-retrospectiva): explica que el Razonamiento queda sellado y oculto hasta registrar el Resultado Real en la Revisión del día 30, **sin** mostrar Criterio, Confianza, Supuestos ni Evaluación; botón "Volver a Intake" (`router.dismissTo('/')`). Atrás desde ese estado también va a Intake. **Motivo**: "Activas" es aún un placeholder (`active-decisions-list`) y la Evaluación de un `committed` ya sale "no disponible".
- **D9 — Mutex en `withTransaction`.** Obligación de `PROGRESS.md`: cola por conexión (`WeakMap<SqlDatabase, Promise<unknown>>`) que serializa las transacciones; un fallo no bloquea la cola. Las transacciones **no** se anidan (se bloquearían): documentarlo. La UI además deshabilita el botón durante el compromiso.
- **D10 — Sin almacén nuevo.** Todo va a `antifragile.db`, que `deleteAllData` ya borra como fichero (sus tests siembran `decision`, `assumption`, `blind_review`). No se toca AsyncStorage.

## Non-Goals

- Gate Ventana, pulsación larga, Pre-mortem/Contención/L_max acotada (`commit-ventana-gate`); Barbell (`decision-barbell-structure`).
- Lista de Activas, Validez, Check-ins (`active-decisions-list`, `assumption-checkin`); notificaciones (`review-reminder`); registrar/revelar Resultado Real (`blind-review-*`).
- Prefill de Supuestos candidatos, explicaciones LLM, crisis, horizontes 60/90, migraciones, cambios del Motor o de `ENGINE_VERSION`, borrar Decisiones.

## Job Story

Cuando mi Dilema es una Canica y ya sé qué Opción voy a probar,
quiero comprometerla en menos de dos minutos con un criterio, mi confianza y los supuestos de los que depende,
para poder comparar dentro de 30 días lo que pensé con lo que pasó sin reescribir mi razonamiento.

## Acceptance Scenarios

1. **Compromiso feliz (integración)**: Given un Dilema `evaluated` Canica ("¿Pruebo un curso de cerámica?", Opción "Apuntarme" + statu quo). When en `/evaluacion/<id>` pulsa "Comprometer Decisión", elige "Apuntarme", escribe Criterio, `70`, dos Supuestos (uno Clave) y pulsa "Sellar y comprometer". Then ve el estado "Decisión comprometida"; en la base: `dilemma.status = 'committed'`, una `decision` `active` `canica` con `initial_confidence = 70`, `engine_version = ENGINE_VERSION`, `sealed_evaluation_json` igual a `evaluate(hechos)`, 2 `assumption` `intact` en orden y `blind_review.scheduled_for = committed_at + 30 * DAY_MS`. "Volver a Intake" lleva a `/` y el Dilema ya no aparece en Borradores, Evaluados ni Descartados.
2. **Gate (servicio)**: 1 y 5 Supuestos → `assumptions_count`; ninguno Clave → `assumption_key_missing`; Criterio vacío o solo espacios → `criterion_empty`; además `criterion_too_long`, `confidence_missing`, `confidence_invalid` (-1, 101, 50.5), `assumption_empty`, `assumption_too_long`, `option_missing`, `option_not_in_dilemma`. En todos los casos no se escribe nada (estado y recuentos de filas iguales).
3. **Gate (UI)**: con el formulario incompleto, "Sellar y comprometer" muestra el error del primer código (texto i18n, `accessibilityRole="alert"`) y no navega; "Añadir Supuesto" desaparece/deshabilita con 4 filas y "Quitar" con 2.
4. **Ventana no se compromete**: Given un Dilema `evaluated` Ventana. Then su Evaluación no muestra "Comprometer Decisión" y sí la nota `ventanaPending`; abrir `/compromiso/<id>` muestra "no disponible"; el servicio lanza `DecisionNotCommittableError('not_canica')` sin escribir.
5. **Estados no comprometibles**: `draft`, `discarded`, `committed` (segundo compromiso), id inexistente, `/compromiso/abc` → "no disponible" / `DecisionNotCommittableError('not_evaluated')`; Hechos reconfirmados tras la carga (`facts_confirmed_at` distinto) → `not_evaluated`, ROLLBACK completo.
6. **Razonamiento Sellado inmutable**: tras comprometer, `UPDATE` de cualquier columna sellada de `decision` y de `text`/`weight` de `assumption` aborta con `sealed_reasoning_immutable`; `confirmFacts`, `saveDraft` y `discardDilemma` sobre el Dilema lanzan su error de "no editable" y no cambian nada; `option_facts`/`option` no cambian; los repositorios no exponen funciones de edición; `/hechos/<id>` y `/evaluacion/<id>` muestran "no disponible".
7. **Oculto**: tras comprometer, ningún texto de la app (estado final, Intake, Evaluación) contiene el Criterio, la Confianza ni los Supuestos introducidos.
8. **Atomicidad**: si falla la inserción de un Supuesto o de la Revisión (doble de `db.run` que lanza), no queda Decisión y el Dilema sigue `evaluated`.
9. **Gate del aviso, bilingüe, offline, privacidad**: sin aviso aceptado `/compromiso/1` redirige a `/onboarding`; en EN todo el copy en inglés y el contenido del usuario sin traducir; el flujo no llama a `fetch`; ningún contenido en `console.*`, AsyncStorage, rutas ni errores.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (obligaciones de `commit-canica-decision`: trigger INSERT de `option_facts`, sellar con `evaluate()`, mutex), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md` (rutas, `src/db`, `src/intake`).
- `src/db/{migrations,decisionRepository,assumptionRepository,blindReviewRepository,dilemmaRepository,records,transaction,index}.ts`, `src/db/testing/fixtures.ts`, `src/db/__tests__/sealed-immutability.test.ts` (ya cubre triggers sobre filas sembradas).
- `src/intake/{evaluation,facts,index}.ts`, `src/intake/components/EvaluationScreen.tsx`, `src/engine/{evaluate,reversibility}.ts`, `src/lib/clock.ts` (`DAY_MS`).
- `app/_layout.tsx`, `app/evaluacion/[id].tsx` (`parseId`), `app/(tabs)/activas.tsx` (placeholder), `src/components/ui/{index,TextField}.tsx`, `src/i18n/locales/es.ts` (bloques), `src/__tests__/evaluation-screen.test.tsx` (patrón `renderRouter`, `fetch` simulado, `PAST` clock), `src/privacy/__tests__/deleteAllData.test.ts`, `docs/design/source/stitch/2_convexity_debiasing_lab.png`.

### Existing Patterns To Follow

- Servicio sin React que recibe `db` y `Clock`, valida antes, transacción con el estado en el `WHERE` del primer `UPDATE`, errores con código e ids (`src/intake/facts.ts` `confirmFacts`, `discard.ts`).
- Pantalla con `useFocusEffect` + estados `loading`/`ready`/`unavailable`, footer fijo con `SafeAreaView` (`EvaluationScreen`); ruta fina con `parseId`.
- Tests de flujo con `renderRouter`, `await fireEvent.*`, `saveDisclaimerAcceptance(0)`, `fetch` que rechaza y `expect(fetchMock).not.toHaveBeenCalled()`.

### Current Gaps

- No hay transición `evaluated → committed` ni servicio de compromiso; `withTransaction` sin mutex; no existe `src/decision/`; `.expo/types/router.d.ts` no conoce `/compromiso/[id]` (regenerar con `npx expo start --port 8082`, sin editarlo a mano).

## Technical Approach

Nuevo módulo `src/decision/` (servicios sin React + componentes), que importa de `@/db`, `@/engine`, `@/intake` (`loadConfirmedFacts`) y `@/lib/clock`.

- `src/decision/commit.ts`: `REVIEW_HORIZON_DAYS = 30`, `COMMIT_LIMITS = { criterion: 300, assumption: 200, minAssumptions: 2, maxAssumptions: 4 }`, `parseConfidence(text): number | null`, `validateCommitInput(optionIds, input)` (pura), `loadCommitForm(db, dilemmaId)` → `{ dilemma, options (propias por position, statu quo al final) } | null` (null si no `evaluated`, sin Hechos o no Canica), y `commitCanicaDecision(db, clock, dilemmaId, input): Promise<{ decisionId }>` con `input = { chosenOptionId, successCriterion, initialConfidence, assumptions: { text, weight }[] }`. Orden: cargar Dilema (`evaluated`, si no `not_evaluated`) → `loadConfirmedFacts` → `evaluate` → `class === 'canica'` (si no `not_canica`) → validar → `withTransaction`: `markCommitted(id, factsConfirmedAt)` → `decisions.create` → `assumptions.create` × n → `reviews.create`.
- `src/decision/errors.ts`: `CommitValidationError` (`code`, `index?`) y `DecisionNotCommittableError` (`dilemmaId`, `reason: 'not_evaluated' | 'not_canica'`), mensajes solo con códigos e ids.
- `src/decision/components/CommitCanicaScreen.tsx` (+ `AssumptionFields.tsx` si hace falta): tarjetas en este orden — Opción elegida (filas seleccionables `accessibilityRole="radio"`, chip statu quo), Criterio de Éxito (`TextField` multilínea, `maxLength` 300), Confianza Inicial (`TextField` `keyboardType="number-pad"`, `maxLength` 3, sufijo `%` en label mono), Supuestos (D7), Horizonte (`label-lg` mono "30 DÍAS", sin selector 60/90, nota del sellado); footer fijo con `PrimaryButton` "Sellar y comprometer" (esmeralda = Canica) y error. Estado `committed` (D8) y `unavailable`.
- `EvaluationScreen`: si `view.dilemmaClass === 'canica'`, `PrimaryButton` "Comprometer Decisión" en el footer encima de "Corregir Hechos" → `router.push({ pathname: '/compromiso/[id]', params: { id } })`; si Ventana, nota `evaluation.commit.ventanaPending`.
- `src/db/transaction.ts`: mutex D9. `src/db/dilemmaRepository.ts`: `markCommitted` (D2).

## Expected File Changes

- `src/decision/{commit,errors,index}.ts` — create.
- `src/decision/components/CommitCanicaScreen.tsx` (y opcional `AssumptionFields.tsx`) — create.
- `app/compromiso/[id].tsx` — create (fina, `parseId` igual que `evaluacion/[id]`).
- `app/_layout.tsx` — modify: `<Stack.Screen name="compromiso/[id]" options={{ title: t('commit.title') }} />` dentro de `Stack.Protected guard={accepted}`.
- `src/intake/components/EvaluationScreen.tsx` — modify: botón/nota de compromiso.
- `src/db/dilemmaRepository.ts`, `src/db/transaction.ts` — modify (D2, D9).
- `src/i18n/locales/es.ts`, `en.ts` — modify (bloque `commit`, `evaluation.commit.*`).
- Tests: `src/decision/__tests__/commit.test.ts` (create), `src/__tests__/commit-canica.test.tsx` (create), `src/db/__tests__/transaction.test.ts` (create), `src/db/__tests__/repositories.test.ts` (modify: `markCommitted`), `src/__tests__/evaluation-screen.test.tsx` (modify: botón solo en Canica).
- Docs: ver "Durable Documentation Impact"; `PROGRESS.md`, `feature_list.json`, `docs/evidence/commit-canica-decision/`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes) y `2_convexity_debiasing_lab.png` (ilustrativo: solo tarjetas, horizonte fijo y botón ancho abajo; sin Pre-mortem, Via Negativa, Barbell, "P(Survival)" ni 60/90).
- Estados: formulario, errores de validación, enviando (botón deshabilitado), comprometida (escudo), no disponible; en Evaluación: botón Canica / nota Ventana.
- Color: esmeralda solo para el botón principal y el chip `CANICA`; selector Clave/Secundario y opción elegida con neutros (`surfaceContainerHighest`, borde `outline`/`onSurface`), nunca coral. Mono (`labelLg`/`labelMd`) para "30 DÍAS" y "CONFIANZA". Objetivos ≥ 44 pt; ningún texto < 11 px; sin truncados (ES +30 %). Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — módulo `src/decision/`, ruta `compromiso/[id]`, mutex de `withTransaction`, estado.
- `CONSTRAINTS.md`: update — (a) comprometer solo con `status = 'evaluated' AND facts_confirmed_at = ?` en el `WHERE` de `markCommitted`, primero en la transacción, y solo si `evaluate()` recalculado da Canica (Ventana solo por `commit-ventana-gate`); (b) sellar `evaluate(loadConfirmedFacts(...))` y sus Hechos en JSON con su `engineVersion`; (c) **MUST NOT** mostrar en la UI Criterio, Confianza Inicial, Supuestos ni la Evaluación/Hechos sellados de una Decisión antes de registrar el Resultado Real (salvo lo que añadan Check-in/Activas de los Supuestos por su feature); (d) `withTransaction` serializa y **MUST NOT** anidarse.
- `AGENTS.md`: not needed (sin cambio de flujo).
- `docs/architecture/modules.md`: update (rutas, `src/db` transacción y `markCommitted`, nuevo `src/decision`). `docs/domain-model.md`: update (compromiso de Canica: qué se sella, `l_max` de la Opción, Revisión programada al comprometer, Ventana fuera). `docs/risks-and-open-questions.md`: D1–D10 en Decided (lo deja el planner) y cerrar la fila de transacciones concurrentes al implementar.

## Product Rules Impact

- Motor determinista; el LLM no clasifica: **aplica** — el gate usa `evaluate()` recalculado; nada del LLM interviene. Test: `commit.test.ts` (Ventana → `not_canica`).
- Ninguna Ventana sin Pre-mortem/Contención/L_max acotada: **aplica** — D1; tests de servicio y de UI (escenario 4).
- Razonamiento Sellado inmutable y oculto: **aplica** — D2/D3 + triggers v1; tests del escenario 6 y 7.
- Sin probabilidades inventadas: **aplica** — la Confianza la teclea el usuario, sin valor por defecto ni cifra del sistema; el `%` solo aparece como sufijo estático junto al valor que teclea el usuario. Test: el campo de Confianza arranca vacío y sin enviar no hay Confianza guardada (`confidence_missing`).
- Contenido en el dispositivo: **aplica** — sin red; test de `fetch` y de privacidad de errores.
- Crisis: n.a. (no hay texto nuevo enviado ni evaluado por LLM; lo cubrirá `crisis-signal-interruption`).
- i18n ES/EN: **aplica** — claves nuevas (ES y EN): `commit.title`, `commit.intro`, `commit.option.label`, `commit.criterion.{label,placeholder,hint}`, `commit.confidence.{label,hint,a11y}`, `commit.assumptions.{label,hint,placeholder,add,remove,weightKey,weightSecondary,a11yWeight}`, `commit.horizon.{label,value,note}` (`{{days}}`), `commit.submit`, `commit.errors.<code>` (los 10 códigos D6 + `generic`), `commit.done.{title,body,back}`, `commit.unavailable.{title,back}`, `evaluation.commit.{action,ventanaPending}`.
- `CONSTRAINTS.md` tocadas: `Clock` (fechas desde `clock`), SQL con `?`, sin defaults de tiempo en `src/db/`, triggers de sellado (no se relajan), migraciones (ninguna; D4), `ENGINE_VERSION` (sin cambio), rutas en `Stack.Protected`, i18n y literales, colores de `@/theme` y coral, contenido fuera de `antifragile.db`, `deleteAllData` (sin almacén nuevo, D10), `await` con `renderRouter`/`fireEvent`, tests fuera de `app/`.

## Implementation Plan

1. Mutex en `withTransaction` + test; `markCommitted` + test de repositorio.
2. `src/decision/` servicio y errores + tests unitarios (gate, sellado, atomicidad, inmutabilidad).
3. i18n ES/EN; `CommitCanicaScreen`; ruta y `_layout`; botón/nota en `EvaluationScreen`; regenerar rutas tipadas con Metro.
4. Test de flujo `renderRouter`; negativas; emulador; docs y evidencia.

## Implementation Tasks

- [ ] `transaction.ts`: cola por conexión; test de dos `withTransaction` concurrentes (ambas terminan, en orden) y de que un fallo no bloquea la siguiente.
- [ ] `markCommitted` con `status = 'evaluated' AND facts_confirmed_at = ?`; test `true` en `evaluated`, `false` en `draft`/`discarded`/`committed`/fecha distinta.
- [ ] `commit.ts`/`errors.ts`/`index.ts` (D1–D6) y `commit.test.ts` con los escenarios 2, 4, 5, 6, 8 y el feliz del 1 a nivel de servicio (reloj fijo, `scheduled_for`).
- [ ] i18n `commit.*` y `evaluation.commit.*` en `es.ts` y `en.ts` (EN: Commit decision, Success criterion, Initial confidence, Assumptions, Key/Secondary, Seal and commit, Marble/Window).
- [ ] `CommitCanicaScreen` (D7, D8) y `app/compromiso/[id].tsx`; `_layout`; `EvaluationScreen`.
- [ ] `src/__tests__/commit-canica.test.tsx`: escenarios 1, 3, 4, 5 (UI), 7, 9 (onboarding y EN); actualizar `evaluation-screen.test.tsx`.
- [ ] `npx expo start --port 8082` para regenerar `.expo/types/router.d.ts`; pararlo.
- [ ] Docs duraderas, `PROGRESS.md` (cerrar obligaciones de mutex/sellado; riesgo residual de INSERT sin trigger), `feature_list.json`, evidencia.

## Verification Plan

- `npx jest src/decision src/db src/__tests__/commit-canica.test.tsx src/__tests__/evaluation-screen.test.tsx` en verde.
- Gate estándar: `./init.sh` (check de `feature_list.json` + `npm run typecheck` + `npm run lint` + `npm test`); guardas `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults` intactas.
- Flujo: `src/__tests__/commit-canica.test.tsx` (`renderRouter` sobre `./app`).
- Emulador Android + Expo Go (`npx expo start --android --port 8082`), ES y EN: crear Dilema Canica, confirmar Hechos, Evaluación con "Comprometer Decisión", formulario con error (1 Supuesto sin Clave), compromiso correcto, estado "comprometida", Intake sin el Dilema; Dilema Ventana con la nota y sin botón. Capturas en `docs/evidence/commit-canica-decision/` (`es-01-evaluation-canica.png`, `es-02-form-error.png`, `es-03-committed.png`, `es-04-ventana-note.png`, equivalentes `en-*`). iOS no verificado.

### Negative Checks

1. Quitar el chequeo `class === 'canica'` del servicio → falla el test Ventana `not_canica` (servicio y UI por deep link).
2. Cambiar el mínimo de Supuestos a 1 (o el máximo a 5) → fallan los tests de 1/5 Supuestos.
3. Quitar el chequeo de ≥ 1 Clave → falla `assumption_key_missing`.
4. Quitar `AND status = 'evaluated'` de `markCommitted` → fallan segundo compromiso / `draft` / `discarded`.
5. Quitar `AND facts_confirmed_at = ?` → falla el test de Hechos reconfirmados.
6. Insertar la Revisión fuera de `withTransaction` (o lanzar en ella con el `UPDATE` fuera) → falla el test de atomicidad.
7. Quitar la cola de `withTransaction` → falla el test de transacciones concurrentes (`BEGIN` dentro de transacción).
8. Mostrar el Criterio en el estado "comprometida" → falla el test de "oculto".
9. Mostrar "Comprometer Decisión" también con Ventana → falla `evaluation-screen.test.tsx`/`commit-canica.test.tsx`.

Registrar cuántos tests fallan en cada una y confirmar árbol idéntico tras revertir (`git diff --stat`).

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), comandos focalizados, tabla de negativas con nº de fallos, capturas ES/EN, nota de que `.expo/types` se regeneró con Metro; todo en `docs/evidence/commit-canica-decision/evidence.md` al aceptar.

## Validator Checklist

- [ ] Solo Canica por esta vía; Ventana bloqueada en servicio y UI.
- [ ] Transacción única con estado y `facts_confirmed_at` en el `WHERE`; atomicidad probada; mutex probado.
- [ ] Sellado = `evaluate(loadConfirmedFacts)` + Hechos + `engineVersion`; ningún repositorio con funciones de edición de lo sellado; triggers sin tocar; sin migración (o v3 + nota de renumerado en `PROGRESS.md`).
- [ ] Nada sellado visible tras comprometer; Revisión `scheduled_for` = +30 días por `Clock`.
- [ ] `renderRouter` del flujo ES/EN, gate del aviso, sin `fetch`; capturas en emulador.
- [ ] Negativas ejecutadas y revertidas; guardas sin relajar; docs duraderas, `PROGRESS.md` y `feature_list.json` actualizados; sin trabajo de otras features.

## Notas de implementación (implementer, 2026-12-09)

- **I1 — Claves i18n extra**: además de las listadas se añaden `commit.confidence.suffix` (`%`, sufijo estático junto al valor que teclea el usuario), `commit.assumptions.{a11yText,a11yRemove}` (nombres accesibles por fila) y `commit.submitHint`, `evaluation.commit.hint`. La nota de Ventana empieza por "Comprometer una Ventana…" / "Committing a Window…" para no confundirse con la explicación de clase ("Es una Ventana…").
- **I2 — Nota de Ventana en el footer** de la Evaluación, en el lugar del botón de compromiso (encima de "Corregir Hechos").
- **I3 — "Atrás" tras comprometer**: `usePreventRemove` activo solo en el estado comprometido; su callback y "Volver a Intake" ponen `leaving` y un efecto hace `router.dismissTo('/')` en el render siguiente (sin la función `disablePrevention`, que la regla `react-hooks/immutability` no deja usar dentro de su propio callback).
- **I4 — Validación en la UI**: la pantalla ejecuta `validateCommitInput` antes de llamar al servicio (mismo primer código); un texto de Confianza no numérico o > 100 se envía como `NaN` → `confidence_invalid`; vacío → `confidence_missing`.
- **I5 — Sin migración** (D4 se cumple): no hizo falta v3.
