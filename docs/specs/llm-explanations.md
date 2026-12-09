# Feature Implementation Spec: La Evaluación muestra explicaciones redactadas por el LLM

## Source Feature

- `id`: llm-explanations
- `area`: llm
- `depends_on`: [`evaluation-screen`, `llm-proxy-extraction`] (ambas `accepted`, base `04467a4`)
- `status`: not_started (al planificar, 2026-12-09; issue GitHub #20, rama `feature/llm-explanations`, worktree `../AntifragileAI-worktrees/llm-explanations`)
- `source`: `feature_list.json` (verificación: "Test con respuestas grabadas y test de fallback a plantilla", "Test: el LLM no puede alterar clase, perfil ni Avisos"; nota: "Máximo dos llamadas LLM por Dilema evaluado.")

## Goal

En la pantalla de Evaluación, el texto explicativo de cada **Aviso** cóncavo y de cada **Señal Heurística** puede sustituirse por una explicación en lenguaje llano adaptada al Dilema, redactada por el LLM a través del proxy en **una sola llamada por confirmación de Hechos**. El Motor sigue decidiendo todo (clase, perfil, Avisos, Señales, `byDoubt`): el LLM recibe esas conclusiones como datos y solo devuelve texto para huecos ya existentes. Si el LLM no está disponible, falla, responde fuera de esquema o el idioma no coincide, se muestran las plantillas i18n actuales. Todo se prueba con dobles y respuestas grabadas, sin red ni key.

## Decisiones (sesión no interactiva: opción recomendada + motivo; también en `docs/risks-and-open-questions.md`)

- **D1 — Qué se explica**: solo el cuerpo de los Avisos cóncavos y de las Señales (los huecos `evaluation.warnings.concave.*` y `evaluation.signals.<code>.firm|doubt`). Chips, títulos, clase del Dilema y de cada Opción, perfil, motivos de R1/R2 y nota de clase siguen siendo plantilla. **Motivo**: es el alcance literal de la feature ("Señales y Avisos"); los chips codifican el riesgo y no deben depender de texto generado.
- **D2 — Huecos cerrados**: la app construye, a partir de `EvaluationView`, la lista de huecos `{ id, kind, option, code, byDoubt }` con `id` derivado (`warning:o<n>` / `signal:o<n>:<code>`, `o<n>` = posición en el orden de presentación, nunca el id de SQLite). El LLM devuelve `{ explanations: [{ id, text }] }`; cada `id` debe ser uno de los pedidos y único. Un `id` desconocido (p. ej. un Aviso que el Motor no emitió), una clave extra (`class`, `profile`, `confidence`…) o un tipo erróneo invalidan **toda** la respuesta (se descarta, nunca se repara). Faltar huecos es válido: esos huecos usan plantilla.
- **D3 — Sin cifras**: cada `text` (1–600 caracteres tras `trim`) **no puede contener dígitos `0-9` ni `%`/`‰`**; si alguno los contiene, la respuesta entera es inválida. **Motivo**: garantía comprobable de "nunca probabilidades inventadas"; el "~90/10" de Barbell es plantilla, y si el LLM sustituye esa plantilla lo pierde (aceptado).
- **D4 — Presupuesto de llamadas** (nota "máximo dos por Dilema evaluado" = 1 extracción + 1 explicación): como mucho **una llamada de explicación por confirmación de Hechos** (`dilemma.facts_confirmed_at`). Se registra el intento en SQLite **antes** de llamar (estado `requested`); éxito → `ready` con el JSON; error que pudo consumir LLM (`timeout`, `server_error`, `invalid_response`) → `failed` (plantillas, sin reintento); error que garantiza que no hubo llamada al LLM (`not_configured`, `insecure_endpoint`, `invalid_input`, `network`, `rate_limited`, `unauthorized`) → se borra la fila y se podrá reintentar al volver a abrir la pantalla. Reconfirmar Hechos (nuevo `facts_confirmed_at`) habilita una nueva llamada. Un cierre de la app con la fila en `requested` deja plantillas para esa confirmación (error conservador). Un deduplicador en memoria por `dilemmaId` evita dos llamadas por focos concurrentes.
- **D5 — Persistencia**: migración **v3** con tabla `evaluation_explanation` en `antifragile.db` (`dilemma_id` PK → `dilemma(id) ON DELETE CASCADE`, `facts_confirmed_at INTEGER NOT NULL`, `language TEXT CHECK IN ('es','en')`, `engine_version TEXT NOT NULL`, `state TEXT CHECK IN ('requested','ready','failed')`, `explanations_json TEXT` no nulo solo en `ready` (CHECK), `updated_at INTEGER NOT NULL` del `Clock`). Es caché derivada, no la Evaluación: el Motor se sigue recalculando (`loadEvaluation`). `deleteAllData` la cubre porque borra el fichero (`wipeDatabase`); se añade aserción en su test. **Motivo**: sin persistir, cada apertura o reinicio volvería a llamar al LLM y rompería el presupuesto; AsyncStorage no admite contenido de dominio (`CONSTRAINTS.md`).
- **D6 — Idioma**: la petición va en el idioma activo (`es`/`en`). Si al mostrar el idioma activo no coincide con el guardado, se usan plantillas (no hay segunda llamada). Si la fila `ready` tiene huecos que ya no casan con la vista actual (mismo `id` pero otro `byDoubt` o código, p. ej. tras actualizar el Motor), esos huecos usan plantilla.
- **D7 — Contrato compartido nuevo** en `src/llm/explanation/` (`contract.ts`, `validate.ts`), TS puro, solo importa de sí mismo (los códigos de Señal se declaran ahí: `EXPLAINED_SIGNAL_CODES`, igualdad con `SIGNAL_CODES` de `src/intake/evaluation.ts` comprobada por test, sin importar `@/intake`). Petición: `{ language, text (1–2000), options: [{ key: 'o1'…'o6', description (1–200), isStatusQuo, class: 'ventana'|'canica', profile: 'convex'|'linear'|'concave' }] (1–6), items: [{ id, kind: 'warning'|'signal', option, code, byDoubt }] (1–30) }`, sin claves extra; `parseExplanationResult(input, request)` valida contra los `id` pedidos. Sin campos numéricos.
- **D8 — Proxy**: handler nuevo `createExplanationHandler` (`proxy/explanationHandler.ts`) con el mismo orden y códigos de error que el de extracción (405/401/413/400/429/500/502/504, token `INSTALLATION_TOKEN_PATTERN` importado de `./handler`), tool use forzado `record_explanations` (`proxy/explanationToolSchema.ts`, `additionalProperties: false`), `temperature: 0`, `max_tokens: 2048`, prompt ES/EN (`proxy/explanationPrompt.ts`, `EXPLANATION_PROMPT_VERSION = 1`) que: explica en lenguaje llano y adaptado al Dilema la conclusión dada sin cuestionarla ni contradecirla; para `byDoubt` pide declarar los hechos de la regla en vez de afirmar; prohíbe clasificar, recomendar, probabilidades, porcentajes y cualquier cifra; trata el texto del usuario como datos entre delimitadores. Llamada al upstream en `proxy/upstream.ts` (nuevo, genérico); `proxy/handler.ts` **no se toca** (evita conflicto con PR #22; consolidar después). `readToolUse` de `anthropic.ts` gana un parámetro `toolName` con defecto `record_extraction`. `ProxyLogEvent.event` pasa a `'extraction' | 'explanation'`. Rate limiting propio en memoria (10/h por token, 30/h por IP).
- **D9 — Modelo de redacción** (pregunta abierta "Modelo LLM"): mismo modelo que la extracción (`ANTHROPIC_MODEL`, defecto `claude-sonnet-5-5`), con override opcional `ANTHROPIC_EXPLANATION_MODEL` en `readProxyConfig`. **Motivo**: la decisión vigente es empezar con un modelo y medir; no se introduce un id de modelo nuevo sin poder probarlo (no hay key); el override permite probar uno más barato sin código.
- **D10 — Cliente y puerta en la app**: `requestExplanations(input, { endpoint, installationToken, fetchFn, timeoutMs? })` en `src/llm/explanationClient.ts` (mismo comportamiento que `requestExtraction`: solo `https://`, valida entrada y respuesta, nunca lanza, errores con código; usa el `fetchFn` inyectado, sin `fetch(` literal). Puerta inyectable `getExplainEvaluation()`/`setExplainEvaluation()` en `src/llm/explanationGateway.ts` (patrón `setNotificationScheduler`). `client.ts` **no se toca**.
- **D11 — Sin config ni token en esta base**: `llm-facts-prefill` (PR #22, sin mergear) aporta URL (`app.json` → `extra`), token anónimo (`antifragile.installationToken`) y `platformFetch`; **no se duplican**. `createExplainEvaluation({ getEndpoint, getInstallationToken, fetchFn })` recibe todo por dependencias y el valor por defecto de esta base devuelve `{ ok: false, code: 'not_configured' }` sin red. Tras mergear PR #22, una tarea pequeña cablea los valores por defecto (obligación en `PROGRESS.md`). **Motivo**: no hay proxy desplegado (prefill acaba igual en `not_configured`) y duplicar token/config chocaría con PR #22.
- **D12 — Transparencia**: si al menos un hueco muestra texto del LLM, la pantalla muestra una nota `evaluation.explanations.llmNote` ("Explicaciones redactadas por IA a partir de las conclusiones del Motor; las conclusiones no cambian."). Mientras la llamada está en curso se muestran las plantillas (sin spinner ni bloqueo).

## Non-Goals

- Cablear URL, token y `platformFetch` reales (tras PR #22); desplegar el proxy o su adaptador; rate limiting distribuido.
- Explicar la clase del Dilema/Opción, el perfil o los motivos; sellar las explicaciones en la Decisión (`commit-canica-decision`).
- Detección de crisis en la explicación (`crisis-signal-interruption`); reintentos automáticos; streaming.
- Cambios en `src/engine/`, `ENGINE_VERSION`, `client.ts`, `proxy/handler.ts`; dependencias nuevas.

## Job Story

Cuando veo la Evaluación de mi Dilema,
quiero que cada Aviso y Señal se me explique con mis Opciones y mi situación,
para entender por qué importa sin que nadie cambie la conclusión del Motor ni me dé cifras inventadas.

## Acceptance Scenarios

1. **Respuesta grabada válida (ES y EN)**: Given un Dilema `evaluated` con Aviso cóncavo en `o1` y Señales en `o1`/`o2`, y una puerta doble que devuelve la respuesta grabada. When se abre `/evaluacion/<id>`. Then cada hueco devuelto muestra el texto del LLM en lugar de la plantilla, los no devueltos muestran plantilla, aparece `llmNote` y la puerta se llamó **una vez** con `language`, texto, Opciones `o1..` e `items` derivados de la vista (sin ids de SQLite).
2. **Presupuesto**: volver a enfocar la pantalla, reiniciar el servicio (nueva instancia) o reabrirla no vuelve a llamar; las explicaciones salen de `evaluation_explanation`. Corregir y reconfirmar Hechos → una llamada nueva.
3. **Fallback**: con la puerta devolviendo cada código de error, o lanzando, la pantalla muestra exactamente los textos de plantilla de `evaluation-screen` y sin `llmNote`; con `timeout`/`server_error`/`invalid_response` no hay segunda llamada al reabrir; con `network`/`not_configured` sí hay reintento al reabrir. La puerta por defecto de esta base no usa `fetch` (el test de `evaluation-screen` sigue verificando `fetch` sin llamadas).
4. **El LLM no altera clase, perfil ni Avisos**: respuestas con clave extra (`class: 'canica'`, `warnings: []`, `confidence`), `id` no pedido (`warning:o2` sin Aviso del Motor), `id` duplicado, texto con dígito o `%` → respuesta descartada y plantillas. Con una respuesta válida, el árbol de chips (clase, perfil, Avisos, Señales, `POR DUDA`) y los `testID` son idénticos a los de la render sin LLM, y `buildEvaluationView` no recibe nada del LLM.
5. **Idioma y vista cambiada**: fila `ready` en `es` y app en `en` → plantillas sin llamar; fila con `signal:o1:lindy` firme y vista actual por duda → ese hueco con plantilla.
6. **Proxy**: fixture grabada válida → 200 `{ result }`; fuera de esquema (sin `tool_use`, `max_tokens`, `id` desconocido, dígitos, clave extra) → 502 `invalid_upstream_response`; petición inválida → 400/401/405/413; rate limit → 429; sin key → 500 sin upstream; cada petición emite un `ProxyLogEvent` `event: 'explanation'` sin texto, Opciones, token, IP ni respuesta.
7. **Borrado**: tras `deleteAllData`, `evaluation_explanation` existe y está vacía.

## Repository Research

### Files Inspected

`AGENTS.md`, `PROGRESS.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md` (`src/llm`, `src/intake`, `proxy/`), `docs/domain-model.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md`, `DESIGN.md` (Do: "explicar cada Señal en lenguaje llano"), `docs/specs/llm-proxy-extraction.md`, `docs/specs/evaluation-screen.md`, `src/llm/{index,client}.ts`, `src/llm/extraction/{contract,validate}.ts`, `src/llm/__tests__/llm-boundaries.test.ts`, `proxy/{handler,anthropic,config,logger}.ts`, `proxy/README.md`, `src/intake/evaluation.ts`, `src/intake/components/EvaluationScreen.tsx`, `app/evaluacion/[id].tsx`, `src/__tests__/evaluation-screen.test.tsx` (cabecera), `src/db/{index,migrations,dilemmaRepository}.ts`, `src/db/__tests__/migrations.test.ts` (asserta `LATEST` = 2), `src/privacy/__tests__/deleteAllData.test.ts`, `src/i18n/locales/es.ts` (bloque `evaluation`). Diff de `origin/feature/llm-facts-prefill` (PR #22) solo para medir solapes: `src/llm/{gateway,config,installationToken}.ts`, cambios en `client.ts`, `contract.ts`, `proxy/handler.ts`, `CONSTRAINTS.md`, `ARCHITECTURE.md`.

### Existing Patterns To Follow

- Contrato + validador a mano compartido (`src/llm/extraction/`), fixtures con forma de la Messages API y `proxy/testing/fakes.ts`.
- Puerta inyectable con `get*/set*` (`src/notifications`, y `gateway.ts` de PR #22).
- Servicio sin React con `db` + `Clock` y errores con código (`src/intake/*.ts`); repositorio por tabla en `src/db/`.
- Flujos con `renderRouter` y `fetch` espiado (`src/__tests__/evaluation-screen.test.tsx`).

### Current Gaps

No hay endpoint/token en la app (PR #22), ni proxy desplegado: en dispositivo solo se verán plantillas. La guarda de fronteras solo conoce `src/llm/extraction/` como contrato importable por `proxy/`.

## Technical Approach

1. **Contrato** `src/llm/explanation/`: tipos, `EXPLANATION_LIMITS` (texto 2000, Opción 200, 6 Opciones, 30 items, explicación 600), `explanationItemId(kind, option, code)`, `parseExplanationRequest`, `parseExplanationResult(input, request)` (D2–D3, D7).
2. **Proxy**: `explanationToolSchema.ts`, `explanationPrompt.ts`, `upstream.ts`, `explanationHandler.ts`; `anthropic.ts` (`toolName`, `buildAnthropicBody` genérico o `buildExplanationBody`), `config.ts` (`explanationModel`), `logger.ts` (`event`), `testing/fakes.ts` si hace falta, fixtures `proxy/__tests__/fixtures/explanation-*.json`.
3. **App LLM**: `explanationClient.ts`, `explanationGateway.ts`, exportes en `src/llm/index.ts` (añadir líneas al final para minimizar el conflicto con PR #22).
4. **DB**: `V3` en `migrations.ts`, `src/db/explanationRepository.ts` (`get(dilemmaId)`, `markRequested(dilemmaId, factsConfirmedAt, language, engineVersion)` = upsert, `markReady(dilemmaId, factsConfirmedAt, json)`, `markFailed`, `clear(dilemmaId)`; los `UPDATE` llevan `facts_confirmed_at = ?` en el `WHERE`), export en `src/db/index.ts`.
5. **Servicio** `src/intake/explanations.ts`: `buildExplanationRequest(loaded, language)` (pura: `{ request, keyToOptionId }`), `mergeExplanations(view, stored, language)` → `ReadonlyMap<itemId, string>` filtrado por `id`+`code`+`byDoubt` actuales (pura), `loadExplanations(db, clock, loaded, language, explain = getExplainEvaluation())` con D4 y deduplicador en memoria. Nunca lanza ni registra; ante error de la base devuelve mapa vacío.
6. **UI** `EvaluationScreen`: tras `loadEvaluation`, llama a `loadExplanations` (sin bloquear la render); en Avisos y Señales `explanations.get(id) ?? plantilla`; `llmNote` bajo la intro si el mapa no está vacío. El texto del LLM no pasa por i18n (contenido, como el del Dilema).

## Expected File Changes

- Nuevos: `src/llm/explanation/{contract,validate}.ts`, `src/llm/{explanationClient,explanationGateway}.ts`, `src/db/explanationRepository.ts`, `src/intake/explanations.ts`, `proxy/{explanationHandler,explanationPrompt,explanationToolSchema,upstream}.ts`, tests `src/llm/__tests__/{explanation-validate,explanation-client,explanation-gateway}.test.ts`, `src/intake/__tests__/explanations.test.ts`, `src/__tests__/evaluation-explanations.test.tsx`, `proxy/__tests__/{explanation-handler,explanation-prompt}.test.ts`, fixtures `proxy/__tests__/fixtures/explanation-*.json`.
- Modificados: `src/db/{migrations,index}.ts`, `src/db/__tests__/migrations.test.ts` (`LATEST` 3 y tabla), `src/llm/index.ts`, `src/llm/__tests__/llm-boundaries.test.ts` (contrato `explanation/` solo importa de sí mismo; `proxy/` puede importar `src/llm/explanation/`), `proxy/{anthropic,config,logger}.ts`, `proxy/__tests__/privacy.test.ts` (casos de explicación), `src/intake/index.ts`, `src/intake/components/EvaluationScreen.tsx`, `src/i18n/locales/{es,en}.ts`, `src/privacy/__tests__/deleteAllData.test.ts`.
- No se tocan: `src/engine/`, `src/llm/client.ts`, `proxy/handler.ts`, `app/`.

## Visual Design Impact

Sin componentes nuevos. El texto del LLM ocupa el mismo `Text` (`styles.body`) que la plantilla; `llmNote` usa `styles.note` (`onSurfaceVariant`). Ningún color nuevo; coral solo donde ya estaba (Avisos). Cumple `DESIGN.md` ("explicar cada Señal en lenguaje llano con el término de Taleb como etiqueta": el chip sigue siendo el término).

## i18n Impact

Nueva clave `evaluation.explanations.llmNote` en `es.ts` y `en.ts` (ES: "Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian." EN: "Explanations written by AI from the Heuristic Engine's conclusions; the conclusions do not change."). Las plantillas existentes no cambian (son el fallback). Los prompts ES/EN viven en `proxy/`, no en los catálogos.

## Durable Documentation Impact

- `ARCHITECTURE.md` — update: estado (esquema v3, explicaciones LLM), capas (`src/llm/explanation/`, puerta, `proxy/explanationHandler`), inventario (`evaluation_explanation` en `antifragile.db`, cubierta por `wipeDatabase`).
- `CONSTRAINTS.md` — update: ampliar la excepción de salida de contenido a `requestExplanations` (solo `https://`, solo vía `getExplainEvaluation()`); la regla de plantillas de la Evaluación admite sustituir **solo** el cuerpo de Avisos/Señales por texto validado del LLM; nuevas reglas: contrato de explicación cerrado (ids pedidos, sin claves extra, sin dígitos ni `%`), ≤ 1 llamada de explicación por `facts_confirmed_at` registrada antes de llamar; aclarar que `evaluation_explanation` es caché de texto y no persiste la Evaluación. Proxy: las reglas de logs/persistencia y de esquema ya aplican a `explanationHandler` (nombrarlo).
- `AGENTS.md` — no necesario (las reglas de producto no cambian).
- `docs/architecture/modules.md` — update: `src/llm` (explicación), `src/intake/explanations.ts`, `EvaluationScreen`, `src/db` (v3), `proxy/`.
- `docs/domain-model.md` — update: explicaciones redactadas = caché por confirmación, una llamada, fallback a plantilla.
- `docs/technical-discovery.md` — update: modelo de redacción decidido (D9) y flujo paso 4.
- `proxy/README.md` — update: endpoint de explicación, `ANTHROPIC_EXPLANATION_MODEL`, errores, logs.
- `docs/risks-and-open-questions.md` — ya actualizado por el planner (decisiones y riesgos); el implementer lo ajusta si cambia algo.
- `PROGRESS.md` — obligación: cablear la puerta tras PR #22.

## Product Rules Impact

- **Motor determinista; el LLM solo redacta** — aplica: el LLM recibe las conclusiones y devuelve texto para huecos cerrados; no toca `src/engine/` ni `buildEvaluationView` (escenario 4, N2, N7, N9).
- **Gate de Ventana** — no aplica (no hay compromiso).
- **Razonamiento Sellado** — no aplica (no se sella nada; `evaluation_explanation` no tiene triggers de sellado y su borrado en cascada solo ocurre si se borra el Dilema, lo que ya impide el trigger en `committed`).
- **Sin probabilidades inventadas** — aplica: esquema sin números, texto sin dígitos ni `%` (D3, N3).
- **Contenido fuera del dispositivo** — aplica: el texto y las Opciones salen solo por `requestExplanations` vía `https://` al proxy; el proxy no registra cuerpos ni respuestas (N6, N8); la caché vive en `antifragile.db`.
- **Crisis** — no aplica aquí (`crisis-signal-interruption`); riesgo: se pide explicación de un texto con señal de crisis (ya evaluado sin LLM hoy).
- **i18n** — aplica: `llmNote` ES/EN; el texto del LLM es contenido y no pasa por `t()`; el prompt se elige por idioma.

`CONSTRAINTS.md` tocadas: salida de contenido (excepción del cliente), fetch/ANTHROPIC en la app (guarda), logs del proxy, esquema sin numéricos/claves extra, plantillas de la Evaluación sin `%`, no persistir la Evaluación, almacén nuevo cubierto por `deleteAllData`, migraciones nuevas (no editar v1/v2), parámetros `?`, sin tiempo de SQLite, `Clock`, i18n, colores de `@/theme`, `await` en `renderRouter`.

## Implementation Plan

Contrato → proxy → cliente/puerta → migración y repositorio → servicio → UI → docs. Cada paso con sus tests antes de seguir.

## Implementation Tasks

1. `src/llm/explanation/` + `explanation-validate.test.ts` (escenarios 4 y D7, igualdad de códigos con `SIGNAL_CODES`).
2. `proxy/` (tool schema, prompt, upstream, handler; `anthropic`/`config`/`logger`) + fixtures + `explanation-handler.test.ts`, `explanation-prompt.test.ts`, casos en `privacy.test.ts`; ajustar `llm-boundaries.test.ts`.
3. `explanationClient.ts` + `explanationGateway.ts` + tests (https, códigos, nunca lanza, defecto `not_configured` sin `fetchFn`).
4. `V3` + `explanationRepository.ts` + `migrations.test.ts` (v3, CHECK de `state`/`language`/`json`, cascada).
5. `src/intake/explanations.ts` + `explanations.test.ts` (D4 completo con reloj fijo y puerta doble; D6; nunca lanza).
6. `EvaluationScreen` + i18n + `src/__tests__/evaluation-explanations.test.tsx` (escenarios 1–5, ES y EN, `setExplainEvaluation` en `beforeEach` y restaurar en `afterEach`).
7. `deleteAllData.test.ts` (escenario 7). Docs de la sección anterior.

## Verification Plan

- `npx jest src/llm proxy/__tests__ src/intake src/db src/privacy src/__tests__/evaluation-screen.test.tsx src/__tests__/evaluation-explanations.test.tsx`
- `./init.sh` (typecheck, lint, todos los tests; `fetch` sin llamadas en los flujos existentes).
- Guardas: `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `catalogs`, `purity`, `no-db-time-defaults`, `llm-boundaries`, `proxy/__tests__/privacy`.
- `grep -rn "console\." src/intake/explanations.ts src/llm/explanation*` sin resultados; `grep -rnE "ANTHROPIC_|x-api-key" app src` sin resultados.
- Emulador Android (Expo Go, ES y EN, también en modo avión): abrir una Evaluación existente → mismas plantillas que antes, sin `llmNote`, sin errores. Capturas `docs/evidence/llm-explanations/{es,en}-01-fallback.png`. El texto del LLM en dispositivo no se puede ver hasta cablear la puerta y desplegar el proxy: la cobertura del camino LLM es el test `renderRouter` con respuestas grabadas (justificado por D11).

### Negative Checks

Aplicar, ver fallar el test indicado y revertir (árbol idéntico):

- N1 `mergeExplanations` ignora `byDoubt` → falla escenario 5 (`explanations.test.ts`).
- N2 `parseExplanationResult` admite claves extra → falla el caso `class: 'canica'` (validate + flujo).
- N3 quitar la comprobación de dígitos/`%` → falla el caso "70%".
- N4 `loadExplanations` no consulta la fila previa → falla "no vuelve a llamar" (escenario 2).
- N5 con error de la puerta no aplicar plantilla (texto vacío) → falla el fallback del flujo.
- N6 el handler de explicación registra `req.body` en el `ProxyLogEvent` → falla `privacy.test.ts`.
- N7 aceptar `id` no pedido → falla `warning:o2`.
- N8 `requestExplanations` acepta `http://` → falla el test del cliente.
- N9 mostrar el texto del LLM en el chip de la Señal → falla "chips idénticos" (escenario 4).
- N10 marcar `failed` también ante `network` → falla "reintenta con `network`".

## Evidence To Capture

Salida de `./init.sh` (suites/tests), jest focalizado, resultado de N1–N10, capturas ES/EN en `docs/evidence/llm-explanations/`, y `docs/evidence/llm-explanations/evidence.md` al aceptar.

## Validator Checklist

- [ ] Escenarios 1–7 cubiertos por tests que usan dobles/fixtures; ningún test usa red, key real ni `.env`.
- [ ] Chips, clase, perfil y Avisos idénticos con y sin LLM; `src/engine/` y `ENGINE_VERSION` sin cambios.
- [ ] ≤ 1 llamada por `facts_confirmed_at`, registrada antes de llamar; reintento solo con errores sin consumo.
- [ ] Ninguna cifra ni `%` puede llegar a la UI desde el LLM.
- [ ] Proxy sin logs de contenido; `client.ts` y `proxy/handler.ts` intactos.
- [ ] `evaluation_explanation` en v3, documentada en el inventario y vacía tras `deleteAllData`.
- [ ] Docs de "Durable Documentation Impact" actualizadas; obligación de cableado en `PROGRESS.md`.
- [ ] Negativas re-ejecutadas (al menos N2, N4, N6, N9).

## Riesgos

- **Solape con PR #22** (`src/llm/index.ts`, `es.ts`/`en.ts`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, `risks-and-open-questions.md`, `PROGRESS.md`, `feature_list.json`; `INSTALLATION_TOKEN_PATTERN` se importa de `./handler`, que PR #22 conserva como reexportación). Tras el merge: cablear `createExplainEvaluation` con `getExtractionEndpoint`/URL de explicación, `getOrCreateInstallationToken` y `platformFetch`, y consolidar `proxy/handler.ts` y `client.ts` con `upstream.ts`/el cliente nuevo.
- **Migración v3 en paralelo**: si otra rama (p. ej. `commit-canica-decision`) añade también v3, la segunda en mergear renumera la suya (las migraciones deben ser contiguas).
- Calidad real de la redacción sin medir (fixtures a mano); el LLM podría contradecir semánticamente la conclusión en prosa: mitigado por prompt, chips deterministas y nota de transparencia, no por validación.
- Fila `requested` huérfana tras un cierre: plantillas para esa confirmación (conservador).

## Notas de implementación (implementer, 2026-12-09)

- **Reserva atómica** (refuerzo de D4, sin cambiar el comportamiento): `markRequested` es un upsert que solo reemplaza la fila de **otra** confirmación (`ON CONFLICT … DO UPDATE … WHERE facts_confirmed_at <> excluded.facts_confirmed_at`) y devuelve si reservó; si no reserva, no se llama. Por eso **N4** tal como está escrita (quitar solo la consulta de la fila previa en `loadExplanations`) **no** hace fallar ningún test: la segunda guarda sigue impidiendo la llamada. La negativa se ejecuta como **N4+N4b** (quitar la consulta y la condición de la reserva), que sí hace fallar "no vuelve a llamar" y el resto del presupuesto; N4b sola hace fallar el test del repositorio.
- **Puerta que lanza**: se trata como error que pudo consumir la llamada (`failed`, sin reintento), por ser la opción conservadora para el presupuesto (la spec solo pedía plantillas).
- Los `UPDATE`/`DELETE` del repositorio llevan además `state = 'requested'` en el `WHERE` (una fila `ready` no se pisa).
- La caché se **revalida al leer** (`parseExplanationItem` + `parseExplanationResult`): una fila manipulada con cifras o JSON roto no llega a la UI.
- Tests ya existentes con la versión de esquema fija (`persistence`, `startup-database`, `dilemma-draft`, `migrations`) pasan de v2 a v3; `proxy/__tests__/contract.test.ts` cubre también las fixtures nuevas `explanation-*.json` (su guarda "cada fixture está cubierta" sigue intacta).

## Nota de integración con `llm-facts-prefill` (implementer, 2026-12-09)

Tras mergear PR #22 en `main` y `main` en esta rama, se cierra la obligación de D11:

- **Cableado**: la puerta por defecto `getExplainEvaluation()` es ahora la real, creada al cargar el módulo con el mismo patrón que `getExtractDilemma()` (#22 no registra nada en `app/_layout.tsx`; su puerta real es el valor por defecto del módulo). `createExplainEvaluation({ getEndpoint?, generateToken?, fetchFn?, timeoutMs? })` compone `getExplanationEndpoint`, `getOrCreateInstallationToken` (token compartido con la extracción) y `platformFetch`, y llama a `requestExplanations`. `notConfiguredExplainEvaluation` queda solo como doble.
- **URL**: ni la spec ni `proxy/README.md` fijan una regla para derivar la URL de explicación de la de extracción ("cada endpoint se expone con su propia ruta en el adaptador"), así que se lee de una clave propia `app.json` → `expo.extra.explanationEndpoint` (`getExplanationEndpoint` en `src/llm/config.ts`, mismo lector que `getExtractionEndpoint`). Motivo: no inventar una convención de rutas antes de existir el adaptador; con el proxy desplegado se fijan las dos claves.
- **Errores**: como `createExtractDilemma`, sin URL → `not_configured` sin generar token ni llamar a `fetch`; fallo del token → `token_unavailable` (código nuevo de `ExplainEvaluationErrorCode`). `token_unavailable` se añade a `NO_CALL_ERROR_CODES`: garantiza que el LLM no se ejecutó, así que libera la reserva (D4 intacto: sigue habiendo como mucho una llamada por confirmación).
- **Sin consolidar**: `proxy/handler.ts`/`proxy/upstream.ts` y `src/llm/client.ts`/`src/llm/explanationClient.ts` siguen duplicados; unificarlos obliga a tocar el código aceptado de la extracción y queda como pendiente de mantenimiento en `PROGRESS.md`.
- Migraciones: `main` seguía en v2, así que la v3 (`evaluation_explanation`) se mantiene sin renumerar.
