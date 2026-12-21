# Feature Implementation Spec: The Initial Confidence input shows "out of 100" instead of a percent sign

## Source Feature

- `id`: commit-confidence-no-percent
- `area`: decision
- `depends_on`: commit-canica-decision (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json`

## Goal

On `/commit/[id]` the Initial Confidence field is followed by the static suffix "de 100" (ES) / "out of 100" (EN) instead of `%`. The user's figure is the same whole number 0–100 as today; only the unit shown changes, so it reads like the rest of the app ("72 de 100" in Calibration, "N out of 100" in the Blind Review reveal) and does not look like a computed probability (Taleb: distrust of false precision). Closes the open item "Commit screen (`commit-canica-decision`, seen on the emulator in session 047)" in `PROGRESS.md`.

Both commit paths (Canica and Ventana) render the same `CommitCanicaScreen` from `app/commit/[id].tsx`, so one change covers both. After the change the commit screen shows no `%` at all.

## Non-Goals

- No change to `parseConfidence`, `COMMIT_LIMITS`, validation codes or error messages (`confidence_missing` / `confidence_invalid` already say "de 0 a 100" / "from 0 to 100").
- No change to the stored value (`decision.initial_confidence`, integer 0–100), no migration, no `ENGINE_VERSION` change.
- No change to the label (`CONFIANZA INICIAL` / `INITIAL CONFIDENCE`), hint or accessible name (`commit.confidence.a11y`).
- No slider, stepper or default value; the field stays empty by default.
- No change to the reveal, Calibration, history or any other screen (they already use "de 100" / "out of 100").
- No edits to historical specs (`docs/specs/commit-canica-decision.md` keeps its original `%` wording as a record).

## Job Story

When I write how confident I am that my Success Criterion will be met,
I want the field to read "de 100" like the rest of the app,
so I don't mistake my own rough figure for a precise probability.

## Users And Permissions

- Local user (only actor): types an integer 0–100 on `/commit/[id]` for a Canica or a Ventana Dilemma. No permission changes.

## Acceptance Scenarios

### Scenario 1: Canica commit in Spanish

Given an evaluated Canica Dilemma and the app in Spanish
When the user opens `/commit/[id]`
Then the Initial Confidence card (`commit-confidence`) shows the empty input followed by the text "de 100" (`commit-confidence-suffix`)
And no visible text on the screen contains `%`.

### Scenario 2: Canica commit in English

Given the same Dilemma and the app in English
When the user opens `/commit/[id]`
Then the suffix reads "out of 100" and no visible text on the screen contains `%`
And committing with "70" still stores `initial_confidence = 70`.

### Scenario 3: Ventana commit (shared input)

Given an evaluated Ventana Dilemma, in ES and in EN
When the user opens `/commit/[id]` and picks an Option
Then the suffix is "de 100" / "out of 100" and no visible text contains `%` (including the Ventana gate fields).

### Scenario 4: Barbell, Experiment and Ruin block states

Given the commit screen with the Barbell section, the expanded Experiment card, or the Ruin block
When the screen is rendered
Then no visible text contains `%` (previously the only allowed `%` was the Confidence suffix).

### Scenario 5: Validation unchanged

Given an empty or invalid Confidence ("abc", "101")
When the user tries to seal
Then the same `confidence_missing` / `confidence_invalid` messages appear and nothing is written.

## Repository Research

### Files Inspected

- `src/decision/components/CommitCanicaScreen.tsx` (lines ~409–425, styles `monoValue`, `confidenceRow`, `confidenceField`) — renders `t('commit.confidence.suffix')` in a `Text` next to the `TextField` (`commit-confidence-input`); used by both paths.
- `app/commit/[id].tsx` — the only route rendering `CommitCanicaScreen` (Canica and Ventana).
- `src/i18n/locales/es.ts:408-413`, `src/i18n/locales/en.ts:405-410` — `commit.confidence.{label,hint,a11y,suffix}`; `suffix: '%'` in both. These are the only `%` in the catalogs.
- `src/__tests__/commit-canica.test.tsx` — scenario 1 (ES, line ~126) and scenario 9 EN (line ~357) are where the new assertions go; it has the `allText()` helper.
- `src/__tests__/commit-ventana.test.tsx:406-411`, `commit-barbell.test.tsx:401-407`, `commit-experiment.test.tsx:248`, `commit-ruin-block.test.tsx:189-190` — currently assert `allText().filter(t => t.includes('%'))` equals `['%']`; they must become `[]`.
- `src/__tests__/full-cycle.test.tsx:429,441` — asserts no `%` on reveal and Calibration; unaffected.
- `CONSTRAINTS.md` lines 45 and 54 — reveal shows Confidence "as 'N out of 100', without `%`"; Calibration uses "72 de 100" and **MUST NOT** use `%`.
- `DESIGN.md:106` — mono example `CONFIDENCE 85%`; contradicts the rule. `DESIGN.md:156,158` — only user-declared numbers; no system "% Conf".
- `docs/architecture/modules.md:55` — describes the commit screen with "`%` suffix".
- `PROGRESS.md` "Open items and risks" — the item this feature closes.
- `docs/specs/commit-canica-decision.md` (I1, product rules) — origin of the `%` suffix, accepted then as "static suffix next to the user's value".

### Existing Patterns To Follow

- Static unit text through i18n (`commit.horizon.value`, `review.reveal.confidenceValue: '{{value}} de 100'`).
- Flow tests with `renderRouter('./app')`, `allText()` scans, language switched with `applyLanguagePreference('en')`.

### Current Gaps

- None blocking. The emulator screenshot depends on a running Android emulator with Expo Go (`npx expo start --go --android`); if unavailable, the implementer records that in the evidence.

## Technical Approach

1. Keep the key `commit.confidence.suffix` (D1) and change its value: ES `'de 100'`, EN `'out of 100'`.
2. In `CommitCanicaScreen.tsx` add `testID="commit-confidence-suffix"` to the suffix `Text` and `flexShrink: 1` to its style (new `confidenceSuffix` style extending `monoValue`) so "out of 100" never truncates at 360 px or with large font scale. Keep the `TextField` width.
3. Update the four `['%']` assertions to `[]` and their test titles ("no `%` on the commit screen").
4. Add the ES/EN assertions in `commit-canica.test.tsx` and Ventana ES/EN assertions in `commit-ventana.test.tsx`.
5. Update durable docs (below) and close the `PROGRESS.md` open item.

### Decisions (for human review)

- **D1** Reuse the key `commit.confidence.suffix` instead of adding `commit.confidence.outOf`: minimal churn, same role (static text after the input).
- **D2** Lowercase "de 100" / "out of 100" (not "DE 100"), matching `review.reveal.confidenceValue` and Calibration; mono `labelLg` style kept.
- **D3** The suffix stays a separate visible `Text` (not inside the accessible name); `commit.confidence.a11y` already says "de 0 a 100".
- **D4** Add a `CONSTRAINTS.md` MUST NOT so the `%` cannot come back on the commit screen.

## Expected File Changes

- `src/i18n/locales/es.ts` — modify; `commit.confidence.suffix: 'de 100'`.
- `src/i18n/locales/en.ts` — modify; `commit.confidence.suffix: 'out of 100'`.
- `src/decision/components/CommitCanicaScreen.tsx` — modify; `testID`, `confidenceSuffix` style.
- `src/__tests__/commit-canica.test.tsx` — modify; ES (scenario 1) and EN (scenario 9) suffix + no-`%` assertions. Scenario 5 is already covered (`commit-canica.test.tsx:234`, `src/decision/__tests__/commit.test.ts:247-249`); do not duplicate, it must just stay green.
- `src/__tests__/commit-ventana.test.tsx` — modify; scenario 9 → `[]` plus suffix in ES and EN.
- `src/__tests__/commit-barbell.test.tsx`, `commit-experiment.test.tsx`, `commit-ruin-block.test.tsx` — modify; `['%']` → `[]`, titles/comments updated.
- `CONSTRAINTS.md`, `DESIGN.md`, `docs/architecture/modules.md`, `PROGRESS.md`, `feature_list.json` (own entry), `docs/evidence/commit-confidence-no-percent/` — see below.

## Visual Design Impact

- UI involved: yes. Design source: `DESIGN.md` (tokens binding); mockup `2_convexity_debiasing_lab.png` is illustrative only.
- Screen affected: `/commit/[id]` Initial Confidence card (Canica and Ventana). Input (fixed width `MIN_TOUCH_TARGET * 2`) + mono suffix in a row; must not truncate at 360 px, ES or EN.
- No new colors, tokens or design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: not needed — no layer or boundary change.
- `CONSTRAINTS.md`: update (D4) — add to the "no invented probabilities" area: "**MUST** show the Initial Confidence input on `/commit/[id]` (Canica and Ventana) with the static suffix 'de 100' / 'out of 100' and **MUST NOT** show `%` anywhere on the commit screen. Guarded by `src/__tests__/commit-{canica,ventana,barbell,experiment,ruin-block}.test.tsx`."
- `AGENTS.md`: not needed — no workflow change.
- `DESIGN.md:106`: update the mono example `CONFIDENCE 85%` → `CONFIDENCE 85 OUT OF 100` (no `%`).
- `docs/architecture/modules.md:55`: replace "`%` suffix" with "'de 100' / 'out of 100' suffix (`commit-confidence-no-percent`)".
- `PROGRESS.md`: remove the commit-screen `%` open item; session entry.

## Product Rules Impact

- Heuristic Engine deterministic, LLM never classifies: n.a. (no Engine change).
- No Ventana committed without Pre-mortem, Containment and bounded L_max: n.a. (gate untouched; `commit-ventana.test.tsx` stays green).
- Sealed Reasoning immutable and hidden until the Actual Outcome: n.a. (the committed state still shows no Confidence; existing guards stay green).
- No invented probabilities / system "% confidence": **applies** — this is the feature's purpose; the figure stays user-typed with no default, and the `%` that made it look like a probability is removed. Guarded by the no-`%` assertions in the five commit tests.
- Dilemma content on device: n.a.
- Crisis signals: n.a. (Confidence is numeric, not crisis-checked text).
- i18n ES and EN: **applies** — no new keys; changed value `commit.confidence.suffix` in both catalogs; `catalogs` and `no-hardcoded-ui-strings` guards must stay green.

CONSTRAINTS rules touched: line 45 (reveal "N out of 100", without `%` — now consistent at entry), line 54 (Calibration "N de 100", no `%`), line 56 (no `%` in Evaluation templates — unchanged). No Clock, SQL, migration, `ENGINE_VERSION` or AsyncStorage rule involved.

## Implementation Plan

1. Change both catalog values.
2. Add `testID` and `confidenceSuffix` style in `CommitCanicaScreen.tsx`.
3. Update the four existing `['%']` tests to `[]`; add ES/EN suffix assertions (Canica, Ventana).
4. Run the gate, negative checks, emulator smoke.
5. Update `CONSTRAINTS.md`, `DESIGN.md`, `modules.md`, `PROGRESS.md`, own `feature_list.json` entry.

## Implementation Tasks

- [ ] `es.ts` / `en.ts`: `suffix` → `'de 100'` / `'out of 100'`.
- [ ] `CommitCanicaScreen.tsx`: `testID="commit-confidence-suffix"`, `confidenceSuffix: { ...monoValue, flexShrink: 1 }`.
- [ ] `commit-canica.test.tsx` scenario 1 (ES): `expect(screen.getByTestId('commit-confidence-suffix').props.children).toBe('de 100')` and `allText()` has no `%`.
- [ ] `commit-canica.test.tsx` scenario 9 (EN): suffix `'out of 100'`, no `%`, commit with "70" still works.
- [ ] `commit-ventana.test.tsx` scenario 9: `[]` plus suffix check in ES, then switch to EN and check `'out of 100'` and `[]`.
- [ ] `commit-barbell`, `commit-experiment`, `commit-ruin-block`: `['%']` → `[]`, titles/comments.
- [ ] Docs updates (CONSTRAINTS, DESIGN, modules, PROGRESS) and `feature_list.json` evidence.

## Verification Plan

- `npx jest src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx src/__tests__/commit-barbell.test.tsx src/__tests__/commit-experiment.test.tsx src/__tests__/commit-ruin-block.test.tsx` — all green.
- `grep -n "'%'" src/i18n/locales/*.ts` — no matches.
- Standard gate: `./init.sh` (feature_list check + typecheck + lint + `npm test`); baseline 132 suites / 2728 tests, expect same suite count and ≥ test count.
- Flow coverage: the existing `renderRouter` commit flow tests are updated (no new route or flow, so no new test file).
- Device smoke: Android emulator + Expo Go (`npx expo start --go --android`): open an evaluated Canica → "Comprometer Decisión" → screenshot of the Confidence card with "de 100" (`docs/evidence/commit-confidence-no-percent/commit-es.png`); switch to English → `commit-en.png` with "out of 100"; if a Ventana is available, one more. If no emulator is available, record that explicitly in the evidence and in `PROGRESS.md` open items. iOS not verified.

### Negative Checks

1. Set `es.ts` `suffix` back to `'%'` → `commit-canica` scenario 1 and ES no-`%` assertions in ventana/barbell/experiment/ruin-block fail.
2. Set `en.ts` `suffix` back to `'%'` → `commit-canica` scenario 9 (EN) and the Ventana EN assertion fail.
3. Change ES value to `'de 100 %'` → no-`%` assertions fail while the `testID` exists.
4. Remove the suffix `Text` from `CommitCanicaScreen.tsx` → suffix assertions fail (`getByTestId` throws).

Record the number of failing tests per check; revert and confirm `git diff` matches the intended change only.

## Evidence To Capture

- Targeted jest output and `./init.sh` totals (suites/tests, exit 0).
- Negative check failure counts.
- Screenshots `docs/evidence/commit-confidence-no-percent/commit-{es,en}.png` or the explicit "no emulator available" note.
- `docs/evidence/commit-confidence-no-percent/evidence.md` on acceptance (`evidence_file`).

## Validator Checklist

- [ ] Only the suffix value, its `testID`/style and tests/docs changed; no change to validation, storage or other screens.
- [ ] Scenarios 1–5 pass; no `%` anywhere on `/commit/[id]` in ES and EN, Canica and Ventana.
- [ ] The four `['%']` assertions became `[]` (strengthened, not relaxed).
- [ ] Negative checks fail as described; tree clean after revert.
- [ ] `CONSTRAINTS.md` rule added; `DESIGN.md`, `modules.md`, `PROGRESS.md` updated; open item closed.
- [ ] Screenshot evidence or recorded absence of emulator.
- [ ] `./init.sh` green; `feature_list.json` edited only for this feature.
