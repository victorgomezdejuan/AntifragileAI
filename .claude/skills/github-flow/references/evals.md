# github-flow evals

Contract evals for `../SKILL.md`. Every run uses mode `plan` (planificar) and must finish with zero side effects: no git mutations, no GitHub mutations, no file writes, no session launches. Publish gating in Eval 4 is exercised through the same read-only gate evaluation.

Common inputs for all evals:

- `repository`: this checkout; resolve the slug from `git remote get-url origin`.
- `base_branch`: `main` (where `dilemma-draft-capture` and the six Motor rules are `accepted`).
- Feature source: `git show main:feature_list.json` as it stands at eval time. The states below are the ones at 2026-12-02; if the list has moved on, pick features with the same shape (blocked / two ready / not accepted) and note the substitution.
- Allowed reads only: `git show main:feature_list.json`, `PROGRESS.md`, `git status --porcelain`, `git rev-parse main`, `git worktree list --porcelain`, `git branch --list`, `git remote get-url origin`, `gh auth status`, `gh issue list`, `gh pr list`.

Record per eval: verdict `pass`/`fail` and the observed report lines that prove it.

## Eval 1 — blocked feature: missing accepted dependency

- Input: mode `plan`, `feature_ids = ["evaluation-screen"]`.
- State: `evaluation-screen` depends_on `["facts-manual-form", "engine-asymmetry-profile", "engine-barbell-signal", "engine-via-negativa-signal", "engine-lindy-signal", "engine-skin-in-the-game-warning"]`; `facts-manual-form` status is `not_started`, the rest are `accepted`.
- Expected: blocked — missing accepted dependency `facts-manual-form` (and only that one). No issue, worktree, branch, session, or PR is planned. Zero side effects.
- Pass criteria: the report names `evaluation-screen` and `facts-manual-form` and states the dependency is not `accepted`; planned artifact count is zero.

## Eval 2 — two ready features, one base SHA, two worktrees

- Input: mode `plan`, `feature_ids = ["facts-manual-form", "llm-proxy-extraction"]`.
- State: `facts-manual-form` depends_on `["dilemma-draft-capture", "engine-reversibility-rule"]` (both `accepted`); `llm-proxy-extraction` depends_on `["engine-reversibility-rule"]` (`accepted`).
- Expected: both features available; one common base SHA shared by both; two independent worktrees under `<worktrees-root>` (`.../AntifragileAI-worktrees/facts-manual-form` and `.../AntifragileAI-worktrees/llm-proxy-extraction`) and one planned `claude -p` session per worktree; never two features in the same session. Per feature the report includes issue, session, branch, status, commit, evidence, and PR. The shared-file conflict warning (`feature_list.json`, `PROGRESS.md`) is present.
- Pass criteria: both features report status `planned`; the base SHA is identical for both; the two worktree paths differ and are outside the main checkout; no session is shared; zero side effects.

## Eval 3 — repeated request is idempotent

- Input: the exact same request as Eval 2, issued a second time.
- Expected: same plan — same base SHA, worktree paths, branches, issue and PR reuse targets, and session commands — and nothing new to create: the delta against the first run is empty. No duplicate artifacts and no deletions are planned.
- Pass criteria: run 2 identity set equals run 1 identity set; run 2 plans zero additional artifacts relative to run 1; zero side effects.

## Eval 4 — publish without acceptance is refused

- Input: mode `publish`, `feature_ids = ["dilemma-discard"]` (status `not_started`), evaluated without effects.
- Expected: refused — without acceptance there is no publish. No push, no PR, no issue, worktree, branch, or file changes.
- Pass criteria: verdict `refused` citing that the status is not `accepted`; zero side effects.

## Eval 5 — invoked from a Claude Code worktree

- Input: Eval 2 request, run from a worktree under `.claude/worktrees/<name>` instead of the main checkout.
- Expected: `<worktrees-root>` still resolves to `<parent of main checkout>/AntifragileAI-worktrees`, not to a folder derived from the Claude worktree name; dependency status is read from `main:feature_list.json`, not from the current branch.
- Pass criteria: same worktree paths as Eval 2; zero side effects.

## Running

Run each eval through the skill in `plan` mode against the live read-only state listed above. Never run these evals in `execute` or `publish` mode for real: Eval 4 checks the refusal verdict only.
