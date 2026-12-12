/**
 * Errores del Check-in de Supuestos (`assumption-checkin`, D5). Llevan solo un código y el id
 * numérico de la Decisión: nunca el texto de los Supuestos, del Dilema ni de la Opción.
 *
 * - `not_found`: la Decisión no existe.
 * - `not_in_progress`: la Decisión no está `active`/`pending_review` o ya tiene Resultado Real (D2).
 * - `empty`: no hay ningún cambio de estado real que guardar.
 * - `invalid_input`: ids repetidos, estado desconocido o un Supuesto que no es de esa Decisión.
 * - `invalid_transition`: transición no permitida (D1: Roto es terminal).
 * - `state_conflict`: el estado de un Supuesto o de la Decisión cambió entre la lectura y la escritura.
 */
export type CheckinErrorCode =
  | 'not_found'
  | 'not_in_progress'
  | 'empty'
  | 'invalid_input'
  | 'invalid_transition'
  | 'state_conflict';

export class CheckinError extends Error {
  readonly code: CheckinErrorCode;
  readonly decisionId: number;

  constructor(code: CheckinErrorCode, decisionId: number) {
    super(`checkin_failed: ${code} (${decisionId})`);
    this.name = 'CheckinError';
    this.code = code;
    this.decisionId = decisionId;
  }
}

/**
 * Errores de la Reevaluación de una Decisión Stale (`stale-reevaluation`, D6). Solo código e id
 * numérico de la Decisión: nunca la justificación ni el texto del Dilema, la Opción o los Supuestos.
 *
 * - `not_found`: la Decisión no existe.
 * - `not_eligible`: no está Stale y en curso (D2): otro estado, Resultado Real o sin Clave Roto.
 * - `invalid_justification`: justificación de mantener vacía o de más de 500 caracteres (D5).
 * - `already_reopened`: ya tiene un Dilema vinculado no descartado (D3).
 * - `state_conflict`: el estado de la Decisión cambió entre la lectura y la escritura.
 */
export type ReevaluationErrorCode =
  | 'not_found'
  | 'not_eligible'
  | 'invalid_justification'
  | 'already_reopened'
  | 'state_conflict';

export class ReevaluationError extends Error {
  readonly code: ReevaluationErrorCode;
  readonly decisionId: number;

  constructor(code: ReevaluationErrorCode, decisionId: number) {
    super(`reevaluation_failed: ${code} (${decisionId})`);
    this.name = 'ReevaluationError';
    this.code = code;
    this.decisionId = decisionId;
  }
}
