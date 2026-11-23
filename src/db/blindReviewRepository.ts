import type { Clock } from '@/lib/clock';

import type { BlindReviewRecord, Fulfillment, NewBlindReview } from './records';
import type { SqlDatabase } from './types';

interface BlindReviewRow {
  id: number;
  decision_id: number;
  scheduled_for: number;
  recorded_at: number | null;
  actual_outcome: string | null;
  fulfillment: Fulfillment | null;
  unforeseen_shocks_json: string | null;
  revealed_at: number | null;
}

const toRecord = (row: BlindReviewRow): BlindReviewRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  scheduledFor: row.scheduled_for,
  recordedAt: row.recorded_at,
  actualOutcome: row.actual_outcome,
  fulfillment: row.fulfillment,
  unforeseenShocks: row.unforeseen_shocks_json == null ? null : JSON.parse(row.unforeseen_shocks_json),
  revealedAt: row.revealed_at,
});

/**
 * Revisión a Ciegas de una Decisión. Solo se crea programada (`scheduledFor`, calculado por el
 * llamante con `Clock`); registrar el Resultado Real y revelar los añadirán `blind-review-record`
 * y `blind-review-reveal`. No hay funciones de edición. `_clock` mantiene la firma común de los
 * repositorios (hoy no se escribe ninguna fecha "ahora" en esta tabla al crear).
 */
export function createBlindReviewRepository(db: SqlDatabase, _clock: Clock) {
  const getById = async (id: number): Promise<BlindReviewRecord | null> => {
    const row = await db.getFirst<BlindReviewRow>('SELECT * FROM blind_review WHERE id = ?', [id]);
    return row ? toRecord(row) : null;
  };

  return {
    async create(input: NewBlindReview): Promise<BlindReviewRecord> {
      const { lastInsertRowId } = await db.run(
        'INSERT INTO blind_review (decision_id, scheduled_for) VALUES (?, ?)',
        [input.decisionId, input.scheduledFor],
      );
      return (await getById(lastInsertRowId))!;
    },
    getById,
    async getByDecision(decisionId: number): Promise<BlindReviewRecord | null> {
      const row = await db.getFirst<BlindReviewRow>('SELECT * FROM blind_review WHERE decision_id = ?', [
        decisionId,
      ]);
      return row ? toRecord(row) : null;
    },
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM blind_review WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type BlindReviewRepository = ReturnType<typeof createBlindReviewRepository>;
