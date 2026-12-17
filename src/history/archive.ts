/**
 * Archiving a finished Decision (`decision-history`, D3/D9). The only caller of
 * `decisionRepository.markArchived` (guarded transition `reviewed | reverted` → `archived` with the
 * Blind Review revealed, in the `WHERE` itself). Archived is terminal. No crisis gate (no new text),
 * no reminder sync (a revealed Decision has no reminders) and no beta event. Errors carry only a
 * code and an id.
 */
import { createDecisionRepository, withTransaction, type SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { HistoryError } from './errors';

/**
 * D9: non-safe-integer id → `not_found`; in **one** transaction: missing Decision → `not_found`;
 * guarded `markArchived` → `{ archived: true }`; if it did not write, already `archived` →
 * `{ archived: false }` (idempotent, no write), otherwise `not_archivable`.
 */
export async function archiveDecision(db: SqlDatabase, clock: Clock, decisionId: number): Promise<{ archived: boolean }> {
  if (!Number.isSafeInteger(decisionId)) throw new HistoryError('not_found', decisionId);
  const decisions = createDecisionRepository(db, clock);
  return withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new HistoryError('not_found', decisionId);
    if (await decisions.markArchived(decisionId)) return { archived: true };
    if (decision.status === 'archived') return { archived: false };
    throw new HistoryError('not_archivable', decisionId);
  });
}
