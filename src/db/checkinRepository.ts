import type { Clock } from '@/lib/clock';

import type { CheckinRecord, NewCheckin } from './records';
import type { SqlDatabase } from './types';

interface CheckinRow {
  id: number;
  decision_id: number;
  completed_at: number;
  changed_count: number;
}

const toRecord = (row: CheckinRow): CheckinRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  completedAt: row.completed_at,
  changedCount: row.changed_count,
});

/**
 * Log of completed Check-ins (`checkin-reminders`, D1; table `checkin`, v4). Append-only
 * (trigger `checkin_append_only`): there are no edit functions. Only `saveCheckin` /
 * `recordUnchangedCheckin` (`src/tracking/checkin.ts`) write, inside their transaction. `_clock` keeps
 * the common signature: the caller sets the instant so it is shared with `assumption_change`.
 */
export function createCheckinRepository(db: SqlDatabase, _clock: Clock) {
  return {
    /**
     * Inserts a Check-in only if the Decision is in progress (`active`/`pending_review`) with no
     * Actual Outcome recorded (guard in the `INSERT … SELECT … WHERE` itself). Returns whether it wrote.
     */
    async insert(input: NewCheckin): Promise<boolean> {
      const { changes } = await db.run(
        `INSERT INTO checkin (decision_id, completed_at, changed_count)
         SELECT ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active', 'pending_review'))
           AND NOT EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = ? AND r.recorded_at IS NOT NULL)`,
        [input.decisionId, input.completedAt, input.changedCount, input.decisionId, input.decisionId],
      );
      return changes === 1;
    },
    /** Instant of the Decision's last Check-in, or `null` if there was none. */
    async lastCompletedAt(decisionId: number): Promise<number | null> {
      const row = await db.getFirst<{ last: number | null }>(
        'SELECT MAX(completed_at) AS last FROM checkin WHERE decision_id = ?',
        [decisionId],
      );
      return row?.last ?? null;
    },
    /** The Decision's Check-ins in chronological order. */
    async listByDecision(decisionId: number): Promise<CheckinRecord[]> {
      const rows = await db.getAll<CheckinRow>(
        'SELECT * FROM checkin WHERE decision_id = ? ORDER BY completed_at, id',
        [decisionId],
      );
      return rows.map(toRecord);
    },
  };
}

export type CheckinRepository = ReturnType<typeof createCheckinRepository>;
