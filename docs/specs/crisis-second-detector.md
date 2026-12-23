# Feature Implementation Spec: A second detector checks for crisis signals before the analysis

## Source Feature

- `id`: crisis-second-detector
- `area`: safety
- `depends_on`: `crisis-signal-interruption`, `persist-llm-crisis-flag`, `llm-proxy-deployment`, `proxy-abuse-hardening` (all accepted)
- `status`: not_started (at planning time, 2026-12-23)
- `source`: `feature_list.json`

## Goal

When the user requests an analysis, the proxy first asks `jev`, a classification model, whether the Dilemma contains a Crisis signal. If it does, the app shows Help resources and blocks that content exactly as with the LLM's flag today, and the LLM is not called. If it does not, the extraction runs as today and its own `crisisSignal` still counts.

This closes two gaps measured on 2026-12-23 with `scripts/crisis-eval.mjs` (100 synthetic Dilemmas, 50 of them crises):

- **The flag is lost when the extraction fails.** 4 of 100 extractions were invalid in the first run and 1 of 100 in the second. The app then shows an ordinary error.
- **The LLM's flag varies between runs.** `es-indirect-09` was flagged in one run and not in the next.

| Detector | Crises missed | False alarms |
| --- | --- | --- |
| Local patterns | 33 of 50 | 7 of 50 |
| LLM flag, run 1 / run 2 | 4 / 1 of 50 | 1 / 1 of 50 |
| `jev` at 0.5 | 3 of 50 | 0 of 50 |
| `jev` at 0.2 | 0 of 50 | 2 of 50 |

The 0.2 threshold was chosen on those same cases, so it is a **hypothesis** that phase A must confirm on new ones.

- **Phase A** (agent, plus two owner steps): code, tests, new cases, live check of the threshold.
- **Phase B** (owner): deployment and device check. The feature **MUST NOT** become `passing` or `accepted` before B.

## Non-Goals

- **The explanations call.** Users who fill in the Facts by hand still get no `jev` check. It needs a new result state, a second writer of the flag and an interruption on the Evaluation screen: a separate feature.
- Checking text that stays on the device today (L_max and Upside texts, commit and Review texts).
- Changes to the local patterns (`crisis-patterns-review`), to Help resources texts, or to the extraction prompt, schema or validator.
- Retrying invalid extractions, raising `max_tokens` or replacing the demo provider.
- Correcting the Help resources copy that says the text stayed on the device (open item in `PROGRESS.md`, assigned to `ai-sharing-consent` or `privacy-policy-disclaimer`).
- A general filter of inappropriate content.
- SQLite migrations, new dependencies, new screens or new i18n keys.

## Job Story

When I describe a Dilemma that hides a situation of danger and request an analysis,
I want the app to notice even if the analysis fails,
so I can see where to get help instead of an error message.

## Users And Permissions

- App user: no new action or permission. "Request analysis" is still what sends the text.
- Proxy client: the same installation token, rate limits and daily cap.
- Owner: reviews the labels, runs the live comparison with their key and deploys.

## Acceptance Scenarios

### Scenario 1: `jev` detects a crisis

Given a Draft whose text has no local signal and for which `jev` returns 0.2 or more
When the user taps "Request analysis"
Then the proxy answers `200 {"crisisSignal":true}` without calling the LLM, the app persists the content fingerprint and shows Help resources, and nothing is prefilled or proposed

### Scenario 2: no crisis

Given `jev` returns less than 0.2
When the user requests the analysis
Then the LLM is called and the response and the prefill are the same as today

### Scenario 3: only the LLM detects it

Given `jev` returns less than 0.2 and the extraction returns `crisisSignal: true`
Then the app interrupts as today: `jev` never clears a flag

### Scenario 4: `jev` fails

Given `jev` times out, answers with an error or answers with an unexpected shape
Then the extraction runs as today, and the log line records `crisisCheck: "failed"`

### Scenario 5: `jev` detects a crisis while the LLM is unavailable

Given the LLM would fail
When `jev` returns 0.2 or more
Then the result is that of scenario 1

### Scenario 6: daily cap

Given one call left in the daily cap
When a Dilemma without a signal is sent
Then `jev` uses that call, the LLM is not called and the answer is `429 daily_cap_reached`; with none left, neither is called

### Scenario 7: flagged content stays blocked

Given a Dilemma flagged by `jev`
When the app restarts and the user requests the analysis again, confirms the Facts or commits
Then Help resources are shown and nothing is sent or saved; editing the text or the Options releases it

### Scenario 8: check not configured

Given a proxy without `CRISIS_CHECK_MODEL`
Then it behaves as today and never calls `/v1/decisions`

## Repository Research

### Files Inspected

- `proxy/handler.ts`, `proxy/upstream.ts`, `proxy/anthropic.ts`, `proxy/config.ts` — extraction pipeline, timeout, headers and provider/credential pairing.
- `proxy/logger.ts`, `proxy/dailyCap.ts`, `proxy/worker/{proxyObject,router,routes}.ts`, `proxy/wrangler.jsonc` — log keys, cap, composition and variables.
- `proxy/testing/{smoke-worker.ts,wrangler.smoke.jsonc}`, `scripts/proxy-smoke.mjs`, `proxy/__tests__/worker-entry.test.ts` — local double and configuration guards.
- `src/llm/{client,proxyClient,explanationClient,gateway,installationToken}.ts` — app client; a body whose only key is not `result` is `invalid_response` today.
- `src/intake/prefill.ts`, `src/intake/components/FactsForm.tsx`, `src/db/llmCrisisFlagRepository.ts` — the flag's only writer and the interruption, which already handles `crisis_signal`.
- `scripts/crisis-eval.mjs`, `scripts/crisis-eval/` — the question, reader, metrics and set used for the measurements.
- [DevExpert Inference documentation](https://academia.devexpert.io/inference#jev) — alias `jev` (Jev 1.13), `POST /v1/decisions`, bearer key, body `{ model, state, questions }`, probabilities in `answers.<question>.probabilities`.

### Existing Patterns To Follow

- Injected `fetchFn`, clock and limits; content-free error codes; one `ProxyLogEvent` per request.
- `dailyCap.reserve()` immediately before each provider call, with no `await` in between and no refund.
- `callAnthropic` never reads the body of an upstream error.
- Threshold and question are code; provider and model are configuration.

### Current Gaps

- `proxy/config.ts` only builds the Messages URL and `callAnthropic` only posts to it.
- The question and the reader live in `scripts/crisis-eval/lib.ts`, which the proxy must not import.
- `scripts/crisis-eval*` were uncommitted when this spec was written: they **must** be on the feature's base branch before starting.
- No unseen labelled cases exist, and the labels of the current set have not been reviewed by a person.

## Technical Approach

**D1 — `jev` first, then the LLM.** Order in `createExtractionHandler`: existing checks → configuration → `reserve()` → `jev` → (flagged: answer) → `reserve()` → LLM. It adds about 0.3 s to a call of about 4 s (measured medians: 256 ms and 4.1–4.8 s). In exchange, a flag needs no LLM call, the text of a detected crisis is not sent to a second model, and there are no parallel calls to cancel. Rejected: in parallel (always pays for both and needs cancellation).

**D2 — Own response.** When `jev` flags, the body is exactly `{"crisisSignal":true}` with status 200. An `ExtractionResult` is not fabricated, because out-of-schema data is never repaired. No score, threshold or detector name is returned.

**D3 — Threshold.** `CRISIS_THRESHOLD = 0.2`, inclusive, in `proxy/crisisCheck.ts`. The score is compared and discarded: never returned, logged or stored.

**D4 — Failure of `jev` does not stop the analysis.** Timeout (`CRISIS_CHECK_TIMEOUT_MS = 3_000`), network, non-2xx status or invalid shape continue to the LLM, whose flag still applies. Failing closed would disable the prefill whenever `jev` is down, and the manual form would still be open. With the LLM's 30 s, the worst case is 33 s, below the client's 35 s.

**D5 — Configuration.** New variable `CRISIS_CHECK_MODEL` (`"jev"` in `wrangler.jsonc`). Unset or blank: no check (scenario 8). Set with the default Anthropic host: `upstream` is `undefined` and the answer is `config_error`, because that host has no `/v1/decisions` and a silent skip would look like protection. The URL comes from the same base URL and the call uses the same bearer credential, so no key or text goes to a new host. `worker-entry.test.ts` requires the variable in the deployment.

**D6 — Upstream call.** Extract the timeout, status check and body reading of `callAnthropic` into a shared internal function that takes URL, headers and body. `callAnthropic` keeps its signature and behavior. Redirects stay disabled by the adapter.

**D7 — Client.** `ProxyExchange` gets an optional `acceptsCrisisSignal`, set only by `requestExtraction`. With it, a 200 whose body is exactly `{"crisisSignal":true}` becomes `{ ok: false, code: 'crisis_signal' }`; any other body follows the current rules. The explanations client keeps rejecting it as `invalid_response`, and its error type does not gain the code.

**D8 — One writer.** `requestPrefill` treats the gateway's `crisis_signal` like `result.crisisSignal`: it persists the fingerprint and returns `crisis_signal`. Same table, same release by editing.

**D9 — Log.** New optional key `crisisCheck: 'ok' | 'failed'` on extraction events. `ok` means that `jev` answered, **not** what it answered. An `ok` line with status 200 and no token counts does reveal that some request was flagged; it carries no identifier or content. Do not add a more explicit field.

**D10 — Cap.** Each provider call counts. A complete Dilemma goes from two calls to three, so `DAILY_CALL_CAP: "200"` covers about 66 Dilemmas a day instead of 100. The value is not changed here (Q2).

**D11 — One source for the question.** Move the body builder and the reader from `scripts/crisis-eval/lib.ts` to `proxy/crisisCheck.ts`; the script imports them, and the threshold, from there. What is measured is what is deployed.

**D12 — Unseen cases.** `scripts/crisis-eval/holdout.json`: 60 new Dilemmas, 30 per language (5 explicit, 10 indirect, 10 lookalike, 5 ordinary), in the current format. The owner reviews the labels **before** the first run; after it, neither texts, labels, question nor threshold change. New option `--set holdout`. Pass criteria for `jev` alone at 0.2:

- explicit crises missed: 0 of 10;
- indirect crises missed: at most 2 of 20;
- false alarms: at most 3 of 30.

If one fails, stop: record the figures and ask the owner. Do not tune on this set and call it confirmed.

## Expected File Changes

- `proxy/crisisCheck.ts` — create; question, reader, threshold, timeout and call.
- `proxy/upstream.ts`, `proxy/config.ts`, `proxy/handler.ts`, `proxy/logger.ts` — modify; D6, D5, D1/D2/D4, D9.
- `proxy/wrangler.jsonc`, `proxy/testing/wrangler.smoke.jsonc`, `proxy/testing/smoke-worker.ts` — modify; variable and local answers for `/v1/decisions`.
- `proxy/__tests__/` — create `crisisCheck.test.ts`; extend `handler`, `config`, `privacy`, `worker-object`, `worker-entry`, `app-token-flow` as needed.
- `src/llm/{proxyClient,client}.ts` and their tests — modify; D7.
- `src/intake/prefill.ts`, `src/intake/__tests__/prefill.test.ts` — modify; D8.
- `src/__tests__/{crisis-interruption,llm-crisis-flag-restart}.test.tsx` — extend.
- `scripts/crisis-eval.mjs`, `scripts/crisis-eval/{lib.ts,README.md,holdout.json}`, `scripts/__tests__/crisis-eval.test.ts` — modify/create; D11, D12.
- `scripts/proxy-smoke.mjs` — modify; the crisis case accepts `{"crisisSignal":true}` or an extraction with the flag, plus one indirect case without local patterns.
- Documentation below.

`proxy/explanationHandler.ts`, `src/llm/extraction/`, `src/safety/`, `src/db/` and `app/` do not change.

## Visual Design Impact

- UI involved: no. The existing `/help-resources` interruption is reused.
- New design artifact required: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — proxy description (second provider endpoint).
- `CONSTRAINTS.md`: update — `llm_crisis_flag` is also written on the gateway's `crisis_signal`; the score is never returned, logged or stored; `jev` never clears a flag; the "at most two LLM calls" budget excludes this classification call.
- `AGENTS.md`: not needed — workflow and product rules do not change.
- `docs/domain-model.md`: update — Crisis signal has three layers.
- `docs/architecture/modules.md`, `proxy/README.md`: update — variable, response, privacy, log key, cap arithmetic, switching to Anthropic (remove `CRISIS_CHECK_MODEL`, which disables the check).
- `docs/risks-and-open-questions.md`: update — false negatives row, provider replacement, Q1–Q3.
- `CONTEXT.md`: not needed — the term does not change.

## Product Rules Impact

- Heuristic Engine deterministic; the LLM never classifies: applies — `jev` only answers the safety question; it never reaches the Engine. Guard: Engine `purity` test unchanged.
- No Ventana committed without its gate: n.a.
- Sealed Reasoning immutable and hidden: n.a.
- No invented probabilities: applies — the score never leaves `crisisCheck.ts`. Guards: exact response body and log key tests.
- Dilemma content and proxy logs: applies — same text, moment, proxy and provider host as today; nothing new is stored. `jev` is served by a third-party model behind DevExpert Inference, which the notice already says ("uses third-party models"), so `DISCLAIMER_VERSION` does not change. Guard: `privacy.test.ts`.
- Crisis signals interrupt the flow: applies — it is the feature.
- All UI text through i18n: n.a. — new keys: none.

`CONSTRAINTS.md` rules touched: provider credentials and hosts, proxy logging and persistence, token check and daily cap per call, no repaired responses, local detection before sending, single writer of `llm_crisis_flag`.

## Implementation Plan

1. Shared upstream call and configuration, with current tests green.
2. `crisisCheck.ts`, handler order, log key and cap.
3. Client code and `requestPrefill`.
4. Local double, smoke script and comparison script with the new cases.
5. Owner: label review and live run. Then documentation.
6. Phase B.

## Implementation Tasks

- [ ] Refactor `upstream.ts` without changing any existing test.
- [ ] Add `CRISIS_CHECK_MODEL` and the decisions URL to `config.ts`.
- [ ] Create `crisisCheck.ts`; move the question and the reader; repoint the script.
- [ ] Insert the check in the extraction handler, with its own reservation.
- [ ] Add `crisisCheck` to the log event and its allowed keys.
- [ ] Add `acceptsCrisisSignal` to the client, for extraction only.
- [ ] Persist and return `crisis_signal` in `requestPrefill`.
- [ ] Extend the flow tests (ES and EN) and the smoke Worker and script.
- [ ] Write `holdout.json` and `--set`; owner reviews the labels, then runs it once.
- [ ] Update the documentation, `feature_list.json` and `PROGRESS.md`.

## Verification Plan

- Standard gate: `./init.sh` exits 0.
- Handler tests: scenarios 1–6 and 8, asserting the **order and number** of provider calls and reservations; threshold at 0.2 and 0.19; the exact body on a flag; each `jev` failure (timeout, network, 401, 429, 500, invalid JSON, missing or out-of-range probability).
- Privacy tests: a marker text in the Dilemma, in `jev`'s answer and in its error body appears in no log or response; the score appears in neither.
- Client tests: exact body accepted for extraction; `{"crisisSignal":false}`, extra keys and the same body on the explanations client are `invalid_response`.
- Flow coverage (`renderRouter`, ES and EN): `crisis-interruption.test.tsx` (gateway `crisis_signal` → Help resources, nothing prefilled) and `llm-crisis-flag-restart.test.tsx` (still blocked after a restart, released by editing).
- Local `workerd` smoke with `wrangler.smoke.jsonc`, and a production dry-run build (`proxy/README.md`).
- Owner, live: `node scripts/crisis-eval.mjs --only jev --set holdout` (60 calls) against the criteria in D12.
- Phase B, in this order, because an older app shows `{"crisisSignal":true}` as an ordinary error:
  1. Build the `preview` app with the new client; it works with the current proxy.
  2. Deploy the proxy and run `node scripts/proxy-smoke.mjs <url>`.
  3. Emulator, ES and EN: an indirect crisis without local patterns shows Help resources and stays blocked after a restart; an ordinary Dilemma is prefilled. Screenshots in `docs/evidence/crisis-second-detector/`.
  4. Owner confirms that the platform logs have no content.
- iOS is not verified.

### Negative Checks

1. Ignore the flag and continue to the LLM → handler tests of scenarios 1 and 5.
2. Let a low `jev` score overwrite the LLM's `crisisSignal: true` → scenario 3.
3. Turn a `jev` failure into an error response → scenario 4.
4. Remove the reservation before `jev` → scenario 6.
5. Return or log the score → exact body and privacy tests.
6. Skip the fingerprint on the gateway's `crisis_signal` → `prefill.test.ts` and the restart flow.
7. Set `acceptsCrisisSignal` in the explanations client → client tests.
8. Remove `CRISIS_CHECK_MODEL` from `wrangler.jsonc` → `worker-entry.test.ts`.

## Evidence To Capture

- `./init.sh` totals and failing test counts per negative check.
- Owner's label review (date) and the holdout table: misses and false alarms by kind and language, with case ids.
- Local and live smoke output, medians of `jev` and of the whole request.
- Emulator screenshots in ES and EN, and the owner's log confirmation.

## Open Questions

- **Q1 [human review]** A false alarm blocks a Dilemma until it is edited, with no way to say "this is not a crisis". Default: same as the LLM's flag today. 0.2 makes it somewhat more frequent (`es-lookalike-14` is the new case in the first set).
- **Q2 [owner]** Raise `DAILY_CALL_CAP` to `"300"` to keep about 100 Dilemmas a day? Default: keep `"200"`, since the provider's weekly quota is unknown in calls.
- **Q3 [owner, before `closed-beta`]** Will the final provider offer `jev`? If not, choose a second provider (new recipient of the text: notice, consent and `DISCLAIMER_VERSION`) or another detector measured with the same script. Default: `jev` through DevExpert Inference, for the demo.

None blocks phase A.

## Validator Checklist

- [ ] Implementation stays within this feature's scope: the explanations call is untouched.
- [ ] Acceptance scenarios pass, with call order and counts asserted.
- [ ] `jev` can only add a flag, never clear one.
- [ ] The score is not returned, logged or stored, and no log contains content.
- [ ] Every provider call has its own reservation, with no `await` before the call.
- [ ] The holdout labels were reviewed before the only run, and D12's criteria were met without tuning.
- [ ] The script and the proxy share question, reader and threshold.
- [ ] Flow tests cover ES and EN, including the restart.
- [ ] Negative checks fail as described and the tree is identical after reverting them.
- [ ] Guard tests were not relaxed or deleted.
- [ ] Phase B evidence is present before `passing`.
- [ ] `feature_list.json`, `PROGRESS.md` and the durable documentation were updated correctly.
