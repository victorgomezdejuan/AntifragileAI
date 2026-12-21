/**
 * Persistence records (camelCase, ids and dates in epoch ms, booleans as `boolean`).
 * Stored codes are English except for Taleb's proper nouns (`ventana`/`canica`).
 * Validity, Review status and I_s are derived: they are not stored.
 */

export type Language = 'es' | 'en';
export type DilemmaStatus = 'draft' | 'evaluated' | 'committed' | 'discarded';
export type ReversibilityClass = 'ventana' | 'canica';
export type DecisionStatus = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
export type AssumptionWeight = 'key' | 'secondary';
export type AssumptionState = 'intact' | 'weakened' | 'broken';
export type AssumptionChangeSource = 'checkin' | 'manual';
export type Fulfillment = 'met' | 'partial' | 'not_met';
/** Actual Loss recorded in the Blind Review (`review-exposure-outcome`, v11). */
export type ActualLoss = 'none' | 'small' | 'medium' | 'large' | 'unrecoverable';
/** Attribution of the outcome in a Process Reflection (`review-process-reflection`, v12). Never a figure. */
export type Attribution = 'mostly_decision' | 'mixed' | 'mostly_chance' | 'unclear';

export interface DilemmaRecord {
  id: number;
  text: string;
  archetype: string | null;
  language: Language;
  status: DilemmaStatus;
  replacesDecisionId: number | null;
  createdAt: number;
  updatedAt: number;
  /** Moment (Clock) when the user confirmed the Facts; `null` if they are not confirmed. */
  factsConfirmedAt: number | null;
}

export interface NewDilemma {
  text: string;
  language: Language;
  archetype?: string | null;
  /** Defaults to `draft`. */
  status?: DilemmaStatus;
  replacesDecisionId?: number | null;
}

export interface OptionRecord {
  id: number;
  dilemmaId: number;
  position: number;
  description: string;
  isStatusQuo: boolean;
  hidden: boolean;
  createdAt: number;
}

export interface NewOption {
  dilemmaId: number;
  position: number;
  description: string;
  isStatusQuo: boolean;
  /** Defaults to `false`. */
  hidden?: boolean;
}

/**
 * Confirmed Extracted Facts of an Option (`option_facts`, v2). `null` = "I don't know" or a question
 * that does not apply. The codes are the Engine's (`src/engine/facts.ts`); this layer does not interpret them.
 * The texts are user content.
 */
export interface OptionFactsRecord {
  optionId: number;
  reversibility: 'yes' | 'partial' | 'no' | null;
  reversalCost: 'low' | 'medium' | 'high' | null;
  ruinRisk: boolean | null;
  ruinDomains: string[];
  lMaxText: string;
  lMaxBoundedness: 'bounded' | 'unbounded' | null;
  lMaxMagnitude: 'low' | 'medium' | 'high' | null;
  upsideText: string;
  upsideShape: 'open' | 'bounded' | null;
  /** v7: bounded Upside far larger than the L_max (U >> L) or not; `NULL` in rows from before v7. */
  upsideMagnitude: 'much_larger' | 'not_much_larger' | null;
  /** v8: harm accelerates with the size of the setback (R2 fragility test); `NULL` in rows from before v8. */
  harmAccelerates: boolean | null;
  /** v8: surprises and variability can benefit the Option (R2); `NULL` in rows from before v8. */
  gainsFromVariability: boolean | null;
  affectsOthers: boolean | null;
  reliesOnAdviceWithoutSkin: boolean | null;
  reliesOnUntestedNovelty: boolean | null;
  longStandingAlternativeExists: boolean | null;
  addsComplexity: boolean | null;
  subtractiveAlternativeExists: boolean | null;
  /** v9: the Option locks the user in (R7); `NULL` in rows from before v9. */
  locksIn: boolean | null;
  /** v9: the Option opens new choices without obligation (R7); `NULL` in rows from before v9 or when not applicable. */
  opensOptions: boolean | null;
  /** Epoch ms (Clock) of the last confirmation. */
  updatedAt: number;
}

export type NewOptionFacts = Omit<OptionFactsRecord, 'updatedAt'>;

/** Experiment framing of a Canica (`canica-experiment-framing`): free text, never `''`. */
export interface DecisionExperiment {
  learning: string;
  costCap: string;
  stopRule: string;
}

/** Committed Decision: everything except `status`/`updatedAt` is Sealed Reasoning (immutable). */
export interface DecisionRecord {
  id: number;
  dilemmaId: number;
  chosenOptionId: number;
  reversibilityClass: ReversibilityClass;
  successCriterion: string;
  /** The user's Initial Confidence, integer 0–100. */
  initialConfidence: number;
  lMax: string;
  preMortem: string | null;
  containmentPlan: string | null;
  barbellSafe: string | null;
  barbellBet: string | null;
  /** Optional Experiment of a Canica (`canica-experiment-framing`, v10): all three parts or `null`. */
  experiment: DecisionExperiment | null;
  /** Sealed copy of the Extracted Facts (JSON opaque to this layer). */
  sealedFacts: unknown;
  /** Sealed copy of the Evaluation (JSON opaque to this layer). */
  sealedEvaluation: unknown;
  engineVersion: string;
  committedAt: number;
  status: DecisionStatus;
  updatedAt: number;
}

export type NewDecision = Omit<DecisionRecord, 'id' | 'committedAt' | 'updatedAt' | 'status' | 'experiment'> & {
  /** Defaults to `active`. */
  status?: DecisionStatus;
  /** Defaults to `null` (no Experiment). */
  experiment?: DecisionExperiment | null;
};

export interface AssumptionRecord {
  id: number;
  decisionId: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  state: AssumptionState;
  createdAt: number;
  updatedAt: number;
}

export interface NewAssumption {
  decisionId: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  /** Defaults to `intact`. */
  state?: AssumptionState;
}

export interface AssumptionChangeRecord {
  id: number;
  assumptionId: number;
  fromState: AssumptionState;
  toState: AssumptionState;
  source: AssumptionChangeSource;
  changedAt: number;
}

export interface BlindReviewRecord {
  id: number;
  decisionId: number;
  scheduledFor: number;
  recordedAt: number | null;
  actualOutcome: string | null;
  fulfillment: Fulfillment | null;
  unforeseenShocks: unknown;
  /** `null` until recorded, and for Reviews recorded before v11 (`review-exposure-outcome`). */
  actualLoss: ActualLoss | null;
  /** `null` until recorded, and for Reviews recorded before v11 (`review-exposure-outcome`). */
  unexpectedGain: boolean | null;
  revealedAt: number | null;
}

export interface NewBlindReview {
  decisionId: number;
  scheduledFor: number;
}

/** Recording of the Actual Outcome (`blind-review-record`): only once, immutable afterwards. */
export interface BlindReviewRecording {
  /** Epoch ms (Clock) of the recording; late ones too. */
  recordedAt: number;
  actualOutcome: string;
  fulfillment: Fulfillment;
  /** Unforeseen shocks, already trimmed; `[]` = none (never `NULL` after recording). */
  unforeseenShocks: string[];
  /** Actual Loss (`review-exposure-outcome`): mandatory, written in the same `UPDATE`. */
  actualLoss: ActualLoss;
  /** Whether an unexpected benefit appeared (`review-exposure-outcome`): mandatory. */
  unexpectedGain: boolean;
}

/** Process Reflection (`review-process-reflection`, v12): written once after the reveal, immutable. */
export interface ProcessReflectionRecord {
  decisionId: number;
  alternatives: string | null;
  attribution: Attribution | null;
  nextTime: string | null;
  createdAt: number;
}

/** Answers of a new Process Reflection, already validated and trimmed (`''` → `null`). */
export interface NewProcessReflection {
  alternatives: string | null;
  attribution: Attribution | null;
  nextTime: string | null;
}

/** Completed Check-in (`checkin`, v4): append-only, also with no changes (`changedCount = 0`). */
export interface CheckinRecord {
  id: number;
  decisionId: number;
  /** Epoch ms (Clock) when the Check-in was completed. */
  completedAt: number;
  /** Assumptions that changed state in that Check-in (0 = "Everything stays the same"). */
  changedCount: number;
}

export interface NewCheckin {
  decisionId: number;
  completedAt: number;
  changedCount: number;
}

/** Response to the Reevaluation Alert (`reevaluation`, v5). */
export type ReevaluationAction = 'maintain' | 'revert' | 'reopen';

/** Row of the Reevaluations log (append-only). */
export interface ReevaluationRecord {
  id: number;
  decisionId: number;
  action: ReevaluationAction;
  /** Only in `maintain` (user content, not shown in the UI). */
  justification: string | null;
  /** Linked Dilemma of a `reopen`; `null` if it was deleted (discarded) or for another action. */
  dilemmaId: number | null;
  createdAt: number;
}

export type NewReevaluation = Omit<ReevaluationRecord, 'id'>;
