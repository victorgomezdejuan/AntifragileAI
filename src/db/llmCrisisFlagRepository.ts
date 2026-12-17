import type { SqlDatabase } from './types';

/**
 * LLM crisis flags (`persist-llm-crisis-flag`, D1/D2; table `llm_crisis_flag`, v6). Append-only set
 * of content fingerprints (53-bit hash from `crisisFingerprint`, never text) per Dilemma. Only
 * `requestPrefill` writes (`flag`) when the extraction returns `crisisSignal: true`; `confirmFacts`,
 * `requestPrefill` and both commit paths read it. There is no clear/delete: rows go away only by
 * cascade with their Dilemma or with the database file (`wipeDatabase`). No Clock: no time column.
 */
export function createLlmCrisisFlagRepository(db: SqlDatabase) {
  return {
    /**
     * Flags a Dilemma's content fingerprint. Idempotent and status-agnostic; if the Dilemma no longer
     * exists it writes nothing and does not throw. Returns whether a new row was written.
     */
    async flag(dilemmaId: number, fingerprint: string): Promise<boolean> {
      const { changes } = await db.run(
        'INSERT OR IGNORE INTO llm_crisis_flag (dilemma_id, fingerprint) SELECT id, ? FROM dilemma WHERE id = ?',
        [fingerprint, dilemmaId],
      );
      return changes > 0;
    },

    /** `true` if the LLM flagged this Dilemma with exactly this content fingerprint. */
    async isFlagged(dilemmaId: number, fingerprint: string): Promise<boolean> {
      const row = await db.getFirst<{ flagged: number }>(
        'SELECT 1 AS flagged FROM llm_crisis_flag WHERE dilemma_id = ? AND fingerprint = ? LIMIT 1',
        [dilemmaId, fingerprint],
      );
      return row !== null;
    },
  };
}

export type LlmCrisisFlagRepository = ReturnType<typeof createLlmCrisisFlagRepository>;
