/**
 * Errores del servicio de Borradores. Llevan solo códigos e ids numéricos: el mensaje nunca
 * contiene el texto del Dilema ni de las Opciones (contenido del usuario).
 */
export type DraftValidationCode =
  | 'text_required'
  | 'text_too_long'
  | 'option_too_long'
  | 'too_many_options'
  | 'duplicate_option'
  | 'invalid_archetype';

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
