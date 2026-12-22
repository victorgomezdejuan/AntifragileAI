# Feature Implementation Spec: The test suite runs without worker or timeout flakiness

## Source Feature

- `id`: jest-stability
- `area`: verification
- `depends_on`: `bootstrap-expo-app` (accepted)
- `status`: not_started (at planning time, 2026-12-22)
- `source`: `feature_list.json`

Verification criteria (unchanged):

- V1: "A worker process has failed to exit gracefully" diagnosed with `--detectOpenHandles` and fixed
- V2: `evaluation-screen.test.tsx` no longer exceeds the timeout on a cold transform cache
- V3: five consecutive cold-cache runs of `npm test` green
- V4: `./init.sh` passes

## Goal

`npm test` gives the same result on a cold or a warm cache. No first test comes close to the 20 s `testTimeout`, and the output has no worker-exit warning. The fix removes the causes; it does not raise limits or hide messages.

## Non-Goals

- No change to production code (`app/`, `src/` outside tests and `testing/` helpers, `proxy/`), to dependencies or to `node_modules`.
- No rewrite, split, skip or removal of existing tests; no change to their assertions.
- No change to the steps of `init.sh` or `ci.yml`.
- No general speed-up work beyond D1 and D2.

## Job Story

When I run the gate locally or in CI,
I want a red result to always mean a real defect,
so I do not re-run the suite or ignore failures.

## Users And Permissions

- End user: no visible change. Developers and agents: a trustworthy `npm test`.

## Acceptance Scenarios

### Scenario 1: cold cache (V2, V3)

Given an empty, new Jest cache directory and no other Jest run on the machine
When `npm test` runs five times in a row, each time with another new directory
Then every run exits 0 with no timeout and no worker-exit warning.

### Scenario 2: loaded machine

Given two `npm test` runs started together, each on its own new cache directory
When both finish
Then both exit 0 and no test that uses the default timeout takes more than 15 s.

### Scenario 3: a new flow suite forgets the preload

Given a test file that calls `renderRouter` without importing the preload helper
When `npm test` runs
Then a guard test fails and names the file.

### Scenario 4: a real leak is still reported

Given a test that leaves a real interval running in a worker
When Jest ends its workers
Then the worker-exit warning still appears.

## Repository Research

### Files Inspected

- `package.json` — Jest config: preset `jest-expo`, `setupFiles`, `testTimeout: 20000`; no `maxWorkers`; `test` is `jest --ci`.
- `jest.setup.ts`, `src/db/testing/nodeSqliteDatabase.ts`, `src/db/index.ts` — global mocks, in-memory database.
- `src/__tests__/*.test.tsx` — 40 files, all of them call `renderRouter('./app', ...)`; no other file does. `full-cycle` (120 s) and `beta-anonymous-events` (90 s) set their own timeouts.
- `node_modules/expo-router/build/testing-library/` — `renderRouter` turns on fake timers and requires the routes during the render; `getMockContext` is exported.
- `node_modules/jest-worker/build/base/BaseWorkerPool.js`, `workers/processChild.js`, `node_modules/jest-runner/build/index.js` — the warning appears when the parent has not seen a worker's exit within 500 ms of asking for it.
- `.github/workflows/ci.yml`, `init.sh`, `scripts/__tests__/ci-workflow.test.ts` — both run plain `npm test`; the guard requires it.
- `docs/evidence/{ci-gate,llm-explanations,local-data-export}/evidence.md` — earlier flakes.

### Measurements (2026-12-22, i7-13800H, 20 logical CPUs, Node 22.23.1)

Each cold run used a new `--cacheDirectory`. The operating system's file cache was not controlled. "Slowest" excludes `full-cycle` and `beta-anonymous-events`, which have their own timeouts. All runs are 140 suites / 2880 tests, exit 0, without the warning.

| Run | Workers | Cache | Jest time | Slowest test |
| --- | --- | --- | --- | --- |
| Baseline ×2 | 19 (default) | cold | 174 s, 183 s | 9.4 s, 9.1 s |
| Baseline ×2 | 19 | warm | 67 s, 71 s | 6.4 s, 7.1 s |
| Two at once | 19 each | cold | 311 s each | 17.8 s, 18.2 s (`evaluation-screen`) |
| Cap only | 10 (`50%`) | cold | 105 s | 5.0 s |
| Cap only | 10 | warm | 56 s | 3.2 s |
| Cap only | 5 (`25%`) | cold | 97 s | 4.5 s |
| Cap only | 5 | warm | 54 s | 2.1 s |
| Cap + preload | 10 | cold | 119 s | 3.7 s |
| Cap + preload, two at once | 10 each | cold | 243 s each | 7.0 s, 6.5 s |

Two further cold runs (10 and 5 workers) overlapped by accident and are left out; both were green. The preload prototype was a setup file outside the repo and skipped `evaluation-explanations-wiring.test.tsx`.

First render alone in one process (temporary probe test, deleted):

| Case | Preload at module scope | First `renderRouter` | Second `renderRouter` |
| --- | --- | --- | --- |
| Cold, no preload | — | 5.9 s | 0.07 s |
| Warm, no preload | — | 2.3 s | 0.05 s |
| Cold, preload | 7.9 s | 0.7 s | 0.05 s |
| Warm, preload | 1.7 s | 0.4 s | 0.06 s |

Worker exit, from a probe loaded with `NODE_OPTIONS=--require` that logged each step:

- 140 test workers over 10 full runs of the current code (5, 10 and 19 workers): none held a timer, socket or database handle, only its two standard pipes. The parent saw each exit within 300 ms.
- `--detectOpenHandles` on the full suite (in-band, warm, 271 s): exit 0, no open handle reported.
- On cold runs with 10 or 19 workers, the parent sent a kill to the file-map (haste-map) workers 520–1000 ms after asking them to end, although each had exited by itself in about 5 ms. Jest does not print the warning for that pool.
- Blocking the parent for 900 ms after it asked two test workers to end printed the warning, with both workers exiting with code 0. Without the block there was no warning.

CI: the last five green runs took 109–161 s of Jest time with no warning. Each starts from a fresh checkout and `setup-node` only caches npm downloads, so CI is always cold. The runner's CPU count was not checked.

### Causes

- Timeouts, **proven mechanism**: the first `renderRouter` of each file loads and transforms the whole route tree inside the first test, so that work counts against its 20 s. Worker contention multiplies it. The 20 s failure itself was not reproduced; the closest was 18.2 s.
- Warning, **hypothesis H1**: the parent is too busy or the machine too loaded to notice clean exits within 500 ms. The mechanism is proven, but not that it caused the past warnings.
- Warning, **hypothesis H2**: some test leaks a handle intermittently. No evidence found; not excluded, because the warning did not occur naturally in any planning run.

### Current Gaps

- Nothing makes a new flow suite avoid the slow first test, or protects the Jest limits from being relaxed.

## Technical Approach

- **D1 — Load the routes before the first test.** New test-only helper `src/navigation/testing/preloadRoutes.ts`. On import it calls `getMockContext('./app')` from `expo-router/testing-library` and requires every key, and it exports the loaded keys as `PRELOADED_ROUTES`. Every file that calls `renderRouter` imports it. Module loading is outside `testTimeout`, and an import inside the test file keeps that file's hoisted `jest.mock` calls in effect. A global setup file is rejected: it would load the app in the 100 suites that do not need it and run before each file's mocks.
- **D2 — `"maxWorkers": "50%"` in the `jest` block of `package.json`.** It applies to `npm test`, `init.sh` and CI without touching their commands. Locally it was faster both cold and warm. `25%` was slightly faster still, but would leave a 4-CPU runner with one worker. CI may lose a worker: compare its time (see Verification Plan).
- **D3 — `testTimeout` stays at 20000.** Not allowed as a fix: longer timeouts (global or per test), `jest.retryTimes`, `--forceExit`, `bail`, filtering the warning, or patching Jest.
- **D4 — Definition of a cold cache.** `npm test -- --cacheDirectory <new empty directory>`. It is the same script, suites and limits; only the cache location changes. Do not use `--clearCache` (it empties the cache shared with other worktrees) or `--no-cache` (a different mode from the one the gate uses). Do not add a cold-run script to `package.json`.
- **D5 — Warning.** D1 and D2 reduce the load that H1 depends on. If the warning appears in any verification run, that run is not green: log each worker's handles and exit code with a `--require` probe like the planner's. A handle or timer means H2: fix the leaking test. A clean exit means H1: stop and report it instead of hiding the message.

## Expected File Changes

- `src/navigation/testing/preloadRoutes.ts` — create (D1).
- `src/__tests__/*.test.tsx` — modify the 40 files: one import line each.
- `package.json` — modify: `maxWorkers` only; the lockfile does not change.
- `scripts/__tests__/jest-stability.test.ts` — create: guards (below).
- `CONSTRAINTS.md`, `docs/architecture/modules.md`, `PROGRESS.md`, `feature_list.json` (own entry) — modify.

Guards in `jest-stability.test.ts`:

1. Every test file under `src/`, `scripts/` and `proxy/` that calls `renderRouter(` imports `@/navigation/testing/preloadRoutes`; failures list the files, and the scan must find at least one file.
2. `package.json` has `testTimeout` 20000 and `maxWorkers` `50%`, and the `test` script is exactly `jest --ci`.
3. No test or setup file uses `jest.retryTimes`.
4. `PRELOADED_ROUTES` matches the `.tsx` files under `app/`, read from disk.

The guard must not match its own source or comments that only mention the names.

## Visual Design Impact

- UI involved: no. Design source: not applicable. New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: not needed — no boundary changes and it already points to `modules.md` for the test configuration.
- `CONSTRAINTS.md`: update — files that call `renderRouter` MUST import the preload helper; flakiness MUST NOT be fixed by raising `testTimeout`, retrying, `--forceExit` or hiding the worker warning. Include the reason and the guard.
- `AGENTS.md`: not needed — the workflow and startup path do not change.
- `docs/architecture/modules.md`: update "Test configuration" (helper, worker cap, cold-run command) and the `src/navigation/` entry.
- `PROGRESS.md`: remove the two Jest open items only if V1–V4 pass; keep H1/H2 as a risk if the cause of the past warning stays unproven.

## Product Rules Impact

- Heuristic Engine deterministic; the LLM never classifies: n.a. — no Engine or LLM code changes.
- No Ventana without Pre-mortem, Containment Plan and bounded L_max: n.a.; its tests stay unchanged.
- Sealed Reasoning immutable and hidden: n.a.; its tests stay unchanged.
- No invented probabilities: n.a.
- Dilemma content never leaves the device: n.a. — the helper makes no network call and stores nothing.
- Crisis signals interrupt the flow: n.a.; its tests stay unchanged.
- All UI text through i18n: n.a. — new keys: none.

`CONSTRAINTS.md` rules touched:

- The gate (`npm run typecheck && npm run lint && npm test`) passes before `passing`.
- `ci.yml` and `init.sh` run the same gate: neither changes, and D2 reaches both through `package.json`.
- `init.sh` starts no long-running process: unchanged.
- No tests or helpers inside `app/`: the helper goes in `src/navigation/testing/`.
- `await` with `renderRouter` and `fireEvent.*`: existing calls stay as they are.
- `feature_list.json` stays consistent.

## Implementation Plan

1. Write the guard tests and see them fail.
2. Add the helper and the 40 imports; run the five suites named in `PROGRESS.md` and `evaluation-explanations-wiring`.
3. Add `maxWorkers`.
4. Run the verification plan and the negative checks.
5. Update the documentation and the evidence.

## Implementation Tasks

- [x] Create `scripts/__tests__/jest-stability.test.ts`; record the failures before the fix.
- [x] Create `preloadRoutes.ts` and import it in the 40 files.
- [x] Check `evaluation-explanations-wiring.test.tsx`: its `expo-constants` mock reads `mockExtra`, which may not be initialized yet when the preload runs during imports. If it fails, adapt the mock's setup in that file without changing assertions or exempting it from the guard.
- [x] Check that loading the routes with real timers (today `renderRouter` turns on fake ones first) leaves no handle: `--detectOpenHandles`.
- [x] Add `maxWorkers: "50%"`.
- [x] Run the verification plan and negative checks; record the evidence.
- [x] Update the documentation.

## Verification Plan

1. V1: `npx jest --ci --detectOpenHandles` on the final code: exit 0, no open handle, and the process ends by itself. This mode runs in one process, so V3 must also show no warning with workers.
2. V2 and V3: with no other Jest run on the machine, from Git Bash at the worktree root:

   ```bash
   set -o pipefail
   for i in 1 2 3 4 5; do
     d="$(cygpath -m "$(mktemp -d)")"
     npm test -- --cacheDirectory "$d/cache" --json --outputFile "$d/result.json" 2>&1 | tee "$d/out.txt" || { echo "run $i FAILED: $d"; break; }
     if grep -q "failed to exit gracefully" "$d/out.txt"; then echo "run $i WARNING: $d"; break; fi
     echo "run $i green: $d"
   done
   ```

   Use a new directory every time; the temporary directories can stay. Any failure or warning restarts the count at 1 after its cause is fixed; report every attempt, including failed ones. From each `result.json`, record the first-test duration in `evaluation-screen` and the slowest test that uses the default timeout.
3. Scenario 2: start two such runs together, each with its own directory.
4. V4: `./init.sh` exits 0.
5. CI, after the PR is opened: the `gate` job is green, without the warning. Compare its Jest time with 109–161 s; if it exceeds 240 s, report it for a decision on D2.
- Flow coverage: the 40 existing `renderRouter` suites are the coverage; no user flow changes, so no new one is needed.
- Device smoke: not needed, because no code that runs in the app changes. iOS is not verified.

### Negative Checks

Apply, run, see the failure, revert and confirm that the tree is identical:

1. Remove the preload import from `evaluation-screen.test.tsx` -> guard 1 fails and names it.
2. Add a new test file that calls `renderRouter` without the import -> guard 1 fails and names it.
3. Make the helper load nothing -> guard 4 fails.
4. Set `testTimeout` to 60000, then remove `maxWorkers` -> guard 2 fails each time.
5. Add `jest.retryTimes(1)` to a test file -> guard 3 fails.
6. Add a temporary test with an uncleared real `setInterval` and run it with another suite and `--maxWorkers=2` -> the worker-exit warning appears (Scenario 4).

`./init.sh` keeps running the non-blocking standard gate, with no new step, mode or long-running process.

## Evidence To Capture

- Guard failures before the fix and the count for each negative check.
- `--detectOpenHandles` result.
- For each of the five cold runs: exit code, suites/tests, Jest time, `evaluation-screen` first test, slowest default-timeout test, warning yes/no; also any discarded attempt.
- The same figures for the two simultaneous runs.
- `./init.sh` result; CI run link and Jest time once the PR exists.
- What stays unproven about the past warning (H1/H2).

## Validator Checklist

- [ ] Only the files in Expected File Changes were modified; no production code or dependency changed.
- [ ] The 40 suites changed only by the import (plus the mock setup in `evaluation-explanations-wiring`, if needed); suite and test counts did not drop.
- [ ] `testTimeout` is 20000 and there are no retries, forced exit, skipped tests or hidden warnings.
- [ ] V1–V4 were run on the final code; the five cold runs are consecutive and used new directories.
- [ ] At least one cold run was repeated independently.
- [ ] Negative checks fail as described and the tree is identical after reverting them.
- [ ] `ci-workflow.test.ts` and the other guards were not relaxed.
- [ ] The evidence separates proven causes from hypotheses.
- [ ] `CONSTRAINTS.md`, `modules.md`, `PROGRESS.md` and `feature_list.json` were updated correctly.
