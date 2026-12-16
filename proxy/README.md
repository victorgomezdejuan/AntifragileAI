# LLM proxy (extraction and explanations)

Platform-independent TypeScript handler (`createExtractionHandler` in `handler.ts`) that receives the text of a Dilemma, calls Claude (Messages API, forced tool use `record_extraction`) and returns validated Extracted Facts (`{ "result": ExtractionResult }`) or a content-free error `{ "error": "<code>" }`. Spec: `docs/specs/llm-proxy-extraction.md`.

Second handler (`llm-explanations`): `createExplanationHandler` in `explanationHandler.ts` receives the Dilemma text, its Options with the class and profile the Engine has already decided, and a closed list of slots (Warnings and Signals), calls Claude (forced tool use `record_explanations`, `temperature` 0) and returns `{ "result": { "explanations": [{ id, text }] } }` validated against the requested slots. Spec: `docs/specs/llm-explanations.md`. Each endpoint is exposed on its own route in the adapter.

The app does not import this directory. The shared contracts (types, limits, validators) live in `src/llm/extraction/` and `src/llm/explanation/`.

## Environment variables

The platform adapter passes the environment as an object (`env`). Values are never committed and no `.env` files are created in the repo.

| Variable | Required | Use |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Yes | Anthropic API key. Without it, the handler responds `500 config_error` without calling the upstream. Only in the proxy environment (managed secret), never in the app or as `EXPO_PUBLIC_*`. |
| `ANTHROPIC_MODEL` | No | Extraction model. Defaults to `claude-sonnet-5-5`. |
| `ANTHROPIC_EXPLANATION_MODEL` | No | Explanation-writing model. Defaults to the same as `ANTHROPIC_MODEL`. |

## Request and response

- Extraction: `POST` with `Authorization: Bearer <installation token>` (`^[A-Za-z0-9_-]{22,128}$`) and JSON body `{ language: 'es' | 'en', text, options? }` (≤ 16 KB).
- Explanations: same token and size limit; body `{ language, text, options: [{ key: 'o1'…'o6', description, isStatusQuo, class, profile }], items: [{ id, kind, option, code, byDoubt }] }` with no extra keys. A model response with an unrequested or duplicated `id`, an extra key or a text with digits, `%` or `‰` is `502 invalid_upstream_response` (it is never repaired).
- Errors (both handlers): 405 `method_not_allowed`, 401 `unauthorized`, 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After`), 500 `config_error`, 502 `upstream_error`, 502 `invalid_upstream_response`, 504 `upstream_timeout`.

## Privacy

- Nothing is persisted (no disk, no content cache).
- Each request emits a single `ProxyLogEvent` (`event`: `extraction` or `explanation`, `status`, `errorCode`, `latencyMs`, `model`, `inputTokens`, `outputTokens`). The body, the token, the IP and the model response are never logged; `console` is only used in `logger.ts`.
- The body of an upstream error is neither read nor forwarded.

## Rate limiting

In-memory fixed window per instance: 10 requests/hour per token and 30/hour per IP (if the adapter passes it), with separate limiters for each handler. A deployment with several instances will need a shared store (risk recorded in `docs/risks-and-open-questions.md`).

## Pending (outside this feature)

Platform adapter and deployment (EU region recommended, managed secrets). Each handler is exposed on its own route; when deploying, set the public URLs (`https://`) in `app.json` → `expo.extra.extractionEndpoint` (extraction) and `expo.extra.explanationEndpoint` (explanations). They are read by `src/llm/config.ts` (`getExtractionEndpoint`, `getExplanationEndpoint`); without them the app responds `not_configured` without network access and the Evaluation shows templates. The installation token is already generated and stored by the app (`src/llm/installationToken.ts`, `expo-crypto` UUID in `antifragile.installationToken`) with the same `INSTALLATION_TOKEN_PATTERN` from the contract, and both gateways send it (`llm-facts-prefill`, `llm-explanations`). Pending maintenance: consolidate the upstream call in `handler.ts` with `upstream.ts`.

## Tests

`npx jest src/llm proxy/__tests__`. Model responses are hand-written fixtures in `__tests__/fixtures/` with the real Messages API shape; no test calls the network or uses a real key (`'test-key'`). Re-recording against the API would be manual, outside CI and with fictitious Dilemmas.
