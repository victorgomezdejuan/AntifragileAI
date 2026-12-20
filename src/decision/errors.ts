/**
 * Decision commit errors. They carry only codes and numeric ids: the message never contains the
 * Success Criterion, the Assumptions or the Dilemma text (user content).
 */
export type CommitValidationCode =
  | 'option_missing'
  | 'option_not_in_dilemma'
  | 'criterion_empty'
  | 'criterion_too_long'
  | 'confidence_missing'
  | 'confidence_invalid'
  | 'assumptions_count'
  | 'assumption_empty'
  | 'assumption_too_long'
  | 'assumption_key_missing'
  // Ventana gate (`commit-ventana-gate`).
  | 'l_max_not_bounded'
  | 'l_max_unknown'
  | 'l_max_empty'
  | 'l_max_too_long'
  | 'pre_mortem_empty'
  | 'pre_mortem_too_long'
  | 'containment_empty'
  | 'containment_too_long'
  // Optional Barbell structure (`decision-barbell-structure`).
  | 'barbell_incomplete'
  | 'barbell_safe_too_long'
  | 'barbell_bet_too_long'
  | 'barbell_not_signaled'
  // Ruin gate, both paths (`commit-ruin-block`).
  | 'ruin_risk'
  | 'ruin_risk_unknown'
  // Optional Experiment of a Canica (`canica-experiment-framing`).
  | 'experiment_incomplete'
  | 'experiment_learning_too_long'
  | 'experiment_cost_cap_too_long'
  | 'experiment_stop_rule_too_long'
  | 'experiment_not_canica';

export class CommitValidationError extends Error {
  readonly code: CommitValidationCode;
  /** Position (0..n-1) of the affected Assumption, if applicable. */
  readonly index: number | null;

  constructor(code: CommitValidationCode, index?: number) {
    super(index === undefined ? `commit_invalid: ${code}` : `commit_invalid: ${code} (assumption ${index})`);
    this.name = 'CommitValidationError';
    this.code = code;
    this.index = index ?? null;
  }
}

/**
 * The Dilemma cannot be committed through this path: it does not exist, is not `evaluated` or its
 * Facts changed (`not_evaluated`), or the recalculated Evaluation is not of the path's class
 * (`not_canica` in `commitCanicaDecision`, `not_ventana` in `commitVentanaDecision`).
 */
export type DecisionNotCommittableReason = 'not_evaluated' | 'not_canica' | 'not_ventana';

export class DecisionNotCommittableError extends Error {
  readonly code = 'decision_not_committable';
  readonly dilemmaId: number;
  readonly reason: DecisionNotCommittableReason;

  constructor(dilemmaId: number, reason: DecisionNotCommittableReason) {
    super(`decision_not_committable: ${reason} (${dilemmaId})`);
    this.name = 'DecisionNotCommittableError';
    this.dilemmaId = dilemmaId;
    this.reason = reason;
  }
}
