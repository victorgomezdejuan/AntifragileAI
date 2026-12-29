# Instructions for agents

This repository contains **AntifragileAI**, a mobile app (React Native + Expo, Android only since 2026-12-21, ES/EN) that helps reflective professionals assess dilemmas with Taleb's antifragile approach, commit decisions with explicit assumptions and review them blind to measure their overconfidence.

## Read first

- `CONTEXT.md` — domain language. Use its terms in code and UI.
- `docs/build-brief.md` — goals, non-goals and MVP slice.
- `docs/domain-model.md` — entities, Heuristic Engine rules and state machines.
- `docs/risks-and-open-questions.md` — risks and open questions.
- `ARCHITECTURE.md` — layers, boundaries, injectable clock and local data inventory.
- `CONSTRAINTS.md` — operational MUST/MUST NOT rules.

Only when relevant:

- `docs/architecture/modules.md` — detail of every route and module; read only the part for the module you are going to touch.
- `docs/progress/` — archived sessions; only to investigate an old decision.

- `docs/technical-discovery.md` — when touching the stack, persistence, LLM proxy, notifications, i18n, tests or observability.
- `DESIGN.md` and `docs/design/source/stitch/` — when touching any UI. The tokens in `DESIGN.md` are binding; the mockups' content is illustrative.

## Startup flow

Before writing code:

1. Confirm the directory with `pwd`.
2. Read `PROGRESS.md` (verified state and next step).
3. Query `node scripts/features.mjs` (summary, `ready`, `next`, `show <id>`) instead of reading all of `feature_list.json`, and pick the first unfinished feature whose `depends_on` are all `accepted` (independently validated), in list order.
4. Run `./init.sh` (installs with `npm ci` if `node_modules/` is missing or stale, checks the integrity of `feature_list.json`, regenerates the typed routes and runs the gate `npm run typecheck`, `npm run lint`, `npm test`). To open the app: `npx expo start` (development build, see `docs/release-builds.md`) or `npx expo start --go` (Expo Go); manual, `init.sh` does not do it. Every PR to `main` runs the same gate in the `CI` check (`.github/workflows/ci.yml`).
5. If the baseline verification fails, fix it before starting new work.

## Work rules

- One feature at a time; at most one in `in_progress`.
- Do not mark a feature as `passing` just because there is code: executed verification and evidence are required.
- Do not leave the feature's scope except for a minimal supporting fix for a blocker.
- Do not silently change the verification rules.
- Record state in the repo artifacts, not in chat summaries. In `PROGRESS.md`, one short entry per session; detailed evidence goes in `feature_list.json`.
- Technical documentation and code are written in English; only the i18n catalogs (`src/i18n/locales/es.ts`) and the ES test expectations hold Spanish.
- For a complete feature use the `feature-flow` skill (planner → implementer → validator, subagents in `.claude/agents/`).

## Multi-feature flow on GitHub

- For several features in parallel use the `github-flow` skill (`.claude/skills/github-flow/SKILL.md`): one issue, one `feature/<id>` branch, one worktree in `../AntifragileAI-worktrees/<id>` and one `claude -p` session with `feature-flow` per feature.
- `plan` is read-only; `execute` implements and, for each `accepted` feature, pushes its branch and opens the PR; `publish` republishes and resolves conflicts after each merge. It never merges: merging is human.
- Inside a feature worktree the same rules apply (one feature, `./init.sh`); the worktree session does not push, the orchestrator publishes.
- Outside `github-flow`, `feature-flow` works on `feature/<id>` (never on `main`) and, on acceptance, pushes and opens the PR.
- **Only human steps**: review the PR and merge it. Merging a change of the proxy deploys it to production (`.github/workflows/deploy-proxy.yml`): say so in the PR.

## Agent permissions

`.claude/settings.json` (shared) only hardens: **deny** for force push, skipping hooks (`--no-verify`), `gh pr merge`, approving PRs, `npm audit fix --force`, reading or editing real `.env` files and pushing directly to `main`; **ask** for deleting branches/worktrees, `git reset --hard`, `git clean`, closing issues/PRs and `npm install` (dependencies go through `npx expo install`). The normal push of `feature/*` branches and `gh pr create` are not in ask: the agent publishes on its own. So that it does not ask for permission depending on the session mode, add to your allow rules `Bash(git push -u origin feature/*)`, `Bash(git push origin feature/*)` and `Bash(gh pr create *)`. The **allow** rules to avoid approving the verification commands are each person's decision: they go in `.claude/settings.local.json` (not versioned).

## Non-negotiable product rules

- The **Heuristic Engine** is deterministic, pure TypeScript and tested; the LLM only extracts and drafts, it never classifies.
- No Ventana is committed without a Pre-mortem, a Containment Plan and a bounded L_max.
- The Sealed Reasoning is immutable and is not shown until the Actual Outcome is recorded.
- Invented probabilities (P(ruin), system "% confidence") are never shown.
- Dilemma content is not persisted off the device; the proxy does not log request bodies.
- Crisis signals interrupt the flow and show help resources.
- All UI text goes through i18n in ES and EN.

## Mandatory artifacts

- `feature_list.json` — source of truth for feature status. Query it with `node scripts/features.mjs`; edit only your feature's entry. When a feature is accepted, its detailed evidence moves to `docs/evidence/<id>/evidence.md` (`evidence_file`, mandatory in every `accepted` feature: `./init.sh` requires it) and the validation line stays in the list.
- `PROGRESS.md` — current verified state, open items and risks, and a short log of the latest sessions. When the log exceeds 5 sessions, move the oldest ones verbatim to `docs/progress/` and leave one line per session in the index.
- `init.sh` — standard startup and verification path.

## Definition of done

A feature is done only when:

- the target behavior is implemented,
- the required verification has actually been run,
- the evidence is recorded in `feature_list.json` or `PROGRESS.md`,
- the repo still starts with `./init.sh`,
- the relevant documentation is updated if behavior, domain rules or verification change.

## End of session

1. Update `PROGRESS.md`.
2. Update `feature_list.json`.
3. Record unresolved risks or blockers in "Open items and risks" of `PROGRESS.md` (and remove the ones you close).
4. Leave the repo ready for the next session to run `./init.sh` with nothing else.
