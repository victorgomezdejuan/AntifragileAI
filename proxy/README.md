# LLM proxy (extraction, explanations and installation tokens)

Platform-independent TypeScript handler (`createExtractionHandler` in `handler.ts`) that receives the text of a Dilemma, asks a classification model whether it contains a Crisis signal (`crisisCheck.ts`, below), calls the LLM (Messages API, forced tool use `record_extraction`) and returns validated Extracted Facts (`{ "result": ExtractionResult }`) or a content-free error `{ "error": "<code>" }`. Spec: `docs/specs/llm-proxy-extraction.md`.

Second handler (`llm-explanations`): `createExplanationHandler` in `explanationHandler.ts` receives the Dilemma text, its Options with the class and profile the Engine has already decided, and a closed list of slots (Warnings and Signals), calls the LLM (forced tool use `record_explanations`, `temperature` 0) and returns `{ "result": { "explanations": [{ id, text }] } }` validated against the requested slots. Spec: `docs/specs/llm-explanations.md`. Each endpoint has its own route in the adapter.

Third handler (`proxy-abuse-hardening`): `createTokenHandler` in `tokenHandler.ts` issues the signed installation tokens that the other two require. Together with a global daily cap on provider calls, it is described in "What the token and the cap protect against". Spec: `docs/specs/proxy-abuse-hardening.md`.

`worker/` adapts the handlers to Cloudflare Workers (`llm-proxy-deployment`, spec `docs/specs/llm-proxy-deployment.md`): the Worker validates the route and forwards the request to a single Durable Object in the EU, which runs the handlers and keeps the shared rate limits.

The app does not import this directory. The shared contracts (types, limits, validators) live in `src/llm/extraction/` and `src/llm/explanation/`.

## Environment variables

The platform adapter passes the environment as an object (`env`). Values are never committed and no `.env` files are created in the repo.

| Variable | Kind | Use |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Secret | Anthropic API key, sent as `x-api-key`. Valid only with the default host. |
| `ANTHROPIC_AUTH_TOKEN` | Secret | Key of another provider with the same API, sent as `Authorization: Bearer`. Valid only with a custom `ANTHROPIC_BASE_URL`. |
| `ANTHROPIC_BASE_URL` | Variable | Defaults to `https://api.anthropic.com`. `https://` only, without user info, query or fragment; `/v1/messages` is appended (do not include `/v1`). |
| `ANTHROPIC_MODEL` | Variable | Extraction model. Required with a custom base URL; otherwise defaults to `claude-sonnet-5-5`. |
| `ANTHROPIC_EXPLANATION_MODEL` | Variable | Explanation-writing model. Defaults to the same as `ANTHROPIC_MODEL`. |
| `CRISIS_CHECK_MODEL` | Variable | Model of the crisis check, called at `/v1/decisions` of `ANTHROPIC_BASE_URL` with the same `ANTHROPIC_AUTH_TOKEN`. Unset or blank: **no check**. With the default Anthropic host, which has no such endpoint, it is `config_error`. |
| `RATE_LIMIT_HMAC_KEY` | Secret | At least 32 characters. Key of the HMAC under which tokens and IPs are counted. Required by the Worker adapter. |
| `TOKEN_SIGNING_KEY` | Secret | At least 32 characters. Signs the installation tokens; rotating it revokes them all. Required by the Worker adapter. |
| `DAILY_CALL_CAP` | Variable | Provider calls allowed per UTC day for the whole deployment, as a string from `"0"` (none) to `"999999"`. Required by the Worker adapter. |

If any of the last three is missing or invalid, every `/v1/*` route answers `500 config_error` without calling the provider.

Exactly one of the two credentials must be set. None, both or the wrong host is `500 config_error` without calling the provider: during a provider switch, neither provider can receive the other's key. The app never holds any of them, not even as `EXPO_PUBLIC_*`.

## Request and response

- Token: `POST /v1/token` with an empty body returns `{ "token": "p1_…" }`. It needs no credential, never calls the provider, and works with the cap reached.
- Extraction: `POST` with `Authorization: Bearer <installation token>` (one issued by this proxy and not expired) and JSON body `{ language: 'es' | 'en', text, options? }` (≤ 16 KB).
  It returns `{ "result": … }`, or exactly `{ "crisisSignal": true }` if the crisis check flags the Dilemma: then there is no extraction. An app from before `crisis-second-detector` shows that answer as an ordinary error.
- Explanations: same token and size limit; body `{ language, text, options: [{ key: 'o1'…'o6', description, isStatusQuo, class, profile }], items: [{ id, kind, option, code, byDoubt }] }` with no extra keys. A model response with an unrequested or duplicated `id`, an extra key or a text with digits, `%` or `‰` is `502 invalid_upstream_response` (it is never repaired).
- Routes: `POST /v1/token`, `POST /v1/extract`, `POST /v1/explain` and `GET /healthz` (200, no configuration check). Any other path is 404 `not_found`.
- Errors: 405 `method_not_allowed`, 401 `unauthorized` (the same for a missing, forged, altered or expired token), 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After`), 429 `daily_cap_reached` (+ `Retry-After` up to 00:00 UTC), 500 `config_error`, 502 `upstream_error`, 502 `invalid_upstream_response`, 504 `upstream_timeout`. The adapter adds 500 `internal_error` for an unexpected failure of its own; it leaves no log line.

### Invalid extractions

A response of the LLM outside the schema is discarded whole. The proxy then asks up to twice more, with a reminder added to the message and without `temperature: 0` (at zero, a failed request tends to fail again), while 5 s or more of the 30 s timeout are left and the daily cap allows another call. If no response is valid, it answers `502 invalid_upstream_response`. An error or timeout of the provider is not retried. Explanations have no retry.

The log line has `retry` (`ok` or `failed`, only if it asked again) and `invalidReason`, the reason of the last rejection:

| `invalidReason` | Meaning |
| --- | --- |
| `empty_response` | The provider returned a response with no content (seen as `end_turn` with 1 output token). |
| `no_tool_use` | The LLM did not call `record_extraction`, for example because it answered with text. |
| `max_tokens` | The response was cut off. |
| `schema_<code>` | The tool was called with data outside the schema (codes in `src/llm/extraction/contract.ts`). |
| `invalid_json` | The response of the provider is not JSON. |

## Crisis check

Spec: `docs/specs/crisis-second-detector.md`. Before the extraction, the proxy asks `CRISIS_CHECK_MODEL` one question (`crisisCheck.ts`):

| Answer | What the proxy does |
| --- | --- |
| Probability of a crisis of 0.2 or more | Answers `{ "crisisSignal": true }`. The LLM is not called. |
| Less than 0.2 | Calls the LLM as usual. The LLM's own `crisisSignal` still counts: the check never clears it. |
| Timeout (3 s), error or unexpected shape | The same, and the log line has `crisisCheck: "failed"`. |

The 0.2 threshold comes from the first set of cases and passed on 60 unseen synthetic ones; details in `scripts/crisis-eval/README.md`. The explanations endpoint has no check.

## Privacy

- No content is persisted (no disk, no content cache). The only stored data are the rate limiting rows and one total of provider calls for the current day (below). Issued tokens are not stored.
- Each request emits a single `ProxyLogEvent` (`event`: `extraction`, `explanation` or `token`, `status`, `errorCode`, `latencyMs`, `model`, `inputTokens`, `outputTokens`, `upstreamStatus`, `crisisCheck`, `invalidReason`, `retry`). The token counts are those of the last LLM response, and are missing if it did not call the tool. `crisisCheck` says whether the crisis check answered (`ok`) or not (`failed`), never what it answered, and its score is never returned, logged or stored. An `ok` line with status 200 and no token counts does show that some request was flagged; it has no identifier or content. The body, the token, the IP and the model response are never logged; `console` is only used in `logger.ts`, and the platform's invocation logs are off in `wrangler.jsonc`.
- The body of an upstream error is neither read nor forwarded. Its HTTP status is only logged (`upstreamStatus`: 401 expired or wrong key, 429 exhausted quota).
- **What is in the EU**: only the object (handlers, call to the provider, rate limits). TLS ends at the Cloudflare edge nearest the user, possibly outside the EU, and the Worker there handles the bytes in memory.
- **What is unknown**: where DevExpert Inference processes the text, how long it keeps it and whether it trains with it. The onboarding notice says so.

## Rate limiting

Fixed window: 10 requests/hour per token and 30/hour per IP, separate for each endpoint, and 10 tokens issued/hour per IP. An IPv6 address counts by its /64 prefix (`clientIp.ts`). The deployment keeps the counters in the object's SQLite storage, shared by all instances (`worker/sqlRateLimiter.ts`); without injected limiters the handlers use an in-memory version.

Each row has the scope, the HMAC-SHA256 of the token or the IP, the window start and the count. Expired rows are deleted on every request and by an alarm, so a row lives less than two hours. Two caveats: an HMAC of an IP is pseudonymous, not anonymous; and Cloudflare can restore the storage to any point of the past 30 days ([docs](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)), so deleted rows may remain recoverable by the account owner. Rotating `RATE_LIMIT_HMAC_KEY` makes old rows unlinkable.

## Daily cap

At most `DAILY_CALL_CAP` calls to the provider per UTC day, counting both endpoints, the crisis check, every token and every IP (`worker/sqlDailyCap.ts`). It counts calls, not money: each call is already bounded (16 KiB of input, 2048 output tokens), so the daily cost is at most the cap times the cost of the largest call. A call is counted just before it is made and never refunded, because a failed or timed-out one may have been charged. Requests rejected earlier do not count.

To change it, edit `DAILY_CALL_CAP` in `wrangler.jsonc` and deploy. `"0"` stops all calls. `200` is about 66 Dilemmas a day, at three calls each (crisis check, extraction and explanations); a retried extraction is one more. With one call left, the crisis check uses it and the extraction answers `daily_cap_reached`.

## What the token and the cap protect against

A token has a 30-day expiry and an HMAC-SHA256 signature. It proves that this proxy issued it, **not that the caller is the app**. The daily cap is what bounds the cost.

| Threat | Result |
| --- | --- |
| Self-generated, altered or expired token | Rejected before any store write or provider call. |
| Script that requests tokens from `/v1/token` | **Not prevented.** It gets valid tokens like the app. Limits: 10 tokens and 30 calls per endpoint, per hour and IP (/64), and the daily cap. |
| Token copied from a device | Works elsewhere until it expires; it is not bound to a device. It keeps its own 10 calls per hour and endpoint. |
| Many IPs at once | Cost stays under the cap. |
| Someone using up the cap on purpose | **Not prevented**: AI help stops for everyone until 00:00 UTC. One IP can do it in a few hours with a cap of 200. The app keeps working by hand. |
| Request floods | Can still use up Cloudflare's free daily quota; that stops the service and does not call the provider. |

Platform attestation (Play Integrity) was not used because today's builds are not installed from Google Play. Reconsider it when they are, if the logs show abuse; `/v1/token` is where it would go.

## Deployment (Cloudflare Workers)

Merging to `main` deploys the proxy by itself (next section). The steps after it are for the first deployment and for deploying by hand; only the repository owner does them: they need a Cloudflare account and the provider key. Never give a key to an agent, put it in a file or type it as part of a command. Commands are for PowerShell, from the repository root, with Node 22.19 or later. Wrangler runs through `npx`, so it is not a project dependency.

**The demo provider key is personal, expires after 60 days and has a weekly quota. Anyone who finds the URL can still spend it, up to the daily cap each day: do not distribute the app with it, and replace the provider before the closed beta.**

### Automatic deployment

`.github/workflows/deploy-proxy.yml` runs when CI passes on `main`. It deploys if the files of the proxy (`proxy/`, `src/llm/`, `src/engine/facts.ts`; not docs or tests) have changed since its last successful run, and then runs the smoke script (about 10 provider calls). It skips a commit that is no longer the newest of `main`. **A merge that touches the proxy is therefore a deployment to production.**

Set it up once, **before merging the workflow**:

1. In Cloudflare, create an [API token](https://dash.cloudflare.com/profile/api-tokens) with the template **Edit Cloudflare Workers**, limited to your account. Set an expiry date and note it down: from then on the deployment fails until you replace the token. Copy the account ID from **Workers & Pages**.
2. Save both in GitHub. Each command asks for the value, so it is not left in the terminal history:

   ```powershell
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```

The provider key and the signing keys stay in Cloudflare: do not copy them to GitHub. Anyone who can push a branch to the repository can write a workflow that reads these two secrets.

- **It fails**: GitHub notifies whoever triggered it. If the smoke check failed, the new version is **already live**: look at the output of the script and decide whether to roll back. The next merge to `main` deploys again, even if it does not touch the proxy.
- **By hand**: **Actions** → **Deploy proxy** → **Run workflow**, on `main`. It deploys without looking for changes, only if CI passed for that commit.
- **After a rollback or with the kill switch on**, the next deployment brings back the code and the cap of `main`. Disable the workflow meanwhile with `gh workflow disable deploy-proxy.yml` (and `enable` afterwards).
- **A change that needs a new build of the app first** (as the crisis check did): do not merge it until the build is out.

### By hand

1. Create a free account at <https://dash.cloudflare.com/sign-up>. Open **Workers & Pages** once and choose your `workers.dev` subdomain.
2. Sign in from the terminal (it opens the browser):

   ```powershell
   $env:WRANGLER_SEND_METRICS = 'false'
   npx --yes wrangler@4.177.0 login
   ```

3. Enter the provider key. The command asks for the value and hides it. If it says that the Worker does not exist, accept creating it:

   ```powershell
   npx --yes wrangler@4.177.0 secret put ANTHROPIC_AUTH_TOKEN --config proxy/wrangler.jsonc
   ```

4. Create two different random keys, one for the rate limits and one for the tokens. Each goes directly to the clipboard; paste it when the command asks for it. Then clear the clipboard (also the history, Win+V, if you have it on). You do not need to keep a copy:

   ```powershell
   node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
   npx --yes wrangler@4.177.0 secret put RATE_LIMIT_HMAC_KEY --config proxy/wrangler.jsonc
   node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
   npx --yes wrangler@4.177.0 secret put TOKEN_SIGNING_KEY --config proxy/wrangler.jsonc
   Set-Clipboard -Value ' '
   ```

5. Deploy. It prints the URL, `https://antifragile-llm-proxy.<subdomain>.workers.dev`. It fails if a required secret is missing. If it warns that the Worker was last updated outside Wrangler, continue: step 3 created a placeholder:

   ```powershell
   npx --yes wrangler@4.177.0 deploy --config proxy/wrangler.jsonc
   ```

6. Check it with fictitious Dilemmas (8 to 10 provider calls; `--rate-limit` adds 20). It also checks that forged tokens are refused:

   ```powershell
   node scripts/proxy-smoke.mjs https://antifragile-llm-proxy.<subdomain>.workers.dev
   ```

   | Result | Meaning |
   | --- | --- |
   | `404` on `/v1/token` | The old version is still answering. Wait up to 5 minutes and repeat before you consider a rollback. |
   | `500 config_error` | A secret or variable is missing or does not match its host. |
   | `502 upstream_error` | The provider refused the request: look at `upstreamStatus` in the logs. |
   | `502 invalid_upstream_response` | The provider answered outside the schema (twice, for an extraction): look at `invalidReason` in the logs. The model may be incompatible. Do not loosen the validators. |
   | `200` on a failed extraction | The model changed an Option sent, so the app would prefill nothing (or the crisis signal is wrong). On a crisis case, neither the crisis check nor the LLM flagged it. |
   | `429 rate_limited` | More than 30 requests, or 10 tokens, in an hour from your IP. Wait. |
   | `429 daily_cap_reached` | `DAILY_CALL_CAP` is used up. It resets at 00:00 UTC. |

7. Check the logs in the dashboard: **Workers & Pages** → `antifragile-llm-proxy` → **Logs**. There must be only `ProxyLogEvent` lines, without text, token, IP, headers or URL. Do not use `wrangler tail` for this: it streams request metadata that is not stored. The EU jurisdiction is not checked here: Cloudflare's docs describe reading it only from code (`id.jurisdiction`), not in the dashboard. `worker/router.ts` reaches the object only through `jurisdiction('eu')`, with no fallback, so a `200` from `/v1/*` comes from the EU object ([guarantee](https://developers.cloudflare.com/durable-objects/reference/data-location/)).
8. Set the URLs in `app.json`, run `./init.sh` and make a new build (`extra` is embedded in it):

   ```json
   "extra": {
     "extractionEndpoint": "https://antifragile-llm-proxy.<subdomain>.workers.dev/v1/extract",
     "explanationEndpoint": "https://antifragile-llm-proxy.<subdomain>.workers.dev/v1/explain",
     "tokenEndpoint": "https://antifragile-llm-proxy.<subdomain>.workers.dev/v1/token"
   }
   ```

   Keep the existing `eas` entry. The app reads them in `src/llm/config.ts`; without the three of them it answers `not_configured` without network, and shows the empty form and the templates.

Steps 3 to 5 worked in this order on the first deployment (2026-12-22).

### When a change takes effect

A busy object can keep running its old code for a while after a change ([code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)):

- **`deploy` and `rollback`**: at once, because of `code_update_strategy` in `wrangler.jsonc`. A request in flight at that moment may fail, and the app falls back.
- **`secret put` and `secret delete`**: up to 5 minutes. They do not use that setting. To apply a new secret at once, run step 5 afterwards.

The setting belongs to each deployment, not to the version: Wrangler sends the value of the local `wrangler.jsonc`. A rollback run from this checkout is therefore immediate even if the restored version is older than the setting. From a checkout without it, add `--durable-objects-code-update-mode immediate`. This comes from Cloudflare's docs and the source of Wrangler 4.177.0; it has not been tested live.

### Moving a deployment without issued tokens to this version

The version deployed on 2026-12-22 accepts any UUID and has no `/v1/token`. Enter `TOKEN_SIGNING_KEY` (second half of step 4) first: the running version ignores it. Then deploy, which applies at once, run the smoke script, and only then merge and make a new build.

- **Older builds** hold a UUID, get 401 and fall back to the empty form and the templates. There is no grace period.
- **The new app against the old version** gets 404 from `/v1/token` and falls back the same way, unless it already holds an issued token.

### Adding the crisis check to a deployment without it

An app from before `crisis-second-detector` shows a flagged Dilemma as an ordinary error, without Help resources. So make the new build first (it works with the current proxy), then deploy and run the smoke script.

### Rotating secrets

- **Provider key**: create the new key at the provider, repeat step 3, then step 5 so that it applies at once (otherwise wait 5 minutes: until then the smoke script may pass with the old key), run the smoke script and revoke the old key. Do it before the key expires, and without delay if it has been shared or pasted anywhere.
- **`RATE_LIMIT_HMAC_KEY`**: repeat its part of step 4 (not the one for `TOKEN_SIGNING_KEY`, which would revoke every token). The current counters start again, and the old rows can no longer be linked to anyone.
- **`TOKEN_SIGNING_KEY`**: repeat its part of step 4, then step 5 if it cannot wait 5 minutes. Every issued token stops working, and the apps renew theirs without the user noticing. Use it if someone collects tokens; it does not stop them from asking for new ones.

### Rollback and kill switch

- List and restore versions:

  ```powershell
  npx --yes wrangler@4.177.0 versions list --config proxy/wrangler.jsonc
  npx --yes wrangler@4.177.0 rollback <version-id> --config proxy/wrangler.jsonc
  ```

  A rollback changes the code and configuration, not the object's stored data, and it cannot cross an object migration (`migrations` in `wrangler.jsonc`). A version from before a secret rotation may bring back the old secret: run the smoke script afterwards. The version from before the issued tokens accepts them too, but it brings back the forgeable ones and has no daily cap.
- **Kill switch**: deploy with the daily cap at `"0"`. It applies at once. The proxy answers `429 daily_cap_reached` without calling the provider, the app falls back to the manual form and the templates, and it asks for the explanations again later:

  ```powershell
  npx --yes wrangler@4.177.0 deploy --config proxy/wrangler.jsonc --var DAILY_CALL_CAP:0
  ```

  To turn the proxy on again, deploy without `--var`. Run both from this version or a later one: older code has no cap.
- **Alternative**: delete the provider key with `secret delete ANTHROPIC_AUTH_TOKEN`. It can take up to 5 minutes, the proxy answers `500 config_error`, and an Evaluation opened meanwhile keeps the templates until its Facts are confirmed again. Enter the key again before the next deployment, which requires it.
- **After a rollback**, `secret put` and `secret delete` are rejected (errors 10214 and 10215) until the latest version is deployed again; this was read in Wrangler's source, not tested live. To stop the calls then, use the kill switch above or revoke the key at the provider.

### Free plan limits

Checked on 2026-12-22 ([Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)): 100,000 Worker requests a day with 10 ms of CPU each; 100,000 Durable Object requests and 13,000 GB-s a day, only with the SQLite backend. They reset at 00:00 UTC; above them, requests fail until then.

### Switching to Anthropic

1. In `wrangler.jsonc`, remove `CRISIS_CHECK_MODEL` (**this disables the crisis check**; decide first what replaces it, Q3 of its spec), `ANTHROPIC_BASE_URL` and `ANTHROPIC_MODEL` (or keep the latter with a Claude model) and replace `ANTHROPIC_AUTH_TOKEN` with `ANTHROPIC_API_KEY` in `secrets.required`. Update `__tests__/worker-entry.test.ts`.
2. Delete the `ANTHROPIC_AUTH_TOKEN` secret, enter `ANTHROPIC_API_KEY` as in step 3 and deploy. In between, the proxy answers `config_error`.
3. Update `disclaimer.data.body` in ES and EN and bump `DISCLAIMER_VERSION`: the notice names who receives the text.

## Local check

It runs the real Worker and object with recorded responses: no key, account or outbound call. The local runtime does not implement jurisdictions, so it uses its own configuration:

```powershell
npx --yes wrangler@4.177.0 dev --config proxy/testing/wrangler.smoke.jsonc
node scripts/proxy-smoke.mjs http://localhost:8787 --rate-limit   # in another terminal
```

The counters survive a restart (in `proxy/testing/.wrangler/`, not versioned); delete that directory to reset them.

To check the daily cap, start it with a low one on an empty store and use `--daily-cap`, which refuses any host that is not local. After a restart the cap must still be reached:

```powershell
npx --yes wrangler@4.177.0 dev --config proxy/testing/wrangler.smoke.jsonc --var DAILY_CALL_CAP:3
node scripts/proxy-smoke.mjs http://localhost:8787 --daily-cap    # in another terminal
```

 `npx --yes wrangler@4.177.0 deploy --dry-run --config proxy/wrangler.jsonc --outdir <temporary directory>` checks that the production bundle builds, without an account.

## Tests

`npx jest src/llm proxy/__tests__`. Model responses are hand-written fixtures in `__tests__/fixtures/` with the real Messages API shape; no test calls the network or uses a real key (`'test-key'`). Re-recording against the API would be manual, outside CI and with fictitious Dilemmas.
