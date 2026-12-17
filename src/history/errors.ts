/**
 * Errors of archiving a Decision (`decision-history`, D9). Only the code and the numeric id of the
 * Decision: never the Dilemma, Option or any sealed text.
 *
 * - `not_found`: the Decision does not exist (or the id is not a safe integer).
 * - `not_archivable`: the Decision is not finished (in progress, or its Blind Review is not revealed).
 */
export type HistoryErrorCode = 'not_found' | 'not_archivable';

export class HistoryError extends Error {
  readonly code: HistoryErrorCode;
  readonly decisionId: number;

  constructor(code: HistoryErrorCode, decisionId: number) {
    super(`history_failed: ${code} (${decisionId})`);
    this.name = 'HistoryError';
    this.code = code;
    this.decisionId = decisionId;
  }
}
