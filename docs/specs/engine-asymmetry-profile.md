# Feature Implementation Spec: El Motor calcula el Perfil de Asimetría de cada Opción

## Source Feature

- `id`: engine-asymmetry-profile
- `area`: engine
- `depends_on`: [`engine-reversibility-rule`] (`accepted`, HEAD 5b305e9)
- `status`: not_started (al planificar, 2026-11-24)
- `source`: `feature_list.json` (verificación: "Tests unitarios de la regla 2 de docs/domain-model.md"; nota: "Sin cifras inventadas: usa categorías declaradas (acotado/abierto, bajo/medio/alto).")

## Goal

Implementar la **regla 2 (Asimetría)** de `docs/domain-model.md` en `src/engine/`: cada Opción recibe un **Perfil de Asimetría** cualitativo `convex` / `linear` / `concave` a partir de hechos declarados (riesgo de Ruina, L_max acotada o no, Upside abierto o acotado), con códigos de motivo legibles por máquina, y **toda Opción cóncava genera un Aviso**. Igual que la regla 1, la duda nunca mejora el resultado: el perfil es **el peor compatible con los hechos declarados**. Sin cifras, sin puntuaciones, sin probabilidades.

## Decisiones

- **Función independiente**, no compuesta con la regla 1: `classifyAsymmetry(hechos)` no llama a `classifyReversibility` ni depende de su salida. La composición en una `Evaluacion` completa queda para quien la necesite (`evaluation-screen`). Las dos reglas comparten solo la validación del sobre (`validation.ts`). Combinaciones como "Ventana por irreversible + convexa" son válidas (p. ej. irreversible con pérdida pequeña acotada).
- **Hechos consumidos**: `ruinRisk` (R1, estable), `lMax.boundedness`, `upside.shape`. **No** usa `lMax.magnitude` (lo usará R3 Barbell; sigue provisional), ni textos, ni `reversibility`/`reversalCost`, ni campos R4–R6. No se añade una "magnitud de Upside": la letra de la regla 2 basta con acotado/abierto (ver Open Questions).
- **Finalización de tipos** (`facts.ts`): `lMax.boundedness` y `upside.shape` pasan a **estables**. Se añaden `BOUNDEDNESS_VALUES = ['bounded', 'unbounded'] as const` y `UPSIDE_SHAPE_VALUES = ['open', 'bounded'] as const` y los tipos `Boundedness`/`UpsideShape` se derivan de ellas (mismo conjunto que hoy: no cambia la forma del tipo). `lMax.magnitude` sigue provisional (comentario actualizado).
- **Desconocido = `null` = duda, nunca por defecto**. Orden de perfiles de peor a mejor: `concave` < `linear` < `convex`. Con hechos desconocidos el perfil es el **mínimo** sobre todas las formas de completar los `null` (generaliza "ante la duda, Ventana" de R1). `byDoubt = true` ⟺ alguna forma de completar los `null` daría un perfil estrictamente mejor.
- **Sin agregación al Dilema**: el dominio define el perfil por Opción; no hay perfil del Dilema. Se evalúan todas las Opciones recibidas, incluido el statu quo (el llamador decide cuáles pasa, como en R1). El statu quo cóncavo también genera Aviso.
- **Aviso**: un `AsymmetryWarning { code: 'concave_profile', optionId, byDoubt }` por cada Opción cóncava, en el orden de entrada. `byDoubt` permite a la UI decir "declara L_max / Ruina" en vez de "es cóncava".
- **Errores**: no hay códigos nuevos. Se reutilizan `facts_not_confirmed`, `no_options`, `duplicate_option`, `invalid_fact_value`; nuevos nombres de campo en el mensaje: `lMax`, `lMax.boundedness`, `upside`, `upside.shape` (nunca el valor).
- **Versión**: `ENGINE_VERSION` sube de `0.1.0` a **`0.2.0`** (semver minor: se añade una regla y la Evaluación sellada contiene un dato nuevo para la misma entrada). La salida de R1 no cambia salvo `engineVersion`.
- **Nombres**: códigos ingleses en minúscula (convención de `src/engine/` y `src/db/records.ts`). Los códigos serán claves i18n en `evaluation-screen`, no aquí.

### Salida (`src/engine/asymmetry.ts`)

```ts
export type AsymmetryProfile = 'convex' | 'linear' | 'concave';
export type AsymmetryReason =
  | 'ruin_risk' | 'l_max_unbounded'                     // cóncavo firme
  | 'ruin_risk_unknown' | 'l_max_unknown'               // cóncavo por duda
  | 'no_ruin_risk' | 'l_max_bounded'                    // base de lineal/convexo
  | 'upside_open' | 'upside_bounded' | 'upside_unknown'; // convexo / lineal / lineal por duda

export interface OptionAsymmetry {
  readonly optionId: number;
  readonly profile: AsymmetryProfile;
  readonly byDoubt: boolean;
  readonly reasons: readonly AsymmetryReason[]; // orden canónico: Ruina, L_max, Upside; sin duplicados; nunca vacío
}
export interface AsymmetryWarning {
  readonly code: 'concave_profile';
  readonly optionId: number;
  readonly byDoubt: boolean;
}
export interface AsymmetryEvaluation {
  readonly engineVersion: string;
  readonly options: readonly OptionAsymmetry[];   // mismo orden que la entrada
  readonly warnings: readonly AsymmetryWarning[]; // uno por Opción cóncava, mismo orden
}
export function classifyOptionAsymmetry(facts: OptionFacts): OptionAsymmetry;
export function classifyAsymmetry(hechos: HechosExtraidos): AsymmetryEvaluation;
```

Exactamente esas claves (test con `Object.keys`): ningún número, porcentaje ni prosa.

### Algoritmo por Opción

1. Validar (ver Validación). Valor fuera de su conjunto y no `null` → `EngineInputError('invalid_fact_value', campo)`.
2. Ruina: `true` → `ruin_risk`; `null` → `ruin_risk_unknown`.
3. L_max: `unbounded` → `l_max_unbounded`; `null` → `l_max_unknown`.
4. Si hay algún motivo de 2–3 → `concave`; `reasons` = esos motivos; `byDoubt` = no contiene `ruin_risk` ni `l_max_unbounded`. El Upside no aparece (no influye).
5. Si no (Ruina `false` y L_max `bounded`): `reasons = ['no_ruin_risk', 'l_max_bounded', u]` con `u` = `upside_open` → `convex`, `byDoubt false`; `upside_bounded` → `linear`, `byDoubt false`; `upside_unknown` (`null`) → `linear`, `byDoubt true`.

### Tabla de decisión completa (27 filas = 3 × 3 × 3)

`[ruinRisk, lMax.boundedness, upside.shape] → perfil, reasons, byDoubt` (`*` = cualquiera de `open`/`bounded`/`null`; el test escribe las 27 filas expandidas a mano):

| ruinRisk | boundedness | upside | perfil | reasons | byDoubt |
| --- | --- | --- | --- | --- | --- |
| false | bounded | open | convex | no_ruin_risk, l_max_bounded, upside_open | false |
| false | bounded | bounded | linear | no_ruin_risk, l_max_bounded, upside_bounded | false |
| false | bounded | null | linear | no_ruin_risk, l_max_bounded, upside_unknown | true |
| false | unbounded | * (3) | concave | l_max_unbounded | false |
| false | null | * (3) | concave | l_max_unknown | true |
| true | bounded | * (3) | concave | ruin_risk | false |
| true | unbounded | * (3) | concave | ruin_risk, l_max_unbounded | false |
| true | null | * (3) | concave | ruin_risk, l_max_unknown | false |
| null | bounded | * (3) | concave | ruin_risk_unknown | true |
| null | unbounded | * (3) | concave | ruin_risk_unknown, l_max_unbounded | false |
| null | null | * (3) | concave | ruin_risk_unknown, l_max_unknown | true |

Aviso ⟺ `profile === 'concave'` (24 de 27 combinaciones; convexo solo con los tres hechos positivos).

### Validación (`src/engine/validation.ts`, nuevo, interno)

- Extraer de `reversibility.ts` sin cambiar comportamiento: `isOneOf`, la comprobación del sobre (`hechos` objeto → si no, `invalid_fact_value: hechos`; `confirmedByUser !== true` → `facts_not_confirmed`; `options` no array o vacío → `no_options`), la comprobación base de Opción (objeto → `option`; `optionId` entero > 0 → `optionId`) y la detección de duplicados (`duplicate_option: optionId`). R1 mantiene su orden de validación y sus mensajes (sus 84 tests no se tocan y deben seguir verdes).
- R2 valida por Opción, en este orden: base → `ruinRisk` (`boolean | null`) → `lMax` objeto no nulo → `lMax.boundedness` ∈ `BOUNDEDNESS_VALUES ∪ {null}` → `upside` objeto no nulo → `upside.shape` ∈ `UPSIDE_SHAPE_VALUES ∪ {null}`. R2 **no** valida `reversibility`, `reversalCost`, `ruinDomains`, `lMax.magnitude` ni textos (no los usa), y R1 **no** pasa a validar los campos de R2 (no debe empezar a rechazar entradas que hoy acepta).
- `validation.ts` no se re-exporta en `index.ts`.

## Non-Goals

- Reglas 3–6, Señal Barbell (usa `lMax.magnitude`), composición en un tipo `Evaluacion` completo.
- UI, claves i18n de motivos/avisos, explicaciones redactadas, pantalla de Evaluación, color coral del perfil cóncavo.
- LLM, proxy, esquema JSON del LLM; persistencia (sin migración ni cambios en `src/db/`).
- Gate de compromiso de L_max acotada (`commit-ventana-gate`).
- Cualquier cifra: ni ratio U/L, ni E[f(X)], ni puntuación de convexidad. Dependencias nuevas.

## Job Story

Cuando he confirmado los Hechos de mi Dilema,
quiero ver qué Opciones tienen pérdida acotada y upside abierto y cuáles me exponen a daño acelerado,
para preferir las apuestas convexas y no comprometer una Opción cóncava sin darme cuenta.

## Users And Permissions

- Usuario único sin cuenta; el Motor corre en el dispositivo, sin red. Sin roles.

## Acceptance Scenarios

### Scenario 1: Canica convexa (curso de cerámica de 20 €)
Given Hechos confirmados con una Opción `ruinRisk false`, L_max `bounded`, Upside `open` y un statu quo `false`/`bounded`/`bounded`
When se llama `classifyAsymmetry`
Then la Opción es `convex` (`['no_ruin_risk','l_max_bounded','upside_open']`, `byDoubt false`), el statu quo `linear`, `warnings = []` y `engineVersion = ENGINE_VERSION = '0.2.0'`.

### Scenario 2: Cóncava firme genera Aviso
Given una Opción con `ruinRisk true` (ámbito `finances`) y L_max `unbounded`
When se clasifica
Then es `concave` con `['ruin_risk','l_max_unbounded']`, `byDoubt false`, y `warnings` contiene `{ code: 'concave_profile', optionId, byDoubt: false }`.

### Scenario 3: Duda nunca mejora el perfil
Given una Opción `ruinRisk false`, L_max `null`, Upside `open`
When se clasifica
Then es `concave` con `['l_max_unknown']`, `byDoubt true` y genera Aviso con `byDoubt true`; y con L_max `bounded` y Upside `null` es `linear` con `byDoubt true` (nunca `convex`).

### Scenario 4: Entrada rechazada
Given `confirmedByUser false`, o `options` vacío, o `optionId` duplicado, o `lMax.boundedness: 'small'`, `upside.shape: 'huge'`, `lMax: null`, `upside: undefined`, `ruinRisk: 'yes'` (forzados con cast)
When se llama `classifyAsymmetry` (o `classifyOptionAsymmetry` para los de campo)
Then lanza `EngineInputError` con el código correcto y el mensaje nombra el campo (`lMax.boundedness`, `upside.shape`, `lMax`, `upside`, `ruinRisk`) sin incluir el valor.

### Scenario 5: Independencia, determinismo y no regresión de R1
Given la misma entrada congelada en profundidad
When se clasifica dos veces, y variando solo `reversibility`, `reversalCost`, `ruinDomains`, `lMax.magnitude`, textos o campos R4–R6
Then las salidas de R2 son idénticas, la entrada no se muta, `classifyReversibility` devuelve lo mismo que antes salvo `engineVersion`, y `purity.test.ts` sigue verde.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `feature_list.json` — estado (6 `accepted`, 275 tests) y entrada de la feature; `evaluation-screen` depende de esta feature y espera "perfil de asimetría por Opción".
- `CONTEXT.md` — Perfil de Asimetría, L_max ("no acotada no es convexa"), Upside, Convexidad, términos rechazados (probabilidades).
- `docs/domain-model.md` — regla 2 y concreción de regla 1; `docs/build-brief.md`; `docs/risks-and-open-questions.md` (umbrales Barbell abiertos; categorías cualitativas como supuesto); `docs/technical-discovery.md` (Motor puro versionado).
- `ARCHITECTURE.md` (sección `src/engine/`), `CONSTRAINTS.md` (pureza, `ENGINE_VERSION`, null nunca por defecto, coral solo para cóncavo).
- `docs/specs/engine-reversibility-rule.md` — formato de salida, `byDoubt`, tablas literales.
- `src/engine/{facts,errors,version,reversibility,index}.ts`, `src/engine/__tests__/{purity,facts,reversibility}.test.ts`.
- `src/db/records.ts` — `sealedEvaluation: unknown`, `engineVersion: string`; no hay tipo de perfil persistido (sin test de asignabilidad).

### Existing Patterns To Follow

- Validación en tiempo de ejecución con `isOneOf` sobre constantes `as const`; `asserts facts is OptionFacts`; `reasons` construidos empujando en orden canónico; cabecera en español.
- Tests: helpers `option()`, `hechos()`, `deepFreeze()` de `reversibility.test.ts` (copiar al nuevo test; no crear helper compartido salvo que el implementador lo extraiga a `src/engine/__tests__/helpers.ts` sin tocar aserciones).

### Current Gaps

- No hay constantes para `Boundedness`/`UpsideShape`; la validación de R1 es privada a `reversibility.ts`.

## Technical Approach

Módulo puro `asymmetry.ts` con `validateAsymmetryOption` (privada), `classifyOptionAsymmetry` y `classifyAsymmetry` (sobre → map en orden → duplicados → `warnings` filtrando cóncavas). `switch`/condiciones explícitas; nada de tablas generadas en producción que el test pudiera reutilizar. Sin estado ni cachés.

## Expected File Changes

- `src/engine/facts.ts` — modify; constantes `BOUNDEDNESS_VALUES`, `UPSIDE_SHAPE_VALUES`, tipos derivados, comentarios (boundedness/shape estables, magnitude provisional R3).
- `src/engine/validation.ts` — create; helpers compartidos extraídos de `reversibility.ts`.
- `src/engine/reversibility.ts` — modify; usar `validation.ts` sin cambiar comportamiento.
- `src/engine/asymmetry.ts` — create; regla 2.
- `src/engine/version.ts` — modify; `'0.2.0'`.
- `src/engine/index.ts` — modify; `export * from './asymmetry'`.
- `src/engine/__tests__/asymmetry.test.ts` — create.
- `src/engine/__tests__/facts.test.ts` — modify; nuevas constantes y `ENGINE_VERSION` `0.2.0`.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify.
- `feature_list.json`, `PROGRESS.md` — modify por el implementador.

## Visual Design Impact

- UI involved: no. Design source: no aplica. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — añadir `asymmetry.ts` y `validation.ts` a la sección `src/engine/`; `ENGINE_VERSION` hoy `0.2.0`; `lMax.boundedness`/`upside.shape` estables.
- `CONSTRAINTS.md`: update — precisar la regla de `ENGINE_VERSION`: también sube (minor) al **añadir** una regla; ampliar el ejemplo de la regla de `null` ("Ventana en R1, perfil cóncavo/lineal en R2: el peor compatible").
- `AGENTS.md`: not needed — no cambia flujo ni arranque.
- `docs/domain-model.md`: update regla 2 con "Concreción (`engine-asymmetry-profile`, motor `0.2.0`)": hechos usados, peor perfil compatible, tabla resumida, códigos, Aviso `concave_profile`, sin agregación al Dilema, claves `bounded`/`unbounded`, `open`/`bounded`.
- `docs/risks-and-open-questions.md`: añadir en Decided "Duda y hechos de la regla 2"; mantener abierto Barbell (`lMax.magnitude`).

## Implementation Plan

1. `facts.ts` (constantes) y `validation.ts`; refactor de `reversibility.ts`; `npx jest src/engine` debe seguir con 84 tests en verde antes de seguir.
2. `asymmetry.ts` según algoritmo y tabla; export en `index.ts`; `version.ts` a `0.2.0`; actualizar `facts.test.ts`.
3. `asymmetry.test.ts`; `./init.sh`.
4. Docs duraderos, evidencia en `feature_list.json` y `PROGRESS.md`.

## Implementation Tasks

- [ ] Constantes y tipos derivados en `facts.ts`; test de constantes.
- [ ] `validation.ts` y refactor de R1 sin cambios de comportamiento.
- [ ] `classifyOptionAsymmetry` y `classifyAsymmetry` con validación de R2.
- [ ] Tabla literal de **27 filas expandidas** `[ruinRisk, boundedness, shape, profile, reasons, byDoubt]` escrita a mano (no derivada de la implementación), más comprobación de que la tabla cubre las 27 combinaciones sin repetir.
- [ ] Propiedades en bucle sobre las 27 combinaciones (sin dependencias): (a) `convex` ⟺ `false`/`bounded`/`open`; (b) **peor compatible**: para toda combinación con `null`, el perfil = mínimo (`concave`<`linear`<`convex`) de los perfiles de todas sus completaciones sin `null`; (c) `byDoubt` ⟺ alguna completación da perfil estrictamente mejor; (d) monotonía: cambiar un valor conocido por `null` nunca mejora el perfil; empeorar (`false→true`, `bounded→unbounded`, `open→bounded`) nunca mejora; (e) `reasons` no vacío, sin duplicados, orden canónico; `byDoubt ⇒` hay algún `*_unknown`; (f) `lMax.magnitude` (4 valores) no altera la salida; (g) coherencia con R1: `ruinRisk ∈ {true, null}` ⇒ Opción `concave` y, con el resto de R1 válido, `classifyOptionReversibility` da `ventana`.
- [ ] Dilema: escenarios 1–3, `warnings` uno por cóncava en orden de entrada (incluido statu quo), orden de `options` conservado, `Object.keys` exactos de evaluación, Opción y Aviso.
- [ ] Negativos del escenario 4 (incluido que el mensaje no contiene el valor inválido) y determinismo/independencia del escenario 5.
- [ ] Docs duraderos.

## Verification Plan

- `npx jest src/engine` — todas las suites del Motor en verde (los 84 previos sin cambios de aserciones salvo `facts.test.ts` por la versión).
- `./init.sh` exit 0: typecheck, lint (`--max-warnings=0`), 275 tests previos + nuevos.
- Negativas de lógica (temporales, revertir y registrar sha256 idéntico): (1) tratar `upside.shape === null` como `open` → fallan la fila `false/bounded/null` y las propiedades (b)/(c); (2) tratar `ruinRisk === null` como `false` → fallan filas `null/*/*`.
- Negativa de pureza: añadir `Date.now()` a `asymmetry.ts` → `purity.test.ts` falla citando `asymmetry.ts`; revertir.
- E2E/emulador: no aplica (sin UI ni rutas).

## Evidence To Capture

- Recuento de `./init.sh` y `npx jest src/engine`; resultado de las tres negativas; `ENGINE_VERSION = '0.2.0'` en `PROGRESS.md`.

## Validator Checklist

- [ ] Cambios solo en `src/engine/`, docs duraderos, `feature_list.json`, `PROGRESS.md`; nada en `app/`, `src/db/`, `src/i18n/`, `package.json`.
- [ ] Tabla de 27 filas literal y coincidente con esta spec; propiedad "peor compatible" presente.
- [ ] Salidas sin números, porcentajes ni prosa; claves exactas; Aviso por cada cóncava.
- [ ] R1: tests previos intactos y verdes; no valida campos nuevos; solo cambia `engineVersion`.
- [ ] `null` nunca tratado como valor positivo (negativas 1 y 2 fallan).
- [ ] `EngineInputError` sin códigos nuevos, campos nombrados sin valor.
- [ ] Docs duraderos actualizados; `./init.sh` exit 0; evidencia registrada.

## Open Questions (no bloqueantes)

- "U >> L" (`CONTEXT.md`): un Upside acotado pero muy superior a una L_max pequeña hoy es `linear`. Si se quiere capturar, haría falta una magnitud de Upside declarada (cambio de `OptionFacts` + versión); se deja para beta o para `engine-barbell-signal`.
- Que la duda produzca `concave` con Aviso puede ser ruidoso si el usuario no rellena L_max; mitigación prevista en `facts-manual-form` (pedir L_max) y en la UI (texto distinto con `byDoubt`), no relajando el Motor.
- Composición de R1–R6 en un único `evaluate()` y su forma sellada: lo decide `evaluation-screen` (o una feature de composición si se separa).
