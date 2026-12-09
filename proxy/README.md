# Proxy LLM (extracción y explicaciones)

Handler TypeScript independiente de plataforma (`createExtractionHandler` en `handler.ts`) que recibe el texto de un Dilema, llama a Claude (Messages API, tool use forzado `record_extraction`) y devuelve Hechos Extraídos validados (`{ "result": ExtractionResult }`) o un error `{ "error": "<code>" }` sin contenido. Spec: `docs/specs/llm-proxy-extraction.md`.

Segundo handler (`llm-explanations`): `createExplanationHandler` en `explanationHandler.ts` recibe el texto del Dilema, sus Opciones con la clase y el perfil que ya decidió el Motor y una lista cerrada de huecos (Avisos y Señales), llama a Claude (tool use forzado `record_explanations`, `temperature` 0) y devuelve `{ "result": { "explanations": [{ id, text }] } }` validado contra los huecos pedidos. Spec: `docs/specs/llm-explanations.md`. Cada endpoint se expone con su propia ruta en el adaptador.

La app no importa este directorio. Los contratos compartidos (tipos, límites, validadores) viven en `src/llm/extraction/` y `src/llm/explanation/`.

## Variables de entorno

El adaptador de plataforma pasa el entorno como objeto (`env`). Nunca se versionan valores ni se crean ficheros `.env` en el repo.

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Sí | API key de Anthropic. Sin ella, el handler responde `500 config_error` sin llamar al upstream. Solo en el entorno del proxy (secreto gestionado), nunca en la app ni como `EXPO_PUBLIC_*`. |
| `ANTHROPIC_MODEL` | No | Modelo de extracción. Por defecto `claude-sonnet-5-5`. |
| `ANTHROPIC_EXPLANATION_MODEL` | No | Modelo de redacción de explicaciones. Por defecto, el mismo que `ANTHROPIC_MODEL`. |

## Petición y respuesta

- Extracción: `POST` con `Authorization: Bearer <token de instalación>` (`^[A-Za-z0-9_-]{22,128}# Proxy LLM (extracción y explicaciones)

Handler TypeScript independiente de plataforma (`createExtractionHandler` en `handler.ts`) que recibe el texto de un Dilema, llama a Claude (Messages API, tool use forzado `record_extraction`) y devuelve Hechos Extraídos validados (`{ "result": ExtractionResult }`) o un error `{ "error": "<code>" }` sin contenido. Spec: `docs/specs/llm-proxy-extraction.md`.

Segundo handler (`llm-explanations`): `createExplanationHandler` en `explanationHandler.ts` recibe el texto del Dilema, sus Opciones con la clase y el perfil que ya decidió el Motor y una lista cerrada de huecos (Avisos y Señales), llama a Claude (tool use forzado `record_explanations`, `temperature` 0) y devuelve `{ "result": { "explanations": [{ id, text }] } }` validado contra los huecos pedidos. Spec: `docs/specs/llm-explanations.md`. Cada endpoint se expone con su propia ruta en el adaptador.

La app no importa este directorio. Los contratos compartidos (tipos, límites, validadores) viven en `src/llm/extraction/` y `src/llm/explanation/`.

## Variables de entorno

El adaptador de plataforma pasa el entorno como objeto (`env`). Nunca se versionan valores ni se crean ficheros `.env` en el repo.

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Sí | API key de Anthropic. Sin ella, el handler responde `500 config_error` sin llamar al upstream. Solo en el entorno del proxy (secreto gestionado), nunca en la app ni como `EXPO_PUBLIC_*`. |
| `ANTHROPIC_MODEL` | No | Modelo de extracción. Por defecto `claude-sonnet-5-5`. |
| `ANTHROPIC_EXPLANATION_MODEL` | No | Modelo de redacción de explicaciones. Por defecto, el mismo que `ANTHROPIC_MODEL`. |

## Petición y respuesta

) y cuerpo JSON `{ language: 'es' | 'en', text, options? }` (≤ 16 KB).
- Explicaciones: mismo token y límite de tamaño; cuerpo `{ language, text, options: [{ key: 'o1'…'o6', description, isStatusQuo, class, profile }], items: [{ id, kind, option, code, byDoubt }] }` sin claves extra. Una respuesta del modelo con un `id` no pedido, duplicado, una clave extra o un texto con dígitos, `%` o `‰` es `502 invalid_upstream_response` (nunca se repara).
- Errores (ambos handlers): 405 `method_not_allowed`, 401 `unauthorized`, 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After`), 500 `config_error`, 502 `upstream_error`, 502 `invalid_upstream_response`, 504 `upstream_timeout`.

## Privacidad

- No persiste nada (sin disco ni caché de contenido).
- Cada petición emite un único `ProxyLogEvent` (`event`: `extraction` o `explanation`, `status`, `errorCode`, `latencyMs`, `model`, `inputTokens`, `outputTokens`). Nunca se registran el cuerpo, el token, la IP ni la respuesta del modelo; `console` solo se usa en `logger.ts`.
- El cuerpo de un error del upstream no se lee ni se reenvía.

## Rate limiting

Ventana fija en memoria por instancia: 10 peticiones/hora por token y 30/hora por IP (si el adaptador la pasa), con limitadores separados para cada handler. Un despliegue con varias instancias necesitará un almacén compartido (riesgo registrado en `docs/risks-and-open-questions.md`).

## Pendiente (fuera de esta feature)

Adaptador de plataforma y despliegue (región UE recomendada, secretos gestionados). Cada handler se expone con su propia ruta; al desplegar, fijar las URL públicas (`https://`) en `app.json` → `expo.extra.extractionEndpoint` (extracción) y `expo.extra.explanationEndpoint` (explicaciones). Las lee `src/llm/config.ts` (`getExtractionEndpoint`, `getExplanationEndpoint`); sin ellas la app responde `not_configured` sin red y la Evaluación muestra plantillas. El token de instalación ya lo genera y guarda la app (`src/llm/installationToken.ts`, UUID de `expo-crypto` en `antifragile.installationToken`) con el mismo `INSTALLATION_TOKEN_PATTERN` del contrato y lo envían las dos puertas (`llm-facts-prefill`, `llm-explanations`). Pendiente de mantenimiento: consolidar la llamada al upstream de `handler.ts` con `upstream.ts`.

## Tests

`npx jest src/llm proxy/__tests__`. Las respuestas del modelo son fixtures redactadas a mano en `__tests__/fixtures/` con la forma real de la Messages API; ningún test llama a la red ni usa una key real (`'test-key'`). Una regrabación contra la API sería manual, fuera de CI y con Dilemas ficticios.
