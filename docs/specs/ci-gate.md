# Feature Implementation Spec: Every pull request runs the verification gate in CI

## Source Feature

- `id`: ci-gate
- `area`: verification
- `depends_on`: `bootstrap-expo-app` (accepted)
- `status`: not_started (at planning time, 2026-12-17)
- `source`: `feature_list.json`

## Goal

Add one GitHub Actions workflow that runs the same gate as `./init.sh` (`node scripts/check-feature-list.mjs`, `npm run typecheck`, `npm run lint`, `npm test`) on every pull request to `main` and on every push to `main`, on `ubuntu-latest`, with the Node version taken from `package.json` `engines.node`.

The workflow **regenerates the Expo Router typed routes before typecheck**, so a `router.push`/`href` to a route that does not exist fails the job. Motivation (session 042): `.expo/types/router.d.ts` is git-ignored; without it `tsc` accepts any route, and a stale local copy hid the route errors of PR #43. The same regeneration step is added to `./init.sh`, so local and CI gates stay identical and the stale-file problem disappears locally too.

## Non-Goals

- Making the check required on `main` (branch protection / ruleset): human repository setting (see Human Steps).
- EAS builds, `expo prebuild`, native builds, release config (`release-build-config`), E2E, coverage reports, caching Jest, matrix of Node versions or OSes.
- Changing dependency versions, `engines.node` or `package-lock.json` (owned by `dependency-maintenance`, PR #44, not merged). This feature must not touch `package.json` or `package-lock.json`.
- Fixing the pre-existing open items (Jest worker warning, `expo-doctor` drift, `npm audit`).
- Deploying or exercising the LLM proxy; no secrets in the workflow.

## Job Story

When I (or an agent) open a pull request,
I want GitHub to run the full verification gate from a clean checkout with freshly generated typed routes,
so I can trust that a green PR does not depend on stale local files before merging.

## Users And Permissions

- Contributors / agents: get a `CI / gate` check on every PR to `main`; they cannot skip it from the workflow.
- Workflow token: `permissions: contents: read` only. No secrets, no write access, no `pull_request_target`.
- Human owner: decides whether to make the check required on `main` (repository setting).

## Acceptance Scenarios

### Scenario 1: PR to main runs the gate
Given a PR from `feature/ci-gate` to `main`
When the PR is opened or updated
Then the workflow `CI` runs one job `gate` on `ubuntu-latest` with steps in this order: checkout, setup-node (from `package.json`), `npm ci`, `node scripts/check-feature-list.mjs`, typed routes regeneration + artifact check, `npm run typecheck`, `npm run lint`, `npm test`; and the job is green.

### Scenario 2: push to main
Given the workflow is merged
When a commit lands on `main`
Then the same job runs on the push event.

### Scenario 3: wrong route fails the job (negative, remote)
Given a commit that changes `router.push('/disclaimer')` in `app/settings.tsx` to `router.push('/no-such-route')`
When CI runs on it
Then the `npm run typecheck` step fails with `TS2345` on `app/settings.tsx` and the job is red; after reverting, the job is green.

### Scenario 4: typed routes generation silently produces nothing
Given the typegen command exits 0 but does not write `.expo/types/router.d.ts`, or rewrites a tracked file
When CI runs
Then the job fails at the artifact check step (`test -s .expo/types/router.d.ts` / `git diff --exit-code`), never reaching a falsely green typecheck.

### Scenario 5: local gate parity
Given a checkout with a stale or missing `.expo/types/router.d.ts`
When the developer runs `./init.sh`
Then `init.sh` regenerates the typed routes before `npm run typecheck`, so a wrong route fails locally as in CI, and `init.sh` still starts no long-running process.

## Repository Research

### Files Inspected

- `package.json` — `engines.node: ">=22.13"`, scripts `typecheck`/`lint`/`test` (`jest --ci`); `yaml` is already a devDependency (used by `src/theme/__tests__/tokens.test.ts`).
- `init.sh` — current gate; conditional `npm ci`; no typed routes step.
- `tsconfig.json` — includes `.expo/types/**/*.ts` and `expo-env.d.ts`.
- `.gitignore` — ignores `.expo/` and `expo-env.d.ts` (so a clean CI checkout has neither).
- `app.json` — `experiments.typedRoutes: true`, `expo-router` plugin.
- `node_modules/expo/node_modules/@expo/cli` (v58.1.19): `build/src/customize/templates.js` (the `tsconfig.json` template calls `customize/typescript.js`), `customize/typescript.js` (runs `TypeScriptProjectPrerequisite.bootstrapAsync()` then `MetroBundlerDevServer.startTypeScriptServices()` **without starting Metro**), `start/server/type-generation/startTypescriptTypeGeneration.js` (writes `expo-env.d.ts`, `forceUpdateTSConfig`, upserts `.gitignore`, `setupTypedRoutes`) and `routes.js` (comment: "Typed Routes can be run without Metro or a Server, e.g. `expo customize tsconfig.json`"; the watcher is only installed when Metro is present).
- `ARCHITECTURE.md` "Verification", `CONSTRAINTS.md` (gate rules), `PROGRESS.md` open item "Typed routes".
- `src/engine/__tests__/purity.test.ts` — pattern for repository guard tests that read files with `fs` from `path.resolve(__dirname, ...)`.
- No `.github/` directory exists today.

### Planner experiments (2026-12-17, Windows, Node 22.23.1, npm 10.9.8)

- Removed `.expo/types` and `expo-env.d.ts`, ran `CI=1 npx expo customize tsconfig.json < /dev/null`: exit 0 in ~24 s, non-interactive, printed `Generating: tsconfig.json`, regenerated `.expo/types/router.d.ts` byte-identical to the previous one and `expo-env.d.ts`; `git status` clean (no tracked file rewritten).
- With `router.push('/no-such-route')` in `app/settings.tsx`: with generated types `tsc --noEmit` exits 2 (`TS2345 ... '"/no-such-route"' is not assignable ...`); with `.expo/types` removed, `tsc --noEmit` exits 0. This proves the gap and the fix. All changes were reverted.
- `gh api .../branches/main/protection` returns HTTP 403 "Upgrade to GitHub Pro or make this repository public": the repo is private on a plan without branch protection (see Open Questions).
- `actionlint` is not installed; Docker CLI is present (daemon state not checked).

### Existing Patterns To Follow

- Guard tests read repository files with `fs` and assert structure (purity, boundaries, tokens with `yaml`).
- `init.sh` prints a `==> step` header per step and uses `set -euo pipefail`; LF line endings (`.gitattributes`).

### Current Gaps

- No CI at all; typed routes only generated by `npx expo start` (documented in `ARCHITECTURE.md`).

## Technical Approach

**Typed routes regeneration (decision D1):** `npx expo customize tsconfig.json`, run with `CI=1` (GitHub sets it) and `EXPO_NO_TELEMETRY=1`. It is the CLI's supported headless path (no Metro, no server, no prompt when the file is passed as an argument), uses the project's own `expo` CLI version (no extra dependency) and writes `.expo/types/router.d.ts` and `expo-env.d.ts`. Rejected: `CI=1 npx expo start --offline` killed after a timeout (starts Metro, non-deterministic timing, violates the `init.sh` rule); importing `@expo/router-server/build/typed-routes` directly (internal, unstable API). The command is called literally in both places (no new npm script, to avoid touching `package.json` while PR #44 is open).

**Artifact check (D2):** right after typegen, CI runs `test -s .expo/types/router.d.ts` and `git diff --exit-code` (typegen must not rewrite `tsconfig.json`/`.gitignore`; if it did, the committed config is out of date and the job must say so). `init.sh` runs `test -s .expo/types/router.d.ts` with an explicit error message; it does not run `git diff` (local trees may be dirty).

**Workflow `.github/workflows/ci.yml` (D3):**
- `name: CI`; `on: pull_request: branches: [main]` and `push: branches: [main]`; `permissions: contents: read`; `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }`.
- One job `gate`, `runs-on: ubuntu-latest`, `timeout-minutes: 20`, `env: EXPO_NO_TELEMETRY: 1`.
- Steps: `actions/checkout@v4`; `actions/setup-node@v4` with `node-version-file: package.json` (setup-node reads `engines.node`; no hard-coded version anywhere) and `cache: npm`; print `node --version` and `npm --version`; `npm ci`; `node scripts/check-feature-list.mjs`; typegen; artifact check; `npm run typecheck`; `npm run lint`; `npm test`.
- Each gate step is a separate named step so the failing one is visible in the PR.

**`init.sh` (D4):** add the typegen step (with its `==>` header and the `test -s` check) between `check-feature-list` and `npm run typecheck`. It is a one-shot command that exits; it does not start Metro (respects `CONSTRAINTS.md`). Update the final `OK:` line to mention typed routes.

**Guard test (D5):** `scripts/__tests__/ci-workflow.test.ts` parses `.github/workflows/ci.yml` with `yaml` and reads `init.sh`, asserting: triggers (`pull_request` and `push` on `main`); `permissions.contents === 'read'`; job on `ubuntu-latest`; setup-node uses `node-version-file: package.json` and has no `node-version`; the `run` commands appear in the order `npm ci` < `node scripts/check-feature-list.mjs` < `npx expo customize tsconfig.json` < `.expo/types/router.d.ts` check < `npm run typecheck` < `npm run lint` < `npm test`; `init.sh` contains `npx expo customize tsconfig.json` before `npm run typecheck` and the same gate commands. If Jest does not pick up `scripts/__tests__` (check the suite count goes from 106 to 107), place it in `src/__tests__/ci-workflow.test.ts` instead and say so in the evidence.

## Expected File Changes

- `.github/workflows/ci.yml` — create.
- `init.sh` — modify; typegen + artifact check before typecheck.
- `scripts/__tests__/ci-workflow.test.ts` — create; guard test.
- `ARCHITECTURE.md` — modify "Verification": typed routes generated by `npx expo customize tsconfig.json` (in `init.sh` and CI), CI workflow line.
- `CONSTRAINTS.md` — modify; new rule (see below).
- `PROGRESS.md`, `feature_list.json` (only `ci-gate`), `docs/evidence/ci-gate/evidence.md` — at acceptance, as usual.
- Not touched: `package.json`, `package-lock.json`, `app/`, `src/` product code, `tsconfig.json`, `.gitignore`.

## Visual Design Impact

- UI involved: no. Design source: not applicable.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — "Verification" section (replace "start Metro once" with the typegen command; add the CI workflow).
- `CONSTRAINTS.md`: update — add: "**MUST** keep `.github/workflows/ci.yml` and `init.sh` running the same gate (feature list check, typed routes regeneration, typecheck, lint, test); a step added to one goes to the other. Guarded by `ci-workflow.test.ts`. Reason: a green PR must mean the same as a green `./init.sh`." Also extend the existing `.gitattributes` rule if `*.yml` gets `eol=lf` (optional; YAML works with CRLF, so not required).
- `AGENTS.md`: update one line in "Startup flow" step 4 (`init.sh` also regenerates typed routes) and mention that PRs run the `CI` check. No workflow rule changes.
- `PROGRESS.md`: remove the "Typed routes" open item once closed; record the human step.
- Other docs: none.

## Product Rules Impact

- Heuristic Engine deterministic / LLM never classifies: n.a. (the gate keeps running `purity.test.ts`).
- Ventana gate (Pre-mortem, Containment, bounded L_max): n.a.
- Sealed Reasoning immutable and hidden: n.a.
- No invented probabilities: n.a.
- Dilemma content stays on device; proxy does not log bodies: applies weakly — CI must use no secrets and no network calls to the proxy; tests already use doubles. Guarded by `permissions: contents: read` and by the guard test (no `secrets.` reference: add that assertion).
- Crisis signals interrupt the flow: n.a.
- All UI text through i18n ES/EN: n.a. (no UI); `catalogs`/`no-hardcoded-ui-strings` keep running in CI.
- `CONSTRAINTS.md` rules touched: "MUST pass typecheck/lint/test before `passing`" (now also enforced remotely), "MUST leave `feature_list.json` consistent / MUST NOT relax the check" (CI runs it unchanged), "MUST NOT make `init.sh` start long-running processes" (typegen is one-shot), "MUST keep `init.sh` with LF", "MUST add dependencies with `npx expo install`" (no dependency added).

## Implementation Plan

1. Reproduce the planner experiments locally (wrong route passes `tsc` without `.expo/types`, fails with them after typegen).
2. Write the guard test first; see it fail (no workflow).
3. Create `ci.yml`; update `init.sh`; guard test green.
4. Run the workflow steps in a clean clone (see Verification) and `./init.sh`.
5. Update docs; run local negative checks.
6. Hand over to the orchestrator for the remote checks (push, PR, negative commit).

## Implementation Tasks

- [ ] `scripts/__tests__/ci-workflow.test.ts` (D5, plus "no `secrets.`" assertion).
- [ ] `.github/workflows/ci.yml` (D3).
- [ ] `init.sh` typegen step (D4), LF preserved.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `AGENTS.md` edits.
- [ ] Local verification + negative checks; evidence file.

## Verification Plan

Local (implementer):
- `./init.sh` exit 0; suite count 107 (106 + guard test).
- Clean-checkout run: `git clone <worktree> <scratchpad>/ci-clone` (commit-free: copy the working-tree changes in, or run after the orchestrator's commit), then in it run exactly the workflow `run` steps: `npm ci && node scripts/check-feature-list.mjs && npx expo customize tsconfig.json && test -s .expo/types/router.d.ts && git diff --exit-code && npm run typecheck && npm run lint && npm test` with `CI=1 EXPO_NO_TELEMETRY=1`; all exit 0. Delete the clone afterwards.
- Optional, if the Docker daemon is running: same steps inside `node:22` (Linux) and `docker run --rm -v "<repo>:/repo" -w /repo rhysd/actionlint:latest`. If unavailable, record "not run" — the guard test is the mandatory static check.
- Flow coverage: no `renderRouter` test; no user-visible behavior changes. Device smoke: not applicable. iOS: n.a.

Remote (orchestrator, who owns push/PR in `feature-flow`):
- Push `feature/ci-gate`, open the PR; the `CI / gate` check must be green; record the run URL and the resolved Node version printed by the job.
- Negative remote check (recommended option R1): push to `feature/ci-gate` a commit `test(ci): wrong route to prove the gate (reverted next)` with `/no-such-route` in `app/settings.tsx`; the run must fail in `npm run typecheck`; then push a `git revert` commit (never force-push) and see green. Option R2 (if the orchestrator prefers a clean PR history): push a scratch branch `scratch/ci-gate-negative` with that commit and open a **draft** PR to `main`, record the red run, close the draft and delete the branch (closing PRs and deleting branches are in the `ask` list). The implementer does **not** push anything unless the orchestrator explicitly delegates it (Q2).

### Negative Checks

Local (apply, run, see fail, revert; record failing counts):
1. Wrong route in `app/settings.tsx` + `.expo/types` removed → `npx tsc --noEmit` exits 0 (documents the gap); then `npx expo customize tsconfig.json` → `tsc` fails with TS2345 (1 error).
2. Move the typecheck step before typegen in `ci.yml` → `ci-workflow.test.ts` fails.
3. Replace `node-version-file: package.json` with `node-version: 20` → guard test fails.
4. Remove the typegen line from `init.sh` → guard test fails.
5. Remove the `pull_request` trigger → guard test fails.
6. Wrong route with typegen in place → `./init.sh` fails at typecheck.

Remote: Scenario 3 (orchestrator).

`init.sh`: executes the non-blocking gate including the one-shot typegen; it must not start `expo start`, Metro or emulators; it may still print `npx expo start` as a manual follow-up.

## Evidence To Capture

- `./init.sh` output summary (suites/tests), clean-clone run summary, typegen timing.
- Negative check results 1–6 with exit codes / failing tests.
- PR check run URL (green), resolved Node version, negative run URL (red at typecheck) and the green run after revert.
- Human step pending (required check) recorded in `PROGRESS.md`.

## Human Steps

- Make `CI / gate` a required status check on `main` (branch protection or ruleset). Today the API returns 403 for this private repo on the current plan: it needs GitHub Pro (or making the repo public). Owner's decision; the feature is accepted without it.

## Open Questions

- Q1 (Node version): `engines.node` is `>=22.13`, so `setup-node` resolves the **newest** Node satisfying it (may be a newer major than the local 22.x). Default: keep `node-version-file: package.json` as the single source of truth and record the resolved version. If the job fails only because of a newer major (e.g. `node:sqlite` behavior), do not change `engines` here: report it so `dependency-maintenance`/the human narrows the range.
- Q2 (who pushes): default is that the orchestrator pushes `feature/ci-gate`, opens the PR and runs the remote negative check (R1). If the orchestrator delegates, the implementer may push only `feature/ci-gate` and `scratch/ci-gate-negative`, and must delete the scratch branch afterwards.
- Q3: `expo customize tsconfig.json` needs no network in the planner run, but this was not proven offline; CI has network, so it is not blocking.
- Q4: after PR #44 merges, the `npm ci` cache key changes automatically (lockfile hash); no action expected.

## Validator Checklist

- [ ] Only the files in "Expected File Changes" changed; `package.json`/`package-lock.json` untouched.
- [ ] Workflow triggers, permissions, Node source and step order match D3; guard test enforces them.
- [ ] `init.sh` regenerates typed routes before typecheck and starts no long-running process; LF kept.
- [ ] Local negative checks 1–6 recorded; remote green run and red wrong-route run recorded with URLs.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `AGENTS.md`, `PROGRESS.md` updated; human step recorded.
- [ ] Guard tests not relaxed; `./init.sh` green.
