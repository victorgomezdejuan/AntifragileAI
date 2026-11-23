# Feature Implementation Spec: El Motor clasifica un Dilema como Ventana o Canica

## Source Feature

- `id`: engine-reversibility-rule
- `area`: engine
- `depends_on`: [`bootstrap-expo-app`] (`accepted`, HEAD 5819d4c)
- `status`: not_started (al planificar, 2026-11-23)
- `source`: `feature_list.json` (nota: "Paquete TypeScript puro, sin UI ni red, con versión del motor exportada. Define aquí el tipo HechosExtraidos.")

## Goal

Crear el núcleo del **Motor Heurístico** en `src/engine/`: TypeScript puro, determinista y versionado. Define el tipo canónico **Hechos Extraídos** (`HechosExtraidos`) que consumirán todas las reglas, el formulario (`facts-manual-form`), el prefill del LLM y el sellado (`decision.sealed_facts_json`), e implementa la **regla 1 (Reversibilidad)** de `docs/domain-model.md`: cada Opción y el Dilema reciben clase `ventana` o `canica` con códigos de motivo legibles por máquina. Ante cualquier duda, Ventana (error conservador); el Motor nunca adivina un hecho desconocido.

## Decisiones

- **Ubicación**: `src/engine/`. Ningún archivo de producción del directorio importa nada fuera de `src/engine/` (ni `react`, `react-native`, `expo*`, `@/db`, `@/i18n`, `@/lib`, `node:*`), ni usa `Date`, `Math.random`, `fetch`, `console`, `setTimeout` o `globalThis`. Lo vigila un test de guarda (patrón de `no-hardcoded-colors.test.ts`). No se toca `eslint.config.js`.
- **Convención de nombres**: igual que `src/db/records.ts`: códigos ingleses en minúscula, salvo los nombres propios `ventana`/`canica`. El tipo raíz se llama `HechosExtraidos` (lo exige la nota de la feature); el resto, en inglés.
- **Desconocido = `null`**: todo hecho categórico admite `null` ("no declarado / no lo sé"). El Motor nunca sustituye `null` por un valor por defecto; lo trata como duda.
- **Canica solo con hechos positivos**: `canica` ⟺ reversibilidad ∈ {`yes`,`partial`} ∧ riesgo de Ruina = `false` ∧ coste de reversión ∈ {`low`,`medium`}. Cualquier otra combinación → `ventana`. Generaliza "ante duda (parcial sin dato de coste) → Ventana" de la regla 1 a todos sus hechos desconocidos (incluido `yes` sin coste y Ruina desconocida). Se documenta en `docs/domain-model.md`.
- **Sin clase intermedia**: el dominio solo tiene Ventana y Canica. La "duda" se expresa con `byDoubt: true` (Ventana causada solo por hechos desconocidos) y con códigos `*_unknown`, para que la UI pueda explicar "Ventana por falta de datos".
- **Agregación al Dilema**: el Dilema es `ventana` si alguna Opción recibida es `ventana` (incluido el statu quo: no actuar también puede ser irreversible). El llamador decide qué Opciones pasa (p. ej. excluir una Opción oculta). Se conserva la clase por Opción para features posteriores.
- **Entrada inválida → excepción** `EngineInputError` con `code` (`facts_not_confirmed`, `no_options`, `duplicate_option`, `invalid_fact_value`). Nunca se evalúan Hechos no confirmados. Validación en tiempo de ejecución solo de los campos que usa la regla 1 más `optionId`, `confirmedByUser` y `ruinDomains` (los JSON del LLM y los sellados llegan como `unknown` en origen).
- **Versión**: `ENGINE_VERSION = '0.1.0'` (semver, `string` como `decision.engine_version`) en `src/engine/version.ts`, incluida en la salida. Cualquier cambio de salida de una regla para la misma entrada sube la versión.
- **Sin persistencia**: no hay migración ni tabla; `facts-manual-form` añadirá la tabla del borrador de Hechos (v2+) usando este tipo.

### Tipo `HechosExtraidos` (`src/engine/facts.ts`)

```ts
export type Reversibility = 'yes' | 'partial' | 'no';
export type Level = 'low' | 'medium' | 'high';
export type RuinDomain = 'health' | 'finances' | 'reputation' | 'relationships' | 'legal';
export type Boundedness = 'bounded' | 'unbounded';   // L_max
export type UpsideShape = 'open' | 'bounded';

export interface OptionFacts {
  readonly optionId: number;                      // id de la Opción (entero > 0, único)
  readonly isStatusQuo: boolean;
  readonly reversibility: Reversibility | null;   // R1
  readonly reversalCost: Level | null;            // R1
  readonly ruinRisk: boolean | null;              // R1 (y R2)
  readonly ruinDomains: readonly RuinDomain[];    // informativo; R1 no lo usa para clasificar
  readonly lMax: { readonly text: string; readonly boundedness: Boundedness | null; readonly magnitude: Level | null }; // R2, R3
  readonly upside: { readonly text: string; readonly shape: UpsideShape | null };  // R2, R3
  readonly affectsOthers: boolean | null;                 // R6: afectados ≠ decisor
  readonly reliesOnAdviceWithoutSkin: boolean | null;     // R6
  readonly reliesOnUntestedNovelty: boolean | null;       // R5
  readonly longStandingAlternativeExists: boolean | null; // R5
  readonly addsComplexity: boolean | null;                // R4
  readonly subtractiveAlternativeExists: boolean | null;  // R4
}

export interface HechosExtraidos {
  readonly options: readonly OptionFacts[];
  readonly candidateAssumptions: readonly string[];  // Supuestos candidatos (texto del usuario)
  readonly confirmedByUser: boolean;
}
```

Esta feature usa solo `optionId`, `confirmedByUser`, `options`, `reversibility`, `reversalCost`, `ruinRisk` (y valida `ruinDomains`). Los campos de R2–R6 son **provisionales**: sus features pueden ajustarlos (cambio de versión si altera salidas), pero no deben cambiar los campos de R1. Los textos (`lMax.text`, `upside.text`, `candidateAssumptions`) son contenido del usuario: el Motor nunca los lee para clasificar. Exportar además constantes `REVERSIBILITY_VALUES`, `LEVEL_VALUES`, `RUIN_DOMAIN_VALUES` (`as const`) para validación y para el futuro formulario.

### Salida (`src/engine/reversibility.ts`)

```ts
export type ReversibilityClass = 'ventana' | 'canica';
export type ReversibilityReason =
  | 'irreversible' | 'ruin_risk' | 'reversal_cost_high'                      // disparadores firmes
  | 'reversibility_unknown' | 'ruin_risk_unknown' | 'reversal_cost_unknown'  // duda
  | 'reversible' | 'partially_reversible' | 'reversal_cost_low' | 'reversal_cost_medium' | 'no_ruin_risk'; // canica

export interface OptionReversibility {
  readonly optionId: number;
  readonly class: ReversibilityClass;
  readonly byDoubt: boolean;
  readonly reasons: readonly ReversibilityReason[];  // orden canónico, sin duplicados, nunca vacío
}
export interface ReversibilityEvaluation {
  readonly engineVersion: string;
  readonly class: ReversibilityClass;          // del Dilema
  readonly byDoubt: boolean;                   // ventana y todas sus Opciones ventana son byDoubt
  readonly options: readonly OptionReversibility[];  // mismo orden que la entrada
}
export function classifyOptionReversibility(facts: OptionFacts): OptionReversibility;
export function classifyReversibility(hechos: HechosExtraidos): ReversibilityEvaluation;
```

Sin prosa, sin números, sin probabilidades. Los códigos serán claves i18n en `evaluation-screen` (no aquí).

### Tabla de decisión por Opción

Algoritmo (orden canónico de `reasons`):
1. Validar valores; si alguno no está en su conjunto (o no es `null`) → `EngineInputError('invalid_fact_value')`.
2. `reversibility`: `no` → `irreversible`; `null` → `reversibility_unknown`.
3. `ruinRisk`: `true` → `ruin_risk`; `null` → `ruin_risk_unknown`.
4. Solo si `reversibility !== 'no'`: `reversalCost`: `high` → `reversal_cost_high`; `null` → `reversal_cost_unknown`. (Si es irreversible el coste no aplica y se ignora.)
5. Sin motivos → `canica`, `byDoubt: false`, `reasons = [reversible|partially_reversible, reversal_cost_low|reversal_cost_medium, no_ruin_risk]`.
6. Con motivos → `ventana`; `byDoubt` = ninguno de `irreversible`, `ruin_risk`, `reversal_cost_high` presente.

Filas representativas (el test cubre las 48 combinaciones 4×3×4):

| reversibility | ruinRisk | reversalCost | clase | reasons | byDoubt |
| --- | --- | --- | --- | --- | --- |
| yes | false | low | canica | reversible, reversal_cost_low, no_ruin_risk | false |
| partial | false | medium | canica | partially_reversible, reversal_cost_medium, no_ruin_risk | false |
| no | false | low | ventana | irreversible | false |
| no | false | null | ventana | irreversible | false |
| yes | true | low | ventana | ruin_risk | false |
| yes | false | high | ventana | reversal_cost_high | false |
| partial | false | null | ventana | reversal_cost_unknown | true |
| yes | false | null | ventana | reversal_cost_unknown | true |
| yes | null | low | ventana | ruin_risk_unknown | true |
| null | false | low | ventana | reversibility_unknown | true |
| null | null | null | ventana | reversibility_unknown, ruin_risk_unknown, reversal_cost_unknown | true |
| no | true | high | ventana | irreversible, ruin_risk | false |
| partial | null | high | ventana | ruin_risk_unknown, reversal_cost_high | false |

Dilema: `class = ventana` sii alguna Opción es `ventana`; `byDoubt = class === 'ventana' && todas las Opciones ventana tienen byDoubt`.

## Non-Goals

- Reglas 2–6 (Asimetría, Barbell, Via Negativa, Lindy, Skin in the Game) y el tipo completo `Evaluacion`.
- UI, textos i18n de motivos, formulario de Hechos, pantalla de Evaluación.
- LLM, proxy, esquema JSON del LLM, detección de crisis.
- Persistencia: sin migración, sin repositorio, sin cambios en `src/db/`.
- Validación completa de los campos de R2–R6 (la añade cada regla).
- Dependencias nuevas (nada de zod, fast-check, etc.).

## Job Story

Cuando he confirmado los Hechos de mi Dilema,
quiero que el sistema distinga de forma fija y explicable si es una Ventana o una Canica,
para frenar donde puedo arruinarme y moverme rápido donde fallar es barato.

## Users And Permissions

- Usuario único sin cuenta; el Motor corre en el dispositivo, sin red. No hay roles.

## Acceptance Scenarios

### Scenario 1: Canica rápida
Given Hechos confirmados con una Opción `yes`/`low`/`ruinRisk false` y un statu quo `yes`/`low`/`false`
When se llama `classifyReversibility`
Then `class = 'canica'`, `byDoubt = false`, cada Opción con `reasons = ['reversible','reversal_cost_low','no_ruin_risk']` y `engineVersion = ENGINE_VERSION`.

### Scenario 2: Ventana firme
Given una Opción `no`, `ruinRisk true` (ámbito `finances`) y el statu quo Canica
When se clasifica
Then el Dilema es `ventana`, `byDoubt false`; la Opción tiene `['irreversible','ruin_risk']` y el statu quo sigue `canica`.

### Scenario 3: Duda → Ventana
Given una Opción `partial` con `reversalCost null` y `ruinRisk false`
When se clasifica
Then es `ventana` con `['reversal_cost_unknown']` y `byDoubt true`; si es la única Ventana, el Dilema tiene `byDoubt true`.

### Scenario 4: Entrada rechazada (negativo)
Given `confirmedByUser false`, o `options` vacío, o dos Opciones con el mismo `optionId`, o `reversibility: 'maybe'` (forzado con cast)
When se clasifica
Then lanza `EngineInputError` con `code` `facts_not_confirmed` / `no_options` / `duplicate_option` / `invalid_fact_value`; nunca devuelve `canica`.

### Scenario 5: Determinismo y aislamiento
Given la misma entrada congelada en profundidad (`Object.freeze` recursivo)
When se clasifica dos veces y variando solo campos de R2–R6, textos o `ruinDomains`
Then las salidas son `toEqual` idénticas, la entrada no se muta y no hay lectura de reloj, azar ni IO (test de guarda).

## Repository Research

### Files Inspected

- `AGENTS.md`, `CONTEXT.md`, `PROGRESS.md`, `feature_list.json` — alcance, términos, estado (5 features `accepted`, 191 tests).
- `docs/domain-model.md` — regla 1 y atributos de Hechos Extraídos; `docs/risks-and-open-questions.md` — umbrales cualitativos bajo/medio/alto; Hechos diferidos de `local-db-schema`.
- `docs/technical-discovery.md` — Motor como paquete puro versionado; flujo LLM + reglas; tests de tabla.
- `docs/build-brief.md`, `ARCHITECTURE.md` ("Futuro: el Motor … en `src/`"), `CONSTRAINTS.md`.
- `src/db/records.ts` — `ReversibilityClass = 'ventana' | 'canica'`, `engineVersion: string`, `sealedFacts: unknown`, convención de códigos ingleses.
- `src/theme/__tests__/no-hardcoded-colors.test.ts`, `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — patrón de test de guarda que recorre ficheros.
- `src/lib/clock.ts` — estilo de módulo TS puro; `package.json`, `tsconfig.json` (`strict`, alias `@/`), `eslint.config.js`.

### Existing Patterns To Follow

- TS puro con comentario de cabecera en español; tests en `src/<módulo>/__tests__/`; guardas por escaneo de ficheros con `fs`/`path` y `/// <reference types="node" />`.
- Jest `jest-expo`; `npm run verify` = typecheck + lint + test.

### Current Gaps

- No existe `src/engine/`. `ReversibilityClass` vive en `src/db/records.ts`; el Motor define el suyo (no puede importar `@/db`) y un test comprueba que ambos son mutuamente asignables.

## Technical Approach

Módulos pequeños sin estado: `facts.ts` (tipos + constantes), `errors.ts` (`EngineInputError extends Error` con `readonly code` y `name = 'EngineInputError'`, mensaje sin contenido del usuario), `version.ts`, `reversibility.ts` (validación + tabla), `index.ts` (re-exporta la API pública). Validación con comprobaciones `includes` sobre las constantes; `switch` exhaustivos con `never`. Construir `reasons` empujando en el orden canónico del algoritmo. Funciones puras: sin mutar la entrada, sin cachés.

## Expected File Changes

- `src/engine/facts.ts` — create; `HechosExtraidos`, `OptionFacts`, tipos y constantes de categorías.
- `src/engine/errors.ts` — create; `EngineInputError`, `EngineInputErrorCode`.
- `src/engine/version.ts` — create; `ENGINE_VERSION`.
- `src/engine/reversibility.ts` — create; tipos de salida, `classifyOptionReversibility`, `classifyReversibility`.
- `src/engine/index.ts` — create; API pública.
- `src/engine/__tests__/reversibility.test.ts` — create; tabla de 48 filas literales, escenarios de Dilema, negativos, determinismo, propiedades.
- `src/engine/__tests__/purity.test.ts` — create; guarda de imports/globales.
- `src/engine/__tests__/facts.test.ts` — create; asignabilidad con `ReversibilityClass` de `@/db/records` (solo tipos, en test), constantes, `ENGINE_VERSION` semver.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` — modify (ver abajo).
- `feature_list.json`, `PROGRESS.md` — modify por el implementador (estado/evidencia).

## Visual Design Impact

- UI involved: no. Design source: no aplica. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — sustituir "Futuro: el Motor…" por la sección `src/engine/` (módulos, API, `ENGINE_VERSION`, pureza, desconocido = `null`).
- `CONSTRAINTS.md`: update — añadir: (1) **MUST NOT** importar fuera de `src/engine/` ni usar reloj/azar/IO en el código de producción de `src/engine/` (lo vigila `purity.test.ts`); (2) **MUST** subir `ENGINE_VERSION` si cambia la salida de una regla para la misma entrada; (3) **MUST NOT** sustituir un hecho `null` por un valor por defecto: la duda resuelve hacia la opción conservadora.
- `AGENTS.md`: not needed — no cambia flujo ni arranque.
- `docs/domain-model.md`: update regla 1 — Canica solo con reversibilidad sí/parcial, sin Ruina y coste bajo/medio declarados; cualquier hecho desconocido → Ventana; agregación del Dilema (alguna Opción Ventana); claves de enumeración.
- `docs/risks-and-open-questions.md`: update "Decided" (umbrales de R1 = categorías `low/medium/high`, alto → Ventana; desconocido → Ventana; agregación) y "Umbrales del Motor" queda abierto solo para Barbell.

## Implementation Plan

1. Crear `facts.ts`, `errors.ts`, `version.ts`.
2. Implementar `reversibility.ts` según el algoritmo y la tabla.
3. Exportar en `index.ts`.
4. Escribir los tres ficheros de test; ejecutar `npm run verify`.
5. Actualizar docs duraderos, `feature_list.json` (evidencia) y `PROGRESS.md`.

## Implementation Tasks

- [ ] Tipos y constantes de `HechosExtraidos` con comentarios que marquen la regla que usa cada campo.
- [ ] `EngineInputError` con los cuatro códigos.
- [ ] `classifyOptionReversibility`: validación + pasos 1–6.
- [ ] `classifyReversibility`: confirmado, no vacío, `optionId` entero > 0 y único, agregación y `byDoubt`.
- [ ] Test de tabla literal con las 48 filas `[reversibility, ruinRisk, reversalCost, class, reasons, byDoubt]` (no generar los esperados con la misma lógica que la implementación).
- [ ] Propiedades sin dependencias (bucles sobre las 48 combinaciones): `canica` ⟺ predicado de Decisiones; monotonía (empeorar un valor — `yes→partial→no`, `false→true`, `low→medium→high`, o cambiar a `null` — nunca convierte Ventana en Canica); `reasons` no vacío, sin duplicados, en orden canónico; `byDoubt ⇒ ventana`.
- [ ] Tests de Dilema (escenarios 1–3, statu quo Ventana hace Ventana al Dilema, orden de Opciones conservado), negativos (escenario 4, `ruinDomains` con valor inválido, `optionId` 0/1.5) y determinismo (escenario 5).
- [ ] Guarda de pureza: en ficheros `.ts` de `src/engine/` fuera de `__tests__`, todo `import`/`require`/`export … from` es relativo (`./`) y no aparecen `\bDate\b`, `Math.random`, `fetch(`, `console.`, `setTimeout`, `globalThis`; `files.length > 0`.
- [ ] Docs duraderos.

## Verification Plan

- `npx jest src/engine` — todas las pruebas del Motor en verde.
- `./init.sh` (o `npm run verify`) exit 0: typecheck, lint (`--max-warnings=0`) y los 191 tests previos + los nuevos.
- Comprobación negativa de la guarda: añadir temporalmente `import { Platform } from 'react-native';` o `Date.now()` a `src/engine/reversibility.ts`, ver fallar `purity.test.ts`, revertir (registrar en `PROGRESS.md`).
- E2E: no aplica (no hay harness E2E ni comportamiento de UI/ruta).

## Evidence To Capture

- Salida resumida de `./init.sh` (nº de suites/tests) y de `npx jest src/engine`.
- Resultado de la comprobación negativa de la guarda.
- Valor de `ENGINE_VERSION` registrado en `PROGRESS.md`.

## Validator Checklist

- [ ] Solo hay cambios en `src/engine/`, docs duraderos, `feature_list.json` y `PROGRESS.md`; nada en `app/`, `src/db/`, `src/i18n/`, `package.json`.
- [ ] `HechosExtraidos` coincide con esta spec; desconocido = `null`; sin valores por defecto inventados.
- [ ] La tabla de 48 filas existe con esperados literales y coincide con el algoritmo; caso "parcial sin coste → Ventana" presente.
- [ ] Ninguna salida contiene prosa, números ni probabilidades; `engineVersion` presente.
- [ ] Negativos lanzan `EngineInputError` con el código correcto.
- [ ] Guarda de pureza presente y verificada en negativo.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` actualizados.
- [ ] `./init.sh` exit 0; evidencia en `feature_list.json`/`PROGRESS.md`.

## Open Questions (no bloqueantes)

- Agregación: ¿debería el gate de compromiso usar la clase de la Opción elegida en lugar de la del Dilema? Esta spec conserva ambas; lo decide `commit-ventana-gate`/`evaluation-screen`.
- `yes` + coste desconocido → Ventana es más estricto que la letra de la regla 1; si en beta resulta molesto, `facts-manual-form` puede hacer obligatorio el coste en vez de relajar el Motor.
- Los campos de R2–R6 son provisionales y pueden ajustarse en sus features.
