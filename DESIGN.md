---
name: AntifragileAI
description: Stoic, analytical decision assistant. Matte dark, tonal surfaces, colour reserved for risk semantics.
designAssets:
  sourceOfTruth:
    - path: docs/design/source/stitch/stitch-design-system.md
      role: Original Stitch design system (tokens in front matter)
    - path: docs/design/source/stitch/1_decision_intake.png
      role: Dilemma intake and heuristic classification
    - path: docs/design/source/stitch/2_convexity_debiasing_lab.png
      role: In-depth Evaluation (Pre-mortem, Via Negativa, Barbell, review horizon)
    - path: docs/design/source/stitch/3_active_decisions_dashboard.png
      role: Active Decisions and Validity
    - path: docs/design/source/stitch/4_blind_retrospective_audit.png
      role: Blind Review and Overconfidence Index
  generatedConcepts: []
colors:
  background: "#10141a"
  surface: "#10141a"
  surface-container-lowest: "#0a0e14"
  surface-container-low: "#181c22"
  surface-container: "#1c2026"
  surface-container-high: "#262a31"
  surface-container-highest: "#31353c"
  on-surface: "#dfe2eb"
  on-surface-variant: "#bbcabf"
  outline: "#86948a"
  outline-variant: "#3c4a42"
  primary: "#4edea3"
  on-primary: "#003824"
  primary-container: "#10b981"
  secondary: "#ffb95f"
  on-secondary: "#472a00"
  secondary-container: "#ee9800"
  tertiary: "#ffb3ad"
  on-tertiary: "#68000a"
  tertiary-container: "#ff7a73"
  error: "#ffb4ab"
  error-container: "#93000a"
  hairline: "rgba(255,255,255,0.08)"
  hairline-strong: "rgba(255,255,255,0.15)"
semantic:
  convex: "{colors.primary}"        # Canica, convexity, Fresh, primary action
  heuristic: "{colors.secondary}"   # Heuristic Signals, Barbell, Aging
  ruin: "{colors.tertiary}"         # Ventana, Ruin, concavity, Stale
typography:
  display:      { fontFamily: Inter, fontSize: 34px, fontWeight: 700, lineHeight: 40px, letterSpacing: -0.025em }
  headline-lg:  { fontFamily: Inter, fontSize: 22px, fontWeight: 600, lineHeight: 28px, letterSpacing: -0.015em }
  headline-md:  { fontFamily: Inter, fontSize: 20px, fontWeight: 600, lineHeight: 26px, letterSpacing: -0.015em }
  headline-sm:  { fontFamily: Inter, fontSize: 17px, fontWeight: 600, lineHeight: 22px, letterSpacing: -0.01em }
  body-lg:      { fontFamily: Inter, fontSize: 16px, fontWeight: 400, lineHeight: 24px }
  body-md:      { fontFamily: Inter, fontSize: 14px, fontWeight: 400, lineHeight: 20px }
  body-sm:      { fontFamily: Inter, fontSize: 12px, fontWeight: 400, lineHeight: 16px }
  label-lg:     { fontFamily: JetBrains Mono, fontSize: 13px, fontWeight: 500, lineHeight: 16px, letterSpacing: 0.02em }
  label-md:     { fontFamily: JetBrains Mono, fontSize: 11px, fontWeight: 500, lineHeight: 14px, letterSpacing: 0.04em }
  tab-label:    { fontFamily: Inter, fontSize: 13px, fontWeight: 500, lineHeight: 16px }
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  screen-margin: 16px
components:
  button-primary:   { backgroundColor: "{colors.primary}", textColor: "{colors.on-primary}", rounded: "{rounded.DEFAULT}" }
  button-ventana:   { backgroundColor: "{colors.surface}", borderColor: "{colors.tertiary}", textColor: "{colors.tertiary}", rounded: "{rounded.DEFAULT}", confirm: long-press-1200ms }
  button-ghost:     { backgroundColor: transparent, borderColor: "{colors.outline-variant}", textColor: "{colors.on-surface}", rounded: "{rounded.DEFAULT}" }
  card:             { backgroundColor: "{colors.surface-container}", borderColor: "{colors.hairline}", rounded: "{rounded.lg}" }
  chip:             { fontStyle: "{typography.label-md}", rounded: "{rounded.full}", fill: "color @ 12%", stroke: "color @ 25%" }
---

# Design Direction

## Overview

Stoic, analytical and precise feel. No noise, no gamification. Colour does not decorate: it encodes risk. Visual base: the Stitch package in `docs/design/source/stitch/`.

## Existing Design Assets

- **Stitch package** (`docs/design/source/stitch/`): design system + 4 screens (PNG + reference HTML).
- **Authority: visual source of truth.** Tokens, typography, shapes, components and colour semantics are binding.
- **Screen content and features: illustrative.** The examples are business ones (B2B SaaS); the product deals with personal decisions. Features outside the MVP (voice dictation, 60/90 reviews, R_c, Convexity tab, "Live model", seeds, encrypted payload) are not implemented.
- **Token conflict resolved**: Stitch's prose cites GitHub-like hex values (`#0D1117`, `#10B981`, `#EF4444`), but the screens use the front matter tokens (`#10141a`, `#4edea3`, `#ffb3ad`). **The front matter tokens win**, collected above.

## Product Feel

A strategist's notebook: calm, dense but readable, numbers in monospace. It conveys discipline, not urgency. Notifications are few and sober.

## Colors

- **Emerald (`primary`)**: convexity, Canica, Experiment, Fresh, primary action.
- **Amber (`secondary`)**: Heuristic Signals (Barbell, Via Negativa, Lindy, Skin in the Game), Aging, non-critical warnings.
- **Coral (`tertiary`)**: Ventana, Ruin, concave profile, Stale, irreversible actions.
- Neutrals: `surface-container-*` tonal ladder; hairline borders. Never pure black.
- Colour is never the only signal: always accompanied by a label or icon.

## Typography

- **Inter** for UI and prose; headlines with negative tracking.
- **JetBrains Mono** for quantitative labels and chips (`L_MAX: 12 MONTHS`, `CONFIDENCE 85 OUT OF 100`, `BARBELL 90/10`), with `tabular-nums`.
- Minimum size 11px (Stitch's 9px `label-sm` is dropped for legibility). Support Dynamic Type / system font scale.
- **Tab labels** use Inter `tab-label` (13/16, medium; navigation words, not quantitative labels, so not mono). One line that grows with the system font scale and, only if it still does not fit, shrinks to fit down to 0.85 (≈ 11px); never ellipsized (`TabLabel`, `accessibility-pass`).

## Layout

- Mobile-first, one column, 16px side margin, 12–16px spacing between cards, 4/8px grid.
- Bottom navigation with 4 tabs: **Intake** (ES: "Dilemas"), **Active**, **Review**, **Calibration** (replaces "Convexity"; it shows I_s and ends with the "Decision history" link, which opens the history as a stack screen; `decision-history`).
- Primary action anchored at the bottom, reachable with the thumb.
- Tablet: out of MVP scope (the app must work, with no specific layout).

## Shapes

Buttons and inputs 8px; cards 16px; pill-shaped chips and badges; flat progress bars.

## Components

- **Decision card**: 3px side band in its class colour (emerald Canica / coral Ventana) and a Validity chip (Fresh/Aging/Stale).
- **Ventana/Canica selector**: segmented; shows the class computed by the Engine and its reason. The user does not change it directly: they correct the Facts.
- **Heuristic Signal chips**: amber, monospaced, with an explanation on tap.
- **Barbell bar**: segmented 90/10 (neutral / emerald).
- **Asymmetry mini-curve**: schematic drawing (concave/linear/convex) with no invented numeric axes. Drawn as bars with plain views (`AsymmetryBars`, `guided-dilemma-flow`): losses outlined below the axis, gains filled above it; always next to the profile chip.
- **Step pager** (`StepPager`, `guided-dilemma-flow`): forms and results split into horizontal steps that fit without vertical scrolling at the default font size. Title, "N of M" and segmented bar on top; Previous/Next pinned at the bottom (Next is primary in forms) and swiping. No horizontally scrolling rows inside a step.
- **Ventana button**: coral border, confirmation by a 1.2 s long press.
- **Anti-hindsight shield**: block that hides the Sealed Reasoning until the Actual Outcome is recorded.
- **I_s indicator**: confidence vs fulfilment gap, n of reviews and a "provisional" label if n < 5. In the MVP (`overconfidence-index`, D6) it is drawn with no new dependencies: signed I_s figure in JetBrains Mono ("+14 points", never `%`) and two flat "N out of 100" bars (average Confidence in `on-surface-variant`, average Fulfilment in `primary`) on a `surface-container-high` track; no coral or amber. The ring (requires `react-native-svg`) is deferred. Next to it (`calibration-by-exposure`) an **Exposure** card above the indicator (counts "N of M" for loss within / above L_max, not comparable and unexpected benefit, as plain text rows in JetBrains Mono, no bars, no `%`) and a **By decision type** card below it (one row per class with signed I_s, direction, means line and n; the class name as plain text, not a coloured chip; a fixed note on Canicas). All neutral: no coral for Ventana rows, no emerald, no amber for "above L_max" (aggregates are not judged by colour).

## Core Screens

| MVP screen | Stitch reference | Adjustments to the mockup |
| --- | --- | --- |
| Dilemma intake + Facts confirmation + Evaluation | `1_decision_intake.png` | No voice dictation or system "% Conf"; add an editable Extracted Facts form and a "do nothing" Option. |
| Commitment (Ventana gate, Barbell, Assumptions, Criterion, Confidence) | `2_convexity_debiasing_lab.png` | Fixed 30-day horizon; no "P(Survival)"; add a list of Assumptions with Key/Secondary weight. |
| Active Decisions + Check-in | `3_active_decisions_dashboard.png` | No R_c or P(RUIN); show pending Check-ins and Reviews; Reevaluation actions on Stale. |
| Blind Review + I_s | `4_blind_retrospective_audit.png` | Fulfilment met/partial/not met; no decorative hashes or "files". |
| Onboarding + disclaimer | — | Short screen: what the app does and does not do; language. |
| Crisis interruption | — | Calm screen, no aggressive alarm colours, with help resources by language/country. |

## Responsive Baseline

Optimized for 360–430 px width. ES texts are usually ~20–30% longer than EN ones: no component may depend on a fixed length (avoid truncation like that in the mockups). UI copy wraps; the only clamped text is user content previews (a Dilemma excerpt in two lines on cards and headers) and the auto-fitting tab label (guarded by `src/theme/__tests__/no-fixed-truncation.test.ts`).

## Accessibility Baseline

- WCAG AA contrast for text on all surfaces.
- Touch targets ≥ 44×44 pt.
- Accessibility labels in both languages; states communicated without relying on colour.
- Bottom tabs expose the localized accessible name "<Title>, N de M" / "<Title>, N of M" (`tabs.a11yLabel`) with no role word: Android adds "Tab" and the selected state itself, in the **device** language (known limitation when the app language differs from the device's; the same applies to the native "Navigate up" back button).
- Respect "reduce motion" (no animated glows) and the system font scale.
- The Ventana button's long press has an accessible alternative (explicit confirmation in a dialog).

## Do's and Don'ts

- **Do**: show only numbers declared by the user or derived from their records (L_max, Confidence, I_s with n).
- **Do**: explain each Heuristic Signal in plain language with Taleb's term as the label.
- **Don't**: invent probabilities (P(ruin), P(survival), engine "% Conf"), model versions, seeds or decorative hashes.
- **Don't**: use coral outside Ventana/Ruin/Stale, or emerald for anything that is not convex/positive.
- **Don't**: gamification, streaks, confetti.
- **Don't**: avatars or images of real people.

## Open Design Questions

- Final icon and logo (the mockups use a broken placeholder). A provisional mark (emerald rising convex curve on `background`) is generated by `scripts/generate-app-assets.mjs` (`release-build-config`, `docs/release-builds.md`); the final logo is still open and replacing it means editing the generator and regenerating.
- Illustration/empty state for "Active" and "Calibration" with no data.
