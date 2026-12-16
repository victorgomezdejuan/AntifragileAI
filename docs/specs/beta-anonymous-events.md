# Feature Implementation Spec: During the beta, anonymous events are recorded with consent

## Source Feature

- `id`: beta-anonymous-events
- `area`: observability
- `depends_on`: blind-review-reveal (accepted), checkin-reminders (accepted)
- `status`: not_started (at planning time)
- `source`: `feature_list.json` — "If the user accepts, the app sends anonymous events (dilema_evaluado, decision_comprometida, checkin_completado, revision_revelada) without any user text." Verification: "Test: without consent nothing is sent" and "Test: the payload of each event contains no free-text fields". Note: needed to measure success criteria 2 (≥ 3 Decisions per beta user) and 3 (≥ 50 % complete their first Blind Review) from `docs/build-brief.md`.

## Goal

Give the beta a way to measure success criteria 2 and 3 without breaking privacy: an **opt-in consent** in Settings (off by default) and, only with it on **and** with an `https://` endpoint configured in `app.json` (`expo.extra.betaEventsEndpoint`, currently unset), the app sends four **anonymous events** with a closed payload: event name, schema version, a random beta identifier (not the LLM proxy token) and, only in `decision_comprometida`, the class (`canica`/`ventana`). No user text, entity id, date or figure. Without consent, or without an endpoint, the identifier is neither read nor generated and there is no network. Revoking or "Delete all my data" erases consent and identifier.

## Non-Goals

- Event server/receiver, metrics dashboard or deployment (there is no deployed proxy; the endpoint stays unset). Nor a handler in `proxy/`.
- Persistent queue, retries or deferred sending: a failed send is lost (D7).
- Crash reporting, proxy metrics, events other than the four, extra properties (language, platform, app version, number of Check-in changes, Fulfillment, Confidence).
- Asking for consent in onboarding or changing the `disclaimer.*` text (`DISCLAIMER_VERSION` is not bumped; D9).
- SQLite migration (there is no new domain store; the schema stays at v5).

## Job Story

When I am trying the beta and want to help improve it,
I want to be able to turn on (and off) the sending of usage events without any of my text,
so the team knows whether the Decision → Review cycle works without exposing my Dilemmas.

## Users And Permissions

- Single local user with the disclaimer accepted; Settings is already inside `Stack.Protected` (no new route).

## Planner decisions

Non-interactive session: recommended option; the **[human review]** ones should be confirmed in the PR.

- **D1 — New module `src/telemetry/`** (no React except `components/`): `events.ts` (pure TS: types, names, payload construction and validation), `consent.ts` (AsyncStorage), `config.ts` (`getBetaEventsEndpoint`, `expo-constants`, same pattern as `src/llm/config.ts`), `client.ts` (`sendBetaEventPayload`, `https://` required, 10 s timeout, never throws), `gateway.ts` (injectable gate `getRecordBetaEvent`/`setRecordBetaEvent` + `createRecordBetaEvent(deps)`) and `track.ts` (`trackBetaEvent(event): Promise<BetaEventResult>`, which callers use with `void`). The network uses `platformFetch`/`ClientFetch` imported from `@/llm/client` (the app's only `fetch(`: `llm-boundaries.test.ts` is **not** touched).
- **D2 — Closed payload** `BetaEventPayload` = `{ schema: 1, event: BetaEventName, betaId: string }` and, only for `decision_comprometida`, additionally `decisionClass: 'canica' | 'ventana'`. `BETA_EVENT_NAMES = ['dilema_evaluado','decision_comprometida','checkin_completado','revision_revelada'] as const`. `BetaEvent` (input of `trackBetaEvent`) is the discriminated union `{ name: 'decision_comprometida'; decisionClass } | { name: <the other three> }`. `buildBetaEventPayload(event, betaId)` and `parseBetaEventPayload(unknown)` (exact keys, `schema === 1`, name in the list, `betaId` UUID v4 by pattern, `decisionClass` present only in, and required in, `decision_comprometida`); the gateway validates **before** sending (`invalid` with no network). Body: `JSON.stringify(payload)`; headers only `content-type: application/json` (no `authorization`).
- **D3 [human review] — Random beta identifier** `antifragile.betaEventsId` (UUID v4 from `expo-crypto`), distinct from `antifragile.installationToken` so events cannot be linked to LLM requests. It is created when consent is turned on and deleted when it is revoked (turning it on again = new id). It is essential to group by user (criteria 2 and 3); it carries no personal data. If consent is on and the id is missing or invalid, the gateway regenerates it before sending.
- **D4 — Consent** `antifragile.betaEventsConsent` = JSON `{ version: 1, granted: true, decidedAt: <epoch ms from the Clock> }`; absent, invalid or failed read = **no consent** (never assumed). `loadBetaEventsConsent(): Promise<boolean>`, `grantBetaEventsConsent(clock)` (stores consent and creates the id), `revokeBetaEventsConsent()` (deletes both keys). No in-memory cache: the gateway rereads storage on each event (after data deletion there is nothing left to clear in memory).
- **D5 — Gateway order** (`createRecordBetaEvent({ loadConsent, getEndpoint, getOrCreateBetaId, fetchFn, timeoutMs })`): 1) consent → if not, `{ ok: false, code: 'no_consent' }` without reading the endpoint or id and without network; 2) endpoint → `null` = `not_configured` without generating the id or network; 3) id; 4) build + validate the payload (`invalid`); 5) send. Codes: `sent | no_consent | not_configured | id_unavailable | invalid | insecure_endpoint | network | timeout | server_error` (2xx = `sent`; response ignored). Never throws or logs (`console` forbidden in `src/telemetry`).
- **D6 — Emission points in the UI layer**, after the service succeeds and without blocking the flow (`void trackBetaEvent(...)`): `dilema_evaluado` in `FactsForm` after `confirmFacts` (every confirmation counts, including reconfirming an Evaluated one); `decision_comprometida` in `CommitCanicaScreen.seal` after `commitCanicaDecision`/`commitVentanaDecision` with the path's `decisionClass` (`isVentana ? 'ventana' : 'canica'`); `checkin_completado` in `CheckinScreen` after `saveCheckin` **and** after `recordUnchangedCheckin`; `revision_revelada` in `BlindReviewScreen.reveal` only if `revealBlindReview` returns `{ revealed: true }`. Domain services do not import `@/telemetry`.
- **D7 [human review] — No queue or retry:** immediate best-effort sending; without network the event is lost. Avoids a new store with usage data; the beta may undercount (risk recorded).
- **D8 — `revealBlindReview` returns `Promise<{ revealed: boolean }>`**: `true` only if `markRevealed` wrote; idempotent (already revealed) → `false`. Minimal code change accepted to emit exactly once.
- **D9 [human review] — UI: `BetaEventsConsentCard` card in Settings** (between `LanguageSelector` and the link rows): title "Eventos anónimos de la beta" (Anonymous beta events), text about what is sent (four usage facts and the Decision class; never text, Dilemmas, Assumptions, dates or figures), RN `Switch` (`accessibilityRole="switch"`, `accessibilityLabel` via i18n, `trackColor`/`thumbColor` from `@/theme`, no coral) off by default, and, if `getBetaEventsEndpoint()` is `null`, note `settings.betaEvents.notConfigured` ("Esta versión no tiene servidor de eventos: aunque lo actives, no se envía nada" / "This version has no events server: even if you turn this on, nothing is sent."). Changing the switch calls grant/revoke; if saving fails, the switch returns to its previous value and `settings.betaEvents.error` (alert) is shown. The disclaimer does not change (the beta privacy policy must be reviewed by a human).
- **D10 — Deletion:** both keys carry the `antifragile.` prefix, so `deleteAllData` already deletes them; they are added to the test and to the `deleteData.items.preferences` copy ("…y tu elección sobre los eventos anónimos" / "…and your choice about anonymous events"; it is not disclaimer text).

## Acceptance Scenarios

### Scenario 1: without consent nothing is sent
Given absent consent (initial state) and a fake `https://` endpoint and `fetch` injected
When each of the four events occurs (service and full flow)
Then the result is `no_consent`, `fetch` is not called and `antifragile.betaEventsId` does not exist.

### Scenario 2: with consent and endpoint, one event per action
Given consent on and fake endpoint/`fetch`
When the user confirms Facts, commits a Canica (and a Ventana), completes a Check-in (with changes and "Todo sigue igual" / "Nothing has changed") and reveals a Review
Then exactly one POST per action is sent to the endpoint with `{ schema: 1, event, betaId }` (+ correct `decisionClass` on commit), the same `betaId` in all; revealing an already revealed one again does not send.

### Scenario 3: the payload contains no free text
Given any valid `BetaEvent`
When the payload is built and validated
Then its keys are exactly those of D2, each value is a closed constant or the UUID; the validator rejects extra keys, unknown names, `decisionClass` outside the list or on another event, and a non-UUID `betaId`. In the flow, no sent body contains the text of the Dilemma, Options, Criterion, Assumptions, Actual Outcome or numeric entity ids.

### Scenario 4: no endpoint configured
Given consent on and `getBetaEventsEndpoint()` = `null` (actual state of `app.json`)
When an event occurs
Then `not_configured`, no network and no id generated; Settings shows the server-not-configured note.

### Scenario 5: turn on, turn off and persist
Given Settings with the switch off
When the user turns it on, restarts the app and turns it off
Then after turning it on, consent (`decidedAt` = Clock) and id exist; after restarting the switch is still on; after turning it off both keys disappear and events go back to `no_consent`.

### Scenario 6: deleting all data revokes
Given consent and id stored
When "Borrar todos mis datos" (Delete all my data)
Then neither key exists and the next event is `no_consent`.

### Scenario 7: failures with no effect on the flow
Given consent and an `http://` endpoint, or a `fetch` that throws, takes longer than the timeout or responds 500
When an event occurs
Then `insecure_endpoint`/`network`/`timeout`/`server_error`, nothing is logged to `console` and the screen completes its normal flow (navigation and states the same as without telemetry).

### Scenario 8: ES and EN
Given EN as the language
Then the card and the note are shown in English (keys in both catalogs).

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/technical-discovery.md` (Observability: "Opt-in anonymous events during the beta…"), `docs/build-brief.md` (criteria 2 and 3), `docs/risks-and-open-questions.md` (no previous telemetry entry).
- `src/llm/{config,gateway,client,installationToken,index}.ts` — endpoint pattern in `expo.extra`, injectable gate, `platformFetch` (the only `fetch(`), UUID token with `expo-crypto`.
- `src/llm/__tests__/llm-boundaries.test.ts` — `fetch(` only in `src/llm/client.ts`.
- `src/privacy/deleteAllData.ts` and `__tests__/deleteAllData.test.ts` — deletes all `antifragile.*` keys.
- `app/settings.tsx`, `src/components/LanguageSelector.tsx` (card with `Card`), `src/__tests__/settings-language.test.tsx` (Settings flow pattern).
- `src/intake/components/FactsForm.tsx` (l. ~306), `src/decision/components/CommitCanicaScreen.tsx` (`seal`, `isVentana`), `src/tracking/components/CheckinScreen.tsx` (`save`, `confirmUnchanged`), `src/review/components/BlindReviewScreen.tsx` (`reveal`), `src/review/reveal.ts` (`revealBlindReview` → `void`, idempotent).
- `src/i18n/locales/es.ts` (`settings`, `deleteData`, `disclaimer` — the latter without mention of telemetry), `app.json` (no `extra`).

### Existing Patterns To Follow

- Injectable gate with `get*/set*` and `create*(deps)` (`src/llm/gateway.ts`); configuration through `expo.extra` without `.env`; errors by code without content.
- Flows with `renderRouter` and `await fireEvent.*`; official AsyncStorage mock; `createFixedClock`.

### Current Gaps

- There is no event receiver or URL: on device only the UI and the absence of sending can be verified. Actual sending is covered only with a fake `fetch`.

## Technical Approach

See D1–D10. The four emission points call `trackBetaEvent` without `await`; the decision to send lives entirely in the gateway (consent → endpoint → id → validated payload → `https` → `fetch`). Tests replace the gate with `setRecordBetaEvent(createRecordBetaEvent({ getEndpoint: () => 'https://events.test/beta', fetchFn: fake }))` (real AsyncStorage consent) and restore it in `afterEach`. To assert the absence of sending, wrap the recorder and wait (`waitFor`) for a result before checking that `fetch` was not called. By default in Jest there is no endpoint (`app.json` without `extra`): existing tests do not change.

## Expected File Changes

- `src/telemetry/{events,consent,config,client,gateway,track,index}.ts` — create (D1–D5).
- `src/telemetry/components/BetaEventsConsentCard.tsx` — create (D9).
- `src/telemetry/__tests__/{events,consent,gateway,telemetry-boundaries}.test.ts` — create.
- `src/__tests__/beta-anonymous-events.test.tsx` — create (flow: Settings + four events).
- `app/settings.tsx` — modify (mount the card).
- `src/intake/components/FactsForm.tsx`, `src/decision/components/CommitCanicaScreen.tsx`, `src/tracking/components/CheckinScreen.tsx`, `src/review/components/BlindReviewScreen.tsx` — modify (one emission line each).
- `src/review/reveal.ts` + `src/review/__tests__/reveal.test.ts` — modify (D8: `{ revealed }`).
- `src/i18n/locales/{es,en}.ts` — new keys `settings.betaEvents.*` and `deleteData.items.preferences` copy.
- `src/privacy/__tests__/deleteAllData.test.ts` (and, if applicable, `src/__tests__/delete-all-data.test.tsx`) — seed and check both keys.
- Docs: see below.

## Visual Design Impact

- UI: yes, Settings only. Source: `DESIGN.md` (`@/theme` tokens, `Card`, `labelLg`/body typography, `MIN_TOUCH_TARGET` touch target). No specific Stitch mockup: follows the `LanguageSelector` style. States: off, on, "not configured" note, save error. No coral. No new design artifact.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/telemetry` layer (dependencies: `@/llm/client` only for `platformFetch`, AsyncStorage, `expo-crypto`, `expo-constants`; does not import `@/db`, `@/engine`, `@/intake`, `@/decision`, `@/tracking`, `@/review`, `@/safety`), opt-in network output and AsyncStorage inventory (two keys).
- `CONSTRAINTS.md`: update the AsyncStorage keys rule (add `antifragile.betaEventsConsent`, `antifragile.betaEventsId`) and add a new rule: beta events **MUST** be sent only through `trackBetaEvent` → gateway gate, with explicit consent and an `https://` endpoint, closed payload validated by `parseBetaEventPayload` (no text, entity ids, dates or figures), without `authorization` or the LLM token; extending the payload requires changing this rule first.
- `AGENTS.md`: not needed (the "content does not leave the device" rule stays the same).
- `docs/architecture/modules.md`: `src/telemetry` section and `app/settings.tsx`. `docs/technical-discovery.md`: "Data and storage" (second opt-in output, without content) and Observability ("implemented in `beta-anonymous-events`; endpoint unset"). `docs/risks-and-open-questions.md`: entry for decisions D1–D10 and the undercounting/pending receiver risk.

## Product Rules Impact

- Deterministic Heuristic Engine: does not apply (`src/engine` is not touched; the class sent is that of the path already decided).
- Ventana without gate: does not apply (emitted after the commit, without changing the gate).
- Sealed Reasoning: applies indirectly — the payload carries nothing sealed; `revealBlindReview` only changes its return value. Guards: `events.test.ts`, `reveal.test.ts`.
- No invented probabilities: applies — the UI shows no figures; the payload carries no numbers except `schema: 1`.
- Dilemma content does not leave the device: **applies** — closed payload, test of bodies without seeded content, no entity ids. Guards: `events.test.ts`, `beta-anonymous-events.test.tsx`.
- Crisis signals: does not apply (no new user text).
- i18n ES/EN: applies — new keys `settings.betaEvents.{title,body,toggleLabel,notConfigured,error}` and change of `deleteData.items.preferences`. Guards: `catalogs.test.ts`, `no-hardcoded-ui-strings.test.ts`.

`CONSTRAINTS.md` rules touched: Clock (`decidedAt`), AsyncStorage with prefix and documented, `deleteAllData` covers every new store, `fetch(` only in `src/llm/client.ts`, Dilemma content off the network (privacy rule), colors from `@/theme` and coral, `fontWeight` with Inter, text ≥ 11px, i18n, `await` with `renderRouter`/`fireEvent`, nothing in `app/` except the route. No migration (v5; the next would be v6), no `ENGINE_VERSION`, no `DISCLAIMER_VERSION`.

## Implementation Plan

1. `events.ts` + tests (closed payload, validator).
2. `consent.ts`, `config.ts`, `client.ts`, `gateway.ts`, `track.ts` + tests (D5 order, codes, no `console`).
3. D8 in `reveal.ts` and its test.
4. Emission in the four screens.
5. Settings card + ES/EN i18n.
6. `deleteAllData` tests, boundaries guard, `beta-anonymous-events.test.tsx` flow.
7. Durable docs, negative checks, `./init.sh`, emulator.

## Implementation Tasks

- [ ] `buildBetaEventPayload`/`parseBetaEventPayload` with tests of exact keys per event and rejections.
- [ ] Consent (grant/revoke/load) with tests of invalid JSON = no consent.
- [ ] Gateway with doubles: `no_consent` without endpoint/id/fetch; `not_configured` without id; `http://` → `insecure_endpoint`; throw/timeout/500; 2xx → `sent`; exact body and headers.
- [ ] `telemetry-boundaries.test.ts`: `src/telemetry` without `console`, without `fetch(`, without imports of `@/db|@/engine|@/intake|@/decision|@/tracking|@/review|@/safety`; no domain service (`src/{intake,decision,tracking,review}/*.ts` outside `components/`) imports `@/telemetry`.
- [ ] `revealBlindReview` → `{ revealed }` + test.
- [ ] Four emissions + `BetaEventsConsentCard` + `app/settings.tsx`.
- [ ] i18n keys and deletion copy.
- [ ] `deleteAllData` tests with both keys.
- [ ] Flow `src/__tests__/beta-anonymous-events.test.tsx` (scenarios 1, 2, 3, 5, 6, 8).
- [ ] Durable docs and `PROGRESS.md`/`feature_list.json`.

## Verification Plan

- Unit: `npx jest src/telemetry src/review/__tests__/reveal.test.ts src/privacy` — green.
- Flow: `npx jest src/__tests__/beta-anonymous-events.test.tsx src/__tests__/settings-language.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/assumption-checkin.test.tsx src/__tests__/facts-form.test.tsx`.
- Standard gate: `./init.sh` (feature_list + typecheck + lint + test; does not start long-running processes).
- Android emulator + Expo Go (`npx expo start --android`), ES and EN: Settings shows the card off with the not-configured note; turn on, close and reopen the app → still on; turn off; turn on and "Borrar todos mis datos" (Delete all my data) → after onboarding, off. Screenshots in `docs/evidence/beta-anonymous-events/` (`settings-off-es.png`, `settings-on-en.png`, `settings-after-delete-es.png`). Actual sending not verifiable (no receiver). iOS not verified (no macOS).

### Negative Checks

1. Remove the consent step from the gateway → `gateway.test.ts` (scenario 1) and the flow fail.
2. Add `dilemmaText` (or `decisionId`) to the built payload → `events.test.ts` (exact keys) and the flow (body without content/ids) fail.
3. Remove the `https://` check → the `insecure_endpoint` test fails.
4. Store consent in a key without the `antifragile.` prefix → `deleteAllData.test.ts` fails.
5. Emit `revision_revelada` ignoring `revealed` → the flow (re-revealing does not send) and `reveal.test.ts` fail if `true` is forced.
6. Write a literal in `BetaEventsConsentCard` or remove a key from `en.ts` → `no-hardcoded-ui-strings` / `catalogs` fail.
7. Put `fetch(` in `src/telemetry/client.ts` → `llm-boundaries.test.ts` fails; import `@/telemetry` in `src/intake/facts.ts` → `telemetry-boundaries.test.ts` fails.

## Evidence To Capture

- Output of `./init.sh` (suites/tests), results of each negative check (number of red tests), emulator screenshots, list of bodies captured in the flow (shape, not content) in `docs/evidence/beta-anonymous-events/evidence.md`.

## Validator Checklist

- [ ] Without consent or without endpoint: zero `fetch` calls and no id (unit and flow).
- [ ] Payload exactly D2 for the four events; no text, entity id, date or figure except `schema`.
- [ ] One event per action; re-revealing does not emit; correct Canica/Ventana.
- [ ] Revoking and `deleteAllData` delete both keys; test updated.
- [ ] `fetch(` still only in `src/llm/client.ts`; `src/telemetry` without `console`; domain services without `@/telemetry`.
- [ ] UI with `@/theme` tokens, ES/EN i18n, not-configured note; disclaimer and `DISCLAIMER_VERSION` intact.
- [ ] `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, `technical-discovery.md`, `risks-and-open-questions.md` updated.
- [ ] No migration; `./init.sh` green; ES/EN screenshots.
