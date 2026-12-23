# Technical Discovery

Kept separate from the brief because the hybrid LLM + rules model, the local-first approach and privacy shape the whole architecture.

## Surface

Android mobile app (iOS out of scope since 2026-12-21, user decision; the Expo code stays cross-platform but nothing targets or verifies iOS). No web, no back office. Bilingual ES/EN from the MVP. Dark theme only (see `DESIGN.md`).

## Candidate stack

- **App**: React Native + Expo (TypeScript), Expo Router.
- **Local persistence**: SQLite (expo-sqlite) with versioned migrations.
- **Notifications**: scheduled local notifications (expo-notifications) for Check-ins (every 14 days) and Reviews (day 30). No remote push.
- **i18n**: externalized strings (e.g. i18next) with ES/EN catalogs; LLM prompts per language.
- **Heuristic Engine**: pure TypeScript package, with no UI or network dependencies, versioned (the `engine version` is stored in each Evaluation).
- **Backend proxy**: Cloudflare Workers, free plan (user decision, 2026-12-22, `llm-proxy-deployment`): a Worker plus one Durable Object in the EU jurisdiction that holds the shared rate limits and the global daily cap on provider calls, and issues the signed installation tokens (`proxy-abuse-hardening`; a proxy-issued token instead of Play Integrity, because today's builds are not installed from Google Play). It keeps the provider credential and forwards requests. It does not persist or log Dilemma content.
- **LLM provider for development and the demo only**: DevExpert Inference (Messages API compatible, model alias `chat`; user decision, 2026-12-22), chosen by configuration (`proxy/config.ts`). It must be replaced before `closed-beta`. Live calls on 2026-12-22 show that it accepts forced `tool_choice` and `temperature: 0`.
- **LLM** (final provider assumed by the design): Claude via the Anthropic API with structured output for Extracted Facts. Extraction decided in `llm-proxy-extraction`: forced tool use (single tool `record_extraction`, strict schema with no numeric fields), `claude-sonnet-5-5` by default (configurable with `ANTHROPIC_MODEL`), no SDK (injected `fetch`). Writing decided in `llm-explanations` (D9): same model as extraction (`ANTHROPIC_MODEL`), with an optional override `ANTHROPIC_EXPLANATION_MODEL`; forced tool use `record_explanations` with the requested `id`s as an `enum` and shared validation that discards any digit.

## LLM + rules flow

1. App → proxy → LLM: Dilemma text + language → Extracted Facts + Options + candidate Assumptions + crisis signal flag (JSON validated against a schema).
2. The user confirms/corrects in a structured form.
3. Heuristic Engine (local, deterministic) → Evaluation.
4. App → proxy → LLM: text, Options with their class and profile (the Engine's conclusions) and closed slots (Warnings and Signals) → one text per slot (optional; at most one call per Facts confirmation, cached in `evaluation_explanation`; if it fails, there is no proxy or the language does not match, the templates are shown). Implemented in `llm-explanations`; the app gateway is wired to the URL and token from `llm-facts-prefill`.

The LLM never decides classification or warnings. Offline, step 1 is replaced by the empty form and step 4 by templates.

## Data and storage

- Everything on the device. No account or personal identifier.
- The only content egress: the Dilemma text and the Facts to the LLM, in transit, via the proxy.
- A second egress, opt-in and content-free (`beta-anonymous-events`): anonymous beta events with a closed payload (name, schema version, random beta UUID and, on commit, the class), only with explicit consent in Settings and an `https://` endpoint in `expo.extra.betaEventsEndpoint`.
- Sealed Reasoning: immutable at the domain level (no edit operations) and hidden in the UI until the Actual Outcome is recorded. Does not require cryptographic encryption in the MVP.
- Full data deletion available in settings.

## Integrations

Only the LLM provider's Messages API (via the proxy): DevExpert Inference for the demo, Anthropic by default. Nothing else in the MVP.

## Authentication and authorization

No login. The proxy limits abuse with an anonymous per-installation token + rate limiting. The LLM provider's data retention policy is to be verified (see risks).

## Deployment and operations

- Builds with EAS (profiles, identity, versioning and store-build settings in `docs/release-builds.md`); beta via TestFlight and Google Play Internal Testing.
- Proxy on Cloudflare Workers with `wrangler` through `npx` (no dependency), secrets managed by the platform; guide, rotation and rollback in `proxy/README.md`.
- Day-1 operator: the team/author themselves.

## Testing and verification

- Engine unit tests (case table per heuristic and per Validity rule).
- State machines for Dilemma, Decision, Assumption and Review.
- Full-cycle integration with an injectable clock (simulate day 14 and day 30): `src/__tests__/full-cycle.test.tsx`.
- Extracted Facts schema contract with recorded LLM responses (without calling the API in CI).
- Safety cases: ES/EN crisis signals.
- At least one E2E walkthrough on device/emulator in both languages. E2E tool deferred (D4 of `full-cycle-integration-test`, see "E2E tool: deferred" in `docs/risks-and-open-questions.md`): manual walkthrough on the Android emulator + Expo Go with the time advanced via `adb`.

## Observability

- No content telemetry.
- Opt-in anonymous events during the beta to measure success criteria: `dilema_evaluado`, `decision_comprometida` (class), `checkin_completado`, `revision_revelada`. Implemented in `beta-anonymous-events` (`src/telemetry`): consent off by default, no queue or retry; the endpoint (`expo.extra.betaEventsEndpoint`) and the receiver are still unset, so nothing is sent today.
- Proxy: latency, error (with the provider's HTTP status) and token-usage metrics, without request bodies; the platform's invocation logs are off.
- Crash reporting with scrubbing of user text.

## Constraints

- Privacy: sensitive data (health, finances, relationships). GDPR applies to the proxy even though it does not persist.
- No medical, legal or investment advice; crisis detection is mandatory.
- Bounded cost per evaluation (at most two LLM calls per evaluated Dilemma).
