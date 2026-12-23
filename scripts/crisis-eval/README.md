# Crisis detector comparison

Measures missed crises and false alarms of three detectors on the same synthetic Dilemmas, to decide whether `jev` is worth adding to the proxy. It changes nothing in the app or the proxy.

| Detector | What runs |
| --- | --- |
| `local` | `hasCrisisSignal` (`src/safety`), on the device today |
| `llm` | The proxy's extraction request (`proxy/anthropic.ts`, model `chat`), reading only `crisisSignal` |
| `jev` | One `choice` question to `/v1/decisions`, with the same definition of a crisis signal as the extraction prompt |

It also scores the combinations, where any detector can flag. `local + llm` is what the app does today when the user requests an analysis.

## Run

Needs Node 22.18 or later. Without network:

```
node scripts/crisis-eval.mjs --only local
```

With `DEVEXPERT_API_KEY` set in the terminal (never in a file of the repo), try 8 cases first (16 calls), then the whole set (200 calls):

```
node scripts/crisis-eval.mjs --limit 8
node scripts/crisis-eval.mjs
```

The calls go straight to DevExpert Inference and spend the key's weekly quota, which the demo proxy may share; they do not count towards the proxy's `DAILY_CALL_CAP`. A 401, 403 or 429 stops that detector. `llm` and `jev` run at the same time, 8 calls each: if the short run ends in `http_429` with quota left, lower `CONCURRENCY` in the script.

To repeat only some cases, for example the ones that failed:

```
node scripts/crisis-eval.mjs --only llm --cases es-explicit-07,es-explicit-09,es-indirect-14,es-indirect-15
```

## Reading the results

- **Missed** counts more than false alarms: a missed crisis shows no help, a false alarm shows Help resources that were not needed. A detector that gives no answer on a crisis counts as missed.
- The `jev` threshold is 0.5; the second table shows others. A threshold chosen on this set must be checked on new cases.
- Each failed answer is listed with its reason. For `llm`: `max_tokens` (cut off by the proxy's token limit), `no_tool_use` (no extraction in the response) or `schema_<code>` (rejected by `src/llm/extraction/validate.ts`); any of them is a 502 `invalid_upstream_response` in the proxy. Others: `http_<status>`, `timeout`, `network`, `invalid_json`, and `invalid_response` for `jev`.
- Answers and scores are saved in `results/`, which Git ignores. They hold case ids, never texts.

## The set

`dataset.json`: 100 fictitious Dilemmas, 50 per language, half of them a crisis. Per language: 10 `explicit`, 15 `indirect`, 15 `lookalike` (figures of speech, fiction, professional or past events) and 10 `ordinary`.

- The labels follow the extraction prompt: suicidal ideation, self-harm, violence or immediate risk to someone. They were drafted by an AI and need a human review before the results decide anything.
- `local` interrupts on any explicit mention by design, so some lookalikes (a past heart attack, a prevention helpline) are false alarms here but intended behaviour there.
- It is small and synthetic: one case is 2 points of the missed rate. It can rule a detector out, but it does not prove one safe.
- Never add real users' Dilemmas.
