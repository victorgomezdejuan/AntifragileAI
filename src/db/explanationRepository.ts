import type { Clock } from '@/lib/clock';

import type { SqlDatabase } from './types';

export type ExplanationState = 'requested' | 'ready' | 'failed';
export type ExplanationLanguageCode = 'es' | 'en';

/** Row of `evaluation_explanation` (v3, `llm-explanations`). */
export interface EvaluationExplanationRecord {
  dilemmaId: number;
  factsConfirmedAt: number;
  language: ExplanationLanguageCode;
  engineVersion: string;
  state: ExplanationState;
  /** JSON stored only in `ready` (requested slots + validated explanations). */
  explanationsJson: string | null;
  updatedAt: number;
}

interface Row {
  dilemma_id: number;
  facts_confirmed_at: number;
  language: ExplanationLanguageCode;
  engine_version: string;
  state: ExplanationState;
  explanations_json: string | null;
  updated_at: number;
}

const toRecord = (row: Row): EvaluationExplanationRecord => ({
  dilemmaId: row.dilemma_id,
  factsConfirmedAt: row.facts_confirmed_at,
  language: row.language,
  engineVersion: row.engine_version,
  state: row.state,
  explanationsJson: row.explanations_json,
  updatedAt: row.updated_at,
});

/**
 * Cache of LLM explanations per Dilemma (`evaluation_explanation`). One row per Dilemma, tied to
 * a Facts confirmation (`facts_confirmed_at`); it is cascade-deleted with the Dilemma and wiped
 * entirely by `wipeDatabase`. The `requested -> ready | failed` transitions and the delete-to-retry
 * carry `facts_confirmed_at` and `state = 'requested'` in the `WHERE`: a new confirmation is never
 * overwritten by the result of an old call.
 */
export function createExplanationRepository(db: SqlDatabase, clock: Clock) {
  return {
    async get(dilemmaId: number): Promise<EvaluationExplanationRecord | null> {
      const row = await db.getFirst<Row>('SELECT * FROM evaluation_explanation WHERE dilemma_id = ?', [dilemmaId]);
      return row ? toRecord(row) : null;
    },
    /**
     * Reserves the single call for this confirmation: creates the row in `requested` or replaces the one
     * from another confirmation. `false` if there is already a row for this same confirmation (no call).
     */
    async markRequested(
      dilemmaId: number,
      factsConfirmedAt: number,
      language: ExplanationLanguageCode,
      engineVersion: string,
    ): Promise<boolean> {
      const result = await db.run(
        `INSERT INTO evaluation_explanation (
           dilemma_id, facts_confirmed_at, language, engine_version, state, explanations_json, updated_at
         ) VALUES (?, ?, ?, ?, 'requested', NULL, ?)
         ON CONFLICT (dilemma_id) DO UPDATE SET
           facts_confirmed_at = excluded.facts_confirmed_at,
           language = excluded.language,
           engine_version = excluded.engine_version,
           state = 'requested',
           explanations_json = NULL,
           updated_at = excluded.updated_at
         WHERE evaluation_explanation.facts_confirmed_at <> excluded.facts_confirmed_at`,
        [dilemmaId, factsConfirmedAt, language, engineVersion, clock.now().getTime()],
      );
      return result.changes === 1;
    },
    async markReady(dilemmaId: number, factsConfirmedAt: number, explanationsJson: string): Promise<void> {
      await db.run(
        `UPDATE evaluation_explanation SET state = 'ready', explanations_json = ?, updated_at = ?
         WHERE dilemma_id = ? AND facts_confirmed_at = ? AND state = 'requested'`,
        [explanationsJson, clock.now().getTime(), dilemmaId, factsConfirmedAt],
      );
    },
    async markFailed(dilemmaId: number, factsConfirmedAt: number): Promise<void> {
      await db.run(
        `UPDATE evaluation_explanation SET state = 'failed', updated_at = ?
         WHERE dilemma_id = ? AND facts_confirmed_at = ? AND state = 'requested'`,
        [clock.now().getTime(), dilemmaId, factsConfirmedAt],
      );
    },
    /** Releases the reservation (error without an LLM call): it can be retried. */
    async clear(dilemmaId: number, factsConfirmedAt: number): Promise<void> {
      await db.run(
        `DELETE FROM evaluation_explanation
         WHERE dilemma_id = ? AND facts_confirmed_at = ? AND state = 'requested'`,
        [dilemmaId, factsConfirmedAt],
      );
    },
  };
}

export type ExplanationRepository = ReturnType<typeof createExplanationRepository>;
