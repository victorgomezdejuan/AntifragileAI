# Feature Implementation Spec: El Motor emite la Señal Via Negativa

## Source Feature

- `id`: engine-via-negativa-signal
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`)
- `status`: not_started (al planificar, 2026-11-24; HEAD 91eb118, árbol limpio, `ENGINE_VERSION = '0.3.0'`)
- `source`: `feature_list.json` (verificación: "Tests unitarios de la regla 4 de docs/domain-model.md"; nota: "La Opción de statu quo cuenta como posible alternativa por sustracción.")
- Consumidores posteriores: `evaluation-screen` (muestra la Señal con texto de plantilla "¿qué puedes quitar primero?") y `llm-proxy-extraction`/`facts-manual-form` (rellenan los dos hechos). Esta feature **solo** produce la Señal.

## Goal

Implementar la **regla 4 (Via Negativa)** de `docs/domain-model.md` en `src/engine/`: para cada Opción, emitir una **Señal Via Negativa** cuando la Opción añade complejidad/compromisos y existe una alternativa por sustracción (incluido "statu quo + una eliminación"). La Señal es un código con motivos legibles por máquina. El Motor **nunca** redacta ni elige la alternativa sustractiva (p. ej. "reducir gastos fijos primero"): eso es texto del usuario/LLM y de la UI.

## Decisiones

- **Hechos que lee R4** (y solo estos, que pasan de provisionales a **estables**): `addsComplexity: boolean | null` y `subtractiveAlternativeExists: boolean | null`, ambos **por Opción**. Semántica (para docs y para `facts-manual-form`/prompt del LLM):
  - `addsComplexity`: la Opción añade complejidad, compromisos, dependencias o puntos únicos de fallo respecto a la situación actual (`true`), no los añade (`false`), no declarado (`null`).
  - `subtractiveAlternativeExists`: existe una vía por sustracción para esta Opción: quitar algo (gasto, dependencia, compromiso, punto único de fallo) que persigue el mismo objetivo o reduce la vulnerabilidad antes de o en lugar de la Opción. **Incluye "mantener el statu quo con una eliminación"** (p. ej. "reducir gastos fijos primero" frente a "dejar el empleo para emprender"). `true` / `false` / `null`.
- **Predicado firme**: `fires = addsComplexity === true && subtractiveAlternativeExists === true`.
- **Statu quo (ver Q1)**: R4 **no** lee `isStatusQuo` ni mira otras Opciones del Dilema. La mera presencia de la Opción de statu quo **no** cuenta como alternativa sustractiva; el statu quo cuenta solo si se declara "con una eliminación", y eso se captura en `subtractiveAlternativeExists = true` de la Opción que añade complejidad. El statu quo se evalúa como cualquier Opción (sin caso especial), igual que en R1–R3.
- **Duda (`null`)**, nunca por defecto, misma semántica de completaciones que R3: la Señal es un aviso de prudencia barato, así que se emite si **alguna** forma de completar los `null` la dispararía; `byDoubt = true` si hay algún `null`. Si un hecho declarado la excluye (`false`), no hay Señal, haya o no `null`. `byDoubt ⇒ signal`. (Ver Q3: alternativa "solo con hechos firmes".)
- **Independiente de R1–R3**: no llama a `classifyReversibility`/`classifyAsymmetry`/`classifyBarbell` ni consume su salida; no lee `reversibility`, `reversalCost`, `ruinRisk`, `ruinDomains`, `lMax`, `upside`, `isStatusQuo`, textos, `candidateAssumptions` ni campos R5–R6. Puede coexistir con Ventana, perfil cóncavo y Barbell; la composición y la prioridad de presentación quedan para `evaluation-screen`.
- **Todas las Opciones recibidas**, en orden de entrada; sin agregación al Dilema.
- **Errores**: sin códigos nuevos; nuevos nombres de campo `addsComplexity` y `subtractiveAlternativeExists` en `invalid_fact_value` (mensaje sin el valor).
- **Versión**: `ENGINE_VERSION` `0.3.0` → **`0.4.0`** (minor: se añade una regla). R1–R3 no cambian salvo `engineVersion`.

### Salida (`src/engine/viaNegativa.ts`)

```ts
export type ViaNegativaReason =
  | 'adds_complexity' | 'no_added_complexity' | 'adds_complexity_unknown'
  | 'subtractive_alternative' | 'no_subtractive_alternative' | 'subtractive_alternative_unknown';

export interface OptionViaNegativa {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (complejidad, alternativa sustractiva), sin duplicados, nunca vacío. */
  readonly reasons: readonly ViaNegativaReason[];
}
export interface ViaNegativaSignal {
  readonly code: 'via_negativa';
  readonly optionId: number;
  readonly byDoubt: boolean;
}
export interface ViaNegativaEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionViaNegativa[]; // mismo orden que la entrada
  readonly signals: readonly ViaNegativaSignal[]; // una por Opción con signal, mismo orden
}
export function classifyOptionViaNegativa(facts: OptionFacts): OptionViaNegativa;
export function classifyViaNegativa(hechos: HechosExtraidos): ViaNegativaEvaluation;
```

Exactamente esas claves (test con `Object.keys`). Sin números (salvo `optionId` y `engineVersion`), porcentajes, prosa, texto de alternativa ni referencia a otra Opción (no hay `alternativeOptionId`).

### Algoritmo por Opción

1. Validar (ver Validación).
2. Excluyentes en orden canónico: `addsComplexity === false` → `no_added_complexity`; `subtractiveAlternativeExists === false` → `no_subtractive_alternative`. Si hay alguno: `signal false`, `byDoubt false`, `reasons` = excluyentes.
3. Si no: `signal true`; `reasons` = exactamente 2: `adds_complexity`|`adds_complexity_unknown`, `subtractive_alternative`|`subtractive_alternative_unknown`; `byDoubt` = alguno es `*_unknown`.

### Tabla de decisión completa (9 filas = 3 × 3)

| addsComplexity | subtractiveAlternativeExists | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- |
| true | true | true | false | adds_complexity, subtractive_alternative |
| true | null | true | true | adds_complexity, subtractive_alternative_unknown |
| null | true | true | true | adds_complexity_unknown, subtractive_alternative |
| null | null | true | true | adds_complexity_unknown, subtractive_alternative_unknown |
| false | true | false | false | no_added_complexity |
| false | null | false | false | no_added_complexity |
| true | false | false | false | no_subtractive_alternative |
| null | false | false | false | no_subtractive_alternative |
| false | false | false | false | no_added_complexity, no_subtractive_alternative |

Recuento: 4 con Señal (1 firme + 3 por duda), 5 sin Señal.

### Validación

- Sobre y base con `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`) sin cambiar su comportamiento.
- R4 por Opción, en este orden: base → `addsComplexity` ∈ {`true`, `false`, `null`} → `subtractiveAlternativeExists` ∈ {`true`, `false`, `null`}. `undefined`, `'true'`, `0`/`1` → `invalid_fact_value: <campo>`. Patrón igual al de `ruinRisk` en `reversibility.ts` (`!== null && typeof !== 'boolean'`), duplicado en `viaNegativa.ts` (no se toca `reversibility.ts`). Se permite añadir a `validation.ts` un helper nuevo (`isNullableBoolean`) solo si no cambia ninguna función existente.
- R4 **no** valida `lMax`, `upside`, `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains` ni R5–R6. R1–R3 **no** pasan a validar los campos R4.

## Non-Goals

- Generar, elegir o redactar la alternativa sustractiva; textos "¿qué puedes quitar primero?"; claves i18n; UI (`evaluation-screen`).
- Inferir la alternativa desde la Opción de statu quo u otras Opciones (Q1, opciones B/C).
- Prompt/esquema del LLM, formulario de Hechos, persistencia (`src/db/` sin cambios).
- Reglas 5–6; composición `evaluate()` de R1–R6; dependencias nuevas.

## Job Story

Cuando he confirmado los Hechos y una Opción me añade compromisos aunque podría conseguir algo parecido quitando algo,
quiero que el Motor me lo señale,
para preguntarme qué puedo quitar primero antes de añadir.

## Acceptance Scenarios

### Scenario 1: Señal firme (ejemplo 2 del dominio)
Given Hechos confirmados con Opción 2 "dejar el empleo para emprender" (`addsComplexity true`, `subtractiveAlternativeExists true`) y statu quo 1 (`false`, `null`)
When se llama `classifyViaNegativa`
Then Opción 2: `signal true`, `byDoubt false`, `['adds_complexity','subtractive_alternative']`; statu quo: `signal false`, `['no_added_complexity']`; `signals = [{ code: 'via_negativa', optionId: 2, byDoubt: false }]`; `engineVersion = '0.4.0'`.

### Scenario 2: Negativos
Given Opciones `true/false`, `false/true`, `false/false`
When se clasifican
Then ninguna tiene Señal, `reasons` según la tabla, `signals = []`.

### Scenario 3: Duda
Given Opciones `null/null`, `true/null`, `null/false`
When se clasifican
Then las dos primeras tienen Señal con `byDoubt true`; la tercera no (`['no_subtractive_alternative']`).

### Scenario 4: Entrada rechazada
Given `confirmedByUser false`, `options` vacío, `optionId` duplicado/0/1.5/'1', `addsComplexity: 'yes'`/`1`/`undefined` (cast), `subtractiveAlternativeExists: 'no'`/`0`
When se llama `classifyViaNegativa` / `classifyOptionViaNegativa`
Then lanza `EngineInputError` con el código correcto y mensaje exacto `invalid_fact_value: <campo>`; y `lMax: null`, `upside.shape: 'huge'`, `ruinRisk: 'yes'` **no** lanzan en R4.

### Scenario 5: Independencia, determinismo, no regresión
Given la misma entrada congelada en profundidad
When se clasifica dos veces, o variando solo `isStatusQuo`, campos R1–R3, textos, `candidateAssumptions` o R5–R6, o reordenando las Opciones
Then la salida de cada Opción es idéntica (y el orden sigue a la entrada), la entrada no se muta; R1–R3 devuelven lo mismo salvo `engineVersion '0.4.0'` y aceptan `addsComplexity: 'yes'`; `purity.test.ts` sigue verde.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (8 `accepted`, 24 suites / 406 tests, motor `0.3.0`), `feature_list.json` (entrada, `evaluation-screen`, `facts-manual-form`, `llm-proxy-extraction`).
- `CONTEXT.md` (Via Negativa, Opción de statu quo), `docs/domain-model.md` (regla 4, Hechos "complejidad añadida vs sustracción", ejemplo 2), `docs/build-brief.md`, `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md` (ámbar para Señales; solo referencia).
- `docs/specs/engine-{reversibility-rule,asymmetry-profile,barbell-signal}.md`.
- `src/engine/{facts,validation,errors,version,index,reversibility,barbell}.ts`; `src/engine/__tests__/{facts,purity,barbell}.test.ts` (literales de versión y tests de independencia).

### Existing Patterns To Follow

- Módulo por regla: `validateXOption` privada (`asserts facts is OptionFacts`), `classifyOptionX`, `classifyX` (sobre → map en orden → guarda de duplicados → `signals` filtradas). Cabecera de módulo en español; códigos en inglés minúscula. Ficheros en camelCase (`viaNegativa.ts`).
- Tests: helpers `option()`, `hechos()`, `deepFreeze()` como en `barbell.test.ts`; tabla literal + bucles de propiedades.

### Current Gaps

- Campos R4 provisionales y sin validar. Literales `'0.3.0'`: `facts.test.ts:40,42`, `asymmetry.test.ts:256,486`, `barbell.test.ts:289,540,542`.

## Technical Approach

Nuevo módulo puro `src/engine/viaNegativa.ts` con condiciones explícitas (sin tablas en producción), sin estado; export en `index.ts`. Única modificación permitida en tests previos: los literales `'0.3.0'` → `'0.4.0'` (y el título del test en `facts.test.ts`). Escribir ficheros con el editor, no con heredocs/`sed` que puedan inyectar caracteres de control.

## Expected File Changes

- `src/engine/viaNegativa.ts` — create.
- `src/engine/facts.ts` — modify (solo comentarios): R4 estable con la semántica de arriba; provisionales solo R5–R6.
- `src/engine/version.ts` — modify: `'0.4.0'`, comentario `0.4.0: + regla 4 (Via Negativa)`.
- `src/engine/index.ts` — modify: `export * from './viaNegativa'`.
- `src/engine/validation.ts` — modify solo si se añade el helper opcional.
- `src/engine/__tests__/viaNegativa.test.ts` — create.
- `src/engine/__tests__/{facts,asymmetry,barbell}.test.ts` — modify, solo literales de versión.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modify por el implementador.

## Visual Design Impact

- UI involved: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `viaNegativa.ts`; `ENGINE_VERSION` `0.4.0`; campos R4 estables (provisionales solo R5–R6); estado "reglas 1–4".
- `CONSTRAINTS.md`: update — ampliar la regla de `null` con R4 (Señal por duda si alguna completación la dispara) y añadir **MUST NOT** generar en el Motor texto de alternativas ni de preguntas (la alternativa sustractiva la redacta el usuario/LLM; la pregunta es plantilla de UI).
- `AGENTS.md`: not needed.
- `docs/domain-model.md`: update regla 4 con "Concreción (`engine-via-negativa-signal`, motor `0.4.0`)": hechos, semántica, statu quo, duda, códigos, Señal `via_negativa` por Opción sin agregación; aclarar en el ejemplo 2 que "(reducir gastos fijos primero)" es la alternativa declarada/redactada, no generada por el Motor (Q2).
- `docs/risks-and-open-questions.md`: Decided "Hechos y duda de la regla 4" + decisión de Q1/Q3 tomada por el usuario; riesgo de Señales Via Negativa por duda ruidosas (mitigación en `facts-manual-form`/prompt y `byDoubt` en UI, no relajar el Motor).

## Implementation Plan

1. `viaNegativa.ts` + export + `version.ts` `0.4.0`; actualizar literales de versión; `npx jest src/engine` con todos los previos en verde.
2. `viaNegativa.test.ts` completo; `./init.sh`.
3. Negativas temporales; revertir.
4. Docs duraderos y evidencia.

## Implementation Tasks

- [ ] `classifyOptionViaNegativa` / `classifyViaNegativa` con validación de R4.
- [ ] Tabla literal de **9 filas** escrita a mano + cobertura de las 9 combinaciones sin repetir + recuento 4/5.
- [ ] Propiedades en bucle: (a) firme ⟺ `true/true`; (b) `signal` ⟺ alguna completación sin `null` es firme; (c) `byDoubt` ⟺ `signal` y no firme; (d) monotonía: cambiar un hecho conocido por `null` nunca quita la Señal; (e) `reasons` no vacío, sin duplicados, orden canónico; con Señal exactamente 2; sin Señal solo `no_*`; (f) `isStatusQuo`, R1–R3, R5–R6 y textos no alteran la salida.
- [ ] Dilema: escenarios 1–3, statu quo con Señal si sus hechos la disparan, orden de `options`/`signals`, `Object.keys` exactos, `JSON.stringify` sin dígitos ni `%` fuera de `optionId`/`engineVersion`.
- [ ] Escenarios 4–5 (incluida la no regresión de R1–R3 con campo R4 inválido).
- [ ] Docs duraderos.

## Verification Plan

- `npx jest src/engine` — 6 suites en verde; `reversibility.test.ts` y `purity.test.ts` sin diff; los demás solo con el cambio de versión (`git diff`).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 406 tests previos + nuevos.
- Negativas de lógica (temporales en `viaNegativa.ts`; revertir y registrar sha256 idéntico): (1) `null` tratado como `false` → fallan las 3 filas por duda y (b)/(d); (2) ignorar `subtractiveAlternativeExists` → fallan filas `*/false` y (a); (3) caso especial `if (facts.isStatusQuo) signal = false` → fallan (f) y el test de statu quo con Señal.
- Negativa de pureza: `Date.now()` en `viaNegativa.ts` → `purity.test.ts` falla citando el fichero.
- E2E/emulador: no aplica.

## Evidence To Capture

- Recuentos de `./init.sh` y `npx jest src/engine`; resultado de las cuatro negativas con sha256; `git diff --stat` de tests previos; `ENGINE_VERSION = '0.4.0'` en `PROGRESS.md`.

## Validator Checklist

- [ ] Cambios solo en `src/engine/`, docs duraderos, `feature_list.json`, `PROGRESS.md`.
- [ ] Tabla de 9 filas literal y coincidente; propiedad de completaciones presente.
- [ ] Salida solo códigos: sin texto de alternativa, prosa ni cifras; claves exactas.
- [ ] R4 no lee `isStatusQuo` ni otras Opciones ni depende de R1–R3; R1–R3 intactos salvo versión.
- [ ] `null` nunca descarta la Señal (negativa 1 falla); `EngineInputError` sin códigos nuevos.
- [ ] Docs duraderos actualizados; `./init.sh` exit 0; evidencia registrada.

## Open Questions (para el usuario antes de implementar)

- **Q1 (conflicto, bloqueante suave) — ¿cuenta el statu quo como alternativa sustractiva?** La nota de la feature dice "La Opción de statu quo cuenta como **posible** alternativa por sustracción"; la regla 4 dice "(o el statu quo **con una eliminación**)". Como todo Dilema incluye siempre un statu quo, leer la nota literalmente haría `subtractiveAlternativeExists` redundante y la Señal equivaldría a `addsComplexity`. Opciones: **A (recomendada, la que fija esta spec)**: hecho por Opción declarado; el statu quo cuenta solo "con una eliminación" y se refleja en `subtractiveAlternativeExists = true`; el Motor no mira otras Opciones. **B**: la presencia de un statu quo basta → Señal ⟺ `addsComplexity` en Opciones no statu quo (contradice "con una eliminación" y genera Señal casi siempre). **C**: añadir un hecho al statu quo (`removalAvailable`) y disparar si la Opción añade complejidad y (su alternativa propia o el statu quo tiene eliminación) — dependencia entre Opciones y un campo nuevo. Si se elige A, corregir la nota de `feature_list.json` para alinearla.
- **Q2 (redacción) — ejemplo 2**: "el Motor señala Via Negativa (reducir gastos fijos primero)" sugiere que el Motor nombra la alternativa. Con A la regla y el ejemplo son coherentes si los hechos se declaran, pero el texto entre paréntesis lo redacta el usuario/LLM. Recomendación: reformular el ejemplo ("…señala Via Negativa; la alternativa declarada, p. ej. reducir gastos fijos primero, se muestra como pregunta").
- **Q3 (política de duda)** — esta spec fija "Señal por duda" (coherente con R3 y `CONSTRAINTS.md`). Efecto: sin los dos hechos declarados, toda Opción (también el statu quo) recibe Señal `byDoubt`. Alternativa: Señal solo con hechos firmes (menos ruido, pero `null` dejaría de ser conservador). Recomendación: mantener la duda y mitigar en `facts-manual-form`/prompt del LLM y con texto distinto para `byDoubt`.
