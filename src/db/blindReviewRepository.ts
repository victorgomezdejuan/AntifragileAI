import type { Clock } from '@/lib/clock';

import type { BlindReviewRecord, BlindReviewRecording, Fulfillment, NewBlindReview } from './records';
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
 * Revisión a Ciegas de una Decisión. Se crea programada (`scheduledFor`, calculado por el llamante
 * con `Clock`); el Resultado Real se registra una sola vez con `record` (`blind-review-record`, solo
 * desde `recordBlindReview`) y se revela una sola vez con `markRevealed` (`blind-review-reveal`, solo
 * desde `revealBlindReview`). No hay funciones de edición: los triggers
 * `blind_review_outcome_immutable` y `blind_review_revealed_immutable` abortan todo cambio.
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
    /**
     * Registra el Resultado Real (D6 de `blind-review-record`). Guardas en el `WHERE` del propio
     * `UPDATE`: sin registrar, Revisión vencida (`scheduled_for <= now`) y Decisión
     * `active`/`pending_review`/`reverted`. Devuelve `false` si no escribió ninguna fila (el llamante
     * relee para saber por qué). Solo lo llama `recordBlindReview` dentro de su transacción.
     */
    async record(decisionId: number, input: BlindReviewRecording, now: number): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE blind_review
         SET recorded_at = ?, actual_outcome = ?, fulfillment = ?, unforeseen_shocks_json = ?
         WHERE decision_id = ? AND recorded_at IS NULL AND scheduled_for <= ?
           AND EXISTS (
             SELECT 1 FROM decision d
             WHERE d.id = blind_review.decision_id AND d.status IN ('active', 'pending_review', 'reverted')
           )`,
        [
          input.recordedAt,
          input.actualOutcome,
          input.fulfillment,
          JSON.stringify(input.unforeseenShocks),
          decisionId,
          now,
        ],
      );
      return changes > 0;
    },
    /**
     * Revela la Revisión (D1 de `blind-review-reveal`). Guardas en el `WHERE` del propio `UPDATE`:
     * registrada (`recorded_at IS NOT NULL`), sin revelar (`revealed_at IS NULL`) y Decisión
     * `reviewed`/`reverted`. Solo escribe `revealed_at` (nunca `decision.status`). Devuelve `false`
     * si no escribió ninguna fila (el llamante relee). Solo lo llama `revealBlindReview`.
     */
    async markRevealed(decisionId: number, now: number): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE blind_review
         SET revealed_at = ?
         WHERE decision_id = ? AND recorded_at IS NOT NULL AND revealed_at IS NULL
           AND EXISTS (
             SELECT 1 FROM decision d
             WHERE d.id = blind_review.decision_id AND d.status IN ('reviewed', 'reverted')
           )`,
        [now, decisionId],
      );
      return changes > 0;
    },
    /**
     * Muestras de Calibración (`overconfidence-index`, D2), de solo lectura: Confianza Inicial y
     * Cumplimiento de cada Revisión **revelada** (`revealed_at IS NOT NULL`), sin filtrar por el
     * estado de la Decisión (cuentan las Revertidas). Nada de texto, ids ni fechas. Borrar una
     * Decisión la excluye por la cascada. Es la única lectura del Índice de Sobreconfianza.
     */
    async listRevealedCalibrationSamples(): Promise<{ initialConfidence: number; fulfillment: Fulfillment }[]> {
      const rows = await db.getAll<{ initial_confidence: number; fulfillment: Fulfillment }>(
        `SELECT d.initial_confidence AS initial_confidence, b.fulfillment AS fulfillment
         FROM blind_review b JOIN decision d ON d.id = b.decision_id
         WHERE b.revealed_at IS NOT NULL AND b.recorded_at IS NOT NULL AND b.fulfillment IS NOT NULL
         ORDER BY b.decision_id`,
      );
      return rows.map((row) => ({ initialConfidence: row.initial_confidence, fulfillment: row.fulfillment }));
    },
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM blind_review WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type BlindReviewRepository = ReturnType<typeof createBlindReviewRepository>;
