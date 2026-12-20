import type { Clock } from '@/lib/clock';

import type {
  ActualLoss,
  BlindReviewRecord,
  BlindReviewRecording,
  Fulfillment,
  NewBlindReview,
  ReversibilityClass,
} from './records';
import type { SqlDatabase } from './types';

interface BlindReviewRow {
  id: number;
  decision_id: number;
  scheduled_for: number;
  recorded_at: number | null;
  actual_outcome: string | null;
  fulfillment: Fulfillment | null;
  unforeseen_shocks_json: string | null;
  actual_loss: ActualLoss | null;
  unexpected_gain: number | null;
  revealed_at: number | null;
}

/** One revealed Review as Calibration reads it (`calibration-by-exposure`, D1). */
export interface CalibrationSampleRow {
  initialConfidence: number;
  fulfillment: Fulfillment;
  reversibilityClass: ReversibilityClass;
  chosenOptionId: number;
  /** Parsed `decision.sealed_facts_json`; `null` if it is not valid JSON. */
  sealedFacts: unknown;
  actualLoss: ActualLoss | null;
  unexpectedGain: boolean | null;
}

/** Parses JSON without throwing (there is no `json_valid` CHECK on the sealed columns). */
const safeParseJson = (text: string | null): unknown => {
  if (text == null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

const toRecord = (row: BlindReviewRow): BlindReviewRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  scheduledFor: row.scheduled_for,
  recordedAt: row.recorded_at,
  actualOutcome: row.actual_outcome,
  fulfillment: row.fulfillment,
  unforeseenShocks: row.unforeseen_shocks_json == null ? null : JSON.parse(row.unforeseen_shocks_json),
  actualLoss: row.actual_loss ?? null,
  unexpectedGain: row.unexpected_gain == null ? null : row.unexpected_gain === 1,
  revealedAt: row.revealed_at,
});

/**
 * Blind Review of a Decision. It is created scheduled (`scheduledFor`, computed by the caller
 * with `Clock`); the Actual Outcome is recorded only once with `record` (`blind-review-record`, only
 * from `recordBlindReview`) and revealed only once with `markRevealed` (`blind-review-reveal`, only
 * from `revealBlindReview`). There are no edit functions: the triggers
 * `blind_review_outcome_immutable` and `blind_review_revealed_immutable` abort any change.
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
     * Records the Actual Outcome (D6 of `blind-review-record`). Guards in the `WHERE` of the
     * `UPDATE` itself: not yet recorded, Review due (`scheduled_for <= now`) and Decision
     * `active`/`pending_review`/`reverted`. Returns `false` if it wrote no row (the caller
     * re-reads to find out why). Only `recordBlindReview` calls it, inside its transaction. The
     * Actual Loss and the unexpected benefit (`review-exposure-outcome`) go in this same `UPDATE`.
     */
    async record(decisionId: number, input: BlindReviewRecording, now: number): Promise<boolean> {
      const { changes } = await db.run(
        `UPDATE blind_review
         SET recorded_at = ?, actual_outcome = ?, fulfillment = ?, unforeseen_shocks_json = ?,
           actual_loss = ?, unexpected_gain = ?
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
          input.actualLoss,
          input.unexpectedGain ? 1 : 0,
          decisionId,
          now,
        ],
      );
      return changes > 0;
    },
    /**
     * Reveals the Review (D1 of `blind-review-reveal`). Guards in the `WHERE` of the `UPDATE` itself:
     * recorded (`recorded_at IS NOT NULL`), not revealed (`revealed_at IS NULL`) and Decision
     * `reviewed`/`reverted`. It only writes `revealed_at` (never `decision.status`). Returns `false`
     * if it wrote no row (the caller re-reads). Only `revealBlindReview` calls it.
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
     * Calibration samples (`overconfidence-index`, D2; widened by `calibration-by-exposure`, D1),
     * read-only, of each **revealed** Review (`revealed_at IS NOT NULL`), without filtering by the
     * Decision's status (Reverted ones count): Initial Confidence, Fulfillment, the Decision's class,
     * the chosen Option id, the sealed Facts (only so that `loadCalibration` can reduce them to the
     * L_max size; malformed JSON → `null`, never throws), the Actual Loss and the unexpected benefit
     * (`null` for Reviews recorded before v11). No other text, no Review ids or dates. Deleting a
     * Decision excludes it through the cascade. It is the only read for Calibration.
     */
    async listRevealedCalibrationSamples(): Promise<CalibrationSampleRow[]> {
      const rows = await db.getAll<{
        initial_confidence: number;
        fulfillment: Fulfillment;
        reversibility_class: ReversibilityClass;
        chosen_option_id: number;
        sealed_facts_json: string;
        actual_loss: ActualLoss | null;
        unexpected_gain: number | null;
      }>(
        `SELECT d.initial_confidence AS initial_confidence, b.fulfillment AS fulfillment,
           d.reversibility_class AS reversibility_class, d.chosen_option_id AS chosen_option_id,
           d.sealed_facts_json AS sealed_facts_json, b.actual_loss AS actual_loss,
           b.unexpected_gain AS unexpected_gain
         FROM blind_review b JOIN decision d ON d.id = b.decision_id
         WHERE b.revealed_at IS NOT NULL AND b.recorded_at IS NOT NULL AND b.fulfillment IS NOT NULL
         ORDER BY b.decision_id`,
      );
      return rows.map((row) => ({
        initialConfidence: row.initial_confidence,
        fulfillment: row.fulfillment,
        reversibilityClass: row.reversibility_class,
        chosenOptionId: row.chosen_option_id,
        sealedFacts: safeParseJson(row.sealed_facts_json),
        actualLoss: row.actual_loss ?? null,
        unexpectedGain: row.unexpected_gain == null ? null : row.unexpected_gain === 1,
      }));
    },
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM blind_review WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type BlindReviewRepository = ReturnType<typeof createBlindReviewRepository>;
