# Proxy LLM de extracción

Handler TypeScript independiente de plataforma (`createExtractionHandler` en `handler.ts`) que recibe el texto de un Dilema, llama a Claude (Messages API, tool use forzado `record_extraction`) y devuelve Hechos Extraídos validados (`{ "result": ExtractionResult }`) o un error `{ "error": "<code>" }` sin contenido. Spec: `docs/specs/llm-proxy-extraction.md`.

La app no importa este directorio. El contrato compartido (tipos, límites, validador) vive en `src/llm/extraction/`.

## Variables de entorno

El adaptador de plataforma pasa el entorno como objeto (`env`). Nunca se versionan valores ni se crean ficheros `.env` en el repo.

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Sí | API key de Anthropic. Sin ella, el handler responde `500 config_error` sin llamar al upstream. Solo en el entorno del proxy (secreto gestionado), nunca en la app ni como `EXPO_PUBLIC_*`. |
| `ANTHROPIC_MODEL` | No | Modelo de extracción. Por defecto `claude-sonnet-5-5`. |

## Petición y respuesta

- `POST` con `Authorization: Bearer <token de instalación>` (`^[A-Za-z0-9_-]{22,128}$`) y cuerpo JSON `{ language: 'es' | 'en', text, options? }` (≤ 16 KB).
- Errores: 405 `method_not_allowed`, 401 `unauthorized`, 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After`), 500 `config_error`, 502 `upstream_error`, 502 `invalid_upstream_response`, 504 `upstream_timeout`.

## Privacidad

- No persiste nada (sin disco ni caché de contenido).
- Cada petición emite un único `ProxyLogEvent` (`event`, `status`, `errorCode`, `latencyMs`, `model`, `inputTokens`, `outputTokens`). Nunca se registran el cuerpo, el token, la IP ni la respuesta del modelo; `console` solo se usa en `logger.ts`.
- El cuerpo de un error del upstream no se lee ni se reenvía.

## Rate limiting

Ventana fija en memoria por instancia: 10 peticiones/hora por token y 30/hora por IP (si el adaptador la pasa). Un despliegue con varias instancias necesitará un almacén compartido (riesgo registrado en `docs/risks-and-open-questions.md`).

## Pendiente (fuera de esta feature)

Adaptador de plataforma y despliegue (región UE recomendada, secretos gestionados). Al desplegar, fijar la URL pública (`https://`) en `app.json` → `expo.extra.extractionEndpoint` (la lee `src/llm/config.ts`; sin ella la app responde `not_configured` sin red). El token de instalación ya lo genera y guarda la app (`src/llm/installationToken.ts`, UUID de `expo-crypto` en `antifragile.installationToken`) con el mismo `INSTALLATION_TOKEN_PATTERN` del contrato (`llm-facts-prefill`).

## Tests

`npx jest src/llm proxy/__tests__`. Las respuestas del modelo son fixtures redactadas a mano en `__tests__/fixtures/` con la forma real de la Messages API; ningún test llama a la red ni usa una key real (`'test-key'`). Una regrabación contra la API sería manual, fuera de CI y con Dilemas ficticios.
