/** Origin of the crisis signal: local patterns or the session's LLM flag. */
export type CrisisSignalSource = 'local' | 'llm';

/**
 * A Dilemma with a crisis signal is not evaluated (D1c, D8). The message only carries the code and
 * the origin: never the text or the detected fragment.
 */
export class CrisisSignalError extends Error {
  readonly code = 'crisis_signal' as const;

  constructor(readonly source: CrisisSignalSource) {
    super(`crisis_signal (${source})`);
    this.name = 'CrisisSignalError';
  }
}
