# Feature Implementation Spec: The app prefills the Facts form with the LLM extraction

## Source Feature

- `id`: llm-facts-prefill
- `area`: intake
- `depends_on`: [`facts-manual-form`, `llm-proxy-extraction`] (both `accepted`, HEAD 4413857)
- `status`: not_started (at planning time, 2026-12-09; GitHub issue #19, branch `feature/llm-facts-prefill`)
- `source`: `feature_list.json` (verification: "Test with simulated proxy: success prefills, error opens an empty form", "Test: never evaluated without user confirmation")

## Goal

In the Facts form of a Draft, the user taps "Pedir análisis" (Request analysis): the app sends the Dilemma's text and Options to the proxy (`requestExtraction`, the only content egress) and, if the response is valid, prefills **in memory** the answers of the Options (and, if the Draft has no user Options, proposes the LLM's Options to add them). The user reviews, corrects and taps "Confirmar Hechos" (Confirm Facts) as always; only then is anything written and evaluated. If the network, the proxy or the schema fails, the form stays empty (as it was) with a notice. It closes the open obligations in `PROGRESS.md`: anonymous installation token and endpoint URL.

## Decisions (non-interactive session: the recommended option is taken and the reason recorded; copied to `docs/risks-and-open-questions.md`)

- **D1 — Entry point**: "Request analysis" button in a card at the top of `FactsForm`, visible only if the Dilemma is `draft` and some Option is **blank** (no answer at all, empty texts, no domains). It is not launched when opening the form nor from the editor. **Reason**: sending content off the device must be an explicit per-request action (rate limit 10/h per token); the form is where the result is reviewed, and this way no content or flags need to be passed between screens (route parameters only carry ids). Discarded: automatic analysis on open; button in the editor with a route parameter.
- **D2 — Never evaluated without confirmation**: the prefill only changes the React state of `FactsForm`; it does not write `option_facts`, nor touch `facts_confirmed_at` or `status`. The only path to `evaluated` is still "Confirm Facts" → `confirmFacts` (unchanged). Prefilled answers count as unconfirmed changes (leaving asks "¿Salir sin guardar?" (Leave without saving?)). "Confirm Facts" is disabled while the analysis is in progress.
- **D3 — Do not overwrite the user**: only blank Options are prefilled, with `toOptionFactsAnswers` (LLM `null` = unanswered question, never "I don't know"); an Option with any answer is not touched. **Reason**: do not mix user and LLM answers within an Option nor lose work (e.g. answers kept after editing the Draft).
- **D4 — Matching Options**: the Draft's status quo ↔ the Option with `isStatusQuo: true`; each user Option ↔ the returned non-status-quo Option with the same normalized description (`trim`, collapsed spaces, `toLocaleLowerCase()`), each used once. Unmatched → stays blank and the partial notice is shown. If the Draft has user Options, extra Options proposed by the LLM are ignored. **Reason**: the prompt asks to keep the wording sent; matching by position is fragile if the LLM reorders.
- **D5 — Draft without user Options** (`needsOptions` state): the "Request analysis" card also appears there; on success it shows the proposed Options (no status quo, no normalized duplicates nor equal to the saved status quo, at most `DRAFT_LIMITS.userOptionsMax`) as selectable chips (all selected) and "Añadir al Borrador" (Add to Draft). On tapping it, `saveDraft` saves the current text and archetype with the selected ones (≥ 1), the form is reloaded and those Options are prefilled with the **same** result (D4), without a second call. No valid proposals → notice `prefill.errors.noOptions`. **Reason**: "the Options appear prefilled for the user to confirm or correct": adding them is an explicit confirmation, and they remain editable later in the editor (Facts are kept by id, Q8).
- **D6 — Errors**: any failure leaves the answers as they were and shows an accessible notice (`accessibilityLiveRegion="polite"`) with three texts: `offline` (`network`, `timeout`), `rateLimited` (`rate_limited`) and `generic` (the rest: `invalid_response`, `server_error`, `unauthorized`, `invalid_input`, `insecure_endpoint`, `not_configured`, `token_unavailable`). Retrying is possible. Errors with a code, no content; nothing in `console.*`.
- **D7 — Anonymous installation token**: AsyncStorage key `antifragile.installationToken` (`src/llm/installationToken.ts`, `getOrCreateInstallationToken`), lazily generated on the first request with `Crypto.randomUUID()` from `expo-crypto` (`npx expo install expo-crypto`; injectable generator for tests), validated with `INSTALLATION_TOKEN_PATTERN`, which moves to `src/llm/extraction/contract.ts` and is imported by `proxy/handler.ts` (single source). Invalid stored value → regenerated. No in-memory cache (read every time). AsyncStorage failure → `token_unavailable`. **Reason**: the token is not a secret (it is self-generated and forgeable, it only serves rate limiting), so SecureStore adds nothing and would add another native dependency; the `antifragile.` prefix is already covered by `deleteAllData` (after deleting, a new one is generated). `Math.random` discarded (not cryptographic).
- **D8 — Endpoint URL**: `app.json` → `expo.extra.extractionEndpoint`, read with `expo-constants` in `src/llm/config.ts` (`getExtractionEndpoint(): string | null`). Today it is **not set** (there is no deployed proxy): no value → `not_configured` → generic notice. `http://` is rejected by the client (`insecure_endpoint`). **Reason**: no `.env` or `EXPO_PUBLIC_*` (reading/creating `.env` is forbidden); the URL is public anyway. Setting it is part of deploying the proxy (`proxy/README.md`).
- **D9 — Injection**: `src/llm/gateway.ts` with `type ExtractDilemma = (request: ExtractionRequest) => Promise<ExtractDilemmaResult>` (`ExtractionClientResult` + codes `not_configured`/`token_unavailable`), `getExtractDilemma()`/`setExtractDilemma()` (`setNotificationScheduler` pattern). The default value composes config + token + `platformFetch` + `requestExtraction`. `platformFetch` is exported from `src/llm/client.ts` (`fetch(` still only there). Tests use a simulated proxy (`setExtractDilemma(fake)`) or `requestExtraction` with a double `fetchFn`; never network or a real key.
- **D10 — Crisis signal**: `crisisSignal` is returned in the prefill service result, but this feature does **not** act on it (no help screen): `crisis-signal-interruption` will, which depends on this one and is next in the list. **Reason**: scope; today the manual form does not interrupt either. Risk recorded.
- **D11 — Candidate Assumptions**: ignored (neither UI nor persistence); `commit-canica-decision` will use them.
- **D12 — Prefill marker**: *(notice text superseded on 2026-12-24 by `prefill-coverage-notice`, D2: it now says how many questions were answered; the rest stands)* after a prefill, neutral notice "Respuestas propuestas por la IA a partir de tu texto: revísalas antes de confirmar" (Answers suggested by the AI from your text: review them before confirming) (+ partial notice if some Option was left unmatched). Questions the LLM left as `null` appear unanswered and are counted by the existing progress. No per-question marker (out of scope).

## Implementation decisions (implementer, non-interactive session)

- **I1 — Proposals as checkboxes**: the proposed Options (D5) are shown with `FactMultiQuestion` (accessible checkbox pills, all checked), not with `Chip`, because `Chip` is not interactive. It reuses an existing pattern of the form.
- **I2 — Extra service codes**: `requestPrefill` returns `unavailable` if the Dilemma is no longer `draft` (or does not exist) and `server_error` if the injected extraction throws (it never throws). A failure of "Add to Draft" → generic notice. All go to the `prefill.errors.generic` text.
- **I3 — `expo-crypto` in Jest**: jest-expo leaves `randomUUID()` unimplemented (`undefined`); `jest.setup.ts` replaces it with Node's `crypto.randomUUID` (same shape).
- **I4 — Card copy**: "Tu texto se envía al servidor de análisis solo al pulsar el botón, y nada se evalúa hasta que confirmes." (Your text is sent to the analysis server only when you tap the button, and nothing is evaluated until you confirm.) Claiming that the server does not store it was avoided (the provider's retention is still unverified, see the disclaimer's risks).
- **I5 — "Confirm Facts" disabled during the analysis**: implemented (`disabled={saving || running}` and a guard in `confirm`), but without an automated test: in RNTL v14 `fireEvent.press` waits inside `act` for the async handler to finish, so the intermediate state is not observable without overlapping `act`s (which break the suite). Left as verification by code review.

## Non-Goals

- Crisis interruption and help resources (`crisis-signal-interruption`); explanations written by the LLM (`llm-explanations`); candidate Assumptions.
- Changes in the proxy other than importing `INSTALLATION_TOKEN_PATTERN`; deploying the proxy or setting the real URL; prompt or schema changes.
- Changes in `src/engine/`, `ENGINE_VERSION`, `confirmFacts`, migrations or `option_facts`.
- Prefill on `evaluated` Dilemmas ("Correct Facts"), editing Options inside the form, per-question marker, result caching.

## Job Story

When I have written my Dilemma and do not want to answer twelve questions per Option from scratch,
I want the app to propose the answers from my text,
so I can review them, correct what does not fit and confirm faster, knowing that nothing is evaluated without my confirmation.

## Acceptance Scenarios

1. **Success prefills**: Given a Draft with 1 user Option + status quo, without Facts, and a simulated proxy that returns `valid-es` with the same descriptions. When the user taps "Request analysis". Then the questions with an LLM value appear selected in both Options, the `null` ones unanswered, the D12 notice is visible; the database still has `status = 'draft'`, `facts_confirmed_at` NULL and 0 `option_facts` rows.
2. **Error opens empty**: Given the same Draft. When the simulated proxy returns `network`, `timeout`, `rate_limited` or `invalid_response` (also an off-schema body through the real `requestExtraction` with a double `fetchFn`). Then the form stays blank with the corresponding notice (D6), without writes or content in `console.*`; retrying successfully prefills.
3. **Never evaluated without confirmation**: after scenario 1, there is no navigation to `/evaluation/<id>` and the database does not change (also after waiting and re-rendering); back → "¿Salir sin guardar?" (Leave without saving?) and "Salir" (Leave) writes nothing. Only when completing what is pending and tapping "Confirm Facts" does the Dilemma move to `evaluated` and the Evaluation open.
4. **Does not overwrite**: Given one Option with kept answers and another blank. When the user requests analysis. Then only the blank Option changes.
5. **Partial match**: Given a user Option whose description the LLM does not return. Then it stays blank and the partial notice is shown; the status quo is prefilled.
6. **No user Options**: Given a Draft with 0 user Options. When the user requests analysis successfully, deselects one proposal and taps "Add to Draft". Then the Draft saves only the selected ones (plus the existing status quo), the form shows those Options prefilled without a second call to the proxy, and it is still not evaluated.
7. **Token**: the first request generates and stores `antifragile.installationToken` (valid pattern) and sends it as `Bearer`; the second reuses the same one; `deleteAllData` deletes it and the next request generates another.
8. **No endpoint**: without `extra.extractionEndpoint` → `not_configured`, generic notice, no `fetch`.
9. **Bilingual**: the request uses `dilemma.language`; in EN all new texts appear in English; Option descriptions are not translated.

## Repository Research

### Files Inspected

- `src/llm/client.ts`, `src/llm/mapping.ts`, `src/llm/index.ts`, `src/llm/extraction/contract.ts`, `validate.ts` — client (injected `ClientFetch`, error codes), `toOptionFactsAnswers`, contract.
- `src/llm/__tests__/llm-boundaries.test.ts` — `fetch(` only in `client.ts`; no `ANTHROPIC_`.
- `proxy/handler.ts` (`INSTALLATION_TOKEN_PATTERN`), `proxy/prompt.ts` (keeps the wording of the Options sent; always a status quo), `proxy/README.md`, `proxy/__tests__/fixtures/valid-*.json`.
- `src/intake/facts.ts` (`loadFactsForm`, `emptyAnswers`, `applicableFields`, `confirmFacts`), `src/intake/drafts.ts` (`saveDraft`, `loadDraft`, `DRAFT_LIMITS`), `src/intake/components/FactsForm.tsx`, `DilemmaDraftEditor.tsx`, `app/facts/[id].tsx`.
- `src/privacy/deleteAllData.ts` and its test (deletes by the `antifragile.` prefix), `src/notifications/` (get/set pattern).
- `src/db/records.ts` (`DilemmaRecord.language`), `app.json`, `package.json` (no `expo-crypto` nor `expo-secure-store`; `expo-constants` present), `jest.setup.ts`.
- `docs/specs/llm-proxy-extraction.md` (D7, D11, D12), `docs/specs/facts-manual-form.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`.

### Existing Patterns To Follow

- React-free service in `src/intake/` with errors by code; components in `src/intake/components/`.
- Injectable module registry (`getNotificationScheduler`/`setNotificationScheduler`).
- Flows with `renderRouter` in `src/__tests__/` (`facts-form.test.tsx`, `evaluation-screen.test.tsx`), `await` on `renderRouter`/`fireEvent`.
- Import cycle: `src/llm/mapping.ts` imports `@/intake/facts`; the new `src/intake/prefill.ts` imports `@/llm`. `facts.ts` must **not** import `prefill.ts`, and `mapping.ts` keeps importing `@/intake/facts` (not the `@/intake` index).

### Current Gaps

- There is no token, endpoint URL, connected platform `fetch` nor deployed proxy (real success is only tested with doubles). `expo-crypto` is not installed.

## Technical Approach

1. `src/llm/extraction/contract.ts`: export `INSTALLATION_TOKEN_PATTERN`; `proxy/handler.ts` imports it (re-export it from there if some test uses it).
2. `src/llm/client.ts`: `export const platformFetch: ClientFetch = (url, init) => fetch(url, init);`.
3. `src/llm/config.ts`: `getExtractionEndpoint()` from `Constants.expoConfig?.extra?.extractionEndpoint` (non-empty string or `null`).
4. `src/llm/installationToken.ts`: `INSTALLATION_TOKEN_KEY`, `getOrCreateInstallationToken(generate = () => Crypto.randomUUID())`.
5. `src/llm/gateway.ts` (D9); export everything from `src/llm/index.ts`.
6. `src/intake/prefill.ts` (pure except the last one): `buildExtractionRequest(form)` (Dilemma language, text, user descriptions in order; no `options` if there are none), `isBlankAnswers(a)`, `applyExtraction(form, answers, result) → { answers, prefilledOptionIds, unmatchedOptionIds }` (D3–D4), `proposedOptions(result, statusQuoDescription)` (D5), `requestPrefill(db, dilemmaId, extract = getExtractDilemma())` → `{ ok: true, form, result, crisisSignal } | { ok: false, code }` (loads with `loadFactsForm`, only `draft`; never throws on network), `addProposedOptions(db, clock, dilemmaId, descriptions)` → `saveDraft` with `text`/`archetype` from `loadDraft`.
7. `FactsForm.tsx`: state `analysis: 'idle' | 'running' | 'done' | 'error'`, `prefillError`, `proposals`; "Request analysis" card (D1/D5) with `PrimaryButton`/`GhostButton` and `Chip`; apply with `setAnswers` (not `setInitial`, so it counts as a change); disable "Confirm Facts" while `running`; ignore results after unmount (`active`).
8. i18n `prefill.*` ES/EN; `ARCHITECTURE.md`, `CONSTRAINTS.md`, `modules.md`, `proxy/README.md`.

## Expected File Changes

- `src/llm/extraction/contract.ts`, `src/llm/client.ts`, `src/llm/index.ts` — modify.
- `src/llm/config.ts`, `src/llm/installationToken.ts`, `src/llm/gateway.ts` — create; tests in `src/llm/__tests__/` (`installationToken.test.ts`, `gateway.test.ts`, `config.test.ts`).
- `proxy/handler.ts` — modify (import the pattern).
- `src/intake/prefill.ts` + `src/intake/__tests__/prefill.test.ts` — create; `src/intake/index.ts` — modify.
- `src/intake/components/FactsForm.tsx` — modify.
- `src/__tests__/facts-prefill.test.tsx` — create (`renderRouter` flow).
- `src/privacy/__tests__/deleteAllData.test.ts` — modify (seed and check `antifragile.installationToken`).
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- `package.json`, `package-lock.json` — modify via `npx expo install expo-crypto`; `jest.setup.ts` — `expo-crypto` mock only if jest-expo does not resolve it.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `proxy/README.md`, `docs/domain-model.md` (one sentence) — modify.

## Visual Design Impact

- UI involved: yes. Design source: `DESIGN.md` (binding tokens) + primitives `Card`, `PrimaryButton`, `GhostButton`, `Chip`.
- States: analysis card (initial, "Analizando…" (Analyzing…) disabled, success notice, partial notice, error), Option proposals with selectable chips.
- Color: neutral notices (`onSurfaceVariant`); error with `colors.error`; **no coral** (it is not Ventana/Ruin). No figures nor "% confidence". New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/llm` (gateway, config, token), AsyncStorage inventory (`antifragile.installationToken`), document status.
- `CONSTRAINTS.md`: update — (1) the AsyncStorage rule allows the installation token as the only non-UI key; (2) new: the prefill **MUST NOT** write `option_facts`, `facts_confirmed_at` or `status`: only `confirmFacts` after "Confirm Facts"; and **MUST NOT** overwrite user answers; (3) the call to the proxy from the app **MUST** go through `getExtractDilemma()`.
- `AGENTS.md`: not needed (no change to the agent workflow).
- Others: `docs/architecture/modules.md` (`src/llm`, `FactsForm`), `proxy/README.md` (URL in `extra.extractionEndpoint`, token resolved), `docs/domain-model.md` (prefill only in memory until confirmed), `docs/risks-and-open-questions.md` (already updated by the planner).

## Product Rules Impact

- Deterministic Engine; the LLM only extracts: **applies** — the prefill only proposes form answers; classification is done by `evaluate` on confirmation. Test: scenarios 1 and 3.
- Ventana without Pre-mortem: n/a. Sealed Reasoning: n/a (no trigger is touched).
- No invented probabilities: **applies** — the schema does not accept numbers; the new texts carry no `%` or figures (catalog test of the `prefill` block).
- Content off the device: **applies** — it only leaves through `requestExtraction` (`https://`, existing exception); nothing in `console.*`, AsyncStorage (the token is not content), routes or errors. Test: `console` spies and AsyncStorage keys in the flow; `llm-boundaries` stays green.
- Crisis: **applies partially** — D10: the flag is exposed; the interruption belongs to `crisis-signal-interruption`.
- i18n ES/EN: **applies** — new keys: `prefill.title`, `prefill.body`, `prefill.request`, `prefill.running`, `prefill.applied`, `prefill.partial`, `prefill.proposals.title`, `prefill.proposals.add`, `prefill.errors.offline`, `prefill.errors.rateLimited`, `prefill.errors.generic`, `prefill.errors.noOptions`.
- `CONSTRAINTS.md` rules touched: AsyncStorage `antifragile.*`; every new store in `deleteAllData` and its test; content only through `src/llm/client.ts`; `fetch(` only in the client and no `ANTHROPIC_`; LLM `null` = unanswered; confirming Facts only with `markEvaluated`; in-place `saveDraft` (Q8); `npx expo install`; `Clock`; i18n and no UI/color literals; `await` with `renderRouter`.

## Implementation Plan

1. `src/llm` infrastructure (pattern, `platformFetch`, config, token, gateway) with unit tests; install `expo-crypto`.
2. Service `src/intake/prefill.ts` with unit tests (matching, no overwrite, proposals, errors).
3. UI in `FactsForm` + i18n + `facts-prefill.test.tsx` flow.
4. `deleteAllData` test with the token; durable docs; gate, negatives, smoke.

## Implementation Tasks

- [ ] `INSTALLATION_TOKEN_PATTERN` to the contract; the proxy imports it; proxy tests green.
- [ ] `platformFetch`, `getExtractionEndpoint`, `getOrCreateInstallationToken`, `get/setExtractDilemma` + tests (no endpoint → `not_configured` without calling; persistent token; invalid token regenerated; correct Bearer).
- [ ] `prefill.ts` + `prefill.test.ts` (fixtures `proxy/__tests__/fixtures/valid-es.json`/`valid-en.json` read as a validated `ExtractionResult`).
- [ ] `FactsForm`: card, proposals, notices, blocking confirm during analysis.
- [ ] i18n ES/EN; guards green.
- [ ] `facts-prefill.test.tsx` (scenarios 1–6, 9) with `setExtractDilemma(fake)` and reset in `afterEach`.
- [ ] `deleteAllData.test.ts` includes `antifragile.installationToken`.
- [ ] Durable docs.

## Verification Plan

- `npx jest src/llm src/intake/__tests__/prefill.test.ts src/__tests__/facts-prefill.test.tsx src/privacy proxy/__tests__`.
- Gate: `./init.sh` (feature list + `npm run typecheck` + `npm run lint` + `npm test`), exit 0. It does not start long-running processes.
- `npx expo-doctor` after installing `expo-crypto` (record the result; the previous 19/20 drift is known).
- Flow: `src/__tests__/facts-prefill.test.tsx` (`renderRouter`) covers success, error, no evaluation, proposals and EN.
- Device smoke (Android emulator + Expo Go, `npx expo start --android`), ES and EN: Draft with Option → Facts → "Request analysis" → generic notice (no endpoint configured) and empty form; in airplane mode, the same result; Draft without Options → card visible. Screenshots in `docs/evidence/llm-facts-prefill/`. Real success is not verified on device (there is no deployed proxy). iOS not verified.

### Negative Checks

1. `applyExtraction` calls `confirmFacts`, or `FactsForm` navigates to the Evaluation after the prefill → scenario 3 fails.
2. `applyExtraction` maps `null` to `'unknown'` (does not use `toOptionFactsAnswers`) → prefill and flow tests fail.
3. Remove the blank-Option condition (overwrites) → scenario 4 fails.
4. On error, apply answers or do not show the notice → scenario 2 fails.
5. Match by position instead of by description → scenario 5 fails.
6. Store the token under a key without the `antifragile.` prefix → `deleteAllData.test.ts` and the token test fail.
7. Call `fetch(` directly in `gateway.ts` → `llm-boundaries.test.ts` fails.
8. `console.log` of the result in `requestPrefill` → the flow privacy test fails.

Record how many tests fail for each one and revert to an identical tree.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), focused tests, negatives with their number of failures, `npx expo-doctor`, ES/EN screenshots in `docs/evidence/llm-facts-prefill/`.

## Validator Checklist

- [ ] Scope: no crisis UI, no changes in Engine, migrations, `confirmFacts`, prompt or schema; the proxy only imports the pattern.
- [ ] Scenarios 1–9 covered; `renderRouter` flow present.
- [ ] No database write by the prefill except "Add to Draft" (`saveDraft`); evaluate only with "Confirm Facts".
- [ ] Token in `antifragile.installationToken`, covered by `deleteAllData` and its test; documented in the inventory.
- [ ] No `.env`, `EXPO_PUBLIC_*` nor key; tests with doubles, no network.
- [ ] Negatives run and reverted; guards not relaxed.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `modules.md`, `proxy/README.md`, `PROGRESS.md`, `feature_list.json` updated.
