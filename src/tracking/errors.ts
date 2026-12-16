/**
 * Assumption Check-in errors (`assumption-checkin`, D5). They carry only a code and the numeric id
 * of the Decision: never the text of the Assumptions, the Dilemma, or the Option.
 *
 * - `not_found`: the Decision does not exist.
 * - `not_in_progress`: the Decision is not `active`/`pending_review` or already has an Actual Outcome (D2).
 * - `empty`: there is no real state change to save.
 * - `invalid_input`: repeated ids, unknown state, or an Assumption that does not belong to that Decision.
 * - `invalid_transition`: transition not allowed (D1: Broken is terminal).
 * - `state_conflict`: the state of an Assumption or of the Decision changed between the read and the write.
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
 * Errors of the Reevaluation of a Stale Decision (`stale-reevaluation`, D6). Only the code and numeric
 * id of the Decision: never the justification or the text of the Dilemma, Option, or Assumptions.
 *
 * - `not_found`: the Decision does not exist.
 * - `not_eligible`: it is not Stale and in progress (D2): another status, an Actual Outcome, or no Broken Key.
 * - `invalid_justification`: keep justification empty or longer than 500 characters (D5).
 * - `already_reopened`: it already has a linked, non-discarded Dilemma (D3).
 * - `state_conflict`: the Decision status changed between the read and the write.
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
