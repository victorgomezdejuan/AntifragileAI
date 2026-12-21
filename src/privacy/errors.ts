/** The `deleteAllData` step that failed. */
export type DeleteAllDataStep = 'database' | 'exports' | 'notifications' | 'storage';

/**
 * Failure while deleting all data. Carries only the step: never user content nor the
 * original error message (it could include paths or data).
 */
export class DeleteAllDataError extends Error {
  readonly code = 'delete_failed';
  readonly step: DeleteAllDataStep;

  constructor(step: DeleteAllDataStep) {
    super(`delete_failed: ${step}`);
    this.name = 'DeleteAllDataError';
    this.step = step;
  }
}

/** Why the local export failed (`local-data-export`, D7). */
export type ExportDataErrorCode = 'share_unavailable' | 'export_failed';

/**
 * Failure while exporting all data. Carries only the code: never user content, file paths nor the
 * original error message.
 */
export class ExportDataError extends Error {
  readonly code: ExportDataErrorCode;

  constructor(code: ExportDataErrorCode) {
    super(code);
    this.name = 'ExportDataError';
    this.code = code;
  }
}
