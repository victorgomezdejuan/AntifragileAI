# Context

Canonical glossary of AntifragileAI. Domain language only: no plans, tasks or technical decisions. Taleb's terms are used as proper nouns in both UI languages.

## Glossary

### Dilemma
Open situation the user raises to be evaluated. It contains one or more Options. It can be committed (it produces a Decision) or discarded. It never ages and is never reviewed.

### Option
Concrete alternative within a Dilemma. "Do nothing / keep the status quo" is always a legitimate Option (iatrogenics: intervening also has a cost).

### Decision
Option chosen and committed by the user. It carries a Success Criterion, an Initial Confidence, 2–4 Assumptions and its Sealed Reasoning. It is the only entity with Validity and Blind Review.

### Evaluation
Result of applying the Heuristic Engine to a Dilemma: Reversibility Class, Asymmetry Profile, Heuristic Signals and Warnings.

### Heuristic Engine
Set of deterministic rules that classifies a Dilemma from Extracted Facts confirmed by the user. The LLM never decides the classification; it only extracts and drafts.

### Extracted Facts
Structured data the LLM obtains from the Dilemma text (reversibility, maximum loss, upside, who bears the consequences, candidate assumptions). The user confirms or corrects them before the Engine uses them.

### Ventana
Irreversible Decision or one with risk of ruin ("one-way door"). Concave harm function. It requires a Pre-mortem, a Containment Plan and a declared L_max before being committed; even then, a chosen Option with a declared or undeclared risk of Ruin is not committed (see Ruin).

### Canica
Reversible Decision with low cost of failure and high information value ("two-way door"). The system favours speed and the Experiment approach.

### Experiment
Framing of a Canica as a test bounded in cost and time whose main value is learning. Optional framing of a Canica at commit: what you want to learn, Cost Cap (the most you will spend on the test: money, time or effort) and Stop Rule (when or on which signal you stop). All three or none; sealed with the Sealed Reasoning and shown only in the Blind Review reveal. Not available for Ventanas.

### Ruin
Loss from which there is no recovery (health, reputation, solvency, key relationships), for the user or for the people who depend on them. Non-ergodic situation: the average does not protect whoever goes bust along the way. Avoiding Ruin takes priority over any upside. No Option with a declared or undeclared risk of Ruin is committed, in any class (Canica or Ventana), even if its L_max looks bounded: the path to Ruin is removed first and the Facts corrected, or another Option is chosen.

### L_max (Maximum Loss)
Worst plausible loss of a Decision, declared by the user and strictly bounded. A Decision with an unbounded L_max is not convex. It is sealed with the Decision; its text and size are shown again in the Blind Review reveal (never before).

### Upside
Potential benefit or learning of a Decision. It can make an Option convex when the Upside is open-ended or, while bounded, disproportionate relative to a small L_max (U >> L), provided the harm does not accelerate and the Option gains from variability (see Fragility test). "Far larger" is the user's qualitative judgement (Upside magnitude), never a ratio or a figure.

### Asymmetry Profile
Classification of an Option's response to shocks and variability, from its L_max, its Upside and the Fragility test: convex (benefits from volatility), linear or concave (volatility harms).

### Convexity / Concavity
Curvature of the payoff function. Convex: variability improves the average outcome (E[f(X)] ≥ f(E[X])). Concave: disturbances produce accelerating losses.

### Fragility test
The second-order question that detects concavity: does the harm grow faster than the size of the shock (a setback twice as bad hurts more than twice)? If so, the Option is fragile (concave) even with a bounded L_max. Its counterpart asks whether surprises and variability can benefit the Option; without that, an Option is never convex. Both are the user's yes / no / "I don't know" judgements, never figures.

### Antifragility
Property of improving with volatility, stress and error. Different from Resilience, which only withstands and returns to the initial state.

### Heuristic Signal
Engine observation tied to one of the heuristics: Reversibility, Barbell, Via Negativa, Lindy, Skin in the Game and, since engine `0.9.0`, Optionality and, since engine `0.10.0`, Iatrogenics.

### Barbell
Structure of a Decision into an ultra-safe part (~90%) and a convex bet (~10%), avoiding the deceptive-risk "moderate middle". It applies within each Decision, not to the user's portfolio.

### Via Negativa
Improvement by subtraction: remove vulnerabilities, dependencies and single points of failure before adding actions.

### Lindy
Preference for practices, ideas or tools with long historical survival over novelties. What has lasted long will probably last longer. In the Engine, the Lindy Signal is only emitted when the Option relies on a novelty without track record **and** an equivalent long-lived practice exists; a novelty without a long-lived equivalent gets no Signal.

### Skin in the Game
Symmetry between who decides and who suffers the consequences. It is flagged when the user decides for others without bearing risk, or follows advice from someone who does not bear it.

### Optionality
The right, but not the obligation, to take a path later ("the option is a substitute for knowledge"). Prefer decisions that open options over those that lock you in. Different from reversibility: reversibility says whether you can go back; optionality says whether the Option creates new choices or imposes lock-in (commitments, lock-in periods, exclusive ties, sunk costs). In the Engine, the Optionality Signal is emitted on an Option that locks the user in without opening new choices while another Option keeps the options open; it never names that other Option.

### Iatrogenics
Harm caused by the intervention itself (naive interventionism). The burden of proof falls on whoever proposes to intervene: doing nothing (the status quo Option) is the benchmark. In the Engine, the Iatrogenics Signal is emitted on an Option that adds complexity and whose Asymmetry Profile is worse than the status quo's (concave < linear < convex); the status quo itself never gets it, and the Signal never names it in the Engine output.

### Pre-mortem
Exercise of imagining that the Decision has already failed and explaining why. Mandatory for Ventanas.

### Containment Plan
Planned actions to bound the damage if the worst case materializes. Mandatory for Ventanas.

### Assumption
Condition of the environment a Decision relies on. It has a Weight (Key or Secondary) and a State (Intact, Weakened, Broken).

### Assumption Check-in
Periodic review in which the user updates the State of each Assumption of an active Decision.

### Validity
Derived state of a Decision according to its Assumptions: Fresh, Aging or Stale.

### Fresh / Aging / Stale
Fresh: all Assumptions intact. Aging: some Assumption weakened, or a Secondary one broken. Stale: some Key Assumption broken; it triggers the Reevaluation Alert.

### Reevaluation
Response to a Stale Decision: the user consciously keeps it, reverts it or opens a new linked Dilemma.

### Success Criterion
Concrete, observable outcome the user defines when committing the Decision, against which it will be measured in the Blind Review.

### Initial Confidence
Probability (0–100%) the user assigns to meeting their Success Criterion when committing.

### Sealed Reasoning
Evaluation, Extracted Facts, Pre-mortem and Initial Confidence of a Decision. Immutable after the commitment and hidden until the user records the Actual Outcome.

### Blind Review
Scheduled retrospective (MVP: day 30) in which the user records the Actual Outcome before seeing the Sealed Reasoning.

### Actual Outcome
What happened, in free text, plus the Success Criterion Fulfilment (met / partial / not met), the unforeseen shocks that played a part, the Actual Loss — none / small / medium / large / unrecoverable, on the same scale as the L_max size — and whether an unexpected benefit appeared (yes / no). All recorded blind, once.

### Downside Check
Comparison, derived at the reveal and never stored, between the Actual Loss and the size of the sealed L_max: held, exceeded or not comparable (no sealed size). An unrecoverable loss always exceeds; no loss always holds.

### Process Reflection
Optional note the user writes once, after revealing a Blind Review: how else it could plausibly have turned out (alternative histories), whether the outcome was mostly due to their decision or to chance (mostly decision / both / mostly chance / can't tell; never a figure) and what they would change next time. Immutable, kept on the device, never part of any metric.

### Overconfidence Index (I_s)
Mean Initial Confidence minus the actual fulfilment rate across reviewed Decisions. Positive = overconfidence; negative = underconfidence. Shown overall and per class, Canica and Ventana, each with its own number of reviews; a Canica that fails often with its loss within L_max is not a defect.

### Exposure summary
Calibration counts, over revealed Reviews that recorded the Actual Loss, how many held, exceeded or could not be compared with the sealed L_max (Downside Check) and how many had an unexpected benefit. Counts only, never rates; derived, never stored.

### Cumulative Convexity Ratio (R_c)
Net gains on hits versus losses on failed experiments. R_c > 1 indicates antifragile behaviour. Out of the MVP.

### Learning Velocity (V_a)
Reduction of repeated errors after failures in Canicas. Out of the MVP; the Process Reflection is its qualitative precursor; V_a itself is not computed.

### Crisis signal
Mention in a Dilemma's text (text, Options or free-text Facts) of self-harm or suicide, violence suffered or against others, or a medical emergency, one's own or a third party's. It is not a Heuristic Signal: it interrupts the flow, the Dilemma is neither analysed nor evaluated and the Help resources are shown. It is detected by local ES/EN patterns and, as a second layer, by the LLM.

### Help resources
Calm screen shown on a Crisis signal: helplines and the emergency number for the device's region, in the interface language. It does not know the Dilemma's content.

## Rejected or ambiguous terms

### "Decision" for a still-open situation
Use `Dilemma`. Reason: only what is committed has assumptions, validity and review.

### "One-/two-way door"
Use `Ventana` / `Canica` in UI and code. Reason: a single pair of terms; the door metaphor may appear as an explanation.

### "Probability of ruin", "P(survival)" or system confidence percentages
Do not use as computed data. Reason: the system cannot estimate them rigorously; showing them would be false precision contrary to the approach. Only numbers declared by the user or derived from their records are shown.

### System "recommendation"
Use `Evaluation` or `Heuristic Signal`. Reason: the app structures the reasoning; the choice is always the user's.
