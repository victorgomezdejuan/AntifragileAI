# LLM proxy (extraction and explanations)

Platform-independent TypeScript handler (`createExtractionHandler` in `handler.ts`) that receives the text of a Dilemma, calls the LLM (Messages API, forced tool use `record_extraction`) and returns validated Extracted Facts (`{ "result": ExtractionResult }`) or a content-free error `{ "error": "<code>" }`. Spec: `docs/specs/llm-proxy-extraction.md`.

Second handler (`llm-explanations`): `createExplanationHandler` in `explanationHandler.ts` receives the Dilemma text, its Options with the class and profile the Engine has already decided, and a closed list of slots (Warnings and Signals), calls the LLM (forced tool use `record_explanations`, `temperature` 0) and returns `{ "result": { "explanations": [{ id, text }] } }` validated against the requested slots. Spec: `docs/specs/llm-explanations.md`. Each endpoint has its own route in the adapter.

`worker/` adapts both handlers to Cloudflare Workers (`llm-proxy-deployment`, spec `docs/specs/llm-proxy-deployment.md`): the Worker validates the route and forwards the request to a single Durable Object in the EU, which runs the handlers and keeps the shared rate limits.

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
| `RATE_LIMIT_HMAC_KEY` | Secret | At least 32 characters. Key of the HMAC under which tokens and IPs are counted. Required by the Worker adapter. |

Exactly one of the two credentials must be set. None, both or the wrong host is `500 config_error` without calling the provider: during a provider switch, neither provider can receive the other's key. The app never holds any of them, not even as `EXPO_PUBLIC_*`.

## Request and response

- Extraction: `POST` with `Authorization: Bearer <installation token>` (`^[A-Za-z0-9_-]{22,128}$`) and JSON body `{ language: 'es' | 'en', text, options? }` (≤ 16 KB).
- Explanations: same token and size limit; body `{ language, text, options: [{ key: 'o1'…'o6', description, isStatusQuo, class, profile }], items: [{ id, kind, option, code, byDoubt }] }` with no extra keys. A model response with an unrequested or duplicated `id`, an extra key or a text with digits, `%` or `‰` is `502 invalid_upstream_response` (it is never repaired).
- Routes: `POST /v1/extract`, `POST /v1/explain` and `GET /healthz` (200, no configuration check). Any other path is 404 `not_found`.
- Errors (both handlers): 405 `method_not_allowed`, 401 `unauthorized`, 413 `payload_too_large`, 400 `invalid_request`, 429 `rate_limited` (+ `Retry-After`), 500 `config_error`, 502 `upstream_error`, 502 `invalid_upstream_response`, 504 `upstream_timeout`. The adapter adds 500 `internal_error` for an unexpected failure of its own; it leaves no log line.

## Privacy

- No content is persisted (no disk, no content cache). The only stored data are the rate limiting rows (below).
- Each request emits a single `ProxyLogEvent` (`event`: `extraction` or `explanation`, `status`, `errorCode`, `latencyMs`, `model`, `inputTokens`, `outputTokens`, `upstreamStatus`). The body, the token, the IP and the model response are never logged; `console` is only used in `logger.ts`, and the platform's invocation logs are off in `wrangler.jsonc`.
- The body of an upstream error is neither read nor forwarded. Its HTTP status is only logged (`upstreamStatus`: 401 expired or wrong key, 429 exhausted quota).
- **What is in the EU**: only the object (handlers, call to the provider, rate limits). TLS ends at the Cloudflare edge nearest the user, possibly outside the EU, and the Worker there handles the bytes in memory.
- **What is unknown**: where DevExpert Inference processes the text, how long it keeps it and whether it trains with it. The onboarding notice says so.

## Rate limiting

Fixed window: 10 requests/hour per token and 30/hour per IP, separate for each endpoint. The deployment keeps the counters in the object's SQLite storage, shared by all instances (`worker/sqlRateLimiter.ts`); without injected limiters the handlers use an in-memory version.

Each row has the scope, the HMAC-SHA256 of the token or the IP, the window start and the count. Expired rows are deleted on every request and by an alarm, so a row lives less than two hours. Two caveats: an HMAC of an IP is pseudonymous, not anonymous; and Cloudflare can restore the storage to any point of the past 30 days ([docs](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)), so deleted rows may remain recoverable by the account owner. Rotating `RATE_LIMIT_HMAC_KEY` makes old rows unlinkable.

## Deployment (Cloudflare Workers)

Only the repository owner does this: it needs a Cloudflare account and the provider key. Never give a key to an agent, put it in a file or type it as part of a command. Commands are for PowerShell, from the repository root, with Node 22.19 or later. Wrangler runs through `npx`, so it is not a project dependency.

**The demo provider key is personal, expires after 60 days and has a weekly quota. Anyone who finds the URL can spend it: do not distribute the app with it, and replace the provider before the closed beta.**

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

4. Create a random HMAC key directly in the clipboard, paste it when the command asks for it, and clear the clipboard (also the history, Win+V, if you have it on). You do not need to keep a copy:

   ```powershell
   node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
   npx --yes wrangler@4.177.0 secret put RATE_LIMIT_HMAC_KEY --config proxy/wrangler.jsonc
   Set-Clipboard -Value ' '
   ```

5. Deploy. It prints the URL, `https://antifragile-llm-proxy.<subdomain>.workers.dev`. It fails if a required secret is missing. If it warns that the Worker was last updated outside Wrangler, continue: step 3 created a placeholder:

   ```powershell
   npx --yes wrangler@4.177.0 deploy --config proxy/wrangler.jsonc
   ```

6. Check it with fictitious Dilemmas (5 provider calls; `--rate-limit` adds about 10):

   ```powershell
   node scripts/proxy-smoke.mjs https://antifragile-llm-proxy.<subdomain>.workers.dev
   ```

   | Result | Meaning |
   | --- | --- |
   | `500 config_error` | A secret or variable is missing or does not match its host. |
   | `502 upstream_error` | The provider refused the request: look at `upstreamStatus` in the logs. |
   | `502 invalid_upstream_response` | The provider answered outside the schema: the model may be incompatible. Do not loosen the validators. |
   | `200` on a failed extraction | The model changed an Option sent, so the app would prefill nothing (or the crisis signal is wrong). |
   | `429 rate_limited` | More than 30 requests in an hour from your IP. Wait. |

7. Check the logs in the dashboard: **Workers & Pages** → `antifragile-llm-proxy` → **Logs**. There must be only `ProxyLogEvent` lines, without text, token, IP, headers or URL. Do not use `wrangler tail` for this: it streams request metadata that is not stored. The EU jurisdiction is not checked here: Cloudflare's docs describe reading it only from code (`id.jurisdiction`), not in the dashboard. `worker/router.ts` reaches the object only through `jurisdiction('eu')`, with no fallback, so a `200` from `/v1/*` comes from the EU object ([guarantee](https://developers.cloudflare.com/durable-objects/reference/data-location/)).
8. Set the URLs in `app.json`, run `./init.sh` and make a new build (`extra` is embedded in it):

   ```json
   "extra": {
     "extractionEndpoint": "https://antifragile-llm-proxy.<subdomain>.workers.dev/v1/extract",
     "explanationEndpoint": "https://antifragile-llm-proxy.<subdomain>.workers.dev/v1/explain"
   }
   ```

   Keep the existing `eas` entry. The app reads them in `src/llm/config.ts`; without them it answers `not_configured` without network, and shows the empty form and the templates.

Steps 3 to 5 worked in this order on the first deployment (2026-12-22).

### Rotating secrets

- **Provider key**: create the new key at the provider, repeat step 3 (it creates and deploys a new version at once), run the smoke script and revoke the old key. Do it before the key expires, and at once if it has been shared or pasted anywhere.
- **`RATE_LIMIT_HMAC_KEY`**: repeat step 4. The current counters start again, and the old rows can no longer be linked to anyone.

### Rollback and kill switch

- List and restore versions:

  ```powershell
  npx --yes wrangler@4.177.0 versions list --config proxy/wrangler.jsonc
  npx --yes wrangler@4.177.0 rollback <version-id> --config proxy/wrangler.jsonc
  ```

  A rollback changes the code and configuration, not the object's stored data, and it cannot cross an object migration (`migrations` in `wrangler.jsonc`). A version from before a secret rotation may bring back the old secret: run the smoke script afterwards.
- **Kill switch**: delete the provider key. The proxy answers `500 config_error` without calling the provider, and the app falls back to the manual form and the templates:

  ```powershell
  npx --yes wrangler@4.177.0 secret delete ANTHROPIC_AUTH_TOKEN --config proxy/wrangler.jsonc
  ```

### Free plan limits

Checked on 2026-12-22 ([Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)): 100,000 Worker requests a day with 10 ms of CPU each; 100,000 Durable Object requests and 13,000 GB-s a day, only with the SQLite backend. They reset at 00:00 UTC; above them, requests fail until then.

### Switching to Anthropic

1. In `wrangler.jsonc`, remove both `vars` (or keep only `ANTHROPIC_MODEL` with a Claude model) and replace `ANTHROPIC_AUTH_TOKEN` with `ANTHROPIC_API_KEY` in `secrets.required`. Update `__tests__/worker-entry.test.ts`.
2. Delete the `ANTHROPIC_AUTH_TOKEN` secret, enter `ANTHROPIC_API_KEY` as in step 3 and deploy. In between, the proxy answers `config_error`.
3. Update `disclaimer.data.body` in ES and EN and bump `DISCLAIMER_VERSION`: the notice names who receives the text.

## Local check

It runs the real Worker and object with recorded responses: no key, account or outbound call. The local runtime does not implement jurisdictions, so it uses its own configuration:

```powershell
npx --yes wrangler@4.177.0 dev --config proxy/testing/wrangler.smoke.jsonc
node scripts/proxy-smoke.mjs http://localhost:8787 --rate-limit   # in another terminal
```

The counters survive a restart (in `proxy/testing/.wrangler/`, not versioned); delete that directory to reset them. `npx --yes wrangler@4.177.0 deploy --dry-run --config proxy/wrangler.jsonc --outdir <temporary directory>` checks that the production bundle builds, without an account.

## Tests

`npx jest src/llm proxy/__tests__`. Model responses are hand-written fixtures in `__tests__/fixtures/` with the real Messages API shape; no test calls the network or uses a real key (`'test-key'`). Re-recording against the API would be manual, outside CI and with fictitious Dilemmas.
