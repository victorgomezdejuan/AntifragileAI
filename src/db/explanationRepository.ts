import type { Clock } from '@/lib/clock';

import type { SqlDatabase } from './types';

export type ExplanationState = 'requested' | 'ready' | 'failed';
export type ExplanationLanguageCode = 'es' | 'en';

/** Fila de `evaluation_explanation` (v3, `llm-explanations`). */
export interface EvaluationExplanationRecord {
  dilemmaId: number;
  factsConfirmedAt: number;
  language: ExplanationLanguageCode;
  engineVersion: string;
  state: ExplanationState;
  /** JSON guardado solo en `ready` (huecos pedidos + explicaciones validadas). */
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
 * Caché de explicaciones LLM por Dilema (`evaluation_explanation`). Una fila por Dilema, ligada a
 * una confirmación de Hechos (`facts_confirmed_at`); se borra en cascada con el Dilema y la borra
 * entera `wipeDatabase`. Las transiciones `requested -> ready | failed` y el borrado para reintentar
 * llevan `facts_confirmed_at` y `state = 'requested'` en el `WHERE`: una confirmación nueva no se
 * pisa con el resultado de una llamada antigua.
 */
export function createExplanationRepository(db: SqlDatabase, clock: Clock) {
  return {
    async get(dilemmaId: number): Promise<EvaluationExplanationRecord | null> {
      const row = await db.getFirst<Row>('SELECT * FROM evaluation_explanation WHERE dilemma_id = ?', [dilemmaId]);
      return row ? toRecord(row) : null;
    },
    /**
     * Reserva la única llamada de esta confirmación: crea la fila en `requested` o reemplaza la de
     * otra confirmación. `false` si ya hay una fila para esta misma confirmación (no se llama).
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
    /** Libera la reserva (error sin llamada al LLM): se podrá reintentar. */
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
