# Feature Implementation Spec: El usuario rellena y confirma los Hechos Extraídos en un formulario

## Source Feature

- `id`: facts-manual-form
- `area`: intake
- `depends_on`: [`dilemma-draft-capture`, `engine-reversibility-rule`] (ambas `accepted`, HEAD b32956e)
- `status`: not_started (al planificar, 2026-12-02; issue GitHub #8, rama `feature/facts-manual-form`)
- `source`: `feature_list.json` (verificación: "Test de componente: no se puede confirmar con campos obligatorios vacíos", "Prueba manual en modo avión"; nota: "Es también la ruta offline y el destino del prefill del LLM. Editar Hechos devuelve el Dilema a Borrador.")

## Goal

Desde un Borrador guardado el usuario abre el formulario estructurado de Hechos Extraídos, responde por cada Opción (incluido el statu quo) las preguntas que lee el Motor Heurístico (R1–R6) y pulsa "Confirmar Hechos". Las respuestas se guardan en `antifragile.db` ligadas a la Opción y el Dilema queda con los Hechos confirmados, listos para que `evaluation-screen` ejecute el Motor. Todo funciona sin conexión: no hay red, ni LLM, ni proxy. El formulario es también el destino futuro del prefill (`llm-facts-prefill`).

## Decisiones (sesión no interactiva: se toma la opción recomendada y se registra el motivo)

- **D1 — Q8, identidad de las Opciones**: `saveDraft` deja de borrar y re-insertar: **actualiza en sitio** las Opciones propias que ya existían (mismo id; `description` y `position` nuevas), borra las quitadas e inserta las nuevas. Los Hechos se guardan por `option_id` con `ON DELETE CASCADE`: quitar una Opción borra sus Hechos; renombrarla los conserva. **Motivo**: es la única opción con identidad estable sin heurísticas frágiles (ligar por `position`/texto se rompe al quitar o renombrar) y sin perder trabajo del usuario (invalidar = borrar todo al editar). Descartadas: A (ligar por posición/contenido) y C (borrar los Hechos en cada edición).
- **D2 — Editar el Borrador invalida la confirmación, no las respuestas**: todo `saveDraft` correcto pone `dilemma.facts_confirmed_at = NULL` en el mismo `UPDATE` de `updateDraftContent`. Las respuestas se conservan para prerrellenar el formulario; el usuario debe revisarlas y volver a confirmar. **Motivo**: unos Hechos confirmados para otro texto u otras Opciones no son "confirmados" (el Motor exige `confirmedByUser`); coherente con "editar devuelve a Borrador".
- **D3 — El Dilema sigue en `draft` tras confirmar**: esta feature no cambia `dilemma.status`; la transición `draft → evaluated` ("tras confirmar Hechos y ejecutar el Motor") es de `evaluation-screen`, que también extenderá la edición de Hechos a Dilemas `evaluated` (devolviéndolos a `draft`). Aquí solo se editan Hechos de Dilemas `draft` (`WHERE status = 'draft'`).
- **D4 — "Campo obligatorio" = pregunta sin responder; "No lo sé" es una respuesta explícita**: cada pregunta que lee el Motor ofrece sus valores más un chip "No lo sé" (→ `null` para el Motor). No se puede confirmar con una pregunta aplicable sin responder. Textos libres (L_max, Upside) y ámbitos de Ruina son opcionales. **Motivo**: es la mitigación de la obligación de `PROGRESS.md` sobre Señales/Avisos por duda (Barbell, Via Negativa, Lindy, Skin in the Game casi universal, cóncavo): el formulario pide explícitamente cada hecho que evita una salida `byDoubt` y la duda deja de ser un olvido para ser una elección consciente, sin relajar el Motor (CONSTRAINTS: "MUST NOT sustituir `null` por un valor por defecto").
- **D5 — Preguntas condicionales** (aparecen solo cuando pueden cambiar la salida del Motor; si no aplican se guardan `null`):
  - `reversalCost` solo si `reversibility` ∈ {`yes`, `partial`} (R1: con `no` no aplica; con `null` ya es Ventana por duda).
  - `lMax.magnitude` si `lMax.boundedness` ∈ {`bounded`, No lo sé} (R3: una magnitud `low` excluye Barbell aunque la acotación sea `null`).
  - `subtractiveAlternativeExists` si `addsComplexity` ∈ {`true`, No lo sé} (R4: `false` ya la excluye).
  - `longStandingAlternativeExists` si `reliesOnUntestedNovelty` ∈ {`true`, No lo sé} (R5, igual).
  - `ruinDomains` (multi, opcional) solo si `ruinRisk = true` (informativo).
  - Siempre: `reversibility`, `ruinRisk`, `lMax.boundedness`, `upside.shape`, `addsComplexity`, `reliesOnUntestedNovelty`, `affectsOthers`, `reliesOnAdviceWithoutSkin` (R6: solo `false`/`false` evita la Señal, así que ambas se piden siempre).
- **D6 — Mínimo de Opciones** (pendiente de Q5 de `dilemma-draft-capture`): para confirmar hace falta ≥ 1 Opción propia + statu quo. Con 0 propias el formulario muestra un aviso y un botón para volver al editor; el servicio lanza `FactsValidationError('options_required')`.
- **D7 — Persistencia**: migración **v2** (nueva, contigua): tabla `option_facts` (una fila por Opción, `option_id` PK/FK `ON DELETE CASCADE`, columnas nullable con CHECK; `NULL` = No lo sé o no aplica; booleanos `0/1`; `ruin_domains_json` TEXT; `l_max_text`/`upside_text` TEXT NOT NULL; `updated_at` INTEGER del Clock) + `ALTER TABLE dilemma ADD COLUMN facts_confirmed_at INTEGER` + trigger `option_facts_sealed` (`BEFORE UPDATE`/`BEFORE DELETE` si el Dilema de la Opción está `committed`, `RAISE(ABORT, 'sealed_reasoning_immutable')`), igual que `option_sealed`. Las filas solo se escriben al confirmar (siempre completas); una Opción sin fila = sin responder.
- **D8 — Un solo botón "Confirmar Hechos"** (sin guardado parcial). Salir con respuestas sin confirmar pide confirmación (`usePreventRemove` + `Alert`, reutiliza `intake.leave.*`). El botón está siempre habilitado salvo mientras guarda: pulsarlo con preguntas sin responder no escribe nada, muestra un error resumen accesible y marca cada pregunta pendiente (un botón deshabilitado no explica por qué).
- **D9 — Entrada y ruta**: `app/hechos/[id].tsx` (`/hechos/<id>`, solo id numérico) dentro de `Stack.Protected`. Se entra desde el editor de un Borrador existente (sección "Hechos": estado "Pendientes"/"Confirmados" y botón "Completar Hechos"/"Revisar Hechos", deshabilitado con explicación si hay cambios sin guardar). Tras confirmar, `router.back()` al editor, que refresca el estado con `useFocusEffect`. En Intake, chip neutro `HECHOS CONFIRMADOS` en los Borradores confirmados. Se usa `app/hechos/[id].tsx` y no `app/dilema/[id]/hechos.tsx` para no convivir con `app/dilema/[id].tsx` (fichero y carpeta homónimos).
- **D10 — Statu quo**: se pregunta como cualquier Opción (el Motor lo evalúa); sigue sin poder ocultarse (fuera de alcance). `candidateAssumptions = []` (los Supuestos llegan con el prefill o con el compromiso).

## Non-Goals

- Ejecutar el Motor, mostrar la Evaluación o pasar a `evaluated` (`evaluation-screen`); textos `byDoubt` de la Evaluación.
- LLM, proxy, prefill o prompt de extracción (`llm-proxy-extraction`, `llm-facts-prefill`; la obligación de pedir los hechos "por duda" en el prompt sigue abierta para ellas). Detección de crisis.
- Supuestos candidatos, ocultar el statu quo, descartar Dilemas, guardado parcial de Hechos, cambios en `src/engine/` o `ENGINE_VERSION`.

## Job Story

Cuando ya he escrito mi Dilema y sus Opciones, aunque no tenga conexión,
quiero responder de forma guiada las preguntas que importan de cada Opción y confirmarlas,
para que la evaluación se base en hechos que he declarado yo y no en suposiciones.

## Acceptance Scenarios

1. **Confirmar**: Given un Borrador con 1 Opción propia + statu quo. When abre "Completar Hechos", responde todas las preguntas aplicables de ambas Opciones (algunas con "No lo sé") y pulsa "Confirmar Hechos". Then vuelve al editor con "Hechos confirmados"; en la base hay 2 filas `option_facts`, `facts_confirmed_at` y `updated_at` del Clock, `status = 'draft'`; `loadConfirmedFacts` devuelve `HechosExtraidos` con `confirmedByUser: true` y "No lo sé" como `null`, aceptados sin error por las 6 reglas del Motor.
2. **Obligatorios vacíos (test de componente de la verificación)**: Given el formulario sin responder. When pulsa "Confirmar Hechos". Then ve el error resumen (`accessibilityLiveRegion="polite"`) y cada pregunta pendiente marcada; 0 filas en `option_facts` y `facts_confirmed_at` NULL. Responder todo salvo una pregunta sigue bloqueando; al responder la última, confirma.
3. **Condicionales**: `reversibility = no` oculta el coste; `boundedness = unbounded` oculta la magnitud; `addsComplexity = false` oculta la alternativa sustractiva; `reliesOnUntestedNovelty = false` oculta la práctica longeva; `ruinRisk = true` muestra los ámbitos. Una pregunta oculta no bloquea y se guarda `null`.
4. **Reabrir**: Given Hechos confirmados. When vuelve a abrir el formulario. Then ve todas las respuestas (incluido "No lo sé"); cambiar una y confirmar la actualiza.
5. **Q8, renombrar conserva**: Given Hechos confirmados. When en el editor renombra la Opción 1 y guarda. Then la Opción conserva id y sus Hechos; `facts_confirmed_at` vuelve a NULL; el formulario aparece prerrellenado y exige confirmar de nuevo.
6. **Q8, quitar y añadir**: When quita la Opción 1 y añade otra. Then los Hechos de la quitada desaparecen (cascada), la nueva aparece sin responder y bloquea la confirmación hasta responderla.
7. **Sin Opciones propias**: Given un Borrador con 0 propias. Then el formulario muestra el aviso y "Volver al Borrador"; no se puede confirmar.
8. **No editable**: Given un Dilema `discarded` o `committed` (sembrado). When abre `/hechos/<id>` o llama a `confirmFacts`. Then estado "no disponible" / `DraftNotEditableError`, sin cambios.
9. **Salir sin confirmar**: con respuestas sin confirmar, atrás → "¿Salir sin guardar?"; "Salir" no escribe nada.
10. **Gate y bilingüe**: sin aviso aceptado `/hechos/1` redirige a `/onboarding`; en EN todos los textos del formulario salen en inglés y las descripciones de las Opciones no se traducen.
11. **Sin red**: en todo el flujo no se llama a `fetch` y ningún contenido aparece en `console.*` ni en errores.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONTEXT.md` (vía AGENTS), `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md`, `docs/domain-model.md` (Hechos, R1–R6, estados, casos límite "sin conexión"/"sin Opciones"), `docs/risks-and-open-questions.md` (Q8, riesgos por duda), `docs/architecture/modules.md` (sección intake), `docs/specs/dilemma-draft-capture.md`.
- `node scripts/features.mjs show` de esta feature, `evaluation-screen`, `llm-facts-prefill`, `llm-proxy-extraction`, `dilemma-discard`.
- `src/engine/facts.ts` (forma de `OptionFacts`/`HechosExtraidos`), `src/engine/validation.ts`, `src/engine/index.ts`.
- `src/db/migrations.ts` (v1: `option` con `UNIQUE (dilemma_id, position)`, `option_sealed`), `connection.ts` (`foreign_keys = ON`), `dilemmaRepository.ts`, `optionRepository.ts`, `records.ts`, `index.ts`.
- `src/intake/drafts.ts`, `errors.ts`, `index.ts`, `components/DilemmaDraftEditor.tsx`, `DraftList.tsx`, `ArchetypeChips.tsx` (radiogroup accesible); `src/components/ui/Chip.tsx`; `app/_layout.tsx`, `app/dilema/[id].tsx`.
- Tests que fijan la versión de esquema o Q8: `src/db/__tests__/migrations.test.ts` (l. 52, 68), `persistence.test.ts` (l. 30, 36), `src/__tests__/startup-database.test.tsx` (l. 45), `src/__tests__/dilemma-draft.test.tsx` (l. 152, 164), `src/intake/__tests__/drafts.test.ts` (l. 176–178 Q8; l. 234–250 `listDrafts` con `toEqual`).

### Existing Patterns To Follow

- Servicio sin React `(db, clock, …)` + `withTransaction` + errores con código e id, sin contenido; componentes en `src/intake/components/`; ruta fina en `app/`; `getDatabase()` + `systemClock` en UI.
- Radios con `accessibilityRole="radiogroup"/"radio"`, `accessibilityState.checked`, punto de selección (forma, no solo color), 44 pt (`ArchetypeChips`, `LanguageSelector`).
- Tests de flujo: `renderRouter('./app', { initialUrl })`, `saveDisclaimerAcceptance(0)`, `resetDatabaseForTests()`, `createDraft` para sembrar; spies restaurados uno a uno (no `jest.restoreAllMocks`).

### Current Gaps

- Sin almacenamiento de Hechos ni columna de confirmación; `saveDraft` reemplaza ids (Q8); el editor solo maneja strings de Opción (sin id).

## Technical Approach

1. **Migración v2** en `src/db/migrations.ts` (D7), añadida a `MIGRATIONS` sin tocar `V1`. Sin defaults de tiempo.
2. **Repositorios**: `src/db/optionFactsRepository.ts` (`upsert(optionId, row)` con `INSERT … ON CONFLICT(option_id) DO UPDATE`, `listByDilemma(dilemmaId)` vía `JOIN option`); `dilemmaRepository.updateDraftContent` añade `facts_confirmed_at = NULL`; nuevo `dilemmaRepository.markFactsConfirmed(id): boolean` (`UPDATE dilemma SET facts_confirmed_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'`); `DilemmaRecord.factsConfirmedAt: number | null`; `optionRepository.updateUserOption(id, { description, position })` y `deleteUserOptionsExcept(dilemmaId, keepIds)`. SQL siempre con `?`.
3. **`saveDraft` en sitio (D1)**: `DraftInput.options: readonly (string | { id: number; description: string })[]` (string = Opción nueva; compatible con los tests existentes). En la transacción: `updateDraftContent` → borrar propias cuyo id no se conserva → mover las conservadas a posiciones temporales negativas (`-(i+1)`) y luego a la definitiva (evita choques con `UNIQUE (dilemma_id, position)`) → insertar nuevas. Ids ajenos al Dilema, del statu quo o repetidos → `DraftValidationError('unknown_option')` sin escribir. `normalizeDraftInput` conserva el id al recortar y descarta las vacías (vaciar una fila = quitarla). El editor guarda `optionId` en cada `OptionField`.
4. **Servicio `src/intake/facts.ts`** (sin React, importa tipos de `@/engine`):
   - Tipos: `FactAnswer<T> = T | 'unknown'`; `OptionFactsAnswers` con cada campo opcional (`undefined` = sin responder), `lMaxText`/`upsideText` string, `ruinDomains`. `FACTS_LIMITS = { textMax: 200 }`.
   - Puras: `applicableFields(answers)` (D5), `missingAnswers(answers): FactField[]`, `validateFactsInput(options, answersByOptionId): FactsValidationCode | null` (`options_required | answer_required | option_mismatch | invalid_answer | text_too_long`).
   - `loadFactsForm(db, dilemmaId)` → `{ dilemma, options: { option, answers }[] (propias por position, statu quo al final), confirmedAt } | null` (null si no existe o no es `draft`); filas existentes → respuestas (`NULL` aplicable → `'unknown'`).
   - `confirmFacts(db, clock, dilemmaId, answersByOptionId)`: valida antes; en `withTransaction`: `markFactsConfirmed` (si `false` → `DraftNotEditableError`), comprueba que las claves coinciden con las Opciones actuales (si no, `option_mismatch`), `upsert` de cada Opción con `null` en lo no aplicable.
   - `loadConfirmedFacts(db, dilemmaId): HechosExtraidos | null` (null si `facts_confirmed_at` es NULL): `'unknown'`→`null`, `confirmedByUser: true`, `candidateAssumptions: []`. Es el contrato para `evaluation-screen`.
   - `listDrafts` añade `factsConfirmed: boolean`. Errores en `src/intake/errors.ts`: `FactsValidationError(code, optionId?)`.
5. **UI**: `src/intake/components/FactsForm.tsx` (carga, estados loading/unavailable/needsOptions; intro + nota "No lo sé se trata con prudencia"; una `Card` por Opción con su descripción (contenido del usuario, sin `t()`) y chip `STATU QUO` si aplica; preguntas en orden R1→R6; errores por pregunta; footer fijo con progreso "{{answered}}/{{total}} respuestas", error resumen y `PrimaryButton` "Confirmar Hechos"; `usePreventRemove`), `FactQuestion.tsx` (etiqueta, ayuda, radiogroup de chips con "No lo sé"; variante multi para ámbitos), `TextField` para textos con `maxLength`. Editor: sección "Hechos" (D9). `DraftList`: chip.
6. **Ruta** `app/hechos/[id].tsx` (fina, mismo `parseId` que `dilema/[id]`) + `<Stack.Screen name="hechos/[id]" options={{ title: t('facts.title') }} />` dentro de `Stack.Protected`.

## Expected File Changes

- `src/db/migrations.ts` (v2), `src/db/optionFactsRepository.ts` (crear), `dilemmaRepository.ts`, `optionRepository.ts`, `records.ts`, `index.ts` — modificar.
- `src/intake/facts.ts` (crear), `drafts.ts`, `errors.ts`, `index.ts` — modificar; `src/intake/components/{FactsForm,FactQuestion}.tsx` (crear), `DilemmaDraftEditor.tsx`, `DraftList.tsx` — modificar.
- `app/hechos/[id].tsx` (crear), `app/_layout.tsx` — modificar.
- `src/i18n/locales/es.ts`, `en.ts` — claves `facts.*` e `intake.facts*`.
- Tests: `src/intake/__tests__/facts.test.ts` (crear), `src/__tests__/facts-form.test.tsx` (crear), `src/db/__tests__/repositories.test.ts`, `migrations.test.ts`, `sealed-immutability.test.ts` (ampliar). Ajustes explícitos (no relajaciones): versión de esquema 1→2 en `migrations.test.ts`, `persistence.test.ts`, `startup-database.test.tsx`, `dilemma-draft.test.tsx` (`'[db] schema v2 -> v2'`); en `drafts.test.ts` la aserción Q8 se invierte (ids conservados) y `listDrafts` incluye `factsConfirmed`.
- Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (Q8 ya marcada como decidida al planificar), `PROGRESS.md`, `feature_list.json`, `docs/evidence/facts-manual-form/`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes), `1_decision_intake.png` ("añadir formulario de Hechos Extraídos editable"). Sin "% Conf", sin probabilidades.
- Chips de respuesta: píldora neutra, seleccionada con borde `primary` + punto (forma, no solo color); "No lo sé" igual que el resto (sin coral ni ámbar: el formulario no es una Señal). Errores con `colors.error`. Chips `STATU QUO`/`HECHOS CONFIRMADOS` tono `neutral`. Progreso en `labelMd` mono.
- Estados: cargando, no disponible, sin Opciones propias, vacío, parcialmente respondido con errores, confirmando, reabierto con respuestas, condicionales visibles/ocultas, diálogo de salida; editor con "Pendientes"/"Confirmados"/"Guarda primero". `font_scale` 1.3 sin truncados (ES más largo). Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: actualizar — esquema v2 (`option_facts`, `facts_confirmed_at`), `src/intake/facts.ts`, ruta `hechos/[id]`; estado de la cabecera.
- `docs/architecture/modules.md`: actualizar sección intake/db (Q8 en sitio, API de facts).
- `CONSTRAINTS.md`: actualizar — MUST escribir Hechos solo con `status = 'draft'` en el `WHERE` de `markFactsConfirmed` y en la misma transacción que las filas; MUST anular `facts_confirmed_at` en todo `updateDraftContent`; MUST NOT borrar y re-insertar Opciones de un Dilema con Hechos (identidad estable por id); MUST mapear "No lo sé" a `null`, nunca a un valor.
- `AGENTS.md`: no necesario (flujo de trabajo sin cambios).
- `docs/domain-model.md`: actualizar — entidad Hechos (persistencia por Opción, confirmación anulada al editar, preguntas condicionales); casos límite "sin conexión".
- `docs/risks-and-open-questions.md`: Q8 y mitigación por duda ya registradas como decididas por el planner; el implementer solo ajusta si cambia algo.

## Product Rules Impact

- Motor determinista; el LLM solo extrae: **aplica** — no se toca `src/engine/`; el formulario no clasifica ni muestra clases; "No lo sé" llega como `null` (test de `loadConfirmedFacts` + negativa 4). `ENGINE_VERSION` sin cambios.
- Ventana sin Pre-mortem/Contención/L_max: n.a. (compromiso); el texto de L_max aquí es informativo.
- Razonamiento Sellado inmutable: **aplica** — trigger `option_facts_sealed` (test en `sealed-immutability.test.ts`); no se exponen escrituras sobre Dilemas `committed`.
- Sin probabilidades inventadas: **aplica** — solo el recuento de respuestas del usuario; ningún porcentaje.
- Contenido en el dispositivo: **aplica** — sin `fetch`, `console.*`, AsyncStorage ni contenido en rutas/errores (tests de privacidad y de `fetch`).
- Crisis: n.a. (`crisis-signal-interruption`; el texto ya se persiste en local desde `dilemma-draft-capture`).
- i18n: **aplica** — claves nuevas `facts.{title,intro,doubtNote,progress,confirm,confirming,confirmed,needsOptions.{body,back},missing,unavailable.*,answers.{yes,no,unknown},questions.<campo>.{label,hint,…valores}}`, `intake.facts.{section,pending,confirmed,open,review,saveFirst}`, `intake.factsConfirmedChip`, `facts.errors.<code>`, `intake.errors.unknown_option`.
- `CONSTRAINTS.md` tocadas: `Clock` (fechas), parámetros `?`, migración nueva sin editar v1, sin defaults de tiempo, triggers de sellado, rutas en `Stack.Protected`, sin contenido fuera de `antifragile.db`, edición solo en `draft`, `null` nunca por defecto en el Motor, i18n y tokens/44 pt, `await` en `renderRouter`/`fireEvent`.

## Implementation Plan

1. Migración v2 + repositorios + tests de esquema/sellado/repos; ajustar versión en tests.
2. `saveDraft` en sitio + invalidación; editor con ids; invertir aserción Q8.
3. `src/intake/facts.ts` + errores + tests unitarios (incluida compatibilidad con R1–R6).
4. Claves ES/EN; `FactQuestion`, `FactsForm`; sección en editor; chip en `DraftList`; ruta y `_layout`.
5. `src/__tests__/facts-form.test.tsx`; negativas; `./init.sh`; emulador (incluido modo avión); docs y evidencia.

## Implementation Tasks

- [ ] v2 con `option_facts`, `facts_confirmed_at`, `option_facts_sealed`; `no-db-time-defaults` verde.
- [ ] `optionFactsRepository`, `markFactsConfirmed`, `updateDraftContent` con anulación, `updateUserOption`, `deleteUserOptionsExcept`.
- [ ] `saveDraft` en sitio (posiciones temporales negativas) + `unknown_option`.
- [ ] `facts.ts` (aplicabilidad, faltantes, validar, cargar, confirmar, `loadConfirmedFacts`).
- [ ] UI, ruta, i18n; guardas de colores y literales verdes.
- [ ] Tests de flujo, negativas, emulador, docs, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `./init.sh` → exit 0 (check de la lista + typecheck + lint + todas las suites; los 599 tests previos verdes salvo los ajustes explícitos listados).
- `src/intake/__tests__/facts.test.ts` (`node:sqlite` + migraciones reales + `createFixedClock`): tabla de aplicabilidad D5; `missingAnswers` por cada campo; `confirmFacts` feliz (filas, fechas del Clock, `status` sigue `draft`); cada código de error sin escritura; `discarded`/`committed` → `DraftNotEditableError` sin cambios; reabrir con `'unknown'`; Q8: renombrar conserva id y Hechos y anula confirmación, quitar borra en cascada, añadir queda sin responder; `loadConfirmedFacts` → pasa por `classifyReversibility`, `classifyAsymmetry`, `classifyBarbell`, `classifyViaNegativa`, `classifyLindy` y `classifySkinInTheGame` sin `EngineInputError`, y "No lo sé" en R1 da Ventana por duda; `console.*` espiado sin contenido.
- `src/__tests__/facts-form.test.tsx` (`renderRouter`): **"no se puede confirmar con campos obligatorios vacíos"** (escenario 2: pulsar con todo vacío y con una sola pregunta pendiente → error visible, preguntas marcadas, `COUNT(*) FROM option_facts` = 0 y `facts_confirmed_at` NULL; tras responder la última → confirma y vuelve al editor con "Hechos confirmados"); escenarios 1, 3, 5–10; `global.fetch` sustituido por `jest.fn()` y `expect(fetch).not.toHaveBeenCalled()` en todo el flujo (cobertura automática del modo offline).
- Ampliar `repositories.test.ts`, `migrations.test.ts` (v1→v2 sobre una base v1 con datos: las filas existentes quedan con `facts_confirmed_at` NULL) y `sealed-immutability.test.ts` (`UPDATE`/`DELETE` de `option_facts` con Dilema `committed` aborta).
- **Prueba manual en modo avión** (Android emulator + Expo Go; iOS no verificable): `npx expo start --android`; con el bundle ya cargado, activar modo avión (`adb shell cmd connectivity airplane-mode enable`, comprobar `adb shell settings get global airplane_mode_on` = 1); crear Borrador con 2 Opciones → "Completar Hechos" → intentar confirmar vacío (error) → responder (incluido algún "No lo sé") → confirmar → editor "Hechos confirmados" → Intake con chip; renombrar una Opción y guardar → formulario prerrellenado y pendiente. Repetir el formulario en EN y con `font_scale` 1.3. Limitación: un arranque en frío sin red no es representativo con Expo Go (necesita Metro); la persistencia tras reinicio la cubre el test con SQLite en fichero de `dilemma-draft-capture` y aquí basta `force-stop` con red tras desactivar el modo avión. Registrar si Metro se desconecta.

### Negative Checks

1. Quitar `affectsOthers` de los obligatorios en `missingAnswers` → fallan `facts.test.ts` y el test de componente de obligatorios.
2. Quitar `facts_confirmed_at = NULL` de `updateDraftContent` → falla el escenario 5 (unidad y flujo).
3. Volver a borrar y re-insertar en `saveDraft` → fallan los tests Q8 (id y Hechos conservados).
4. Mapear `'unknown'` a `false` en `loadConfirmedFacts` → falla el test de `null`/Ventana por duda.
5. Quitar `AND status = 'draft'` de `markFactsConfirmed` → falla el test de `discarded`.
6. `console.log` de `lMaxText` en `confirmFacts` o un `fetch('https://example.com')` en `FactsForm` → fallan privacidad / `fetch` no llamado.
7. Declarar `hechos/[id]` fuera de `Stack.Protected` → falla el gate. 8. Literal `'Confirmar Hechos'` → falla `no-hardcoded-ui-strings`.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests); resultado (nº de tests que fallan) de cada negativa y árbol limpio tras revertir.
- Capturas en `docs/evidence/facts-manual-form/`: `airplane-mode-on.png`, `facts-empty-errors-es.png`, `facts-filled-es.png`, `editor-facts-confirmed-es.png`, `intake-confirmed-chip-es.png`, `facts-prefilled-after-edit-es.png`, `facts-en.png`, `facts-font-scale-1.3.png`.
- `feature_list.json` (evidencia), sesión en `PROGRESS.md` (cerrar la obligación de `facts-manual-form` y dejar la del prompt para `llm-proxy-extraction`/`llm-facts-prefill`).

## Validator Checklist

- [ ] Sin Motor ejecutado, sin `evaluated`, sin LLM/red, sin cambios en `src/engine/`.
- [ ] v1 intacta; v2 contigua; sin defaults de tiempo; trigger de sellado probado.
- [ ] Q8: ids estables, cascada al quitar, confirmación anulada al editar.
- [ ] No se confirma con preguntas aplicables sin responder; "No lo sé" → `null`; condicionales según D5.
- [ ] Escrituras solo en `draft` (cláusula `WHERE`) y en una transacción; fechas del Clock; SQL parametrizado.
- [ ] Sin contenido en logs, red, rutas ni errores; ruta protegida; ES/EN; 44 pt; tokens.
- [ ] Ajustes de tests previos limitados a los listados; negativas ejecutadas; evidencia en modo avión.
- [ ] Docs, `feature_list.json` y `PROGRESS.md` actualizados.

## Riesgos

- Formulario largo (hasta 10 preguntas × 6 Opciones): riesgo de abandono; mitigado por condicionales y por el prefill futuro. Validar en beta.
- Renombrar una Opción hasta cambiar su sentido conserva sus Hechos: mitigado por D2 (hay que reconfirmar con el formulario prerrellenado).
- `withTransaction` sin mutex: el botón se deshabilita mientras confirma.
- Modo avión con Expo Go depende de Metro: la prueba manual se hace con el bundle cargado; el arranque en frío offline queda sin verificar hasta tener una build.

## Notas de implementación (implementer, 2026-12-02)

Decisiones tomadas al implementar (sesión no interactiva; opción más cercana a la spec) y desviaciones menores:

- **Trigger de sellado partido en dos**: SQLite no permite un trigger para `UPDATE` y `DELETE` a la vez; `option_facts_sealed` se implementa como `option_facts_sealed_update` y `option_facts_sealed_delete` (mismo `RAISE(ABORT, 'sealed_reasoning_immutable')`). Borrar el Dilema comprometido entero en cascada sigue funcionando (test en `sealed-immutability.test.ts`), necesario para `delete-all-data`.
- **Botón del editor**: "Revisar Hechos" solo cuando están confirmados; "Completar Hechos" en cualquier otro caso (también si hay respuestas guardadas pero la confirmación se anuló al editar).
- **`deleteUserOptionsByDilemma` se conserva** en `optionRepository` (ya no la usa `saveDraft`; la siguen probando sus tests).
- **Negativa 4** se aplica en `toOptionFacts` de `loadConfirmedFacts` (`?? false` en `affectsOthers`, `?? 'yes'` en `reversibility`), porque "No lo sé" ya llega a esa función como `NULL` de la base. **Negativa 5** solo la detecta `repositories.test.ts`: `confirmFacts` comprueba `draft` también con `loadFactsForm` antes de la transacción (defensa en profundidad), así que el servicio no llega a `markFactsConfirmed` con un Dilema no `draft`.
- **Ajustes explícitos de tests previos** (además de los listados): `factsConfirmedAt: null` en las aserciones `toEqual` de `DilemmaRecord` (`repositories.test.ts`, `drafts.test.ts`); lista de funciones expuestas por los repositorios (+`markFactsConfirmed`, `updateUserOption`, `deleteUserOptionsExcept`); en `migrations.test.ts` las migraciones de prueba "siguiente versión" pasan de v2 a v3 y el test v1 aplica solo `MIGRATIONS.slice(0, 1)`. La aserción Q8 de `drafts.test.ts` ahora pasa `{ id, description }` y comprueba id y `created_at` conservados.
- **Prueba manual en modo avión** (emulador Android + Expo Go 58.0.6; `expo start --android` actualizó Expo Go desde 58.0.5): con el bundle cargado y `airplane_mode_on = 1` (ping a 8.8.8.8 100 % perdido) se recorrió crear Borrador → "Completar Hechos" → confirmar vacío (error) → responder (con "No lo sé" que abre la magnitud) → confirmar → editor "Hechos confirmados" → chip en Intake → renombrar y guardar → formulario prerrellenado y "Pendientes"; también en EN. Cambiar `font_scale` hace que Expo Go recargue el bundle y, sin red, falla ("Failed to download remote update", `expo-go-reload-offline-limitation.png`): limitación de Expo Go, no de la app; la captura con `font_scale` 1.3 se hizo tras desactivar el modo avión (los datos persistieron tras la recarga).
