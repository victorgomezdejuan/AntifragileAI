# Build Brief — AntifragileAI

## Problem

People make life decisions (career, personal money, health, habits, relationships) by optimizing the expected outcome and ignoring the shape of the risk: what happens in the worst case, whether the decision is reversible, and how much they will learn if it goes wrong. On top of that, when they recall past decisions they rewrite their reasoning (hindsight bias), so they never calibrate their confidence or learn from their mistakes.

## Current situation

Intuition, pros-and-cons lists, conversations with third parties (often without Skin in the Game) or decision journals in scattered notes. None of them distinguishes Ventanas from Canicas, requires bounding the maximum loss, or hides the original reasoning during review.

## Target user

**Reflective professional**: a person drawn to Taleb, Stoicism or rigorous decision-making, who accepts some effort (declaring assumptions, doing reviews) in exchange for deciding better. A single user type, with no roles or sharing in the MVP.

## Goals

1. Help evaluate a Dilemma with the heuristics (Reversibility, Barbell, Via Negativa, Lindy, Skin in the Game and, since engine `0.9.0`, Optionality: flag an Option that locks the user in without opening new choices while another Option keeps them open, and, since engine `0.10.0`, Iatrogenics: flag an intervention that adds complexity and whose Asymmetry Profile is worse than doing nothing) and the asymmetry principle: bounded L_max, harm that does not accelerate with the shock, an Option that gains from variability, an open Upside or one far larger than a small L_max (U >> L), avoid Ruin.
2. Slow down Ventanas (mandatory Pre-mortem, Containment Plan, L_max) and speed up Canicas (Experiment approach).
3. Treat decisions as perishable: Assumptions with Check-in and Validity Fresh / Aging / Stale.
4. Measure the user's calibration with Blind Reviews and the Overconfidence Index.

## Non-goals

- Give concrete medical, legal or investment advice. The app structures reasoning; it does not prescribe.
- Show invented probabilities (P(ruin), "99% confidence") as if they were calculations.
- Portfolio-level Barbell for the user (total time/money/energy resources).
- 60- and 90-day reviews, R_c, V_a and automatic recalibration of the assistant's rigor (MVP).
- Accounts, login, multi-device sync or cloud backup.
- Shared, group or couple decisions.
- Voice dictation, automatic LLM inference of decay, light mode.
- Gamification (streaks, points, badges).

## MVP slice

One complete end-to-end cycle, on Android, in Spanish and English (iOS is out of scope: user decision 2026-12-21; the accepted features were built cross-platform with Expo but are only verified and shipped on Android):

1. **Pose** a Dilemma in free text (with optional archetype templates).
2. **Extract**: the LLM proposes Extracted Facts and Options (including "do nothing"); the user confirms or corrects.
3. **Evaluate**: the deterministic Heuristic Engine produces the Evaluation (Ventana/Canica, Asymmetry Profile, Heuristic Signals, Warnings) with explanations written by the LLM.
4. **Commit** a Decision: Success Criterion, Initial Confidence, 2–4 Assumptions (≥1 Key), optional Barbell structure. If it is a Ventana: mandatory gate of Pre-mortem + Containment Plan + L_max and long-press confirmation.
5. **Track**: periodic Assumption Check-in via local notification; derived Validity; Reevaluation Alert on becoming Stale.
6. **Review blind** at day 30: record the Actual Outcome before seeing the Sealed Reasoning; afterwards, side-by-side comparison.
7. **Calibrate**: cumulative Overconfidence Index (marked as provisional with little data).

Cross-cutting: crisis signal detection that interrupts the flow and shows help resources; disclaimer in onboarding.

Entity and rule details in `docs/domain-model.md`; stack in `docs/technical-discovery.md`; visual direction in `DESIGN.md`.

## Validation plan

- **Automated**: unit tests for the Heuristic Engine (case table per heuristic) and for state transitions (Dilemma, Decision, Assumption, Validity); integration tests of the full cycle with a simulated clock to reach day 30; contract tests for the Extracted Facts schema with recorded LLM responses; safety cases (crisis signals ES/EN).
- **With users**: closed beta with 5–10 reflective professionals for ≥ 6 weeks (so the day-30 review arrives).

## Success criteria

1. The full cycle (Dilemma → Decision → Check-in → Blind Review → I_s) passes in automated tests with a simulated clock, in ES and EN.
2. Each beta user records ≥ 3 Decisions.
3. ≥ 50% of beta users complete their first Blind Review.
4. No Ventana can be committed without Pre-mortem, Containment Plan and L_max (verified by test).
5. No Dilemma content is persisted off the device.

## Notes

- The antifragile approach is complemented by: non-ergodicity (avoiding Ruin takes precedence over expected value), iatrogenics ("do nothing" as an explicit option), optionality (prefer decisions that open options) and distrust of false precision.
- The Stitch screens show business examples (B2B SaaS); the product targets personal decisions. Mockup content is illustrative.
