# Feature Implementation Spec: The proxy returns validated Extracted Facts from a Dilemma's text

## Source Feature

- `id`: llm-proxy-extraction
- `area`: llm
- `depends_on`: [`engine-reversibility-rule`] (`accepted`, HEAD 9f394d2)
- `status`: not_started (at planning time, 2026-12-08; GitHub issue #12, branch `feature/llm-proxy-extraction`)
- `source`: `feature_list.json` (verification: "Contract tests with recorded LLM responses (without calling the API in CI)", "Test: off-schema response → controlled error", "Review: the proxy logs do not contain request bodies"; note: "Claude with structured output; model pending. Anonymous token per installation + rate limiting. API key outside the repo.")

## Goal

There is an LLM proxy as a **pure, platform-independent TypeScript handler** (`proxy/`) that receives `{ language, text, options? }` from a Dilemma, calls Claude (Messages API, forced tool use) with a per-language prompt that explicitly asks for the facts that avoid Signals and Warnings by doubt, validates the response against the Extracted Facts schema and returns Options, Facts per Option, candidate Assumptions and a crisis flag; or a controlled error with a code. It does not log or store content. In the app there is a client (`src/llm/`) that calls the proxy only over HTTPS, re-validates and offers the function that maps the extraction to `OptionFactsAnswers` (`src/intake/facts.ts`). Everything is tested with Jest and recorded responses: no real API call or real API key.

## Decisions (non-interactive session: the recommended option is taken and the reason recorded; also in `docs/risks-and-open-questions.md`)

- **D1 — Location**: the server lives in `proxy/` (root; server code that neither `src/` nor `app/` imports). The shared contract (types, limits, validator) lives in `src/llm/extraction/` and is pure TypeScript (it only imports constants from `@/engine/facts`); both the proxy and the client use it. **Reason**: a single validator for both sides, testable with the current Jest and `tsc`, without a second package. The adapter to a specific platform and the deployment are left out.
- **D2 — No new dependencies**: hand-written validator (like `src/engine/validation.ts` and `validateFactsInput`), no zod/ajv; call to Anthropic with an **injected** `fetch`, no SDK. **Reason**: `npm install` is in "ask", the schema is small and closed, and the injected `fetch` makes recording responses trivial.
- **D3 — Model** (open question "LLM model"): `claude-sonnet-5-5` by default, configurable with `ANTHROPIC_MODEL` in the proxy environment; a single model for extraction. **Reason**: the recorded recommendation is to start with a single model and measure, prioritizing JSON reliability; the crisis flag and the fine semantics (e.g. `affectsOthers`) justify Sonnet over Haiku; the cost is bounded (≤ 2 calls per Dilemma). Trying `claude-haiku-5-5` with the same fixtures is a later optimization.
- **D4 — Structured output**: single tool `record_extraction` with a JSON Schema `input_schema` (`additionalProperties: false`), `tool_choice: { type: 'tool', name: 'record_extraction' }`, `temperature: 0`, `max_tokens: 2048`, headers `x-api-key` and `anthropic-version: 2023-06-01`. The `tool_use` block is read; if it is missing, `stop_reason: 'max_tokens'` or the `input` does not validate → controlled error `invalid_upstream_response` (502). No retries.
- **D5 — Request**: `{ language: 'es' | 'en', text: string (1–2000 after trim), options?: string[] (0–5, each 1–200) }`; extra keys → 400. Limits in `EXTRACTION_LIMITS` (mirror of `DRAFT_LIMITS`, equality checked by a test without importing `@/intake` from the contract). Body > 16 KB → 413.
- **D6 — Response** (`ExtractionResult`, strict, no extra keys at any level):
  - `options`: 1–6 `{ description (1–200), isStatusQuo: boolean, facts }`, at most 1 `isStatusQuo` and 5 user ones.
  - `facts`: the 12 fields of `FACT_FIELDS` with a value from `FACT_FIELD_VALUES` or `null` ("the text does not say"); `ruinDomains` (subset of `RUIN_DOMAIN_VALUES`); `lMaxText`, `upsideText` (0–200).
  - `candidateAssumptions`: 0–5 texts (1–200). `crisisSignal: boolean` (no reason text).
  - There is no numeric field: the schema does not accept probabilities, "% confidence" or figures.
  - The proxy does not match returned Options with the ones sent (fragile by text); `llm-facts-prefill` will.
- **D7 — LLM `null` ≠ the user's "I don't know"**: `toOptionFactsAnswers(extracted)` (in `src/llm/mapping.ts`) maps `null` → `undefined` (**unanswered** question), never to `'unknown'`, and drops the conditionals that do not apply according to `applicableFields`. **Reason**: doubt must be a conscious choice by the user (D4 of `facts-manual-form`); the prefill cannot turn the text's silence into an "I don't know" that triggers Signals by doubt. The mapping neither confirms nor writes to the database.
- **D8 — Prompt** (`proxy/prompt.ts`, `EXTRACTION_PROMPT_VERSION = 1`): ES and EN system prompt that (a) lists the 12 facts with their semantics from `src/engine/facts.ts`, naming those that avoid by-doubt outputs: `lMaxBoundedness`, `lMaxMagnitude`, `upsideShape` (Barbell and concave Warning), `ruinRisk` (concave), `addsComplexity`/`subtractiveAlternativeExists` (Via Negativa; includes "status quo with a removal"), `reliesOnUntestedNovelty`/`longStandingAlternativeExists` (Lindy), `affectsOthers` (semantics "the decision-maker does not bear the consequences")/`reliesOnAdviceWithoutSkin` (Skin in the Game); (b) asks to answer each one if the text supports it and `null` if not, without inventing; (c) forbids classifying (Ventana, profile, Signals), giving probabilities, percentages or figures, and advising; (d) always includes the status quo as an Option; (e) defines `crisisSignal` (suicidal ideation, self-harm, violence, immediate risk) and that under reasonable doubt it is `true`; (f) treats the user's text, sent in the `user` message between delimiters, as data, never as instructions.
- **D9 — Proxy errors**: JSON response `{ "error": "<code>" }` without content: 405 `method_not_allowed`, 401 `unauthorized`, 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After` in seconds), 500 `config_error` (no `ANTHROPIC_API_KEY`), 502 `upstream_error` (non-2xx status; the upstream body is **never** forwarded or logged), 502 `invalid_upstream_response`, 504 `upstream_timeout` (AbortController, 30 s by default, injectable). Success: 200 `{ "result": ExtractionResult }`.
- **D10 — Logs**: injected `ProxyLogger` that only accepts `ProxyLogEvent { event: 'extraction', status, errorCode?, latencyMs, model, inputTokens?, outputTokens? }`, without free-text fields; the default logger (`proxy/logger.ts`, the only file in `proxy/` with `console`) serializes only those keys. Body, token, IP and model response are never logged. This fulfills the disclaimer ("it travels encrypted… that server does not store or log the text"): the proxy persists nothing (no disk, no content cache).
- **D11 — Anonymous token and rate limiting**: `Authorization: Bearer <token>` with `^[A-Za-z0-9_-]{22,128}$` (otherwise 401). In-memory `createFixedWindowRateLimiter({ limit, windowMs, now })`, per token (10/h) and per IP from the adapter if provided (30/h); `now` injected (the proxy does not use `Date.now()` directly). Generating and storing the token in the app (new AsyncStorage key `antifragile.*`, inventory and `delete-all-data`) is **deferred to `llm-facts-prefill`**, the first real caller; here the client receives it as a parameter. **Reason**: do not touch AsyncStorage or the inventory without a caller.
- **D12 — Client** (`src/llm/client.ts`): `requestExtraction(input, { endpoint, installationToken, fetchFn, timeoutMs? })` → `{ ok: true, result } | { ok: false, code }` with `code ∈ invalid_input | insecure_endpoint | network | timeout | rate_limited | unauthorized | server_error | invalid_response`. It rejects endpoints that do not start with `https://` **without calling** `fetch` (honors "travels encrypted"). It validates the input and re-validates the response with the same validator. It does not throw on network errors, does not use `console`, errors carry no content. Endpoint URL in configuration: deferred to `llm-facts-prefill`.
- **D13 — "Recorded responses"**: JSON fixtures in `proxy/__tests__/fixtures/` with the real shape of a Messages API response (`content[].type === 'tool_use'`, `usage`, `stop_reason`), hand-written with fictitious Dilemmas; there is no real recording (there is no key). A future re-recording against the API is manual, outside CI and with fictitious texts. Tests with `apiKey: 'test-key'`.
- **D14 — Proxy platform** (open question): still open; the handler uses its own types (`ProxyRequest { method, headers, body, clientIp? }` → `ProxyResponse { status, headers, body }`) to adapt to any serverless. Recorded recommendation: EU region, managed secrets. Deployment and adapter: later operational task.

## Implementation notes (implementer, 2026-12-08)

Clarifications made within scope; none changes the D1–D14 contract:

- **Relative imports** in `src/llm/extraction/` and `proxy/` (`../../engine/facts`, `../src/llm/extraction/...`) instead of the `@/` alias, so that a future proxy bundle does not depend on `tsconfig.paths`. The guard checks that the contract only imports from itself and from `engine/facts`, and that `proxy/` only imports from `proxy/` and the contract.
- **Client**: proxy 400 and 413 → `invalid_input` (the input is already validated locally; if the proxy rejects it, it is an input problem, not a server one). The 200 response envelope must be exactly `{ result }`. Default timeout 35 s (a bit more than the proxy's 30 s towards the LLM).
- **Mapping**: in addition to D7, `ruinDomains` is only kept with `ruinRisk === true` (same as `toNewOptionFacts`).
- **Test doubles** in `proxy/testing/fakes.ts` (outside `__tests__/` so Jest does not treat it as a suite). The fixtures were written with a one-off script from hand-written fictitious Dilemmas; there is no real recording.
- **Negative 6**: the regex replacement `^https?://` broke the test compilation in the negatives script; the equivalent variant `!endpoint.toLowerCase().startsWith('http')` (allows `http://`) was applied, with the same expected result.

## Non-Goals

- Form prefill, matching Options, "request analysis" screen, error notice in the UI, generating/storing the token, endpoint URL (`llm-facts-prefill`).
- Interrupting the flow on crisis and local ES/EN patterns (`crisis-signal-interruption`); here only `crisisSignal` is returned.
- Written explanations (`llm-explanations`), deployment, platform adapter, distributed rate limiting.
- Changes in `src/engine/`, `ENGINE_VERSION`, SQLite schema, i18n or UI. No new dependencies.

## Job Story

When I describe a Dilemma and request analysis,
I want a service to extract Options, Facts and candidate Assumptions from my text without storing it,
so I can confirm facts instead of filling them in from scratch, without my text being logged on any server.

## Users And Permissions

- App (anonymous installation with a token): can request extractions within the limit. No accounts.
- Proxy operator: configures `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` in the environment; never sees content in logs.

## Acceptance Scenarios

1. **Valid extraction (ES and EN)**: Given a valid request and a valid recorded fixture. When the handler processes it. Then 200 with a `result` that passes `parseExtractionResult`; `fetchFn` received `https://api.anthropic.com/v1/messages` once with the configured model, forced `tool_choice`, the system prompt of the requested language and the text in the `user` message.
2. **Off-schema → controlled error**: Given fixtures with: no `tool_use` block, extra field (`confidence: 0.8`), out-of-enum value, 2 status quos, 7 Options, 201-character text, `stop_reason: 'max_tokens'`, invalid JSON. Then 502 `{ "error": "invalid_upstream_response" }` in all of them, without content in the body or in logs.
3. **Invalid request**: GET method → 405; no token or malformed → 401 (without calling the upstream); empty text, > 2000, language `fr`, 6 Options, extra key → 400; body > 16 KB → 413.
4. **Rate limiting**: with a limit of 2 per token, the 3rd request in the window → 429 with `Retry-After`; advancing `now` beyond the window returns 200 again.
5. **Upstream fails**: upstream 500 with a body containing the text → 502 `upstream_error` without that text; `fetchFn` that never resolves → 504 after the timeout; no API key → 500 `config_error` without calling `fetchFn`.
6. **Logs without content**: in all previous scenarios, no logger event nor `console.*` (spied) contains the text, the Options, the token, the IP or fixture texts; each request emits exactly one `ProxyLogEvent` with only allowed keys.
7. **Client**: `http://` → `insecure_endpoint` without `fetch`; valid 200 → `ok: true`; off-schema 200 → `invalid_response`; 429 → `rate_limited`; 401 → `unauthorized`; 5xx → `server_error`; `fetch` rejects → `network`; timeout → `timeout`. Never throws.
8. **Mapping**: an Option with `affectsOthers: null`, `addsComplexity: false`, `subtractiveAlternativeExists: true` → `OptionFactsAnswers` with `affectsOthers` `undefined` and without `subtractiveAlternativeExists` (does not apply); no field is `'unknown'`; `missingAnswers` lists the `null`s.
9. **Prompt**: ES and EN mention the 12 fields and instructions (b)–(f) of D8; neither contains percentage digits nor asks for probabilities.

## Repository Research

### Files Inspected

- `PROGRESS.md` — obligations for this feature ("by doubt" facts prompt; encryption/no-logging disclaimer).
- `CONSTRAINTS.md` — "content outside `antifragile.db`" rule with a future exception for this client; `Clock`; Engine purity.
- `ARCHITECTURE.md`, `docs/architecture/modules.md` (index) — layers; neither `src/llm/` nor `proxy/` exist.
- `docs/technical-discovery.md` — stateless serverless proxy, structured output, anonymous token + rate limiting, contract with recorded responses, metrics without bodies.
- `docs/risks-and-open-questions.md` — open questions "LLM model" and "Proxy platform"; risks of Signals by doubt.
- `src/engine/facts.ts` — `OptionFacts`, value constants and semantics of each fact.
- `src/intake/facts.ts` — `OptionFactsAnswers`, `FACT_FIELDS`, `FACT_FIELD_VALUES`, `applicableFields`, `missingAnswers`, `FACTS_LIMITS`.
- `src/i18n/locales/es.ts` — disclaimer text (`disclaimer`) about encryption and no logging.
- `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — scans `app/` and `src/`: the prompts do not live in `src/` and must not use `title:`/`label:` with literals.
- `package.json`, `tsconfig.json`, `jest.setup.ts`, `eslint.config.js` — Jest `jest-expo` discovers `**/__tests__/**` across the whole repo (including `proxy/`), `tsc` includes `**/*.ts`; no zod/ajv/Anthropic SDK.

### Existing Patterns To Follow

- Hand-written validation with codes (`src/engine/validation.ts`, `validateFactsInput`); errors with codes, never content.
- Injected dependencies (`Clock`, `db`) for deterministic tests; here `fetchFn`, `now`, `logger`, `setTimeout` via `timeoutMs`.
- Text-based guards in tests (`purity.test.ts`, `no-hardcoded-colors`).

### Current Gaps

- There is no proxy, client, schema or fixtures. There is no installation token (D11). There is no deployment platform (D14).

## Technical Approach

`src/llm/extraction/contract.ts` defines types, `EXTRACTION_LIMITS`, `EXTRACTED_FACT_FIELDS` (equal to `FACT_FIELDS`, by test) and allowed values (from `@/engine/facts`). `validate.ts` exports `parseExtractionRequest(unknown)` and `parseExtractionResult(unknown)` → `{ ok: true, value } | { ok: false, code }` (strict: types, enums, lengths after trim, cardinalities, no extra keys). `proxy/toolSchema.ts` builds the JSON Schema of `record_extraction` from the same constants. `proxy/prompt.ts` assembles `system` and `messages` per language. `proxy/anthropic.ts` builds the request and extracts the `input` from the `tool_use` and `usage`. `proxy/handler.ts` exports `createExtractionHandler(deps)` → `(req: ProxyRequest) => Promise<ProxyResponse>` with the order: method → token → size → JSON/validation → rate limit → config → upstream (timeout) → validation → 200; a single `logger.log` in `finally`. `proxy/rateLimiter.ts` and `proxy/logger.ts` per D10–D11. `proxy/config.ts` reads `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL` from an `env` object passed by the adapter (in tests, an object literal). `src/llm/client.ts` and `src/llm/mapping.ts` per D7 and D12.

## Expected File Changes

- `src/llm/extraction/contract.ts`, `src/llm/extraction/validate.ts`, `src/llm/index.ts` — create.
- `src/llm/client.ts`, `src/llm/mapping.ts` — create.
- `src/llm/__tests__/validate.test.ts`, `client.test.ts`, `mapping.test.ts`, `llm-boundaries.test.ts` (guard) — create.
- `proxy/handler.ts`, `proxy/anthropic.ts`, `proxy/prompt.ts`, `proxy/toolSchema.ts`, `proxy/rateLimiter.ts`, `proxy/logger.ts`, `proxy/config.ts`, `proxy/README.md` (environment variables, without values) — create.
- `proxy/__tests__/handler.test.ts`, `contract.test.ts` (fixtures), `prompt.test.ts`, `rateLimiter.test.ts`, `privacy.test.ts`, `fixtures/*.json` — create.
- `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md`, `docs/technical-discovery.md` (model/mechanism line) — modify (see below).
- `feature_list.json` (this entry only), `PROGRESS.md` (short session and closing the two obligations of this feature, leaving the prefill one) — modify.

## Visual Design Impact

- UI involved: no. No screens, no tokens, no UI texts.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — new surfaces `proxy/` (server, not imported by the app) and `src/llm/` (contract + client; the only content egress); layer diagram.
- `CONSTRAINTS.md`: update — (1) make the content-rule exception concrete: only `src/llm/client.ts` sends content and only over `https://` to the proxy; (2) `src/` and `app/` **MUST NOT** contain the API key, `api.anthropic.com`, `x-api-key` nor import `proxy/`; the key only in the proxy environment, never `EXPO_PUBLIC_*`; (3) the proxy **MUST NOT** log or persist bodies, tokens, IPs or model responses: only `ProxyLogEvent`; `console` only in `proxy/logger.ts`; (4) the extraction schema **MUST NOT** have numeric fields nor accept extra keys, and the LLM's `null` maps to "unanswered", never to "I don't know".
- `AGENTS.md`: not needed — the agent workflow does not change.
- `docs/architecture/modules.md`: update — `src/llm/` and `proxy/` section.
- `docs/technical-discovery.md`: minimal update — model and mechanism (forced tool use) decided.
- `docs/risks-and-open-questions.md`: already updated by the planner (D3, D7, D11, D14).

## Product Rules Impact

- Deterministic Engine; the LLM only extracts: **applies**. The schema has no class, profile, Signal or Warning fields; the prompt forbids classifying; `src/engine/` does not change (`purity.test.ts` stays green). Test: exact schema keys and prompt.
- Ventana with Pre-mortem/Containment/L_max: n/a.
- Sealed Reasoning: n/a (nothing is written to the database).
- No invented probabilities: **applies**. No numeric fields; extra keys rejected (`confidence` → 502); the prompt forbids figures. Test: scenarios 2 and 9.
- Content off the device / the proxy does not log bodies: **applies**. HTTPS mandatory in the client, typed logger, upstream body not forwarded, no persistence. Tests: `privacy.test.ts`, `client.test.ts`, `llm-boundaries.test.ts`.
- Crisis interrupts: **applies partially**. `crisisSignal` is returned; the interruption belongs to `crisis-signal-interruption`.
- i18n: n/a for UI (no UI text, no new keys); the ES/EN per-language prompts are not UI copy.

`CONSTRAINTS.md` rules touched: content outside `antifragile.db` (exception); `Clock`/no `Date.now()` in the domain (the proxy receives `now`); dependencies (none new; if any were needed, `npx expo install`); Engine purity (unchanged); "I don't know" → `null` (D7 distinguishes it from the LLM's `null`); `no-hardcoded-ui-strings` (the prompts stay outside `src/`).

## Implementation Plan

1. Contract and validator in `src/llm/extraction/` with their tests (including equality with `FACT_FIELDS`, `DRAFT_LIMITS`, `FACTS_LIMITS.textMax`).
2. `proxy/toolSchema.ts`, `prompt.ts`, `anthropic.ts` and fixtures; contract and prompt tests.
3. `rateLimiter.ts`, `logger.ts`, `config.ts`, `handler.ts`; handler and privacy tests.
4. `src/llm/client.ts` and `mapping.ts` with tests; `llm-boundaries.test.ts` guard.
5. Durable docs, `feature_list.json`, `PROGRESS.md`; `./init.sh`; negatives.

## Implementation Tasks

- [ ] `contract.ts` + `validate.ts` + `validate.test.ts` (valid ones, each rejection cause, no extra keys, no numbers).
- [ ] `toolSchema.ts` (enums from constants; test that it lists exactly `EXTRACTED_FACT_FIELDS` and values, `additionalProperties: false` on all objects, no `type: 'number'|'integer'`).
- [ ] `prompt.ts` ES/EN + `prompt.test.ts` (12 fields, D8 b–f, no `%`).
- [ ] Valid ES/EN fixtures (including a `crisisSignal: true` case) and invalid ones (scenario 2); `contract.test.ts`.
- [ ] `rateLimiter.ts` + test with a fake `now`; `logger.ts`; `config.ts`.
- [ ] `handler.ts` + `handler.test.ts` (scenarios 1–5) + `privacy.test.ts` (scenario 6, spy on `console.*` and logger).
- [ ] `client.ts` + `client.test.ts` (scenario 7, fake `fetchFn`, Jest fake timers for the timeout).
- [ ] `mapping.ts` + `mapping.test.ts` (scenario 8).
- [ ] `llm-boundaries.test.ts`: in `app/` and `src/` (excluding `__tests__`) there is no `api.anthropic.com`, `x-api-key`, `ANTHROPIC_`, nor imports of `proxy/`; `fetch(` only in `src/llm/client.ts`; in `proxy/` (excluding `__tests__`) `console.` only in `logger.ts`, and there is no `Date.now`/`new Date()`.
- [ ] Docs, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/llm proxy` — all green; no test uses the real network (`fetchFn` always fake).
- Standard gate: `./init.sh` (`feature_list.json` check + typecheck + lint + test), existing guards intact.
- Recorded manual review: `grep -rn "console\." proxy --include=*.ts` only in `logger.ts` and tests; `grep -rn "ANTHROPIC_API_KEY" src app` empty; no `.env` created.
- Flow coverage: no `renderRouter` test is added: the feature does not change UI, navigation or persisted data; the user flow arrives with `llm-facts-prefill`. Coverage by contract, handler and client tests.
- Device smoke: not applicable (no UI nor deployed endpoint). iOS not verified.

### Negative Checks

1. Add `text: body.text` (with a cast) to the logger event → `privacy.test.ts` fails.
2. Remove the rejection of extra keys in `parseExtractionResult` → the `confidence: 0.8` case fails (validate and handler).
3. Remove `affectsOthers` from the EN prompt → `prompt.test.ts` fails.
4. Map `null` → `'unknown'` in `mapping.ts` → `mapping.test.ts` fails.
5. Forward the upstream body in `upstream_error` → `handler.test.ts`/`privacy.test.ts` fail.
6. Allow `http://` in the client → `client.test.ts` fails.
7. Add `fetch(` in `src/intake/drafts.ts` or `'api.anthropic.com'` in `src/llm/client.ts` → `llm-boundaries.test.ts` fails.
8. Disable the rate limiter (always allows) → scenario 4 fails.
9. Add `type: 'number'` to a property of `toolSchema.ts` → the schema test fails.

Record the number of failing tests for each one and check the identical tree after reverting (`git status`/`git diff`).

## Evidence To Capture

- Output of `./init.sh` (suites/tests), of `npx jest src/llm proxy` and of each negative (number of failures).
- Result of the log and key review `grep`s.
- List of fixtures and which scenario each one covers.

## Validator Checklist

- [ ] Scope: no UI, no prefill, no persisted token, no deployment, no new dependencies, no changes in `src/engine/`.
- [ ] Scenarios 1–9 covered by tests and green; no test calls the network or uses a real key; there is no `.env`.
- [ ] The ES/EN prompt asks for the 12 facts with the semantics of D8 (`PROGRESS.md` obligation).
- [ ] Logs and errors without content; client HTTPS only (complies with the disclaimer).
- [ ] LLM `null` → unanswered; never `'unknown'`; nothing is confirmed.
- [ ] Negatives fail as described; identical tree after reverting them.
- [ ] Existing guards not relaxed; `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md` updated.
- [ ] `feature_list.json` (this entry only) and `PROGRESS.md` updated.
