# Feature Implementation Spec: La pestaña Activas lista las Decisiones con clase y Validez

## Source Feature

- `id`: active-decisions-list
- `area`: tracking
- `depends_on`: commit-canica-decision (accepted). Base real: `3f52fbb` (incluye `commit-ventana-gate` y `decision-barbell-structure`, accepted y mergeadas).
- `status`: not_started (al planificar)
- `source`: `feature_list.json` (verificación: "Test de componente con Decisiones en los tres estados de Validez", "Captura"; nota: referencia `3_active_decisions_dashboard.png`, sin R_c ni P(RUIN))
- Rama `feature/active-decisions-list`. Se planifica en paralelo con `blind-review-record`.

## Goal

La pestaña **Activas** (`app/(tabs)/activas.tsx`, hoy `PlaceholderScreen`) muestra las Decisiones en curso como **Tarjetas de Decisión** (`DESIGN.md`): banda lateral de 3px por clase (esmeralda Canica / coral Ventana), chip de clase, chip de **Validez** (Fresh esmeralda / Aging ámbar / Stale coral) derivada de los estados de sus Supuestos, la Opción elegida y el texto del Dilema. Una fila de filtros (Todas / Fresh / Aging / Stale, con recuento) filtra en memoria. Sin Decisiones hay un estado vacío que invita a plantear un Dilema. La Validez es **derivada y nunca editable** (`docs/domain-model.md`): una función pura en `src/tracking/validity.ts` que reutilizará `assumption-checkin`.

## Non-Goals

- Check-in de Supuestos, cambiar estados de Supuestos, historial (`assumption-checkin`, `checkin-reminders`).
- Alerta de Reevaluación y acciones de Stale (mantener / revertir / reabrir), "Archive Decision" del mockup.
- Pantalla de detalle de una Decisión: las tarjetas **no** son pulsables en esta feature.
- Fecha de Revisión, cuenta atrás ("Next Audit: in 12 days"), "Revisión pendiente" o cualquier fecha: son de `blind-review-record` / `review-reminder`.
- R_c, P(RUIN), P(SURVIVAL), "% Asymmetry", "Exposure", "Portfolio Monitor", cifras de cartera, cita heurística final, FAB "+", avatar/campana del mockup.
- Mostrar cualquier texto sellado (ver Product Rules Impact).
- Migración, almacén nuevo, red o LLM.
- Cambiar el estado "Decisión comprometida" (sigue volviendo a Intake).

## Job Story

Cuando ya he comprometido Decisiones y quiero saber cuáles siguen apoyadas en Supuestos sanos,
quiero verlas juntas con su clase y su Validez y poder filtrar por Fresh, Aging o Stale,
para atender primero las que se están pudriendo sin releer (ni reescribir) mi razonamiento sellado.

## Users And Permissions

- Usuario local con aviso aceptado: único actor. `activas` ya es una pestaña dentro de `Stack.Protected` (sin ruta nueva). Solo lectura.

## Decisiones del planner (sesión no interactiva, opción recomendada)

- **D1 — Qué se lista**: Decisiones con `status IN ('active', 'pending_review')` (ambas "en curso": Pendiente de revisión no debe desaparecer de Activas antes de revisarse; `blind-review-record` puede usar ese estado). Fuera: `reviewed`, `archived`, `reverted`. Orden `committed_at DESC, id DESC`.
- **D2 — Validez** (`deriveValidity(assumptions: { weight, state }[]) => 'fresh' | 'aging' | 'stale'`, pura, sin I/O): `stale` si algún Supuesto `key` está `broken`; si no, `aging` si alguno está `weakened` o algún `secondary` está `broken`; si no, `fresh` (también con lista vacía: "todos Intacto" es vacuamente cierto; una Decisión válida siempre tiene 2–4). Nunca se persiste (`records.ts`: "Validez … derivados: no se guardan").
- **D3 — DTO cerrado, escudo anti-retrospectiva [revisión humana]**: el servicio devuelve `ActiveDecisionSummary = { id, dilemmaText, chosenOption: { description, isStatusQuo }, reversibilityClass, validity, hasBarbell }` y **nada más** (ni Criterio, Confianza, textos de Supuestos, L_max, Pre-mortem, Contención, partes del Barbell, Hechos/Evaluación sellados ni `committedAt`). La Opción elegida y el texto del Dilema se muestran (son la Decisión y su contexto, no Razonamiento Sellado según `CONTEXT.md`; el texto del Dilema ya se veía al comprometer). La clase es `decision.reversibility_class` (la sellada como clase de la Decisión), no un recálculo.
- **D4 — Barra Barbell (cierra D5 de `decision-barbell-structure`) [revisión humana]**: si `barbell_safe IS NOT NULL`, la tarjeta muestra la `BarbellBar` de plantilla (mismas claves `commit.barbell.bar.*`) con la nota `activas.card.barbell`; **nunca** el texto de `barbell_safe`/`barbell_bet` antes del Resultado Real. `hasBarbell` es booleano: el texto no sale del servicio.
- **D5 — Filtros**: `'all' | 'fresh' | 'aging' | 'stale'`, estado en memoria (no AsyncStorage), por defecto `all`, se conserva al volver a enfocar la pestaña. Cada filtro: `Pressable` `accessibilityRole="button"`, `accessibilityState={{ selected }}`, etiqueta `"{{filter}} ({{count}})"`, alto ≥ 44, recuentos enteros sin `%`. Filtro sin resultados → texto `activas.filterEmpty`. Los filtros solo se muestran si hay al menos una Decisión.
- **D6 — Estado vacío**: tarjeta `activas-empty` con título, cuerpo (comprometer desde la Evaluación de un Dilema) y `PrimaryButton` reutilizando `intake.newDilemma` → `router.push('/dilema/nuevo')`. Sin ilustración (pregunta abierta de `DESIGN.md`, se deja abierta).
- **D7 — Error de carga**: texto `activas.loadError` (`accessibilityRole="alert"`), sin registrar el error (podría contener contenido). No se confunde con el estado vacío.
- **D8 — Módulo nuevo `src/tracking/`** (área `tracking`): `validity.ts`, `activeDecisions.ts` (`listActiveDecisions(db)`, sin React), `index.ts` y `components/ActiveDecisionsScreen.tsx`, `components/ActiveDecisionCard.tsx`, `components/ValidityFilter.tsx`. Dependencia `src/tracking -> src/db` (no importa `@/decision`, `@/intake`, `@/llm`, `@/engine`). Carga con `useFocusEffect` como `EvaluatedList`.
- **D9 — Repositorio**: única función nueva `decisionRepository.listByStatus(statuses: readonly DecisionStatus[])` (marcadores `?` generados, valores como parámetros, mismo orden de D1). Opción elegida por `optionRepository.getById` y Supuestos por `assumptionRepository.listByDecision`; N+1 aceptable en MVP. Sin funciones de edición.
- **D10 — Colores**: banda y chip de clase `semantic.convex` (Canica) / `semantic.ruin` (Ventana); chip de Validez `convex` / `heuristic` / `ruin` + texto (no depende del color). Coral solo en Ventana y Stale (`CONSTRAINTS.md`). Banda = `borderLeftWidth: 3` sobre el token `card`.
- **D11 — `navigation.test.tsx`**: los tests que usaban `/activas` como marcador de posición pasan a `/calibracion` (no a `/revision`, que puede cambiar `blind-review-record` en paralelo).

## Acceptance Scenarios

### Scenario 1: tres Decisiones en los tres estados de Validez
Given tres Decisiones `active`: A (Canica, Supuestos `key intact` + `secondary intact`), B (Canica, `key intact` + `secondary weakened`), C (Ventana, `key broken` + `secondary intact`)
When el usuario abre la pestaña Activas
Then ve tres tarjetas en orden `committed_at DESC`; A con chip `FRESH` (convex) y banda esmeralda, B con `AGING` (heuristic), C con `STALE` (ruin) y banda coral y chip `VENTANA`; cada tarjeta muestra la Opción elegida y el texto del Dilema y ningún texto de Criterio, Supuestos, L_max, Pre-mortem, Contención ni `%`.

### Scenario 2: Aging por Secundario roto
Given una Decisión con `key intact` + `secondary broken`
Then su chip es `AGING` (no `STALE`).

### Scenario 3: filtros
Given el escenario 1
When pulsa "Stale (1)"
Then solo se ve C y el filtro queda `selected`; con "Todas (3)" vuelven las tres; los recuentos son Fresh 1 / Aging 1 / Stale 1.

### Scenario 4: filtro sin resultados
Given solo Decisiones Fresh
When pulsa "Stale (0)"
Then se ve `activas.filterEmpty` y ninguna tarjeta.

### Scenario 5: estado vacío
Given ninguna Decisión en `active`/`pending_review` (o solo `reviewed`/`archived`/`reverted`, o solo Dilemas sin comprometer)
Then se ve `activas-empty` sin filtros; "Plantear un Dilema" abre `/dilema/nuevo`.

### Scenario 6: Barbell sellado
Given una Decisión con `barbell_safe`/`barbell_bet` no nulos
Then su tarjeta muestra la Barra Barbell de plantilla y la nota; ningún `Text` contiene el texto de las partes. Sin Barbell no hay barra.

### Scenario 7: compromiso real y refresco al enfocar
Given un Dilema Canica comprometido por `/compromiso/[id]` (flujo real)
When el usuario vuelve a Intake y pulsa la pestaña Activas
Then aparece la nueva tarjeta `FRESH` (refresco con `useFocusEffect`).

### Scenario 8: idioma
Given el idioma EN
Then filtros, chips, estado vacío y notas salen del catálogo EN; el texto del usuario (Dilema, Opción) no se traduce.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (pendiente D5 Barbell), `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Validez, Razonamiento Sellado), `docs/domain-model.md` (Validez, ciclo de Decisión), `DESIGN.md` (Tarjeta de Decisión, semántica de color, estado vacío abierto), `docs/architecture/modules.md` (`src/decision`, `src/components/ui`, `src/db`).
- `docs/design/source/stitch/3_active_decisions_dashboard.png` — referencia visual.
- `app/(tabs)/activas.tsx` (placeholder), `app/(tabs)/index.tsx`, `src/intake/components/EvaluatedList.tsx` (patrón de lista con `useFocusEffect`), `src/intake/evaluation.ts` (`listEvaluated`, `READ_ONLY_CLOCK`).
- `src/db/decisionRepository.ts`, `assumptionRepository.ts`, `dilemmaRepository.ts` (`listByStatus`), `records.ts`, `migrations.ts` (CHECK de `assumption.state`, trigger `assumption_sealed` solo en UPDATE: los tests pueden insertar Supuestos `weakened`/`broken`), `src/db/testing/fixtures.ts` (`repositories`, `committedDecision`, `canicaDecision`), `src/privacy/testing/seedUserData.ts`.
- `src/components/ui/Chip.tsx`, `BarbellBar.tsx`, `src/decision/components/CommitCanicaScreen.tsx` (estado comprometido con barra), `src/i18n/locales/es.ts` (`evaluation.class.*.chip`, `intake.statusQuoChip`, `commit.barbell.bar.*`).
- `src/__tests__/navigation.test.tsx` (usa `/activas` como marcador de posición), `src/__tests__/commit-barbell.test.tsx` (patrón `renderRouter` + base real + `fetch` vigilado).

### Existing Patterns To Follow

- Servicio sin React que recibe `db` y lee por repositorios; componentes en `src/<feature>/components/`; ruta fina en `app/`.
- Listas: `useFocusEffect` con bandera `active` y errores sin log (`EvaluatedList`).
- `Chip` tonos `convex`/`heuristic`/`ruin`/`neutral`; `Card` token; tipografía y espaciado de `@/theme`.

### Current Gaps

- No hay módulo `src/tracking/` ni derivación de Validez; no hay listado de Decisiones por estado.
- No existe ningún escritor de estados de Supuestos: en dispositivo solo se puede producir Fresh. Aging/Stale se cubren con tests sembrando Supuestos con `state`.

## Technical Approach

1. `src/tracking/validity.ts`: tipo `Validity`, `VALIDITY_VALUES = ['fresh','aging','stale'] as const`, `deriveValidity` (D2).
2. `decisionRepository.listByStatus` (D9).
3. `src/tracking/activeDecisions.ts`: `ACTIVE_DECISION_STATUSES = ['active','pending_review'] as const`; `listActiveDecisions(db)` construye `ActiveDecisionSummary[]` campo a campo (D3) con repositorios sobre un `Clock` de solo lectura (como `READ_ONLY_CLOCK`; sin `Date.now`). `countByValidity(items)` puro para los recuentos.
4. Componentes: `ActiveDecisionsScreen` (carga, error, vacío, filtros, lista en `ScrollView` testID `activas-screen`), `ValidityFilter` (fila con `flexWrap`), `ActiveDecisionCard` (testID `active-decision-<id>`, banda `active-decision-band-<id>`, chips `active-decision-class-<id>` / `active-decision-validity-<id>`, chip `STATU QUO` si aplica, barra `active-decision-barbell-<id>`).
5. `app/(tabs)/activas.tsx` renderiza `ActiveDecisionsScreen`.
6. i18n, tests, docs.

## Expected File Changes

- `src/tracking/validity.ts`, `src/tracking/activeDecisions.ts`, `src/tracking/index.ts` — create.
- `src/tracking/components/ActiveDecisionsScreen.tsx`, `ActiveDecisionCard.tsx`, `ValidityFilter.tsx` — create.
- `src/db/decisionRepository.ts` — modify: `listByStatus`.
- `app/(tabs)/activas.tsx` — modify: sustituye el placeholder.
- `src/i18n/locales/es.ts`, `en.ts` — modify: claves `activas.*`.
- Tests: `src/tracking/__tests__/validity.test.ts`, `src/tracking/__tests__/activeDecisions.test.ts`, `src/db/__tests__/repositories.test.ts` (modify: casos de `listByStatus`), `src/__tests__/active-decisions.test.tsx` (create, `renderRouter`), `src/__tests__/navigation.test.tsx` (modify, D11).
- Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`, `docs/evidence/active-decisions-list/`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (Tarjeta de Decisión, chips mono en píldora, tarjetas 16px, ≥ 44pt) y el mockup 3 solo como estructura (tarjeta con banda, chips de clase/Validez, filtros con recuento).
- Estados: cargando (nada o vacío neutro), error, vacío, lista, filtro sin resultados, tarjeta con/sin Barbell, con/sin statu quo. ES más largo: chips y filtros envuelven (`flexWrap`), sin anchos fijos ni truncado de la Opción (texto del Dilema `numberOfLines={2}`).
- Sin animaciones ni brillos. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — nuevo módulo `src/tracking` en capas (`src/tracking -> src/db`) y en la lista de módulos.
- `CONSTRAINTS.md`: update — en la regla del escudo anti-retrospectiva, concretar la excepción de Activas: la tarjeta muestra solo Opción elegida, texto del Dilema, clase, Validez derivada y Barra Barbell de plantilla (`ActiveDecisionSummary` cerrado; lo vigila `src/tracking/__tests__/activeDecisions.test.ts` y `src/__tests__/active-decisions.test.tsx`); la Validez **MUST** derivarse con `deriveValidity` y **MUST NOT** persistirse.
- `AGENTS.md`: not needed — no cambia el flujo.
- `docs/architecture/modules.md`: update — sección `src/tracking/` y `listByStatus` en `src/db`.
- `docs/domain-model.md`: update — qué estados lista Activas (D1) y Validez con lista vacía (D2).
- `docs/risks-and-open-questions.md`: update — decisiones D1–D11 (marcar D3/D4 revisión humana).
- `PROGRESS.md`: cerrar el pendiente de D5 para Activas (sigue abierto para `blind-review-record`).

## Product Rules Impact

- Motor Heurístico determinista / LLM no clasifica: n.a. (no se llama al Motor ni al LLM; la clase es la sellada).
- Ventana sin Pre-mortem/Contención/L_max: n.a. (solo lectura).
- Razonamiento Sellado oculto hasta el Resultado Real: **aplica**. DTO cerrado (D3), Barbell solo como plantilla (D4). Guardas: test de claves exactas de `ActiveDecisionSummary` y test de pantalla que siembra textos centinela en Criterio, Supuestos, L_max, Pre-mortem, Contención y partes del Barbell y comprueba que ningún `Text` los contiene.
- Sin probabilidades inventadas: **aplica**. Ni R_c, P(RUIN), P(SURVIVAL), Confianza Inicial ni `%`; solo recuentos enteros. Guarda: test de pantalla sin `%`.
- Contenido del Dilema fuera del dispositivo: **aplica**. Sin red (`fetch` vigilado en el test), sin `console`, sin AsyncStorage para el filtro, errores sin contenido.
- Crisis: n.a. (no se analiza texto nuevo del usuario).
- i18n ES/EN: **aplica**. Claves nuevas (`es.ts`/`en.ts`): `activas.validity.{fresh,aging,stale}` (chip `FRESH`/`AGING`/`STALE`, mismos términos en ambos idiomas), `activas.filters.{label,all,fresh,aging,stale,option}` (`option`: `"{{filter}} ({{count}})"`), `activas.card.{chosenOption,barbell}`, `activas.empty.{title,body}`, `activas.filterEmpty` (`{{filter}}`), `activas.loadError`. Reutilizadas: `evaluation.class.{canica,ventana}.chip`, `intake.statusQuoChip`, `intake.newDilemma`, `commit.barbell.bar.{a11y,safeLegend,betLegend}`.
- `CONSTRAINTS.md` tocadas: escudo anti-retrospectiva ("salvo lo que habiliten las features de Check-in/Activas"), coral solo Ventana/Stale, colores de `@/theme`, texto ≥ 11px y sin `fontWeight` con Inter/Mono, i18n y texto del usuario sin traducir, SQL con `?`, `Clock` inyectado (sin `Date.now`), sin `expo-sqlite` fuera del adaptador, tests sin componentes en `app/`, `await` en `renderRouter`/`fireEvent`, repositorios sin funciones que editen lo sellado.

## Implementation Plan

1. `validity.ts` + tabla de tests.
2. `listByStatus` + test de repositorio.
3. `activeDecisions.ts` (DTO, recuentos) + tests de servicio.
4. Claves i18n ES/EN.
5. Componentes y ruta.
6. Test `renderRouter` y ajuste de `navigation.test.tsx`.
7. Negative checks, `./init.sh`, emulador ES/EN, docs y evidencia.

## Implementation Tasks

- [ ] `deriveValidity` y `VALIDITY_VALUES`; tabla: todos intactos → fresh; `secondary weakened` → aging; `key weakened` → aging; `secondary broken` → aging; `key broken` → stale; `key broken` + `secondary weakened` → stale; vacía → fresh.
- [ ] `decisionRepository.listByStatus(statuses)` con `IN (?, …)`; lista vacía de estados → `[]` sin SQL.
- [ ] `listActiveDecisions`: excluye `reviewed`/`archived`/`reverted`, incluye `pending_review`, orden D1, `hasBarbell`, statu quo; `Object.keys` exactos del DTO.
- [ ] `countByValidity`.
- [ ] `ActiveDecisionsScreen`, `ValidityFilter`, `ActiveDecisionCard`; `activas.tsx` fino.
- [ ] i18n ES/EN.
- [ ] `src/__tests__/active-decisions.test.tsx` (escenarios 1–8) y `navigation.test.tsx` (D11).
- [ ] Docs y evidencia.

## Verification Plan

- Unit: `npx jest src/tracking src/db` — tabla de Validez, `listByStatus`, DTO cerrado, estados listados y orden.
- Flujo (`renderRouter`, `src/__tests__/active-decisions.test.tsx`, base real `node:sqlite`, `fetch` mock que falla y se comprueba no llamado): siembra con `repositories(...)`/`committedDecision` y Supuestos con `state`; escenarios 1–6 y 8 sobre `/activas` (el escenario 1 comprueba también `borderLeftColor` de la banda con `StyleSheet.flatten`: `semantic.convex` en Canica, `semantic.ruin` en Ventana); escenario 7 con el flujo real `createDraft` → `confirmFacts` → `/compromiso/[id]` → pestaña Activas (o `commitCanicaDecision` y foco de pestaña). Textos centinela sellados ausentes; sin `%`.
- `npx jest src/__tests__/navigation.test.tsx` en verde tras D11.
- Gate estándar: `./init.sh` (feature list + `npm run typecheck` + `npm run lint` + `npm test`), exit 0; guardas `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs` en verde sin relajarlas.
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: (1) Activas vacía; (2) comprometer una Canica y una Ventana (con Barbell si la Opción tiene Señal) y ver las tarjetas `FRESH` con banda esmeralda/coral y barra; (3) pulsar filtros (Stale (0) → mensaje). Capturas en `docs/evidence/active-decisions-list/` (`activas-empty-es.png`, `activas-list-es.png`, `activas-filter-empty-es.png`, `activas-list-en.png`). Aging/Stale no se pueden producir en dispositivo hasta `assumption-checkin` (solo tests). iOS no verificado (sin macOS). Si el Expo Go del emulador tiene una base de otra rama con esquema distinto, `adb shell pm clear host.exp.exponent`.

### Negative Checks

Aplicar, ejecutar, ver fallar (anotar nº de tests) y revertir:

1. En `deriveValidity`, tratar `secondary broken` como `stale` → fallan la tabla de `validity.test.ts` y el escenario 2.
2. Añadir `successCriterion` (o `barbellSafe`) al `ActiveDecisionSummary` y renderizarlo en la tarjeta → fallan el test de claves exactas y el de textos centinela.
3. Quitar `'pending_review'` de `ACTIVE_DECISION_STATUSES` (o añadir `'reverted'`) → falla el test de estados listados.
4. Usar `semantic.ruin` para la banda de Canica → falla el test de color de banda del escenario 1.
5. Escribir un literal de UI en `ActiveDecisionCard` → falla `no-hardcoded-ui-strings`.
6. Ignorar el filtro (mostrar siempre todas) → falla el escenario 3.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), recuento de tests nuevos, resultado de cada negative check, capturas del emulador ES/EN, en `docs/evidence/active-decisions-list/evidence.md` y línea de validación en `feature_list.json`; entrada de sesión en `PROGRESS.md`.

## Validator Checklist

- [ ] Alcance: sin Check-in, Reevaluación, detalle, fechas ni FAB.
- [ ] Escenarios 1–8 cubiertos por tests en verde.
- [ ] `ActiveDecisionSummary` cerrado; ningún texto sellado ni de partes del Barbell en pantalla; sin `%` ni probabilidades.
- [ ] Validez derivada por `deriveValidity`, no persistida ni editable.
- [ ] Coral solo en Ventana y Stale; colores y tipografía de `@/theme`.
- [ ] `renderRouter` añadido; `navigation.test.tsx` ajustado sin perder cobertura de marcador de posición.
- [ ] Negative checks fallan y el árbol queda igual tras revertir.
- [ ] Guardas sin relajar; `./init.sh` exit 0.
- [ ] `feature_list.json`, `PROGRESS.md` y docs durables actualizados; capturas ES/EN.
