# Feature Implementation Spec: El Motor señala asimetría de Skin in the Game

## Source Feature

- `id`: engine-skin-in-the-game-warning (id estable; se conserva aunque la salida sea una Señal, ver Q1)
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`)
- `status`: not_started (al planificar, 2026-11-25; HEAD ec3a342, árbol limpio, `ENGINE_VERSION = '0.5.0'`)
- `source`: `feature_list.json` (verificación: "Tests unitarios de la regla 6 de docs/domain-model.md"; `notes` vacío al planificar)
- Consumidores posteriores: `evaluation-screen` (muestra la Señal con texto de plantilla i18n) y `llm-proxy-extraction`/`facts-manual-form` (rellenan los dos hechos). Esta feature **solo** produce la Señal. Es la **última regla** del Motor: tras ella `OptionFacts` no tiene campos provisionales.

## Goal

Implementar la **regla 6 (Skin in the Game)** de `docs/domain-model.md` en `src/engine/`: para cada Opción, emitir una **Señal de Skin in the Game** cuando las consecuencias recaen sobre otros que el decisor no asume, o cuando la Opción se basa en consejo de quien no asume consecuencias. La salida son códigos legibles por máquina; el Motor nunca redacta texto, nombra personas ni emite cifras.

## Decisiones

Las preguntas abiertas Q1–Q3 están resueltas (ver "Open Questions (resueltas)").

- **Tipo de salida (Q1 = B, Señal)**: **Señal** (`signal`), como R3–R5 y con la forma de `LindySignal`: lista `signals` y código `'skin_in_the_game'`. Coherente con `CONTEXT.md` ("Señal Heurística": asociada a una de las cinco heurísticas, incluida Skin in the Game), `docs/build-brief.md` (cinco heurísticas) y `DESIGN.md` (ámbar para Señales, incl. Skin in the Game). En el Motor "Aviso" queda reservado a condiciones de riesgo de daño (Aviso cóncavo de R2). Se actualizan la regla 6 y el escenario 5 de `docs/domain-model.md` y el título y `user_visible_behavior` de la entrada en `feature_list.json` (el id no cambia). Las funciones conservan sus nombres.
- **Hechos que lee R6** (y solo estos; pasan de provisionales a **estables**, con sus nombres actuales para no tocar los helpers `option()` de los seis tests previos), ambos **por Opción**:
  - `affectsOthers` **(Q2 = B)**: las consecuencias de la Opción recaen sobre otras personas y el decisor **no** las asume en medida comparable (decide por otros o recomienda sin arriesgar nada) → `true`; el decisor asume las consecuencias que impone (o nadie más se ve afectado) → `false`; no declarado → `null`. Que la decisión "afecte" a la familia no basta si el decisor comparte el riesgo.
  - `reliesOnAdviceWithoutSkin`: la Opción se basa en consejo o recomendación de alguien que no asume consecuencias si sale mal (`true`/`false`/`null`).
- **Predicado firme**: `affectsOthers === true || reliesOnAdviceWithoutSkin === true` (regla: "o").
- **Duda (`null`) (Q3)**, nunca por defecto, igual que R3–R5 (`CONSTRAINTS.md`): Señal si **alguna** completación de los `null` la dispararía, es decir, salvo que ambos hechos sean `false`. `byDoubt = true` si hay Señal y **alguna** completación no la dispararía (equivale a: ningún hecho es `true`). Un `true` hace la Señal firme aunque el otro sea `null`. `byDoubt ⇒ signal`.
- **Motivos**: con Señal, un código por cada hecho **no** declarado `false` (`true` → firme, `null` → `_unknown`), en orden canónico (afectados, consejo); sin Señal, exactamente los dos `no_*`. Nunca vacío, sin duplicados.
- **Statu quo**: sin caso especial; R6 no lee `isStatusQuo` (no actuar también puede imponer consecuencias a otros).
- **Independiente de R1–R5**: no llama a sus funciones ni lee `reversibility`, `reversalCost`, `ruinRisk`, `ruinDomains`, `lMax`, `upside`, `addsComplexity`, `subtractiveAlternativeExists`, `reliesOnUntestedNovelty`, `longStandingAlternativeExists`, textos ni `candidateAssumptions`. Composición y prioridad de presentación: `evaluation-screen`.
- **Todas las Opciones recibidas**, en orden de entrada; sin agregación al Dilema ni referencias entre Opciones.
- **Errores**: sin códigos nuevos; nuevos nombres de campo `affectsOthers` y `reliesOnAdviceWithoutSkin` en `invalid_fact_value`. `validation.ts` y `errors.ts` sin cambios.
- **Versión**: `ENGINE_VERSION` `0.5.0` → **`0.6.0`** (minor: se añade una regla). R1–R5 no cambian salvo `engineVersion`.
- **`facts.ts` sin provisionales**: tras esta feature todos los campos de `OptionFacts` son estables (`ruinDomains` sigue siendo informativo). Se actualiza el comentario de cabecera y los de R6.

### Salida (`src/engine/skinInTheGame.ts`)

```ts
export type SkinInTheGameReason =
  | 'affects_others' | 'no_others_affected' | 'affects_others_unknown'
  | 'advice_without_skin' | 'no_advice_without_skin' | 'advice_without_skin_unknown';

export interface OptionSkinInTheGame {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (afectados, consejo), sin duplicados, nunca vacío. */
  readonly reasons: readonly SkinInTheGameReason[];
}
export interface SkinInTheGameSignal { readonly code: 'skin_in_the_game'; readonly optionId: number; readonly byDoubt: boolean; }
export interface SkinInTheGameEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionSkinInTheGame[]; // mismo orden que la entrada
  readonly signals: readonly SkinInTheGameSignal[]; // una por Opción con signal, mismo orden
}
export function classifyOptionSkinInTheGame(facts: OptionFacts): OptionSkinInTheGame;
export function classifySkinInTheGame(hechos: HechosExtraidos): SkinInTheGameEvaluation;
```

Exactamente esas claves (test con `Object.keys`). Sin números (salvo `optionId` y `engineVersion`), porcentajes, prosa, nombres de personas/asesores ni referencias a otra Opción.

### Algoritmo por Opción

1. Validar (ver Validación).
2. Si ambos hechos son `false`: `signal false`, `byDoubt false`, `reasons = ['no_others_affected', 'no_advice_without_skin']`.
3. Si no: `signal true`; `reasons` = para cada hecho en orden canónico que no sea `false`, su código firme (`true`) o `_unknown` (`null`); `byDoubt` = ningún hecho es `true`.

### Tabla de decisión completa (9 filas = 3 × 3)

| affectsOthers | reliesOnAdviceWithoutSkin | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- |
| true | true | true | false | affects_others, advice_without_skin |
| true | false | true | false | affects_others |
| true | null | true | false | affects_others, advice_without_skin_unknown |
| false | true | true | false | advice_without_skin |
| null | true | true | false | affects_others_unknown, advice_without_skin |
| null | null | true | true | affects_others_unknown, advice_without_skin_unknown |
| null | false | true | true | affects_others_unknown |
| false | null | true | true | advice_without_skin_unknown |
| false | false | false | false | no_others_affected, no_advice_without_skin |

Recuento: 8 con Señal (5 firmes + 3 por duda), 1 sin Señal.

### Validación

- Sobre y base con `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`), sin modificarlo.
- R6 por Opción, en este orden: base → `affectsOthers` ∈ {`true`, `false`, `null`} → `reliesOnAdviceWithoutSkin` ∈ {`true`, `false`, `null`}. `undefined`, `'true'`, `'yes'`, `0`/`1` → `invalid_fact_value: <campo>`. Patrón `!== null && typeof !== 'boolean'` duplicado en `skinInTheGame.ts` como en `lindy.ts`.
- R6 **no** valida campos de R1–R5; R1–R5 **no** pasan a validar los de R6 (los tests previos ya pasan `affectsOthers: 'yes'` a R5 y debe seguir sin lanzar).

## Non-Goals

- Textos de la Señal, claves i18n, color o chip, UI (`evaluation-screen`); quién es el afectado o el asesor (texto del usuario/LLM).
- Inferir los hechos desde el texto del Dilema o desde otras Opciones; prompt/esquema del LLM; formulario de Hechos; persistencia (`src/db/` sin cambios).
- Composición `evaluate()` de R1–R6; dependencias nuevas; cambios en `validation.ts`/`errors.ts`; renombrar campos de `OptionFacts`; renombrar el id de la feature.

## Job Story

Cuando he confirmado los Hechos y una Opción impone consecuencias a otros que yo no asumo, o se apoya en el consejo de alguien que no arriesga nada,
quiero que el Motor me lo señale,
para reconsiderar la asimetría entre quien decide y quien paga.

## Acceptance Scenarios

### Scenario 1: Señal firme por afectados (escenario 5 del dominio)
Given Hechos confirmados para "¿Recomiendo a mi hermano invertir en X?": Opción 2 "recomendarle invertir" (`affectsOthers true`, `reliesOnAdviceWithoutSkin false`) y statu quo 1 (`false`, `false`)
When se llama `classifySkinInTheGame`
Then Opción 2: `signal true`, `byDoubt false`, `['affects_others']`; statu quo: `signal false`, `['no_others_affected','no_advice_without_skin']`; `signals = [{ code: 'skin_in_the_game', optionId: 2, byDoubt: false }]`; `engineVersion = '0.6.0'`.

### Scenario 2: Señal firme por consejo
Given una Opción `false/true` y otra `null/true`
When se clasifican
Then ambas tienen Señal con `byDoubt false` y `reasons` según la tabla.

### Scenario 3: Duda
Given Opciones `null/null`, `null/false`, `false/null`, `false/false`
When se clasifican
Then las tres primeras tienen Señal con `byDoubt true`; la cuarta no; `signals` en orden de entrada con 3 elementos.

### Scenario 4: Entrada rechazada
Given `confirmedByUser false`, `options` vacío, `optionId` duplicado/0/1.5/'1', `affectsOthers: 'yes'`/`1`/`undefined` (cast), `reliesOnAdviceWithoutSkin: 'no'`/`0`
When se llama `classifySkinInTheGame` / `classifyOptionSkinInTheGame`
Then lanza `EngineInputError` con el código correcto y mensaje exacto `invalid_fact_value: <campo>` (afectados antes que consejo); y `lMax: null`, `upside.shape: 'huge'`, `ruinRisk: 'yes'`, `reliesOnUntestedNovelty: 'yes'` **no** lanzan en R6.

### Scenario 5: Independencia, determinismo, no regresión
Given la misma entrada congelada en profundidad
When se clasifica dos veces, o variando solo `isStatusQuo`, campos R1–R5, textos o `candidateAssumptions`, o reordenando las Opciones
Then la salida de cada Opción es idéntica (orden según la entrada) y la entrada no se muta; R1–R5 devuelven lo mismo salvo `engineVersion '0.6.0'` y aceptan `reliesOnAdviceWithoutSkin: 'yes'`; `purity.test.ts` sigue verde.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (10 `accepted`, 26 suites / 498 tests, motor `0.5.0`), `feature_list.json` (entrada, `evaluation-screen`).
- `CONTEXT.md` (Evaluación, Señal Heurística, Skin in the Game), `docs/domain-model.md` (tabla de entidades, regla 6, escenario 5), `docs/build-brief.md` ("cinco heurísticas"), `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md` (ámbar para Señales "incl. Skin in the Game" y avisos no críticos; solo referencia).
- `docs/specs/engine-{reversibility-rule,asymmetry-profile,barbell-signal,via-negativa-signal,lindy-signal}.md`.
- `src/engine/{facts,validation,errors,version,index,asymmetry,lindy}.ts`; `src/engine/__tests__/facts.test.ts`; grep de literales `'0.5.0'` y de campos R6 en todos los tests; `src/db/testing/fixtures.ts` (no usa código de Skin in the Game).

### Existing Patterns To Follow

- Módulo por regla idéntico a `lindy.ts`: `validateSkinInTheGameOption` privada (`asserts facts is OptionFacts`), función por Opción, función de Dilema (sobre → map en orden → guarda de duplicados → `signals` filtradas). Forma de Señal como `LindySignal`. Cabecera en español; códigos en inglés minúscula.
- Tests como `lindy.test.ts`: helpers `option()`, `hechos()`, `deepFreeze()`; `TABLE` literal escrita a mano, `COMBOS`, `CANONICAL`, `completions()`, propiedades en bucle.

### Current Gaps

- Campos R6 provisionales y sin validar. Literales `'0.5.0'` a cambiar: `facts.test.ts:40,42` (título y valor), `asymmetry.test.ts:256,486`, `barbell.test.ts:289,540,542`, `viaNegativa.test.ts:225,227,535,536,537`, `lindy.test.ts:230,232,558`. `reversibility.test.ts` y `purity.test.ts` sin literal.

## Technical Approach

Nuevo módulo puro `src/engine/skinInTheGame.ts` con condiciones explícitas (sin tablas en producción), sin estado; export en `index.ts`. Única modificación en tests previos: literales `'0.5.0'` → `'0.6.0'`. Escribir ficheros con Write/Edit, no con heredocs/`sed` (inyectaron caracteres de control antes).

## Expected File Changes

- `src/engine/skinInTheGame.ts` — create.
- `src/engine/facts.ts` — modify (solo comentarios): R6 estable con la semántica de arriba; cabecera "todos los campos son estables".
- `src/engine/version.ts` — modify: `'0.6.0'`, comentario `0.6.0: + regla 6 (Skin in the Game)`.
- `src/engine/index.ts` — modify: `export * from './skinInTheGame'`.
- `src/engine/__tests__/skinInTheGame.test.ts` — create.
- `src/engine/__tests__/{facts,asymmetry,barbell,viaNegativa,lindy}.test.ts` — modify, solo literales de versión.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify. `CONTEXT.md`: sin cambios por Q1; por Q2 solo si su redacción no encaja (hoy dice "decide por otros sin asumir riesgo", que ya coincide con B).
- `feature_list.json`, `PROGRESS.md` — modify por el implementador (incluye título y `user_visible_behavior` con "Señal").

## Visual Design Impact

- UI involved: no. (Nota para `evaluation-screen`: `DESIGN.md` pinta las Señales Heurísticas, incl. Skin in the Game, en ámbar; nunca coral.)

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `skinInTheGame.ts`; `ENGINE_VERSION` `0.6.0`; `facts.ts` sin campos provisionales; estado "reglas 1–6" y feature en la lista.
- `CONSTRAINTS.md`: update — regla de `null`: "en la regla 6, igual: Señal de Skin in the Game por duda salvo que ambos hechos sean `false`"; regla de texto: el Motor tampoco nombra ni redacta afectados o asesores.
- `AGENTS.md`: not needed.
- `docs/domain-model.md`: update — tabla de entidades (semántica de "afectados ≠ decisor" según Q2 = B); regla 6 redactada como "Señal" con "Concreción (`engine-skin-in-the-game-warning`, motor `0.6.0`)": hechos y semántica, predicado "o", duda, códigos, Señal `skin_in_the_game` por Opción sin agregación, statu quo sin caso especial; escenario 5 concretado como Señal (el usuario declara que la Opción "recomendar invertir" impone consecuencias a su hermano que él no asume → Señal firme; el Motor no nombra al afectado).
- `CONTEXT.md`: sin cambios por Q1 (ya la trata como Señal Heurística); por Q2 solo si hace falta alinear la redacción.
- `docs/risks-and-open-questions.md`: Decided "Hechos y duda de la regla 6" + Q1 (decisión del orquestador delegada por el usuario), Q2 (decisión del usuario), Q3; añadir "Señal de Skin in the Game" a la lista de composición; fila de riesgo "Señales de Skin in the Game por duda casi universales si no se declaran los hechos" (mitigación en `facts-manual-form`/prompt y `byDoubt` en UI, no relajar el Motor).

## Implementation Plan

1. `skinInTheGame.ts` + export + `version.ts` `0.6.0`; literales de versión; `npx jest src/engine` con todo lo previo en verde.
2. `skinInTheGame.test.ts` completo; `./init.sh`.
3. Negativas temporales; revertir y comprobar sha256.
4. Docs duraderos y evidencia.

## Implementation Tasks

- [ ] `classifyOptionSkinInTheGame` / `classifySkinInTheGame` con validación de R6.
- [ ] Tabla literal de **9 filas** escrita a mano + cobertura de las 9 combinaciones sin repetir + recuento 8/1 (5 firmes, 3 por duda).
- [ ] Propiedades en bucle: (a) firme (Señal sin `byDoubt`) ⟺ algún hecho `true`; (b) `signal` ⟺ alguna completación sin `null` dispara el predicado; (c) `byDoubt` ⟺ `signal` y alguna completación no lo dispara; (d) monotonía: cambiar un `false` por `null` nunca quita la Señal, y cambiar un `null` por `true` nunca la quita ni añade `byDoubt`; (e) `reasons` no vacío, sin duplicados, orden canónico; con Señal sin `no_*` y un código por hecho no `false`; sin Señal exactamente los dos `no_*`; (f) `isStatusQuo`, R1–R5 y textos no alteran la salida.
- [ ] Dilema: escenarios 1–3, statu quo con Señal si sus hechos la disparan, orden de `options`/`signals`, reordenación, `Object.keys` exactos, `JSON.stringify` sin dígitos ni `%` fuera de `optionId`/`engineVersion`.
- [ ] Escenarios 4–5 (incluida la no regresión de R1–R5 con campo R6 inválido).
- [ ] Docs duraderos.

## Verification Plan

- `npx jest src/engine` — 8 suites en verde; `reversibility.test.ts` y `purity.test.ts` sin diff; los demás previos solo con el cambio de versión (`git diff`).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 498 tests previos + nuevos (27 suites).
- Negativas de lógica (temporales en `skinInTheGame.ts`; revertir y registrar sha256 del árbol idéntico): (1) `null` tratado como `false` → fallan las 3 filas por duda y (b)/(d); (2) predicado "y" en lugar de "o" → fallan filas `true/false`, `false/true`, (a) y escenarios 1–2; (3) ignorar `reliesOnAdviceWithoutSkin` → fallan filas `false/true`, `false/null`, `null/true` y escenario 2; (4) `if (facts.isStatusQuo)` sin Señal → fallan (f) y el test de statu quo con Señal.
- Negativa de pureza: `Date.now()` en `skinInTheGame.ts` → `purity.test.ts` falla citando el fichero.
- E2E/emulador: no aplica (sin UI ni rutas).

## Evidence To Capture

- Recuentos de `./init.sh` y `npx jest src/engine`; resultado de las cinco negativas con sha256; `git diff --stat` de tests previos; `ENGINE_VERSION = '0.6.0'` y "sin campos provisionales" en `PROGRESS.md`; decisiones sobre Q1–Q3.

## Validator Checklist

- [ ] Cambios solo en `src/engine/`, docs duraderos, `feature_list.json`, `PROGRESS.md` y esta spec; `validation.ts`, `errors.ts`, `app/`, `src/db/`, `src/i18n/`, `package.json` sin diff.
- [ ] Tabla de 9 filas literal y coincidente; propiedad de completaciones presente.
- [ ] Salida solo códigos/booleanos/`optionId`/`engineVersion`; claves exactas (`signal`/`signals`, código `skin_in_the_game`).
- [ ] R6 no lee `isStatusQuo` ni otras Opciones ni depende de R1–R5; R1–R5 intactos salvo versión.
- [ ] `null` nunca descarta la Señal (negativa 1 falla); `EngineInputError` sin códigos nuevos.
- [ ] `facts.ts` declara todos los campos estables; docs duraderos actualizados; `./init.sh` exit 0; evidencia registrada.

## Open Questions (resueltas, 2026-11-25)

- **Q1 — ¿Aviso o Señal?** → **B, Señal** (decisión del orquestador delegada por el usuario). Motivo: `CONTEXT.md` define la Señal Heurística ligada a las cinco heurísticas incl. Skin in the Game; `DESIGN.md` la pinta en ámbar como Señal; `docs/build-brief.md` la lista entre las cinco heurísticas; en este Motor "Aviso" queda reservado a condiciones de riesgo de daño (Aviso cóncavo de R2); Taleb presenta Skin in the Game como filtro heurístico, como Lindy. Renombrado mecánico aplicado en esta spec; se actualizan la regla 6 y el escenario 5 de `docs/domain-model.md` y el título y `user_visible_behavior` de la feature; el id `engine-skin-in-the-game-warning` se conserva porque los ids son estables. Alternativa descartada: A (Aviso en `warnings`, como R2).
- **Q2 — ¿qué significa "afectados ≠ decisor"?** → **B** (decisión del usuario): `affectsOthers = true` solo si las consecuencias recaen sobre otros y el decisor no las asume en medida comparable; se conserva el nombre `affectsOthers` con esta semántica documentada en `facts.ts` y en la tabla de entidades. Descartadas: A (literal: cualquier Opción que afecte a otros) y C (renombrar el campo).
- **Q3 — ruido por duda** → se mantiene la Señal por duda (coherencia con R3–R5); toda Opción sin los dos hechos declarados (también el statu quo) recibe Señal `byDoubt`, solo `false/false` la evita. Riesgo registrado; mitigación en `facts-manual-form`/prompt (pedir ambos hechos) y texto `byDoubt` en la UI.
