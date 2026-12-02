---
name: feature-flow
description: Orchestrate the planner, implementer, and validator workflow for one feature using the project's configured subagents. Use when the user asks to run the feature flow, continue the next available feature, delegate to planner/implementer/validator agents, or move a feature through spec, implementation, and validation.
---

# Feature Flow

Use this skill to let the main agent coordinate the three project subagents:

- `planner` wraps `$feature-spec`.
- `implementer` wraps `$feature-implementer`.
- `validator` wraps `$feature-validator`.

The main agent is the orchestrator. It chooses the next role, launches the right subagent, reviews the result, and keeps the same feature moving until the flow reaches an explicit stop condition.

## Hard Rules

- Work on one feature at a time.
- Do not run planner, implementer, and validator in parallel for the same feature.
- Do not skip roles unless the required artifact already exists and is current.
- Do not implement work in the main agent while a subagent owns that role.
- Subagents do not create commits. The main orchestrator owns final staging and commit after validator acceptance.
- Do not treat `passing` as accepted. `passing` means implementer self-verification passed; validator `accept` is independent.
- After validation returns `accept`, persist acceptance by changing the selected feature status in `feature_list.json` from `passing` to `accepted` and appending concise evidence that names the independent validator acceptance.
- If validation returns `revise`, route the repair brief back to `implementer` for the same feature.
- After a `revise` repair, route the same feature back to `validator`; do not stop after the repair unless the user explicitly asked for a single role step.
- If validation returns `block`, stop and report the blocker.
- After validation returns `accept`, stage only the accepted feature's changes and create a Conventional Commit before selecting or reporting the next feature.
- After every accepted feature pass, the main orchestrator must report what changed and how the user can try it locally. The implementer supplies raw verification notes, the validator checks they are real, and the orchestrator presents the final user-facing testing steps after the commit.
- Push the feature branch and open its PR after the accepted commit (see Publish On Acceptance); never push to `main`, never force push, never merge. Inside a `github-flow` worktree, do not push: the `github-flow` orchestrator publishes.

## Inputs To Read First

1. `../../../AGENTS.md`
2. `../../../PROGRESS.md`
3. Feature state via `node scripts/features.mjs` (`summary`, `next`, `ready`, `show <id>`); open `../../../feature_list.json` only to edit the selected entry
4. `../../../docs/specs/<feature-id>.md` if present
5. Current branch and git status (`git rev-parse --abbrev-ref HEAD`, `git status --short`)

Before launching any role, run `./init.sh` once. If it fails on the base state, stop and report it: the baseline must be green before new work starts (`AGENTS.md`, "Flujo de arranque").

When this skill runs inside a `github-flow` worktree, the branch is `feature/<feature-id>`: work only on that feature, commit on that branch, never switch branches and never push.

Outside `github-flow`, once the feature is selected and before launching any role: if the current branch is `main`, create and switch to `feature/<feature-id>` from an up-to-date `origin/main` (`git fetch origin main`, `git switch -c feature/<feature-id> origin/main`); if `feature/<feature-id>` already exists, switch to it. Never work or commit on `main`.

## Feature Selection

If the user provides a feature id, use that feature.

If no feature id is provided, select in this order:

1. A feature with status `in_progress`.
2. The first `passing` feature in `feature_list.json` order; `passing` always means implemented and self-verified but not independently accepted.
3. The first feature whose status is neither `passing` nor `accepted` in `feature_list.json` order whose `depends_on` prerequisites are satisfied and that already has a spec.
4. The first feature whose status is neither `passing` nor `accepted` in `feature_list.json` order whose `depends_on` prerequisites are satisfied and that has no spec.

A feature is dependency-ready when every id in `depends_on` references a feature whose status is `accepted`. `passing` never satisfies a dependency; `scripts/check-feature-list.mjs` enforces this.

If no unfinished feature is dependency-ready, report the blocking dependency ids instead of selecting a later blocked feature. When the user asks what can run in parallel, list all dependency-ready unfinished features in `feature_list.json` order.

## Role Selection

For the selected feature:

0. If the feature status is `accepted`, report that the feature is already planned, implemented, and accepted; select the next available feature if the user asked to continue.
1. If `../../../docs/specs/<feature-id>.md` is missing or stale, run `planner`.
2. Else if the feature is neither `passing` nor `accepted`, run `implementer`.
3. Else if the feature is `passing`, run `validator`.

Validation results are recorded as concise evidence lines in the feature's `evidence` array in `feature_list.json` (prefixed with the date and "validator (independiente)") and in the feature's session entry in `../../../PROGRESS.md`. This repo does not use a separate `docs/validations/` folder.

## Configured Subagents

Launch the project subagents configured for the active agent runtime.

Send only dynamic handoff context:

- repository path,
- selected feature id,
- selected role,
- spec path when applicable,
- validator repair brief when applicable,
- expected output summary.

Do not duplicate the subagent role prompts in this skill. The stable role instructions live in the configured subagent files.

## Orchestration Loop

Default behavior for this skill is until-accepted mode for one selected feature. Do not stop after a planner, implementer, or repair step while the next required role is clear.

Mode summary: until-accepted is the default full pipeline for one feature; one-step runs a single role only when explicitly requested; next-feature only selects and reports after an accept, never auto-starts.

- Until-accepted mode: run planner -> implementer -> validator sequentially for one feature, stopping only when the validator returns `accept`, the validator returns `block`, or a subagent cannot continue.
- Repair loop: if validator returns `revise`, run `implementer` with the repair brief, then run `validator` again for the same feature.
- One-step mode: run only the next required role and report the result only when the user explicitly asks for a single step, dry run, preview, or next-role-only execution.
- Next-feature mode: after accept, select the next feature and report the next required role; do not start it unless asked.

## Commit On Acceptance

Creating the commit is the main orchestrator's final step after the validator returns `accept`; subagents never commit (see Hard Rules). The orchestrator must commit the accepted feature before reporting the flow complete.

1. Run `git status --short` and inspect the relevant diff.
2. Persist acceptance by updating `feature_list.json` for the selected feature to status `accepted` and appending concise validator evidence, plus a short validation line in `../../../PROGRESS.md`. Then archive the detailed evidence: move the feature's `verification` list and full `evidence` array verbatim to `../../../docs/evidence/<feature-id>/evidence.md` (same layout as the existing files), keep only the validator line in `evidence`, and add `"evidence_file": "docs/evidence/<feature-id>/evidence.md"` right after `evidence`. Update "Estado verificado actual" (accepted features, next ready feature). Run `node scripts/check-feature-list.mjs` to confirm the list is still consistent: it fails if an `accepted` feature has no `evidence_file`, so acceptance and archiving go in the same commit.
3. Identify the files changed for the accepted feature, including required harness/docs/evidence updates.
4. Stage only those files. Do not stage unrelated user or other-agent changes.
5. Create one Conventional Commit, using a message that names the feature. Prefer:
   - `feat: complete <feature-id>` for user-visible product/platform features,
   - `docs: complete <feature-id>` for documentation-only features,
   - `chore: complete <feature-id>` for workflow/tooling-only features.
6. If the accepted feature's changes cannot be isolated from unrelated work, stop and report the commit blocker instead of making a mixed commit.
7. Publish it as described in Publish On Acceptance (skipped inside a `github-flow` worktree).
8. After the commit succeeds, select the next available feature and report the next required role. Do not start the next feature unless asked.

## Publish On Acceptance

Outside a `github-flow` worktree, after the accepted commit the orchestrator publishes without asking; the human only reviews and merges.

1. Push: `git push -u origin feature/<feature-id>` (never `--force`, never to `main`).
2. Reuse or create the PR into `main` (`gh pr list --head feature/<feature-id> --state all` first). Title `[<feature-id>] <feature title>`, Spanish body written to a temporary file outside the repo: what changed, `Cómo probarlo`, validator verdict and the checks that ran, commits. Reference the feature's GitHub issue with `Closes #<n>` if one exists. No Dilema content or personal data.
3. Check `gh pr view <pr> --json mergeable,mergeStateStatus`; if it is `CONFLICTING`, resolve it as in `../github-flow/SKILL.md` ("Conflicts") and push again.
4. Never merge, never enable auto-merge, never approve. Include the PR URL in the handoff.

## Final User Handoff

After a validator `accept` and successful commit, the main orchestrator must give a concise user-facing handoff. Do not delegate this final handoff to a subagent.

The handoff headings below are intentionally in Spanish: the skill is written in English, but the final handoff is addressed to the Spanish-speaking user.

Include:

- `Qué se ha hecho`: 2-5 bullets summarizing the accepted behavior, not internal noise.
- `Cómo probarlo`: the automatic command, usually `./init.sh`, plus concrete manual/local steps when the feature has observable behavior. Prefer commands the user can run directly. If manual testing needs the Android emulator, Expo Go, `npx expo start` or a specific port, state that explicitly.
- `Validación`: validator verdict and the most relevant checks/smokes that actually ran.
- `Commit`: hash and Conventional Commit message.
- `PR`: URL of the PR to review and merge (or "publicará `github-flow`" inside its worktree).
- `Siguiente`: next feature id and next required role/action.

When no meaningful manual test exists, say so and explain the closest verification command. Do not invent product behavior that was not implemented.

## Reviewing Subagent Results

After a subagent returns:

- verify the expected artifact exists or the expected verdict is present,
- check that the subagent stayed in role,
- check for obvious missing state updates,
- summarize the next action.

Do not redo the subagent's work unless it clearly failed or the user asks.

## Output Summary

Report:

- selected feature id,
- role executed,
- subagent used,
- artifact or files produced/updated,
- verification or verdict summary,
- user-facing summary of what changed,
- user-facing instructions for how to test the accepted feature locally,
- commit hash and commit message when a commit was created,
- next required role/action.
