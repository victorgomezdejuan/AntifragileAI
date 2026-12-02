# Feature Implementer Rules

## Durable Documentation Rules

Code changes and durable knowledge changes travel together.

Update docs only when the change creates or changes knowledge future agents need:

- `../../../../AGENTS.md`: update only if the agent workflow, startup path, verification path, or repo-wide operating rules change. Keep it short and router-like.
- `../../../../ARCHITECTURE.md`: create/update when domains, layers, runtime surfaces, dependency direction, adapters/providers, or architectural boundaries are established or changed. Keep it to layers, boundaries and repo-wide patterns; per-module detail (functions, files, local decisions) goes in `../../../../docs/architecture/modules.md`, which you update for every module you change.
- `../../../../CONSTRAINTS.md`: create/update when a durable MUST/MUST NOT rule appears that future agents must obey.
- `../../../../docs/specs/<feature-id>.md`: update if implementation discovers that the spec was wrong, incomplete, or materially changed by necessary findings.
- `../../../../PROGRESS.md`: update every implementation session. Keep it a short log (`AGENTS.md`: "registro breve"): refresh "Estado verificado actual" and add one session entry of roughly 10-15 lines. Long command output, negative-check counts and screenshot lists belong in `feature_list.json` evidence or the spec, not here. Move resolved items out of "Pendientes y riesgos abiertos" and add new open ones there. When the log has more than 5 sessions, move the oldest verbatim to `../../../../docs/progress/` and leave a one-line row in the index.
- `../../../../feature_list.json`: update selected feature status and evidence every implementation session. While the feature is `in_progress` or `passing`, all evidence stays in its `evidence` array (the validator reads it there); the orchestrator moves it to `docs/evidence/<feature-id>/evidence.md` on acceptance (the integrity check requires `evidence_file` on every `accepted` feature). Query the list with `node scripts/features.mjs` instead of reading it whole. `./init.sh` checks its integrity (`scripts/check-feature-list.mjs`).
- `../../../../docs/evidence/<feature-id>/`: screenshots and captures from device smoke checks. Never include real personal data or Dilema content beyond test fixtures.

Do not create architecture or constraints docs just to look complete. Create them when they reduce future rediscovery or prevent future mistakes.

## Self-Verification Rules

The implementer must verify its own work, but self-verification is not final acceptance.

Feature status convention:

- `in_progress`: implementation is underway or incomplete.
- `passing`: implementation is complete enough that required self-verification passed and evidence is recorded. This means ready for independent validation, not accepted.
- `accepted`: independent validation returned `accept` and the main orchestrator persisted that result. Implementers must not set this status.
- `blocked`: implementation cannot continue with the current spec/context.

Do not use `passing` to mean final approval. Final approval is a validator verdict persisted by the main orchestrator as `accepted` in `feature_list.json`, with concise evidence in `feature_list.json` and/or `../../../../PROGRESS.md`.

## `init.sh` Rule

Once a repository has a runnable baseline, `init.sh` should be an executable non-blocking gate, not a help screen.

Default behavior:

- execute the standard checks that can run without external long-lived services,
- fail fast on errors via `set -euo pipefail`,
- avoid starting blocking commands such as `npx expo start`, Metro or emulators,
- optionally print manual follow-up commands after checks pass.

For this Expo baseline `init.sh` runs:

```bash
npm ci                                # only if node_modules is missing or older than package-lock.json
node scripts/check-feature-list.mjs   # harness integrity
npm run typecheck
npm run lint                          # --max-warnings=0
npm test                              # jest --ci
```

Only allow an informational-only `init.sh` during an explicitly pre-bootstrap phase.

Use the strongest applicable available checks:

1. static checks: formatting, lint, typecheck, build;
2. focused tests: unit/integration/regression;
3. runtime checks: app starts, endpoint responds, migration runs;
4. user-flow checks: browser/API/manual smoke or E2E when relevant.

Record exact commands and results. If a check is impossible in the current repo state, record the reason and the next action needed to make it possible.

## Scope Rules

- One feature per implementation session.
- No opportunistic adjacent features.
- No false `passing` status.
- If the feature grows beyond the spec, stop and update the spec or ask for a split.
