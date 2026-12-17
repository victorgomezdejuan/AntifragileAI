---
name: feature-spec
description: Create an implementation-ready specification for one feature from feature_list.json. Use when the user asks to plan a feature, create a feature spec, apply lightweight SDD/spec-driven development, prepare work for another implementation agent, or generate specs/tasks/technical plan from the feature list. If no feature id is provided, select the first dependency-ready feature in feature_list.json order that is neither passing nor accepted.
---

# Feature Spec

Use this skill to turn one harness feature into an implementation-ready contract for another agent. The output is not a PRD and not implementation code. It is a planning artifact that lets a future implementation session execute with minimal rediscovery, and lets a later validation session judge the result.

## Hard Rules

- Plan exactly one feature per run.
- Do not implement code.
- Do not modify application source files.
- Do not generate specs for every feature unless the user explicitly asks after this skill finishes.
- Create or update only `../../../docs/specs/<feature-id>.md` by default.
- If the feature id is not provided, select the first feature in `feature_list.json` order whose status is neither `passing` nor `accepted` and whose `depends_on` prerequisites are satisfied.
- If a feature is too broad to plan cleanly, stop and recommend splitting it in `feature_list.json` instead of producing a vague spec. Rough signal: it needs more than one data model plus one user flow, or the spec would clearly exceed the 100-250 line target.
- Treat the spec as a contract between agents: planner -> implementer -> validator.
- Prefer concrete repository findings over assumptions. If something was not inspected, say so.

## Inputs To Read First

1. `../../../AGENTS.md` (including its non-negotiable product rules)
2. `../../../PROGRESS.md`
3. The selected entry via `node scripts/features.mjs show <feature-id>` (and `ready` to pick one); do not load the whole `../../../feature_list.json`
4. Existing feature spec if present: `../../../docs/specs/<feature-id>.md`
5. Durable rules: `../../../ARCHITECTURE.md` and `../../../CONSTRAINTS.md` (every MUST/MUST NOT rule that the feature touches must be named in the spec). For the modules the feature touches, also read their section in `../../../docs/architecture/modules.md`.
6. Product/discovery docs as needed:
   - `../../../CONTEXT.md` (domain language: use its terms in code, UI keys and the spec)
   - `../../../docs/build-brief.md`
   - `../../../docs/domain-model.md` (entities, Heuristic Engine rules, state machines)
   - `../../../docs/technical-discovery.md` when the feature touches stack, persistence, LLM proxy, notifications, i18n, tests or observability
   - `../../../DESIGN.md` and `../../../docs/design/source/stitch/` when the selected feature has UI or visual behavior
   - `../../../docs/risks-and-open-questions.md` (open questions the feature must decide or leave explicit)
7. Existing application files relevant to the selected feature. Inspect enough of the repo to identify expected file changes, patterns, commands, and risks.

If `feature_list.json` is missing or `node scripts/check-feature-list.mjs` fails, stop and report it: the harness is broken and must be repaired before planning.

## Workflow

### 1. Select The Feature

Use a user-provided feature id when present. Otherwise, choose the first feature in `feature_list.json` order with status other than `passing` or `accepted` whose `depends_on` prerequisites are satisfied. Prefer an `in_progress` feature over a `not_started` feature if one exists.

A dependency is satisfied when the referenced feature id exists and has status `accepted`. `passing` never satisfies a dependency; `scripts/check-feature-list.mjs` enforces this. If the first unfinished features are blocked by dependencies, skip them only when looking for a later dependency-ready feature; report the skipped blockers in the summary.

Before planning, verify the feature has enough scope information: `id`, `title`, `user_visible_behavior`, `depends_on`, and `verification`. If not, improve the feature entry only if the user explicitly asked for feature-list maintenance; otherwise stop and report the missing fields.

### 2. Research The Repository

Investigate how to implement the selected feature in this specific repo:

- current app/framework state,
- existing routes, components, modules, tests, scripts, or conventions,
- relevant data models and migrations,
- relevant API boundaries,
- relevant auth/permission patterns,
- verification commands available today,
- flow-level coverage available today: Jest + `@testing-library/react-native` integration tests with `renderRouter` over `./app` (see `src/__tests__/`) are this repo's persistent user-flow tests; there is no Detox/Maestro E2E harness,
- manual device checks: Android emulator + Expo Go (`npx expo start --go --android`; plain `npx expo start` targets the development build since `release-build-config`), screenshots under `docs/evidence/<feature-id>/`; iOS cannot be verified (no macOS),
- existing guard tests the feature must keep green (`no-hardcoded-colors`, `no-hardcoded-ui-strings`, i18n `catalogs`, engine `purity`, `no-db-time-defaults`),
- gaps caused by missing infrastructure (LLM proxy, notifications, etc.).

Record inspected files in the spec. Do not pretend to have inspected files that do not exist.

### 3. Write The Feature Implementation Spec

Create or update `../../../docs/specs/<feature-id>.md` using `references/spec-template.md`. For a sense of the right level of detail, look at an existing accepted spec such as `../../../docs/specs/dilemma-draft-capture.md` (UI + persistence) or `../../../docs/specs/engine-reversibility-rule.md` (pure engine rule). Write the spec in English, the repository's document language.

The spec must include:

- source feature metadata,
- goal and non-goals,
- job story or user story,
- acceptance scenarios in Given/When/Then style,
- repository research,
- technical approach,
- expected file changes,
- visual design impact when UI is involved,
- durable documentation impact,
- product rules impact (which non-negotiable rules from `AGENTS.md` apply and how the feature respects them),
- i18n impact (new `t()` keys in ES and EN) when there is UI text,
- negative checks: deliberate breakages the implementer must apply, see fail and revert (as in the accepted specs),
- implementation plan,
- implementation tasks,
- verification plan,
- evidence to capture,
- validator checklist.

Keep the spec concise but operational. A good default target is 100-250 lines. If it grows far beyond that, the feature may need splitting.

### 4. Quality Gate

Before finishing, check:

- A future implementer can identify exactly what to build without reading this chat.
- A future validator can decide whether the implementation satisfies the spec.
- The plan names concrete files or directories where possible.
- The tasks are ordered and executable.
- Verification includes commands or manual checks available in the repo's current state.
- If the feature changes user-visible behavior, navigation or a data flow, the verification plan adds/updates a `renderRouter` integration test for the flow and names the emulator smoke steps and screenshots to capture, or explicitly justifies why unit coverage is enough.
- The product rules impact is explicit: engine determinism, Ventana gate, sealed reasoning, no invented probabilities, on-device Dilemma content, crisis interruption and i18n are each marked applies/not applicable.
- For shell scripts such as `init.sh`, the spec states whether the script must execute checks, print guidance, start services, or provide modes. The default harness rule is: `init.sh` executes non-blocking startup/verification checks and must not start long-running processes (`expo start`, Metro, emulators).
- Durable documentation impact is explicit: `../../../ARCHITECTURE.md`, `../../../CONSTRAINTS.md`, `../../../AGENTS.md`, and other durable docs are each marked create/update/not needed with a reason.
- Non-goals prevent scope creep.
- Unknowns are explicit and do not hide blocking ambiguity.

If the spec fails this gate, revise it before reporting completion.

## Output Summary

Report:

- selected feature id,
- spec path,
- whether the feature looked correctly sized,
- key implementation risks,
- next suggested action: usually hand the spec to an implementation agent.
