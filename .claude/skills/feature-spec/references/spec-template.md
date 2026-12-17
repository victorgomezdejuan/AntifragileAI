# Feature Implementation Spec Template

Use this structure for `../../../../docs/specs/<feature-id>.md`.

```md
# Feature Implementation Spec: <feature title>

## Source Feature

- `id`: <feature-id>
- `area`: <area>
- `depends_on`: <feature ids this feature depends on>
- `status`: <status at planning time>
- `source`: `feature_list.json`

## Goal

<One or two paragraphs describing the outcome this feature must enable.>

## Non-Goals

- <Behavior or technical work explicitly outside this slice.>
- <Adjacent feature that must not be pulled in.>

## Job Story

When <situation/context>,
I want to <motivation/action>,
so I can <expected outcome>.

## Users And Permissions

- <Actor/role>: <allowed behavior and constraints>

## Acceptance Scenarios

### Scenario 1: <happy path name>

Given <initial state>
When <user/system action>
Then <observable result>

### Scenario 2: <edge/error path name>

Given <initial state>
When <user/system action>
Then <observable result>

## Repository Research

### Files Inspected

- `<path>` — <why it matters>

### Existing Patterns To Follow

- <Pattern, convention, command, or architectural choice found in the repo.>

### Current Gaps

- <Missing app infrastructure, missing command, missing table, unknown integration, etc.>

## Technical Approach

<Describe the implementation strategy at a high enough level that another agent can execute it without re-planning.>

## Expected File Changes

- `<path>` — create/modify; <reason>
- `<path>` — create/modify; <reason>

If paths are provisional because the app is not bootstrapped yet, say so explicitly.

## Visual Design Impact

- UI involved: yes/no
- Design source: `../../../../DESIGN.md` / existing design asset / not applicable
- Screens or states affected: <list>
- New design artifact required: yes/no — <reason>

If UI is involved, follow `../../../../DESIGN.md` and identify any feature-specific visual states the implementer must handle. If `../../../../DESIGN.md` is missing but needed, mark it as a planning gap rather than letting the implementer invent a visual style.

## Durable Documentation Impact

- `../../../../ARCHITECTURE.md`: create/update/not needed — <reason>
- `../../../../CONSTRAINTS.md`: create/update/not needed — <reason>
- `../../../../AGENTS.md`: update/not needed — <reason>
- Other docs: <path or none> — <reason>

Use these rules:

- Update `../../../../AGENTS.md` only when the agent workflow, startup path, or repo-wide operating rules change.
- Create or update `../../../../ARCHITECTURE.md` when this feature establishes or changes domains, layers, runtime surfaces, dependency direction, adapters/providers, or other architectural boundaries.
- Create or update `../../../../CONSTRAINTS.md` when this feature introduces a durable MUST/MUST NOT rule that future agents must obey.
- Avoid duplicating product behavior already captured in discovery docs unless the implemented behavior changes the source of truth.

## Product Rules Impact

Mark each non-negotiable rule from `../../../../AGENTS.md` as applies / not applicable, and for each one that applies say how the feature respects it and which test guards it:

- Heuristic Engine deterministic, pure TypeScript; the LLM only extracts and drafts, never classifies: <applies/n.a.>
- No Ventana committed without Pre-mortem, Containment Plan and bounded L_max: <applies/n.a.>
- Sealed Reasoning immutable and hidden until the Actual Outcome is recorded: <applies/n.a.>
- No invented probabilities or system "% confidence": <applies/n.a.>
- Dilemma content never leaves the device; the proxy never logs request bodies: <applies/n.a.>
- Crisis signals interrupt the flow and show help resources: <applies/n.a.>
- All UI text through i18n in ES and EN: <applies/n.a.> — new keys: <list or none>

Also list the `../../../../CONSTRAINTS.md` rules the feature touches (e.g. `Clock`, SQL parameters, migrations, `ENGINE_VERSION`, AsyncStorage keys).

## Implementation Plan

1. <First implementation step.>
2. <Second implementation step.>
3. <Final integration/update step.>

## Implementation Tasks

- [ ] <Small executable task.>
- [ ] <Small executable task.>
- [ ] <Small executable task.>

## Verification Plan

- <Command or manual scenario to run.>
- <Expected result.>
- Standard gate: `./init.sh` (feature_list.json check + `npm run typecheck` + `npm run lint` + `npm test`).
- Flow coverage: if this feature changes user-visible behavior, navigation or a data flow, add or update a `renderRouter` integration test (Jest + `@testing-library/react-native`, under `src/`) and name it here. If unit coverage is enough, state why.
- Device smoke: Android emulator + Expo Go (`npx expo start --go --android`) steps, in ES and EN when there is UI, with screenshots saved to `docs/evidence/<feature-id>/`. State that iOS is not verified.

### Negative Checks

Deliberate breakages the implementer applies, runs, sees fail and reverts (record the number of failing tests for each):

1. <breakage> -> <test(s) that must fail>
2. <breakage> -> <test(s) that must fail>

For `init.sh`, be explicit:

- `./init.sh` should execute the non-blocking standard gate for the current repo state.
- `./init.sh` must not start long-running processes such as `npx expo start`, Metro or emulators.
- It may print manual follow-up commands after the non-blocking checks pass.

## Evidence To Capture

- <Command output, screenshot, test name, log line, or manual result to record in `feature_list.json` or `../../../../PROGRESS.md`.>

## Validator Checklist

- [ ] Implementation stays within this feature's scope.
- [ ] Acceptance scenarios pass.
- [ ] Verification evidence is present.
- [ ] Flow coverage (`renderRouter` integration test) was added/updated when the feature has an observable user flow, or the spec explains why it is not needed.
- [ ] Negative checks fail as described and the tree is identical after reverting them.
- [ ] Every applicable product rule from `AGENTS.md` is respected and guarded by a test.
- [ ] Guard tests were not relaxed or deleted.
- [ ] `feature_list.json` and `../../../../PROGRESS.md` were updated correctly.
- [ ] No unrelated product behavior or extra feature work was added.
```
