# Feature Implementation Spec: El Motor emite la Señal Lindy

## Source Feature

- `id`: engine-lindy-signal
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`)
- `status`: not_started (al planificar, 2026-11-24; HEAD 8e3cf33, árbol limpio, `ENGINE_VERSION = '0.4.0'`)
- `source`: `feature_list.json` (verificación: "Tests unitarios de la regla 5 de docs/domain-model.md"; `notes` vacío)
- Consumidores posteriores: `evaluation-screen` (muestra la Señal en ámbar con texto de plantilla i18n) y `llm-proxy-extraction`/`facts-manual-form` (rellenan los dos hechos). Esta feature **solo** produce la Señal.

## Goal

Implementar la **regla 5 (Lindy)** de `docs/domain-model.md` en `src/engine/`: para cada Opción, emitir una **Señal Lindy** cuando la Opción se apoya en una novedad sin historial y existe una práctica longeva equivalente. La Señal es un código con motivos legibles por máquina. El Motor **nunca** calcula ni emite edades, años o duraciones, ni nombra o redacta la práctica longeva (texto del usuario/LLM y plantilla de la UI).

## Decisiones

- **Hechos que lee R5** (y solo estos; pasan de provisionales a **estables**, conservando sus nombres actuales para no tocar los helpers `option()` de los tests previos): `reliesOnUntestedNovelty: boolean | null` y `longStandingAlternativeExists: boolean | null`, ambos **por Opción**. Semántica (para docs y para `facts-manual-form`/prompt del LLM):
  - `reliesOnUntestedNovelty`: el resultado de la Opción depende de algo nuevo (herramienta, método, proveedor, idea, producto) **sin historial de supervivencia** en usos comparables (`true`), no depende de nada así (`false`), no declarado (`null`).
  - `longStandingAlternativeExists`: existe una **práctica longeva equivalente** (persigue el mismo objetivo y ha sobrevivido largo tiempo en uso) que la Opción desplaza o podría sustituir (`true`/`false`/`null`). Se declara en la Opción que se apoya en la novedad; el Motor no mira otras Opciones (mismo criterio que R4/Q1-A).
  - Ambos son cualitativos: no hay campo de antigüedad, años ni fecha (Q2).
- **Predicado firme**: `fires = reliesOnUntestedNovelty === true && longStandingAlternativeExists === true` (letra de la regla: novedad **frente a** una práctica longeva equivalente; una novedad sin equivalente longevo no recibe Señal, ver Q1).
- **Duda (`null`)**, nunca por defecto, igual que R3/R4 (`CONSTRAINTS.md`): Señal si **alguna** completación de los `null` la dispararía; `byDoubt = true` si hay algún `null` y hay Señal. Un hecho declarado `false` la excluye aunque el otro sea `null`. `byDoubt ⇒ signal`. El dominio no dice lo contrario (ver Q3 sobre el ruido).
- **Statu quo**: sin caso especial; R5 no lee `isStatusQuo`. La presencia de la Opción de statu quo **no** cuenta como práctica longeva equivalente para otra Opción.
- **Independiente de R1–R4**: no llama a sus funciones ni consume su salida; no lee `reversibility`, `reversalCost`, `ruinRisk`, `ruinDomains`, `lMax`, `upside`, `addsComplexity`, `subtractiveAlternativeExists`, `affectsOthers`, `reliesOnAdviceWithoutSkin`, textos ni `candidateAssumptions`. Puede coexistir con cualquier otra salida; la composición y la prioridad de presentación quedan para `evaluation-screen`.
- **Todas las Opciones recibidas**, en orden de entrada; sin agregación al Dilema.
- **Errores**: sin códigos nuevos; nuevos nombres de campo `reliesOnUntestedNovelty` y `longStandingAlternativeExists` en `invalid_fact_value` (mensaje sin el valor). `validation.ts` sin cambios.
- **Versión**: `ENGINE_VERSION` `0.4.0` → **`0.5.0`** (minor: se añade una regla). R1–R4 no cambian salvo `engineVersion`.
- El código de Señal `'lindy'` coincide con el que ya usan `src/db/testing/fixtures.ts` y `src/db/__tests__/repositories.test.ts` (sin cambios en `src/db/`).

### Salida (`src/engine/lindy.ts`)

```ts
export type LindyReason =
  | 'relies_on_novelty' | 'no_novelty_reliance' | 'relies_on_novelty_unknown'
  | 'long_standing_alternative' | 'no_long_standing_alternative' | 'long_standing_alternative_unknown';

export interface OptionLindy {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (novedad, práctica longeva), sin duplicados, nunca vacío. */
  readonly reasons: readonly LindyReason[];
}
export interface LindySignal { readonly code: 'lindy'; readonly optionId: number; readonly byDoubt: boolean; }
export interface LindyEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionLindy[]; // mismo orden que la entrada
  readonly signals: readonly LindySignal[]; // una por Opción con signal, mismo orden
}
export function classifyOptionLindy(facts: OptionFacts): OptionLindy;
export function classifyLindy(hechos: HechosExtraidos): LindyEvaluation;
```

Exactamente esas claves (test con `Object.keys`). Sin números (salvo `optionId` y `engineVersion`), años, edades, porcentajes, prosa, nombre de la práctica longeva ni referencia a otra Opción.

### Algoritmo por Opción

1. Validar (ver Validación).
2. Excluyentes en orden canónico: `reliesOnUntestedNovelty === false` → `no_novelty_reliance`; `longStandingAlternativeExists === false` → `no_long_standing_alternative`. Si hay alguno: `signal false`, `byDoubt false`, `reasons` = excluyentes.
3. Si no: `signal true`; `reasons` = exactamente 2: `relies_on_novelty`|`relies_on_novelty_unknown`, `long_standing_alternative`|`long_standing_alternative_unknown`; `byDoubt` = alguno es `*_unknown`.

### Tabla de decisión completa (9 filas = 3 × 3)

| reliesOnUntestedNovelty | longStandingAlternativeExists | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- |
| true | true | true | false | relies_on_novelty, long_standing_alternative |
| true | null | true | true | relies_on_novelty, long_standing_alternative_unknown |
| null | true | true | true | relies_on_novelty_unknown, long_standing_alternative |
| null | null | true | true | relies_on_novelty_unknown, long_standing_alternative_unknown |
| false | true | false | false | no_novelty_reliance |
| false | null | false | false | no_novelty_reliance |
| true | false | false | false | no_long_standing_alternative |
| null | false | false | false | no_long_standing_alternative |
| false | false | false | false | no_novelty_reliance, no_long_standing_alternative |

Recuento: 4 con Señal (1 firme + 3 por duda), 5 sin Señal.

### Validación

- Sobre y base con `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`), sin modificarlo.
- R5 por Opción, en este orden: base → `reliesOnUntestedNovelty` ∈ {`true`, `false`, `null`} → `longStandingAlternativeExists` ∈ {`true`, `false`, `null`}. `undefined`, `'true'`, `0`/`1` → `invalid_fact_value: <campo>`. Patrón `!== null && typeof !== 'boolean'` duplicado en `lindy.ts` como en `viaNegativa.ts`.
- R5 **no** valida campos de R1–R4 ni R6. R1–R4 **no** pasan a validar los campos R5.

## Non-Goals

- Textos de la Señal, nombre/redacción de la práctica longeva, claves i18n, UI (`evaluation-screen`).
- Cualquier antigüedad numérica (años, edad, fecha de creación) como hecho o como salida; heurística "dura lo que ha durado".
- Inferir la práctica longeva desde el statu quo u otras Opciones.
- Prompt/esquema del LLM, formulario de Hechos, persistencia (`src/db/` sin cambios).
- Regla 6; composición `evaluate()` de R1–R6; dependencias nuevas; cambios en `validation.ts`/`errors.ts`.

## Job Story

Cuando he confirmado los Hechos y una Opción depende de algo nuevo sin historial habiendo una práctica longeva que hace lo mismo,
quiero que el Motor me lo señale,
para preguntarme si la novedad merece desplazar lo que ya ha sobrevivido.

## Acceptance Scenarios

### Scenario 1: Señal firme
Given Hechos confirmados con Opción 2 "gestionar los ahorros con una app recién lanzada" (`reliesOnUntestedNovelty true`, `longStandingAlternativeExists true`) y statu quo 1 (`false`, `null`)
When se llama `classifyLindy`
Then Opción 2: `signal true`, `byDoubt false`, `['relies_on_novelty','long_standing_alternative']`; statu quo: `signal false`, `['no_novelty_reliance']`; `signals = [{ code: 'lindy', optionId: 2, byDoubt: false }]`; `engineVersion = '0.5.0'`.

### Scenario 2: Negativos
Given Opciones `true/false` (novedad sin equivalente longevo), `false/true`, `false/false`
When se clasifican
Then ninguna tiene Señal, `reasons` según la tabla, `signals = []`.

### Scenario 3: Duda
Given Opciones `null/null`, `true/null`, `null/false`
When se clasifican
Then las dos primeras tienen Señal con `byDoubt true`; la tercera no (`['no_long_standing_alternative']`).

### Scenario 4: Entrada rechazada
Given `confirmedByUser false`, `options` vacío, `optionId` duplicado/0/1.5/'1', `reliesOnUntestedNovelty: 'yes'`/`1`/`undefined` (cast), `longStandingAlternativeExists: 'no'`/`0`
When se llama `classifyLindy` / `classifyOptionLindy`
Then lanza `EngineInputError` con el código correcto y mensaje exacto `invalid_fact_value: <campo>` (novedad antes que práctica longeva); y `lMax: null`, `upside.shape: 'huge'`, `ruinRisk: 'yes'`, `addsComplexity: 'yes'` **no** lanzan en R5.

### Scenario 5: Independencia, determinismo, no regresión
Given la misma entrada congelada en profundidad
When se clasifica dos veces, o variando solo `isStatusQuo`, campos R1–R4, R6, textos o `candidateAssumptions`, o reordenando las Opciones
Then la salida de cada Opción es idéntica (orden según la entrada) y la entrada no se muta; R1–R4 devuelven lo mismo salvo `engineVersion '0.5.0'` y aceptan `reliesOnUntestedNovelty: 'yes'`; `purity.test.ts` sigue verde.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (9 `accepted`, 25 suites / 452 tests, motor `0.4.0`), `feature_list.json` (entrada, `evaluation-screen`).
- `CONTEXT.md` (Lindy, Señal Heurística), `docs/domain-model.md` (regla 5, Hechos "novedad vs práctica longeva"; **sin** escenario Lindy), `docs/build-brief.md`, `docs/risks-and-open-questions.md` (Decided R1–R4), `ARCHITECTURE.md`, `CONSTRAINTS.md` (reglas del Motor 27–31), `DESIGN.md` (ámbar para Señales; solo referencia).
- `docs/specs/engine-{reversibility-rule,asymmetry-profile,barbell-signal,via-negativa-signal}.md`.
- `src/engine/{facts,validation,errors,version,index,viaNegativa}.ts`; `src/engine/__tests__/{facts,purity,viaNegativa}.test.ts`; grep de literales de versión y de campos R5 en todos los tests; `src/db/testing/fixtures.ts` (código `'lindy'`).

### Existing Patterns To Follow

- Módulo por regla idéntico a `viaNegativa.ts`: `validateLindyOption` privada (`asserts facts is OptionFacts`), `classifyOptionLindy`, `classifyLindy` (sobre → map en orden → guarda de duplicados → `signals` filtradas). Cabecera en español; códigos en inglés minúscula.
- Tests como `viaNegativa.test.ts`: helpers `option()`, `hechos()`, `deepFreeze()`, `facts(n, l, overrides)`; `TABLE` literal, `COMBOS`, `CANONICAL`, `EXCLUDING`, `completions()`, propiedades (a)–(f).

### Current Gaps

- Campos R5 provisionales y sin validar. Literales `'0.4.0'` a cambiar: `facts.test.ts:40,42`, `asymmetry.test.ts:256,486`, `barbell.test.ts:289,540,542`, `viaNegativa.test.ts:225,227,535,536,537`. `reversibility.test.ts` y `purity.test.ts` no tienen literal.

## Technical Approach

Nuevo módulo puro `src/engine/lindy.ts` con condiciones explícitas (sin tablas en producción), sin estado; export en `index.ts`. Única modificación en tests previos: literales `'0.4.0'` → `'0.5.0'` (y el título del test de `facts.test.ts`). Escribir ficheros con el editor (Write/Edit), no con heredocs/`sed` que puedan inyectar caracteres de control.

## Expected File Changes

- `src/engine/lindy.ts` — create.
- `src/engine/facts.ts` — modify (solo comentarios): R5 estable con la semántica de arriba; provisionales solo R6.
- `src/engine/version.ts` — modify: `'0.5.0'`, comentario `0.5.0: + regla 5 (Lindy)`.
- `src/engine/index.ts` — modify: `export * from './lindy'`.
- `src/engine/__tests__/lindy.test.ts` — create.
- `src/engine/__tests__/{facts,asymmetry,barbell,viaNegativa}.test.ts` — modify, solo literales de versión.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modify por el implementador.

## Visual Design Impact

- UI involved: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `lindy.ts`; `ENGINE_VERSION` `0.5.0`; campos R5 estables (provisionales solo R6); estado "reglas 1–5" y feature en la lista.
- `CONSTRAINTS.md`: update — regla de `null`: "en la regla 5, igual: Señal Lindy por duda si alguna completación la dispararía"; regla de cifras: prohibir explícitamente edades/años/duraciones en la salida (la Señal Lindy es cualitativa).
- `AGENTS.md`: not needed.
- `docs/domain-model.md`: update regla 5 con "Concreción (`engine-lindy-signal`, motor `0.5.0`)": hechos y semántica, statu quo, duda, códigos, Señal `lindy` por Opción sin agregación, sin antigüedades numéricas; y el escenario si el usuario lo aprueba (Q4).
- `docs/risks-and-open-questions.md`: Decided "Hechos y duda de la regla 5" + decisiones de Q1–Q4; fila de riesgo "Señales Lindy por duda ruidosas" (mitigación en `facts-manual-form`/prompt y `byDoubt` en UI, no relajar el Motor).

## Implementation Plan

1. `lindy.ts` + export + `version.ts` `0.5.0`; literales de versión; `npx jest src/engine` con todo lo previo en verde.
2. `lindy.test.ts` completo; `./init.sh`.
3. Negativas temporales; revertir.
4. Docs duraderos y evidencia.

## Implementation Tasks

- [ ] `classifyOptionLindy` / `classifyLindy` con validación de R5.
- [ ] Tabla literal de **9 filas** escrita a mano + cobertura de las 9 combinaciones sin repetir + recuento 4/5.
- [ ] Propiedades en bucle: (a) firme ⟺ `true/true`; (b) `signal` ⟺ alguna completación sin `null` es firme; (c) `byDoubt` ⟺ `signal` y no firme; (d) monotonía: cambiar un hecho conocido por `null` nunca quita la Señal; (e) `reasons` no vacío, sin duplicados, orden canónico; con Señal exactamente 2; sin Señal solo `no_*`; (f) `isStatusQuo`, R1–R4, R6 y textos no alteran la salida.
- [ ] Dilema: escenarios 1–3, statu quo con Señal si sus hechos la disparan, la presencia de un statu quo no crea práctica longeva para otra Opción, orden de `options`/`signals`, reordenación, `Object.keys` exactos, `JSON.stringify` sin dígitos ni `%` fuera de `optionId`/`engineVersion`.
- [ ] Escenarios 4–5 (incluida la no regresión de R1–R4 con campo R5 inválido).
- [ ] Docs duraderos.

## Verification Plan

- `npx jest src/engine` — 7 suites en verde; `reversibility.test.ts` y `purity.test.ts` sin diff; los demás previos solo con el cambio de versión (`git diff`).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 452 tests previos + nuevos (26 suites).
- Negativas de lógica (temporales en `lindy.ts`; revertir y registrar sha256 idéntico): (1) `null` tratado como `false` → fallan las 3 filas por duda y (b)/(d); (2) ignorar `longStandingAlternativeExists` → fallan filas `*/false`, (a) y escenario 2; (3) `if (facts.isStatusQuo) signal = false` → fallan (f) y el test de statu quo con Señal.
- Negativa de pureza: `Date.now()` en `lindy.ts` → `purity.test.ts` falla citando el fichero.
- E2E/emulador: no aplica (sin UI ni rutas).

## Evidence To Capture

- Recuentos de `./init.sh` y `npx jest src/engine`; resultado de las cuatro negativas con sha256; `git diff --stat` de tests previos; `ENGINE_VERSION = '0.5.0'` en `PROGRESS.md`; decisiones del usuario sobre Q1–Q4.

## Validator Checklist

- [ ] Cambios solo en `src/engine/`, docs duraderos, `feature_list.json`, `PROGRESS.md`; `validation.ts`, `errors.ts` y `src/db/` sin diff.
- [ ] Tabla de 9 filas literal y coincidente; propiedad de completaciones presente.
- [ ] Salida solo códigos: sin años/edades, nombre de práctica, prosa ni cifras; claves exactas.
- [ ] R5 no lee `isStatusQuo` ni otras Opciones ni depende de R1–R4; R1–R4 intactos salvo versión.
- [ ] `null` nunca descarta la Señal (negativa 1 falla); `EngineInputError` sin códigos nuevos.
- [ ] Docs duraderos actualizados; `./init.sh` exit 0; evidencia registrada.

## Open Questions (para el usuario antes de implementar)

- **Q1 (posible conflicto) — ¿basta la novedad, o hace falta un equivalente longevo?** `CONTEXT.md` define Lindy como preferencia general por lo longevo frente a novedades; la regla 5 exige "novedad sin historial **frente a** una práctica longeva equivalente". **A (recomendada, la que fija esta spec)**: letra de la regla, dos hechos; una novedad sin equivalente longevo no recibe Señal. **B**: Señal con solo `reliesOnUntestedNovelty` (el segundo hecho sería informativo; Señal más frecuente). **C**: dos hechos, pero el equivalente se infiere de otra Opción (p. ej. el statu quo), con dependencia entre Opciones (contradice el precedente R4/Q1-A).
- **Q2 (forma del hecho) — la tabla de entidades dice un hecho "novedad vs práctica longeva"; `facts.ts` tiene dos booleanos provisionales.** **A (recomendada)**: dos booleanos `reliesOnUntestedNovelty`/`longStandingAlternativeExists`, nombres actuales (renombrar obligaría a tocar los helpers de los cuatro tests previos), sin antigüedad numérica. **B**: una categoría única (p. ej. `lindyStance: 'novelty_vs_long_standing' | 'no_novelty' | 'no_equivalent'`), que exige cambiar `OptionFacts` y los tests previos. **C**: añadir una antigüedad cualitativa (`historyLength: 'none'|'short'|'long'`) — más precisión, más fricción en el formulario.
- **Q3 (política de duda)** — esta spec fija "Señal por duda" (precedente R3/R4 y `CONSTRAINTS.md`; el dominio no dice lo contrario). Efecto: sin los dos hechos declarados, toda Opción, también el statu quo, recibe Señal Lindy `byDoubt`, y Lindy se suma a Barbell y Via Negativa por duda en la misma Opción. Alternativa: Señal solo con hechos firmes (menos ruido; `null` dejaría de ser conservador y rompería la coherencia de R3–R5). Recomendación: mantener la duda y mitigar en `facts-manual-form`/prompt y con texto `byDoubt` en la UI.
- **Q4 (sin ejemplo en el dominio)** — `docs/domain-model.md` no tiene escenario Lindy. Recomendación: añadir uno breve y sin cifras (p. ej. "¿Gestiono mis ahorros con una app recién lanzada o con un fondo indexado clásico?" → si se declaran ambos hechos, Señal Lindy; el Motor no nombra la práctica longeva). Alternativa: dejarlo solo en la Concreción.
