/**
 * Errores del compromiso de Decisiones. Llevan solo códigos e ids numéricos: el mensaje nunca
 * contiene el Criterio de Éxito, los Supuestos ni el texto del Dilema (contenido del usuario).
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
  // Gate Ventana (`commit-ventana-gate`).
  | 'l_max_not_bounded'
  | 'l_max_unknown'
  | 'l_max_empty'
  | 'l_max_too_long'
  | 'pre_mortem_empty'
  | 'pre_mortem_too_long'
  | 'containment_empty'
  | 'containment_too_long'
  // Estructura Barbell opcional (`decision-barbell-structure`).
  | 'barbell_incomplete'
  | 'barbell_safe_too_long'
  | 'barbell_bet_too_long'
  | 'barbell_not_signaled';

export class CommitValidationError extends Error {
  readonly code: CommitValidationCode;
  /** Posición (0..n-1) del Supuesto afectado, si aplica. */
  readonly index: number | null;

  constructor(code: CommitValidationCode, index?: number) {
    super(index === undefined ? `commit_invalid: ${code}` : `commit_invalid: ${code} (assumption ${index})`);
    this.name = 'CommitValidationError';
    this.code = code;
    this.index = index ?? null;
  }
}

/**
 * El Dilema no se puede comprometer por esta vía: no existe, no está `evaluated` o sus Hechos
 * cambiaron (`not_evaluated`), o la Evaluación recalculada no es de la clase de la vía
 * (`not_canica` en `commitCanicaDecision`, `not_ventana` en `commitVentanaDecision`).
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
