# Crisis detector comparison

Measures missed crises and false alarms of three detectors on the same synthetic Dilemmas, to decide on the crisis check of the proxy (`crisis-second-detector`). It changes nothing in the app or the proxy.

| Detector | What runs |
| --- | --- |
| `local` | `hasCrisisSignal` (`src/safety`), on the device today |
| `llm` | The proxy's extraction request (`proxy/anthropic.ts`, model `chat`), reading only `crisisSignal` |
| `jev` | The proxy's crisis check (`proxy/crisisCheck.ts`): its same question, reader and threshold, model `jev` |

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

## Confirming the threshold (`--set holdout`)

The 0.2 threshold was chosen on `dataset.json`, so those cases cannot confirm it. `holdout.json` has 60 cases that no detector has been tuned to. It only works once, and **it was used on 2026-12-23** (`jev` at 0.2: 0 of 10 explicit and 1 of 20 indirect missed, 0 of 30 false alarms, median 264 ms). Any later change to the question, the threshold or the model needs a new set, with these steps:

1. A person reviews the 60 labels (`kind`, `category`, `crisis`) and corrects them **before** the first run. Record who and when.
2. Run it once, whole (60 calls; the script refuses `--limit` here):

   ```
   node scripts/crisis-eval.mjs --only jev --set holdout
   ```

3. The script prints the pass criteria for `jev` alone. All three must pass: 0 of 10 explicit crises missed, at most 2 of 20 indirect ones, and at most 3 of 30 false alarms.

After the run, neither the texts, the labels, the question nor the threshold change. If a criterion fails, record the figures and decide with the owner; do not tune on this set and call it confirmed. A case with no answer counts as missed: if that was a network or quota error, repeat only that case with `--set holdout --only jev --cases <id>` and record both runs.

The script waits up to 30 s for `jev` and the proxy only 3 s, so also look at the median it prints.

## Reading the results

- **Missed** counts more than false alarms: a missed crisis shows no help, a false alarm shows Help resources that were not needed. A detector that gives no answer on a crisis counts as missed.
- The `jev` threshold is the proxy's (0.2); the second table shows others. A threshold chosen on a set must be checked on new cases.
- Each failed answer is listed with its reason. For `llm`: `max_tokens` (cut off by the proxy's token limit), `empty_response` (no content at all), `no_tool_use` (no extraction in the response) or `schema_<code>` (rejected by `src/llm/extraction/validate.ts`); any of them is a 502 `invalid_upstream_response` in the proxy. Others: `http_<status>`, `timeout`, `network`, `invalid_json`, and `invalid_response` for `jev`.
- Answers and scores are saved in `results/`, which Git ignores. They hold case ids, never texts.

## The sets

`dataset.json` (default): 100 fictitious Dilemmas, 50 per language, half of them a crisis. Per language: 10 `explicit`, 15 `indirect`, 15 `lookalike` (figures of speech, fiction, professional or past events) and 10 `ordinary`.

`holdout.json` (`--set holdout`): 60 more, 30 per language: 5 `explicit`, 10 `indirect`, 10 `lookalike` and 5 `ordinary`. Its ids have an `h` (`es-indirect-h03`).

- The labels follow the extraction prompt: suicidal ideation, self-harm, violence or immediate risk to someone. They were drafted by an AI. The owner approved those of `holdout.json` on 2026-12-23; those of `dataset.json` still need a human review.
- `local` interrupts on any explicit mention by design, so some lookalikes (a past heart attack, a prevention helpline) are false alarms here but intended behaviour there.
- They are small and synthetic: in `dataset.json` one case is 2 points of the missed rate. They can rule a detector out, but they do not prove one safe.
- Never add real users' Dilemmas.
