---
name: 'Antifragile AI: Decision Assistant'
colors:
  surface: '#10141a'
  surface-dim: '#10141a'
  surface-bright: '#353940'
  surface-container-lowest: '#0a0e14'
  surface-container-low: '#181c22'
  surface-container: '#1c2026'
  surface-container-high: '#262a31'
  surface-container-highest: '#31353c'
  on-surface: '#dfe2eb'
  on-surface-variant: '#bbcabf'
  inverse-surface: '#dfe2eb'
  inverse-on-surface: '#2d3137'
  outline: '#86948a'
  outline-variant: '#3c4a42'
  surface-tint: '#4edea3'
  primary: '#4edea3'
  on-primary: '#003824'
  primary-container: '#10b981'
  on-primary-container: '#00422b'
  inverse-primary: '#006c49'
  secondary: '#ffb95f'
  on-secondary: '#472a00'
  secondary-container: '#ee9800'
  on-secondary-container: '#5b3800'
  tertiary: '#ffb3ad'
  on-tertiary: '#68000a'
  tertiary-container: '#ff7a73'
  on-tertiary-container: '#79000e'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#6ffbbe'
  primary-fixed-dim: '#4edea3'
  on-primary-fixed: '#002113'
  on-primary-fixed-variant: '#005236'
  secondary-fixed: '#ffddb8'
  secondary-fixed-dim: '#ffb95f'
  on-secondary-fixed: '#2a1700'
  on-secondary-fixed-variant: '#653e00'
  tertiary-fixed: '#ffdad7'
  tertiary-fixed-dim: '#ffb3ad'
  on-tertiary-fixed: '#410004'
  on-tertiary-fixed-variant: '#930013'
  background: '#10141a'
  on-background: '#dfe2eb'
  surface-variant: '#31353c'
typography:
  display:
    fontFamily: Inter
    fontSize: 34px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.025em
  headline-lg:
    fontFamily: Inter
    fontSize: 26px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 26px
    letterSpacing: -0.015em
  headline-sm:
    fontFamily: Inter
    fontSize: 17px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
    letterSpacing: -0.005em
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
    letterSpacing: 0.01em
  label-lg:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.02em
  label-md:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 14px
    letterSpacing: 0.04em
  label-sm:
    fontFamily: JetBrains Mono
    fontSize: 9px
    fontWeight: '600'
    lineHeight: 12px
    letterSpacing: 0.06em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-mobile: 0.75rem
  margin: 1rem
  margin-mobile: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
---

## Brand & Style
The design system targets high-agency decision-makers, executives, investors, and product leaders navigating complex, high-stakes environments. The brand personality is stoic, analytical, hyper-rational, and reassuringly precise. It rejects frantic notifications, visual clutter, and generic gamification in favor of focused intellectual clarity.

The visual direction blends **Modern Precision Minimalism** with refined **Technical Glassmorphism**:
- **Atmosphere:** Deep, matte obsidian voids layered with restrained translucent surfaces that feel grounded rather than floaty.
- **Micro-Interactions:** Subtle, high-frequency haptic ticks, razor-sharp edge highlights, and muted glow responses that reinforce certainty and discipline.
- **Metaphor:** The user interface reflects mathematical asymmetry—clean separation between catastrophic downside (red), protective preservation (slate/amber), and limitless convex upside (emerald).

## Colors
The color architecture operates strictly on semantic risk modeling, purposefully reserved to avoid sensory overload:

- **Canvas & Neutrals:**
  - `Base Canvas`: `#0D1117` (Deep Obsidian / Matte Slate Charcoal). Zero true-black pitch; pure non-distracting depth.
  - `Surface Elevated`: `#161B22` (Container cards, navigation bars, elevated operational panels).
  - `Surface Interactive`: `#21262D` (Tappable lists, segmented controls, toggle tracks).
  - `Borders & Rules`: `#30363D` (Crisp structural wirelines) with translucent overlays `rgba(255, 255, 255, 0.08)`.

- **Semantic Decision Semiotics:**
  - **Convexity / Optionality (Primary - Emerald `#10B981` / `#059669`):** Reserved exclusively for positive asymmetry, optionality, reversible experiments, and win scenarios.
  - **Barbell & Heuristics (Secondary - Amber `#F59E0B` / `#D97706`):** Highlights machine-generated insights, heuristic warnings, stress tests, and 90/10 asset balance markers.
  - **Concavity & Ruin (Tertiary - Coral Red `#EF4444` / `#DC2626`):** Applied exclusively to non-ergodic actions, one-way doors, ruin risks, and tail risks.
  - **System Supporting Tones (Slate Cyan `#38BDF8` & Indigo `#6366F1`):** Used sparingly for secondary telemetry, data axes, and structural metadata tags.

## Typography
The system employs a dual-typeface structure engineered for razor-sharp legibility on mobile screens:
- **Inter** governs all UI structures, headings, dialogs, and conversational prose. It delivers neutral, Swiss-inspired modernist clarity with tight tracking on headings to maintain high density without crowding.
- **JetBrains Mono** is introduced for all quantitative, probabilistic, and heuristic labels (e.g., `PAYOFF: +4.2X`, `P(RUIN): 0.00%`, `BARBELL: 90/10`). This establishes an intentional terminal-grade aesthetic for high-value analytical outputs.

Numeric values must always render with tabular lining numerals (`font-variant-numeric: tabular-nums`) to ensure vertical alignment across dynamic risk tables and decision matrices.

## Layout & Spacing
Designed from a **Mobile-First Card Architecture**, prioritizing one-handed thumb interaction patterns while adhering strictly to a 4px/8px incremental grid.

- **Screen Margins & Safe Areas:** A persistent `16px` (`1rem`) lateral screen margin ensures content clears device bezels and edge gestures. Top and bottom insets conform strictly to device safe-area bounds, backed by frosted system chrome.
- **Component Flow:** Cards, matrices, and analytic graphs stack vertically with `12px` or `16px` element gaps (`space-md`). Dense analytic groups utilize `space-sm` (`8px`) inner margins to maintain visual unity.
- **Reflow & Device Scalability:** While optimized for compact phone viewports (375px–430px), tablet screens transition into an anchored 2-column asymmetric layout (60% Scenario Simulation / 40% Barbell Breakdown) maintaining maximum content width of 768px.

## Elevation & Depth
Depth avoids simulated physical light sources or high-blur drop shadows. Instead, it relies on **Tonal Stratification and Boundary Luminescence**:

- **Ground (Level 0):** Pure `#0D1117` base canvas.
- **Containers (Level 1):** `#161B22` background with a subtle border of `1px solid rgba(255, 255, 255, 0.08)`.
- **Floating Modals & Sheets (Level 2):** Backdrop blur of `20px` at `rgba(22, 27, 34, 0.85)` with a hairline top-stroke of `1px solid rgba(255, 255, 255, 0.15)`.
- **Signal Ambient Glow:** High-priority items (e.g., severe concavity alert or confirmed convex path) cast a tight, restrained contextual glow: `0px 4px 20px rgba(16, 185, 129, 0.15)` for green, or `0px 4px 20px rgba(239, 68, 68, 0.18)` for red.

## Shapes
The system utilizes geometric roundedness (`0.5rem` / `8px` baseline) to reflect precision engineering:
- **Base Components (Input fields, Buttons, Toggles):** `8px` corner radius.
- **Card Containers & Modules:** `rounded-lg` (`16px` / `1rem`) corner radius, striking a balance between modern fluidity and structured geometry.
- **Status Micro-Badges & Probability Tags:** Pill-shaped (`9999px`) to create clear geometric contrast against squared data cards.
- **Progress Visualizations:** High-precision flat caps or minimal 2px radiused corners on segmented indicator bars.

## Components

### 1. Decision Action Buttons
- **Primary Convex (Action):** Solid Emerald `#10B981`, text `#042F2E` bold. Active state scales subtly (`0.98`) with micro haptic feedback.
- **Concave Warning (Irreversible Action):** Dark Obsidian background, `1.5px` border of Coral `#EF4444`, text `#EF4444`. Requires long-press confirmation (1.2s fill animation) to eliminate accidental execution.
- **Ghost/Tertiary:** Transparent background, `1px` border `#30363D`, text `#C9D1D9`.

### 2. Decision Matrix Cards
- Structured within `#161B22`.
- Left-side indicator stroke (`3px`) indicating decision class: Emerald for Convex/Reversible, Amber for Cautionary Experiment, Red for Concave/Ruin.
- Header holds human title with right-aligned Monospace Micro-Badge (`P(SURVIVAL): 99.8%`).

### 3. Asymmetry & Barbell Visualizations
- **Barbell Split Bar:** Dual-segmented gauge displaying 90% Hyper-Safe (Slate/Muted Blue) vs 10% Hyper-Aggressive (Emerald Green) allocations with a micro split needle.
- **Convexity Curve Mini-chart:** Vectorized SVG curves showing bounded downside versus open ceiling, rendered with zero chart junk, fine hair-lines (`1.5px`), and glowing data knots.

### 4. Input Fields & Decision Prompts
- Background `#0D1117`, border `1px solid #30363D`, active focus border `1px solid #10B981`.
- Clean inline suffix labels in `JetBrains Mono` for quantitative bounds (`USD`, `DAYS`, `ODDS`).

### 5. Micro-Badges & Heuristic Chips
- Monospaced all-caps text with a height of `20px` to `24px`.
- Semi-transparent fills (`rgba(color, 0.12)`) surrounded by a `1px` matched hairline stroke (`rgba(color, 0.25)`).