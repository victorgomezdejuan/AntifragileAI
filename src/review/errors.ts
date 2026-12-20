/**
 * Errors of the Blind Review recording (`blind-review-record`, D6) and reveal (`blind-review-reveal`, D1).
 * Only the code and numeric id of the Decision: never the Actual Outcome, the shocks, or the
 * Dilemma or Option text.
 *
 * - `not_found`: the Decision does not exist.
 * - `invalid_outcome`: Actual Outcome empty or longer than 1000 characters after `trim`.
 * - `invalid_fulfillment`: Fulfillment missing or unknown.
 * - `invalid_actual_loss` (`review-exposure-outcome`): Actual Loss missing or unknown.
 * - `invalid_unexpected_gain` (`review-exposure-outcome`): unexpected benefit missing (not yes/no).
 * - `too_many_shocks`: more than 3 non-empty shocks.
 * - `shock_too_long`: a shock longer than 160 characters after `trim`.
 * - `already_recorded`: the Actual Outcome was already recorded.
 * - `not_available`: the Review is not available yet (before day 30).
 * - `not_eligible`: the Decision is not `active`/`pending_review`/`reverted` or has no Review.
 * - `state_conflict`: the Decision status changed between the read and the write.
 * - `not_recorded` (`blind-review-reveal`): a reveal was attempted without a recorded Actual Outcome.
 */
export type BlindReviewErrorCode =
  | 'not_found'
  | 'invalid_outcome'
  | 'invalid_fulfillment'
  | 'invalid_actual_loss'
  | 'invalid_unexpected_gain'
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
