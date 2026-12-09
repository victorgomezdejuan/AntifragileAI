# Feature Implementation Spec: El usuario ve la Evaluación de su Dilema

## Source Feature

- `id`: evaluation-screen
- `area`: intake
- `depends_on`: [`facts-manual-form`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`] (todas `accepted`, HEAD 9f394d2)
- `status`: not_started (al planificar, 2026-12-08; issue GitHub #10, rama `feature/evaluation-screen`, worktree `../AntifragileAI-worktrees/evaluation-screen`)
- `source`: `feature_list.json` (verificación: "Test de integración: Hechos de una Ventana producen pantalla con clase Ventana y Aviso cóncavo", "Captura en ES y EN"; nota: "Sin porcentajes de confianza del sistema. El usuario no cambia la clase directamente: corrige los Hechos.")

## Goal

Al pulsar "Confirmar Hechos", el Motor Heurístico (R1–R6, compuesto en una única Evaluación) se ejecuta sobre los Hechos confirmados, el Dilema pasa a `evaluated` y el usuario llega a la pantalla de Evaluación: clase Ventana/Canica del Dilema y de cada Opción, Perfil de Asimetría por Opción con su porqué, Avisos cóncavos y Señales Heurísticas (Barbell, Via Negativa, Lindy, Skin in the Game), todo con textos de plantilla i18n en el idioma activo y un texto distinto cuando la salida es "por duda". Sin red, sin LLM, sin cifras. La clase no se cambia: se corrigen los Hechos ("Corregir Hechos" reabre el formulario y reconfirmar re-evalúa). Los Dilemas evaluados aparecen en Intake en su propia sección.

## Decisiones (sesión no interactiva: opción recomendada + motivo; también en `docs/risks-and-open-questions.md`)

- **D1 — Confirmar = evaluar, en una transacción.** `confirmFacts` acepta Dilemas `draft` **o** `evaluated`; antes de escribir construye los `HechosExtraidos` a partir de las respuestas y ejecuta `evaluate()` (puro; si lanza `EngineInputError` no escribe nada); en la misma transacción que hace `upsert` de `option_facts`, el `UPDATE` del Dilema fija `status = 'evaluated'`, `facts_confirmed_at` y `updated_at` con `WHERE id = ? AND status IN ('draft','evaluated')`. **Motivo**: el Motor es determinista y offline, así que un estado "confirmado pero sin evaluar" solo añadiría incoherencias (crash entre dos pasos); la feature dice "al confirmar los Hechos, el Dilema pasa a Evaluado". Editar Hechos de un `evaluated` lo devuelve a `draft` y reconfirmar lo evalúa: ambos pasos ocurren en la misma transacción, por eso el `draft` intermedio no es observable. Salir del formulario sin confirmar no cambia nada. Descartada: paso separado `evaluateDilemma` tras `confirmFacts` (dos transacciones, estado intermedio visible).
- **D2 — La Evaluación no se persiste; sin migración nueva.** Se recalcula con `evaluate(loadConfirmedFacts(...))` y el `ENGINE_VERSION` actual cada vez que se abre la pantalla. Lo que se sella es la copia JSON que hará `commit-canica-decision` en `decision.sealed_evaluation_json`. **Motivo**: es una función pura de datos ya guardados; una tabla extra crearía una segunda fuente de verdad y una migración compartida con features en paralelo.
- **D3 — Composición R1–R6 en el Motor.** Nuevo `src/engine/evaluate.ts`: `evaluate(hechos): Evaluation` con `{ engineVersion, reversibility, asymmetry, barbell, viaNegativa, lindy, skinInTheGame }` (las salidas íntegras de las seis reglas, mismo orden de Opciones que la entrada). Es la forma que se sellará. **No sube `ENGINE_VERSION`**: ninguna regla cambia de salida ni se añade regla; la composición solo agrupa. Si en el futuro la composición derivara datos nuevos (p. ej. una prioridad), entonces sí subiría.
- **D4 — Prioridad de presentación** (fija y testeada en una función pura `buildEvaluationView`): (1) **Clase del Dilema** (Ventana coral / Canica esmeralda) con su explicación y la nota "para cambiarla, corrige los Hechos"; (2) **Avisos** cóncavos (coral), uno por Opción cóncava en el orden de las Opciones, **antes** de cualquier Señal; (3) **una tarjeta por Opción** (propias por `position`, statu quo al final): clase de la Opción + motivos R1, Perfil de Asimetría + motivos R2, y sus Señales (ámbar) con las **firmes primero** y después las **por duda**, cada grupo en orden de regla R3 → R4 → R5 → R6. **Motivo**: el riesgo de Ruina/irreversibilidad domina a las heurísticas de mejora; las Señales por duda (Skin in the Game es casi universal) no deben tapar las firmes.
- **D5 — Texto específico con `byDoubt`.** Clase Ventana, Aviso cóncavo y cada Señal tienen dos plantillas: firme (`…firm`) y por duda (`…doubt`), donde la de duda pide declarar los hechos de esa regla en vez de afirmar la conclusión (p. ej. Aviso cóncavo por duda: "No has declarado si la pérdida máxima está acotada o si hay riesgo de Ruina; mientras no lo hagas, se trata como cóncava"). La de duda es por código, no por combinación de motivos. Chip adicional `POR DUDA`/`BY DOUBT` (neutro).
- **D6 — Motivos visibles**: se muestran los códigos de motivo de R1 y R2 por Opción (claves `evaluation.reasons.reversibility.<code>` y `evaluation.reasons.asymmetry.<code>`, todas las del tipo); los motivos de R3–R6 no se listan (la plantilla de la Señal ya explica). Los mapas código → clave son `Record<Código, …>` exhaustivos para que un código nuevo rompa el typecheck. El "~90/10" de Barbell y la pregunta "¿qué puedes quitar primero?" son plantilla i18n (CONSTRAINTS).
- **D7 — Intake lista los evaluados** en una sección propia "Evaluados" (componente nuevo `EvaluatedList`, debajo de `DraftList`, sin tocar `DraftList` para no chocar con `dilemma-discard`): fila con texto (2 líneas), chip `EVALUADO` (neutro) y chip de clase (`VENTANA` coral / `CANICA` esmeralda); pulsar → `/evaluacion/<id>`. Orden `updated_at` desc. Sección oculta si no hay ninguno.
- **D8 — Ruta y navegación**: `app/evaluacion/[id].tsx` (solo id numérico) dentro de `Stack.Protected`, título `evaluation.title`. Tras confirmar, `FactsForm` deja la pila como Intake → Evaluación (`router.dismissTo('/')` y `router.push({ pathname: '/evaluacion/[id]', … })`), porque el editor de un Dilema `evaluated` ya no está disponible. "Corregir Hechos" (`GhostButton`) → `/hechos/<id>`; la pantalla recarga con `useFocusEffect`.
- **D9 — Fuera de alcance, registrado**: editar el **texto u Opciones** de un Dilema `evaluated` (el editor sigue siendo solo `draft`; queda como obligación en `PROGRESS.md`, el dominio ya lo describe); ocultar el statu quo; Borradores heredados con `facts_confirmed_at` y `status = 'draft'` (solo datos de desarrollo) se evalúan al reconfirmar.
- **D10 — `option_facts` sin trigger en INSERT**: no se añade migración. El único escritor sigue siendo `confirmFacts`, que comprueba el estado con el `UPDATE … WHERE status IN ('draft','evaluated')` **antes** del `upsert` y dentro de la misma transacción (si no cambia ninguna fila, lanza y no escribe). Negativa N2 lo guarda.
- **D11 — Términos EN**: Ventana → "Window", Canica → "Marble" (mockups Stitch), Aviso → "Warning", Señal → "Signal"; perfiles convex/linear/concave.
- **D12 — "Descartar Dilema" en la Evaluación (añadido tras el merge de `dilemma-discard`, 2026-12-09).** `EvaluationScreen` ofrece una tarjeta "Descartar Dilema" (`GhostButton`, no coral, como en `dilemma-discard`) con `Alert` Cancelar/Descartar; título y botones reutilizan `intake.discard.*` y el cuerpo es `evaluation.discardBody` (no menciona Borradores). Confirmar llama a `discardDilemma` y vuelve a Intake con `router.dismissTo('/')`; `DilemmaNotDiscardableError` -> "no disponible". **Motivo**: integración con `dilemma-discard` — al confirmar Hechos el Dilema pasa a `evaluated` y el único punto de descarte estaba en el editor de Borradores, así que un Dilema evaluado no se podía descartar ni borrar desde la UI, contra el comportamiento aceptado de `dilemma-discard` ("un Dilema en Borrador o Evaluado puede descartarse y después borrarse"). Tests: `src/__tests__/dilemma-discard.test.tsx` (describe "descartar un Dilema Evaluado desde su Evaluación").

## Non-Goals

- Comprometer (`commit-canica-decision`), gate Ventana (`commit-ventana-gate`), estructura Barbell (`decision-barbell-structure`), sellado JSON.
- Explicaciones redactadas por LLM (`llm-explanations`), proxy, prefill, detección de crisis.
- Descartar/borrar Dilemas (`dilemma-discard`), editar texto/Opciones de un evaluado, ocultar el statu quo, mini-curva SVG de asimetría, cambios en reglas R1–R6 o `ENGINE_VERSION`, migraciones.

## Job Story

Cuando he confirmado los hechos de mi Dilema,
quiero ver qué tipo de decisión es, el perfil de riesgo de cada Opción y las heurísticas que aplican, con su porqué,
para decidir con criterio y saber qué hecho corregir si algo no encaja.

## Acceptance Scenarios

1. **Ventana con Aviso cóncavo (integración de la verificación)**: Given un Borrador "¿Dejo mi empleo?" con la Opción "Emprender" + statu quo. When responde en `/hechos/<id>` para "Emprender" `reversibility = no`, `ruinRisk = no`, `lMaxBoundedness = unbounded`, … y pulsa "Confirmar Hechos". Then aterriza en `/evaluacion/<id>` con chip `VENTANA` y su explicación firme, un Aviso cóncavo firme para "Emprender" antes de las tarjetas, la tarjeta de "Emprender" con `VENTANA`, `CÓNCAVO` y sus motivos; `dilemma.status = 'evaluated'`; atrás vuelve a Intake, que lista el Dilema en "Evaluados" con `VENTANA`.
2. **Canica sin Avisos**: Given todas las Opciones con `yes`/`low`/`ruinRisk no`/`bounded`/`open` y R3–R6 declarados `false`. Then chip `CANICA`, perfiles `CONVEXO`, ninguna sección de Avisos ni Señales.
3. **Por duda**: Given un Aviso cóncavo, una Ventana y Señales con "No lo sé". Then se usan las plantillas `…doubt` y el chip `POR DUDA`; las Señales firmes de una Opción aparecen antes que sus Señales por duda.
4. **Corregir Hechos**: Given un Dilema `evaluated` Ventana. When pulsa "Corregir Hechos", cambia los hechos a los de Canica y confirma. Then la Evaluación muestra `CANICA` sin Avisos, sigue `evaluated`, `facts_confirmed_at` nuevo; si sale del formulario sin confirmar ("Salir"), nada cambia.
5. **No disponible**: `/evaluacion/abc`, id inexistente, Dilema `draft`, `committed` o `discarded` → estado "no disponible" con "Volver"; `confirmFacts` sobre `committed`/`discarded` lanza `DraftNotEditableError` y no escribe `option_facts`.
6. **Sin cifras ni probabilidades**: ningún texto de la pantalla (fuera del contenido del usuario) contiene `%`; el Motor sigue sin emitir cifras.
7. **Gate y bilingüe**: sin aviso aceptado `/evaluacion/1` redirige a `/onboarding`; en EN todos los textos salen en inglés (WINDOW, CONCAVE…) y el texto del Dilema y de las Opciones no se traduce.
8. **Offline y privacidad**: el flujo no llama a `fetch`; ningún contenido en `console.*`, AsyncStorage, parámetros de ruta ni errores.

## Repository Research

### Files Inspected

- `PROGRESS.md` (obligaciones de `evaluation-screen`), `AGENTS.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `docs/architecture/modules.md` (Intake).
- `src/engine/{index,facts,validation,reversibility,asymmetry,barbell,viaNegativa,lindy,skinInTheGame,version}.ts`, `src/engine/__tests__/purity.test.ts` (recorre todo `src/engine/` salvo `__tests__`).
- `src/intake/{facts,drafts,errors,index}.ts`, `src/intake/components/{FactsForm,DraftList,DilemmaDraftEditor}.tsx`, `src/components/ui/{index,Chip}.tsx` (tonos `convex`/`heuristic`/`ruin`/`neutral`).
- `src/db/{dilemmaRepository,migrations}.ts`, `src/db/__tests__/repositories.test.ts` (lista de la API y test de `markFactsConfirmed`).
- `app/_layout.tsx`, `app/(tabs)/index.tsx`, `app/hechos/[id].tsx`, `app/dilema/[id].tsx`; `src/__tests__/facts-form.test.tsx`, `src/intake/__tests__/facts.test.ts`; mockups `1_decision_intake.png`, `2_convexity_debiasing_lab.png`; `expo-router` 58.0.30 (tiene `dismissTo`).

### Existing Patterns To Follow

- Servicio sin React en `src/intake/` (recibe `db`/`Clock`, `withTransaction`, errores con código e id), componente en `src/intake/components/`, ruta fina con `parseId` en `app/`.
- Carga con `useEffect`/`useFocusEffect` + flag `active`, sin registrar errores; estados `loading`/`unavailable` con `Card` + `PrimaryButton`.
- Tests de flujo con `renderRouter`, `await` en `renderRouter`/`fireEvent`, `fetch` mockeado que falla, `resetDatabaseForTests`, `saveDisclaimerAcceptance(0)` (`src/__tests__/facts-form.test.tsx`).

### Current Gaps

- No existe composición de reglas, ni ruta/servicio de Evaluación, ni listado de evaluados. `loadFactsForm`/`confirmFacts`/`markFactsConfirmed` solo aceptan `draft`. No hay claves i18n de códigos del Motor.

## Technical Approach

1. **Motor** (`src/engine/evaluate.ts`, exportado en `index.ts`): tipo `Evaluation` y `evaluate(hechos)` que llama a las seis `classify*` (cada una valida). Sin imports fuera de `src/engine/`.
2. **Repositorio**: renombrar `markFactsConfirmed` → `markEvaluated(id)`: `UPDATE dilemma SET status = 'evaluated', facts_confirmed_at = ?, updated_at = ? WHERE id = ? AND status IN ('draft','evaluated')` (Clock, parámetros `?`). Para listar evaluados se reutiliza `listByStatus('evaluated')`.
3. **`src/intake/facts.ts`**: `loadFactsForm` acepta `draft | evaluated`; `confirmFacts` valida, construye `HechosExtraidos` desde `toNewOptionFacts` → `toOptionFacts` y ejecuta `evaluate()` antes de la transacción; dentro: `markEvaluated` (si `false` → `DraftNotEditableError`), comprobación de Opciones actuales y `upsert`. Doc-comments actualizados.
4. **`src/intake/evaluation.ts`** (nuevo, sin React): `loadEvaluation(db, id)` → `{ dilemma, options (orden de formulario), evaluation, view }` o `null` si no existe, no es `evaluated` o `loadConfirmedFacts` devuelve `null`; `buildEvaluationView(evaluation, options)` pura (D4: `dilemmaClass`, `dilemmaByDoubt`, `warnings[]`, `options[]` con `class`, `classByDoubt`, `reversibilityReasons`, `profile`, `profileByDoubt`, `asymmetryReasons`, `signals[]` ordenadas firmes→duda y R3→R6); `listEvaluated(db)` → `{ id, text, dilemmaClass, updatedAt }[]`.
5. **UI**: `src/intake/components/EvaluationScreen.tsx` (ScrollView, `Card`s, `Chip`s; tonos: Ventana/cóncavo/Aviso `ruin`, Canica/convexo `convex`, Señales `heuristic`, lineal y `POR DUDA` `neutral`; footer fijo con `GhostButton` "Corregir Hechos"); `src/intake/components/EvaluatedList.tsx`; `FactsForm` navega según D8; `app/evaluacion/[id].tsx`; `Stack.Screen name="evaluacion/[id]"` en el grupo protegido; `EvaluatedList` en `app/(tabs)/index.tsx`.
6. **i18n**: un único bloque nuevo `evaluation` en `es.ts` y `en.ts` (sin tocar bloques existentes salvo lo imprescindible): `title`, `intro`, `classNote` ("La clase la calcula el Motor con tus Hechos. Para cambiarla, corrige los Hechos."), `class.{ventana,canica}.{chip,firm,doubt}` (Canica sin `doubt`), `profile.{convex,linear,concave}`, `byDoubtChip`, `warningsLabel`, `warnings.concave.{firm,doubt}` (`{{option}}` = descripción), `signalsLabel`, `signals.{barbell,via_negativa,lindy,skin_in_the_game}.{title,firm,doubt}` (Barbell con "~90/10" y Via Negativa con "¿qué puedes quitar primero?"), `reasons.reversibility.*` (11 códigos), `reasons.asymmetry.*` (9), `statusQuoChip` si no se reutiliza `intake.statusQuoChip`, `correctFacts`, `unavailable.{title,back}`, `list.{label,chip,open}` (`open` con `{{preview}}`). Sin `%` en ningún valor.

## Expected File Changes

- `src/engine/evaluate.ts` create; `src/engine/index.ts` modify; `src/engine/__tests__/evaluate.test.ts` create.
- `src/db/dilemmaRepository.ts` modify (`markEvaluated`); `src/db/__tests__/repositories.test.ts` modify (API y test del método).
- `src/intake/facts.ts`, `src/intake/index.ts` modify; `src/intake/evaluation.ts` create.
- `src/intake/__tests__/facts.test.ts` modify (estado `evaluated` tras confirmar; `evaluated` ya no se rechaza); `src/intake/__tests__/evaluation.test.ts` create.
- `src/intake/components/EvaluationScreen.tsx`, `src/intake/components/EvaluatedList.tsx` create; `src/intake/components/FactsForm.tsx` modify (navegación tras confirmar).
- `app/evaluacion/[id].tsx` create; `app/_layout.tsx`, `app/(tabs)/index.tsx` modify.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts` modify (bloque `evaluation`).
- `src/__tests__/evaluation-screen.test.tsx` create; `src/__tests__/facts-form.test.tsx` modify (escenario 1 aterriza en la Evaluación; `evaluated` ya es editable).
- Docs (ver abajo), `PROGRESS.md`, `feature_list.json` (solo esta entrada), `docs/evidence/evaluation-screen/` (capturas).

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes) y `1_decision_intake.png` ("Heuristic Classification", sin "% Conf", sin "Antifragility Ratio" numérico).
- Pantallas/estados: Evaluación (cargando, no disponible, Ventana firme/por duda, Canica, con/sin Avisos, Señales firmes/por duda), sección "Evaluados" de Intake, formulario de Hechos de un evaluado.
- Coral solo para Ventana, perfil cóncavo y Aviso cóncavo (CONSTRAINTS); ámbar para Señales; el color siempre con etiqueta. Texto ≥ 11 px, objetivos ≥ 44 pt, sin `fontWeight` con Inter/JetBrains. No se requiere artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — estado (+ Evaluación), `src/intake/` incluye `evaluation.ts`, ruta `evaluacion/[id]`, la Evaluación se recalcula (no se persiste).
- `CONSTRAINTS.md`: update — la regla "confirmar Hechos solo con `status = 'draft'`" pasa a `status IN ('draft','evaluated')` con transición a `evaluated` en el mismo `UPDATE` (`markEvaluated`) y `evaluate()` antes de escribir; nueva: la UI de Evaluación muestra códigos del Motor solo vía plantillas i18n, con plantilla distinta si `byDoubt`, y nunca `%`; nueva: la Evaluación no se persiste fuera del sellado de la Decisión.
- `AGENTS.md`: not needed (no cambia el flujo de agentes).
- `docs/architecture/modules.md`: update (Intake: `evaluation.ts`, `EvaluationScreen`, `EvaluatedList`, cambios de `confirmFacts`/`loadFactsForm`; Motor: `evaluate.ts`).
- `docs/domain-model.md`: update — ciclo del Dilema: confirmar ejecuta el Motor y pasa a `evaluated` en la misma operación; Evaluación = composición `evaluate()`; prioridad de presentación.
- `docs/risks-and-open-questions.md`: update (hecho por el planner: D1–D11 en Decided; la pregunta "Composición de R1–R6" sale de Implementation-Time).

## Product Rules Impact

- Motor determinista y puro; el LLM no clasifica: **aplica** — `evaluate.ts` puro (guarda `purity.test.ts`), la UI solo mapea códigos; sin LLM.
- Ninguna Ventana sin Pre-mortem/Contención/L_max: **aplica indirectamente** — aquí no se compromete nada; la clase se muestra para el gate futuro.
- Razonamiento Sellado inmutable: **aplica** — `confirmFacts` nunca escribe en `committed` (`markEvaluated` con `WHERE`; triggers intactos); test N2.
- Sin probabilidades inventadas: **aplica** — sin `%` ni cifras de confianza; test de ausencia de `%` en pantalla y en el bloque `evaluation`.
- Contenido solo en el dispositivo: **aplica** — test de privacidad (sin `fetch`, `console`, AsyncStorage, ruta con solo id).
- Crisis: **no aplica** (no hay detección hasta `crisis-signal-interruption`).
- i18n ES/EN: **aplica** — claves nuevas del bloque `evaluation`; guardas `catalogs`, `no-hardcoded-ui-strings`, typecheck.
- `CONSTRAINTS.md` tocadas: Clock; parámetros `?`; sin migración nueva (no editar publicadas); triggers de sellado; `ENGINE_VERSION` (no sube, D3); pureza del Motor; sin cifras en el Motor; rutas en `Stack.Protected`; privacidad; colores/tipografía de `@/theme` y coral restringido; confirmación de Hechos (regla actualizada); "No lo sé" = `null`.

## Implementation Plan

1. Motor: `evaluate.ts` + tests (claves exactas, mismo resultado que cada regla, sin dígitos salvo `optionId`/`engineVersion`, entrada no mutada, errores propagados).
2. Datos/servicios: `markEvaluated`, `confirmFacts`/`loadFactsForm`, `evaluation.ts` + tests unitarios (D1, D4, D10).
3. i18n: bloque `evaluation` ES/EN.
4. UI: `EvaluationScreen`, `EvaluatedList`, ruta, layout, navegación de `FactsForm`.
5. Tests de flujo (`evaluation-screen.test.tsx`) y ajuste de `facts-form.test.tsx`; `./init.sh`; negativas.
6. Emulador ES/EN y capturas; docs; `PROGRESS.md` y `feature_list.json`.

## Implementation Tasks

- [ ] `src/engine/evaluate.ts` + export + `evaluate.test.ts`.
- [ ] `markEvaluated` en el repositorio y su test (draft→evaluated, evaluated→evaluated, `false` en committed/discarded/inexistente, Clock).
- [ ] `confirmFacts`: Motor antes de escribir, transición en la transacción; `loadFactsForm` para `evaluated`; actualizar `facts.test.ts`.
- [ ] `evaluation.ts`: `loadEvaluation`, `buildEvaluationView`, `listEvaluated` + `evaluation.test.ts` (prioridad D4, mapeo exhaustivo de códigos a claves existentes en ES y EN, `byDoubt`).
- [ ] Bloque i18n `evaluation` en `es.ts`/`en.ts`.
- [ ] `EvaluationScreen`, `EvaluatedList`, `app/evaluacion/[id].tsx`, `_layout.tsx`, `(tabs)/index.tsx`, `FactsForm` (D8).
- [ ] `src/__tests__/evaluation-screen.test.tsx` (escenarios 1–8) y `facts-form.test.tsx` actualizado.
- [ ] Negativas N1–N8, docs, evidencia, `PROGRESS.md` (cerrar las obligaciones cubiertas y añadir D9 como pendiente), `feature_list.json`.

## Verification Plan

- Gate: `./init.sh` (check de `feature_list.json` + `npm run typecheck` + `npm run lint` + `npm test`), todo en verde.
- Flujo (`renderRouter`): `src/__tests__/evaluation-screen.test.tsx` — escenario 1 es el test de la verificación (Hechos de Ventana → `VENTANA` + Aviso cóncavo, recorriendo Intake → editor → Hechos → Confirmar → Evaluación → atrás → "Evaluados"); además Canica, por duda (orden de Señales), Corregir Hechos, no disponible, gate, EN, sin `%`, privacidad/offline.
- Unidad: `evaluate.test.ts`, `evaluation.test.ts`, `facts.test.ts`, `repositories.test.ts`.
- Dispositivo: emulador Android compartido + Expo Go, Metro `npx expo start --port 8082` (si hace falta `adb reverse tcp:8082 tcp:8082` y abrir `exp://127.0.0.1:8082`); **no borrar datos ni desinstalar** (otros worktrees usan el emulador): crear Dilemas propios. Recorrido: Borrador Ventana con Aviso cóncavo y una Señal por duda → Evaluación → atrás a Intake ("Evaluados") → Corregir Hechos a Canica. Capturas ES y EN (cambiar idioma en Ajustes) en `docs/evidence/evaluation-screen/` (al menos: evaluación Ventana ES, evaluación Ventana EN, evaluación Canica, Intake con "Evaluados"). Comprobar también en modo avión con el bundle ya cargado. iOS no verificado (sin macOS).

### Negative Checks

Aplicar, ejecutar, ver fallar (anotar nº de tests que fallan) y revertir; el árbol debe quedar idéntico:

1. `buildEvaluationView` devuelve `warnings: []` → falla el test de integración de la verificación (escenario 1) y el de prioridad.
2. `markEvaluated` con `WHERE id = ?` (sin filtro de estado) → fallan los tests de `committed`/`discarded` (repositorio y `confirmFacts`; la fila de `option_facts` no debe tocarse).
3. Usar siempre la plantilla `…firm` aunque `byDoubt` → falla el escenario 3.
4. Colocar las Señales antes de los Avisos (o las por duda antes de las firmes) → falla el test de prioridad de `evaluation.test.ts`.
5. `evaluate()` omite `skinInTheGame` → falla `evaluate.test.ts` (claves exactas).
6. Borrar una clave de `reasons.asymmetry` en `en.ts` → fallan `catalogs.test.ts`/typecheck y el test de mapeo exhaustivo.
7. Añadir "(85%)" a `evaluation.class.ventana.firm` → falla el test de ausencia de `%`.
8. Mover `evaluacion/[id]` fuera de `Stack.Protected` → falla el test de gate del escenario 7.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultado de N1–N8, capturas ES/EN, notas del recorrido en emulador (incluido modo avión). Al aceptar, `docs/evidence/evaluation-screen/evidence.md`.

## Validator Checklist

- [ ] Alcance: sin compromiso, sin LLM, sin migración, sin cambios en R1–R6 ni `ENGINE_VERSION`; edición de texto de evaluados no añadida.
- [ ] Escenarios 1–8 cubiertos por tests; escenario 1 recorre la UI real con `renderRouter`.
- [ ] D1: confirmar y evaluar en una transacción; `committed`/`discarded` rechazados sin escribir.
- [ ] D4/D5: prioridad y textos por duda testeados; sin `%`; coral solo donde toca.
- [ ] Negativas N1–N8 ejecutadas y revertidas; guardas sin relajar.
- [ ] Capturas ES/EN en `docs/evidence/evaluation-screen/`; docs durables actualizadas; `PROGRESS.md` y `feature_list.json` correctos (solo esta entrada).

## Riesgos

- Ruido por duda: con R6 casi universal, la tarjeta puede llevar 3–4 Señales por duda; mitigado por D4/D5 (firmes primero, texto que pide el hecho). Validar con usuarios.
- Recalcular con el `ENGINE_VERSION` actual (D2) puede cambiar la Evaluación de un `evaluated` tras actualizar la app; aceptable porque aún no está sellada.
- Ficheros compartidos con features en paralelo (`es.ts`/`en.ts`, `app/_layout.tsx`, `app/(tabs)/index.tsx`, `PROGRESS.md`, `feature_list.json`): cambios acotados a bloques nuevos para facilitar el merge.
- `router.dismissTo` + `push` debe dejar Intake debajo de la Evaluación también cuando se entra desde "Corregir Hechos"; lo comprueba el test de flujo.
