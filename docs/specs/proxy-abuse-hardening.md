# Feature Implementation Spec: The deployed proxy resists forged tokens and runaway cost

## Source Feature

- `id`: proxy-abuse-hardening
- `area`: llm
- `depends_on`: `llm-proxy-deployment` (accepted)
- `status`: not_started (at planning time, 2026-12-23); `in_progress` with phase A implemented
- `source`: `feature_list.json`

## Goal

Two changes to the live proxy. It accepts only installation tokens that it issued itself, and it makes at most a fixed number of provider calls per UTC day, whatever the number of clients. The app obtains and renews its token without the user noticing. When there is no token or no budget left, it uses the fallbacks that already exist: the manual Facts form and the Evaluation templates.

The **daily cap is what bounds cost**. The token removes trivial forgery, gives each token an expiry and makes mass revocation possible; it does not prove that the caller is the app (see "What this protects against").

The work has two phases. **Phase A** is agent-doable, including a device check against a local proxy. **Phase B** needs the owner's Cloudflare account. The feature stays `in_progress` after A and **MUST NOT** become `passing` or `accepted` until B is done: the title is about the *deployed* proxy, and the new app cannot get a token from the proxy deployed before it (2026-12-22 version).

## Non-Goals

- Platform attestation, user accounts, CAPTCHA or proof of work (see D1).
- Replacing the demo provider, AI-sharing consent or the privacy policy.
- New screens, i18n texts, npm dependencies, SQLite migrations, or changes to the Engine, prompts, LLM schemas or validators.
- Merging the two handler pipelines.
- Alerts when the cap is reached (the owner sees it in the logs).
- Changing the `verification` rules in `feature_list.json`.

## Job Story

When my proxy is reachable by anyone who finds its URL,
I want it to refuse tokens it did not issue and to stop at a daily budget,
so I can leave it running without an open-ended bill, and users can still finish their Dilemma by hand.

## Users And Permissions

- App user: anonymous. Gets a token automatically; sees no change.
- Repository owner: the only one who enters secrets and deploys. **No agent asks for, reads or writes a secret.**

## Acceptance Scenarios

### Phase A (agent)

1. **Issuance.** `POST /v1/token` with an empty body returns 200 `{ "token": "p1_..." }`, and that token works on `/v1/extract` and `/v1/explain`. Another method returns 405; a non-empty body returns 413. The provider is never called.
2. **Forged tokens.** A UUID (today's format), an altered token, one signed with another key and an expired one all get the same 401 `unauthorized`, with no provider call and **no row stored**.
3. **Issuance limit.** The 11th issuance in an hour from one IP returns 429 `rate_limited`. Two IPv6 addresses in the same /64 count as one, on every endpoint.
4. **Global cap.** With a cap of N, call N+1 of the UTC day returns 429 `daily_cap_reached` with `Retry-After` up to the next 00:00 UTC, without calling the provider. Both endpoints, all tokens, all IPs and two object instances over one store share the cap. At 00:00 UTC calls work again.
5. **Atomic and conservative.** With N-1 calls used, two concurrent requests produce exactly one provider call. A call that fails or times out stays counted. A request rejected earlier (401, 413, 400, `rate_limited`, `config_error`) does not count.
6. **Fail closed.** With `TOKEN_SIGNING_KEY` or `DAILY_CALL_CAP` missing or invalid, `/v1/*` returns 500 `config_error` and the provider is not called.
7. **App, first use.** With no stored token, or a stored UUID from an older build, the app requests a token, stores it and then sends the Dilemma. The old UUID is never sent.
8. **App, renewal.** On a 401 the app renews the token once and retries once. A second 401 ends as `unauthorized`. Extraction and explanation running together share one issuance.
9. **App, fallback.** If issuance fails or the cap is reached, Facts shows an existing notice and an empty, usable form; the Evaluation shows templates, and its explanation is requested again on reopening.
10. **Crisis.** A local crisis signal or a persisted LLM flag opens the Help resources without **any** request, not even for a token, and also when issuance or the cap is failing.
11. **Deletion.** `deleteAllData` removes the token. An issuance in flight during deletion does not write it back, and the Dilemma is not sent afterwards.
12. **Local runtime.** The bundle builds, and the cap survives a restart of `wrangler dev`.

### Phase B (human-gated)

13. The redeployed proxy passes the smoke script, including the refusal of forged tokens.
14. After real calls, the platform logs hold only `ProxyLogEvent` lines.
15. On a device, prefill and explanations work against the live proxy with an issued token.

## Repository Research

### Files Inspected

- `proxy/`: both handlers, `config.ts`, `logger.ts`, `rateLimiter.ts`, `anthropic.ts` (limits), all of `worker/`, `wrangler.jsonc`, `testing/` (`smoke-worker.ts`, `wrangler.smoke.jsonc`, doubles), `README.md`, and the object, entry, router, privacy and handler tests.
- `src/llm/`: `installationToken.ts`, `gateway.ts`, `explanationGateway.ts`, `proxyClient.ts`, `client.ts`, `explanationClient.ts`, `config.ts`, `extraction/contract.ts` and their tests, including `llm-boundaries.test.ts`.
- `src/intake/prefill.ts`, `src/intake/explanations.ts`, `FactsForm.tsx` (error notices); `src/privacy/deleteAllData.ts`, `exportData.ts`, `export-boundaries.test.ts`.
- `jest.setup.ts`, `app.json`, `scripts/proxy-smoke.mjs`, `scripts/__tests__/proxy-endpoints.test.ts`, `docs/release-builds.md`.
- `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, the risks table, and the spec and evidence of `llm-proxy-deployment`.

### Existing Patterns To Follow

- Handlers get everything by injection and log exactly one content-free event per request.
- The object is single and its SQL is synchronous: code without `await` is atomic.
- App gateways never throw and return codes; `fetch(` exists only in `src/llm/client.ts`.
- `NO_CALL_ERROR_CODES` lists the errors that guarantee the LLM did not run; only those release the explanation reservation.

### Current Gaps

- Any string matching `INSTALLATION_TOKEN_PATTERN` is accepted, so the per-token limit can be avoided at will. Forged tokens also write rows.
- Nothing limits the total: only 30 calls per hour, endpoint and IP.
- The app maps every 429 to `rate_limited`, whose text ("You have requested many analyses in a row") would be false for a global cap.

## Technical Approach

**D1 — Proxy-issued token, not Play Integrity.** Play Integrity needs a Play Console app, a Google Cloud project, a native module and a Play-recognized installation; today's EAS APKs are sideloaded and would not be recognized. The proxy-issued token satisfies the verification rule with no account or dependency. Reconsider attestation when the app is distributed through Play, if the logs show abuse; `/v1/token` is where it would plug in.

**D2 — Token format.** Stateless, signed, 107 characters, so nothing is stored per installation:

`p1_` + expiry (8 hex, epoch seconds) + random id (32 hex) + HMAC-SHA256 (64 hex) of `installation-token|` + everything before the signature.

- Lowercase hex only (`ISSUED_TOKEN_PATTERN = /^p1_[0-9a-f]{104}$/` in `extraction/contract.ts`), so a token has one spelling and an altered one cannot open a new rate-limit bucket.
- It still matches the old `INSTALLATION_TOKEN_PATTERN`, so a rolled-back proxy accepts it.
- Lifetime 30 days. Verification compares the signature with `timingSafeEqual` and requires `now < expiry`. Every failure is the same 401.
- New secret `TOKEN_SIGNING_KEY`, at least 32 characters after trimming, separate from `RATE_LIMIT_HMAC_KEY` because they rotate for different reasons. Rotating it revokes every token; apps renew by themselves.
- Issuing and verifying live in `proxy/worker/tokenAuthority.ts`, the second file allowed to use `node:crypto`.

**D3 — Verification in the handlers.** `verifyToken` becomes a **required** dependency of both handlers, with no permissive default, at the current position of the token check: after the method and before size, parsing and limits. A forged token therefore never reaches the store.

**D4 — Issuance.** `proxy/tokenHandler.ts`, route `/v1/token`: method → empty body (`bodyMaxBytes` 0) → IP limit (10 per hour, scope `token:ip`, same `HOUR_MS` window) → issue. It ignores any `authorization` header. It works even if the provider is not configured or the cap is reached. It logs one event `token`; `ProxyLogEvent.model` becomes optional and is omitted there. The token is never logged.

**D5 — IPv6.** A pure function in `proxy/clientIp.ts` turns the address into the rate-limit key: IPv6 becomes its /64 prefix, IPv4-mapped IPv6 becomes the IPv4 address, and anything else stays as it is. Applied once, in the object. A client with a larger block can still rotate; the cap bounds that.

**D6 — Daily cap.** Counts **calls**, not money: the provider's price is not known to the proxy, and each call is already bounded (16 KiB body, 2048 output tokens). So `cap × maximum cost per call` bounds the daily cost.

- Table `daily_usage(day INTEGER PRIMARY KEY, count INTEGER NOT NULL)`, `day = floor(now / 86 400 000)` (UTC, the same reset as Cloudflare's free plan). One total: no token, IP or endpoint.
- `reserve()` deletes earlier days, then runs one statement: `INSERT ... VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count`. A returned row means allowed. A cap of 0 is denied before the statement.
- It runs after the limits and the provider configuration check, immediately before the upstream call, with no `await` in between. It is never refunded, because a failed or timed-out call may have been charged. If the store throws, the provider is not called.
- `dailyCap` is a required handler dependency too.
- Variable `DAILY_CALL_CAP` in `wrangler.jsonc`, a **string** matching `^(0|[1-9]\d{0,5})$`; `0` stops all calls. Initial value `"200"`: about 100 Dilemmas a day at two calls each. The owner can change it in phase B; nothing else depends on the number.
- Response: **429** `daily_cap_reached` with `Retry-After`. Not 503: a client that only looks at the status treats 429 as "the LLM did not run", while a 5xx would mark the explanation as failed for good.

**D7 — Token in the app.** Same key, `antifragile.installationToken`, so there is no new store and the export exclusion still applies.

- New `expo.extra.tokenEndpoint` next to the other two. With a content endpoint but no token endpoint, the result is `not_configured`.
- `src/llm/tokenClient.ts` makes the request: `https://` only, injected `ClientFetch`, empty body with a `content-type`, 10 s timeout, exact response `{ token }` checked against `ISSUED_TOKEN_PATTERN`. It receives no Dilemma data.
- Its errors become codes that guarantee the LLM did not run: network failure **or timeout** → `network`; 429 → `rate_limited`; anything else, including storage → `token_unavailable`. A token timeout must not surface as `timeout`, which would mark the explanation as failed.
- `installationToken.ts` drops self-generation and gives both gateways one helper that gets the token, runs the call and, on `unauthorized`, renews and retries **once**. Renewal replaces the stored token only if it is still the rejected one. Concurrent issuances share one promise. No local expiry check: the device clock is not reliable.
- The retry respects "one explanation call per confirmation": a 401 is answered before the provider is called.

**D8 — Cap in the app.** On a 429, `requestFromProxy` reads the body: exactly `{ "error": "daily_cap_reached" }` gives the new code `daily_cap_reached`; anything else stays `rate_limited`. The code joins `NO_CALL_ERROR_CODES`. In Facts it uses the existing `generic` notice ("The analysis is not available right now. Answer yourself or try again."), which is true, unlike the `rateLimited` one. No text changes.

**D9 — Deletion race.** Issuance now waits for the network, so a late answer could write the token after "Delete all my data". `src/lib/storageGeneration.ts` holds an in-memory counter; `deleteAllData` increments it when it starts (so that a token arriving during the earlier steps, or after one of them fails, is discarded too) and again just before removing the keys. The helper compares it before storing and before sending the Dilemma; if it changed, it stores nothing, sends nothing and returns `token_unavailable`. The counter is in `src/lib` because `src/privacy` must not import `@/llm`.

### What this protects against

| Threat | Result |
| --- | --- |
| Self-generated, altered or expired token | Rejected before any store write or provider call. |
| Script that requests tokens from `/v1/token` | **Not prevented.** It gets valid tokens like the app. Limits: 10 tokens and 30 calls per endpoint, per hour and IP (/64), and the daily cap. |
| Token copied from a device | Works elsewhere until it expires; it is not bound to a device. It keeps its own 10 calls per hour and endpoint. |
| Many IPs at once | Cost stays under the cap. |
| Someone using up the cap on purpose | **Not prevented**: AI help stops for everyone until 00:00 UTC. One IP can do it in a few hours with a cap of 200. The app keeps working by hand. |
| Request floods | Can still use up Cloudflare's free daily quota; that stops the service and does not call the provider. |

A longer per-IP limit would slow the fifth case but would mean storing IP hashes for a day instead of under two hours. Rejected for privacy; revisit with evidence.

### Rollout and compatibility

| | Proxy of today | Proxy of this feature |
| --- | --- | --- |
| **Installed build** (UUID token) | Works | 401: generic notice and empty form, templates in the Evaluation. No crash, no data lost. |
| **New app** | No `/v1/token` (404): same fallback, unless it already holds an issued token | Works |

- No grace period for UUID tokens: it would keep the hole open, and the only known builds are the owner's test ones (the README forbids distributing them).
- Order: enter the secret, deploy, smoke, then merge and rebuild. Entering the secret first does not affect the running version. Merging first would leave new builds without AI until the deployment.
- Rollback: `wrangler rollback` to the previous version works, because there is no object migration (tables use `CREATE TABLE IF NOT EXISTS`) and that version ignores the extra table and secret. New apps with a stored token keep working; those without one use the fallback. The protection is lost meanwhile.
- The new code is JavaScript only: the installed development build runs it through Metro. A standalone build needs a new EAS build.

## Expected File Changes

- `proxy/tokenHandler.ts`, `proxy/clientIp.ts`, `proxy/dailyCap.ts` (contract), `proxy/worker/tokenAuthority.ts`, `proxy/worker/sqlDailyCap.ts` — create.
- `proxy/handler.ts`, `explanationHandler.ts`, `config.ts`, `logger.ts`, `worker/routes.ts`, `worker/proxyObject.ts`, `wrangler.jsonc` — modify.
- `proxy/testing/`: `fakes.ts` (tokens valid under a test key), `wrangler.smoke.jsonc` (values starting with `fake-` for secrets) — modify.
- `src/llm/tokenClient.ts`, `src/lib/storageGeneration.ts` — create.
- `src/llm/`: `installationToken.ts`, `gateway.ts`, `explanationGateway.ts`, `proxyClient.ts`, `config.ts`, `extraction/contract.ts`, `index.ts` — modify.
- `src/intake/explanations.ts`, `src/privacy/deleteAllData.ts` — modify. `FactsForm.tsx` needs no change: its `default` case is `generic`.
- `app.json` (`tokenEndpoint` on the existing origin), `jest.setup.ts` (remove the third endpoint too), `scripts/proxy-smoke.mjs`, `scripts/__tests__/proxy-endpoints.test.ts` (all three or none) — modify.
- Tests next to each module, plus `proxy/__tests__/app-token-flow.test.ts` (new) and the guards in `llm-boundaries.test.ts`, `worker-entry.test.ts` and `config.test.ts`.

Guard changes, nothing looser than this: `node:crypto` is also allowed in `proxy/worker/tokenAuthority.ts`, and the expected secrets and variables grow by one each.

## Visual Design Impact

- UI involved: no new states or texts; existing notices only. New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — token issuance, daily cap, `extra.tokenEndpoint`, server-side `daily_usage`, and the key's description (no longer self-generated).
- `CONSTRAINTS.md`: update — the credentials rule (add `TOKEN_SIGNING_KEY`); the proxy storage rule (also one daily total without identifiers, and the second `node:crypto` file); the gateway rule (three endpoints). Add: every provider call **MUST** pass the token check and the daily cap reservation, both fail closed and neither has a permissive default; the app **MUST NOT** generate installation tokens.
- `AGENTS.md`: not needed — no workflow change.
- `proxy/README.md`: update — endpoint, variables, errors, limits, rollout order, rotation, changing the cap, smoke options, and the protection table above. Reword its warning "Anyone who finds the URL can spend it": still true, but only up to the daily cap. Keep the advice not to distribute the app with the demo key.
- `docs/architecture/modules.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md` (row "Proxy cost/abuse without login": what remains open, and when to reconsider attestation): update.

## Product Rules Impact

- Engine deterministic, LLM never classifies: applies — contracts and validators unchanged; existing tests.
- Ventana gate: n.a.
- Sealed Reasoning: n.a.
- No invented probabilities: applies — schemas unchanged, and the cap is never shown as a figure.
- Dilemma content not persisted off the device, no body logging: applies — issuance carries no content, the store gains only a daily total, and the token is not logged. Guarded by the privacy, object and storage-content tests.
- Crisis signals interrupt the flow: applies — the local check still runs before the gateway, so before any token request. **Limit to state in the docs:** without a token or budget the LLM's own crisis check does not run and only the local patterns protect, as happens offline today.
- UI text through i18n: applies — new keys: none.

`CONSTRAINTS.md` rules touched: AsyncStorage key inventory; no Dilemma content outside the two clients; `deleteAllData` coverage; `src/privacy` without network or `@/llm`; provider credentials and hosts; proxy logging and storage; one explanation call per confirmation; prefill writes nothing; crisis check before the proxy; calls only through gateways and no real network in tests; injected clock in the proxy. `DISCLAIMER_VERSION` does not change: the notice stays accurate.

## Implementation Plan and Tasks

Phase A:

- [x] 1. Set only this feature to `in_progress`.
- [x] 2. Token authority, token handler and IPv6 key, with tests (D2, D4, D5).
- [x] 3. Daily cap and its configuration, with tests (D6).
- [x] 4. Both required dependencies in the handlers; compose everything in the object; Wrangler files and guards (D3).
- [x] 5. App: token client, helper, gateways, `daily_cap_reached`, deletion race, third endpoint and Jest isolation (D7–D9).
- [x] 6. End-to-end test between app and proxy, flow tests, smoke script.
- [ ] 7. Local runtime check (done) and device check against the local proxy (**not done**: the emulator had the `preview` build installed, not the development one).
- [x] 8. Documentation, negative checks, `./init.sh`, evidence. Leave `in_progress` with phase B pending.

Done on 2026-12-23: the owner deployed with the cap at "200" (its fit with the provider's quota is still unknown); the live check of B5 replaced the local one of task 7. Results in `docs/evidence/proxy-abuse-hardening/evidence.md`.

Phase B — **human steps** are marked H; the agent waits for them:

- [x] B1 (H). Confirm or change `DAILY_CALL_CAP`, considering the provider's quota.
- [x] B2 (H). Enter `TOKEN_SIGNING_KEY` with `secret put` (random value through the clipboard, as for the HMAC key), then deploy from this branch.
- [x] B3 (H, or the agent with the user's explicit approval). Live smoke: 5 provider calls, without the cap option.
- [x] B4 (H). Check the platform logs.
- [x] B5. Device check against the live proxy: prefill and explanations. It spends provider quota, so it also needs the user's approval. A new EAS `preview` build (H) is optional.
- [x] B6. Record the evidence; then `passing` and the validator. The PR is merged after the deployment.

## Verification Plan

- `npx jest proxy src/llm src/intake src/privacy src/lib scripts`: pass.
- `app-token-flow.test.ts`: the real gateways, with a `fetchFn` wired in memory to the real Worker and object. Covers first use, an old UUID replaced without being sent, renewal at 30 days and after a key rotation, the cap, and explanations.
- Cap tests on the SQL double: two objects over one store, concurrent requests, change of day, no refund, and failing SQL. Extend the object's privacy checks to `/v1/token`, with the issued token among the strings that must not appear.
- Flow tests (`renderRouter`): `facts-prefill.test.tsx` and `evaluation-explanations.test.tsx` gain `daily_cap_reached` and `token_unavailable` (notice or templates, empty form, retry). A crisis case uses the real gateway over a failing `fetch` and expects the Help resources and zero requests.
- `deleteAllData.test.ts`: deletion while an issuance is pending leaves no `antifragile.*` key and sends no content.
- `npx --yes wrangler@4.177.0 deploy --dry-run --config proxy/wrangler.jsonc --outdir <scratch dir>`: builds without login.
- `npx --yes wrangler@4.177.0 dev --config proxy/testing/wrangler.smoke.jsonc`, then `node scripts/proxy-smoke.mjs http://localhost:8787 --rate-limit`. The script now gets its token from `/v1/token` and also checks that a UUID and an altered token give 401.
- Again with `--var DAILY_CALL_CAP:3` and the new option `--daily-cap`, which expects `daily_cap_reached` within 10 extractions and **refuses any host that is not local**. Restart and confirm that the cap is still reached. Stop only the processes started.
- `./init.sh`: passes, with no new network or Wrangler step.

**Device check against the local proxy (phase A)**, on the Android emulator with the installed development build and Metro (recipe in `docs/release-builds.md`), plus `adb reverse tcp:8787 tcp:8787`. The app only accepts `https://`, and the emulator does not trust a local certificate. So, for this check only, apply an **uncommitted** patch that lets the token client and `requestFromProxy` accept `http://localhost:8787`, and point the three URLs in `app.json` there. Revert it and show a clean `git diff` for those files.

Steps, ES and EN: with an old UUID stored if the emulator still has one, prefill works and the token is replaced; explanations appear; with a cap of 0, the notice and the empty form appear, the Facts can be confirmed by hand and the Evaluation shows templates; a local crisis text opens the Help resources with the proxy stopped. Screenshots in `docs/evidence/proxy-abuse-hardening/`. The fixtures return fixed answers and may not match every Option: use the smoke script's Dilemmas.

This proves the token flow and the fallbacks on a device. It does **not** prove the `https://` path, the EU object or the real provider: that is B3 to B5. iOS is not verified.

### Negative Checks

Apply, see fail, revert, and record the number of failing tests:

1. Make `verifyToken` accept any well-formed token -> forged-token tests.
2. Skip the expiry comparison -> expiry test.
3. Accept uppercase hex -> single-spelling test.
4. Verify the token after the rate limits -> "no row stored" test.
5. Give each object its own cap counter, or count per endpoint -> shared-cap tests.
6. Reserve after the provider call -> concurrency test.
7. Ignore an invalid `DAILY_CALL_CAP` or a missing signing key -> fail-closed tests.
8. Use the whole IPv6 address as key -> /64 test.
9. Log the token -> privacy test.
10. Map a token timeout to `timeout` -> explanation retry test.
11. Remove `daily_cap_reached` from `NO_CALL_ERROR_CODES` -> `explanations.test.ts`.
12. Send the stored UUID -> old-token test.
13. Remove the generation check -> deletion race test.
14. Leave `tokenEndpoint` in the Jest `extra` -> isolation test.
15. Move the crisis check after the gateway -> crisis tests.

## Evidence To Capture

- Phase A: test counts, negative checks, dry-run result, local smoke output (both runs and the restart), device screenshots, proof that the device patch was reverted, `./init.sh` totals, and the list of what is pending.
- Phase B: deployment date and Worker version, chosen cap, live smoke output, the owner's confirmation of the logs, and the device result. No keys, tokens or IPs.

## Risks And Unknowns

- `RETURNING` and `ON CONFLICT` in the object's SQLite are expected to work but were not run during planning: confirm in local `workerd` in task 3, before building on them. **Confirmed on 2026-12-23.**
- React Native sending a `POST` with an empty body was not tested: confirm in the device check.
- The provider's weekly quota in calls is unknown, so 200 may be above it. Then the provider's own refusals (502) act first and the app falls back all the same.
- Users behind one shared mobile IP share the 10 issuances per hour. With 30-day tokens this is acceptable for a beta of 5 to 10 people; check the logs then.

## Validator Checklist

- [ ] Scenarios 1–12 pass after A, and the status stays `in_progress` until 13–15 have evidence.
- [ ] No code path reaches the provider without the token check and the cap reservation.
- [ ] The app contains no token generation, and a stored UUID is never sent.
- [ ] Every issuance error is in `NO_CALL_ERROR_CODES`.
- [ ] The only new server-side data is the daily total; no token, IP or content is stored raw or logged.
- [ ] The device-check patch is not in the diff, and `https://` is still required.
- [ ] Guards changed only as listed; LLM validators untouched.
- [ ] The docs say what the token does **not** protect against.
- [ ] `PROGRESS.md` and the evidence describe the real state; no unrelated work was added.
