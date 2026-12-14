/**
 * Errores del registro (`blind-review-record`, D6) y del revelado (`blind-review-reveal`, D1) de la
 * Revisión a Ciegas. Solo código e id numérico de la Decisión: nunca el Resultado Real, los shocks
 * ni el texto del Dilema u Opción.
 *
 * - `not_found`: la Decisión no existe.
 * - `invalid_outcome`: Resultado Real vacío o de más de 1000 caracteres tras `trim`.
 * - `invalid_fulfillment`: Cumplimiento ausente o desconocido.
 * - `too_many_shocks`: más de 3 shocks no vacíos.
 * - `shock_too_long`: un shock de más de 160 caracteres tras `trim`.
 * - `already_recorded`: el Resultado Real ya estaba registrado.
 * - `not_available`: la Revisión aún no está disponible (antes del día 30).
 * - `not_eligible`: la Decisión no está `active`/`pending_review`/`reverted` o no tiene Revisión.
 * - `state_conflict`: el estado de la Decisión cambió entre la lectura y la escritura.
 * - `not_recorded` (`blind-review-reveal`): se intentó revelar sin Resultado Real registrado.
 */
export type BlindReviewErrorCode =
  | 'not_found'
  | 'invalid_outcome'
  | 'invalid_fulfillment'
  | 'too_many_shocks'
  | 'shock_too_long'
  | 'already_recorded'
  | 'not_available'
  | 'not_eligible'
  | 'state_conflict'
  | 'not_recorded';

export class BlindReviewError extends Error {
  readonly code: BlindReviewErrorCode;
  readonly decisionId: number;

  constructor(code: BlindReviewErrorCode, decisionId: number) {
    super(`blind_review_failed: ${code} (${decisionId})`);
    this.name = 'BlindReviewError';
    this.code = code;
    this.decisionId = decisionId;
  }
}
