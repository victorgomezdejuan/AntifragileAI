import type { Clock } from '@/lib/clock';

import type { Attribution, NewProcessReflection, ProcessReflectionRecord } from './records';
import type { SqlDatabase } from './types';

interface ProcessReflectionRow {
  decision_id: number;
  alternatives: string | null;
  attribution: Attribution | null;
  next_time: string | null;
  created_at: number;
}

const toRecord = (row: ProcessReflectionRow): ProcessReflectionRecord => ({
  decisionId: row.decision_id,
  alternatives: row.alternatives,
  attribution: row.attribution,
  nextTime: row.next_time,
  createdAt: row.created_at,
});

/**
 * Process Reflections (`review-process-reflection`, D1/D4; table `process_reflection`, v12). Only
 * `saveProcessReflection` writes (`insert`), once per Decision and only after the Blind Review
 * reveal; there are no update or delete functions (the triggers `process_reflection_after_reveal`
 * and `process_reflection_immutable` back it up; rows go away only by cascade with their Decision
 * or with the database file). Never read by any metric.
 */
export function createProcessReflectionRepository(db: SqlDatabase, _clock: Clock) {
  return {
    /**
     * Guarded insert (D4): writes only if the Decision has no reflection yet and its Blind Review is
     * revealed with the Decision `reviewed`/`reverted`. Returns `false` if it wrote no row (the
     * caller re-reads to find out why). `now` comes from the Clock.
     */
    async insert(decisionId: number, input: NewProcessReflection, now: number): Promise<boolean> {
      const { changes } = await db.run(
        `INSERT INTO process_reflection (decision_id, alternatives, attribution, next_time, created_at)
         SELECT ?, ?, ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM process_reflection WHERE decision_id = ?)
           AND EXISTS (
             SELECT 1 FROM blind_review b JOIN decision d ON d.id = b.decision_id
             WHERE b.decision_id = ? AND b.revealed_at IS NOT NULL AND d.status IN ('reviewed', 'reverted')
           )`,
        [decisionId, input.alternatives, input.attribution, input.nextTime, now, decisionId, decisionId],
      );
      return changes > 0;
    },

    async getByDecision(decisionId: number): Promise<ProcessReflectionRecord | null> {
      const row = await db.getFirst<ProcessReflectionRow>('SELECT * FROM process_reflection WHERE decision_id = ?', [
        decisionId,
      ]);
      return row ? toRecord(row) : null;
    },
  };
}

export type ProcessReflectionRepository = ReturnType<typeof createProcessReflectionRepository>;
