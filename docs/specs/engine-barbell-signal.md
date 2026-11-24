# Feature Implementation Spec: El Motor emite la Señal Barbell en opciones intermedias

## Source Feature

- `id`: engine-barbell-signal
- `area`: engine
- `depends_on`: [`engine-asymmetry-profile`] (`accepted`, HEAD f21f259)
- `status`: not_started (al planificar, 2026-11-24)
- `source`: `feature_list.json` (verificación: "Tests unitarios de la regla 3 de docs/domain-model.md, positivos y negativos"; nota: "Barbell a nivel de decisión, nunca de cartera.")
- Consumidores posteriores: `evaluation-screen` (muestra la Señal con texto de plantilla) y `decision-barbell-structure` (la sección opcional parte segura / apuesta convexa aparece solo si la Opción elegida tiene Señal). Esta feature **solo** produce la Señal.

## Goal

Implementar la **regla 3 (Barbell)** de `docs/domain-model.md` en `src/engine/`: para cada Opción, emitir una **Señal Barbell** cuando la Opción es "intermedia" (L_max acotada pero no pequeña y Upside acotado), es decir, el "centro moderado" que conviene partir en un núcleo ultra-seguro y una apuesta pequeña convexa. La Señal es **estructural y cualitativa**: un código y motivos legibles por máquina. El "~90/10" es texto de plantilla de la UI (otras features), **nunca** una cifra calculada ni un reparto recomendado del dinero/tiempo del usuario.

## Decisiones

- **Hechos que lee R3** (y solo estos): `lMax.boundedness`, `lMax.magnitude`, `upside.shape`. No lee `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains`, `isStatusQuo`, textos ni campos R4–R6. La Ruina ya la tratan R1 (Ventana) y R2 (cóncava + Aviso); la Señal puede coexistir con ambas (partir en núcleo seguro sigue siendo pertinente).
- **"No pequeña"** = `lMax.magnitude` ∈ {`medium`, `high`} (categorías declaradas de `LEVEL_VALUES`, sin cifras). Cierra la pregunta abierta "Umbrales del Motor (Barbell)".
- **Predicado firme**: `fires = boundedness === 'bounded' && (magnitude === 'medium' || magnitude === 'high') && shape === 'bounded'`. La magnitud solo es relevante si L_max no es `unbounded` (la magnitud de una pérdida no acotada no tiene sentido; con `unbounded` no se lee ni aparece en `reasons`, aunque sí se valida).
- **Duda (`null`)**, nunca por defecto, con la misma semántica de completaciones que R2. Para una Señal, lo conservador es **no perder un aviso de prudencia**: la Señal se emite si **alguna** forma de completar los `null` la dispararía; `byDoubt = true` si no se dispara con los hechos declarados (hay algún `null`). Si algún hecho declarado la excluye (`unbounded`, magnitud `low`, Upside `open`), no hay Señal, haya o no `null`. `byDoubt ⇒ signal`.
- **Independiente de R1/R2**: recalcula desde `OptionFacts`; no llama a `classifyReversibility`/`classifyAsymmetry` ni consume su salida. La composición queda para `evaluation-screen`. Coherencia comprobada solo en tests (Upside acotado ⇒ nunca convexa en R2).
- **Todas las Opciones recibidas**, incluido el statu quo, sin caso especial (mantener el empleo + apuesta lateral es un Barbell legítimo). Sin agregación al Dilema; "la Opción elegida" la resuelve `decision-barbell-structure` leyendo la Señal de esa Opción.
- **`lMax.magnitude` pasa a estable** (`Level | null`, `LEVEL_VALUES`). Semántica para docs (la UI la redactará `facts-manual-form`): relativa a la situación del usuario; `low` = se absorbe sin consecuencias relevantes, `medium` = duele pero se recupera, `high` = importante pero acotada y recuperable. **No** se añade magnitud de Upside ("U >> L" sigue diferido a beta).
- **Errores**: sin códigos nuevos; nuevo nombre de campo `lMax.magnitude` en `invalid_fact_value` (mensaje sin el valor).
- **Versión**: `ENGINE_VERSION` `0.2.0` → **`0.3.0`** (minor: se añade una regla). R1 y R2 no cambian salvo `engineVersion`.

### Salida (`src/engine/barbell.ts`)

```ts
export type BarbellReason =
  | 'l_max_bounded' | 'l_max_unbounded' | 'l_max_unknown'
  | 'l_max_magnitude_low' | 'l_max_magnitude_medium' | 'l_max_magnitude_high' | 'l_max_magnitude_unknown'
  | 'upside_bounded' | 'upside_open' | 'upside_unknown';

export interface OptionBarbell {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (L_max acotada, magnitud, Upside), sin duplicados, nunca vacío. */
  readonly reasons: readonly BarbellReason[];
}
export interface BarbellSignal {
  readonly code: 'barbell';
  readonly optionId: number;
  readonly byDoubt: boolean;
}
export interface BarbellEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionBarbell[]; // mismo orden que la entrada
  readonly signals: readonly BarbellSignal[]; // una por Opción con signal, mismo orden
}
export function classifyOptionBarbell(facts: OptionFacts): OptionBarbell;
export function classifyBarbell(hechos: HechosExtraidos): BarbellEvaluation;
```

Exactamente esas claves (test con `Object.keys`). Ningún número (salvo `optionId` y `engineVersion`), porcentaje, ratio ni prosa; en particular, nada de `90`, `10` ni `0.9`.

### Algoritmo por Opción

1. Validar (ver Validación).
2. Con Señal (ningún hecho declarado la excluye): `reasons` = 3 códigos, uno por hecho: `l_max_bounded`|`l_max_unknown`, `l_max_magnitude_medium`|`_high`|`_unknown`, `upside_bounded`|`upside_unknown`. `byDoubt` = alguno es `*_unknown`.
3. Sin Señal: `reasons` = solo los hechos declarados que la excluyen, en orden canónico: `l_max_unbounded`; `l_max_magnitude_low` (solo si L_max no es `unbounded`); `upside_open`. `byDoubt = false`.

### Tabla de decisión completa (36 filas = 3 × 4 × 3)

`[boundedness, magnitude, shape] → signal, byDoubt, reasons` (`*` = cualquier valor del campo; el test escribe las 36 filas expandidas a mano):

| boundedness | magnitude | shape | signal | byDoubt | reasons |
| --- | --- | --- | --- | --- | --- |
| bounded | medium | bounded | true | false | l_max_bounded, l_max_magnitude_medium, upside_bounded |
| bounded | high | bounded | true | false | l_max_bounded, l_max_magnitude_high, upside_bounded |
| bounded | medium / high | null | true | true | l_max_bounded, l_max_magnitude_{medium,high}, upside_unknown |
| bounded | null | bounded / null | true | true | l_max_bounded, l_max_magnitude_unknown, upside_{bounded,unknown} |
| null | medium / high / null | bounded / null | true | true | l_max_unknown, l_max_magnitude_{…}, upside_{…} (6 filas) |
| bounded / null | low | bounded / null | false | false | l_max_magnitude_low |
| bounded / null | low | open | false | false | l_max_magnitude_low, upside_open |
| bounded / null | medium / high / null | open | false | false | upside_open |
| unbounded | * (4) | bounded / null | false | false | l_max_unbounded |
| unbounded | * (4) | open | false | false | l_max_unbounded, upside_open |

Recuento: 12 con Señal (2 firmes + 10 por duda), 24 sin Señal.

### Validación

- Sobre y base con `validation.ts` (`validateEnvelope`, `validateOptionBase`, `createDuplicateGuard`, `isOneOf`), sin cambios en su comportamiento.
- R3 por Opción, en este orden: base → `lMax` objeto no nulo → `lMax.boundedness` ∈ `BOUNDEDNESS_VALUES ∪ {null}` → `lMax.magnitude` ∈ `LEVEL_VALUES ∪ {null}` → `upside` objeto no nulo → `upside.shape` ∈ `UPSIDE_SHAPE_VALUES ∪ {null}`. Campos en el mensaje: `lMax`, `lMax.boundedness`, `lMax.magnitude`, `upside`, `upside.shape`.
- R3 **no** valida `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains` ni textos. R1 y R2 **no** pasan a validar `lMax.magnitude` (no deben rechazar entradas que hoy aceptan).
- Opcional: extraer a `validation.ts` helpers `validateLMax`/`validateUpside` reutilizables por R2 y R3 solo si R2 conserva orden y mensajes (sus tests no cambian). Si no, duplicar las 4 comprobaciones en `barbell.ts`.

## Non-Goals

- UI, claves i18n, texto "~90/10", barra Barbell, explicaciones redactadas (`evaluation-screen`, `decision-barbell-structure`).
- Captura de parte segura / apuesta convexa ni persistencia (`decision.barbell_safe/_bet` ya existen; sin cambios en `src/db/`).
- Barbell de cartera (no-objetivo del producto); cualquier reparto numérico, ratio, porcentaje o puntuación.
- Magnitud de Upside / "U >> L"; reglas 4–6; composición `evaluate()` de R1–R6; LLM/proxy; dependencias nuevas.

## Job Story

Cuando he confirmado los Hechos y una Opción me expone a una pérdida acotada pero importante a cambio de un beneficio también acotado,
quiero que el Motor me lo señale,
para plantearme partirla en una parte ultra-segura y una apuesta pequeña convexa en vez de quedarme en el centro moderado.

## Users And Permissions

- Usuario único sin cuenta; el Motor corre en el dispositivo, sin red. Sin roles.

## Acceptance Scenarios

### Scenario 1: Opción intermedia firme
Given Hechos confirmados con una Opción `bounded`/`high`/`bounded` (p. ej. "invertir 12 meses de ahorro en un negocio de rendimiento acotado") y un statu quo `bounded`/`low`/`bounded`
When se llama `classifyBarbell`
Then la Opción tiene `signal true`, `byDoubt false`, `reasons ['l_max_bounded','l_max_magnitude_high','upside_bounded']`; el statu quo `signal false`, `['l_max_magnitude_low']`; `signals = [{ code: 'barbell', optionId, byDoubt: false }]`; `engineVersion = ENGINE_VERSION = '0.3.0'`.

### Scenario 2: Negativos de la regla
Given Opciones con Upside `open` (convexa, p. ej. curso de 20 €), L_max `unbounded`, o magnitud `low`
When se clasifican
Then ninguna tiene Señal y `reasons` nombra solo los hechos excluyentes según la tabla; `signals = []`.

### Scenario 3: Duda
Given una Opción `bounded`/`null`/`bounded`, y otra `null`/`medium`/`null`
When se clasifican
Then ambas tienen `signal true`, `byDoubt true` (`['l_max_bounded','l_max_magnitude_unknown','upside_bounded']` y `['l_max_unknown','l_max_magnitude_medium','upside_unknown']`); y `bounded`/`null`/`open` no tiene Señal (`['upside_open']`).

### Scenario 4: Entrada rechazada
Given `confirmedByUser false`, `options` vacío, `optionId` duplicado/0/1.5/'1', `lMax.magnitude: 'huge'`/`'LOW'`/`2`, `lMax.boundedness: 'small'`, `upside.shape: 'huge'`, `lMax: null`, `upside: undefined` (cast)
When se llama `classifyBarbell` / `classifyOptionBarbell`
Then lanza `EngineInputError` con el código correcto y mensaje exacto `invalid_fact_value: <campo>` sin el valor; y `ruinRisk: 'yes'` o `reversibility: 'maybe'` **no** lanzan en R3.

### Scenario 5: Independencia, determinismo, no regresión
Given la misma entrada congelada en profundidad
When se clasifica dos veces, o variando solo `ruinRisk`, `reversibility`, `reversalCost`, `ruinDomains`, `isStatusQuo`, textos, `candidateAssumptions` o R4–R6
Then la salida de R3 es idéntica y la entrada no se muta; R1 y R2 devuelven lo mismo que antes salvo `engineVersion '0.3.0'` y siguen aceptando `lMax.magnitude` inválido; `purity.test.ts` sigue verde.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (7 `accepted`, 23 suites / 335 tests, motor `0.2.0`), `feature_list.json` (entrada, `evaluation-screen`, `decision-barbell-structure`).
- `CONTEXT.md` (Barbell dentro de cada Decisión, L_max, Upside, U >> L), `docs/domain-model.md` (regla 3; ejemplo 2 "dejo mi empleo"), `docs/build-brief.md` (Barbell de cartera es no-objetivo), `docs/risks-and-open-questions.md` (Umbrales Barbell bajo/medio/alto; U >> L), `ARCHITECTURE.md`, `CONSTRAINTS.md` (pureza, `ENGINE_VERSION`, `null`).
- `docs/specs/engine-reversibility-rule.md`, `docs/specs/engine-asymmetry-profile.md`.
- `src/engine/{facts,validation,errors,version,reversibility,asymmetry,index}.ts`; `src/engine/__tests__/{purity,facts,reversibility,asymmetry}.test.ts`.
- `src/db/migrations.ts` (columnas `barbell_safe`/`barbell_bet`, `sealed_evaluation_json`): sin cambios.
- `docs/design/source/stitch/` menciona "BARBELL: 90/10" (ilustrativo; no aplica al Motor).

### Existing Patterns To Follow

- Módulo por regla con `validateXOption` privada (`asserts facts is OptionFacts`), `classifyOptionX`, `classifyX` (sobre → map en orden → guarda de duplicados → lista derivada). Cabecera en español; códigos en inglés minúscula.
- Tests: helpers `option()`, `hechos()`, `deepFreeze()`, `facts(...)` como en `asymmetry.test.ts`; tabla literal + bucles sobre combinaciones sin dependencias.

### Current Gaps

- `lMax.magnitude` provisional y sin validar en ninguna regla. Literales `'0.2.0'` en `facts.test.ts:42`, `asymmetry.test.ts:256` y `:486`.

## Technical Approach

Nuevo módulo puro `src/engine/barbell.ts` con condiciones explícitas (sin tablas en producción que el test pueda reutilizar), sin estado. Export en `index.ts`. Única modificación permitida en tests previos: los tres literales `'0.2.0'` → `'0.3.0'` (y el título del test en `facts.test.ts`); ninguna otra aserción cambia.

## Expected File Changes

- `src/engine/barbell.ts` — create; regla 3.
- `src/engine/facts.ts` — modify; comentarios: `lMax.magnitude` estable (R3), `upside.shape` usado por R2 y R3.
- `src/engine/version.ts` — modify; `'0.3.0'` y comentario `0.3.0: + regla 3 (Barbell)`.
- `src/engine/index.ts` — modify; `export * from './barbell'`.
- `src/engine/validation.ts` / `asymmetry.ts` — modify solo si se extraen helpers (opcional, sin cambio de comportamiento).
- `src/engine/__tests__/barbell.test.ts` — create.
- `src/engine/__tests__/facts.test.ts`, `asymmetry.test.ts` — modify; solo literales de versión.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modify por el implementador.

## Visual Design Impact

- UI involved: no. Design source: no aplica. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `barbell.ts` en `src/engine/`; `ENGINE_VERSION` `0.3.0`; `lMax.magnitude` estable (provisionales solo R4–R6).
- `CONSTRAINTS.md`: update — ampliar la regla de `null` con R3 ("Señal Barbell por duda si alguna completación la dispara; nunca se descarta por duda") y añadir **MUST NOT** emitir cifras de reparto (90/10, porcentajes) desde el Motor: el 90/10 es texto de plantilla.
- `AGENTS.md`: not needed — no cambia flujo ni arranque.
- `docs/domain-model.md`: update regla 3 con "Concreción (`engine-barbell-signal`, motor `0.3.0`)": hechos usados, "no pequeña" = `medium`/`high`, duda, códigos, Señal `barbell` por Opción incluido statu quo, sin agregación; y nota en el ejemplo 2 de que la Señal requiere Upside declarado acotado.
- `docs/risks-and-open-questions.md`: mover "Umbrales del Motor (Barbell)" a Decided ("Umbral y duda de la regla 3"); actualizar "U >> L" (diferido a beta, no lo aborda R3); añadir abierta la tensión del ejemplo 2 y el riesgo de Señales por duda ruidosas (mitigación en `facts-manual-form`/UI, no relajar el Motor).

## Implementation Plan

1. `barbell.ts` + export + `version.ts` `0.3.0`; actualizar los tres literales de versión; `npx jest src/engine` con los 144 previos en verde.
2. `barbell.test.ts` completo; `./init.sh`.
3. Negativas temporales (ver Verificación), revertir.
4. Docs duraderos, evidencia en `feature_list.json` y `PROGRESS.md`.

## Implementation Tasks

- [ ] `classifyOptionBarbell` / `classifyBarbell` con validación de R3.
- [ ] Tabla literal de **36 filas expandidas** `[boundedness, magnitude, shape, signal, byDoubt, reasons]` escrita a mano + comprobación de cobertura 36 sin repetir + recuento 12/24.
- [ ] Propiedades en bucle sobre las 36: (a) firme (`signal && !byDoubt`) ⟺ `bounded`/`medium|high`/`bounded`; (b) `signal` ⟺ alguna completación sin `null` es firme; (c) `byDoubt` ⟺ `signal` y no firme; `byDoubt ⇒ signal`; (d) monotonía: cambiar un hecho conocido por `null` nunca quita la Señal; (e) `reasons` no vacío, sin duplicados, orden canónico; con Señal exactamente 3 y `byDoubt` ⟺ alguno `*_unknown`; sin Señal solo códigos excluyentes y nunca `l_max_magnitude_low` con `unbounded`; (f) `ruinRisk` (3 valores), `isStatusQuo` y campos R1/R4–R6 no alteran la salida; (g) coherencia con R2: `signal` ⇒ perfil R2 ≠ `convex`; firme con `ruinRisk false` ⇒ R2 `linear` con `byDoubt false`.
- [ ] Dilema: escenarios 1–3, `signals` en orden de entrada (incluido statu quo), orden de `options`, `Object.keys` exactos de evaluación/Opción/Señal, `JSON.stringify` sin dígitos ni `%` fuera de `optionId`/`engineVersion`.
- [ ] Negativos del escenario 4 y determinismo/independencia del escenario 5 (incluida la no regresión de R1/R2 con magnitud inválida).
- [ ] Docs duraderos.

## Verification Plan

- `npx jest src/engine` — 5 suites en verde; `reversibility.test.ts` y `purity.test.ts` sin diff; `asymmetry.test.ts`/`facts.test.ts` solo con el cambio de versión (`git diff` lo muestra).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 335 tests previos + nuevos.
- Negativas de lógica (temporales en `barbell.ts`; revertir y registrar sha256 del árbol idéntico): (1) magnitud `null` tratada como `low` → fallan las filas de magnitud desconocida y (b)/(d); (2) ignorar `upside.shape` (Señal con `open`) → fallan filas `open` y (a); (3) Señal solo con hechos firmes (duda → sin Señal) → fallan las 10 filas por duda y (b)/(c)/(d).
- Negativa de pureza: `Date.now()` en `barbell.ts` → `purity.test.ts` falla citando `barbell.ts`; revertir.
- E2E/emulador: no aplica (sin UI ni rutas).

## Evidence To Capture

- Recuentos de `./init.sh` y `npx jest src/engine`; resultado de las cuatro negativas con sha256; `git diff --stat` de tests previos; `ENGINE_VERSION = '0.3.0'` en `PROGRESS.md`.

## Validator Checklist

- [ ] Cambios solo en `src/engine/`, docs duraderos, `feature_list.json`, `PROGRESS.md`; nada en `app/`, `src/db/`, `src/i18n/`, `package.json`.
- [ ] Tabla de 36 filas literal y coincidente con esta spec; propiedad de completaciones presente.
- [ ] Salida sin números de reparto, porcentajes ni prosa; claves exactas; una Señal por Opción con `signal`.
- [ ] R3 no lee `ruinRisk` ni depende de R1/R2; R1/R2 intactos salvo versión y no validan `lMax.magnitude`.
- [ ] `null` nunca descarta la Señal ni se trata como `low`/`open` (negativas 1 y 3 fallan).
- [ ] `EngineInputError` sin códigos nuevos; campo nombrado sin valor.
- [ ] Docs duraderos actualizados; `./init.sh` exit 0; evidencia registrada.

## Open Questions (no bloqueantes)

- Ejemplo 2 del dominio ("dejo mi empleo para emprender" → Barbell): con la letra de la regla, si el usuario declara Upside `open`, la Opción es convexa en R2 y **no** recibe Señal. Se mantiene la letra; si en beta se quiere Señal para pérdidas `high` con Upside abierto, es cambio de regla y de `ENGINE_VERSION`.
- Señales por duda (magnitud opcional) pueden ser frecuentes; mitigación en `facts-manual-form` (pedir magnitud cuando L_max es acotada) y texto distinto con `byDoubt`, no relajando el Motor.
- Coexistencia con Ruina (Señal + Ventana + cóncava): `evaluation-screen` decide la prioridad de presentación.
