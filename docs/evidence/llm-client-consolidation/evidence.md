# llm-client-consolidation — evidence

Spec: `docs/specs/llm-client-consolidation.md`. Session 065 (2026-12-22).

## Verification

- proxy/handler.ts and proxy/explanationHandler.ts use one upstream module; src/llm/client.ts and src/llm/explanationClient.ts share one client
- Existing contract, client and handler tests pass unchanged (or with justified changes)
- ./init.sh passes

## Evidence

- 2026-12-22 implementer: proxy-client.test.ts (35 s default timeout with explicit timeoutMs: undefined, both clients) written first and green against the pre-refactor code (3 tests), then green after it.
- 2026-12-22 implementer: npx jest proxy src/llm src/telemetry + facts-prefill.test.tsx + evaluation-explanations-wiring.test.tsx: 24 suites / 463 tests passed. Existing tests: only llm-boundaries.test.ts changed, additions only (14 lines, D4 importer guard).
- 2026-12-22 implementer: grep 'new AbortController' in proxy and src/llm: only proxy/upstream.ts and src/llm/proxyClient.ts.
- 2026-12-22 implementer negatives (each reverted, md5 of proxy/ and src/llm sources and tests identical): N1 upstream_timeout mapped to upstream_error -> 1 failed (handler.test.ts, 504 after the timeout); N2 no https:// check -> 4 failed (both client tests and both gateway tests); N3 extra warning:o2 slot -> 1 failed (unrequested id); N4 default through object spread -> 1 failed in proxy-client.test.ts, in each wrapper separately; N5 requestFromProxy imported in gateway.ts, and re-exported by alias from src/telemetry/client.ts -> 1 failed each (D4 guard).
- 2026-12-22 implementer: ./init.sh exit 0 (140 suites / 2782 tests). Device smoke not needed: no visible change and no endpoint configured.
- 2026-12-22 validator (independiente): accept, no findings. Re-ran ./init.sh exit 0 (140 suites / 2782 tests) and the focused jest run (24 suites / 463 tests); diffed requestFromProxy against both original clients and callUpstream against callAnthropic (same logic); proxy-client.test.ts green against the origin/main clients; negatives N1-N5 re-applied, failed as expected and reverted (md5 identical); llm-boundaries.test.ts additions only; product rules, security and docs checked.
