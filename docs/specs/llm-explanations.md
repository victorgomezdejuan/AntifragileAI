# Feature Implementation Spec: The Evaluation shows explanations written by the LLM

## Source Feature

- `id`: llm-explanations
- `area`: llm
- `depends_on`: [`evaluation-screen`, `llm-proxy-extraction`] (both `accepted`, base `04467a4`)
- `status`: not_started (at planning time, 2026-12-09; GitHub issue #20, branch `feature/llm-explanations`, worktree `../AntifragileAI-worktrees/llm-explanations`)
- `source`: `feature_list.json` (verification: "Test with recorded responses and template fallback test", "Test: the LLM cannot alter class, profile or Warnings"; note: "At most two LLM calls per evaluated Dilemma.")

## Goal

On the Evaluation screen, the explanatory text of each concave **Warning** and each **Heuristic Signal** can be replaced by a plain-language explanation tailored to the Dilemma, written by the LLM through the proxy in **a single call per Facts confirmation**. The Engine still decides everything (class, profile, Warnings, Signals, `byDoubt`): the LLM receives those conclusions as data and only returns text for already-existing slots. If the LLM is unavailable, fails, responds off-schema or the language does not match, the current i18n templates are shown. Everything is tested with doubles and recorded responses, without network or key.

## Decisions (non-interactive session: recommended option + reason; also in `docs/risks-and-open-questions.md`)

- **D1 — What is explained**: only the body of concave Warnings and of Signals (the slots `evaluation.warnings.concave.*` and `evaluation.signals.<code>.firm|doubt`). Chips, titles, the class of the Dilemma and of each Option, profile, R1/R2 reasons and class note remain templates. **Reason**: it is the literal scope of the feature ("Signals and Warnings"); chips encode the risk and must not depend on generated text.
- **D2 — Closed slots**: the app builds, from `EvaluationView`, the list of slots `{ id, kind, option, code, byDoubt }` with a derived `id` (`warning:o<n>` / `signal:o<n>:<code>`, `o<n>` = position in presentation order, never the SQLite id). The LLM returns `{ explanations: [{ id, text }] }`; each `id` must be one of those requested and unique. An unknown `id` (e.g. a Warning the Engine did not emit), an extra key (`class`, `profile`, `confidence`…) or a wrong type invalidates the **whole** response (it is discarded, never repaired). Missing slots are valid: those slots use the template.
- **D3 — No figures**: each `text` (1–600 characters after `trim`) **cannot contain digits `0-9` nor `%`/`‰`**; if any does, the whole response is invalid. **Reason**: a checkable guarantee of "never invented probabilities"; Barbell's "~90/10" is a template, and if the LLM replaces that template it loses it (accepted).
- **D4 — Call budget** (note "at most two per evaluated Dilemma" = 1 extraction + 1 explanation): at most **one explanation call per Facts confirmation** (`dilemma.facts_confirmed_at`). The attempt is recorded in SQLite **before** calling (state `requested`); success → `ready` with the JSON; an error that may have consumed the LLM (`timeout`, `server_error`, `invalid_response`) → `failed` (templates, no retry); an error that guarantees no LLM call happened (`not_configured`, `insecure_endpoint`, `invalid_input`, `network`, `rate_limited`, `unauthorized`) → the row is deleted and a retry is possible when the screen is reopened. Reconfirming Facts (new `facts_confirmed_at`) enables a new call. An app close with the row in `requested` leaves templates for that confirmation (conservative error). An in-memory deduplicator per `dilemmaId` prevents two calls from concurrent focus events.
- **D5 — Persistence**: migration **v3** with table `evaluation_explanation` in `antifragile.db` (`dilemma_id` PK → `dilemma(id) ON DELETE CASCADE`, `facts_confirmed_at INTEGER NOT NULL`, `language TEXT CHECK IN ('es','en')`, `engine_version TEXT NOT NULL`, `state TEXT CHECK IN ('requested','ready','failed')`, `explanations_json TEXT` non-null only in `ready` (CHECK), `updated_at INTEGER NOT NULL` from the `Clock`). It is a derived cache, not the Evaluation: the Engine is still recomputed (`loadEvaluation`). `deleteAllData` covers it because it deletes the file (`wipeDatabase`); an assertion is added to its test. **Reason**: without persisting, every open or restart would call the LLM again and break the budget; AsyncStorage does not allow domain content (`CONSTRAINTS.md`).
- **D6 — Language**: the request goes in the active language (`es`/`en`). If at display time the active language does not match the stored one, templates are used (there is no second call). If the `ready` row has slots that no longer match the current view (same `id` but different `byDoubt` or code, e.g. after an Engine update), those slots use the template.
- **D7 — New shared contract** in `src/llm/explanation/` (`contract.ts`, `validate.ts`), pure TS, only imports from itself (Signal codes are declared there: `EXPLAINED_SIGNAL_CODES`, equality with `SIGNAL_CODES` of `src/intake/evaluation.ts` checked by a test, without importing `@/intake`). Request: `{ language, text (1–2000), options: [{ key: 'o1'…'o6', description (1–200), isStatusQuo, class: 'ventana'|'canica', profile: 'convex'|'linear'|'concave' }] (1–6), items: [{ id, kind: 'warning'|'signal', option, code, byDoubt }] (1–30) }`, no extra keys; `parseExplanationResult(input, request)` validates against the requested `id`s. No numeric fields.
- **D8 — Proxy**: new handler `createExplanationHandler` (`proxy/explanationHandler.ts`) with the same order and error codes as the extraction one (405/401/413/400/429/500/502/504, token `INSTALLATION_TOKEN_PATTERN` imported from `./handler`), forced tool use `record_explanations` (`proxy/explanationToolSchema.ts`, `additionalProperties: false`), `temperature: 0`, `max_tokens: 2048`, ES/EN prompt (`proxy/explanationPrompt.ts`, `EXPLANATION_PROMPT_VERSION = 1`) that: explains in plain language, tailored to the Dilemma, the given conclusion without questioning or contradicting it; for `byDoubt` asks to declare the rule's facts instead of asserting; forbids classifying, recommending, probabilities, percentages and any figure; treats the user's text as data between delimiters. Upstream call in `proxy/upstream.ts` (new, generic); `proxy/handler.ts` **is not touched** (avoids a conflict with PR #22; consolidate later). `readToolUse` in `anthropic.ts` gains a `toolName` parameter defaulting to `record_extraction`. `ProxyLogEvent.event` becomes `'extraction' | 'explanation'`. Its own in-memory rate limiting (10/h per token, 30/h per IP).
- **D9 — Writing model** (open question "LLM model"): same model as extraction (`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`), with an optional override `ANTHROPIC_EXPLANATION_MODEL` in `readProxyConfig`. **Reason**: the current decision is to start with one model and measure; no new model id is introduced without being able to test it (there is no key); the override allows trying a cheaper one without code.
- **D10 — Client and gateway in the app**: `requestExplanations(input, { endpoint, installationToken, fetchFn, timeoutMs? })` in `src/llm/explanationClient.ts` (same behavior as `requestExtraction`: only `https://`, validates input and response, never throws, errors with a code; uses the injected `fetchFn`, no literal `fetch(`). Injectable gateway `getExplainEvaluation()`/`setExplainEvaluation()` in `src/llm/explanationGateway.ts` (`setNotificationScheduler` pattern). `client.ts` **is not touched**.
- **D11 — No config or token in this base**: `llm-facts-prefill` (PR #22, unmerged) provides the URL (`app.json` → `extra`), anonymous token (`antifragile.installationToken`) and `platformFetch`; **they are not duplicated**. `createExplainEvaluation({ getEndpoint, getInstallationToken, fetchFn })` receives everything through dependencies, and this base's default value returns `{ ok: false, code: 'not_configured' }` without network. After merging PR #22, a small task wires the defaults (obligation in `PROGRESS.md`). **Reason**: there is no deployed proxy (prefill also ends in `not_configured`) and duplicating token/config would clash with PR #22.
- **D12 — Transparency**: if at least one slot shows LLM text, the screen shows a note `evaluation.explanations.llmNote` ("Explanations written by AI from the Engine's conclusions; the conclusions do not change."). While the call is in progress the templates are shown (no spinner or blocking).

## Non-Goals

- Wiring the real URL, token and `platformFetch` (after PR #22); deploying the proxy or its adapter; distributed rate limiting.
- Explaining the Dilemma/Option class, the profile or the reasons; sealing the explanations in the Decision (`commit-canica-decision`).
- Crisis detection in the explanation (`crisis-signal-interruption`); automatic retries; streaming.
- Changes in `src/engine/`, `ENGINE_VERSION`, `client.ts`, `proxy/handler.ts`; new dependencies.

## Job Story

When I see the Evaluation of my Dilemma,
I want each Warning and Signal explained with my Options and my situation,
so I understand why it matters without anyone changing the Engine's conclusion or giving me invented figures.

## Acceptance Scenarios

1. **Valid recorded response (ES and EN)**: Given an `evaluated` Dilemma with a concave Warning on `o1` and Signals on `o1`/`o2`, and a double gateway that returns the recorded response. When `/evaluation/<id>` is opened. Then each returned slot shows the LLM text instead of the template, those not returned show the template, `llmNote` appears and the gateway was called **once** with `language`, text, Options `o1..` and `items` derived from the view (no SQLite ids).
2. **Budget**: refocusing the screen, restarting the service (new instance) or reopening it does not call again; the explanations come from `evaluation_explanation`. Correcting and reconfirming Facts → one new call.
3. **Fallback**: with the gateway returning each error code, or throwing, the screen shows exactly the `evaluation-screen` template texts and no `llmNote`; with `timeout`/`server_error`/`invalid_response` there is no second call on reopening; with `network`/`not_configured` there is a retry on reopening. This base's default gateway does not use `fetch` (the `evaluation-screen` test still checks `fetch` has no calls).
4. **The LLM does not alter class, profile or Warnings**: responses with an extra key (`class: 'canica'`, `warnings: []`, `confidence`), a non-requested `id` (`warning:o2` without an Engine Warning), a duplicate `id`, text with a digit or `%` → response discarded and templates. With a valid response, the chip tree (class, profile, Warnings, Signals, `POR DUDA`/`BY DOUBT`) and the `testID`s are identical to those of the render without LLM, and `buildEvaluationView` receives nothing from the LLM.
5. **Language and changed view**: `ready` row in `es` and app in `en` → templates without calling; row with firm `signal:o1:lindy` and current view by doubt → that slot with the template.
6. **Proxy**: valid recorded fixture → 200 `{ result }`; off-schema (no `tool_use`, `max_tokens`, unknown `id`, digits, extra key) → 502 `invalid_upstream_response`; invalid request → 400/401/405/413; rate limit → 429; no key → 500 without upstream; each request emits a `ProxyLogEvent` `event: 'explanation'` without text, Options, token, IP or response.
7. **Deletion**: after `deleteAllData`, `evaluation_explanation` exists and is empty.

## Repository Research

### Files Inspected

`AGENTS.md`, `PROGRESS.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md` (`src/llm`, `src/intake`, `proxy/`), `docs/domain-model.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md`, `DESIGN.md` (Do: "explain each Signal in plain language"), `docs/specs/llm-proxy-extraction.md`, `docs/specs/evaluation-screen.md`, `src/llm/{index,client}.ts`, `src/llm/extraction/{contract,validate}.ts`, `src/llm/__tests__/llm-boundaries.test.ts`, `proxy/{handler,anthropic,config,logger}.ts`, `proxy/README.md`, `src/intake/evaluation.ts`, `src/intake/components/EvaluationScreen.tsx`, `app/evaluation/[id].tsx`, `src/__tests__/evaluation-screen.test.tsx` (header), `src/db/{index,migrations,dilemmaRepository}.ts`, `src/db/__tests__/migrations.test.ts` (asserts `LATEST` = 2), `src/privacy/__tests__/deleteAllData.test.ts`, `src/i18n/locales/es.ts` (`evaluation` block). Diff of `origin/feature/llm-facts-prefill` (PR #22) only to measure overlaps: `src/llm/{gateway,config,installationToken}.ts`, changes in `client.ts`, `contract.ts`, `proxy/handler.ts`, `CONSTRAINTS.md`, `ARCHITECTURE.md`.

### Existing Patterns To Follow

- Shared hand-written contract + validator (`src/llm/extraction/`), fixtures shaped like the Messages API and `proxy/testing/fakes.ts`.
- Injectable gateway with `get*/set*` (`src/notifications`, and `gateway.ts` from PR #22).
- React-free service with `db` + `Clock` and errors with a code (`src/intake/*.ts`); one repository per table in `src/db/`.
- Flows with `renderRouter` and spied `fetch` (`src/__tests__/evaluation-screen.test.tsx`).

### Current Gaps

There is no endpoint/token in the app (PR #22), nor a deployed proxy: on device only templates will be seen. The boundaries guard only knows `src/llm/extraction/` as a contract importable by `proxy/`.

## Technical Approach

1. **Contract** `src/llm/explanation/`: types, `EXPLANATION_LIMITS` (text 2000, Option 200, 6 Options, 30 items, explanation 600), `explanationItemId(kind, option, code)`, `parseExplanationRequest`, `parseExplanationResult(input, request)` (D2–D3, D7).
2. **Proxy**: `explanationToolSchema.ts`, `explanationPrompt.ts`, `upstream.ts`, `explanationHandler.ts`; `anthropic.ts` (`toolName`, generic `buildAnthropicBody` or `buildExplanationBody`), `config.ts` (`explanationModel`), `logger.ts` (`event`), `testing/fakes.ts` if needed, fixtures `proxy/__tests__/fixtures/explanation-*.json`.
3. **App LLM**: `explanationClient.ts`, `explanationGateway.ts`, exports in `src/llm/index.ts` (add lines at the end to minimize the conflict with PR #22).
4. **DB**: `V3` in `migrations.ts`, `src/db/explanationRepository.ts` (`get(dilemmaId)`, `markRequested(dilemmaId, factsConfirmedAt, language, engineVersion)` = upsert, `markReady(dilemmaId, factsConfirmedAt, json)`, `markFailed`, `clear(dilemmaId)`; the `UPDATE`s carry `facts_confirmed_at = ?` in the `WHERE`), export in `src/db/index.ts`.
5. **Service** `src/intake/explanations.ts`: `buildExplanationRequest(loaded, language)` (pure: `{ request, keyToOptionId }`), `mergeExplanations(view, stored, language)` → `ReadonlyMap<itemId, string>` filtered by current `id`+`code`+`byDoubt` (pure), `loadExplanations(db, clock, loaded, language, explain = getExplainEvaluation())` with D4 and an in-memory deduplicator. Never throws or logs; on a database error it returns an empty map.
6. **UI** `EvaluationScreen`: after `loadEvaluation`, calls `loadExplanations` (without blocking the render); in Warnings and Signals `explanations.get(id) ?? template`; `llmNote` under the intro if the map is not empty. The LLM text does not go through i18n (it is content, like the Dilemma's).

## Expected File Changes

- New: `src/llm/explanation/{contract,validate}.ts`, `src/llm/{explanationClient,explanationGateway}.ts`, `src/db/explanationRepository.ts`, `src/intake/explanations.ts`, `proxy/{explanationHandler,explanationPrompt,explanationToolSchema,upstream}.ts`, tests `src/llm/__tests__/{explanation-validate,explanation-client,explanation-gateway}.test.ts`, `src/intake/__tests__/explanations.test.ts`, `src/__tests__/evaluation-explanations.test.tsx`, `proxy/__tests__/{explanation-handler,explanation-prompt}.test.ts`, fixtures `proxy/__tests__/fixtures/explanation-*.json`.
- Modified: `src/db/{migrations,index}.ts`, `src/db/__tests__/migrations.test.ts` (`LATEST` 3 and table), `src/llm/index.ts`, `src/llm/__tests__/llm-boundaries.test.ts` (the `explanation/` contract only imports from itself; `proxy/` may import `src/llm/explanation/`), `proxy/{anthropic,config,logger}.ts`, `proxy/__tests__/privacy.test.ts` (explanation cases), `src/intake/index.ts`, `src/intake/components/EvaluationScreen.tsx`, `src/i18n/locales/{es,en}.ts`, `src/privacy/__tests__/deleteAllData.test.ts`.
- Not touched: `src/engine/`, `src/llm/client.ts`, `proxy/handler.ts`, `app/`.

## Visual Design Impact

No new components. The LLM text occupies the same `Text` (`styles.body`) as the template; `llmNote` uses `styles.note` (`onSurfaceVariant`). No new color; coral only where it already was (Warnings). Complies with `DESIGN.md` ("explain each Signal in plain language with Taleb's term as the label": the chip is still the term).

## i18n Impact

New key `evaluation.explanations.llmNote` in `es.ts` and `en.ts` (ES: "Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian." EN: "Explanations written by AI from the Heuristic Engine's conclusions; the conclusions do not change."). The existing templates do not change (they are the fallback). The ES/EN prompts live in `proxy/`, not in the catalogs.

## Durable Documentation Impact

- `ARCHITECTURE.md` — update: status (schema v3, LLM explanations), layers (`src/llm/explanation/`, gateway, `proxy/explanationHandler`), inventory (`evaluation_explanation` in `antifragile.db`, covered by `wipeDatabase`).
- `CONSTRAINTS.md` — update: extend the content-egress exception to `requestExplanations` (only `https://`, only via `getExplainEvaluation()`); the Evaluation templates rule allows replacing **only** the body of Warnings/Signals with validated LLM text; new rules: closed explanation contract (requested ids, no extra keys, no digits or `%`), ≤ 1 explanation call per `facts_confirmed_at` recorded before calling; clarify that `evaluation_explanation` is a text cache and does not persist the Evaluation. Proxy: the logs/persistence and schema rules already apply to `explanationHandler` (name it).
- `AGENTS.md` — not needed (product rules do not change).
- `docs/architecture/modules.md` — update: `src/llm` (explanation), `src/intake/explanations.ts`, `EvaluationScreen`, `src/db` (v3), `proxy/`.
- `docs/domain-model.md` — update: written explanations = cache per confirmation, one call, template fallback.
- `docs/technical-discovery.md` — update: writing model decided (D9) and flow step 4.
- `proxy/README.md` — update: explanation endpoint, `ANTHROPIC_EXPLANATION_MODEL`, errors, logs.
- `docs/risks-and-open-questions.md` — already updated by the planner (decisions and risks); the implementer adjusts it if something changes.
- `PROGRESS.md` — obligation: wire the gateway after PR #22.

## Product Rules Impact

- **Deterministic Engine; the LLM only writes** — applies: the LLM receives the conclusions and returns text for closed slots; it does not touch `src/engine/` nor `buildEvaluationView` (scenario 4, N2, N7, N9).
- **Ventana gate** — does not apply (there is no commitment).
- **Sealed Reasoning** — does not apply (nothing is sealed; `evaluation_explanation` has no sealing triggers and its cascade deletion only happens if the Dilemma is deleted, which the trigger already prevents in `committed`).
- **No invented probabilities** — applies: schema without numbers, text without digits or `%` (D3, N3).
- **Content off the device** — applies: the text and the Options leave only through `requestExplanations` via `https://` to the proxy; the proxy does not log bodies or responses (N6, N8); the cache lives in `antifragile.db`.
- **Crisis** — does not apply here (`crisis-signal-interruption`); risk: an explanation is requested for a text with a crisis signal (already evaluated without LLM today).
- **i18n** — applies: `llmNote` ES/EN; the LLM text is content and does not go through `t()`; the prompt is chosen by language.

`CONSTRAINTS.md` rules touched: content egress (client exception), fetch/ANTHROPIC in the app (guard), proxy logs, schema without numerics/extra keys, Evaluation templates without `%`, do not persist the Evaluation, new store covered by `deleteAllData`, new migrations (do not edit v1/v2), `?` parameters, no SQLite time, `Clock`, i18n, colors from `@/theme`, `await` on `renderRouter`.

## Implementation Plan

Contract → proxy → client/gateway → migration and repository → service → UI → docs. Each step with its tests before moving on.

## Implementation Tasks

1. `src/llm/explanation/` + `explanation-validate.test.ts` (scenario 4 and D7, code equality with `SIGNAL_CODES`).
2. `proxy/` (tool schema, prompt, upstream, handler; `anthropic`/`config`/`logger`) + fixtures + `explanation-handler.test.ts`, `explanation-prompt.test.ts`, cases in `privacy.test.ts`; adjust `llm-boundaries.test.ts`.
3. `explanationClient.ts` + `explanationGateway.ts` + tests (https, codes, never throws, default `not_configured` without `fetchFn`).
4. `V3` + `explanationRepository.ts` + `migrations.test.ts` (v3, CHECK on `state`/`language`/`json`, cascade).
5. `src/intake/explanations.ts` + `explanations.test.ts` (full D4 with a fixed clock and double gateway; D6; never throws).
6. `EvaluationScreen` + i18n + `src/__tests__/evaluation-explanations.test.tsx` (scenarios 1–5, ES and EN, `setExplainEvaluation` in `beforeEach` and restore in `afterEach`).
7. `deleteAllData.test.ts` (scenario 7). Docs from the previous section.

## Verification Plan

- `npx jest src/llm proxy/__tests__ src/intake src/db src/privacy src/__tests__/evaluation-screen.test.tsx src/__tests__/evaluation-explanations.test.tsx`
- `./init.sh` (typecheck, lint, all tests; `fetch` without calls in the existing flows).
- Guards: `no-hardcoded-ui-strings`, `no-hardcoded-colors`, `catalogs`, `purity`, `no-db-time-defaults`, `llm-boundaries`, `proxy/__tests__/privacy`.
- `grep -rn "console\." src/intake/explanations.ts src/llm/explanation*` with no results; `grep -rnE "ANTHROPIC_|x-api-key" app src` with no results.
- Android emulator (Expo Go, ES and EN, also in airplane mode): open an existing Evaluation → same templates as before, no `llmNote`, no errors. Screenshots `docs/evidence/llm-explanations/{es,en}-01-fallback.png`. The LLM text cannot be seen on device until the gateway is wired and the proxy deployed: the coverage of the LLM path is the `renderRouter` test with recorded responses (justified by D11).

### Negative Checks

Apply, watch the indicated test fail and revert (identical tree):

- N1 `mergeExplanations` ignores `byDoubt` → scenario 5 fails (`explanations.test.ts`).
- N2 `parseExplanationResult` accepts extra keys → the `class: 'canica'` case fails (validate + flow).
- N3 remove the digits/`%` check → the "70%" case fails.
- N4 `loadExplanations` does not query the previous row → "does not call again" fails (scenario 2).
- N5 on a gateway error, do not apply the template (empty text) → the flow fallback fails.
- N6 the explanation handler logs `req.body` in the `ProxyLogEvent` → `privacy.test.ts` fails.
- N7 accept a non-requested `id` → `warning:o2` fails.
- N8 `requestExplanations` accepts `http://` → the client test fails.
- N9 show the LLM text in the Signal chip → "identical chips" fails (scenario 4).
- N10 mark `failed` also on `network` → "retries with `network`" fails.

## Evidence To Capture

Output of `./init.sh` (suites/tests), focused jest, result of N1–N10, ES/EN screenshots in `docs/evidence/llm-explanations/`, and `docs/evidence/llm-explanations/evidence.md` on acceptance.

## Validator Checklist

- [ ] Scenarios 1–7 covered by tests that use doubles/fixtures; no test uses network, a real key or `.env`.
- [ ] Chips, class, profile and Warnings identical with and without LLM; `src/engine/` and `ENGINE_VERSION` unchanged.
- [ ] ≤ 1 call per `facts_confirmed_at`, recorded before calling; retry only on errors without consumption.
- [ ] No figure or `%` can reach the UI from the LLM.
- [ ] Proxy without content logs; `client.ts` and `proxy/handler.ts` intact.
- [ ] `evaluation_explanation` in v3, documented in the inventory and empty after `deleteAllData`.
- [ ] "Durable Documentation Impact" docs updated; wiring obligation in `PROGRESS.md`.
- [ ] Negatives re-run (at least N2, N4, N6, N9).

## Risks

- **Overlap with PR #22** (`src/llm/index.ts`, `es.ts`/`en.ts`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, `risks-and-open-questions.md`, `PROGRESS.md`, `feature_list.json`; `INSTALLATION_TOKEN_PATTERN` is imported from `./handler`, which PR #22 keeps as a re-export). After the merge: wire `createExplainEvaluation` with `getExtractionEndpoint`/explanation URL, `getOrCreateInstallationToken` and `platformFetch`, and consolidate `proxy/handler.ts` and `client.ts` with `upstream.ts`/the new client.
- **Parallel v3 migration**: if another branch (e.g. `commit-canica-decision`) also adds v3, the second one to merge renumbers its own (migrations must be contiguous).
- Real writing quality unmeasured (hand-made fixtures); the LLM could semantically contradict the conclusion in prose: mitigated by the prompt, deterministic chips and the transparency note, not by validation.
- Orphan `requested` row after a close: templates for that confirmation (conservative).

## Implementation notes (implementer, 2026-12-09)

- **Atomic reservation** (reinforcement of D4, without changing behavior): `markRequested` is an upsert that only replaces the row of **another** confirmation (`ON CONFLICT … DO UPDATE … WHERE facts_confirmed_at <> excluded.facts_confirmed_at`) and returns whether it reserved; if it does not reserve, no call is made. That is why **N4** as written (removing only the previous-row query in `loadExplanations`) does **not** make any test fail: the second guard still prevents the call. The negative is run as **N4+N4b** (remove the query and the reservation condition), which does make "does not call again" and the rest of the budget fail; N4b alone makes the repository test fail.
- **Throwing gateway**: treated as an error that may have consumed the call (`failed`, no retry), as the conservative option for the budget (the spec only asked for templates).
- The repository's `UPDATE`/`DELETE` also carry `state = 'requested'` in the `WHERE` (a `ready` row is not overwritten).
- The cache is **revalidated on read** (`parseExplanationItem` + `parseExplanationResult`): a tampered row with figures or broken JSON does not reach the UI.
- Existing tests with the schema version pinned (`persistence`, `startup-database`, `dilemma-draft`, `migrations`) go from v2 to v3; `proxy/__tests__/contract.test.ts` also covers the new `explanation-*.json` fixtures (its "every fixture is covered" guard remains intact).

## Integration note with `llm-facts-prefill` (implementer, 2026-12-09)

After merging PR #22 into `main` and `main` into this branch, the D11 obligation is closed:

- **Wiring**: the default gateway `getExplainEvaluation()` is now the real one, created on module load with the same pattern as `getExtractDilemma()` (#22 does not register anything in `app/_layout.tsx`; its real gateway is the module's default value). `createExplainEvaluation({ getEndpoint?, generateToken?, fetchFn?, timeoutMs? })` composes `getExplanationEndpoint`, `getOrCreateInstallationToken` (token shared with extraction) and `platformFetch`, and calls `requestExplanations`. `notConfiguredExplainEvaluation` remains only as a double.
- **URL**: neither the spec nor `proxy/README.md` sets a rule to derive the explanation URL from the extraction one ("each endpoint is exposed with its own route in the adapter"), so it is read from its own key `app.json` → `expo.extra.explanationEndpoint` (`getExplanationEndpoint` in `src/llm/config.ts`, same reader as `getExtractionEndpoint`). Reason: not inventing a route convention before the adapter exists; with the proxy deployed both keys are set.
- **Errors**: like `createExtractDilemma`, no URL → `not_configured` without generating a token or calling `fetch`; token failure → `token_unavailable` (new code of `ExplainEvaluationErrorCode`). `token_unavailable` is added to `NO_CALL_ERROR_CODES`: it guarantees the LLM did not run, so it releases the reservation (D4 intact: there is still at most one call per confirmation).
- **Not consolidated**: `proxy/handler.ts`/`proxy/upstream.ts` and `src/llm/client.ts`/`src/llm/explanationClient.ts` are still duplicated; unifying them requires touching the accepted extraction code and remains as a maintenance item in `PROGRESS.md`.
- Migrations: `main` was still at v2, so v3 (`evaluation_explanation`) is kept without renumbering.
