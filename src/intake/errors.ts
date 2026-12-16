/**
 * Draft service errors. They carry only codes and numeric ids: the message never contains the
 * Dilemma or Option text (user content).
 */
export type DraftValidationCode =
  | 'text_required'
  | 'text_too_long'
  | 'option_too_long'
  | 'too_many_options'
  | 'duplicate_option'
  | 'invalid_archetype'
  | 'unknown_option';

export class DraftValidationError extends Error {
  readonly code: DraftValidationCode;

  constructor(code: DraftValidationCode) {
    super(`draft_invalid: ${code}`);
    this.name = 'DraftValidationError';
    this.code = code;
  }
}

export class DraftNotEditableError extends Error {
  readonly code = 'draft_not_editable';
  readonly dilemmaId: number;

  constructor(dilemmaId: number) {
    super(`draft_not_editable: ${dilemmaId}`);
    this.name = 'DraftNotEditableError';
    this.dilemmaId = dilemmaId;
  }
}

/** Extracted Facts form errors (`src/intake/facts.ts`). */
export type FactsValidationCode =
  | 'options_required'
  | 'answer_required'
  | 'option_mismatch'
  | 'invalid_answer'
  | 'text_too_long';

export class FactsValidationError extends Error {
  readonly code: FactsValidationCode;
  /** Affected Option (its id only), if any. */
  readonly optionId: number | null;

  constructor(code: FactsValidationCode, optionId?: number) {
    super(optionId === undefined ? `facts_invalid: ${code}` : `facts_invalid: ${code} (option ${optionId})`);
    this.name = 'FactsValidationError';
    this.code = code;
    this.optionId = optionId ?? null;
  }
}

/** Discarding a Dilemma that is neither `draft` nor `evaluated` (or does not exist). Carries only the id. */
export class DilemmaNotDiscardableError extends Error {
  readonly code = 'dilemma_not_discardable';
  readonly dilemmaId: number;

  constructor(dilemmaId: number) {
    super(`dilemma_not_discardable: ${dilemmaId}`);
    this.name = 'DilemmaNotDiscardableError';
    this.dilemmaId = dilemmaId;
  }
}

/** Deleting a Dilemma that is not `discarded` (or does not exist). Carries only the id. */
export class DilemmaNotDeletableError extends Error {
  readonly code = 'dilemma_not_deletable';
  readonly dilemmaId: number;

  constructor(dilemmaId: number) {
    super(`dilemma_not_deletable: ${dilemmaId}`);
    this.name = 'DilemmaNotDeletableError';
    this.dilemmaId = dilemmaId;
  }
}
