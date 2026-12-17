import type { Clock } from '@/lib/clock';

import type { NewReevaluation, ReevaluationAction, ReevaluationRecord } from './records';
import type { SqlDatabase } from './types';

interface ReevaluationRow {
  id: number;
  decision_id: number;
  action: ReevaluationAction;
  justification: string | null;
  dilemma_id: number | null;
  created_at: number;
}

const toRecord = (row: ReevaluationRow): ReevaluationRecord => ({
  id: row.id,
  decisionId: row.decision_id,
  action: row.action,
  justification: row.justification,
  dilemmaId: row.dilemma_id,
  createdAt: row.created_at,
});

/**
 * Log of Reevaluations (`stale-reevaluation`, D1/D6; table `reevaluation`, v5). Append-only
 * (trigger `reevaluation_append_only`): there are no edit functions. Only
 * `maintainDecision`/`revertDecision`/`reopenDecision` (`src/tracking/reevaluation.ts`) write, inside
 * their transaction. `_clock` keeps the common signature: the caller sets the instant.
 */
export function createReevaluationRepository(db: SqlDatabase, _clock: Clock) {
  return {
    /**
     * Inserts a Reevaluation only if the Decision is still Stale and in progress (D2): `active`/
     * `pending_review`, with no Actual Outcome and some Broken Key Assumption, all in the
     * `INSERT … SELECT … WHERE` itself. Returns whether it wrote. A `reopen` requires `dilemmaId` (the CHECK
     * does not enforce it because deleting a discarded linked Dilemma nulls it later).
     */
    async insert(input: NewReevaluation): Promise<boolean> {
      if (input.action === 'reopen' && input.dilemmaId === null) {
        throw new Error('reevaluation_reopen_requires_dilemma');
      }
      const { changes } = await db.run(
        `INSERT INTO reevaluation (decision_id, action, justification, dilemma_id, created_at)
         SELECT ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM decision d WHERE d.id = ? AND d.status IN ('active', 'pending_review'))
           AND NOT EXISTS (SELECT 1 FROM blind_review r WHERE r.decision_id = ? AND r.recorded_at IS NOT NULL)
           AND EXISTS (
             SELECT 1 FROM assumption a WHERE a.decision_id = ? AND a.weight = 'key' AND a.state = 'broken'
           )`,
        [
          input.decisionId,
          input.action,
          input.justification,
          input.dilemmaId,
          input.createdAt,
          input.decisionId,
          input.decisionId,
          input.decisionId,
        ],
      );
      return changes === 1;
    },
    /** Last recorded non-terminal action (`maintain`/`reopen`), or `null` if there was none. */
    async lastAction(decisionId: number): Promise<'maintain' | 'reopen' | null> {
      const row = await db.getFirst<{ action: 'maintain' | 'reopen' }>(
        `SELECT action FROM reevaluation WHERE decision_id = ? AND action IN ('maintain', 'reopen')
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [decisionId],
      );
      return row?.action ?? null;
    },
    /**
     * D4 of `decision-history`: whether the Decision was reverted (a `revert` row exists). Archiving
     * overwrites `status = 'reverted'`, so the mark is derived from the log. Read-only; never selects
     * the justification.
     */
    async hasRevert(decisionId: number): Promise<boolean> {
      const row = await db.getFirst<{ found: number }>(
        "SELECT 1 AS found FROM reevaluation WHERE decision_id = ? AND action = 'revert' LIMIT 1",
        [decisionId],
      );
      return row !== null;
    },
    /** The Decision's Reevaluations in chronological order. */
    async listByDecision(decisionId: number): Promise<ReevaluationRecord[]> {
      const rows = await db.getAll<ReevaluationRow>(
        'SELECT * FROM reevaluation WHERE decision_id = ? ORDER BY created_at, id',
        [decisionId],
      );
      return rows.map(toRecord);
    },
  };
}

export type ReevaluationRepository = ReturnType<typeof createReevaluationRepository>;
