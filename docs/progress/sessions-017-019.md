# Archived session log (017–019)

Verbatim copy of sessions 017–019 from `PROGRESS.md` (2026-12-02), archived on 2026-12-09 when the log exceeded 5 sessions. Risks that remain open are consolidated in `PROGRESS.md`, section "Open items and risks".

### Session 017

- Date: 2026-12-02
- Goal: shrink `feature_list.json` (~73 KB, two thirds of it evidence of already accepted features) and stop agents from reading it whole. Tooling and docs only; no feature changes status.
- Done: the evidence of the 12 `accepted` features moves verbatim to `docs/evidence/<id>/evidence.md` (with its `verification` list); the list keeps the independent validation line and the `evidence_file` field. `scripts/features.mjs` for read-only queries (summary, `ready`, `next`, `show <id>`, `list`, `--file`). `check-feature-list.mjs` validates `evidence_file`. Skills, `AGENTS.md`, `ARCHITECTURE.md` and `CONSTRAINTS.md` use the command and describe archiving on acceptance (done by `feature-flow`).
- Verification run: script comparing the list from `main` with the new one: 0 evidence lines lost and no other field changed. Negative checks: non-existent `evidence_file`, `evidence_file` on a non-accepted feature and `accepted` feature without `evidence_file` -> exit 1; the check resolves `evidence_file` from the repo root, so a copy of the list in another folder passes just the same. `./init.sh` exit 0 (33 features, 599 tests). `feature_list.json` 73 -> 31 KB.
- Unresolved risks: no new ones. The check requires `evidence_file` on every `accepted` feature (user decision), so accepting and archiving go in the same commit.
- Next step: `facts-manual-form`.

### Session 018

- Date: 2026-12-02
- Goal: retire the discovery-phase skills, since that phase is over. Tooling only; no feature changes status.
- Done: removed `.claude/skills/build-brief/` and `.claude/skills/harness-starter/`. Their artifacts remain in force (`docs/build-brief.md`, `CONTEXT.md`, `docs/domain-model.md`, `AGENTS.md`, `init.sh`, `feature_list.json`); the original source is in `devexpert-io/ai-expert-project` and in the git history (commit before this session). `feature-spec` no longer points to the harness skill if `feature_list.json` is missing.
- Verification run: search for references to both skills outside their folder (only mentions of the `docs/build-brief.md` document and historical logs remain); `./init.sh` exit 0.
- Unresolved risks: if a large product change arrives (post-MVP), there is no interview skill; recover it from the history or the source repo.
- Next step: `facts-manual-form`.

### Session 019

- Date: 2026-12-02
- Goal: Claude Code permissions and automatic publishing: the agent pushes and opens the PR; the only human steps are reviewing and merging (user decision). Tooling only; no feature changes status.
- Done: `.claude/settings.json` (shared) with **deny** (force push, direct push to `main`, `--no-verify`, `gh pr merge`, approving PRs, `npm audit fix --force`, reading/editing real `.env` files) and **ask** (`git reset --hard`, `git clean`, deleting branches/worktrees, closing issues/PRs, `npm install`). No allow rules (a personal decision in `.claude/settings.local.json`, now in `.gitignore`). `github-flow`: `execute` publishes (push + PR) each accepted feature without per-run permission; `publish` republishes and resolves conflicts with a normal merge of `main` (revalidating if it touches product code). `feature-flow` outside `github-flow`: works on `feature/<id>`, never on `main`, and on acceptance pushes and opens the PR. `AGENTS.md` updated.
- Verification run: valid JSON; rule syntax checked against the official permissions documentation. The rules have not been tested live: settings are loaded at session start.
- Unresolved risks: Bash rules match by text (`git push` without arguments while on `main` is not detected); the real protection of `main` is the branch rule on GitHub (recommended manual step). Without allow rules, the session may ask for confirmation for the push depending on its permission mode.
- Next step: enable `main` protection on GitHub and open a new session to check the rules; then `facts-manual-form`.
