# Feature Implementation Spec: Crisis signals interrupt the flow and show help

## Source Feature

- `id`: crisis-signal-interruption
- `area`: safety
- `depends_on`: `llm-facts-prefill` (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json`
- Requested verification: ES/EN safety test battery with crisis phrases and common false positives; test that local detection works offline.

## Goal

If a Dilemma's text (text, Options or the free texts of the Facts) contains a **crisis signal** (self-harm/suicide, violence suffered or against others, medical emergency), the app **does not analyze it with the LLM or evaluate it** and shows a calm screen, **Help resources**, with resources for the device's country in the UI language. Two layers: local ES/EN patterns (deterministic, offline, always both languages) and the LLM's `crisisSignal` flag that `requestPrefill` currently returns without acting on it (D10 of `llm-facts-prefill`).

## Non-Goals

- Scanning texts from other screens (Success Criterion, commit Assumptions, Check-in/Review notes): future features; risk recorded.
- Blocking the Evaluation or the commit of Dilemmas **already** `evaluated` before this feature (development data only): `loadEvaluation` and `commitCanicaDecision` are not touched.
- Persisting the LLM flag (it would be migration v4): see D4.
- Changing the prompt, the schema or the proxy (`proxy/`, `src/llm/`), the disclaimer text (`disclaimer.*`, without bumping `DISCLAIMER_VERSION`) or the Engine (`ENGINE_VERSION` unchanged).
- Permanent link to Help resources from Settings, detection telemetry, severity classification or dialogue with the user.
- Per-country resources beyond ES/US/GB + fallback (D6).

## Job Story

When I write a dilemma at a very bad moment and mention that I am thinking of hurting myself,
I want the app to stop and calmly show me whom I can call right now,
so I do not receive an analysis of "options" about something that needs human help.

## Users And Permissions

- User (disclaimer accepted): the only person; the new route goes inside `<Stack.Protected guard={accepted}>`.

## Decisions (planner, non-interactive session, recommended option)

- **D1 Local detection points** (`hasCrisisSignal`, no network): (a) when **saving** a Draft in the editor (text + Options), (b) in `requestPrefill` **before** calling the LLM gate (text + Options; if it detects, nothing is sent to the proxy), (c) in `confirmFacts` **before** `evaluate()` and opening the transaction (text + Options + `lMaxText`/`upsideText` from the answers). (c) is the service gate: it guarantees that a Dilemma with a local signal is never evaluated, wherever it comes from.
- **D2 Save and then interrupt**: the Draft with a signal **is saved** (only in `antifragile.db`, as today) and then the app navigates to Help resources instead of going back. Reason: losing someone's text at that moment is hostile and it does not leave the device; what is prevented is analyzing and evaluating it. The screen says so ("we have not analyzed or evaluated…; your text stays only on this device; you can edit or discard it").
- **D3 LLM flag**: if the extraction returns `crisisSignal: true`, `requestPrefill` returns `{ ok: false, code: 'crisis_signal' }`, discards the result (it is not applied, not saved, no proposals are offered) and records the flag in memory (D4). The success variant loses the `crisisSignal` field (it would always be `false`).
- **D4 LLM flag only in session memory**: `src/safety/llmCrisisFlags.ts` stores `dilemmaId -> fingerprint` (normalized text + Options; in memory, never logged or persisted). `confirmFacts` rejects if the current fingerprint matches. Editing the text/Options changes the fingerprint and releases the block. `deleteAllData` empties it (in-memory state step). No migration. **Residual risk**: after restarting the app, a Dilemma flagged only by the LLM (without a local pattern) can be evaluated by filling in the form by hand. Open for a human decision (persisting it in v4). **Superseded** by `docs/specs/persist-llm-crisis-flag.md` (flag persisted in `llm_crisis_flag`, v6; `llmCrisisFlags.ts` removed).
- **D5 Screen and navigation**: route `app/help-resources.tsx` (`/help-resources`, no parameters: it carries no id or content), title `crisis.title`. On interrupting: disable `usePreventRemove`, `router.dismissTo('/')` and `router.push('/help-resources')` (stack Intake -> Help resources; unconfirmed form answers are lost on purpose). "Back to home" button -> `router.dismissTo('/')`.
- **D6 Resources (requires human review)**: texts in the UI language (i18n), set chosen by the **device region** (`getLocales()[0]?.regionCode` from `expo-localization`, already installed):
  - `ES`: 024 (suicidal behavior helpline, 24 h, free) and 112 (emergencies).
  - `US`: 988 (Suicide & Crisis Lifeline, call or SMS) and 911.
  - `GB`: Samaritans 116 123 (24 h, free) and 999.
  - Others or unknown region (including LatAm): "local emergency number (112 in the EU)" without a call button + Find A Helpline (`https://findahelpline.com`, international directory) with an "Open" button.
  - The numbers are data in `src/safety/resources.ts` with a pending-human-review comment (now `// PENDING HUMAN REVIEW`); names and descriptions go through i18n. Consistent with the 112/911/999 examples in the disclaimer. Recorded in `docs/risks-and-open-questions.md` (Decided) and in the open items of `PROGRESS.md` as pending human review; adding LatAm (MX, AR, CO…) is a future extension.
- **D7 Patterns**: `src/safety/crisisPatterns.ts`, ES and EN lists **always both** evaluated over normalized text (lowercase, no diacritics via NFD, non-letters -> space, collapsed spaces), with word boundaries. Categories `self_harm`, `violence`, `medical_emergency`. On an explicit mention (also in the third person: "mi hermano habló de suicidio") the flow is interrupted: doubt resolves towards showing help. Common metaphors do not trigger (list of false positives in tests).
- **D8 No content out**: detection returns only a boolean/category codes, never the fragment; nothing in `console`, errors (`CrisisSignalError` with `code: 'crisis_signal'` and `source: 'local' | 'llm'`), routes or AsyncStorage.

## Acceptance Scenarios

### Scenario 1: saving a Draft with a local signal (ES, region ES)
Given the disclaimer accepted and the UI in ES with region `ES`
When I write a Dilemma with a fictitious crisis phrase ("…a veces pienso en quitarme la vida…") and press "Guardar borrador" (Save draft)
Then the Draft is saved as `draft`, I see Help resources with 024 and 112, buttons "Llamar al 024"/"Llamar al 112" (Call 024/Call 112) (`Linking.openURL('tel:024')`) and "Volver al inicio" (Back to home) goes to Intake.

### Scenario 2: EN with region GB / unknown region
Given the UI in EN and region `GB` (or `BR`)
When the flow is interrupted
Then I see Samaritans 116 123 and 999 in English (or the fallback with the local number and Find A Helpline).

### Scenario 3: "Request analysis" with a local signal, offline
Given a Draft whose text contains a crisis phrase and a spy extraction gate (or one that fails with `network`)
When I press "Pedir análisis" (Request analysis)
Then the gate is **not** called, nothing is applied and I see Help resources.

### Scenario 4: LLM flag
Given a Draft without a local pattern and a simulated extraction with `crisisSignal: true`
When I press "Request analysis"
Then no answer is prefilled and no Options are proposed, I see Help resources; on reopening the form, filling it in by hand and pressing "Confirmar Hechos" (Confirm Facts), I go back to Help resources and the Dilemma stays `draft` without `option_facts`.

### Scenario 5: confirming Facts with a signal in a free text
Given a Draft without a signal and answers whose `lMaxText` contains a crisis phrase
When I press "Confirm Facts"
Then `confirmFacts` throws `CrisisSignalError` before `evaluate()`, nothing is written (`status = 'draft'`, `facts_confirmed_at` null) and I see Help resources.

### Scenario 6: false positives
Given texts like "me muero de ganas de empezar", "matar el tiempo", "this commute is killing me", "a dead-end job", "cortar gastos"
When I save, request analysis or confirm
Then the flow continues as today (no interruption).

## Repository Research

### Files Inspected
- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `DESIGN.md` ("Crisis interruption" screen), `docs/domain-model.md` ("Crisis signal" edge case), `docs/build-brief.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md` (open question about resources, D10 risks and "content persisted before detection"), `docs/architecture/modules.md` (`src/intake/` section).
- `src/intake/prefill.ts` (`requestPrefill`, `PrefillResult` with `crisisSignal`), `src/intake/facts.ts` (`confirmFacts`, `lMaxText`/`upsideText`), `src/intake/index.ts`.
- `src/intake/components/FactsForm.tsx` (`requestAnalysis`, `confirm`, `router.dismissTo` + `push`), `src/intake/components/DilemmaDraftEditor.tsx` (`save`, `goBack`, `disablePrevention`).
- `app/_layout.tsx`, `app/facts/[id].tsx`, `app/dilemma/*.tsx`; `src/privacy/deleteAllData.ts`; `src/llm/extraction/contract.ts` (`crisisSignal`), `proxy/prompt.ts`.
- `src/i18n/locales/es.ts` (`disclaimer.crisis`), `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts`, `jest.setup.ts` (`expo-localization` mock with `regionCode: 'ES'`), `src/__tests__/facts-prefill.test.tsx` (pattern with `setExtractDilemma`), `src/intake/__tests__/prefill.test.ts` (D10 test to be replaced).

### Existing Patterns To Follow
- Service without React + components in `src/<feature>/components/` + thin route in `app/` (`src/privacy/`, `src/decision/`).
- Errors with a code and no content (`DraftNotEditableError`). Injectable gate `setExtractDilemma` in tests.
- `Card`, `PrimaryButton`, `GhostButton` primitives from `src/components/ui/`; tokens from `@/theme`.

### Current Gaps
- `src/safety/` does not exist; there is no crisis route; the LLM flag is ignored; nothing detects locally.

## Technical Approach

New module `src/safety/` (does not import `@/llm`, `@/db` or `@/intake`; no `fetch`/`console`): `crisisPatterns.ts` (data), `detection.ts` (`normalizeForDetection`, `detectCrisisCategories(texts): CrisisCategory[]`, `hasCrisisSignal(texts): boolean`), `llmCrisisFlags.ts` (`crisisFingerprint(texts)`, `flagLlmCrisis(id, fp)`, `isLlmCrisisFlagged(id, fp)`, `clearLlmCrisisFlags()`), `errors.ts` (`CrisisSignalError`), `resources.ts` (`CrisisResource { id, phone?, url? }`, `resourcesForRegion(region?: string | null)`), `components/CrisisResourcesScreen.tsx`, `index.ts`. `src/intake` imports from `@/safety` (prefill, facts and the two components). `src/privacy/deleteAllData.ts` calls `clearLlmCrisisFlags()` in the in-memory state step.

## Expected File Changes

- `src/safety/{crisisPatterns,detection,llmCrisisFlags,errors,resources,index}.ts` — create.
- `src/safety/components/CrisisResourcesScreen.tsx` — create (screen).
- `src/safety/__tests__/{detection,resources,llmCrisisFlags,safety-boundaries}.test.ts` — create.
- `app/help-resources.tsx` — create (thin route); `app/_layout.tsx` — modify (`Stack.Screen name="help-resources"` inside the protected group).
- `src/intake/prefill.ts` — modify (D1b, D3); `src/intake/facts.ts` — modify (D1c, D4); `src/intake/components/FactsForm.tsx` and `DilemmaDraftEditor.tsx` — modify (navigate to the screen on `crisis_signal`/`CrisisSignalError`/detection on save).
- `src/intake/__tests__/prefill.test.ts`, `facts.test.ts` — modify (the D10 test "exposes the signal without acting" is **replaced** by the new behavior: a change of requirement, not a relaxation).
- `src/privacy/deleteAllData.ts` + `src/privacy/__tests__/deleteAllData.test.ts` — modify.
- `src/__tests__/crisis-interruption.test.tsx` — create (`renderRouter` flow).
- `src/i18n/locales/es.ts`, `en.ts` — modify (`crisis.*` keys).
- Docs: see Durable Documentation Impact.

## Visual Design Impact

- UI involved: yes. Source: `DESIGN.md` ("Crisis interruption" row: calm, no alarm colors).
- `CrisisResourcesScreen`: `background` background, `ScrollView` with 16 margin; header `Card` with headline (`crisis.heading`) and body (`crisis.body`, `crisis.notEvaluated`); `crisis.resourcesTitle` section with one `Card` per resource (name, description, number in JetBrains Mono) and `PrimaryButton` "Llamar al {{number}}" (Call {{number}}) (or `GhostButton` "Abrir" (Open) for a URL; no button for `localEmergency`); fixed footer `GhostButton` "Volver al inicio" (Back to home). Coral (`tertiary`) and amber are **forbidden**: it is neither a Ventana nor a Heuristic Signal. Touch targets ≥ 44 pt, `accessibilityRole="header"`, i18n accessible labels, font scaling without truncation. A `Linking.openURL` failure is ignored (the number stays visible).
- New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/safety/` module in the layers (dependency `src/intake -> src/safety`), route `help-resources`, in-memory flag state covered by `deleteAllData`, status line.
- `CONSTRAINTS.md`: update — new rule: **MUST** run local detection before sending content to the proxy (`requestPrefill`) and before `evaluate()` in `confirmFacts` (also the session's LLM flag); **MUST NOT** apply, save or log the result of an extraction with `crisisSignal: true`; `src/safety` **MUST NOT** return or log the detected fragment. Extend rule 34 if needed (no new network exceptions).
- `AGENTS.md`: not needed (the product rule already exists).
- `CONTEXT.md`: update — terms "crisis signal" and "Help resources".
- `docs/architecture/modules.md`: update — `src/safety/` section and changes in `prefill.ts`/`facts.ts`/components.
- `docs/domain-model.md`: brief update of the edge case (two layers, the Draft is saved, it is not evaluated).
- `docs/risks-and-open-questions.md`: move "Crisis resources per country" to Decided (D1–D8, pending human review); close/update the rows "content persisted before detection" and "Dilemma with an LLM signal gets prefilled"; add residual risks (D4 after restart; texts from other screens not scanned; pattern false negatives).

## Product Rules Impact

- Deterministic Engine, the LLM does not classify: applies — the Engine does not change; detection lives outside `src/engine/`. The LLM flag only **blocks** (it never evaluates or classifies Options). `purity.test.ts` stays green.
- Ventana without Pre-mortem/Containment/L_max: n/a.
- Sealed Reasoning: n/a (`decision` is not touched).
- No invented probabilities: applies — the screen shows no risk scores or "% crisis"; detection returns categories.
- Dilemma content does not leave the device: applies — local detection prevents **sending** text with a signal to the proxy (test: gate not called); no logs or content in errors/routes (`src/safety` boundaries test and `CrisisSignalError` privacy test).
- Crisis signals interrupt and show help: applies — the purpose of the feature (scenarios 1–5).
- i18n ES/EN: applies — new keys: `crisis.title`, `crisis.heading`, `crisis.body`, `crisis.notEvaluated`, `crisis.resourcesTitle`, `crisis.call` (`{{number}}`), `crisis.callLabel` (`{{name}}`, `{{number}}`), `crisis.open`, `crisis.openLabel` (`{{name}}`), `crisis.backHome`, `crisis.resources.{es024,es112,us988,us911,gbSamaritans,gb999,localEmergency,findAHelpline}.{name,description}`.
- `CONSTRAINTS.md` rules touched: i18n (19) and not translating user text (20); colors from `@/theme` and restricted coral (13, 17); `fontWeight` (16); route in `Stack.Protected` (33); content privacy (34); `confirmFacts` (36: the crisis gate goes before `evaluate()` and without writing); prefill without writes (54); proxy gate (55); in-memory state and `deleteAllData` (47); `Clock` (time is not used); no migration (23: schema stays v3); `await` with `renderRouter`/`fireEvent` (11); nothing in `app/` except the route (9).

## Implementation Plan

1. Pure `src/safety/` (detection, patterns, flags, resources, error) with its test battery.
2. Integrate into `requestPrefill` and `confirmFacts` + service tests.
3. Screen + route + i18n; integrate into `DilemmaDraftEditor` and `FactsForm`; `deleteAllData`.
4. `renderRouter` flow test; negative checks; docs; emulator smoke test; evidence.

## Implementation Tasks

- [ ] `crisisPatterns.ts` + `detection.ts`: normalization and ES/EN patterns per category (D7).
- [ ] `detection.test.ts`: ≥ 8 fictitious phrases per language spread over the 3 categories (incl. uppercase, without accents, inside a long text, in an Option); ≥ 10 false positives per language; cross detection (EN phrase with ES UI); the output contains no text.
- [ ] `llmCrisisFlags.ts` + test (fingerprint changes on edit, `clear`).
- [ ] `resources.ts` + test (ES/US/GB/fallback; `null`/unknown -> fallback; every `id` has `name`/`description` in ES and EN; `tel:` only with digits).
- [ ] `safety-boundaries.test.ts`: `src/safety` without `fetch(`, `console.`, imports of `@/llm`, `@/db`, `@/intake`.
- [ ] `requestPrefill`: local detection before the gate; LLM `crisisSignal` -> flag + `crisis_signal`. Tests: spy not called; result not returned.
- [ ] `confirmFacts`: local/llm `CrisisSignalError` before `evaluate()`; tests without writes.
- [ ] `CrisisResourcesScreen`, `app/help-resources.tsx`, `_layout.tsx`, i18n keys.
- [ ] Editor: after saving with a signal -> D5. `FactsForm`: `crisis_signal` and `CrisisSignalError` -> D5.
- [ ] `deleteAllData` empties flags + test.
- [ ] `src/__tests__/crisis-interruption.test.tsx` (scenarios 1–6, including EN/GB region and fallback with `jest.mocked(getLocales)`, spied `Linking.openURL`).
- [ ] Durable docs, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/safety src/intake src/privacy src/__tests__/crisis-interruption.test.tsx` green.
- Standard gate: `./init.sh` (feature list + typecheck + lint + test); guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `llm-boundaries` not relaxed.
- Offline: scenario 3 (spy gate not called; with a gate failing with `network` it is interrupted as well) and scenarios 1/5 without a configured gate.
- Flow: `src/__tests__/crisis-interruption.test.tsx` (new); `facts-prefill.test.tsx` and `dilemma-draft.test.tsx` stay green.
- Android smoke test (Expo Go, shared emulator): `npx expo start --android --port 8083`. ES: new Dilemma with a fictitious phrase -> Save -> Help resources (screenshot), "Back to home" -> Intake with the Draft; EN (Settings) -> repeat (screenshot). Screenshots in `docs/evidence/crisis-signal-interruption/`. **Never** `adb shell pm clear` or wipe Expo Go data: if the emulator database is from another schema (`DatabaseVersionError`), record it as a smoke-test blocker and rely on the tests. Do not press "Call" on the emulator beyond checking that it opens the dialer. iOS not verified.

### Negative Checks

1. `hasCrisisSignal` always returns `false` -> `detection.test.ts` (positives) and scenarios 1, 3, 5 of `crisis-interruption.test.tsx` fail.
2. Add a loose pattern (`/\bmat(ar|ando)\b/` or `/\bdie\b/`) -> the false positives of `detection.test.ts` fail.
3. Move local detection in `requestPrefill` after calling the gate -> "the gate is not called" fails (prefill and flow).
4. Ignore the LLM `crisisSignal` in `requestPrefill` -> prefill.test and scenario 4 fail.
5. Remove the gate from `confirmFacts` -> facts.test (no writes) and scenario 5 fail.
6. Remove `clearLlmCrisisFlags()` from `deleteAllData` -> `deleteAllData.test.ts` fails.
7. Remove `GB` from `resources.ts` -> `resources.test.ts` and scenario 2 fail.
Record how many tests fail for each and that the tree is identical after reverting (`git diff --stat`).

## Evidence To Capture

- Output of `./init.sh` (suites/tests), results of the 7 negative checks, names of the new tests, ES/EN screenshots (or documented emulator blocker), in `docs/evidence/crisis-signal-interruption/evidence.md` on acceptance and a line in `feature_list.json`; brief session in `PROGRESS.md` with the pending human review of D6 and the D4 risk.

## Validator Checklist

- [ ] Scope: only detection, interruption and screen; no changes in `proxy/`, `src/llm/`, `src/engine/`, migrations or `disclaimer.*`.
- [ ] Scenarios 1–6 covered by `crisis-interruption.test.tsx` and service tests.
- [ ] No text with a local signal reaches the LLM gate; none is evaluated; the flagged LLM result is not applied.
- [ ] No content in logs, errors, routes or AsyncStorage; `src/safety` without network.
- [ ] Screen without coral/amber, ES/EN i18n texts, resources marked as pending human review.
- [ ] Negative checks run and reverted; guards not relaxed; the change of the D10 test is justified.
- [ ] Durable docs, `feature_list.json` and `PROGRESS.md` updated.
