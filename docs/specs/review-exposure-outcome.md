# Feature Implementation Spec: The Blind Review records how big the actual loss was and whether an unexpected gain appeared

## Source Feature

- `id`: review-exposure-outcome
- `area`: review
- `depends_on`: blind-review-reveal (accepted). Base: `baec415` (`main` with `canica-experiment-framing` merged; schema **v10**, `ENGINE_VERSION = '0.10.0'`).
- `status`: not_started (at planning time)
- `source`: `feature_list.json` (phase 0, Taleb alignment). Verification: (1) spec with the domain rules updated first (`docs/domain-model.md`, `CONTEXT.md`, `CONSTRAINTS.md`); (2) service tests: new mandatory answers recorded once with the Outcome, derived "downside held / exceeded" comparison against the sealed L_max magnitude (Canica without magnitude handled), migration with the next schema version; (3) recording form still shows nothing sealed besides the Success Criterion; reveal shows the comparison and the sealed L_max; flow tests ES and EN; emulator walkthrough; (4) `./init.sh` passes.
- Branch `feature/review-exposure-outcome`. Spec in English (repository document language per `AGENTS.md`; only `es.ts` and ES test expectations hold Spanish).

## Goal

Taleb: "you eat payoffs, not probabilities". The app promises a bounded downside, yet the Blind Review never checks whether the loss stayed within the L_max the user sealed. When recording the Actual Outcome the user now also answers, **blind** and mandatorily, the **Actual Loss** (none / small / medium / large / unrecoverable) and whether an **unexpected benefit** appeared (yes / no). They are stored once with the Actual Outcome (migration **v11**, immutable by trigger). On reveal, the app shows the sealed **L_max text** and size next to the Actual Loss and a derived, never persisted **Downside Check**: `held`, `exceeded` or `not_comparable`.

## Non-Goals

- Calibration changes (counts of held/exceeded, per-class index): `calibration-by-exposure`. The Overconfidence Index and `listRevealedCalibrationSamples` stay untouched.
- Process reflection after reveal (`review-process-reflection`); free text for the unexpected benefit; amounts or figures for the loss.
- Engine changes, `ENGINE_VERSION` bump, LLM, proxy, beta telemetry changes.
- Back-filling the loss/benefit of Reviews recorded before v11 (they stay `NULL`; the reveal shows a template note).
- Showing L_max (text or size) anywhere before the reveal; widening `BlindReviewSummary`, `BlindReviewView`, `ActiveDecisionSummary`, `CheckinView`, `ReevaluationView`, `DecisionHistorySummary`.

## Job Story

When I record what happened to a Decision,
I want to say how much I actually lost and whether something good I did not expect showed up, before seeing what I had promised myself,
so the reveal tells me honestly whether my downside stayed bounded, which matters more than whether I was "right".

## Users And Permissions

- Local user with the disclaimer accepted (routes already in `Stack.Protected`). No accounts, no network.

## Planner Decisions

Non-interactive planning: the recommended option is what gets implemented; **[human review]** ones are listed in the PR.

- **D1 [human review] — Storage (v11).** `ALTER TABLE blind_review ADD COLUMN actual_loss TEXT CHECK (actual_loss IN ('none','small','medium','large','unrecoverable'))` and `ADD COLUMN unexpected_gain INTEGER CHECK (unexpected_gain IN (0,1))`, plus three triggers (SQL pre-checked by the planner in `node:sqlite` 22.23: legacy row migrates with `NULL`s and can still be revealed; back-filling a legacy row → `actual_outcome_immutable`; recording without both / with one / setting them before recording → `blind_review_exposure_invalid`; invalid values → CHECK; editing or nulling after recording → `actual_outcome_immutable`; same-value no-op and reveal OK):
  ```sql
  CREATE TRIGGER blind_review_exposure_shape_insert BEFORE INSERT ON blind_review
  WHEN NOT ((NEW.recorded_at IS NULL AND NEW.actual_loss IS NULL AND NEW.unexpected_gain IS NULL)
    OR (NEW.recorded_at IS NOT NULL AND NEW.actual_loss IS NOT NULL AND NEW.unexpected_gain IS NOT NULL))
  BEGIN SELECT RAISE(ABORT, 'blind_review_exposure_invalid'); END;
  CREATE TRIGGER blind_review_exposure_shape_update BEFORE UPDATE OF recorded_at, actual_loss, unexpected_gain ON blind_review
  WHEN (OLD.recorded_at IS NULL AND NEW.recorded_at IS NOT NULL AND (NEW.actual_loss IS NULL OR NEW.unexpected_gain IS NULL))
    OR (NEW.recorded_at IS NULL AND (NEW.actual_loss IS NOT NULL OR NEW.unexpected_gain IS NOT NULL))
  BEGIN SELECT RAISE(ABORT, 'blind_review_exposure_invalid'); END;
  CREATE TRIGGER blind_review_exposure_immutable BEFORE UPDATE OF actual_loss, unexpected_gain ON blind_review
  WHEN OLD.recorded_at IS NOT NULL AND (NEW.actual_loss IS NOT OLD.actual_loss OR NEW.unexpected_gain IS NOT OLD.unexpected_gain)
  BEGIN SELECT RAISE(ABORT, 'actual_outcome_immutable'); END;
  ```
  V1–V10 untouched (`blind_review_outcome_immutable` lists explicit columns, hence the new immutability trigger). Consequence: every raw-SQL test seed that sets `recorded_at` must also set `actual_loss` and `unexpected_gain` (list in Expected File Changes). Rejected alternative: enforce "mandatory" only in the service (weaker; a direct write could create a post-v11 recording without exposure).
- **D2 — Mandatory, no defaults.** `BlindReviewInput` gains `actualLoss: ActualLoss | null` and `unexpectedGain: boolean | null`. `validateBlindReviewInput` order: outcome → fulfillment → `invalid_actual_loss` → `invalid_unexpected_gain` → shocks. New `BlindReviewErrorCode`s `invalid_actual_loss`, `invalid_unexpected_gain`. `BlindReviewRecording` gains `actualLoss: ActualLoss; unexpectedGain: boolean`; `blindReviewRepository.record` writes both in the same guarded `UPDATE` (guards unchanged). `BlindReviewRecord` gains `actualLoss: ActualLoss | null; unexpectedGain: boolean | null`. `ActualLoss` type and `ACTUAL_LOSS_VALUES` live in `@/db` records / `src/review/exposure.ts` respectively.
- **D3 [human review] — Scale.** Same anchor as the Facts L_max magnitude (`low`=Small: absorbed without consequences; `medium`: hurt but recovered; `high`=Large: significant but recoverable) plus `none` and `unrecoverable` (Ruin: no recovery). Unexpected benefit is yes/no, no "I don't know" (the user knows whether they noticed one).
- **D4 [human review] — Downside Check (pure, `src/review/exposure.ts`).** `compareLossWithLMax(actualLoss, sealedMagnitude): 'held' | 'exceeded' | 'not_comparable'`. Ranks: loss none 0, small 1, medium 2, large 3, unrecoverable 4; magnitude low 1, medium 2, high 3. Rules in order: `unrecoverable` → `exceeded` always (no committable L_max is unrecoverable: Ruin is blocked at commit); `none` → `held` always; magnitude `null` → `not_comparable`; else `held` iff loss rank ≤ magnitude rank. Derived on every read, **never persisted** (reused later by `calibration-by-exposure`). Exhaustive 5×4 table test.
- **D5 — Sealed magnitude source.** `sealedLMaxMagnitude(sealedFacts: unknown, chosenOptionId): 'low'|'medium'|'high'|null`: defensive read of `options[].lMax.magnitude` for the chosen Option from the sealed Facts JSON; any unknown shape, missing Option or value → `null`, never throws (same style as `sealedEvaluation.ts`; only `import type` from `@/engine`). Canica with no magnitude, Ventana answered "I don't know", unbounded L_max, or unreadable JSON → `null` → `not_comparable` (except D4's none/unrecoverable).
- **D6 [human review] — Reveal rule change.** `BlindReviewRevealView` gains `original.lMax: { text: string | null; magnitude: 'low'|'medium'|'high'|null }` (`decision.l_max` trimmed, `''` → `null`; a Canica may have sealed an empty L_max) and `outcome.exposure: { actualLoss: ActualLoss; unexpectedGain: boolean; downside: 'held'|'exceeded'|'not_comparable' } | null` (`null` for Reviews recorded before v11). The sealed L_max **text and size** become visible only in `ready` (after reveal), therefore also in the revealed history detail; the recording form, list, Active, Check-in, Reevaluation and unrevealed history still never show them. The other sealed Facts stay hidden.
- **D7 — Form (`BlindReviewScreen`).** Two new segmented radio groups after Fulfillment, before shocks: `LossSelector` (`radiogroup` `blind-review-loss`, radios `blind-review-loss-<value>`, hint with the D3 anchors) and `GainSelector` (`blind-review-gain`, radios `blind-review-gain-yes|no`), same neutral style as `FulfillmentSelector` (no coral, no emerald, no preselection). Labels renumbered: 03 loss, 04 benefit, 05 shocks. Nothing in the form depends on the sealed L_max (render with different sealed magnitudes gives the same tree). Confirm dialog body mentions the loss and the benefit. No crisis gate change (no new free text).
- **D8 [human review] — Reveal UI (`BlindReviewReveal`).** Original card: field `blind-review-reveal-lmax` (label "YOUR L_MAX", user text or `lMaxEmpty` template) and `blind-review-reveal-lmax-size` (size label or `lMaxSizeUnknown`), after the Containment Plan and before the Experiment. Outcome card, after Fulfillment and before shocks: `blind-review-reveal-loss`, `blind-review-reveal-gain`, and `blind-review-reveal-downside-<held|exceeded|not_comparable>` chip plus a one-line template explanation. Tones: `held` and `not_comparable` neutral, `exceeded` amber (`heuristic`, non-critical warning). No coral (even for `unrecoverable`: retrospective, the colour does not judge), no `%`, no figures. Legacy (`exposure === null`): `blind-review-reveal-exposure-missing` template note.

## Acceptance Scenarios

1. **Mandatory, blind.** Given an Available Review, the form shows Outcome, Fulfillment, Actual Loss, Unexpected benefit and shocks; only the Success Criterion is shown from the Sealed Reasoning (sentinel L_max text and size absent; no radio preselected). Submitting without loss → `review.errors.invalid_actual_loss`; without benefit → `invalid_unexpected_gain`; nothing written.
2. **Recorded once.** Given all answers ("Media", "No"), when recording and confirming, then `blind_review.actual_loss='medium'`, `unexpected_gain=0` in the same `UPDATE` as the Actual Outcome; any later `UPDATE` of either column aborts with `actual_outcome_immutable`; recording again → `already_recorded`.
3. **Held.** Given a Ventana sealed with L_max magnitude `medium` and text "Perder 3.000 € de ahorro", recorded loss `small`, when revealed, then the original card shows the text and "Media"/"Medium", the outcome card shows loss, benefit and `blind-review-reveal-downside-held`.
4. **Exceeded.** Sealed `low`, loss `medium` → `exceeded` (amber chip). Loss `unrecoverable` with any magnitude (even `null`) → `exceeded`.
5. **Canica without magnitude.** Canica with `lMax.magnitude = null` and empty L_max text, loss `small` → `not_comparable`, `lMaxEmpty` and `lMaxSizeUnknown` templates; loss `none` → `held`.
6. **Legacy review.** A Review recorded at v10 and migrated to v11: reveal works, shows the L_max text, `exposure: null` and `blind-review-reveal-exposure-missing`; the columns cannot be back-filled.
7. **History.** The revealed history detail shows the same L_max and exposure blocks; the unrevealed detail shows neither.
8. **ES/EN, privacy.** All new copy, labels and a11y labels in both languages; user text never translated; no `%`; nothing new in `console.*`, AsyncStorage, route params or network.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md` (sealing triggers rule l.32, shield rule l.45, recording rule l.50, reveal rule l.51, coral rule l.22), `CONTEXT.md` (L_max, Blind Review, Actual Outcome, Ruin), `docs/domain-model.md` (Blind Review entity l.15, Recording l.161, Reveal l.163), `DESIGN.md` (coral/amber roles), `ARCHITECTURE.md` (schema inventory), `docs/architecture/modules.md` (`src/review/`, `src/history/`).
- `src/db/migrations.ts` (v1 `blind_review` table and triggers; latest **v10**), `src/db/blindReviewRepository.ts`, `src/db/records.ts`, `src/engine/facts.ts` (`OptionFacts.lMax.magnitude: Level | null`), `src/intake/facts.ts` (magnitude asked only when boundedness bounded/unknown), `src/decision/commit.ts` (Canica `lMax` = Facts text, may be `''`; Ventana `lMax` typed at the gate).
- `src/review/{blindReview,reveal,sealedEvaluation,errors}.ts`, `src/review/components/{BlindReviewScreen,FulfillmentSelector,BlindReviewReveal}.tsx`, `src/components/ui/Chip.tsx` (tones `convex|heuristic|ruin|neutral`), `src/i18n/locales/{en,es}.ts` (`review.*`, `intake.facts...lMaxMagnitude`).
- Callers of recording (≈100 lines): `grep -rn "recordBlindReview(\|\.record(\|UPDATE blind_review SET recorded_at"` over `src/` (list below); `src/privacy/__tests__/deleteAllData.test.ts` and `src/db/__tests__/migrations.test.ts` pin version 10.

### Existing Patterns To Follow

- `canica-experiment-framing` v10: `ADD COLUMN` with column CHECK + shape and immutability triggers; per-version migration test; DTO widened only in `ready`.
- `sealedEvaluation.ts`: defensive parse of sealed JSON with local closed lists, `null` on unknown shape.
- `FulfillmentSelector`: neutral segmented radios with no default.

### Current Gaps

- No loss/benefit columns; the reveal DTO explicitly excludes L_max; no exposure logic anywhere.

## Expected File Changes

- `src/db/migrations.ts` — add `V11` (D1) + `{ version: 11, sql: V11 }`.
- `src/db/records.ts`, `src/db/blindReviewRepository.ts`, `src/db/index.ts` — `ActualLoss`, row mapping (`unexpected_gain` 0/1 ↔ boolean), `record` writes both.
- `src/review/exposure.ts` (create; D4, D5), `src/review/blindReview.ts` (D2), `src/review/errors.ts`, `src/review/reveal.ts` (D6), `src/review/index.ts`.
- `src/review/components/{LossSelector,GainSelector}.tsx` (create), `BlindReviewScreen.tsx` (D7), `BlindReviewReveal.tsx` (D8).
- `src/i18n/locales/es.ts`, `en.ts` — keys below.
- Tests: `src/review/__tests__/exposure.test.ts` (create), `blindReview.test.ts`, `reveal.test.ts`, `src/db/__tests__/{migrations,sealed-immutability,repositories}.test.ts`, `src/privacy/__tests__/deleteAllData.test.ts` (version 11), `src/__tests__/review-exposure-outcome.test.tsx` (create, `renderRouter`), `blind-review-record.test.tsx`, `blind-review-reveal.test.tsx`, `decision-history.test.tsx`, `full-cycle.test.tsx` (answer the new questions).
- Seeds to add `actual_loss`/`unexpected_gain` (or the new input fields): `src/history/testing/seedHistory.ts`, `src/calibration/__tests__/calibration.test.ts`, `src/tracking/__tests__/{activeDecisions,checkin,reevaluation,reminders}.test.ts`, `src/review/__tests__/reminders.test.ts`, `src/__tests__/{assumption-checkin,beta-anonymous-events,blind-review-record,blind-review-reveal,fragility-test,iatrogenics-signal,optionality-signal,overconfidence-index,stale-reevaluation,upside-magnitude}.test.tsx`, `src/decision/__tests__/{commit,commit-ventana}.test.ts` if they record. Seed changes only add the columns; assertions are not relaxed.
- Docs (first): see Durable Documentation Impact; `docs/evidence/review-exposure-outcome/`.

## Visual Design Impact

- UI: yes. Tokens from `@/theme`; segmented radios ≥ 44pt like `FulfillmentSelector`; `Chip` neutral/heuristic; no coral, no emerald, no glow. ES ~30% longer: radios wrap (`flexWrap`), 5 loss options must fit at 360dp (two rows acceptable). States: form unanswered / answered / error; reveal held / exceeded / not comparable / legacy missing; L_max text present / empty; size known / unknown. No new design artifact (mockup `4_blind_retrospective_audit.png` is reference only).

## Durable Documentation Impact (update these **first**, before code)

- `CONTEXT.md`: **update** Actual Outcome ("… unforeseen shocks, the Actual Loss — none / small / medium / large / unrecoverable, on the same scale as the L_max size — and whether an unexpected benefit appeared"); **add** `### Downside Check`: "Comparison, derived at the reveal and never stored, between the Actual Loss and the size of the sealed L_max: held, exceeded or not comparable (no sealed size). An unrecoverable loss always exceeds; no loss always holds."; **update** L_max: "its text and size are shown again in the Blind Review reveal".
- `docs/domain-model.md`: Blind Review entity row adds Actual Loss and unexpected benefit; Recording paragraph: two mandatory blind answers, v11 columns and triggers, form still shows only the Criterion; Reveal paragraph: remove L_max from the "never shown" list, add L_max text + size and the Downside Check with the D4 table; legacy Reviews show a note.
- `CONSTRAINTS.md`: (a) l.45 shield: `BlindReviewRevealView` also carries `original.lMax { text, magnitude }` and `outcome.exposure { actualLoss, unexpectedGain, downside } | null`; drop "sealed L_max" from the reveal's never-list (keep it in every pre-reveal list and in the recording form's list); the history detail inherits it; (b) l.50 recording: `actualLoss`/`unexpectedGain` mandatory, written only in `blindReviewRepository.record`, DB triggers `blind_review_exposure_*`; (c) l.32 sealing: "every column added to `blind_review` for the recording MUST come with its own immutability trigger (as `blind_review_exposure_immutable`, v11)"; (d) new rule: the Downside Check MUST be derived with `compareLossWithLMax`/`sealedLMaxMagnitude` on each read and MUST NOT be persisted or cached.
- `ARCHITECTURE.md`: **update** status to schema v11 and data inventory (`blind_review.actual_loss`/`unexpected_gain`). `docs/architecture/modules.md`: **update** `src/review/` (exposure.ts, selectors, DTO, error codes) and `src/db/`. `docs/risks-and-open-questions.md`: **add** D1–D8 under Decided. `AGENTS.md`, `DESIGN.md`, `docs/build-brief.md`: not needed (no workflow, token or goal change).

## Product Rules Impact

- Deterministic Engine / LLM never classifies: **applies (untouched)** — no Engine change; `exposure.ts` is pure, deterministic, imports Engine types only; `purity.test.ts` green.
- Ventana gate: **n/a** — commit unchanged.
- Sealed Reasoning immutable and hidden until the Actual Outcome is recorded: **applies** — L_max text/size shown only after reveal (stricter than "recorded"); recording form unchanged apart from the two blind questions (sentinel test); new columns immutable by trigger; no sealed column touched.
- No invented probabilities: **applies** — categorical labels only; no `%`, ratios or figures (catalog assertion in the flow test).
- Dilemma content on device: **applies** — no network, logs or route params.
- Crisis interruption: **applies (unchanged)** — no new free text; Actual Outcome and shocks gate unchanged.
- i18n ES/EN: **applies** — new keys: `review.form.{lossLabel, lossHint, loss.{none,small,medium,large,unrecoverable}, gainLabel, gainHint, gain.{yes,no}}` (renumber `shocksLabel` to 05; update `confirmBody`), `review.errors.{invalid_actual_loss, invalid_unexpected_gain}`, `review.reveal.{lMaxLabel, lMaxEmpty, lMaxSizeLabel, lMaxSize.{low,medium,high}, lMaxSizeUnknown, exposure.{lossLabel, gainLabel, gain.{yes,no}, downside.{held,exceeded,not_comparable}, downsideBody.{held,exceeded,not_comparable}, missing}}`. Final names may differ; same keys and placeholders in ES and EN.
- `CONSTRAINTS.md` rules touched: published migrations never edited; sealing triggers; anti-hindsight shield; recording only via `recordBlindReview`; reveal only via `revealBlindReview`; coral restriction; `?` parameters; no SQLite time defaults; `deleteAllData` (no new store, test constant only); i18n/UI literals; `@/theme` colours; no user content in logs.

## Implementation Plan

1. Docs first (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`).
2. V11 + records/repository + DB tests (migration, immutability, repositories); update raw seeds.
3. `exposure.ts` + unit table tests; `blindReview.ts` validation/recording; `reveal.ts` DTO.
4. Selectors + form; reveal component; i18n.
5. Flow test; update existing flow tests; remaining docs; negative checks; emulator; evidence; `./init.sh`.

## Implementation Tasks

- [ ] Doc updates listed above (before code).
- [ ] V11 SQL exactly per D1; `LATEST` = 11 in migration and `deleteAllData` tests.
- [ ] `ActualLoss`, record mapping, `record` writes both columns.
- [ ] `compareLossWithLMax`, `sealedLMaxMagnitude`, `ACTUAL_LOSS_VALUES`.
- [ ] Validation codes and order (D2); `recordBlindReview` passes the values.
- [ ] `original.lMax`, `outcome.exposure` in `loadRevealedReview`.
- [ ] `LossSelector`, `GainSelector`, form wiring and error messages; reveal blocks with testIDs from D7/D8.
- [ ] ES/EN keys; seeds; tests; evidence; `feature_list.json` and `PROGRESS.md`.

## Verification Plan

- Unit `src/review/__tests__/exposure.test.ts`: full 5 losses × 4 magnitudes (`low|medium|high|null`) table; `sealedLMaxMagnitude` with valid JSON, other Option, missing `lMax`, bad value, `null`, string, array → never throws.
- `blindReview.test.ts`: missing loss / gain → codes, nothing written; invalid values (`'huge'`, `'yes'`) rejected; happy path stores both; Reverted recording stores both; second recording `already_recorded`.
- `reveal.test.ts`: exact keys of `original` (adds `lMax`) and `outcome` (adds `exposure`); held/exceeded/not_comparable; empty L_max text → `null`; legacy row (create DB with `runMigrations(db, MIGRATIONS.slice(0, 10))`, record via raw v10 SQL, migrate to 11) → `exposure: null`; non-`ready` states carry nothing.
- DB: `migrations.test.ts` v10→v11 keeps recorded rows with `NULL`s and lists the three new triggers; `sealed-immutability.test.ts` and `repositories.test.ts` cover every D1 case.
- Flow `src/__tests__/review-exposure-outcome.test.tsx` (`renderRouter`, offline, ES and EN): seeded Ventana (sentinel L_max text, magnitude `low`) due at day 30 → form shows no sentinel and no checked radio; missing answers → errors; record "Grande"/"Large" + "Sí"/"Yes" → reveal → sentinel L_max text, size label, `downside-exceeded`; a Canica with null magnitude → `not_comparable`; revealed history detail shows the blocks; no `%` in rendered text.
- No regression: `blind-review-record`, `blind-review-reveal`, `decision-history`, `decision-delete`, `overconfidence-index`, `full-cycle`, `beta-anonymous-events`; guards `no-hardcoded-colors`, `no-hardcoded-ui-strings`, i18n `catalogs`, engine `purity`, `no-db-time-defaults`.
- Focused: `npx jest src/review src/db src/privacy src/__tests__/review-exposure-outcome.test.tsx src/__tests__/blind-review-record.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/decision-history.test.tsx src/__tests__/full-cycle.test.tsx src/i18n`.
- Gate: `./init.sh`.
- Emulator (agent-executable): `%LOCALAPPDATA%\Android\Sdk\emulator\emulator.exe -avd Medium_Phone_API_36.1`, `npx expo start --go --android` in background; screenshots via `adb exec-out screencap -p` to `docs/evidence/review-exposure-outcome/{es,en}-NN-*.png`: (01) form with the two new groups, (02) missing-answer error, (03) reveal with L_max and Downside Check. Reaching day 30 on device needs a device date change (`adb shell` time) or an existing due Decision; if not reachable, capture 01–02 only where possible and record the reveal as covered by the flow test, as a pending device step. Existing v10 data must migrate to v11 without a wipe; **never** `adb shell pm clear`. Stop only processes the agent started. iOS not verified.

### Negative Checks

1. Remove `blind_review_exposure_immutable` from V11 → immutability tests fail.
2. Drop the `invalid_actual_loss` check from validation → service test fails (DB trigger then aborts with `blind_review_exposure_invalid`, not the code).
3. Make `compareLossWithLMax` return `held` for `null` magnitude → table and Canica flow test fail.
4. Remove the `unrecoverable` → `exceeded` rule → table test fails.
5. Render `original.lMax.text` in the recording form (e.g. pass the Decision L_max into `BlindReviewView`) → sentinel shield test fails.
6. Omit `exposure` from `loadRevealedReview` → reveal unit (exact keys) and flow tests fail.
7. Preselect `none` in `LossSelector` → "no radio checked" flow assertion fails.

Record the failing count per check; revert leaving `git diff --stat` identical.

## Evidence To Capture

- `./init.sh` summary, focused jest output, N1–N7 table, ES/EN screenshots (or documented device blocker) in `docs/evidence/review-exposure-outcome/evidence.md`; `feature_list.json` evidence line; `PROGRESS.md` session entry and schema v11 in the verified state.

## Validator Checklist

- [ ] Docs (`CONTEXT.md`, `domain-model.md`, `CONSTRAINTS.md`) updated first and consistent with code.
- [ ] V11 append-only; V1–V10 untouched; triggers match D1; seeds only add columns.
- [ ] Loss and benefit mandatory, no defaults, written once with the Actual Outcome, immutable.
- [ ] Downside Check pure, per D4, derived on read, never persisted; Canica/null magnitude handled.
- [ ] Shield: L_max (text and size) only in `ready` reveal and revealed history; recording form shows only the Criterion from the Sealed Reasoning.
- [ ] No Engine/LLM/telemetry/Calibration change; no `%`; no coral; colours from `@/theme`.
- [ ] Negative checks executed and reverted; guards green; `./init.sh` passes.
- [ ] `feature_list.json`, `PROGRESS.md`, evidence updated; D1, D3, D4, D6, D8 listed for human review in the PR.
