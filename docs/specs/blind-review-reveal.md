# Feature Implementation Spec: Tras registrar, el usuario ve su razonamiento original lado a lado

## Source Feature

- `id`: blind-review-reveal
- `area`: review
- `depends_on`: blind-review-record (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "Tras registrar el Resultado Real, el usuario revela y compara Confianza Inicial, Pre-mortem y Evaluación con lo ocurrido; el Resultado Real ya no puede editarse." Verificación: "Tests de máquina de estados: Registrada → Revelada; no se revela sin registrar; no se edita tras revelar".

## Goal

Cerrar la Revisión a Ciegas: una Revisión **Registrada** se puede **Revelar** (una sola vez, `blind_review.revealed_at` = Reloj) desde `/revisar/[id]`, justo después de registrar o más tarde desde la sección Registradas de la pestaña Revisión. Revelada, la misma ruta muestra la **comparación**: "Lo que pensabas (día 0)" — Criterio de Éxito, Confianza Inicial, Pre-mortem y Plan de Contención (si se sellaron, Ventana) y la Evaluación sellada de la Opción elegida — junto a "Lo que ocurrió (día N)" — Resultado Real, Cumplimiento y shocks —, todo solo lectura. Las Reveladas pasan a una sección propia de la lista para volver a consultarlas. Se reutiliza `src/review` (servicio, repositorio, pantallas) de `blind-review-record`; no hay migración.

## Non-Goals

- Índice de Sobreconfianza (I_s), deltas, "gap", métricas o la pestaña Calibración (`overconfidence-index`); evento `revision_revelada` (`beta-anonymous-events`); notificación del día 30 (`review-reminder`).
- Mostrar Supuestos (texto/estado), L_max sellada, partes del Barbell (ni Barra), Hechos sellados, motivos del Motor, `engineVersion` o la justificación de mantener: fuera del DTO de revelado (ampliarlo exige cambiar antes `CONSTRAINTS.md`).
- Editar, "des-revelar", archivar (`archived`) o borrar Decisiones; cambiar `decision.status` (revelar no lo toca).
- Migración de esquema (columnas y triggers existen desde v1) o almacén nuevo.
- Recalcular la Evaluación con el Motor actual: se muestra la **sellada**.

## Job Story

Cuando ya he dejado constancia de lo que ocurrió con mi decisión,
quiero ver lado a lado qué confianza, qué riesgos y qué evaluación tenía al comprometerme,
para medir con honestidad en qué me equivoqué y calibrar mi confianza futura.

## Users And Permissions

- Usuario único local con el aviso aceptado (ruta dentro de `Stack.Protected`, sin cambios).

## Decisiones del planner

Sesión no interactiva: opción recomendada; las **[revisión humana]** conviene confirmarlas en la PR.

- **D1 — Revelar es una escritura guardada e idempotente.** `revealBlindReview(db, clock, decisionId)`: `assertId` (`not_found`); en **una** transacción: Decisión existente (`not_found`); `blindReviewRepository.markRevealed(decisionId, now)` = `UPDATE blind_review SET revealed_at = ? WHERE decision_id = ? AND recorded_at IS NOT NULL AND revealed_at IS NULL AND EXISTS (SELECT 1 FROM decision d WHERE d.id = blind_review.decision_id AND d.status IN ('reviewed','reverted'))`. Si no escribe, relee: sin Revisión → `not_eligible`; `recorded_at IS NULL` → `not_recorded` (código nuevo); ya revelada → **éxito sin escribir** (idempotente, `revealed_at` intacto); otro caso → `state_conflict`. No cambia `decision.status`. Sin gate de crisis (no hay texto nuevo).
- **D2 [revisión humana] — Sin diálogo de confirmación para revelar.** El paso irreversible (registrar) ya se confirmó; revelar no altera lo registrado. Botón `PrimaryButton` "Revelar mi razonamiento original" con nota "El Resultado Real queda fijado: no podrás cambiarlo".
- **D3 — Lectura solo tras revelar.** `loadRevealedReview(db, decisionId)` → `not_found | not_eligible | not_recorded | not_revealed | ready { view: BlindReviewRevealView }`; **solo** `ready` lleva contenido sellado, y solo si `revealed_at IS NOT NULL` (además de `recorded_at`). `loadBlindReview` (formulario a ciegas) **no** cambia salvo distinguir `recorded` de `revealed` (nuevo estado sin contenido) para que la pantalla sepa qué cargar.
- **D4 [revisión humana] — DTO cerrado `BlindReviewRevealView`** (`src/review/reveal.ts`): `{ decisionId, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, isReverted, recordedDayNumber, original: { successCriterion, initialConfidence, preMortem: string | null, containmentPlan: string | null, evaluation: SealedEvaluationSummary | null }, outcome: { actualOutcome, fulfillment, unforeseenShocks: string[] } }`. `recordedDayNumber = dayNumber(committedAt, recordedAt)`. Test de claves exactas (todas las anidadas). Nunca Supuestos, L_max, Barbell/`hasBarbell`, Hechos, `engineVersion`, `sealedEvaluation` crudo, justificación de mantener ni fechas absolutas.
- **D5 — Evaluación sellada resumida y defensiva.** `summarizeSealedEvaluation(sealed: unknown, chosenOptionId): SealedEvaluationSummary | null` (pura, `src/review/sealedEvaluation.ts`) = `{ optionClass, classByDoubt, profile, profileByDoubt, concaveWarning: boolean, warningByDoubt: boolean, signals: { code, byDoubt }[] }` de la **Opción elegida**: valida con listas cerradas locales (`'canica'|'ventana'`, `'convex'|'linear'|'concave'`, `SIGNAL_CODES` R3→R6 en el orden de `src/intake/evaluation.ts`, firmes primero) tipadas con `satisfies` contra tipos de `@/engine` importados **solo con `import type`** (sin import de runtime de `src/engine` ni `src/intake`). `reversibility.options`/`asymmetry.options` sin la Opción o con valores desconocidos → `null`; secciones de Señales ausentes (versiones antiguas del Motor) = sin Señales; presentes pero mal formadas → `null`. Con `null` la UI muestra `review.reveal.evaluationUnavailable` (el fixture `canicaDecision` sella un JSON no válido: es el caso real de prueba). Sin motivos ni cuerpos de plantilla: solo chips con las claves existentes `evaluation.class.<c>.chip`, `evaluation.profile.<p>`, `evaluation.signals.<code>.title`, `evaluation.byDoubtChip`.
- **D6 [revisión humana] — Confianza Inicial como "87 de 100"**, sin `%`: es la cifra que escribió el usuario (no una probabilidad del sistema), con la etiqueta "Tu Confianza Inicial (la escribiste tú)". Se evita `%` para no confundirla con cifras del sistema y no relajar los tests "sin %" de Revisión. Cumplimiento solo como etiqueta (Cumplido/Parcial/No cumplido), nunca 1/0,5/0; sin I_s ni deltas.
- **D7 [revisión humana] — "Lado a lado" en móvil = dos bloques apilados** (`blind-review-reveal-original` arriba, `blind-review-reveal-outcome` debajo) con encabezados "Lo que pensabas · Día 0" y "Lo que ocurrió · Día {{day}}"; sin layout por ancho de pantalla.
- **D8 — Lista: sección nueva "Reveladas".** `BlindReviewAvailability` gana `'revealed'`; `listBlindReviews` incluye las reveladas (`reviewed`/`reverted`, `revealed_at DESC, id DESC`) tras Registradas. `BlindReviewSummary` no gana campos. Tarjeta revelada pulsable → `/revisar/[id]` con nota `review.list.revealedNote`. Registradas siguen siendo solo las no reveladas (obligación de `PROGRESS.md`).
- **D9 — UI en `BlindReviewScreen`** (misma ruta `/revisar/[id]`, sin ruta nueva): estado `blind-review-recorded` (tras registrar) y `blind-review-already-recorded` (abrir una Registrada) añaden `PrimaryButton` `blind-review-reveal-button` → `revealBlindReview` → `loadRevealedReview` → estado `blind-review-reveal` (componente nuevo `BlindReviewReveal`). Abrir una Revelada carga directamente `blind-review-reveal`. Error de revelado → `blind-review-error-message` (alert) por código. En el revelado: cabecera (chips clase/statu quo/`REVERTIDA`, Opción como header, Dilema), bloque original (`blind-review-reveal-criterion`, `-confidence`, `-premortem`, `-containment` solo si no `null`, `-evaluation` o `-evaluation-unavailable`), bloque ocurrido (`-outcome-text`, `-fulfillment`, `-shocks` o "Sin shocks imprevistos"), nota `blind-review-reveal-locked` ("El Resultado Real es definitivo y ya no se puede editar") y `GhostButton` `blind-review-back-to-list`. Sin campos editables. Coral solo en el chip de clase Ventana y en el chip de perfil cóncavo (`ruin`, como en Evaluación).

## Acceptance Scenarios

### Scenario 1: Registrada → Revelada (máquina de estados)
Given una Revisión registrada sin revelar (Decisión `reviewed`)
When se llama a `revealBlindReview` con el Reloj en T
Then `revealed_at = T`, `decision.status` sigue `reviewed`, `loadRevealedReview` → `ready` y la lista la pasa de Registradas a Reveladas. Una segunda llamada en T+1 no escribe y `revealed_at` sigue T.

### Scenario 2: no se revela sin registrar
Given una Revisión Programada o Disponible sin registrar (Decisión `active`/`pending_review`/`reverted`)
When se llama a `revealBlindReview`
Then `BlindReviewError('not_recorded')`, `revealed_at` sigue `NULL`; `loadRevealedReview` → `not_recorded` sin contenido. Decisión inexistente o id no entero → `not_found`.

### Scenario 3: no se edita tras revelar
Given una Revisión revelada
Then `recordBlindReview` → `already_recorded` sin cambios; un `UPDATE` directo de `actual_outcome`/`fulfillment`/`unforeseen_shocks_json`/`recorded_at` aborta (`actual_outcome_immutable`) y uno de `revealed_at` (otro valor o `NULL`) aborta (`revealed_at_immutable`); no existe función de repositorio que los edite; la UI revelada no tiene campos editables.

### Scenario 4: el contenido sellado solo aparece tras revelar
Given una Decisión Ventana con Criterio, Confianza 87, Pre-mortem, Contención y centinelas en L_max, Supuestos, partes del Barbell, Hechos y justificación de mantener
When se renderizan el formulario, el estado registrado y el estado ya registrado (antes de revelar)
Then no aparece "87", Pre-mortem, Contención ni ningún centinela (salvo el Criterio en el formulario, D1 de `blind-review-record`).
When el usuario pulsa "Revelar"
Then aparecen Criterio, "87 de 100", Pre-mortem, Contención, Resultado Real, Cumplimiento y shocks; siguen sin aparecer los centinelas de L_max, Supuestos, Barbell, Hechos y justificación, ni `%`.

### Scenario 5: Revertida y Canica
Given una Decisión `reverted` registrada → se puede revelar y sigue `reverted`. Given una Canica (sin Pre-mortem ni Contención) → esos bloques no se renderizan.

### Scenario 6: Evaluación sellada
Given una Evaluación sellada válida con la Opción elegida cóncava por duda y Señal Lindy firme → chips de clase, perfil cóncavo + "por duda", Aviso y título Lindy. Given un JSON no válido (fixture) → `blind-review-reveal-evaluation-unavailable` y el resto se muestra.

### Scenario 7: ES/EN y lista
Given idioma EN → botón, encabezados, etiquetas y sección "Revealed" en inglés. Abrir una Revelada desde la lista muestra directamente la comparación.

## Repository Research

### Files Inspected

- `src/review/{blindReview,errors,schedule,index}.ts` — servicio de `blind-review-record` (DTOs cerrados, `headerOf`, `loadBlindReview`, `listBlindReviews` ya filtra `revealed_at IS NULL`).
- `src/review/components/{BlindReviewScreen,BlindReviewCard,BlindReviewListScreen}.tsx` — estados `recorded`/`alreadyRecorded`, tarjetas, secciones.
- `src/db/blindReviewRepository.ts` (`record` guardado; comentario anticipa el revelado), `src/db/decisionRepository.ts` (campos sellados parseados), `src/db/records.ts`, `src/db/migrations.ts` (CHECK `revealed_at IS NULL OR recorded_at IS NOT NULL`, triggers `blind_review_outcome_immutable`, `blind_review_revealed_immutable`), `src/db/testing/fixtures.ts` (`sealedEvaluation` no válido).
- `src/intake/evaluation.ts` (`SIGNAL_CODES`, orden firmes/duda), `src/intake/components/EvaluationScreen.tsx` (claves y tonos de chips), `src/engine/{evaluate,asymmetry,reversibility}.ts` (tipos).
- `src/i18n/locales/es.ts` (`review.*`, `decision.confidence.suffix '%'`), `src/__tests__/blind-review-record.test.tsx` (siembra con centinelas, `allText`), `src/review/__tests__/blindReview.test.ts` (ya escribe `revealed_at` por SQL directo).
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `CONTEXT.md`, `PROGRESS.md`, `docs/specs/blind-review-record.md`, `docs/design/source/stitch/4_blind_retrospective_audit.{png,html}`.

### Existing Patterns To Follow

- Servicio sin React con escritura guardada en el `WHERE` dentro de `withTransaction` (sin anidar), relectura para el código y `BlindReviewError` sin contenido.
- Tests de claves exactas de DTO y de centinelas por `allText()`; siembra con `committed_at` relativo a la hora real; `fetch` que falla si se llama.

### Current Gaps

- Sin escritor de `revealed_at`, sin DTO de revelado, sin código `not_recorded`, sin lector seguro de la Evaluación sellada (JSON `unknown`, posibles versiones antiguas del Motor).

## Technical Approach

`src/db/blindReviewRepository.ts` gana `markRevealed` (D1). `src/review/sealedEvaluation.ts` (puro, D5) y `src/review/reveal.ts` (`revealBlindReview`, `loadRevealedReview`, DTO D4; reutiliza `headerOf` —exportarlo desde `blindReview.ts` o moverlo a un helper interno— y `dayNumber`). `errors.ts` añade `not_recorded`. `blindReview.ts`: `'revealed'` en la lista (D8) y `loadBlindReview` → `revealed`. UI: `BlindReviewScreen` añade el botón y el estado revelado; componente nuevo `BlindReviewReveal`; `BlindReviewCard`/`BlindReviewListScreen` con la sección Reveladas. Sin cambios en `app/` (la ruta ya existe).

## Expected File Changes

- `src/db/blindReviewRepository.ts` — modify; `markRevealed(decisionId, now)` guardado; comentario.
- `src/db/__tests__/repositories.test.ts` — modify; guardas de `markRevealed` (sin registrar, ya revelada, estado no elegible) y triggers tras revelar.
- `src/review/errors.ts`, `src/review/blindReview.ts`, `src/review/index.ts` — modify.
- `src/review/sealedEvaluation.ts`, `src/review/reveal.ts` — create.
- `src/review/__tests__/{sealedEvaluation,reveal}.test.ts` — create; `src/review/__tests__/blindReview.test.ts` — modify (sección Reveladas, `loadBlindReview` → `revealed`).
- `src/review/components/BlindReviewScreen.tsx`, `BlindReviewCard.tsx`, `BlindReviewListScreen.tsx` — modify; `src/review/components/BlindReviewReveal.tsx` — create.
- `src/i18n/locales/es.ts`, `en.ts` — claves nuevas (ver Product Rules Impact).
- `src/__tests__/blind-review-reveal.test.tsx` — create (`renderRouter`); `src/__tests__/blind-review-record.test.tsx` — modify solo si un selector cambia (no debería).

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes) y la mitad inferior de `4_blind_retrospective_audit.png` (ilustrativa: bloque revelado tras el escudo). Del mockup **no** se toma: Δ/gap/%, I_s, "MODERATE BIAS", puntuaciones "8.5/10", texto "Epistemic Reality Check"/"Convexity Lesson", archivo cifrado/sync/exportar.
- Componentes existentes: `Card`, `Chip`, `PrimaryButton`, `GhostButton`; tipografía y colores de `@/theme` (sin hex, sin `fontWeight`, ≥ 11 px). Escudo atenuado en el revelado (opcional, sin texto de "desactivado").
- Estados: botón Revelar en registrado/ya registrado; revelado; error por código; evaluación no disponible. Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update **antes del código** — (a) regla del escudo: añadir `BlindReviewRevealView` (campos de D4), visible **solo** con `revealed_at` no nulo, y la sección `revealed` de `BlindReviewSummary`; (b) regla nueva: `revealed_at` se escribe solo con `revealBlindReview` → `blindReviewRepository.markRevealed` con `recorded_at IS NOT NULL AND revealed_at IS NULL` y la Decisión `reviewed`/`reverted` en el `WHERE`; revelar no cambia `decision.status`; (c) regla de Evaluación: la sellada en Revisión solo como chips de plantilla vía `summarizeSealedEvaluation`, sin `%`.
- `ARCHITECTURE.md`: update — `src/review` escribe también `blind_review.revealed_at`; `import type` de `@/engine` permitido solo en `sealedEvaluation.ts`; inventario de datos (`revealed_at`, sin migración).
- `docs/architecture/modules.md`: update (sección `src/review`, estados de `BlindReviewScreen`). `docs/domain-model.md`: update (concreción de `Revelada`: qué se muestra, idempotencia, sin cambio de estado de la Decisión, I_s diferido). `docs/risks-and-open-questions.md`: entrada D1–D9. `AGENTS.md`, `CONTEXT.md`: not needed.

## Product Rules Impact

- Motor determinista / LLM no clasifica: **aplica en parte** — no se ejecuta el Motor ni el LLM; se muestra la salida sellada con plantillas; sin red (test con `fetch` que falla).
- Ventana sin Pre-mortem/Contención/L_max: n.a. (no se compromete nada).
- Razonamiento Sellado inmutable y oculto hasta registrar: **aplica** — revelar exige `recorded_at` (servicio + CHECK); el contenido solo sale de `loadRevealedReview` con `revealed_at`; triggers `decision_sealed`/`blind_review_*` intactos; tests de Scenarios 2–4 y claves exactas.
- Sin probabilidades inventadas: **aplica** — Confianza "N de 100" del propio usuario sin `%` (D6), Cumplimiento sin valores numéricos, sin I_s ni deltas; test sin `%`.
- Contenido fuera del dispositivo: **aplica** — todo local; errores y logs solo con código e id.
- Señales de crisis: n.a. — no hay texto nuevo del usuario (el Resultado Real ya pasó el gate al registrar).
- i18n ES/EN: **aplica** — `review.list.sections.revealed`, `review.list.revealedNote`, `review.form.revealAction`, `review.form.revealNote`, `review.reveal.{originalTitle,outcomeTitle,criterionLabel,confidenceLabel,confidenceValue,preMortemLabel,containmentLabel,evaluationLabel,evaluationUnavailable,outcomeLabel,fulfillmentLabel,shocksLabel,noShocks,locked}`, `review.errors.not_recorded` (lista final la fija el implementer; mismas claves y placeholders en ES y EN; reutiliza `review.form.fulfillment.*` y `evaluation.*`).

Reglas de `CONSTRAINTS.md` tocadas: `Clock` inyectado; SQL con `?`; sin funciones de tiempo SQLite; triggers `blind_review_*` sin relajar y sin funciones de edición; escudo anti-retrospectiva; escritores de `decision.status` (sin cambios: revelar no escribe); Evaluación solo con plantillas y sin `%`; no anidar `withTransaction`; `deleteAllData` (sin almacén nuevo); nada en `app/` salvo rutas; tokens y coral; i18n.

## Implementation Plan

1. `CONSTRAINTS.md` y `docs/domain-model.md`.
2. `markRevealed` + tests de repositorio.
3. `sealedEvaluation.ts`, `reveal.ts`, `errors.ts`, cambios en `blindReview.ts` + tests unitarios.
4. UI (`BlindReviewReveal`, pantalla, tarjeta, lista) e i18n.
5. `renderRouter`, negativas, docs restantes, emulador y evidencia.

## Implementation Tasks

- [ ] Actualizar `CONSTRAINTS.md` (a–c) y `docs/domain-model.md`.
- [ ] `blindReviewRepository.markRevealed` + `repositories.test.ts`.
- [ ] `summarizeSealedEvaluation` + tests (válida, cóncava por duda, Señales firmes antes que por duda, secciones ausentes, mal formada, Opción ausente).
- [ ] `revealBlindReview`, `loadRevealedReview`, `not_recorded`, `'revealed'` en lista y en `loadBlindReview` + tests (Scenarios 1–5, claves exactas, idempotencia, reloj fijo).
- [ ] `BlindReviewReveal`, botón en `BlindReviewScreen`, sección y tarjeta Reveladas, i18n ES/EN.
- [ ] `src/__tests__/blind-review-reveal.test.tsx`.
- [ ] `ARCHITECTURE.md`, `modules.md`, `risks-and-open-questions.md`; `PROGRESS.md` (cerrar la obligación de `blind-review-reveal`; dejar para `overconfidence-index` que lea solo Revisiones con `revealed_at`) y `feature_list.json` (solo esta entrada).

## Verification Plan

- Unitarios (`src/review/__tests__/{reveal,sealedEvaluation,blindReview}.test.ts`, `src/db/__tests__/repositories.test.ts`) con `createFixedClock`: Scenarios 1–3, 5, 6; claves exactas de `BlindReviewRevealView` (y anidadas) y de `SealedEvaluationSummary`; `loadRevealedReview` sin contenido en todo estado no `ready`; `decision.status` sin cambios al revelar.
- Integración `src/__tests__/blind-review-reveal.test.tsx` (`renderRouter`, `fetch` que falla, scheduler falso): registrar → botón Revelar → comparación (Scenario 4 con centinelas, "87 de 100", sin `%`); abrir una Registrada desde la lista → Revelar; Revelada aparece en "Reveladas" y abre directamente la comparación; Canica sin Pre-mortem; Revertida; evaluación no disponible con el fixture; EN.
- `blind-review-record.test.tsx` y `navigation.test.tsx` siguen verdes sin relajar.
- Gate: `./init.sh` (feature_list check + typecheck + lint + test).
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: con una Revisión registrada (de `blind-review-record` o forzando el día con `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>`, restaurar `auto_time 1`) pulsar Revelar; capturas en `docs/evidence/blind-review-reveal/`: estado registrado con botón, comparación Ventana (arriba y abajo), lista con Reveladas, EN de la comparación. iOS no verificado. Si el esquema del emulador es de otra rama: `adb shell pm clear host.exp.exponent`.

### Negative Checks

1. Quitar `recorded_at IS NOT NULL` del `WHERE` de `markRevealed` → falla "no se revela sin registrar" (repositorio; el CHECK haría fallar con error SQL en vez de `not_recorded`).
2. Quitar la condición `revealed_at IS NOT NULL` de `loadRevealedReview` → fallan los tests de "sin contenido antes de revelar".
3. Añadir `lMax` (o `assumptions`) a `BlindReviewRevealView` y renderizarlo → fallan claves exactas y centinelas.
4. Quitar `revealed_at IS NULL` del `WHERE` de `markRevealed` → falla la idempotencia (el trigger aborta la segunda llamada).
5. Mostrar la Confianza con `decision.confidence.suffix` (`%`) → falla el test sin `%`.
6. Hacer que `summarizeSealedEvaluation` lance con JSON no válido en vez de `null` → falla el escenario "evaluación no disponible".
7. Volver a filtrar `revealed_at IS NULL` sin sección Reveladas en `listBlindReviews` → falla el test de la lista.

Registrar cuántos tests fallan en cada una y comprobar el árbol idéntico tras revertir.

## Evidence To Capture

- `./init.sh` exit 0 con número de suites/tests; resultado de N1–N7; capturas ES/EN; nota de iOS sin verificar. Detalle en `docs/evidence/blind-review-reveal/evidence.md`; línea de validación en `feature_list.json`; sesión breve en `PROGRESS.md`.

## Validator Checklist

- [ ] Alcance: sin I_s, sin eventos, sin notificación, sin migración, sin cambio de `decision.status`.
- [ ] Registrada → Revelada guardada, idempotente y con Reloj; no se revela sin registrar; nada editable tras revelar (triggers intactos, sin funciones de edición).
- [ ] Contenido sellado solo tras revelar y solo los campos de D4; sin Supuestos, L_max, Barbell, Hechos, `engineVersion` ni justificación.
- [ ] Evaluación sellada solo como chips de plantilla; JSON no válido no rompe la pantalla; `src/review` sin import de runtime de `src/engine`/`src/intake`.
- [ ] Sin `%`, sin cifras salvo "N de 100" y días; i18n ES/EN y guardas (`catalogs`, `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `no-db-time-defaults`) verdes y sin relajar.
- [ ] `CONSTRAINTS.md` actualizado antes del código; `renderRouter` añadido; negativas ejecutadas y revertidas; docs y evidencia; decisiones [revisión humana] (D2, D4, D6, D7) listadas en la PR.
