---
name: github-flow
description: "Orchestrate multi-feature GitHub delivery on top of feature-flow using git worktrees, headless Claude Code sessions, and gh issues/PRs. Use when the user asks to plan, execute, or publish feature ids of AntifragileAI in GitHub, to run several features in parallel isolated worktrees with one independent Claude Code session each, to reuse or create issues, branches, worktrees, or PRs for features, or to publish accepted features as PRs. Modes: plan (planificar, read-only), execute (ejecutar), publish (publicar). Never merges."
---

# GitHub Flow

Coordinate one or more `feature_list.json` features of AntifragileAI across its GitHub repository. This skill owns repository topology: issues, branches, worktrees, sessions, pushes, and PRs. It delegates each feature's planner/implementer/validator loop to `../feature-flow/SKILL.md` inside an isolated worktree, run by an independent headless Claude Code session (`claude -p`), and never implements product code itself.

The orchestrator (the session that runs this skill) only touches git topology, GitHub, and reports. Product code, specs, `feature_list.json` and `PROGRESS.md` are changed only inside the worktree sessions, by `feature-flow` and its subagents (`.claude/agents/planner.md`, `implementer.md`, `validator.md`).

## Inputs

All four inputs are required. If any is missing, ask before doing anything.

1. `feature_ids`: one or more feature ids from `feature_list.json`. If the user says "the next ready ones", resolve them read-only (dependency-ready features in list order, see Preconditions) and confirm the list before `execute`.
2. `repository`: GitHub slug (`owner/repo`) or a local checkout path. Resolve the slug from `git remote get-url origin` and confirm it. If there is no `origin` remote, stop: the repository is not connected to GitHub yet (report it as a precondition failure).
3. `base_branch`: branch that all work is based on and that PRs target. Default proposal for this repo: `main`.
4. `mode`: `plan` | `execute` | `publish` (aliases: planificar | ejecutar | publicar).

## Hard Rules

- Plan mode is read-only. It must not mutate git, GitHub, or files: no fetch, push, commit, checkout, stash, or worktree add; no issue/PR create, comment, or edit; no file writes; no session launch.
- Without acceptance there is no publish. `publish` requires each feature's status to be `accepted` in `feature_list.json` **on its feature branch** (independent validator `accept` recorded by `feature-flow`). `passing` is not accepted.
- Push and PR creation are automatic for `accepted` features: the repository policy grants them, so no per-run permission is needed. The only human steps are reviewing and merging the PR. Pushes are always normal pushes of `feature/<feature-id>` (never `--force`, never to `base_branch`); `.claude/settings.json` denies force pushes, `gh pr merge` and PR approvals.
- Merge is always out of scope. Never merge a PR, never enable auto-merge, never approve a PR. Merging is the human's step.
- If a request repeats, reuse the existing issue, worktree, branch, and PR. Never duplicate them. Never delete or rewrite existing work: no worktree removal, branch deletion, rebase of pushed branches, force push, or issue/PR closing.
- One feature per session. Never two features in the same session. One independent headless Claude Code session per worktree (see Session Command).
- All worktrees branch from one common base SHA fixed at the start of `execute`.
- A blocked feature is reported with its blocking dependency ids. Never silently skip it and never substitute a later feature.
- `feature-flow` owns the role loop, the `accepted` status change and the `feat|docs|chore: complete <feature-id>` commit inside a worktree session; its commit and validation rules still apply there. The orchestrator never edits `feature_list.json` or `PROGRESS.md` itself.
- Never install global tools, change git config, or log in to `gh` on the user's behalf. If `gh` is not authenticated, report it and stop.
- Issue and PR text is written in Spanish (the repository's document language) and must not contain Dilemma content or personal data; it only references feature ids, titles, verification and evidence summaries.

## Preconditions

Checked before `execute` is allowed to mutate anything. `plan` runs the same checks read-only. Every feature to execute must pass all four:

1. Dependencies accepted: every id in `depends_on` has status `accepted` in `feature_list.json` **at `base_branch`** (read it with `git show <base_branch>:feature_list.json`, not from the current working tree, which may be a different branch; save it to a temporary file and query it with `node scripts/features.mjs list --file <tmp>`). A dependency accepted only on another unmerged `feature/*` branch does not count: the dependent feature stays blocked until that PR is merged into `base_branch`.
2. Clean base: the base checkout has no staged, modified, or deleted tracked files (`git status --porcelain` has no tracked entries; untracked files are allowed and reported), no merge/rebase in progress, and `base_branch` resolves.
3. Permissions: `git remote get-url origin` resolves to the GitHub repository, `gh auth status` shows an account that can manage issues and PRs in it, and the account can push branches to `origin`.
4. Independent environments: one worktree per feature outside the base checkout, one session per worktree, no shared mutable state between features. Each worktree has its own `node_modules/` (its first `./init.sh` runs `npm ci`), its own Jest run and its own in-memory test database; nothing is shared through the base checkout. `npx expo start` is never run by sessions; if a human tests two worktrees at once, each needs its own Metro port (`npx expo start --port <n>`).

If any precondition fails, report the failing features and stop before mutating anything.

## Deterministic Identities (reuse keys)

- Main checkout: `main_checkout=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")`. This resolves to the primary checkout (e.g. `C:/Training/DevExpert/AntifragileAI`) even when the skill runs from a Claude Code worktree under `.claude/worktrees/`.
- Worktrees root: `<worktrees-root>` = `$(dirname "$main_checkout")/$(basename "$main_checkout")-worktrees` (e.g. `C:/Training/DevExpert/AntifragileAI-worktrees`), outside every checkout.
- Branch: `feature/<feature-id>`.
- Worktree: `<worktrees-root>/<feature-id>`.
- Session log: `<worktrees-root>/<feature-id>.session.json` (outside the worktree, so it is never committed).
- Issue title: `[<feature-id>] <feature title from feature_list.json>`.
- PR: head `feature/<feature-id>` into `base_branch`, title `[<feature-id>] <feature title>`.

Reuse lookup before any creation (read-only):

- Issue: `gh issue list --state all --search "[<feature-id>] in:title"`; reuse the issue whose title starts with `[<feature-id>]`; create only if none exists.
- Worktree and branch: `git worktree list --porcelain` and `git branch --list "feature/<feature-id>"`; reuse when present; `git worktree add` only if absent. If the branch exists without a worktree, attach it with `git worktree add <worktree> feature/<feature-id>` (no `-b`).
- PR: `gh pr list --state all --head "feature/<feature-id>" --base <base_branch>`; reuse when present; create only in `publish` and only if absent.

## Session Command

One headless Claude Code session per worktree, launched from the worktree directory so that it loads the worktree's `AGENTS.md`, `.claude/skills/` and `.claude/agents/`:

```bash
cd "<worktrees-root>/<feature-id>" && \
claude -p \
  --permission-mode auto \
  --name "feature/<feature-id>" \
  --output-format json \
  "Use the feature-flow skill for <feature-id> only, until accepted. You are on branch feature/<feature-id> in a dedicated worktree: follow AGENTS.md, run ./init.sh first, do not switch branches, do not push, do not touch other features. Finish with the feature-flow handoff (Qué se ha hecho, Cómo probarlo, Validación, Commit, Siguiente)." \
  > "<worktrees-root>/<feature-id>.session.json" 2>&1
```

- Run each session as a background process so several features progress concurrently; the orchestrator waits for completion notifications instead of polling in a sleep loop.
- `--permission-mode auto` lets the session edit files and run `npm`/`git` without interactive prompts while keeping the classifier guardrails. If the user's environment does not allow it, use `--permission-mode acceptEdits` together with a project allowlist in `.claude/settings.json`; never use `bypassPermissions` unless the user explicitly asks for it.
- The session command is part of the report (`session` field) so the human can rerun or resume it (`claude --resume` from the worktree).

## Mode: plan (planificar)

Read-only. Produce the plan report only.

1. Resolve inputs; read `git show <base_branch>:feature_list.json`, `PROGRESS.md`, git state (`git status --porcelain`, `git rev-parse <base_branch>`, `git worktree list --porcelain`, `git branch --list`, `git remote get-url origin`) and gh state (`gh auth status`, issue and PR lookups). Never `git fetch`.
2. Evaluate the four preconditions per feature. For blocked features, report the missing `accepted` dependency ids.
3. Planned base SHA = current `git rev-parse <base_branch>` (`execute` will refresh it from `origin/<base_branch>`; say so if they may differ).
4. For each ready feature, resolve reuse targets (issue, worktree, branch, PR) and the planned session command.
5. Warn about shared-file conflicts: every feature branch edits `feature_list.json` and `PROGRESS.md`, so parallel PRs will conflict on those files after the first merge (see Conflicts).
6. Emit the output report with status `planned` and `pr: none` (or the existing PR URL if one is reused). Nothing is created.

## Mode: execute (ejecutar)

1. Run the precondition gate. Split the request into ready and blocked features and report both lists; continue with ready features only.
2. Fix the common base SHA: `git fetch origin <base_branch>` then `base_sha=$(git rev-parse origin/<base_branch>)`. Every new worktree branches from this exact SHA. Reused worktrees keep their branch; report their actual merge base.
4. For each ready feature, independently:
   1. Reuse or create the issue (lookup first). Body: feature id, `user_visible_behavior`, `depends_on`, `verification` list from `feature_list.json`, and the branch name.
   2. Reuse or create the worktree and branch from `base_sha`: `git worktree add "<worktrees-root>/<feature-id>" -b feature/<feature-id> <base_sha>`.
   3. Launch exactly one background session with the Session Command. Never two features in one session. Different features use different worktrees and different sessions; they may run concurrently because the environments are independent.
   4. When the session ends, collect the outcome from the worktree, not from the session's claims: status of the feature in `<worktree>/feature_list.json`, `git -C <worktree> log --oneline <base_sha>..HEAD`, `git -C <worktree> status --porcelain` (must be clean after an accept), and the validator verdict (`accept` / `revise` / `block`) from the session output.
   5. Update the issue with a comment carrying status, commit and evidence summary.
   6. If the feature ended `accepted`, publish it right away with the steps of Mode: publish (push + PR). Features that ended `revise`/`block` or with a dirty worktree are not published.
4. Emit the output report. Features ending in `block` or with a dirty worktree are reported with the blocker and left as they are for the human.

## Mode: publish (publicar)

1. Acceptance gate: every feature must be `accepted` in `git show feature/<feature-id>:feature_list.json`, with a `complete <feature-id>` commit on the branch and a clean worktree. If any is not, refuse that feature: without acceptance there is no publish. `passing` does not qualify.
2. `git push -u origin feature/<feature-id>` (never `--force`, never to `base_branch`).
3. Reuse or create the PR into `base_branch`:
   - `gh pr create --base <base_branch> --head feature/<feature-id> --title "[<feature-id>] <title>" --body-file <tmp>` with a Spanish body: summary of the accepted behavior, `Cómo probarlo` (`./init.sh` plus manual steps from the feature-flow handoff), validator verdict and evidence, commit list, and `Closes #<issue>` so the human merge closes the issue.
   - The temporary body file lives outside the repository (scratchpad or `<worktrees-root>`).
4. Check mergeability with `gh pr view <pr> --json mergeable,mergeStateStatus`; if it is `CONFLICTING`, apply Conflicts.
5. Never merge. Report the PR URL per published feature.

Running `publish` again on already published features refreshes them: it pushes new local commits and resolves conflicts. It is how the orchestrator keeps open PRs mergeable after the human merges another one.

## Conflicts

Parallel features always touch `feature_list.json` and `PROGRESS.md` (and sometimes shared files such as i18n catalogs or `src/db/`). After the human merges one PR, the remaining ones may become `CONFLICTING`.

- The skill resolves conflicts itself so that the human only reviews and merges, and never by force push or rebase of a pushed branch:
  1. In the feature worktree: `git fetch origin <base_branch>` and `git merge origin/<base_branch>` (a normal merge commit).
  2. Harness files: `feature_list.json` keeps every other feature's entry from `<base_branch>` and this feature's entry from the branch; `PROGRESS.md` keeps both session entries in date order and the "Estado verificado actual" / "Pendientes" content of both sides; `docs/evidence/` and specs never overlap between features.
  3. Product code conflicts (`src/`, `app/`, i18n catalogs, migrations): resolve them, then run the `feature-flow` validator role again for this feature before pushing; if it does not return `accept`, stop and report `published (conflict)`.
  4. Run `./init.sh`; only if it exits 0, push normally and report `published` with the merge commit.
- If a conflict cannot be resolved with confidence, leave the branch unpushed and report `published (conflict)` with the files; that is the one case that needs the human beyond review.
- To reduce conflicts, prefer merging features one by one in `feature_list.json` order and rerun `publish` after each merge.

## Output Report

Header: mode, repository, base branch, base SHA, reused vs created artifacts, ready vs blocked lists.

Per feature, one row/block with exactly these fields:

- `feature`: feature id.
- `issue`: issue URL, or `none` / `planned`.
- `session`: the session command (worktree path + `claude -p ...`), or `none` in plan mode for blocked features.
- `branch`: `feature/<id> @ <base_sha>`.
- `status`: gate verdict or feature status: `blocked`, `planned`, `in_progress`, `passing`, `accepted`, `published`, `published (conflict)`, `refused`.
- `commit`: hash and subject, or `none`.
- `evidence`: verification or acceptance summary.
- `pr`: PR URL when a PR exists or was published, otherwise `none`.

End with the human next steps: which PRs to review and merge, in what order, and which blocked features become ready after those merges.
