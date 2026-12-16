# Evidence: llm-proxy-extraction

The proxy returns validated Extracted Facts from the text of a Dilemma. Status: `accepted`. Spec: `docs/specs/llm-proxy-extraction.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-08 when the feature was accepted. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file.

## Requested verification

- Contract tests with recorded LLM responses (without calling the API in CI)
- Test: out-of-schema response → controlled error
- Review: the proxy logs do not contain request bodies

## Recorded evidence

- 2026-12-08 implementer: proxy/ (platform-independent handler, anthropic.ts with forced tool use record_extraction, toolSchema.ts, prompt.ts ES/EN v1, rateLimiter.ts, logger.ts, config.ts, README.md, testing/fakes.ts) and src/llm/ (extraction/contract.ts, extraction/validate.ts, client.ts, mapping.ts, index.ts). No new dependencies, no changes in src/engine/, i18n, SQLite or UI.
- ./init.sh exit 0 (feature_list.json OK, typecheck, lint --max-warnings=0, jest --ci 41 suites / 870 tests green; before 32 suites / 692 tests).
- npx jest src/llm proxy/__tests__: 9 suites / 178 tests green (validate, client, mapping, llm-boundaries, contract, prompt, rateLimiter, handler, privacy). No test uses the real network: fetchFn always fake, apiKey 'test-key'.
- Fixtures (proxy/__tests__/fixtures/, Messages API hand-redacted with fictitious Dilemmas): valid-es.json, valid-en.json, valid-crisis-es.json (crisisSignal true) -> scenario 1; invalid-no-tool-use, invalid-extra-field (confidence 0.8), invalid-enum, invalid-two-status-quo, invalid-seven-options, invalid-text-201, invalid-max-tokens (.json) and invalid-json.txt -> scenario 2 (502 invalid_upstream_response). contract.test.ts checks that every fixture in the directory is covered.
- Scenarios 1-9 covered: handler.test.ts (1-5: 200 ES/EN with URL, model, tool_choice, system per language and text in user; 405/401/400/413; 429 with Retry-After and back to 200 when advancing now; 502 upstream_error without the text, 504 timeout, 500 config_error without fetch), privacy.test.ts (6: 20 scenarios, one event per request with allowed keys, no text, Options, token, IP, key or fixture texts in the logger, spied console or error responses), client.test.ts (7), mapping.test.ts (8), prompt.test.ts (9: 12 fields with description, D8 b-f, no digits or %).
- Negatives (apply, watch fail, revert): N1 text in the logger event -> privacy 19 failures; N2 no rejection of extra keys in parseExtractionResult -> 2 failures (validate confidence 0.8, handler invalid-extra-field); N3 no affectsOthers in the EN prompt -> prompt 2 failures; N4 null -> 'unknown' in mapping -> 2 failures; N5 forwarding the upstream body in upstream_error -> 2 failures (handler scenario 5, privacy 502); N6 allowing http:// in the client -> client 1 failure; N7 fetch( in src/intake/drafts.ts -> boundaries 1 failure, 'api.anthropic.com' in client.ts -> boundaries 1 failure; N8 rate limiter always allows -> 4 failures (rateLimiter and scenario 4); N9 type 'number' in toolSchema -> contract 1 failure. Identical tree after reverting (md5 of proxy/ and src/llm/, git diff and git status equal).
- Manual review: grep 'console.' in proxy/*.ts (without tests) -> only proxy/logger.ts:53; grep ANTHROPIC_API_KEY in src/ and app/ -> empty; no .env file created. Docs: ARCHITECTURE.md, docs/architecture/modules.md, CONSTRAINTS.md (specific client exception + 3 rules), docs/technical-discovery.md, implementation notes in the spec. No renderRouter or device smoke: the feature has no UI (spec). iOS not verified.
