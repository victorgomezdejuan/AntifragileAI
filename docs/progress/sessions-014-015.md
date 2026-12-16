# Archived session log (014–015)

Verbatim copy of sessions 014–015 from `PROGRESS.md` (2026-12-02), archived on 2026-12-02 when the log exceeded 5 sessions. Risks that remain open are consolidated in `PROGRESS.md`, section "Open items and risks".

### Session 014

- Date: 2026-12-02
- Goal: add the `github-flow` skill (source: `devexpert-io/ai-expert-project`, `.agents/skills/github-flow`) adapted to this repo. Tooling only; no feature changes status.
- Done: `.claude/skills/github-flow/SKILL.md` adapted: headless Claude Code sessions (`claude -p --permission-mode auto`) instead of `opencode run`; worktrees root derived from the main checkout with `git rev-parse --git-common-dir` (`../AntifragileAI-worktrees/<id>`, also works from `.claude/worktrees/`); dependencies read from `main:feature_list.json`; independent environment per worktree (own `node_modules`, `./init.sh`, no `expo start`); issues/PRs in Spanish with no Dilemma content, with `Closes #<issue>`; conflicts section (`feature_list.json` and `PROGRESS.md` in parallel). `references/evals.md` with real features (`evaluation-screen` blocked by `facts-manual-form`; `facts-manual-form` + `llm-proxy-extraction` ready; `dilemma-discard` rejected in publish) and a new eval for invocation from a Claude worktree. `AGENTS.md`: "Multi-feature flow on GitHub" section.
- Verification run: resolution of `<worktrees-root>` from a Claude worktree -> `C:/Training/DevExpert/AntifragileAI-worktrees`; eval states checked with `git show main:feature_list.json`. `./init.sh` exit 0 (npm ci + typecheck + lint + 30 suites / 599 tests). Skill evals not run: the repo has no `origin` remote and `gh` is not authenticated.
- Blocker for using `github-flow`: the GitHub repository must be created, `origin` added, `main` pushed and `gh auth login` run (manual user actions).
- Next step: after the manual actions, `github-flow` in `plan` mode for `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction` and `delete-all-data` (the four ready features).

### Session 015

- Date: 2026-12-02
- Goal: review skills and harness and fix whatever does not fit this repo. Tooling only; no feature changes status.
- Done: `scripts/check-feature-list.mjs` (integrity of `feature_list.json`), and `init.sh` runs it and reinstalls with `npm ci` if `package-lock.json` is newer than `node_modules`. Skills `feature-spec`, `feature-implementer`, `feature-validator` and `feature-flow` free of leftovers from another project (pnpm, Next.js, `docs/product-brief.md`, `docs/validations/`, `bootstrap-nextjs-shell.md`); flow coverage = `renderRouter` tests + Android emulator smoke; "Product Rules Impact" and "Negative Checks" sections in the spec template; "Product Rules Gate" in the validator; rubric aligned with the `accepted` status; security checklist rewritten for the app (Dilemma content on the device, sealing, LLM proxy, crisis, no false precision). Subagents, `AGENTS.md`, `ARCHITECTURE.md` and `CONSTRAINTS.md` updated.
- Verification run: `./init.sh` exit 0 with a newer `package-lock.json` (runs `npm ci`; check OK 33 features; typecheck and lint clean; 30 suites / 599 tests); second run without `npm ci`. Negative checks on copies (duplicate id, non-existent dependency, cycle, two `in_progress`, `passing` with a non-accepted dependency, invalid status, missing field, broken JSON): all exit 1 with the reason. `init.sh` with `evaluation-screen` in `passing` -> exit 1 before the typecheck; reverted with `git checkout`.
- Unresolved risks: `PROGRESS.md` (~50 KB) and `ARCHITECTURE.md` (file inventory) are long for the agents' context; the `build-brief` and `harness-starter` skills are still generic (discovery phase already closed).
- Next step: `facts-manual-form`.
