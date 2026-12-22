# Feature Implementation Spec: The LLM proxy is deployed and the app uses it

## Source Feature

- `id`: llm-proxy-deployment
- `area`: llm
- `depends_on`: `llm-proxy-extraction` (accepted), `llm-explanations` (accepted)
- `status`: not_started (at planning time, 2026-12-22)
- `source`: `feature_list.json`

## Goal

Run the existing proxy handlers on Cloudflare Workers with a rate limiter shared by all instances, and point the app at them, so that "Request analysis" prefills the Facts and the Evaluation shows AI-written explanations on a real device.

User decisions (2026-12-22): Cloudflare Workers free plan, with a Durable Object (DO) limiter in the EU jurisdiction; DevExpert Inference as the provider **for development and the demo only**; provider chosen by configuration.

The work has two phases. **Phase A** is agent-doable now. **Phase B** needs the user's accounts, secrets and device. The feature stays `in_progress` after A and **MUST NOT** become `passing` or `accepted` until B is done.

## Non-Goals

- Server-issued or attested tokens and a global cost cap (`proxy-abuse-hardening`).
- AI-sharing consent (`ai-sharing-consent`) and the privacy policy (`privacy-policy-disclaimer`).
- Merging the two handler pipelines: the deployment does not need it.
- New npm dependencies, app migrations, Engine changes, prompt or contract changes. Exception: the extraction prompt changed (version 5) because of the B5 finding (see Implementation Findings, phase B).
- Relaxing strict validation or repairing model output for a weaker model.
- Editing the `verification` rules in `feature_list.json`, except the single change approved by the user on 2026-12-22 ("Anthropic key" -> "LLM provider key" in the first rule; all other rules stay unchanged), or the old `feature/proxy-deploy` branch (superseded).

## Job Story

When I describe a Dilemma on my phone,
I want the app to prefill the Facts and explain the Evaluation in my language,
so I can review a draft instead of starting from an empty form.

## Users And Permissions

- App user: anonymous; limited per installation token and per IP.
- Repository owner: the only one who creates accounts, enters secrets and deploys. **No agent asks for, reads or writes a key.**

## Acceptance Scenarios

### Phase A (agent)

1. **Routing.** `POST /v1/extract` and `POST /v1/explain` reach their handler, `GET /healthz` returns 200, any other path returns 404 `not_found`. A wrong method on an endpoint returns the handler's 405.
2. **EU object.** Given the production entry, when a request arrives, then it goes to one fixed-name object obtained through `jurisdiction('eu')`, and the handler and the upstream `fetch` run inside that object.
3. **Shared limit.** Given two limiter instances over the same store, when their hits add up to the limit, then the next hit on either is denied with `retryAfterSeconds`; after the window it is allowed. Extraction and explanations count separately.
4. **No raw identifiers.** After any hit, no stored value contains the token or the IP.
5. **Fail closed.** Without a valid `RATE_LIMIT_HMAC_KEY`, or with an invalid provider configuration, the response is 500 `config_error`; if the store throws, the response is an error. The upstream is never called in any of these cases.
6. **Provider by configuration.** With only `ANTHROPIC_API_KEY`, the URL, headers, models and body are identical to today's. With `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_MODEL`, the call goes to `<base>/v1/messages` with `Authorization: Bearer` and no `x-api-key`.
7. **Oversized body.** The adapter stops reading just above 16 KiB and the handler answers 413.
8. **Truthful notice.** Onboarding names DevExpert Inference in ES and EN, and a user who accepted version 1 is asked again.
9. **Local runtime.** The bundle builds with `wrangler deploy --dry-run`, and the limiter survives a restart of `wrangler dev`.

### Phase B (human-gated)

10. The deployed proxy passes the smoke script against its `https://` URL.
11. After real calls, the platform logs contain only `ProxyLogEvent` lines: no body, token, IP, header or URL.
12. On a device, prefill and explanations succeed in ES and EN.
13. On a device, a Dilemma with a crisis signal still interrupts the flow and shows the Help resources.

## Repository Research

### Files Inspected

- `proxy/`: `handler.ts`, `explanationHandler.ts`, `anthropic.ts`, `upstream.ts`, `config.ts`, `logger.ts`, `rateLimiter.ts`, `README.md`, `testing/fakes.ts`, privacy and limiter tests.
- `src/llm/`: `config.ts`, `gateway.ts`, `proxyClient.ts`, `client.ts` (timeout), `__tests__/llm-boundaries.test.ts`, `config.test.ts`.
- `src/onboarding/disclaimerStorage.ts` and its tests; the `disclaimer` block of both catalogs.
- `jest.setup.ts`, `tsconfig.json`, `eslint.config.js`, `package.json`, `.gitignore`, `app.json`.
- `CONSTRAINTS.md`, and the proxy entries of `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/technical-discovery.md` and `docs/risks-and-open-questions.md`.
- `feature/proxy-deploy:proxy/server.ts` (Cloud Run draft; its routes are reused).

### Existing Patterns To Follow

- Handlers take `env`, `fetchFn`, `now`, `logger` and both limiters by injection; `RateLimiter.hit()` is synchronous.
- `node:sqlite` is the test database (`src/db/testing/nodeSqliteDatabase.ts`).
- `llm-boundaries.test.ts` allows only relative imports in `proxy/`, `console` only in `logger.ts`, and no clock reads.
- Upstream timeout is 30 s and client timeout 35 s, which leaves 5 s for the network and the platform. Keep both.

### Current Gaps

- **Jest reads the real `app.json`.** Once the URLs are set in phase B, every flow test that uses the default gateways would call the deployed proxy. This must be closed in phase A (D9).
- A failed upstream call logs only `upstream_error`, so an expired key (401) and an exhausted quota (429) look the same (D6).
- Forced `tool_choice` and `temperature: 0` with the DevExpert `chat` alias (a reasoning model) are **unverified**.

## Technical Approach

**D1 — Layout.** The Worker validates the route, builds a clean internal request and forwards it to the object. The object composes the handlers. Neither imports `cloudflare:workers`: a plain class with `constructor(ctx, env)`, `fetch()` and `alarm()` is enough and stays loadable in Jest. Platform types are minimal local interfaces.

**D2 — One object in the EU.** `env.LLM_PROXY.jurisdiction('eu')`, then `idFromName('global')` and `get()`. There is no fallback without a jurisdiction in production code. TLS terminates at the Cloudflare edge nearest the user, which may be outside the EU, and that Worker handles the bytes in memory. The docs must say that only the object is pinned to the EU.

**D3 — Forwarding.**

- The internal request carries only the method, path, `authorization` and an `x-client-ip` header set by the Worker from `cf-connecting-ip`. Inbound headers are never copied wholesale, so a client cannot supply `x-client-ip`. `x-forwarded-for` is ignored.
- With no `cf-connecting-ip`, the client IP is the constant `unknown`, so those requests share one bucket instead of skipping the IP limit.
- For `POST` only, the Worker reads at most `bodyMaxBytes + 1` bytes and cancels the rest. The object decodes with `new TextDecoder('utf-8', { ignoreBOM: true })`; otherwise a stripped BOM could make a truncated body look valid in size. The handler then returns 401 or 413 in its usual order and logs its single event.
- Both layers catch every exception and return a content-free 500, because the platform logs uncaught errors with their message.
- The `fetchFn` is `(url, init) => fetch(url, { ...init, redirect: 'manual' })`. The arrow avoids an illegal invocation; `manual` stops the key and the text from following a redirect to another host.

**D4 — SQL limiter.** `createSqlRateLimiter({ sql, scope, hashKey, limit, windowMs, now, onWindowOpened })` implements `RateLimiter` with the same fixed-window semantics as the in-memory one.

- Table `rate_limit(scope, key_hash, window_start, count)`, primary key `(scope, key_hash)`. Each `sql.exec` call runs one parameterized statement.
- `hit` deletes expired rows, reads, then inserts or updates. It has no `await`, so it is atomic in the object.
- `key_hash` is HMAC-SHA256 of `scope + '|' + key`, using `createHmac` from `node:crypto` (Web Crypto is asynchronous and does not fit `hit()`).
- `RATE_LIMIT_HMAC_KEY` must have at least 32 characters after trimming. Otherwise the object logs one `config_error` event and returns 500 before building the handlers.
- Opening a window sets the alarm to that window's end; `alarm()` deletes the expired rows. With the purge on every hit, live rows last less than two windows.
- **Caveat to document:** SQLite-backed objects offer point-in-time recovery (any point of the past 30 days, confirmed in the Cloudflare docs on 2026-12-22). Deleted HMAC rows may therefore remain recoverable by the account owner. An HMAC of an IP is pseudonymous, not anonymous. Rotating the key makes old rows unlinkable.

**D5 — Provider configuration.** `readProxyConfig` returns the credential with its scheme, the Messages URL and the models, or marks the configuration invalid.

| Variable | Rule |
| --- | --- |
| `ANTHROPIC_API_KEY` | Sent as `x-api-key`. Valid only with the default host. |
| `ANTHROPIC_AUTH_TOKEN` | Sent as `Authorization: Bearer`. Valid only with a custom `ANTHROPIC_BASE_URL`. |
| `ANTHROPIC_BASE_URL` | Optional; default `https://api.anthropic.com`. Must be `https:` without user info, query or fragment. A path prefix is allowed, trailing slashes are removed and `/v1/messages` is appended. |
| `ANTHROPIC_MODEL` | Required with a custom base URL; otherwise today's default. |
| `ANTHROPIC_EXPLANATION_MODEL` | Unchanged. |

Both credentials set, none set, or a wrong pairing is `config_error`. The pairing is deliberate: during a provider switch, neither provider can receive the other's key.

No switch for `max_tokens`, reasoning or `tool_choice` is added in phase A, because there is no evidence that one is needed. If B1 fails, see "If the model is incompatible".

**D6 — Diagnosable upstream errors.** `ProxyLogEvent` gains an optional integer `upstreamStatus`, set only for a non-2xx upstream response. `UpstreamFailure` carries it. It is never returned to the client, and the error body is still not read.

**D7 — Wrangler.** `proxy/wrangler.jsonc`: name `antifragile-llm-proxy`, `main` `worker/index.ts`, a fixed `compatibility_date`, `nodejs_compat`, `workers_dev: true`, `preview_urls: false`, `send_metrics: false`, the `LLM_PROXY` binding, a `new_sqlite_classes` migration, `secrets.required` with `ANTHROPIC_AUTH_TOKEN` and `RATE_LIMIT_HMAC_KEY`, and `vars` with `ANTHROPIC_BASE_URL: "https://inference.devexpert.io"` and `ANTHROPIC_MODEL: "chat"`. `observability.logs` has `enabled: true` and `invocation_logs: false`; traces are off. Always run it as `npx --yes wrangler@4.177.0` (Node >= 22.19).

**D8 — Local runtime check without weakening https.** `proxy/testing/smoke-worker.ts`, with its own `wrangler.smoke.jsonc` (`workers_dev: false`, another name), composes the same Worker and object with a `fetchFn` that returns the existing JSON fixtures. It makes no outbound call and needs no key. It gets the object without a jurisdiction, because local `workerd` is believed not to implement jurisdictions; the implementer confirms this and records it. The entry must not import `testing/fakes.ts`, which uses `fs`. The dummy `RATE_LIMIT_HMAC_KEY` goes in the smoke config's `vars`, clearly labelled as fake.

**D9 — Tests never reach the deployed proxy.** `jest.setup.ts` removes both endpoints from the `extra` that tests see, so the default gateways stay `not_configured`. Tests that set their own endpoint keep working. `config.test.ts` stops asserting that `app.json` has no URL. A new check reads `app.json` directly: both endpoints are absent, or both are `https://`, share an origin and end in `/v1/extract` and `/v1/explain`.

**D10 — Notice.** Changing who receives the text is a material change: `DISCLAIMER_VERSION` becomes 2 with a new fingerprint. Only `disclaimer.data.body` changes:

- ES: "No hay cuentas: tus Dilemas y Decisiones se guardan solo en este dispositivo. Para analizar un Dilema, su texto y sus Opciones viajan cifrados a nuestro servidor intermedio, que los envía a un servicio de IA (DevExpert Inference, que usa modelos de terceros) y te devuelve el resultado. Nuestro servidor no guarda ni registra el texto, pero no podemos garantizar dónde lo procesa ese servicio ni cuánto tiempo lo conserva. Esta es una versión de demostración: no incluyas datos personales."
- EN: "There are no accounts: your Dilemmas and Decisions are stored only on this device. To analyse a Dilemma, its text and Options travel encrypted to our intermediary server, which sends them to an AI service (DevExpert Inference, which uses third-party models) and returns the result. Our server does not store or log the text, but we cannot guarantee where that service processes it or how long it keeps it. This is a demo version: do not include personal data."

Switching provider needs no proxy code change, but it **does** need this text and `DISCLAIMER_VERSION` updated.

**D11 — Smoke script.** `node scripts/proxy-smoke.mjs <base-url>` accepts `https://`, or `http://` for localhost only. It generates a random token and checks: `/healthz`, 404, 401, extraction in ES and EN, a crisis extraction (`crisisSignal: true`) and explanations in ES and EN. It uses fictitious Dilemmas, waits up to 35 s per call, prints only check name, status, error code and pass/fail, and exits 1 on any failure. `--rate-limit` adds 11 extractions with one token and expects a final 429; against a real provider this spends about 10 calls of quota.

## Implementation Findings (phase A, 2026-12-22)

- **D9, wrong premise**: Jest does not read `app.json`; `jest-expo` serves an empty `expoConfig`. The isolation stays as defence in depth, and its test injects both URLs under the mock, so negative check 11 fails for the right reason.
- **D8, confirmed**: local `workerd` answers "Jurisdiction restrictions are not implemented", so the production configuration returns 500 `internal_error` on `/v1/*` in `wrangler dev`.
- **D7**: missing required secrets do not block `deploy --dry-run`. `observability` has no top-level `enabled`, so it cannot contradict `logs` and `traces`.
- **D1**: one more file, `proxy/worker/routes.ts`, holds the routes and the internal header shared by both layers.
- **D4**: each hit purges the expired rows of every scope, so all limiters of a store must share `windowMs`; otherwise steady traffic on one endpoint could postpone the alarm that cleans the other. `alarm()` sets itself again if any row is still live.
- **Guard**: `llm-boundaries.test.ts` also skips `.wrangler/` (generated, gitignored): files left by `wrangler dev` made it fail.
- **Point-in-time recovery**: 30 days, confirmed in the Cloudflare docs.

## Implementation Findings (phase B, 2026-12-22)

- **B5, reworded Options**: the live model (`chat`) returned the Option sent in English, "Open the workshop", as "Leave the office job to open a bicycle workshop with a friend" (3 of 3 direct calls, and in the app). The app matches Options by normalized description (D4 of `llm-facts-prefill.md`), so it prefilled 0 of 18 answers. Spanish kept the text (2 of 2 calls, and in the app). The smoke script missed it because it only checked that `options` was not empty.
  - Fix: extraction prompt version 5 asks, in the system prompt and next to the Options in the user message (ES and EN), for one Option per Option sent, with an exact copy of its text. The smoke script now fails if an Option sent does not come back, and its EN case uses the text that reproduced the problem. Matching, contract, schema and validators are unchanged.
  - Measured on the live model after the redeploy (version `3a7c2dbe`): the wording was exact in every successful response where it could be checked (16 of 17 English and 7 of 7 Spanish calls; the other English call failed, see F1), and the English prefill works in the app. The local smoke cannot prove it, because its fake model copies the Options by construction.
- **F1, one invalid extraction**: the validator's live smoke on 2026-12-22 (about 20:43 UTC) passed 7 of 8 checks; the English extraction returned 502 `invalid_upstream_response`. Afterwards, 10 of 10 identical English calls succeeded and kept the wording (2.3 to 3.3 s). The cause is unknown: the response was cut off by `max_tokens`, or it was outside the schema. The validators rejected it as designed, and in that case the app shows its error notice and the manual form, where the user can ask again. The user accepted it on 2026-12-22 as a known limitation of the demo provider: no code change; to be measured again when the provider is replaced, before `closed-beta`.
- **B3, EU jurisdiction**: the Cloudflare docs describe no dashboard view of it, only `id.jurisdiction` in code. It is inferred, not observed: the only path to the object is `env.LLM_PROXY.jurisdiction('eu')` with no fallback, the live `/v1/*` requests succeed through it, and Cloudflare documents that such an object only runs and stores data in the jurisdiction.

## Expected File Changes

- `proxy/worker/`: `index.ts` (production composition: real `fetch`, `Date.now`, EU namespace), `router.ts`, `proxyObject.ts`, `sqlRateLimiter.ts`, `keyHash.ts`, `platform.ts` (local interfaces) — create.
- `proxy/config.ts`, `anthropic.ts`, `upstream.ts`, `logger.ts`, `handler.ts`, `explanationHandler.ts` — modify (D5, D6; header comments about the adapter and in-memory limits).
- `proxy/wrangler.jsonc`, `proxy/testing/smoke-worker.ts`, `proxy/testing/wrangler.smoke.jsonc`, a `node:sqlite` double of the object storage in `proxy/testing/` — create.
- `proxy/__tests__/`: new tests for the limiter, key hash, router, object, configuration and wrangler config; extend `privacy.test.ts`, `rateLimiter.test.ts` and the handler tests.
- `src/llm/__tests__/llm-boundaries.test.ts`, `config.test.ts`, `jest.setup.ts` — modify (D9 and guards below).
- `scripts/proxy-smoke.mjs` — create; an `app.json` endpoint check under `scripts/__tests__/`.
- `src/i18n/locales/{es,en}.ts`, `src/onboarding/disclaimerStorage.ts`, `disclaimer-copy.test.ts`, `disclaimerStorage.test.ts`, `src/__tests__/onboarding.test.tsx` — modify (D10).
- `.gitignore` (`.dev.vars*`, `.wrangler/`), `eslint.config.js` (ignore `**/.wrangler/**`) — modify.
- `app.json` — **phase B only**.

Guard changes, which must stay as strict as today: `Date.now` allowed only in `proxy/worker/index.ts`; `node:crypto` only in `proxy/worker/keyHash.ts`; every other proxy import still relative; `inference.devexpert.io` added to the hosts forbidden in `app/` and `src/`.

## Visual Design Impact

- UI involved: text only, on the onboarding notice and wherever Settings shows it. Check that the longer text scrolls and that acceptance stays reachable at font scale 1.3.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — Worker and object layers, EU caveat, server-side HMAC store.
- `CONSTRAINTS.md`: update — line 70 (credentials, both hosts) and line 71. Replace the "log or persist" rule with: nothing in that list is logged; nothing is persisted **except** HMAC-SHA256 keys of token and IP with window start and count, only in the EU object, deleted after the window, failing closed without the secret. Name the allowed clock and crypto files, and the credential/host pairing. State the recovery caveat.
- `AGENTS.md`: not needed.
- `proxy/README.md`: rewrite the pending section as a deployment guide from zero with PowerShell commands: free account and `workers.dev` subdomain, `wrangler login`, interactive `secret put` for both secrets, deploy, smoke, log check, `app.json` URLs; secret rotation; rollback (`wrangler rollback`, its limits across object migrations, and deleting the provider secret as a kill switch); free-plan limits with a link and check date; switching to Anthropic. Never show a key on a command line.
- `docs/architecture/modules.md`, `docs/technical-discovery.md` (platform, demo provider): update.
- `docs/risks-and-open-questions.md`: close "Proxy platform"; update the shared-store, duplicated-pipeline and disclaimer rows; note above the store table that its Anthropic mentions assume the final provider; add the risks below.

Risks to record:

- The DevExpert key is personal and non-transferable, expires 60 days after creation or cohort start, and has a weekly quota that rejects requests at 100%. The public endpoint spends that quota, and installation tokens are forgeable, so the build must not be distributed. **Replace the provider before `closed-beta`.**
- The provider's data location, retention and training use are unknown: EU processing cannot be claimed beyond the object. The `chat` alias may change model without notice.
- Forged tokens can fill the free plan's daily request and row-write quota; IPv6 clients can rotate addresses. Both belong to `proxy-abuse-hardening`.
- HMAC rows may survive in Cloudflare's recovery window (D4).

## Product Rules Impact

- Deterministic Engine; the LLM never classifies: applies — contracts and validators unchanged; existing tests.
- Ventana gate: n.a.
- Sealed Reasoning: n.a.
- No invented probabilities: applies — strict schemas and the digit rejection stay for every provider.
- Dilemma content not persisted off the device; the proxy does not log bodies: applies — D3, D4, D7; privacy tests, storage-content test, wrangler config test and the platform log check. What the provider retains is outside our control and is disclosed (D10).
- Crisis signals interrupt the flow: applies — no app change; existing tests, the crisis smoke case and B5.
- UI text through i18n: applies — `disclaimer.data.body` changed in ES and EN; no new keys.

`CONSTRAINTS.md` rules touched: line 35 (`DISCLAIMER_VERSION`), 42 (content exits), 70 and 71 (proxy), 72 and 73 (strict schemas), 76 (crisis gate), 78 (gateways, no real network in tests). The gate, feature-list and `init.sh` rules also apply.

## Implementation Plan and Tasks

Phase A:

- [x] 1. Set only this feature to `in_progress`.
- [x] 2. Provider configuration, headers, URL and `upstreamStatus` (D5, D6), keeping the existing Anthropic tests unchanged.
- [x] 3. SQL limiter, key hash and storage double (D4).
- [x] 4. Object, router and production entry (D1–D3), then the guards.
- [x] 5. Wrangler configs, ignores, dry run and local smoke (D7, D8).
- [x] 6. Smoke script (D11) and Jest isolation (D9).
- [x] 7. Notice (D10).
- [x] 8. Documentation, negative checks, `./init.sh`, evidence. Leave the status `in_progress` with the phase B list as pending.

Phase B (each human step waits for the user):

- [x] B1. The user creates the accounts, runs `wrangler login`, enters both secrets interactively and deploys. The order (secrets before the first deploy, because of `secrets.required`) is confirmed here.
- [x] B2. Run the smoke script against the URL, with `--rate-limit` if the user accepts the quota cost.
- [x] B3. The user checks the platform logs. The object's EU jurisdiction follows from the deployed code (see the phase B findings).
- [x] B4. Set both URLs in `app.json`; run `./init.sh`; make a new build, since `extra` is embedded in it.
- [x] B5. Device walkthrough in ES and EN. For crisis, check a text caught locally (no request sent) and one that only the LLM flags.
- [x] B6. Record the evidence; only then move to `passing` and to the validator.

**If the model is incompatible** (B2 returns 502): use `upstreamStatus` to separate a rejected request from an invalid response. The permitted follow-ups, each recorded in this spec with its evidence, are an environment setting for `max_tokens` and one to disable reasoning. If the forced tool call still fails, stop and ask the user for another model or provider. Never loosen the validators.

## Verification Plan

- `npx jest proxy src/llm src/onboarding src/__tests__/onboarding.test.tsx scripts`: pass.
- Limiter tests run the same cases against the in-memory and SQL versions, plus: two instances on one store, separate scopes, expiry, alarm cleanup, and a scan of all rows for the raw token and IP.
- Object tests spy on `console` and on the stored rows for success, 401, 413, 429, config error, upstream error and thrown exceptions.
- `npx --yes wrangler@4.177.0 deploy --dry-run --config proxy/wrangler.jsonc --outdir <scratch dir>`: builds without login. Record whether missing secrets block it.
- `npx --yes wrangler@4.177.0 dev --config proxy/testing/wrangler.smoke.jsonc`, then `node scripts/proxy-smoke.mjs http://localhost:8787 --rate-limit`: all pass. The fixtures decide the crisis and language cases by request content. Exhaust the limit with a fixed dummy token, restart, and confirm 429 again. Search the captured output for the token and Dilemma text: no match. Stop the process afterwards.
- D9: temporarily set both URLs in `app.json` to a fictitious host and run the full suite: no request leaves and nothing fails. Revert.
- Flow coverage: `onboarding.test.tsx` gains "a version 1 acceptance shows the notice again". Existing prefill, explanation and crisis `renderRouter` tests cover the app side, which does not change.
- Onboarding in ES and EN on the emulator, with screenshots in `docs/evidence/llm-proxy-deployment/`; if no emulator is available, move it to B5 and say so. iOS is not verified.
- `./init.sh`: passes. It gains no network or wrangler step and starts no long-running process.

### Negative Checks

Apply, see fail, revert, and record the number of failing tests:

1. Store the raw key instead of its HMAC -> stored-identifier test.
2. Give each limiter instance its own store -> shared-limit test.
3. Remove `jurisdiction('eu')` -> EU object test.
4. Skip the `RATE_LIMIT_HMAC_KEY` check -> fail-closed test.
5. Copy inbound headers into the internal request -> spoofed `x-client-ip` test.
6. Allow `http:` or the wrong credential/host pairing -> configuration tests.
7. Set `invocation_logs: true` -> wrangler config test.
8. Use `Date.now` in `proxyObject.ts` -> boundary guard.
9. Follow redirects in `fetchFn` -> production entry test.
10. Restore `DISCLAIMER_VERSION` 1 with the new text -> fingerprint and re-acceptance tests.
11. Remove the D9 isolation with URLs set -> gateway isolation test.

## Evidence To Capture

- Phase A: test counts, negative checks, dry-run result, local smoke output, restart check, `./init.sh` totals, and an explicit list of what is pending.
- Phase B: deployment date and Worker version, smoke output, a content-free log extract confirmed by the user, device screenshots in ES and EN, and the crisis result. No keys, tokens or IPs in the evidence.

## Validator Checklist

- [ ] Scenarios 1–9 pass after A; the status is still `in_progress` until 10–13 have evidence.
- [ ] No key, account id or real token appears in the diff or the evidence.
- [ ] With only `ANTHROPIC_API_KEY` set, behavior is unchanged.
- [ ] Guards were extended only as listed; validators were not touched.
- [ ] Negative checks fail as described and the tree is clean after reverting them.
- [ ] Docs state the edge TLS, recovery-window and unknown-provider-retention caveats.
- [ ] The only change to the verification text in `feature_list.json` is "Anthropic key" -> "LLM provider key" in the first rule, approved by the user on 2026-12-22; all other rules are unchanged.
- [ ] `PROGRESS.md` and the feature's evidence describe the real state.
- [ ] No unrelated work was added.
