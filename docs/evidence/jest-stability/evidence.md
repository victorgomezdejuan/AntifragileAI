# jest-stability — evidence

Session 067 (2026-12-22). Spec: `docs/specs/jest-stability.md`.

## Verification

- "A worker process has failed to exit gracefully" diagnosed with --detectOpenHandles and fixed
- evaluation-screen.test.tsx no longer exceeds the timeout on a cold transform cache
- Five consecutive cold-cache runs of npm test green
- ./init.sh passes

## Evidence

- 2026-12-22 (implementer), i7-13800H, 20 logical CPUs, Node 22, Windows 11. Runs of the final code; the md5 of the Jest config, setup, guard, helper and 40 suites was the same before and after the cold runs. No verification run was discarded.
- Before the fix (empty helper stub, no maxWorkers): the guard fails 3 tests (40 suites without the preload listed; PRELOADED_ROUTES empty against 22 routes; maxWorkers undefined). The retryTimes guard had nothing to catch.
- V1: npx jest --ci --detectOpenHandles (one process, warm cache): exit 0, 141 suites / 2890 tests, 264.4 s, no open handle reported, ended by itself. The past worker-exit warning did not occur in any run.
- V1 diagnosis. Proven (planner measurements in the spec): the first renderRouter of a file loaded and transformed the whole route tree inside its first test, multiplied by worker contention; a blocked Jest parent prints the worker-exit warning although the workers exit cleanly. Not proven: which cause produced the past warnings (H1 loaded machine, H2 intermittent leak). The fix reduces the load H1 depends on; the risk stays open in PROGRESS.md.
- V2 + V3: five consecutive npm test -- --cacheDirectory <new empty dir>, all exit 0, 141/141 suites, 2890/2890 tests, 0 skipped, no worker-exit warning. Jest time / evaluation-screen first test / slowest default-timeout test: 106.6 s / 1.66 s / 3.49 s; 126.3 s / 1.75 s / 3.33 s; 114.5 s / 1.37 s / 3.33 s; 113.9 s / 1.43 s / 3.60 s; 112.8 s / 1.53 s / 3.20 s.
- Scenario 2: two cold runs started together, both exit 0, 141/141 suites, 2890/2890 tests, no warning: 216.3 s / 1.91 s / 6.31 s and 216.9 s / 2.07 s / 6.87 s (limit 15 s; before the fix the planner measured 17.8 s and 18.2 s in evaluation-screen).
- Negative checks, applied and reverted (tree hash identical): N1 import removed from evaluation-screen -> guard fails and names it; N2 new flow file without the import -> named; N3 empty helper -> route coverage guard fails; N4 testTimeout 60000, then no maxWorkers -> limits guard fails each time; N5 jest.retryTimes(1) in a suite -> named (1 failed / 9 passed in each). N6 uncleared real setInterval with --maxWorkers=2 -> the worker-exit warning appears.
- V4: ./init.sh exit 0, 141 suites / 2890 tests, Jest 55.1 s, no warning.
- evaluation-explanations-wiring passes with the import alone; its mock did not need changes. Beyond the spec, the limits guard also rejects forceExit in the Jest config.
- Pending: CI gate job after the PR is opened (green, no warning, Jest time against 109-161 s; above 240 s, decide on D2). Device smoke not needed: no code that runs in the app changes.
- 2026-12-22 validator (independiente): accept. Own runs on the current tree: one cold run exit 0 (141 suites / 2890 tests, Jest 119.0 s, evaluation-screen first test 1.40 s, slowest default-timeout test 3.51 s), ./init.sh exit 0 (Jest 50.9 s), --detectOpenHandles exit 0 with no open handle, negatives 1-6 as expected and reverted (N3 with a variant: one route skipped); the implementer's five-run series and simultaneous pair were checked from their raw outputs, not repeated. V1 caveat: diagnosis limited to a clean --detectOpenHandles and a reproduced mechanism; the cause of the past warnings is unproven, so the fix is a mitigation, not a demonstrated fix. Low findings: L1 (CONSTRAINTS.md overstated the guard) wording fixed on acceptance; L2 (the guard checks the route list, not that the helper requires each route) left as is; L3 CI time pending until the PR runs.
