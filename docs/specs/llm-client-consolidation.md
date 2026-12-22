# Feature Implementation Spec: The two LLM endpoints share one upstream call and one HTTPS client

## Source Feature

- `id`: llm-client-consolidation
- `area`: llm
- `depends_on`: `llm-facts-prefill` (accepted), `llm-explanations` (accepted)
- `status`: not_started (at planning time, 2026-12-22)
- `source`: `feature_list.json`

## Goal

Remove two duplications left when `llm-explanations` was integrated: the timed upstream call (inline in `proxy/handler.ts` and again in `proxy/upstream.ts`) and the app's HTTPS client (`src/llm/client.ts` and `src/llm/explanationClient.ts`). This is a behavior-preserving refactor: prefill and explanations keep the same requests, results, codes, timeouts and logs.

`llm-proxy-deployment` is still `not_started`, so the "mark as not needed" clause in the feature notes does not apply.

## Non-Goals

- No shared handler pipeline (see D2), and no change to `proxy/explanationHandler.ts`.
- No merge of `src/telemetry/client.ts`: it has a different payload, response handling and privacy boundary.
- No merge of the two gateways, and no change to contracts, validators, prompts, tool schemas, rate limits, models or timeouts.
- No deployment work, new dependencies, UI, i18n, migration or `ENGINE_VERSION` change.

## Job Story

When I change how the app or the proxy talks to the LLM,
I want each network call to exist once,
so I can fix or audit it in one place without the two endpoints drifting apart.

## Users And Permissions

- End user: no visible change.

## Acceptance Scenarios

### Scenario 1: one upstream call

Given the extraction and explanations handlers
When either calls the Messages API
Then it goes through `callAnthropic` in `proxy/upstream.ts`, and success, non-2xx, rejection and timeout give the same status, body and `ProxyLogEvent` as before.

### Scenario 2: one HTTPS client

Given `requestExtraction` and `requestExplanations`
When either is called
Then it delegates to `requestFromProxy` in `src/llm/proxyClient.ts` and returns the same result or code as before; explanations are still validated against the requested slots.

### Scenario 3: default timeout

Given a gateway that passes `timeoutMs: undefined` (both do today)
When the proxy does not respond
Then the client is still waiting at 34,999 ms and returns `timeout` at 35,000 ms.

### Scenario 4: stable surface

Given the existing importers of `@/llm`, `@/llm/client` and `proxy/handler`
When the refactor is done
Then no importer or existing test needs editing.

## Repository Research

### Files Inspected

- `proxy/handler.ts`, `proxy/explanationHandler.ts`, `proxy/upstream.ts`, `proxy/anthropic.ts` — the inline `callUpstream` and `callAnthropic` have the same semantics.
- `src/llm/client.ts`, `explanationClient.ts`, `index.ts` — the clients differ only in parsers, names and the request passed to the result parser.
- `src/llm/gateway.ts`, `explanationGateway.ts` (relevant parts) — both forward `timeoutMs`, possibly `undefined`.
- `src/telemetry/client.ts`, `gateway.ts` (imports only) — import `platformFetch`/`ClientFetch` from `@/llm/client`.
- Tests in `proxy/__tests__/` and `src/llm/__tests__/` for handlers, clients and boundaries; `telemetry-boundaries.test.ts`; `export-boundaries.test.ts` (matching lines).
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `proxy/README.md`, `PROGRESS.md`, `docs/risks-and-open-questions.md` (LLM entries).

### Static guards that see this change

| Test | Effect | Change |
| --- | --- | --- |
| `src/llm/__tests__/llm-boundaries.test.ts`, "no API key, Anthropic host, x-api-key or fetch( outside the client" | Allows `fetch(` only in `src/llm/client.ts`. It scans raw lines, **comments included**. `fetchFn(` does not match. | None: `platformFetch` stays in `client.ts`, and `proxyClient.ts` must not contain the text `fetch(`, even in a comment. |
| Same file, "there are files to watch, including the client" | Requires `client.ts` to exist. | None. |
| Same file, "proxy boundaries" | Requires both handler files; limits proxy imports, `console` and clock reads. | None: `handler.ts` only gains an import of `./upstream`. |
| `src/telemetry/__tests__/telemetry-boundaries.test.ts` | Allows only `@/llm/client` from `@/llm`. | None: `client.ts` keeps exporting `platformFetch` and `ClientFetch`. |

No existing guard needs relaxing. One case is added to `llm-boundaries.test.ts` (D4).

### Current Gaps

- No test covers the 35 s default timeout. A wrapper built as `{ timeoutMs: DEFAULT, ...options }` would let `undefined` override the default and pass every current test.

## Technical Approach

**D1 — Upstream.** `handler.ts` drops `callUpstream` and `UPSTREAM_TIMEOUT` and calls `callAnthropic`, mapping `UpstreamFailure` to `HandlerError` as `explanationHandler.ts` already does. `upstream.ts` changes only in its header comment.

**D2 — Handler dedupe stops there.** `BASE_HEADERS`, `ERROR_STATUS`, `HandlerError`, the header helpers and the request pipeline stay duplicated. The verification only asks for one upstream module, and `llm-proxy-deployment` will change this pipeline (shared rate-limit store, adapter), so that is the better moment to decide its shape. The remaining duplication is recorded in the risks table.

**D3 — Client.** New internal module `src/llm/proxyClient.ts`, not re-exported from `index.ts`:

```ts
export type ProxyClientErrorCode = /* the current eight codes */;
export type ProxyClientResult<T> = { ok: true; result: T } | { ok: false; code: ProxyClientErrorCode };
export type ClientFetch = /* moved from client.ts */;
export interface ProxyClientOptions { endpoint: string; installationToken: string; fetchFn: ClientFetch; timeoutMs: number }
export interface ProxyExchange<Req, Res> {
  parseRequest: (input: unknown) => { ok: true; value: Req } | { ok: false };
  parseResult: (result: unknown, request: Req) => { ok: true; value: Res } | { ok: false };
}
export function requestFromProxy<Req, Res>(
  input: unknown, exchange: ProxyExchange<Req, Res>, options: ProxyClientOptions,
): Promise<ProxyClientResult<Res>>;
```

- The body moves as is, keeping its order: `https://` check, input validation, call, status mapping, exact `{ result }` envelope, result validation. It keeps the abort, the late-rejection `catch` and the `clearTimeout`.
- `timeoutMs` is required here. Each wrapper keeps its default **parameter**, which also covers an explicit `undefined`.
- `client.ts` keeps `requestExtraction`, `platformFetch`, `DEFAULT_CLIENT_TIMEOUT_MS`, `ExtractionClientOptions`, and the `ExtractionClientErrorCode`/`ExtractionClientResult` names as aliases, and re-exports the `ClientFetch` type.
- `explanationClient.ts` does the same with its own names and imports `ClientFetch` from `./proxyClient`.

**D4 — Keep the content exits closed.** `requestFromProxy` can send any content, so a new case in `llm-boundaries.test.ts` asserts that, within `app/` and `src/`, only `client.ts` and `explanationClient.ts` import `proxyClient` (relative or `@/llm/proxyClient`). This keeps the two exits named in `CONSTRAINTS.md` as the only ones.

## Expected File Changes

- `proxy/handler.ts` — modify; use `callAnthropic`, drop unused imports.
- `proxy/upstream.ts` — modify; header comment only (it says `handler.ts` keeps a copy).
- `src/llm/proxyClient.ts` — create.
- `src/llm/client.ts`, `src/llm/explanationClient.ts` — modify; thin wrappers, with header comments updated.
- `src/llm/__tests__/proxy-client.test.ts` — create; Scenario 3 for both functions, with fake timers.
- `src/llm/__tests__/llm-boundaries.test.ts` — modify; add the D4 case only.
- Documentation listed below.

## Visual Design Impact

- UI involved: no

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — in the `src/llm/` entry, both clients share `proxyClient.ts`; in the `proxy/` entry, both handlers share `upstream.ts`.
- `CONSTRAINTS.md`: update — in the "MUST NOT log, store or send the content" rule, add that both exits use the internal `src/llm/proxyClient.ts`, which only they may import, guarded by `llm-boundaries.test.ts`. The `fetch(` rule stays true as written.
- `AGENTS.md`: not needed — no workflow change.
- `docs/architecture/modules.md`: update — add `proxyClient.ts`, adjust the `client.ts` and `explanationClient.ts` entries, and remove "`handler.ts` keeps its copy until consolidation" from the `upstream.ts` text.
- `proxy/README.md`: update — remove the final "Pending maintenance" sentence of the "Pending" section.
- `docs/risks-and-open-questions.md`: update — narrow the "Duplicated code between the two LLM endpoints" row to the handler pipeline (D2), to revisit in `llm-proxy-deployment`.
- `PROGRESS.md`: remove the "LLM maintenance" open item, add the session entry, and archive the oldest session if the log exceeds five.

## Product Rules Impact

- Heuristic Engine deterministic; the LLM never classifies: n.a. — Engine, contracts and validators are untouched.
- Ventana gate: n.a.
- Sealed Reasoning: n.a.
- No invented probabilities: applies — both result validators still run in the proxy and the client. Guarded by `client.test.ts` ("200 out of schema (confidence)") and `explanation-client.test.ts` ("text with a number").
- Dilemma content stays on the device; the proxy never logs bodies: applies — `https://` only, content-free codes, upstream error bodies never read. Guarded by `proxy/__tests__/privacy.test.ts`, the client tests and `llm-boundaries.test.ts`.
- Crisis signals: n.a. — checks run before the gateways, which do not change.
- i18n: n.a. — new keys: none.

`CONSTRAINTS.md` rules touched (all must keep holding): content exits; no key, host or `proxy/` import in the app and `fetch(` only in `client.ts`; no logging or forwarding in the proxy; out-of-schema responses never repaired; explanation text only for requested slots; app calls only through the two gateways.

## Implementation Tasks

- [ ] Write `proxy-client.test.ts` and see it pass against the current code, so it records existing behavior.
- [ ] Switch `handler.ts` to `callAnthropic`; run `npx jest proxy`.
- [ ] Create `proxyClient.ts` and reduce both clients to wrappers; run `npx jest src/llm src/telemetry`.
- [ ] Add the D4 guard case.
- [ ] Run the negative checks and revert each one.
- [ ] Update the documentation, run `./init.sh`, record the evidence.

## Verification Plan

- `npx jest proxy src/llm src/telemetry` passes.
- `npx jest src/__tests__/facts-prefill.test.tsx src/__tests__/evaluation-explanations-wiring.test.tsx` passes unchanged. These are the existing `renderRouter` flows that run the real clients, so no new flow test is needed.
- `git diff --stat origin/main -- '*.test.ts' '*.test.tsx'` lists only `llm-boundaries.test.ts` among existing tests, with additions only.
- `grep -rn "new AbortController" proxy src/llm` returns exactly `proxy/upstream.ts` and `src/llm/proxyClient.ts`.
- `./init.sh` exits 0 (planning baseline: 139 suites, 2778 tests).
- Device smoke: not needed. There is no visible change, and with no endpoint configured in `app.json` the app never reaches this code on a device.

### Negative Checks

Apply each one, record the failing tests, then revert:

1. In `handler.ts`, map every `UpstreamFailure` to `upstream_error` -> `handler.test.ts` "fetch that never resolves -> 504 after the timeout".
2. In `proxyClient.ts`, remove the `https://` check -> the "rejects non-https:// endpoints" case in both client tests.
3. In `explanationClient.ts`, validate the result against a request with an extra `warning:o2` slot instead of the one sent -> `explanation-client.test.ts` "unrequested id".
4. In one wrapper, replace the default parameter with `{ timeoutMs: DEFAULT, ...options }` -> `proxy-client.test.ts`.
5. Import `requestFromProxy` in `src/llm/gateway.ts` -> the D4 guard case.

## Evidence To Capture

- Jest summaries, the test-file diff stat, the `AbortController` grep, failing-test counts for the negative checks, and the `./init.sh` exit code with suite and test totals.

## Validator Checklist

- [ ] Both handlers use `callAnthropic`; both clients use `requestFromProxy`; no other copy remains in `proxy/` or `src/llm/`.
- [ ] Existing tests are unchanged except for the added D4 case; no guard was relaxed.
- [ ] Public exports of `@/llm`, `@/llm/client` and `proxy/handler` are unchanged, and `proxyClient` is not exported from `index.ts`.
- [ ] `explanationHandler.ts`, the gateways, contracts, validators and telemetry have no diff.
- [ ] Negative checks fail as described and are reverted.
- [ ] Listed documentation is updated; `feature_list.json` and `PROGRESS.md` are correct; `./init.sh` passes.
