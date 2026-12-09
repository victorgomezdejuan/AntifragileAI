# Feature Implementation Spec: El proxy devuelve Hechos Extraídos validados desde el texto de un Dilema

## Source Feature

- `id`: llm-proxy-extraction
- `area`: llm
- `depends_on`: [`engine-reversibility-rule`] (`accepted`, HEAD 9f394d2)
- `status`: not_started (al planificar, 2026-12-08; issue GitHub #12, rama `feature/llm-proxy-extraction`)
- `source`: `feature_list.json` (verificación: "Tests de contrato con respuestas LLM grabadas (sin llamar a la API en CI)", "Test: respuesta fuera de esquema → error controlado", "Revisión: los logs del proxy no contienen cuerpos de petición"; nota: "Claude con salida estructurada; modelo pendiente. Token anónimo por instalación + rate limiting. API key fuera del repo.")

## Goal

Existe un proxy LLM como **handler TypeScript puro e independiente de plataforma** (`proxy/`) que recibe `{ language, text, options? }` de un Dilema, llama a Claude (Messages API, tool use forzado) con un prompt por idioma que pide explícitamente los hechos que evitan Señales y Avisos por duda, valida la respuesta contra el esquema de Hechos Extraídos y devuelve Opciones, Hechos por Opción, Supuestos candidatos y flag de crisis; o un error controlado con código. No registra ni guarda contenido. En la app existe un cliente (`src/llm/`) que llama al proxy solo por HTTPS, vuelve a validar y ofrece la función que mapea la extracción a `OptionFactsAnswers` (`src/intake/facts.ts`). Todo se prueba con Jest y respuestas grabadas: ninguna llamada real a la API ni API key real.

## Decisiones (sesión no interactiva: se toma la opción recomendada y se registra el motivo; también en `docs/risks-and-open-questions.md`)

- **D1 — Ubicación**: el servidor vive en `proxy/` (raíz; código de servidor que ni `src/` ni `app/` importan). El contrato compartido (tipos, límites, validador) vive en `src/llm/extraction/` y es TypeScript puro (solo importa constantes de `@/engine/facts`); lo usan el proxy y el cliente. **Motivo**: un único validador para ambos lados, testeable con el Jest y el `tsc` actuales, sin un segundo paquete. El adaptador a una plataforma concreta y el despliegue quedan fuera.
- **D2 — Sin dependencias nuevas**: validador escrito a mano (como `src/engine/validation.ts` y `validateFactsInput`), sin zod/ajv; llamada a Anthropic con `fetch` **inyectado**, sin SDK. **Motivo**: `npm install` está en "ask", el esquema es pequeño y cerrado, y el `fetch` inyectado hace trivial grabar respuestas.
- **D3 — Modelo** (pregunta abierta "Modelo LLM"): `claude-sonnet-5-5` por defecto, configurable con `ANTHROPIC_MODEL` en el entorno del proxy; un único modelo para extracción. **Motivo**: la recomendación registrada es empezar con un único modelo y medir, con prioridad fiabilidad del JSON; el flag de crisis y la semántica fina (p. ej. `affectsOthers`) justifican Sonnet frente a Haiku; el coste está acotado (≤ 2 llamadas por Dilema). Probar `claude-haiku-5-5` con las mismas fixtures es optimización posterior.
- **D4 — Salida estructurada**: herramienta única `record_extraction` con `input_schema` JSON Schema (`additionalProperties: false`), `tool_choice: { type: 'tool', name: 'record_extraction' }`, `temperature: 0`, `max_tokens: 2048`, cabeceras `x-api-key` y `anthropic-version: 2023-06-01`. Se lee el bloque `tool_use`; si falta, `stop_reason: 'max_tokens'` o el `input` no valida → error controlado `invalid_upstream_response` (502). Sin reintentos.
- **D5 — Petición**: `{ language: 'es' | 'en', text: string (1–2000 tras trim), options?: string[] (0–5, cada una 1–200) }`; claves extra → 400. Límites en `EXTRACTION_LIMITS` (espejo de `DRAFT_LIMITS`, igualdad comprobada por test sin importar `@/intake` desde el contrato). Cuerpo > 16 KB → 413.
- **D6 — Respuesta** (`ExtractionResult`, estricta, sin claves extra en ningún nivel):
  - `options`: 1–6 `{ description (1–200), isStatusQuo: boolean, facts }`, como mucho 1 `isStatusQuo` y 5 propias.
  - `facts`: los 12 campos de `FACT_FIELDS` con un valor de `FACT_FIELD_VALUES` o `null` ("el texto no lo dice"); `ruinDomains` (subconjunto de `RUIN_DOMAIN_VALUES`); `lMaxText`, `upsideText` (0–200).
  - `candidateAssumptions`: 0–5 textos (1–200). `crisisSignal: boolean` (sin texto de motivo).
  - No hay ningún campo numérico: el esquema no admite probabilidades, "% confianza" ni cifras.
  - El proxy no casa Opciones devueltas con las enviadas (frágil por texto); lo hará `llm-facts-prefill`.
- **D7 — `null` del LLM ≠ "No lo sé" del usuario**: `toOptionFactsAnswers(extracted)` (en `src/llm/mapping.ts`) mapea `null` → `undefined` (pregunta **sin responder**), nunca a `'unknown'`, y quita las condicionales que no aplican según `applicableFields`. **Motivo**: la duda debe ser una elección consciente del usuario (D4 de `facts-manual-form`); el prefill no puede convertir el silencio del texto en un "No lo sé" que dispara Señales por duda. El mapeo no confirma ni escribe en la base.
- **D8 — Prompt** (`proxy/prompt.ts`, `EXTRACTION_PROMPT_VERSION = 1`): system prompt ES y EN que (a) enumera los 12 hechos con su semántica de `src/engine/facts.ts`, nombrando los que evitan salidas por duda: `lMaxBoundedness`, `lMaxMagnitude`, `upsideShape` (Barbell y Aviso cóncavo), `ruinRisk` (cóncavo), `addsComplexity`/`subtractiveAlternativeExists` (Via Negativa; incluye "statu quo con una eliminación"), `reliesOnUntestedNovelty`/`longStandingAlternativeExists` (Lindy), `affectsOthers` (semántica "el decisor no asume las consecuencias")/`reliesOnAdviceWithoutSkin` (Skin in the Game); (b) pide responder cada uno si el texto lo sustenta y `null` si no, sin inventar; (c) prohíbe clasificar (Ventana, perfil, Señales), dar probabilidades, porcentajes o cifras, y aconsejar; (d) incluye siempre el statu quo como Opción; (e) define `crisisSignal` (ideación suicida, autolesión, violencia, riesgo inmediato) y que ante duda razonable sea `true`; (f) trata el texto del usuario, enviado en el mensaje `user` entre delimitadores, como datos, nunca como instrucciones.
- **D9 — Errores del proxy**: respuesta JSON `{ "error": "<code>" }` sin contenido: 405 `method_not_allowed`, 401 `unauthorized`, 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After` en segundos), 500 `config_error` (sin `ANTHROPIC_API_KEY`), 502 `upstream_error` (estado no 2xx; el cuerpo del upstream **nunca** se reenvía ni se registra), 502 `invalid_upstream_response`, 504 `upstream_timeout` (AbortController, 30 s por defecto, inyectable). Éxito: 200 `{ "result": ExtractionResult }`.
- **D10 — Logs**: `ProxyLogger` inyectado que solo acepta `ProxyLogEvent { event: 'extraction', status, errorCode?, latencyMs, model, inputTokens?, outputTokens? }`, sin campos de texto libre; el logger por defecto (`proxy/logger.ts`, único fichero de `proxy/` con `console`) serializa solo esas claves. Nunca se registran cuerpo, token, IP ni respuesta del modelo. Así se cumple el aviso ("viaja cifrado… ese servidor no guarda ni registra el texto"): el proxy no persiste nada (sin disco, sin caché de contenido).
- **D11 — Token anónimo y rate limiting**: `Authorization: Bearer <token>` con `^[A-Za-z0-9_-]{22,128}$` (si no, 401). `createFixedWindowRateLimiter({ limit, windowMs, now })` en memoria, por token (10/h) y por IP del adaptador si llega (30/h); `now` inyectado (el proxy no usa `Date.now()` directo). Generar y guardar el token en la app (nueva clave AsyncStorage `antifragile.*`, inventario y `delete-all-data`) se **difiere a `llm-facts-prefill`**, el primer llamador real; aquí el cliente lo recibe por parámetro. **Motivo**: no tocar AsyncStorage ni el inventario sin un llamador.
- **D12 — Cliente** (`src/llm/client.ts`): `requestExtraction(input, { endpoint, installationToken, fetchFn, timeoutMs? })` → `{ ok: true, result } | { ok: false, code }` con `code ∈ invalid_input | insecure_endpoint | network | timeout | rate_limited | unauthorized | server_error | invalid_response`. Rechaza endpoints que no empiecen por `https://` **sin llamar** a `fetch` (honra "viaja cifrado"). Valida la entrada y vuelve a validar la respuesta con el mismo validador. No lanza por red, no usa `console`, los errores no llevan contenido. URL del endpoint en configuración: diferida a `llm-facts-prefill`.
- **D13 — "Respuestas grabadas"**: fixtures JSON en `proxy/__tests__/fixtures/` con la forma real de una respuesta de la Messages API (`content[].type === 'tool_use'`, `usage`, `stop_reason`), redactadas a mano con Dilemas ficticios; no hay grabación real (no hay key). Una regrabación futura contra la API es manual, fuera de CI y con textos ficticios. Tests con `apiKey: 'test-key'`.
- **D14 — Plataforma del proxy** (pregunta abierta): sigue abierta; el handler usa tipos propios (`ProxyRequest { method, headers, body, clientIp? }` → `ProxyResponse { status, headers, body }`) para adaptarse a cualquier serverless. Recomendación registrada: región UE, secretos gestionados. Despliegue y adaptador: tarea operativa posterior.

## Notas de implementación (implementer, 2026-12-08)

Precisiones tomadas dentro del alcance; ninguna cambia el contrato de D1–D14:

- **Imports relativos** en `src/llm/extraction/` y `proxy/` (`../../engine/facts`, `../src/llm/extraction/...`) en lugar del alias `@/`, para que un futuro bundle del proxy no dependa de `tsconfig.paths`. La guarda comprueba que el contrato solo importa de sí mismo y de `engine/facts`, y que `proxy/` solo importa de `proxy/` y del contrato.
- **Cliente**: 400 y 413 del proxy → `invalid_input` (la entrada ya se valida localmente; si el proxy la rechaza, es un problema de entrada, no del servidor). El sobre de la respuesta 200 debe ser exactamente `{ result }`. Timeout por defecto 35 s (algo más que los 30 s del proxy hacia el LLM).
- **Mapeo**: además de D7, `ruinDomains` solo se conserva con `ruinRisk === true` (igual que `toNewOptionFacts`).
- **Dobles de prueba** en `proxy/testing/fakes.ts` (fuera de `__tests__/` para que Jest no lo trate como suite). Las fixtures se escribieron con un script de un solo uso a partir de Dilemas ficticios redactados a mano; no hay grabación real.
- **Negativa 6**: el reemplazo por regex `^https?://` rompía la compilación del test en el script de negativas; se aplicó la variante equivalente `!endpoint.toLowerCase().startsWith('http')` (permite `http://`), con el mismo resultado esperado.

## Non-Goals

- Prefill del formulario, casar Opciones, pantalla "pedir análisis", aviso de error en UI, generar/guardar el token, URL del endpoint (`llm-facts-prefill`).
- Interrumpir el flujo por crisis y patrones locales ES/EN (`crisis-signal-interruption`); aquí solo se devuelve `crisisSignal`.
- Explicaciones redactadas (`llm-explanations`), despliegue, adaptador de plataforma, rate limiting distribuido.
- Cambios en `src/engine/`, `ENGINE_VERSION`, esquema SQLite, i18n o UI. Ninguna dependencia nueva.

## Job Story

Cuando describo un Dilema y pido análisis,
quiero que un servicio extraiga Opciones, Hechos y Supuestos candidatos de mi texto sin guardarlo,
para confirmar hechos en vez de rellenarlos desde cero, sin que mi texto quede registrado en ningún servidor.

## Users And Permissions

- App (instalación anónima con token): puede pedir extracciones dentro del límite. Sin cuentas.
- Operador del proxy: configura `ANTHROPIC_API_KEY` y `ANTHROPIC_MODEL` en el entorno; nunca ve contenido en logs.

## Acceptance Scenarios

1. **Extracción válida (ES y EN)**: Given una petición válida y una fixture grabada válida. When el handler la procesa. Then 200 con `result` que pasa `parseExtractionResult`; `fetchFn` recibió una vez `https://api.anthropic.com/v1/messages` con el modelo configurado, `tool_choice` forzado, el system prompt del idioma pedido y el texto en el mensaje `user`.
2. **Fuera de esquema → error controlado**: Given fixtures con: sin bloque `tool_use`, campo extra (`confidence: 0.8`), valor fuera de enum, 2 statu quo, 7 Opciones, texto de 201, `stop_reason: 'max_tokens'`, JSON inválido. Then 502 `{ "error": "invalid_upstream_response" }` en todos, sin contenido en el cuerpo ni en logs.
3. **Petición inválida**: método GET → 405; sin token o mal formado → 401 (sin llamar al upstream); texto vacío, > 2000, idioma `fr`, 6 Opciones, clave extra → 400; cuerpo > 16 KB → 413.
4. **Rate limiting**: con límite 2 por token, la 3.ª petición en la ventana → 429 con `Retry-After`; al avanzar `now` más allá de la ventana vuelve a 200.
5. **Upstream falla**: 500 del upstream con cuerpo que contiene el texto → 502 `upstream_error` sin ese texto; `fetchFn` que nunca resuelve → 504 tras el timeout; sin API key → 500 `config_error` sin llamar a `fetchFn`.
6. **Logs sin contenido**: en todos los escenarios anteriores, ningún evento del logger ni `console.*` (espiados) contiene el texto, las Opciones, el token, la IP ni textos de la fixture; cada petición emite exactamente un `ProxyLogEvent` con solo claves permitidas.
7. **Cliente**: `http://` → `insecure_endpoint` sin `fetch`; 200 válido → `ok: true`; 200 fuera de esquema → `invalid_response`; 429 → `rate_limited`; 401 → `unauthorized`; 5xx → `server_error`; `fetch` rechaza → `network`; timeout → `timeout`. Nunca lanza.
8. **Mapeo**: una Opción con `affectsOthers: null`, `addsComplexity: false`, `subtractiveAlternativeExists: true` → `OptionFactsAnswers` con `affectsOthers` `undefined` y sin `subtractiveAlternativeExists` (no aplica); ningún campo es `'unknown'`; `missingAnswers` lista los `null`.
9. **Prompt**: ES y EN mencionan los 12 campos y las instrucciones (b)–(f) de D8; ninguno contiene dígitos de porcentaje ni pide probabilidades.

## Repository Research

### Files Inspected

- `PROGRESS.md` — obligaciones para esta feature (prompt de hechos "por duda"; aviso de cifrado/no registro).
- `CONSTRAINTS.md` — regla "contenido fuera de `antifragile.db`" con excepción futura para este cliente; `Clock`; pureza del Motor.
- `ARCHITECTURE.md`, `docs/architecture/modules.md` (índice) — capas; no existe `src/llm/` ni `proxy/`.
- `docs/technical-discovery.md` — proxy serverless stateless, salida estructurada, token anónimo + rate limiting, contrato con respuestas grabadas, métricas sin cuerpos.
- `docs/risks-and-open-questions.md` — preguntas abiertas "Modelo LLM" y "Plataforma del proxy"; riesgos de Señales por duda.
- `src/engine/facts.ts` — `OptionFacts`, constantes de valores y semántica de cada hecho.
- `src/intake/facts.ts` — `OptionFactsAnswers`, `FACT_FIELDS`, `FACT_FIELD_VALUES`, `applicableFields`, `missingAnswers`, `FACTS_LIMITS`.
- `src/i18n/locales/es.ts` — texto del aviso (`disclaimer`) sobre cifrado y no registro.
- `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — escanea `app/` y `src/`: los prompts no viven en `src/` y no deben usar `title:`/`label:` con literales.
- `package.json`, `tsconfig.json`, `jest.setup.ts`, `eslint.config.js` — Jest `jest-expo` descubre `**/__tests__/**` en todo el repo (incluido `proxy/`), `tsc` incluye `**/*.ts`; sin zod/ajv/SDK de Anthropic.

### Existing Patterns To Follow

- Validación a mano con códigos (`src/engine/validation.ts`, `validateFactsInput`); errores con códigos, nunca contenido.
- Dependencias inyectadas (`Clock`, `db`) para tests deterministas; aquí `fetchFn`, `now`, `logger`, `setTimeout` vía `timeoutMs`.
- Guardas por texto en tests (`purity.test.ts`, `no-hardcoded-colors`).

### Current Gaps

- No hay proxy, cliente, esquema ni fixtures. No hay token de instalación (D11). No hay plataforma de despliegue (D14).

## Technical Approach

`src/llm/extraction/contract.ts` define tipos, `EXTRACTION_LIMITS`, `EXTRACTED_FACT_FIELDS` (igual a `FACT_FIELDS`, por test) y valores permitidos (de `@/engine/facts`). `validate.ts` exporta `parseExtractionRequest(unknown)` y `parseExtractionResult(unknown)` → `{ ok: true, value } | { ok: false, code }` (estricto: tipos, enums, longitudes tras trim, cardinalidades, sin claves extra). `proxy/toolSchema.ts` construye el JSON Schema de `record_extraction` desde las mismas constantes. `proxy/prompt.ts` arma `system` y `messages` por idioma. `proxy/anthropic.ts` construye la petición y extrae el `input` del `tool_use` y `usage`. `proxy/handler.ts` exporta `createExtractionHandler(deps)` → `(req: ProxyRequest) => Promise<ProxyResponse>` con el orden: método → token → tamaño → JSON/validación → rate limit → config → upstream (timeout) → validación → 200; un único `logger.log` en `finally`. `proxy/rateLimiter.ts` y `proxy/logger.ts` según D10–D11. `proxy/config.ts` lee `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL` de un objeto `env` pasado por el adaptador (en tests, objeto literal). `src/llm/client.ts` y `src/llm/mapping.ts` según D7 y D12.

## Expected File Changes

- `src/llm/extraction/contract.ts`, `src/llm/extraction/validate.ts`, `src/llm/index.ts` — create.
- `src/llm/client.ts`, `src/llm/mapping.ts` — create.
- `src/llm/__tests__/validate.test.ts`, `client.test.ts`, `mapping.test.ts`, `llm-boundaries.test.ts` (guarda) — create.
- `proxy/handler.ts`, `proxy/anthropic.ts`, `proxy/prompt.ts`, `proxy/toolSchema.ts`, `proxy/rateLimiter.ts`, `proxy/logger.ts`, `proxy/config.ts`, `proxy/README.md` (variables de entorno, sin valores) — create.
- `proxy/__tests__/handler.test.ts`, `contract.test.ts` (fixtures), `prompt.test.ts`, `rateLimiter.test.ts`, `privacy.test.ts`, `fixtures/*.json` — create.
- `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md`, `docs/technical-discovery.md` (línea de modelo/mecanismo) — modify (ver abajo).
- `feature_list.json` (solo esta entrada), `PROGRESS.md` (sesión breve y cierre de las dos obligaciones de esta feature, dejando la de prefill) — modify.

## Visual Design Impact

- UI involved: no. Sin pantallas, sin tokens, sin textos de UI.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — nuevas superficies `proxy/` (servidor, no importado por la app) y `src/llm/` (contrato + cliente; única salida de contenido); diagrama de capas.
- `CONSTRAINTS.md`: update — (1) concretar la excepción de la regla de contenido: solo `src/llm/client.ts` envía contenido y solo por `https://` al proxy; (2) `src/` y `app/` **MUST NOT** contener la API key, `api.anthropic.com`, `x-api-key` ni importar `proxy/`; la key solo en el entorno del proxy, nunca `EXPO_PUBLIC_*`; (3) el proxy **MUST NOT** registrar ni persistir cuerpos, tokens, IPs ni respuestas del modelo: solo `ProxyLogEvent`; `console` solo en `proxy/logger.ts`; (4) el esquema de extracción **MUST NOT** tener campos numéricos ni admitir claves extra, y `null` del LLM se mapea a "sin responder", nunca a "No lo sé".
- `AGENTS.md`: not needed — no cambia el flujo de agentes.
- `docs/architecture/modules.md`: update — sección `src/llm/` y `proxy/`.
- `docs/technical-discovery.md`: update mínimo — modelo y mecanismo (tool use forzado) decididos.
- `docs/risks-and-open-questions.md`: ya actualizado por el planner (D3, D7, D11, D14).

## Product Rules Impact

- Motor determinista; el LLM solo extrae: **aplica**. El esquema no tiene campos de clase, perfil, Señal ni Aviso; el prompt prohíbe clasificar; `src/engine/` no cambia (`purity.test.ts` sigue verde). Test: claves exactas del esquema y prompt.
- Ventana con Pre-mortem/Contención/L_max: n.a.
- Razonamiento Sellado: n.a. (no se escribe en la base).
- Sin probabilidades inventadas: **aplica**. Sin campos numéricos; claves extra rechazadas (`confidence` → 502); el prompt prohíbe cifras. Test: escenario 2 y 9.
- Contenido fuera del dispositivo / el proxy no registra cuerpos: **aplica**. HTTPS obligatorio en el cliente, logger tipado, sin reenviar cuerpo del upstream, sin persistencia. Tests: `privacy.test.ts`, `client.test.ts`, `llm-boundaries.test.ts`.
- Crisis interrumpe: **aplica parcialmente**. Se devuelve `crisisSignal`; la interrupción es de `crisis-signal-interruption`.
- i18n: n.a. para UI (sin texto de UI, sin claves nuevas); los prompts por idioma ES/EN no son copy de UI.

`CONSTRAINTS.md` que toca: contenido fuera de `antifragile.db` (excepción); `Clock`/no `Date.now()` en dominio (el proxy recibe `now`); dependencias (ninguna nueva; si alguna hiciera falta, `npx expo install`); pureza del Motor (sin cambios); "No lo sé" → `null` (D7 lo distingue del `null` del LLM); `no-hardcoded-ui-strings` (los prompts quedan fuera de `src/`).

## Implementation Plan

1. Contrato y validador en `src/llm/extraction/` con sus tests (incluida igualdad con `FACT_FIELDS`, `DRAFT_LIMITS`, `FACTS_LIMITS.textMax`).
2. `proxy/toolSchema.ts`, `prompt.ts`, `anthropic.ts` y fixtures; tests de contrato y prompt.
3. `rateLimiter.ts`, `logger.ts`, `config.ts`, `handler.ts`; tests de handler y privacidad.
4. `src/llm/client.ts` y `mapping.ts` con tests; guarda `llm-boundaries.test.ts`.
5. Docs duraderas, `feature_list.json`, `PROGRESS.md`; `./init.sh`; negativas.

## Implementation Tasks

- [ ] `contract.ts` + `validate.ts` + `validate.test.ts` (válidos, cada causa de rechazo, sin claves extra, sin números).
- [ ] `toolSchema.ts` (enums desde constantes; test de que enumera exactamente `EXTRACTED_FACT_FIELDS` y valores, `additionalProperties: false` en todos los objetos, ningún `type: 'number'|'integer'`).
- [ ] `prompt.ts` ES/EN + `prompt.test.ts` (12 campos, D8 b–f, sin `%`).
- [ ] Fixtures válidas ES/EN (incluido un caso `crisisSignal: true`) e inválidas (escenario 2); `contract.test.ts`.
- [ ] `rateLimiter.ts` + test con `now` falso; `logger.ts`; `config.ts`.
- [ ] `handler.ts` + `handler.test.ts` (escenarios 1–5) + `privacy.test.ts` (escenario 6, espía de `console.*` y logger).
- [ ] `client.ts` + `client.test.ts` (escenario 7, `fetchFn` falso, timers falsos de Jest para timeout).
- [ ] `mapping.ts` + `mapping.test.ts` (escenario 8).
- [ ] `llm-boundaries.test.ts`: en `app/` y `src/` (sin `__tests__`) no aparecen `api.anthropic.com`, `x-api-key`, `ANTHROPIC_`, imports de `proxy/`; `fetch(` solo en `src/llm/client.ts`; en `proxy/` (sin `__tests__`) `console.` solo en `logger.ts`, y no hay `Date.now`/`new Date()`.
- [ ] Docs, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/llm proxy` — todos verdes; ningún test usa red real (`fetchFn` siempre falso).
- Standard gate: `./init.sh` (check de `feature_list.json` + typecheck + lint + test), guardas existentes intactas.
- Revisión manual registrada: `grep -rn "console\." proxy --include=*.ts` solo en `logger.ts` y tests; `grep -rn "ANTHROPIC_API_KEY" src app` vacío; ningún `.env` creado.
- Flow coverage: no se añade test `renderRouter`: la feature no cambia UI, navegación ni datos persistidos; el flujo de usuario llega con `llm-facts-prefill`. Cobertura por tests de contrato, handler y cliente.
- Device smoke: no aplica (sin UI ni endpoint desplegado). iOS no verificado.

### Negative Checks

1. Añadir `text: body.text` (con cast) al evento del logger → `privacy.test.ts` falla.
2. Quitar el rechazo de claves extra en `parseExtractionResult` → falla el caso `confidence: 0.8` (validate y handler).
3. Quitar `affectsOthers` del prompt EN → `prompt.test.ts` falla.
4. Mapear `null` → `'unknown'` en `mapping.ts` → `mapping.test.ts` falla.
5. Reenviar el cuerpo del upstream en `upstream_error` → `handler.test.ts`/`privacy.test.ts` fallan.
6. Permitir `http://` en el cliente → `client.test.ts` falla.
7. Añadir `fetch(` en `src/intake/drafts.ts` o `'api.anthropic.com'` en `src/llm/client.ts` → `llm-boundaries.test.ts` falla.
8. Desactivar el rate limiter (siempre permite) → escenario 4 falla.
9. Añadir `type: 'number'` a una propiedad de `toolSchema.ts` → test del esquema falla.

Registrar el número de tests que fallan en cada una y comprobar el árbol idéntico tras revertir (`git status`/`git diff`).

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), de `npx jest src/llm proxy` y de cada negativa (n.º de fallos).
- Resultado de los `grep` de la revisión de logs y de la key.
- Lista de fixtures y qué escenario cubre cada una.

## Validator Checklist

- [ ] Alcance: sin UI, sin prefill, sin token persistido, sin despliegue, sin dependencias nuevas, sin cambios en `src/engine/`.
- [ ] Escenarios 1–9 cubiertos por tests y verdes; ningún test llama a la red ni usa una key real; no hay `.env`.
- [ ] Prompt ES/EN pide los 12 hechos con la semántica de D8 (obligación de `PROGRESS.md`).
- [ ] Logs y errores sin contenido; cliente solo HTTPS (cumple el aviso).
- [ ] `null` del LLM → sin responder; nunca `'unknown'`; nada se confirma.
- [ ] Negativas fallan como se describe; árbol idéntico tras revertirlas.
- [ ] Guardas existentes no relajadas; `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md` actualizados.
- [ ] `feature_list.json` (solo esta entrada) y `PROGRESS.md` actualizados.
