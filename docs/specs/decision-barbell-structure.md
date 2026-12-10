# Feature Implementation Spec: El usuario estructura su Decisión como Barbell

## Source Feature

- `id`: decision-barbell-structure
- `area`: decision
- `depends_on`: commit-canica-decision (accepted). Base real: `c7328db`, que también incluye `commit-ventana-gate` y `crisis-signal-interruption` (accepted).
- `status`: not_started (al planificar)
- `source`: `feature_list.json` (verificación: "Test de componente: la sección aparece solo con Señal Barbell y es opcional")
- Issue #29, rama `feature/decision-barbell-structure`, worktree `../AntifragileAI-worktrees/decision-barbell-structure`.

## Goal

Al comprometer una Decisión (Canica o Ventana) por `/compromiso/[id]`, si la **Opción elegida** tiene **Señal Barbell** (regla 3, `evaluation.barbell.signals`, firme o por duda), el formulario muestra una sección **opcional** "Estructura Barbell" con la **Barra Barbell** 90/10 de `DESIGN.md` y dos textos libres: **parte segura** (~90) y **apuesta convexa** (~10). Si el usuario rellena ambos, se sellan en `decision.barbell_safe` / `decision.barbell_bet` (columnas y CHECK "ambas o ninguna" existentes desde v1) dentro de la misma transacción `sealDecision`. Si las deja vacías, la Decisión se compromete igual con `NULL`/`NULL`. El estado "Decisión comprometida" muestra la Barra Barbell (plantilla fija, sin el texto del usuario) cuando se selló estructura Barbell.

## Non-Goals

- Cambiar el Motor, la regla 3 ni `ENGINE_VERSION`; el Motor no emite cifras de reparto (el 90/10 es plantilla de UI).
- Barbell a nivel de cartera, sliders o porcentajes editables, importes o reparto calculado.
- Prerrelleno o sugerencias del LLM para las partes del Barbell (no se llama al proxy).
- Mostrar el Barbell en Activas (`active-decisions-list`) o en la Revisión a Ciegas (`blind-review-record`): lo decidirán esas features.
- Migración de esquema, almacén nuevo o cambios en `deleteAllData`.
- Ofrecer Barbell cuando la Opción elegida no tiene Señal (ni como opción avanzada).

## Job Story

Cuando el Motor me avisa de que la Opción que voy a elegir es un "término medio" (Señal Barbell),
quiero describir qué parte de la Decisión mantengo ultra-segura y qué apuesta pequeña con ganancia abierta hago,
para comprometer una estructura 90/10 explícita en lugar del centro moderado, sin que sea obligatorio.

## Users And Permissions

- Usuario local con aviso aceptado: único actor. La ruta `/compromiso/[id]` ya está en `Stack.Protected`. Sin cuentas ni red.

## Acceptance Scenarios

### Scenario 1: la sección aparece solo con Señal Barbell en la Opción elegida
Given un Dilema `evaluated` cuya Opción A tiene Señal Barbell firme (L_max `bounded`, magnitud `medium`, Upside `bounded`) y cuyo statu quo no la tiene
When el usuario abre `/compromiso/[id]`
Then no hay sección Barbell (sin Opción elegida); al elegir A aparece `commit-barbell` con chip `BARBELL ~90/10` (tono `heuristic`), la Barra Barbell y dos campos vacíos marcados "opcional"; al elegir el statu quo desaparece.

### Scenario 2: Señal por duda
Given la Opción A con Señal Barbell `byDoubt` (p. ej. magnitud "No lo sé")
When la elige
Then la sección aparece con el texto introductorio de duda (`commit.barbell.introDoubt`), distinto del firme.

### Scenario 3: opcional — compromiso sin Barbell
Given la sección visible y ambos campos vacíos (o solo espacios)
When el usuario completa el resto y sella (Canica: "Sellar y comprometer"; Ventana: Botón Ventana o diálogo)
Then la Decisión se crea con `barbell_safe` y `barbell_bet` `NULL` y el estado comprometido no muestra la Barra Barbell.

### Scenario 4: compromiso con Barbell (Canica y Ventana)
Given la sección visible, parte segura "Mantengo el empleo a jornada completa" y apuesta "Pruebo el proyecto 4 h por semana"
When sella
Then en una única transacción la Decisión tiene ambos textos (tras `trim`), el estado comprometido muestra la Barra Barbell (`commit-done-barbell`) y **ningún** texto del usuario (ni Barbell, ni Criterio, ni Supuestos).

### Scenario 5: Barbell incompleto o demasiado largo
Given solo una de las dos partes rellena (o una de más de 300 caracteres tras `trim`)
When intenta sellar (o abrir el diálogo alternativo de Ventana)
Then se muestra `commit.errors.barbell_incomplete` (o `barbell_safe_too_long`/`barbell_bet_too_long`) y no se escribe nada.

### Scenario 6: Señal de crisis en un texto del Barbell
Given la sección visible con texto de crisis en la parte segura o en la apuesta
When intenta sellar (Canica, Ventana o diálogo alternativo)
Then navega a `/recursos-ayuda` sin escribir (pantalla y servicio, vía `commitTextsHaveCrisisSignal`).

### Scenario 7: el servicio no se fía de la UI
Given una llamada directa a `commitCanicaDecision`/`commitVentanaDecision` con `barbell` no vacío y Opción elegida **sin** Señal Barbell en la Evaluación recalculada
When se ejecuta
Then lanza `CommitValidationError('barbell_not_signaled')` y no escribe nada.

### Scenario 8: elegir otra Opción oculta y no envía el Barbell
Given el usuario escribió partes de Barbell con A elegida y cambia al statu quo (sin Señal)
When sella
Then la entrada enviada no lleva `barbell`, la Decisión queda con `NULL`/`NULL` y el texto oculto no se escanea ni se guarda.

### Scenario 9: idioma y privacidad
Given idioma EN
Then todo el copy de la sección, la barra, sus etiquetas accesibles y los errores sale en inglés; el texto del usuario no se traduce; nada del Barbell aparece en `console.*`, AsyncStorage, ruta o red.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Barbell), `docs/domain-model.md` (Decisión con Barbell opcional; regla 3: "la Opción elegida la resuelve `decision-barbell-structure`"), `docs/build-brief.md` (paso 4 "estructura Barbell opcional"; no-objetivo cartera), `docs/risks-and-open-questions.md`.
- `DESIGN.md` (Barra Barbell "segmentada 90/10 (neutro / esmeralda)", ámbar para Barbell, chip mono `BARBELL 90/10`), `docs/design/source/stitch/2_convexity_debiasing_lab.html` (tarjeta Barbell: barra + dos tarjetas; "P(Survival)" excluido) y `3_active_decisions_dashboard.html` (solo referencia).
- `src/decision/commit.ts`, `errors.ts`, `index.ts`, `components/CommitCanicaScreen.tsx`, `components/VentanaGateFields.tsx`.
- `src/db/migrations.ts` (v1: `barbell_safe`/`barbell_bet` TEXT, `CHECK ((barbell_safe IS NULL) = (barbell_bet IS NULL))`, en el trigger `decision_sealed`), `src/db/decisionRepository.ts` (ya escribe ambos), `src/db/__tests__/repositories.test.ts` (CHECK) y `sealed-immutability.test.ts` (columnas selladas).
- `src/engine/barbell.ts` (`BarbellSignal { code, optionId, byDoubt }`), `src/intake/evaluation.ts`, `src/i18n/locales/es.ts` (`evaluation.signals.barbell`, `commit.*`), `src/components/ui/Chip.tsx` (tono `heuristic`).
- `src/__tests__/commit-canica.test.tsx`, `commit-ventana.test.tsx`, `src/decision/__tests__/commit.test.ts`, `commit-ventana.test.ts` (patrones de siembra y aserciones).

### Existing Patterns To Follow

- Lo específico de una sección va en un componente aparte (`VentanaGateFields.tsx`, D10 de `commit-ventana-gate`); `CommitCanicaScreen` conserva nombre.
- Servicio sin React: crisis → validación → `sealDecision`; errores con código; pantalla repite crisis y validación antes de sellar o abrir el diálogo (`prepare`).
- `loadCommitForm` expone a la UI solo lo necesario derivado de los Hechos/Evaluación (`lMaxByOption`).
- Flujos con `renderRouter` + base `node:sqlite`, `fetch` simulado offline, aserciones de `allText()`/`allInputValues()` para el escudo.

### Current Gaps

- `sealDecision` escribe `barbellSafe: null, barbellBet: null` fijos; `CommitInput` no tiene campo Barbell; no hay componente de Barra Barbell.
- El CHECK de la tabla no impide `''`: el servicio debe normalizar vacío/espacios a `NULL`.

## Technical Approach

**Decisiones del planner** (sesión no interactiva; las marcadas **[revisión humana]** se confirman en la PR):

- **D1 [revisión humana]** — Disparador: Señal Barbell de la **Opción elegida** en `evaluate(loadConfirmedFacts(...))`, **firme o por duda** (una Señal por duda sigue siendo Señal; el copy distingue). Sin Opción elegida o sin Señal: sección oculta. Aplica a Canica y Ventana por igual.
- **D2** — Opcional: ambas vacías (tras `trim`) → `NULL`/`NULL`. Una sola → `barbell_incomplete`. Límite 300 por parte (`COMMIT_LIMITS.barbellSafe`/`barbellBet`), códigos `barbell_safe_too_long`/`barbell_bet_too_long`. Ninguna cifra ni porcentaje del usuario se pide ni se valida.
- **D3** — Contrato: `CommitInput` gana `barbell?: CommitBarbellInput | null` con `CommitBarbellInput { safe: string; bet: string }` (opcional para no romper llamadas existentes; hereda en `VentanaCommitInput`). Función pura nueva `validateBarbellInput(signaledOptionIds, input)` que devuelve `barbell_not_signaled` si hay `barbell` con contenido y la Opción elegida no está en `signaledOptionIds`, y luego D2. Se llama **después** de `validateCommitInput`/`validateVentanaCommitInput` (sin cambiar su contrato) en servicio y pantalla. `SealParams` recibe `barbellSafe`/`barbellBet` (`string | null`) y `sealDecision` los pasa a `decisions.create`.
- **D4** — Crisis: `commitTextsHaveCrisisSignal` añade `input.barbell?.safe` y `input.barbell?.bet` (scan antes de validar, servicio y pantalla). Solo se escanea lo que se envía (D7).
- **D5 [revisión humana]** — "La Decisión muestra la barra 90/10": la Barra Barbell se muestra (a) en la sección del formulario y (b) en el estado "Decisión comprometida" cuando se selló Barbell, como plantilla fija sin texto del usuario (el escudo anti-retrospectiva no se rompe: no revela contenido sellado). La lista de Activas/Revisión queda para sus features.
- **D6** — `CommitForm` gana `barbellSignalByOption: Record<number, { byDoubt: boolean }>` derivado de `evaluation.barbell.signals` en `loadCommitForm`; la pantalla calcula `signaledOptionIds` de ahí y el servicio de su propia `evaluation`.
- **D7** — Cambiar a una Opción sin Señal oculta la sección; el texto queda en memoria (si vuelve, reaparece) pero **no** se envía, ni se escanea, ni se valida.
- **D8** — Posición: tarjeta tras "Opción elegida" y el gate Ventana, antes del Criterio. Componente `src/decision/components/BarbellFields.tsx` (sección) y `BarbellBar` en el mismo fichero o en `src/components/ui/BarbellBar.tsx` (preferido, reutilizable por Activas): dos segmentos planos, ancho 9:1 (`flex: 9`/`flex: 1`), neutro (`colors.surfaceContainerHighest` u `outline`) y esmeralda (`semantic.convex`), con leyenda de texto ("Parte segura" / "Apuesta convexa") para no depender del color, `accessible` con `accessibilityLabel` i18n. Chip `BARBELL ~90/10` en tono `heuristic` (ámbar). Sin coral.
- **D9** — Sin migración (esquema v3 se mantiene), sin almacén nuevo, sin red ni LLM; `deleteAllData` no cambia (las columnas viven en `antifragile.db`).
- **D10** — Copy: sin `%` en `commit.barbell.*` (la plantilla "~90/10" sí lleva dígitos de plantilla, nunca calculados). El texto introductorio explica núcleo ultra-seguro + apuesta pequeña con ganancia abierta, a nivel de esta Decisión.

## Expected File Changes

- `src/decision/commit.ts` — modify: `CommitBarbellInput`, `barbell?` en `CommitInput`, límites, `validateBarbellInput`, crisis con Barbell, `barbellSignalByOption` en `loadCommitForm`, `SealParams` + `sealDecision` + ambas vías (normalizar a `NULL`).
- `src/decision/errors.ts` — modify: códigos `barbell_incomplete`, `barbell_safe_too_long`, `barbell_bet_too_long`, `barbell_not_signaled`.
- `src/decision/index.ts` — modify: exportar lo nuevo.
- `src/decision/components/BarbellFields.tsx` — create: sección (chip, intro firme/duda, barra, dos `TextField` multiline con `maxLength`).
- `src/components/ui/BarbellBar.tsx` + `src/components/ui/index.ts` — create/modify: Barra Barbell.
- `src/decision/components/CommitCanicaScreen.tsx` — modify: estado `barbellSafe`/`barbellBet`, render condicionado, `prepare` con Barbell, barra en `commit-done` si se selló.
- `src/i18n/locales/es.ts`, `en.ts` — modify: claves nuevas.
- Tests: `src/decision/__tests__/commit-barbell.test.ts` (create), `src/__tests__/commit-barbell.test.tsx` (create, `renderRouter`), `src/components/ui/__tests__/BarbellBar.test.tsx` (create).
- Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `docs/evidence/decision-barbell-structure/`.

## Visual Design Impact

- UI involved: yes. Fuente: `DESIGN.md` (Barra Barbell, ámbar Señales, mono para chips, tarjetas 16px, objetivos ≥ 44pt) y el mockup 2 (solo estructura; sin "P(Survival)", sin "ASYMMETRY RATIO", sin animación ni glow).
- Estados: sección oculta / visible firme / visible por duda / error de Barbell en el pie / estado comprometido con y sin barra. ES ~30% más largo: la leyenda envuelve, nada de anchos fijos.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/decision/` ahora sella Barbell opcional; `BarbellBar` en `src/components/ui`.
- `CONSTRAINTS.md`: update — (a) regla de compromiso: Barbell solo si la Opción elegida tiene Señal Barbell en la Evaluación recalculada, ambas partes o ninguna, vacío → `NULL`; (b) regla del escudo: añadir "las partes del Barbell" a lo que no se muestra (la barra de plantilla sí); (c) regla del gate de crisis: incluir las partes del Barbell en `commitTextsHaveCrisisSignal`.
- `AGENTS.md`: not needed (sin cambio de flujo).
- `docs/architecture/modules.md`: update (sección `src/decision/` y `src/components/ui/`). `docs/domain-model.md`: update (regla 3: disparador por la Opción elegida, firme o por duda; Barbell opcional). `docs/risks-and-open-questions.md`: añadir D1–D10 en Decided. `CONTEXT.md`: not needed.

## Product Rules Impact

- Motor determinista; LLM no clasifica: **aplica** — solo se lee `evaluation.barbell.signals`; el Motor no cambia (`purity.test.ts` intacto, `ENGINE_VERSION` igual).
- Ventana sin Pre-mortem/Contención/L_max: **aplica** — el Barbell no sustituye ni relaja el gate; `commit-ventana.test.tsx` sigue verde y se añade un caso Ventana + Barbell.
- Razonamiento Sellado inmutable y oculto: **aplica** — columnas bajo `decision_sealed` (sin cambios); el estado comprometido no muestra el texto del Barbell (test del escudo).
- Sin probabilidades inventadas: **aplica** — 90/10 es plantilla fija, sin `%` ni cifras calculadas (test de catálogo de `commit.barbell.*`).
- Contenido fuera del dispositivo: **aplica** — sin red, logs ni ruta (test de privacidad del flujo).
- Crisis: **aplica** — partes del Barbell en `commitTextsHaveCrisisSignal` (servicio y pantalla).
- i18n ES/EN: **aplica** — claves nuevas: `commit.barbell.{title, chip, introFirm, introDoubt, optional, safe.label, safe.hint, safe.placeholder, bet.label, bet.hint, bet.placeholder}`, `commit.barbell.bar.{a11y, safeLegend, betLegend}`, `commit.done.barbell`, `commit.errors.{barbell_incomplete, barbell_safe_too_long, barbell_bet_too_long, barbell_not_signaled}`.
- Reglas de `CONSTRAINTS.md` tocadas: compromiso (`markCommitted` en el `WHERE`, clase recalculada), sellado exacto de Hechos/Evaluación, escudo anti-retrospectiva, triggers de sellado (no se relajan), gate de crisis, i18n y literales de UI, colores desde `@/theme` y coral restringido, `Clock`, parámetros `?` (vía repositorio existente), almacén nuevo → `deleteAllData` (no aplica: sin almacén), migraciones (no aplica: sin v4), contenido de Dilemas fuera de `antifragile.db`.

## Implementation Plan

1. Servicio y tipos (`commit.ts`, `errors.ts`, `index.ts`) con tests unitarios primero.
2. `BarbellBar` y su test; `BarbellFields`.
3. Integración en `CommitCanicaScreen` (render, `prepare`, `seal`, estado comprometido).
4. i18n ES/EN; test `renderRouter` del flujo.
5. Docs durables, negativas, gate, emulador, evidencia.

## Implementation Tasks

- [ ] `validateBarbellInput` pura + normalización a `NULL` + códigos nuevos.
- [ ] Crisis con Barbell en `commitTextsHaveCrisisSignal`.
- [ ] `loadCommitForm.barbellSignalByOption`; ambas vías validan con la `evaluation` recalculada y pasan Barbell a `sealDecision`.
- [ ] `BarbellBar` (tokens, leyenda, a11y) y `BarbellFields` (testIDs `commit-barbell`, `commit-barbell-safe-input`, `commit-barbell-bet-input`, `commit-barbell-bar`).
- [ ] Pantalla: sección condicionada, envío solo con Señal, `commit-done-barbell`.
- [ ] Claves i18n ES/EN sin `%` en `commit.barbell.*`.
- [ ] Tests unitarios, de componente y de flujo; docs; evidencia.

## Verification Plan

- Unit (`src/decision/__tests__/commit-barbell.test.ts`): `validateBarbellInput` (ambas vacías/espacios → ok; una sola → `barbell_incomplete`; 301 → `_too_long`; Opción sin Señal → `barbell_not_signaled`); `commitCanicaDecision` y `commitVentanaDecision` sellan ambos textos `trim`, `NULL`/`NULL` sin Barbell o con vacíos, `barbell_not_signaled` sin escribir (contar filas de `decision`, `assumption`, `blind_review`; Dilema sigue `evaluated`); crisis en `safe` o `bet` → `CrisisSignalError` sin escribir; `loadCommitForm` devuelve `barbellSignalByOption` con `byDoubt`.
- Componente (`src/components/ui/__tests__/BarbellBar.test.tsx`): segmentos 9:1, leyendas y etiqueta accesible por `t()`.
- Flujo (`src/__tests__/commit-barbell.test.tsx`, `renderRouter`, offline): escenarios 1, 2, 3, 4 (Canica y Ventana con diálogo alternativo), 5, 6, 8, 9; escudo: tras comprometer `allText()`/`allInputValues()` no contienen los textos del Barbell; "la sección aparece solo con Señal y es opcional" es la verificación de `feature_list.json`.
- Sin regresión: `commit-canica.test.tsx`, `commit-ventana.test.tsx`, `commit.test.ts`, `commit-ventana.test.ts`, `repositories.test.ts`, `sealed-immutability.test.ts`, guardas (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`).
- Focalizado: `npx jest src/decision src/__tests__/commit-barbell.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx src/components/ui src/i18n src/theme`.
- Gate: `./init.sh` (check de `feature_list.json` + typecheck + lint + test).
- Emulador Android (compartido) + Expo Go: `npx expo start --android --port 8085` (no otro puerto; **nunca** `adb shell pm clear` ni borrar datos de Expo Go). Esquema esperado v3 (igual que `main`); si Expo Go muestra `DatabaseVersionError` o una base que no cuadra, **no** borrar: registrar el bloqueo en la evidencia y en `PROGRESS.md` y validar solo con tests. Pasos ES y EN: crear Dilema ficticio con Opción A (reversible, sin Ruina, L_max acotada media, Upside acotado), confirmar Hechos, Evaluación → Comprometer, elegir statu quo (sin sección) → elegir A (sección + barra) → rellenar una sola parte (error) → ambas → sellar → estado comprometido con barra. Capturas `docs/evidence/decision-barbell-structure/{es,en}-01-hidden.png`, `-02-section.png`, `-03-error.png`, `-04-done.png`. iOS no verificado.

### Negative Checks

1. Mostrar `BarbellFields` siempre (ignorar la Señal) -> fallan los casos "sección oculta" del flujo.
2. Hacer obligatorio el Barbell (vacío → `barbell_incomplete`) -> fallan los casos opcionales (unit y flujo).
3. `sealDecision` vuelve a escribir `null` fijo -> fallan los casos de sellado (unit y flujo).
4. Quitar las partes del Barbell de `commitTextsHaveCrisisSignal` -> fallan los casos de crisis (unit y flujo).
5. Quitar el chequeo `barbell_not_signaled` del servicio -> falla el escenario 7.
6. No normalizar `'   '` a `NULL` -> falla el caso de vacíos (se sellaría `''`).
7. Renderizar el texto de la parte segura en `commit-done` -> falla el test del escudo.
8. Añadir `%` a `commit.barbell.chip` -> falla el test de copy sin `%`.

Registrar cuántos tests fallan en cada una y revertir dejando el árbol idéntico (`git diff --stat` igual).

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), jest focalizado, tabla de negativas N1–N8, capturas ES/EN o el bloqueo del emulador documentado, en `docs/evidence/decision-barbell-structure/evidence.md` y la línea en `feature_list.json`; entrada de sesión en `PROGRESS.md` (y borrar la obligación "decision-barbell-structure (en paralelo)" de Pendientes).

## Validator Checklist

- [ ] Alcance: sin cambios en el Motor, migraciones, LLM ni otras pantallas salvo `CommitCanicaScreen`.
- [ ] Escenarios 1–9 cubiertos por tests y en verde.
- [ ] La sección aparece solo con Señal Barbell en la Opción elegida y es opcional (verificación de `feature_list.json`).
- [ ] Barbell en la misma transacción `sealDecision`; `NULL`/`NULL` sin Barbell; nunca `''`.
- [ ] Crisis cubre las partes del Barbell en servicio y pantalla.
- [ ] Escudo: estado comprometido sin texto del usuario; barra solo de plantilla.
- [ ] Sin `%` ni cifras calculadas; colores de `@/theme`; coral no usado en Barbell.
- [ ] Negativas fallan como se describe y el árbol queda idéntico.
- [ ] Guardas intactas; docs durables actualizadas (`ARCHITECTURE.md`, `CONSTRAINTS.md`, `modules.md`, `domain-model.md`, riesgos).
- [ ] `feature_list.json`, `PROGRESS.md` y evidencia actualizados; emulador sin `pm clear`.
