---
name: feature-validator
description: Independently validate one implemented feature against a feature spec file under docs/specs, feature_list.json, PROGRESS.md, and the current diff. Use when the user asks to validate, review, QA, evaluate, or accept/reject a feature after implementation. The skill checks behavior, verification evidence, scope discipline, architecture, security, durable documentation, and handoff readiness, then returns accept/revise/block.
---

# Feature Validator

Use this skill after an implementation session. The validator is independent from the implementer: it does not trust self-reported completion and judges the work against repo artifacts and runtime evidence.

## Role Boundary

You are the validator/evaluator, not the planner and not the implementer.

- Do inspect the spec, diff, harness state, and verification evidence.
- Do rerun checks when feasible and useful.
- Do review architecture, security, maintainability, documentation, and scope.
- Do produce a clear verdict: `accept`, `revise`, or `block`.
- Do give concrete, executable repair instructions for every finding that prevents acceptance.
- Do not implement broad fixes during validation unless the user explicitly asks for fixes.
- Do not accept based only on the implementer's confidence or summary.
- Treat `passing` in `feature_list.json` as "ready for validation", not as already accepted. Treat `accepted` as already independently accepted unless the user explicitly asks for revalidation.

## Inputs To Read First

1. `../../../AGENTS.md`
2. `../../../PROGRESS.md`
3. The selected entry via `node scripts/features.mjs show <feature-id>` (a `passing` feature still has its full `evidence` there)
4. Selected feature spec: `../../../docs/specs/<feature-id>.md`
5. Current git status and diff
6. Durable docs if present:
   - `../../../ARCHITECTURE.md` (and `../../../docs/architecture/modules.md` for the modules in the spec)
   - `../../../CONSTRAINTS.md`
   - `../../../DESIGN.md` when the spec or implementation has UI or visual behavior
   - related docs under `docs/`
7. Files changed by the implementation.

If no feature id is provided, choose the feature currently `in_progress`. If none exists, choose the most recently evidenced `passing` feature. Do not choose features whose status is `accepted` unless the user explicitly asks to revalidate them. If ambiguous, ask for the feature id.

## Workflow

### 1. Establish Review Target

Identify:

- selected feature id,
- spec path,
- implementation diff,
- claimed status in `feature_list.json`,
- evidence recorded in `feature_list.json` and `../../../PROGRESS.md`.

Status convention:

- `in_progress`: implementation may still be underway; validate only if the user asks for interim review.
- `passing`: implementer self-verification passed; this is the normal state to validate.
- `accepted`: independent validator acceptance has already been persisted by the main orchestrator.
- validator `accept`: independent acceptance verdict; the main orchestrator should persist it as status `accepted` after the validator reports.

If there is no spec, stop: validation needs a contract.

### 2. Validate Against The Spec

Check:

- goal satisfied,
- non-goals respected,
- acceptance scenarios pass or have convincing evidence,
- expected file changes are present or deviations are justified,
- implementation tasks were completed or explicitly deferred,
- verification plan was followed.

### 3. Rerun Or Inspect Verification

Run the repo standard gate and focused checks when practical. If checks are expensive, unavailable, or require external services, inspect recorded evidence and state what was not rerun.

If `init.sh` exists after a runnable baseline has been created, treat it as the standard non-blocking startup/verification gate. It should execute the relevant checks and fail on errors. If it only prints commands while the repo is already bootstrapped, raise a `revise` finding with a concrete repair brief. It must not start long-running processes such as a dev server.

Use this hierarchy:

1. static/syntax checks (`./init.sh`: feature list integrity, typecheck, lint),
2. unit and `renderRouter` integration tests (`npm test`),
3. the spec's negative checks: rerun at least the most important ones yourself, confirm the named tests fail, revert and confirm the tree is identical,
4. device smoke evidence: review the screenshots in `docs/evidence/<feature-id>/` and the recorded steps; rerun on the emulator only when the evidence is weak or contradictory. Say explicitly what was not rerun (usually iOS and the emulator).

If the feature changes user-visible behavior, navigation or a data flow, verify that a `renderRouter` integration test covers it or that the spec gives a credible reason it was not needed. Missing flow coverage is normally a `revise` finding.

Also check that no guard test was relaxed or deleted (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, i18n `catalogs`, engine `purity`, `no-db-time-defaults`, the exact-keys tests of the Motor rules): compare them with `git diff <base>` and treat any weakening without a spec-level reason as `revise`.

### 3b. Product Rules Gate

Check each non-negotiable product rule in `../../../AGENTS.md` that the spec's "Product Rules Impact" marks as applicable, plus any the diff touches even if the spec missed it. A violation of these rules is at least High and blocks `accept`:

- the Motor Heurístico stays deterministic pure TypeScript and the LLM never classifies,
- no Ventana commits without Pre-mortem, Plan de Contención and bounded L_max,
- the Razonamiento Sellado cannot be edited and is not shown before the Resultado Real,
- no invented probabilities or system "% confidence" in UI, copy or engine output,
- Dilema content stays on device (not in logs, AsyncStorage, route params, error messages, network payloads, notifications or analytics),
- crisis signals interrupt the flow and show help resources,
- every UI string goes through `t()` in ES and EN.

### 4. Review Quality And Risk

Use `references/validation-rubric.md` to evaluate:

- correctness,
- verification evidence,
- scope discipline,
- architecture compliance,
- security/privacy/access-control risk,
- maintainability,
- durable documentation,
- handoff readiness.

Also read and apply `references/security-checklist.md` for a portable feature-scoped security review. Security review should be scoped to the feature, current diff, and directly supporting files, not a full repository audit unless requested.

### 5. Check Durable Documentation

Validate the spec's `Durable Documentation Impact` section:

- required docs were created/updated,
- unnecessary docs were not created,
- `../../../AGENTS.md` stayed short and router-like,
- `../../../ARCHITECTURE.md` captures durable boundaries without becoming a file inventory, and per-module detail was updated in `../../../docs/architecture/modules.md` for the modules changed,
- `../../../CONSTRAINTS.md` uses operational MUST/MUST NOT rules rather than vague preferences,
- docs do not contradict the implemented behavior.
- UI or visual changes follow `../../../DESIGN.md` tokens when the feature involves product screens or generated design assets.
- domain terms follow `../../../CONTEXT.md`.
- `../../../PROGRESS.md` gained a concise session entry, with detailed evidence in `feature_list.json` rather than in the log, and "Pendientes y riesgos abiertos" reflects what the feature closed or opened.

### 6. Produce Verdict

Return one of:

- `accept`: feature satisfies the spec, verification evidence is adequate, and harness/docs are consistent.
- `revise`: feature is close but needs specific fixes; list required changes.
- `block`: validation cannot continue or the implementation is fundamentally unsafe/wrong; list blocker and required next action.

For each finding that leads to `revise` or `block`, include:

- severity,
- evidence,
- why it matters,
- required change,
- suggested implementation steps,
- verification after fix.

If the verdict is `revise`, also include an `Implementation Repair Brief` that can be handed directly to the implementer. It should be ordered, scoped, and executable without this chat.

Do not mark final acceptance in files unless the user explicitly asks. In normal feature-flow orchestration, the main orchestrator persists validator `accept` by setting the feature status to `accepted` in `feature_list.json` and recording concise evidence. If you are run directly as validator, return the verdict and recommended state update instead of editing files.

## Output Summary

Report:

- verdict,
- feature id and spec path,
- checks rerun and results,
- findings by severity,
- implementation repair brief when the verdict is `revise` or `block`,
- security assessment summary, including whether the security checklist found no relevant issues, notes, or blocking findings,
- documentation/harness state assessment,
- required follow-up if any.
