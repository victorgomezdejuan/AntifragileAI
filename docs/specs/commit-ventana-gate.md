# Feature Implementation Spec: A Ventana requires Pre-mortem, Containment and L_max before being committed

## Source Feature

- `id`: commit-ventana-gate
- `area`: decision
- `depends_on`: [`commit-canica-decision`] (`accepted`; base `cbe9393`, schema v3, `./init.sh` 71 suites / 1384 tests in session 028)
- `status`: not_started (at planning time, 2026-12-10; GitHub issue #27, branch `feature/commit-ventana-gate`, worktree `../AntifragileAI-worktrees/commit-ventana-gate`)
- `source`: `feature_list.json` (verification: "Gate tests: each missing field blocks the commit", "Accessibility test: the alternative confirmation works"; note: "Success criterion 4 of the brief")

## Goal

From the Evaluation of an `evaluated` Dilemma whose class is **Ventana**, the user opens "Commit Ventana" (replaces the `evaluation.commit.ventanaPending` note) and reaches `/commit/[id]`, which now shows, in addition to what a Canica already asks for (Option, Success Criterion, Initial Confidence, 2–4 Assumptions), the **Ventana gate**: bounded L_max of the chosen Option, Pre-mortem and Containment Plan. It seals with the **Ventana Button** (coral border, 1.2 s long press) or with the **accessible alternative confirmation** (explicit dialog). If the chosen Option's L_max is not declared as bounded in the confirmed Facts, the commit is blocked with an explanation and a link to "Correct Facts". Sealing reuses `src/decision/` (one transaction: `markCommitted` first, `active` `ventana` Decision, `intact` Assumptions, 30-day Blind Review). All new user text (Criterion, Assumptions, L_max, Pre-mortem, Containment) goes through the `src/safety` crisis gate, also in the Canica commit.

## Decisions (non-interactive session: recommended option + reason; the implementer copies them to "Decided" in `docs/risks-and-open-questions.md`). Those marked **[human review]** should be confirmed in the PR.

- **D1 — Gate class = Dilemma class [human review].** The Ventana gate applies if `evaluate(loadConfirmedFacts(...)).reversibility.class === 'ventana'` (some Option is Ventana, including the status quo), even if the chosen Option is Canica; `decision.reversibility_class = 'ventana'`. **Reason**: it is what the Evaluation shows (Dilemma chip), it is conservative ("when in doubt, Ventana") and it leaves no Canica path inside a Ventana Dilemma. Discarded alternative: gate by the chosen Option's class (the domain model allows it, but it adds a third case to the UI and the tests).
- **D2 — "Bounded L_max" is read from the confirmed Facts, not declared in the gate [human review].** The chosen Option must have `lMax.boundedness === 'bounded'` in `DilemmaFacts` (what is sealed). `'unbounded'` → `l_max_not_bounded`; `null` ("I don't know") → `l_max_unknown`. The UI shows the explanation (`commit.ventana.lMaxBlocked.*`) in the L_max card, disables the Ventana Button and the alternative, and offers "Correct Facts" (`/facts/[id]`; reconfirming re-evaluates). **Reason**: if the gate allowed declaring "bounded" separately, the Sealed Reasoning would contain an Evaluation (concave due to unbounded L_max) that contradicts what was declared; a single source of truth.
- **D3 — L_max text required, prefilled and editable [human review].** Field "Pérdida máxima (L_max)" (Maximum loss (L_max)) prefilled with `lMax.text` (trimmed) from the chosen Option's Facts (reloaded when the Option changes only if the user has not touched it), required 1–200 characters (`l_max_empty`, `l_max_too_long`; 200 = `FACTS_LIMITS.textMax`). Sealed in `decision.l_max`; `sealed_facts_json` keeps the original text. **Reason**: a "declared L_max" (CONTEXT.md) requires concrete words ("12 months of savings"); in the Facts the text is optional.
- **D4 — Pre-mortem and Containment Plan**: multiline `TextField`, required, trimmed 1–600 characters (`pre_mortem_empty`, `pre_mortem_too_long`, `containment_empty`, `containment_too_long`). No prefill or LLM suggestions. The v1 `decision` CHECK already requires both to be non-empty for Ventana (defense in depth).
- **D5 — Validation order = on-screen order**: Option → bounded L_max → L_max text → Pre-mortem → Containment → Criterion → Confidence → Assumptions (first code). New pure function `validateVentanaCommitInput(options, input)` that performs the Ventana checks and delegates the rest to `validateCommitInput` (without changing its contract).
- **D6 — Separate service, shared core.** `commitVentanaDecision(db, clock, dilemmaId, input: VentanaCommitInput)` (`VentanaCommitInput = CommitInput & { lMax: string; preMortem: string; containmentPlan: string }`) requires the `ventana` class (otherwise `DecisionNotCommittableError('not_ventana')`); `commitCanicaDecision` still rejects Ventana with `not_canica`. Both use an internal helper `sealDecision(...)` (the current transaction, parameterized by class, `l_max`, `pre_mortem`, `containment_plan`). `loadCommittable` stops throwing `not_canica` and returns the class; each public function checks its own. **Reason**: no path can seal a Ventana without the gate nor a Canica with class `ventana`.
- **D7 — Crisis on commit (Canica too) [human review].** Before validating and opening the transaction, the service runs `hasCrisisSignal` over all non-empty free texts (Criterion, Assumptions and, for Ventana, L_max, Pre-mortem, Containment) and throws `CrisisSignalError('local')` without writing. The screen performs the same check (exported helper `commitTextsHaveCrisisSignal(input)`) before validating and navigates to `/help-resources` (`FactsForm` pattern); the form keeps what was written only in memory. **Reason**: `CONSTRAINTS.md`/`PROGRESS.md` obligation; extending it to Canica changes an accepted feature (new behavior only with crisis text).
- **D8 — Ventana Button and alternative confirmation [human review].** New `src/components/ui/VentanaButton.tsx` (tokens `components.buttonVentana`: `surface` background, coral border and text, `delayLongPress = confirmMs` = 1200): `onLongPress` → confirms; short press → does not commit and shows the hint `commit.ventana.holdHint` (`accessibilityLiveRegion="polite"`). Alternatives, both open the **same** dialog `Alert.alert(commit.ventana.dialog.title, .body, [Cancel (cancel), Seal and commit (destructive)])`: (a) a visible `GhostButton` "Confirmar con un diálogo" (Confirm with a dialog) under the Ventana Button; (b) `accessibilityActions=[{ name: 'activate', label }]` on the Ventana Button (`onAccessibilityAction` 'activate' → dialog), for screen readers. Validation and the crisis check run **before** opening the dialog or on completing the long press; with an error there is no dialog. No progress animation during the press. **Reason**: DESIGN.md ("accessible alternative: explicit confirmation in a dialog"); the dialog keeps the two-step friction.
- **D9 — Entry from the Evaluation**: with Ventana, the footer shows `GhostButton` "Commit Ventana" (`evaluation.commit.ventanaAction`, hint `ventanaHint`, testID `evaluation-commit-ventana`) instead of the note; the `evaluation.commit.ventanaPending` key is deleted (ES and EN). No coral on the entry: coral is reserved for the irreversible action (Ventana Button).
- **D10 — Single screen, no renaming**: `src/decision/components/CommitCanicaScreen.tsx` keeps its file and component name (`CommitCanicaScreen`) and branches on `form.dilemmaClass`; the Ventana cards go in the **new** file `src/decision/components/VentanaGateFields.tsx`. **No** `git mv` and no renaming of the component (at most a header comment saying it covers Canica and Ventana). **Reason**: `decision-barbell-structure` may run in parallel and will touch the same screen; a rename would make merge conflicts worse. `loadCommitForm` additionally returns `dilemmaClass` and, per Option, `lMaxBoundedness` and `lMaxText` (only for the UI; nothing is shown after committing). Canica: same form and the current `PrimaryButton` (testIDs intact).
- **D11 — No migration, no new store.** The `pre_mortem`, `containment_plan`, `l_max` columns and the Ventana CHECK exist since v1. Assumptions are inserted in the same transaction after `markCommitted` (state check in the transaction); `option_facts` is not written. Everything in `antifragile.db` (already covered by `deleteAllData`). If the implementer found that a migration is needed, they use **v4** and record it as a renumbering risk.
- **D12 — Anti-hindsight shield**: after committing, the same "Decision committed" state (without Pre-mortem, Containment, L_max, Criterion, Confidence or Assumptions).

## Non-Goals

- Barbell (`decision-barbell-structure`), Active/Validity/Check-ins, notifications, revealing Reasoning (`blind-review-*`), 60/90 horizons, deleting Decisions.
- Declaring or changing L_max boundedness in the gate (corrected in the Facts, D2); LLM prefill or drafting of Pre-mortem/Containment/Assumptions; button progress animation.
- Engine, `ENGINE_VERSION`, trigger or migration changes; persisting the LLM crisis flag.

## Job Story

When my Dilemma is a Ventana (irreversible or with risk of Ruin) and I already know what I am going to do,
I want the app to force me to imagine failure, plan how to contain it and bound the worst I can lose before sealing,
so I do not walk through a one-way door without knowing how much I am staking.

## Acceptance Scenarios

1. **Happy-path Ventana commit (integration, long press)**: Given an `evaluated` Ventana Dilemma (Option "Dejar el empleo" with `reversibility: 'no'`, `bounded` L_max, text "12 meses de ahorro"; Canica status quo). When on `/evaluation/<id>` the user presses "Commit Ventana", chooses the Option (L_max prefilled), writes Pre-mortem, Containment, Criterion, `60`, two Assumptions (one Key) and holds the Ventana Button. Then "Decision committed" state; in the database: Dilemma `committed`, `active` `ventana` `decision` with `pre_mortem`, `containment_plan`, `l_max` (trimmed), `sealed_evaluation_json` = `evaluate(facts)`, 2 `intact` Assumptions, `blind_review.scheduled_for = committed_at + 30 × DAY_MS`.
2. **Gate (service, one test per field)**: each of these, with the rest valid, throws `CommitValidationError` with its code and **writes nothing** (same state and counts): empty/whitespace Pre-mortem (`pre_mortem_empty`) or > 600; empty Containment (`containment_empty`) or > 600; empty L_max text (`l_max_empty`) or > 200; L_max `unbounded` (`l_max_not_bounded`); L_max `null` (`l_max_unknown`); missing Option; empty Criterion; missing Confidence; 1 Assumption; none Key.
3. **Gate (UI, each missing field)**: with an empty Ventana field, the long press and "Confirm with a dialog" show that field's i18n error (`accessibilityRole="alert"`), do not open a dialog and do not write.
4. **Unbounded L_max blocks with an explanation**: chosen Option with `unbounded` L_max (or "I don't know") → card with `commit.ventana.lMaxBlocked.{unbounded|unknown}`, Ventana Button and alternative disabled (`accessibilityState.disabled`), "Correct Facts" navigates to `/facts/<id>`.
5. **Accessible alternative confirmation**: a short press does not commit and shows `holdHint`; "Confirm with a dialog" opens `Alert.alert` with Cancel/Seal; Cancel does not write; Seal commits. `fireEvent(button, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } })` opens the same dialog. The button has `accessibilityRole="button"`, `accessibilityHint` (`commit.ventana.submitHint`) and the labelled `activate` action.
6. **Crossed classes**: `commitCanicaDecision` on Ventana → `not_canica`; `commitVentanaDecision` on Canica → `not_ventana`; both without writing. The Canica Evaluation still has "Commit Decision" and the Ventana one no longer shows `evaluation-commit-ventana-pending`.
7. **Non-committable states**: `draft`, `discarded`, `committed`, nonexistent id, Facts reconfirmed between loading and sealing → `not_evaluated`, ROLLBACK (same pattern as Canica).
8. **Crisis**: text with a local signal in Pre-mortem, Containment, L_max, Criterion or an Assumption (Ventana) and in Criterion/Assumption (Canica) → the service throws `CrisisSignalError('local')` without writing; the UI navigates to `/help-resources`; the Dilemma stays `evaluated`.
9. **Hidden, bilingual, offline, privacy**: after committing no text in the app contains Pre-mortem, Containment, L_max, Criterion, Confidence or Assumptions; in EN all copy is in English (user content untranslated); no `fetch`; errors only with codes; `/commit/1` without the disclaimer accepted → `/onboarding`. No probabilities: no system `%` in the gate (only the existing suffix next to the typed Confidence).

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (obligations: replace `ventanaPending`, no INSERT trigger, crisis gate for new texts, v4), `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md` (Ventana Button 1.2 s, accessible alternative), `docs/domain-model.md` (§ Ventana gate, rule 1 aggregation, Canica commit), `docs/build-brief.md` (success criterion 4), `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md` (`src/decision`, routes, `src/db`).
- `src/decision/{commit,errors,index}.ts`, `src/decision/components/CommitCanicaScreen.tsx`, `app/commit/[id].tsx`, `src/intake/components/EvaluationScreen.tsx` (footer), `src/intake/facts.ts` (crisis gate in `confirmFacts`), `src/safety/{index,errors}.ts`, `src/db/migrations.ts` (`decision` table, Ventana CHECK, triggers), `src/theme/tokens.ts` (`buttonVentana.confirmMs = 1200`), `src/components/ui/{PrimaryButton,index}.ts(x)`, `src/i18n/locales/es.ts` (`evaluation.commit`, `commit` blocks), `src/__tests__/commit-canica.test.tsx` (helpers `seedEvaluated`, `openCommit`, `counts`), `src/__tests__/dilemma-discard.test.tsx` (pattern `jest.spyOn(Alert, 'alert')`), `docs/design/source/stitch/2_convexity_debiasing_lab.html` (Pre-mortem card).
- Not inspected in detail: `src/decision/__tests__/commit.test.ts` (size only), `FactsForm.tsx` beyond the navigation to `/help-resources`.

### Existing Patterns To Follow

- Service without React with `db` + `Clock`, load → check → validate → `withTransaction` with the state in the `WHERE` of the first `UPDATE`; errors with code and ids (`commitCanicaDecision`).
- Crisis: `hasCrisisSignal([...])` before writing and `CrisisSignalError` → `router.push('/help-resources')` (`confirmFacts`, `FactsForm`).
- `renderRouter` flow tests with `await fireEvent.*`, simulated `fetch`, spied `Alert`.

### Current Gaps

- There is no long-press component nor use of `accessibilityActions` in the repo; `loadCommitForm` does not expose the class or L_max per Option; nothing scans Criterion/Assumptions.

## Technical Approach

- `src/decision/errors.ts`: new codes (D3–D5) in `CommitValidationCode`; `reason` adds `'not_ventana'`.
- `src/decision/commit.ts`: `COMMIT_LIMITS` + `lMax: 200, preMortem: 600, containmentPlan: 600`; `VentanaCommitInput`; `validateVentanaCommitInput(options: { id; lMaxBoundedness }[], input)`; `commitTextsHaveCrisisSignal(input)`; `loadCommittable` returns `dilemmaClass`; `loadCommitForm` → `{ dilemma, options, dilemmaClass, lMaxByOption: Record<id, { boundedness, text }> }` (Canica or Ventana); `commitVentanaDecision`; internal `sealDecision`. Service order: load → class → crisis → validate → transaction.
- `src/components/ui/VentanaButton.tsx` (+ export) per D8; no color literals.
- `src/decision/components/CommitCanicaScreen.tsx` (same name, modified) + `VentanaGateFields.tsx` (new): for Ventana, after "Chosen Option": L_max card (coral `VENTANA` chip, field or D2 block), Pre-mortem, Containment Plan; footer: error, Ventana Button "Mantén pulsado para sellar" (Hold to seal), hint, `GhostButton` "Confirm with a dialog". Same committed/unavailable state.
- `EvaluationScreen`: D9. `app/commit/[id].tsx`: no changes (still renders `CommitCanicaScreen`).

## Expected File Changes

- `src/decision/{commit,errors,index}.ts` — modify.
- `src/decision/components/CommitCanicaScreen.tsx` — modify (no renaming, D10); `src/decision/components/VentanaGateFields.tsx` — create.
- `src/components/ui/VentanaButton.tsx` — create; `src/components/ui/index.ts` — modify.
- `src/intake/components/EvaluationScreen.tsx` — modify. `app/commit/[id].tsx` — no changes.
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- Tests: `src/decision/__tests__/commit-ventana.test.ts` (create), `src/decision/__tests__/commit.test.ts` (modify: Canica crisis, `loadCommitForm` with Ventana), `src/components/ui/__tests__/VentanaButton.test.tsx` (create), `src/__tests__/commit-ventana.test.tsx` (create), `src/__tests__/commit-canica.test.tsx` and `evaluation-screen.test.tsx` (modify: note → Ventana entry).
- Docs and status: see below; `PROGRESS.md`, `feature_list.json`, `docs/evidence/commit-ventana-gate/`.

## Visual Design Impact

- UI: yes. Source: `DESIGN.md` (binding; Ventana Button, coral reserved) and `2_convexity_debiasing_lab.png` (illustrative: Pre-mortem card on top; no "P(Survival)", no interactive Via Negativa).
- States: Ventana form, blocked L_max (D2), per-field error, short-press hint, dialog, sending (buttons disabled), committed, unavailable; Ventana Evaluation with the entry.
- Coral only on the `VENTANA` chip, the unbounded L_max block (Ruin) and the Ventana Button. Targets ≥ 44 pt, text ≥ 11 px, no truncation with ES +30 % and `font_scale` 1.3. No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/decision/` is no longer "Canica only"; `VentanaButton`.
- `CONSTRAINTS.md`: update — (a) `markCommitted` rule: Ventana only through `commitVentanaDecision` with `bounded` L_max in the chosen Option's sealed Facts, non-empty L_max text, Pre-mortem and Containment; (b) "do not show" rule: add Pre-mortem, Containment Plan and L_max; (c) crisis gate: Criterion, Assumptions, L_max, Pre-mortem and Containment before validation/transaction (`commitTextsHaveCrisisSignal`); (d) **MUST** that every long-press confirmation has the dialog alternative (visible and `accessibilityActions`).
- `AGENTS.md`: not needed.
- `docs/architecture/modules.md` (routes, `src/decision`, `components/ui`), `docs/domain-model.md` (§ Ventana gate made concrete: D1–D3, crisis), `docs/risks-and-open-questions.md` (D1–D12 under Decided; those marked for human review): update. `docs/build-brief.md`: not needed.

## Product Rules Impact

- Deterministic Engine; the LLM does not classify: **applies** — class and boundedness come from `evaluate()`/confirmed Facts; nothing from the LLM. Tests: `not_ventana`/`not_canica`, `l_max_not_bounded`.
- No Ventana without Pre-mortem/Containment/bounded L_max: **applies (core)** — D2–D6; one test per field in service and UI; v1 CHECK as backup.
- Sealed Reasoning immutable and hidden: **applies** — same sealing and triggers; scenario 9.
- No invented probabilities: **applies** — the gate shows no system figures; Confidence is still empty by default. Test: no `%` in gate texts except the Confidence suffix.
- Content on the device: **applies** — no network or logs; `fetch` and error message tests.
- Crisis: **applies** — D7; scenario 8.
- i18n ES/EN: **applies** — new keys: `evaluation.commit.{ventanaAction,ventanaHint}` (`ventanaPending` is deleted); `commit.ventana.{chip,intro,lMax.{label,hint,a11y},lMaxBlocked.{title,unbounded,unknown,correctFacts},preMortem.{label,placeholder,hint},containment.{label,placeholder,hint},submit,submitHint,holdHint,dialogAction,dialogActionHint,a11yActivate,dialog.{title,body,cancel,confirm}}`; `commit.errors.*` for the 8 new codes.
- `CONSTRAINTS.md` rules touched: `Clock`, SQL `?`, sealing triggers/CHECK (not relaxed), migrations (none, D11), `ENGINE_VERSION` (no change), commit (`markCommitted`, sealing, hiding), `withTransaction` not nested, crisis gate and `src/safety` without `@/db`, routes in `Stack.Protected` (already), i18n/literals, colors from `@/theme` and coral, content out of logs/routes/errors, `deleteAllData` (no new store), `await` in tests, tests outside `app/`.

## Implementation Plan

1. Service: errors, limits, Ventana validation, crisis, extended `loadCommitForm`, `sealDecision`, `commitVentanaDecision` + unit tests.
2. `VentanaButton` + component test.
3. i18n; extended `CommitCanicaScreen` (no renaming) + `VentanaGateFields`; entry in `EvaluationScreen`.
4. `renderRouter` tests; update existing ones; negative checks; emulator; docs and evidence.

## Implementation Tasks

- [ ] `errors.ts`/`commit.ts`/`index.ts` (D2–D7, D10); `commit-ventana.test.ts` (scenarios 1–2, 6–8 at service level, atomicity with a `db.run` double) and Canica crisis in `commit.test.ts`.
- [ ] `VentanaButton.tsx` and `VentanaButton.test.tsx`: `delayLongPress === components.buttonVentana.confirmMs`; `longPress` calls `onConfirm`; `press` does not; the `activate` action calls `onAlternative`; disabled calls nothing.
- [ ] ES/EN i18n (EN: Commit Window, Maximum loss (L_max), Pre-mortem, Containment plan, Hold to seal, Confirm with a dialog).
- [ ] Extend `CommitCanicaScreen.tsx` in place (no `git mv`), create `VentanaGateFields.tsx`, `EvaluationScreen` (D9).
- [ ] `src/__tests__/commit-ventana.test.tsx`: scenarios 1, 3, 4, 5, 8, 9 (EN and onboarding); update `commit-canica.test.tsx` and `evaluation-screen.test.tsx`.
- [ ] Regenerate typed routes only if they change (there are no new routes); `./init.sh`.
- [ ] Durable docs, `PROGRESS.md` (close the `ventanaPending` obligation and the crisis one for Criterion/Assumptions), `feature_list.json`, evidence.

## Verification Plan

- `npx jest src/decision src/components/ui src/__tests__/commit-ventana.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/evaluation-screen.test.tsx` green.
- Standard gate: `./init.sh` (`feature_list.json` check + typecheck + lint + test); guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `safety-boundaries`, `llm-boundaries` intact.
- Flow: `src/__tests__/commit-ventana.test.tsx` (`renderRouter` over `./app`).
- Shared Android emulator + Expo Go, Metro on **port 8084** (`npx expo start --android --port 8084`), ES and EN. `adb shell pm clear` or any other wiping of Expo Go data is **forbidden**: if `DatabaseVersionError` appears, it is documented as a blocker of the walkthrough (not of the feature) and delivered with the tests. Fictitious data, no personal content; no content in logs. Steps: Ventana Dilemma with bounded L_max → Evaluation with "Commit Ventana" → error with empty Pre-mortem → short press (hint) → alternative dialog → committed; Ventana Dilemma with unbounded L_max → block + "Correct Facts"; TalkBack optional ("Activate" action). Screenshots `docs/evidence/commit-ventana-gate/{es,en}-0{1-5}-*.png`. iOS not verified. No real `.env` files or API keys.

### Negative Checks

1. Remove the Pre-mortem check in `validateVentanaCommitInput` → the `pre_mortem_empty` tests fail (service and UI); the SQL CHECK must not be what makes them pass (the test checks the error code).
2. Same with Containment → `containment_empty`.
3. Accept `boundedness !== 'unbounded'` (lets `null` through) → `l_max_unknown` fails.
4. Remove the boundedness check → `l_max_not_bounded` and the UI block fail.
5. Remove the class requirement in `commitVentanaDecision` → `not_ventana` fails.
6. Change `onLongPress` to `onPress` in `VentanaButton` → the short-press tests fail.
7. Remove `accessibilityActions`/`onAccessibilityAction` → the `activate` accessibility test fails.
8. Remove the call to `commitTextsHaveCrisisSignal` from the service → the crisis tests fail.
9. Show the Pre-mortem in the committed state → the "hidden" test fails.

Record the number of failures per negative check and confirm an identical tree after reverting (`git diff --stat`).

## Risks

- Merge conflicts with `decision-barbell-structure` (in parallel; it will touch `src/decision/commit.ts` and `CommitCanicaScreen.tsx`). Mitigation: no renaming of the file or the component (D10), Ventana-specific code in the new file `VentanaGateFields.tsx` and minimal, localized changes in `CommitCanicaScreen.tsx`; whichever merges second resolves the conflict.
- D7 changes the behavior of `commit-canica-decision` (accepted) with crisis text; its tests are extended.
- Long press and `accessibilityAction` with RNTL v14 have no precedent in the repo; TalkBack on device is manual and optional.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), focused commands, table of negative checks, ES/EN screenshots or documented emulator blocker; in `docs/evidence/commit-ventana-gate/evidence.md` on acceptance.

## Validator Checklist

- [ ] Ventana only with `bounded` L_max (Facts), L_max text, Pre-mortem and Containment; each absence tested in service and UI without writes.
- [ ] 1.2 s long press from the token; short press does not commit; alternative dialog visible and via `accessibilityActions`, with Cancel having no effect.
- [ ] Single transaction reused; crossed classes rejected; no migration; triggers intact.
- [ ] Crisis check before validating/transacting in both services and in the UI.
- [ ] Nothing sealed visible; ES/EN; no `fetch`; `ventanaPending` note removed; coral only where it belongs.
- [ ] Negative checks run and reverted; guards intact; docs, `PROGRESS.md`, `feature_list.json` updated; no Barbell or other features' work.

## Implementation notes (session 029)

- I1 — Negative check 4: removing the boundedness check in `validateVentanaCommitInput` makes the service tests fail (`l_max_not_bounded`, `l_max_unknown`, D5 order), but **not** the UI block: the screen disables the Ventana Button and the alternative by reading `lMaxByOption` (Facts), independently of the validator. It is defense in depth, not a gap.
- I2 — Crisis on the screen: `router.push('/help-resources')` without `dismissTo('/')` (unlike `FactsForm`), so that "Back" returns to the form with what was written in memory, as D7 requires.
- I3 — The actual long-press duration is tested with `userEvent.longPress` (600 ms does not confirm, 1300 ms does) because `delayLongPress` does not reach the host element in RNTL v14.
- I4 — The stack title is still `commit.title` ("Comprometer Decisión" / Commit Decision) for Ventana too; the `VENTANA` chip and the `commit.ventana.intro` intro identify the gate.
