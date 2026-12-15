# Feature Implementation Spec: La pestaña Calibración muestra el Índice de Sobreconfianza

## Source Feature

- `id`: overconfidence-index
- `area`: calibration
- `depends_on`: blind-review-reveal (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "El usuario ve su I_s acumulado (confianza media − cumplimiento medio), el número de revisiones y la etiqueta 'provisional' si n < 5; con 0 revisiones ve un estado vacío." Verificación: "Tests unitarios del cálculo de I_s con cumplido=1, parcial=0,5, no cumplido=0" y "Test: borrar una Decisión revelada la excluye del cálculo". Notas: sustituye a la pestaña "Convexity" de Stitch; R_c y V_a fuera del MVP.

## Goal

La pestaña **Calibración** (`app/(tabs)/calibracion.tsx`, hoy `PlaceholderScreen`) muestra el **Índice de Sobreconfianza** acumulado: I_s = media(Confianza Inicial / 100) − media(Cumplimiento) (`docs/domain-model.md`), calculado **solo** sobre Revisiones a Ciegas **Reveladas** (`blind_review.revealed_at IS NOT NULL`), junto con la Confianza media, el Cumplimiento medio, el número de revisiones `n` y la etiqueta "provisional" si `n < 5`. Con `n = 0`, estado vacío. El índice se deriva cada vez que se enfoca la pestaña (nunca se persiste), así que borrar una Decisión (cascada a su `blind_review`) la saca del cálculo. Sin migración (sigue v5).

## Non-Goals

- Historial/serie temporal de I_s, Brier score, R_c, V_a, recalibración del asistente, umbrales de severidad ("MODERATE BIAS") o cualquier mensaje evaluativo más allá del signo.
- Lista o detalle por Decisión en Calibración (ni textos, ni ids, ni fechas): la comparación por Decisión ya vive en `/revisar/[id]`. I_s, deltas o "gap" **no** se añaden a la comparación de `blind-review-reveal`.
- UI para borrar Decisiones (no existe; el test usa `repos.decisions.delete`). Archivar (`archived`) sigue sin escritor.
- Anillo SVG del mockup / nueva dependencia (`react-native-svg`): ver D6.
- Migración, tabla o almacén nuevo; evento `revision_revelada` (`beta-anonymous-events`).
- Mostrar la justificación de mantener (`reevaluation.justification`) o cualquier otro Razonamiento Sellado.

## Job Story

Cuando ya he revelado varias Revisiones a Ciegas,
quiero ver de un vistazo si mi confianza al decidir supera lo que realmente cumplo,
para corregir mi sobreconfianza (o infraconfianza) en las próximas decisiones.

## Users And Permissions

- Usuario único local con el aviso aceptado (la pestaña ya está dentro de `Stack.Protected`; sin rutas nuevas).

## Decisiones del planner

Sesión no interactiva: opción recomendada; las **[revisión humana]** conviene confirmarlas en la PR.

- **D1 — Módulo nuevo `src/calibration`** (solo lee `src/db`; sin React en el servicio). `overconfidence.ts` puro (sin `@/db`, sin Clock, sin `Date`), `calibration.ts` (lectura + DTO) y `components/`. No va en `src/engine`: I_s no es una regla del Motor Heurístico ni cambia `ENGINE_VERSION`.
- **D2 [revisión humana] — Fuente de datos: solo Revisiones reveladas, sin filtrar por estado de la Decisión.** Nuevo método de solo lectura `blindReviewRepository.listRevealedCalibrationSamples()`: `SELECT d.initial_confidence AS initial_confidence, b.fulfillment AS fulfillment FROM blind_review b JOIN decision d ON d.id = b.decision_id WHERE b.revealed_at IS NOT NULL AND b.recorded_at IS NOT NULL AND b.fulfillment IS NOT NULL ORDER BY b.decision_id` → `{ initialConfidence: number; fulfillment: Fulfillment }[]`. Cuentan las Revertidas (`docs/domain-model.md`) y contaría una futura `archived` (archivar no es borrar); borrar la Decisión la excluye por `ON DELETE CASCADE`. `revealed_at` solo lo escribe `revealBlindReview` (`CONSTRAINTS.md`), así que no se lee nada no revelado. Devuelve solo esas dos columnas (nada de texto).
- **D3 — Cálculo puro en aritmética entera.** `FULFILLMENT_SCORE = { met: 1, partial: 0.5, not_met: 0 } as const satisfies Record<Fulfillment, number>`; `PROVISIONAL_THRESHOLD = 5`. `computeOverconfidenceIndex(samples: readonly CalibrationSample[]): OverconfidenceIndex | null` (`null` si vacío) = `{ reviewCount, meanConfidence, meanFulfillment, index, provisional }` con `meanConfidence = Σconf / (100·n)`, `meanFulfillment = Σ(score·100) / (100·n)` (sumas enteras: conf 0–100, score·100 ∈ {100, 50, 0}), `index = meanConfidence − meanFulfillment` ∈ [−1, 1], `provisional = n < 5`. Valida la entrada: confianza entera 0–100 y `fulfillment` conocido; una muestra inválida lanza `RangeError` sin contenido (el CHECK de la base lo impide; el servicio no la filtra en silencio).
- **D4 [revisión humana] — Presentación en "puntos sobre 100", sin `%`.** Coherente con D6 de `blind-review-reveal` ("87 de 100"): Confianza media "72 de 100", Cumplimiento medio "58 de 100", I_s "+14 puntos" / "−8 puntos" / "0 puntos". `toCalibrationView` redondea cada media con `Math.round(x·100)` y muestra `indexPoints = confidencePoints − fulfillmentPoints` (la resta visible cuadra; difiere del exacto como mucho 1 punto); normaliza `-0` a `0`. Dirección solo por signo de `indexPoints`: `over` (> 0, "Sobreconfianza"), `under` (< 0, "Infraconfianza"), `none` (= 0, "Sin desviación"); sin umbrales ni adjetivos de gravedad.
- **D5 [revisión humana] — DTO cerrado `CalibrationView`** (`src/calibration/calibration.ts`): `{ status: 'empty' } | { status: 'ready'; reviewCount: number; provisional: boolean; confidencePoints: number; fulfillmentPoints: number; indexPoints: number; direction: 'over' | 'under' | 'none' }`. `loadCalibration(db): Promise<CalibrationView>`. Test de claves exactas. Nunca ids, textos, fechas, Cumplimiento por Decisión ni ningún campo sellado individual.
- **D6 [revisión humana] — Indicador sin dependencia nueva.** El "anillo" de `DESIGN.md` exigiría `react-native-svg`; se sustituye por `OverconfidenceIndicator`: cifra grande de I_s con signo (JetBrains Mono, tabular) + dos barras planas (`DESIGN.md`, Shapes: "barras de progreso planas") de ancho `points%` sobre una pista `surfaceContainerHigh`: "Confianza media" (`onSurfaceVariant`) y "Cumplimiento medio" (`primary`), cada una con su "N de 100". Sin coral (no es Ventana/Ruina/Stale) ni ámbar. Barras con `accessibilityLabel` i18n que repite la cifra (el color nunca es la única señal). Sustituir por el anillo queda como follow-up.
- **D7 — Provisional y n.** Línea `calibration-count` "Basado en {{count}} revisión/revisiones reveladas" (plurales `_one`/`_other`). Con `provisional`: chip neutro `calibration-provisional` "PROVISIONAL" + nota "Con menos de 5 revisiones el índice es orientativo". Sin `provisional` no se renderizan.
- **D8 — Estado vacío (`n = 0`).** Card `calibration-empty` con título y cuerpo ("Revela tu primera Revisión a Ciegas para ver tu calibración"); sin cifras, sin barras, sin chip. Sin botón de navegación (no hay acción directa).
- **D9 — Carga al enfocar.** `CalibrationScreen` usa `useFocusEffect` + `getDatabase()` (patrón de `BlindReviewListScreen`), estados `loading | error | ready`; error → `calibration-load-error` (`accessibilityRole="alert"`) sin registrar el error. No llama a `promoteDueReviews` ni a recordatorios (no escribe nada). Encabezado `accessibilityRole="header"` con `t(TAB_TITLE_KEYS.calibracion)` (lo exige `navigation.test.tsx`) y una explicación fija `calibration.explainer` (qué es I_s y qué significa el signo).
- **D10 — Retirar el marcador de posición.** Calibración era el último consumidor de `src/components/PlaceholderScreen.tsx`: se borra junto con las claves `placeholder.*` (ES/EN), y `navigation.test.tsx` deja de buscar "PRÓXIMAMENTE"/`placeholder-*` (ver Expected File Changes). La muestra `"<Text>{t('placeholder.body')}</Text>"` de `no-hardcoded-ui-strings.test.ts` es un literal de prueba del guard: no se toca.

## Acceptance Scenarios

### Scenario 1: cálculo con pesos 1 / 0,5 / 0
Given muestras (80, met), (60, partial), (40, not_met)
Then `meanConfidence = 0.6`, `meanFulfillment = 0.5`, `index ≈ 0.1`, `reviewCount = 3`, `provisional = true`; la vista: "60 de 100", "50 de 100", "+10 puntos", `direction: 'over'`.

### Scenario 2: signo y bordes
Given (100, met) → `index = 0`, `none`; (0, met) → `−100 puntos`, `under`; (100, not_met) → `+100`, `over`; 5 muestras → `provisional = false`; 4 → `true`; vacío → `null` / `{ status: 'empty' }`; confianza 101, −1, 50.5 o `fulfillment` desconocido → `RangeError`. Redondeo coherente: (10, met), (10, partial), (10, not_met), (11, not_met) → vista "10 de 100", "38 de 100", `indexPoints = −28`.

### Scenario 3: solo cuentan las Reveladas
Given Decisiones con Revisión programada, disponible, registrada sin revelar (Confianza 99, `not_met`) y dos reveladas (una `reviewed` y una `reverted`)
When `loadCalibration`
Then `reviewCount = 2` y las medias solo usan las dos reveladas; la Revertida cuenta.

### Scenario 4: borrar una Decisión revelada la excluye
Given dos Revisiones reveladas
When se borra una Decisión con `repos.decisions.delete(id)` (cascada a `blind_review`)
Then `loadCalibration` devuelve `reviewCount = 1` con las cifras de la restante; al borrar la otra, `{ status: 'empty' }`.

### Scenario 5: pestaña Calibración
Given 0 reveladas → `calibration-empty`, sin `%`, sin cifras de I_s. Given 3 reveladas → I_s con signo, dos barras con "N de 100", `calibration-count` "Basado en 3 revisiones reveladas", chip "PROVISIONAL"; con 5 → sin chip. Texto de la pantalla sin `%`, sin texto de Dilemas/Criterios/Resultado Real ni centinelas sellados (Pre-mortem, Contención, L_max, Supuestos, Barbell, justificación).

### Scenario 6: se recalcula al volver a la pestaña
Given la pestaña Calibración vacía y una Revisión registrada
When el usuario la revela en `/revisar/[id]` y vuelve a Calibración
Then ve `reviewCount = 1` sin reiniciar la app.

### Scenario 7: EN
Given idioma EN → "Calibration", "Overconfidence", "PROVISIONAL", "Based on 1 revealed review", "+10 points", "60 out of 100".

## Repository Research

### Files Inspected

- `app/(tabs)/calibracion.tsx` (usa `PlaceholderScreen`), `app/(tabs)/revision.tsx`/`activas.tsx` (patrón: la ruta solo renderiza un componente de `src/<módulo>/components`), `src/navigation/tabs.ts`.
- `src/components/PlaceholderScreen.tsx` (único consumidor restante: Calibración), `src/__tests__/navigation.test.tsx` (usa `/calibracion` como marcador de posición en 5 tests), `src/__tests__/onboarding.test.tsx` (deep link `/calibracion` sin aceptar: sigue válido).
- `src/review/{blindReview,reveal}.ts` (`FULFILLMENT_VALUES`, `RECORDED_STATUSES`, `READ_ONLY_CLOCK`, `loadRevealedReview`), `src/review/components/BlindReviewListScreen.tsx` (`useFocusEffect`, estados de carga, `Card`).
- `src/db/blindReviewRepository.ts` (`markRevealed`, sin lector agregado), `src/db/decisionRepository.ts` (`delete` en cascada), `src/db/migrations.ts` (`initial_confidence` CHECK 0–100 entero, `fulfillment IN ('met','partial','not_met')`, CHECK `revealed_at → recorded_at`, `ON DELETE CASCADE`), `src/db/types.ts` (`getAll`).
- `src/__tests__/blind-review-reveal.test.tsx` (siembra con centinelas y `committed_at` relativo a la hora real, `fetch` que falla, scheduler falso).
- `src/theme/tokens.ts`, `src/components/ui/Chip.tsx`, `src/i18n/locales/es.ts` (plurales `_one`/`_other`).
- `CONTEXT.md`, `docs/domain-model.md` (I_s, borrado), `DESIGN.md` (Indicador de I_s, Do's and Don'ts), `docs/design/source/stitch/4_blind_retrospective_audit.html` (tarjeta I_s: anillo, "GAP −27%", "MODERATE BIAS" — no se toman), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `PROGRESS.md`, `docs/specs/blind-review-reveal.md`.

### Existing Patterns To Follow

- Servicio sin React + DTO cerrado con test de claves exactas; pantallas con `useFocusEffect`, errores sin registrar; tests `renderRouter` con `allText()`/centinelas; SQL con `?` (aquí sin parámetros).

### Current Gaps

- Ningún lector agregado de Revisiones reveladas, ningún cálculo de I_s, pestaña aún marcador de posición, sin `react-native-svg`.

## Technical Approach

Repositorio: `listRevealedCalibrationSamples` (D2). `src/calibration/overconfidence.ts`: tipos `CalibrationSample`, `OverconfidenceIndex`, `FULFILLMENT_SCORE`, `PROVISIONAL_THRESHOLD`, `computeOverconfidenceIndex` (D3). `src/calibration/calibration.ts`: `toCalibrationView(index | null)` (D4/D5) y `loadCalibration(db)`. `src/calibration/index.ts` exporta lo público. UI: `CalibrationScreen` (D9) + `OverconfidenceIndicator` (D6/D7) + estado vacío (D8); `app/(tabs)/calibracion.tsx` solo renderiza `CalibrationScreen`. Borrar `PlaceholderScreen` y `placeholder.*` (D10).

## Expected File Changes

- `src/db/blindReviewRepository.ts` — modify; `listRevealedCalibrationSamples()` y comentario (solo lectura).
- `src/db/__tests__/repositories.test.ts` — modify; el lector solo devuelve reveladas, solo esas dos claves, y excluye tras `decisions.delete`.
- `src/calibration/{overconfidence,calibration,index}.ts` — create.
- `src/calibration/__tests__/overconfidence.test.ts` — create (Scenarios 1–2, pesos, redondeo, `-0`).
- `src/calibration/__tests__/calibration.test.ts` — create (Scenarios 3–4 sobre `node:sqlite` con fixtures; claves exactas de `CalibrationView`).
- `src/calibration/components/{CalibrationScreen,OverconfidenceIndicator}.tsx` — create.
- `app/(tabs)/calibracion.tsx` — modify; renderiza `CalibrationScreen`.
- `src/components/PlaceholderScreen.tsx` — delete; `src/i18n/locales/{es,en}.ts` — quitar `placeholder.*`, añadir `calibration.*`.
- `src/__tests__/navigation.test.tsx` — modify: los tests de locale (`it.each` de chips y el de en-US) comprueban el título del estado vacío de Calibración en ES/EN; el de tema comprueba `calibration-screen` con `colors.background` y `calibration-empty`; el de "marcador sin botón primario" pasa a "Calibración muestra su encabezado y el estado vacío". Mismo número de casos, sin relajar aserciones de pestañas.
- `src/__tests__/overconfidence-index.test.tsx` — create (`renderRouter`, Scenarios 5–7).

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes, Indicador de I_s, Do: "I_s con n"; Don't: probabilidades inventadas, gamificación) y, solo como inspiración, la tarjeta I_s de `4_blind_retrospective_audit.png`. **No** se toma: `%`, "GAP", "MODERATE BIAS", "Calibration Output Generated", anillo (D6).
- Componentes: `Card`, `Chip` (tono neutro), `@/theme` (sin hex, sin `fontWeight`, ≥ 11 px; cifra en JetBrains Mono). Estados: cargando (nada o el encabezado), error, vacío, con datos provisional / no provisional. Sin artefacto de diseño nuevo; la ilustración del estado vacío sigue abierta en `DESIGN.md`.

## Durable Documentation Impact

- `CONSTRAINTS.md`: update **antes del código** — (a) regla del escudo: añadir `CalibrationView` (D5) como lo único que muestra Calibración, solo agregados de Revisiones con `revealed_at` no nulo, nunca datos por Decisión; ampliarlo exige cambiar antes la regla; (b) en la regla de `revealed_at`, sustituir "la Calibración leerá" por la regla vigente: I_s se lee solo con `listRevealedCalibrationSamples` y se deriva al mostrarse (MUST NOT persistirlo); (c) cifras: I_s y medias en "puntos"/"N de 100", sin `%`.
- `ARCHITECTURE.md`: update — módulo `src/calibration` (dependencias: solo `@/db`; puro `overconfidence.ts`), pestaña Calibración real; inventario de datos sin cambios (sin migración).
- `docs/architecture/modules.md`: update (sección nueva `src/calibration`; quitar `PlaceholderScreen`). `docs/domain-model.md`: update (Índice de Sobreconfianza: fuente, no se persiste, Revertidas cuentan, presentación en puntos sin `%`, sin umbrales). `docs/risks-and-open-questions.md`: entrada D1–D10 en Decided. `DESIGN.md`: update mínimo de "Indicador de I_s" (barras en MVP; anillo diferido). `AGENTS.md`, `CONTEXT.md`: not needed.

## Product Rules Impact

- Motor determinista / LLM no clasifica: **n.a.** — no se ejecuta el Motor ni el LLM; sin red (test con `fetch` que falla).
- Ventana con Pre-mortem/Contención/L_max: n.a.
- Razonamiento Sellado inmutable y oculto hasta registrar: **aplica** — solo se agrega la Confianza Inicial de Revisiones **reveladas** (posterior a registrar); nada por Decisión; sin escrituras (Scenario 3, test de claves, centinelas del Scenario 5).
- Sin probabilidades inventadas: **aplica** — I_s es derivado de cifras del usuario y registros, con `n` siempre visible y "provisional" si n < 5; sin `%`, sin umbrales ni probabilidades (tests "sin %").
- Contenido fuera del dispositivo: **aplica** — todo local; errores sin registrar ni contenido.
- Señales de crisis: n.a. — no hay texto nuevo del usuario.
- i18n ES/EN: **aplica** — claves `calibration.{explainer, confidenceLabel, fulfillmentLabel, pointsOutOf100, indexLabel, indexPoints_one, indexPoints_other, direction.{over,under,none}, count_one, count_other, provisionalChip, provisionalNote, empty.{title,body}, loadError, a11y.{confidenceBar,fulfillmentBar}}` (lista final la fija el implementer; mismas claves y placeholders ES/EN). Se eliminan `placeholder.{comingSoon,body}`.

Reglas de `CONSTRAINTS.md` tocadas: escudo anti-retrospectiva (DTO cerrado nuevo); escritor único de `revealed_at` (solo se lee); SQL con `?`/sin interpolar; sin funciones de tiempo SQLite; no persistir datos derivados; nada en `app/` salvo la ruta; tokens, sin hex, coral reservado, ≥ 11 px, sin `fontWeight`; i18n en `t()`; `deleteAllData` (sin almacén nuevo); migraciones (ninguna: sigue v5); `Clock` (no se usa: el cálculo no depende del tiempo).

## Implementation Plan

1. `CONSTRAINTS.md` (a–c) y `docs/domain-model.md`.
2. `listRevealedCalibrationSamples` + tests de repositorio.
3. `overconfidence.ts`, `calibration.ts` + tests unitarios (incluido el borrado).
4. UI (`CalibrationScreen`, `OverconfidenceIndicator`), ruta, i18n, retirar `PlaceholderScreen`, actualizar `navigation.test.tsx`.
5. `renderRouter`, negativas, docs restantes, emulador y evidencia.

## Implementation Tasks

- [ ] Actualizar `CONSTRAINTS.md` y `docs/domain-model.md`.
- [ ] Repositorio + `repositories.test.ts`.
- [ ] `computeOverconfidenceIndex` + `toCalibrationView` + `loadCalibration` con tests (Scenarios 1–4, claves exactas).
- [ ] Pantalla, indicador, estado vacío, i18n ES/EN; borrar `PlaceholderScreen` y `placeholder.*`.
- [ ] `navigation.test.tsx` adaptado; `src/__tests__/overconfidence-index.test.tsx`.
- [ ] `ARCHITECTURE.md`, `modules.md`, `DESIGN.md`, `risks-and-open-questions.md`; `PROGRESS.md` (cerrar la obligación de `overconfidence-index`) y `feature_list.json` (solo esta entrada).

## Verification Plan

- Unitarios: `npx jest src/calibration src/db/__tests__/repositories.test.ts` — Scenarios 1–4 (incluye "borrar una Decisión revelada la excluye del cálculo"), pesos 1/0,5/0, redondeo coherente, `-0`, umbral 5, claves exactas.
- Integración `src/__tests__/overconfidence-index.test.tsx` (`renderRouter`, `fetch` que falla, scheduler falso, siembra con `committed_at` relativo a la hora real como `blind-review-reveal.test.tsx`): vacío; 3 reveladas (provisional) con cifras; 5 reveladas sin chip; registrada sin revelar no cuenta; revelar en `/revisar/[id]` y volver a la pestaña actualiza (Scenario 6); EN; sin `%` ni centinelas en el texto.
- `navigation.test.tsx`, `onboarding.test.tsx`, `blind-review-*.test.tsx` y guardas (`catalogs`, `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `no-db-time-defaults`) verdes sin relajar.
- Gate: `./init.sh`.
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: pestaña Calibración vacía; tras revelar una Revisión (forzar el día con `adb shell settings put global auto_time 0` + `adb shell cmd alarm set-time <ms>`, restaurar `auto_time 1`), I_s con "PROVISIONAL". Capturas en `docs/evidence/overconfidence-index/` (vacío ES, con datos ES, con datos EN). Con `font_scale` 1.3 comprobar que las barras y la cifra no se truncan. Si el esquema del emulador es de otra rama: `adb shell pm clear host.exp.exponent`. iOS no verificado.

### Negative Checks

1. Quitar `b.revealed_at IS NOT NULL` del `WHERE` del lector → fallan Scenario 3 (repositorio y `calibration.test.ts`) y el de integración "registrada sin revelar no cuenta".
2. Cambiar `partial` a `1` (o a `0`) en `FULFILLMENT_SCORE` → fallan los tests de pesos.
3. Cambiar el umbral a `n <= 5` → falla "5 revisiones sin provisional".
4. Persistir/cachear el resultado en memoria de módulo entre llamadas (`let cache`) → falla Scenario 4 (borrado) o Scenario 6.
5. Añadir `decisionIds` (o `dilemmaTexts`) a `CalibrationView` → falla el test de claves exactas.
6. Formatear la cifra con `%` → fallan los tests "sin %".
7. Mostrar `indexPoints` como `Math.round(index·100)` en vez de la resta → falla el caso de redondeo coherente (muestra donde difieren: confianzas 10, 10, 10, 11 con `met, partial, not_met, not_met` → medias 10,25 y 37,5 → "10 de 100", "38 de 100", I_s mostrado −28; `Math.round(−27,25)` daría −27).

Registrar cuántos tests fallan en cada una y comprobar el árbol idéntico tras revertir.

## Evidence To Capture

- `./init.sh` exit 0 con suites/tests; N1–N7 con número de fallos; capturas ES/EN; nota iOS sin verificar. Detalle en `docs/evidence/overconfidence-index/evidence.md`; línea de validación en `feature_list.json`; sesión breve en `PROGRESS.md`.

## Validator Checklist

- [ ] Alcance: sin historial, Brier, umbrales, dependencias, migración, escrituras ni cambios en `/revisar/[id]`.
- [ ] Solo cuentan Revisiones con `revealed_at` (Revertidas incluidas); borrar una Decisión la excluye; nada se persiste.
- [ ] Pesos 1/0,5/0, n visible, "provisional" si n < 5, estado vacío con n = 0.
- [ ] `CalibrationView` cerrado; ningún dato por Decisión ni sellado individual; sin `%`; sin justificación de mantener.
- [ ] `PlaceholderScreen` retirado sin relajar las aserciones de pestañas; guardas verdes.
- [ ] `CONSTRAINTS.md` actualizado antes del código; `renderRouter` añadido; negativas ejecutadas y revertidas; docs y evidencia; decisiones [revisión humana] (D2, D4, D5, D6) listadas en la PR.
