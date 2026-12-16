# Feature Security And Privacy Checklist

Use this checklist during feature validation. It is portable: do not assume any security plugin or scanner is available.

This is not a full repository audit. It is a feature-scoped review anchored to:

- the selected feature spec,
- the implementation diff,
- files changed by the implementation,
- directly supporting files needed to understand the changed behavior.

AntifragileAI is an offline-first mobile app (Expo / React Native) with no user accounts. Its main assets are the user's **Dilemma content** (text, Options, Facts, Assumptions, Pre-mortem, Sealed Reasoning, Actual Outcome), which may be highly personal, and the **integrity of sealed decisions**. Read `../../../../CONSTRAINTS.md` alongside this list: many of its rules are the controls checked here.

## Review Principles

- Stay diff-focused: changed behavior and directly supporting code.
- Think in source -> control -> sink: where Dilemma content or input comes from, what restricts it, where it ends up.
- Cite evidence: file paths, code behavior, test names, command output, missing controls.
- Prefer concrete findings over generic advice. A theoretical risk outside this slice is a note, not a blocker.
- Every blocking finding gets a repair brief an implementer can execute.

## Core Checks

### 1. Dilemma Content Stays On Device

The content may only live in `antifragile.db` (SQLite). Check that it does not reach:

- `console.*` or any logger, including error paths and `catch` blocks,
- AsyncStorage (only `antifragile.`-prefixed UI preferences documented in `ARCHITECTURE.md`),
- route params or deep links (only numeric ids),
- error messages or error objects (codes only, never user text),
- notifications (titles/bodies must be generic copy, never Dilemma text),
- analytics or beta events (`beta-anonymous-events`: counts and enums only),
- screenshots or fixtures in `docs/evidence/` beyond synthetic test content,
- network requests, except the explicit LLM proxy call designed for it (section 3).

Pass signal: a test asserts the absence of a sample secret string in the relevant sinks (as `dilemma-draft-capture` does for logs and storage).

### 2. Sealed Data Integrity

When the feature touches Decisions, Assumptions, Blind Review or their tables, check:

- the sealing triggers/CHECKs (`decision_sealed`, `assumption_sealed`, `dilemma_text_sealed`, `option_sealed`, `blind_review_*`) are untouched or only tightened,
- repositories expose no function that edits the Sealed Reasoning or a recorded Actual Outcome,
- the Sealed Reasoning is not rendered before the Actual Outcome is recorded (blind review),
- updates use `WHERE id = ? AND status = ...` guards so stale screens cannot write sealed rows.

Pass signal: tests try the forbidden write and see it rejected.

### 3. LLM Proxy And Network

When the feature calls the LLM proxy or any network service, check:

- the proxy URL comes from trusted config; no user-provided URLs are fetched,
- the proxy does not log request or response bodies (only status, latency, sizes),
- no API keys ship in the app bundle; `EXPO_PUBLIC_*` variables hold only public values,
- the payload carries only what extraction/drafting needs, never the whole history,
- LLM output is treated as untrusted text: it is parsed/validated against a schema, never executed, never used to classify (the Heuristic Engine classifies), and never shown as a probability,
- timeouts and failures are bounded and the app keeps working offline with the manual flow.

### 4. Input Validation And SQL

When the feature handles user input or writes to SQLite, check:

- input is normalized and validated at the service boundary (length limits, enums such as archetypes),
- SQL uses `?` parameters only; no string interpolation of values,
- schema changes are a new contiguous migration, never an edit of a published one,
- dates come from the injected `Clock`, not SQLite time functions.

### 5. Crisis Signals

When the feature handles free text that could contain crisis signals (Dilemma text, LLM extraction), check:

- crisis detection runs before the content is sent anywhere or processed further,
- a detected signal interrupts the flow and shows help resources (ES/EN),
- the flow cannot be silently bypassed and the detection is not logged with the content.

### 6. No False Precision

Check that no UI, copy, notification or engine output shows invented probabilities, "% confidence", P(ruin), or numeric splits produced by the system. Engine outputs keep their exact-keys / no-digits tests.

### 7. Local Data Inventory And Deletion

When the feature adds a table, file or storage key, check:

- it is listed in the local data inventory in `ARCHITECTURE.md`,
- `delete-all-data` (once it exists) deletes it, or the spec records that it must.

### 8. Dependencies And Tooling

When dependencies change, check:

- packages were added with `npx expo install` and `npx expo-doctor` shows no new problems,
- each new package is necessary, maintained and has no suspicious install scripts,
- `package-lock.json` changes match `package.json`,
- generated artifacts (`.expo/`, `dist/`, `/android`, `/ios`, `coverage/`) stay ignored.

### 9. Secrets

- no API keys, tokens, `.env` contents or private URLs in the diff, tests, fixtures, screenshots or docs,
- `.env*` stays ignored except `.env.example` with placeholders.

## Finding Format

Use the validator's required finding format. Security findings also add:

- Leak/attack path: how content or control escapes (e.g. "error thrown with the Dilemma text reaches the dev red box and crash logs").
- Affected asset: Dilemma content, sealed reasoning integrity, proxy credentials, user's trust in the evaluation.
- Closest missing or weak control: validation, parameterization, sealing trigger, generic notification copy, schema validation of LLM output, etc.

Example (hypothetical, not a real finding in this repo):

```md
### Finding: Draft text included in thrown error

- Severity: High
- Evidence: `src/intake/drafts.ts` throws an `Error` whose message interpolates `input.text` when the update affects 0 rows.
- Leak path: the message reaches `console.error` in dev and any crash reporter in production.
- Affected asset: Dilemma content.
- Closest missing control: error objects carry codes only (`DraftNotEditableError`).
- Why it matters: Dilemma content must never leave `antifragile.db` (AGENTS.md, non-negotiable).
- Required change: throw `DraftNotEditableError` without user text.
- Suggested implementation:
  1. Replace the generic error with `DraftNotEditableError`.
  2. Add a test that saves a non-draft Dilemma with a sentinel text and asserts the sentinel is absent from the error and from `console` calls.
- Verification after fix:
  - `npm test -- drafts`
  - `./init.sh` exits 0.
```

## Acceptance Guidance

- Any leak of Dilemma content, editable sealed data, or invented probabilities is at least High and produces `revise` or `block`.
- Missing privacy tests for a feature that handles Dilemma content usually produces `revise`.
- Future-facing risks outside the feature scope are notes, not blockers; record them in `docs/risks-and-open-questions.md` when durable.
