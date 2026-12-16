/**
 * Discarding and deleting Dilemmas (no React). State machine: `draft`/`evaluated` -> `discarded`
 * (terminal); only a `discarded` one can be deleted (hard delete cascading to Options and Facts).
 * A `committed` one is never discarded or deleted this way. Errors carry only a code and an id.
 */
import { createDilemmaRepository } from '@/db';
import type { SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { DilemmaNotDeletableError, DilemmaNotDiscardableError } from './errors';

export interface DiscardedSummary {
  id: number;
  text: string;
  updatedAt: number;
}

// Reads do not use the clock; the repository requires one in its constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/** Moves a `draft` or `evaluated` Dilemma to `discarded`; otherwise throws `DilemmaNotDiscardableError`. */
export async function discardDilemma(db: SqlDatabase, clock: Clock, id: number): Promise<void> {
  const discarded = await createDilemmaRepository(db, clock).discard(id);
  if (!discarded) throw new DilemmaNotDiscardableError(id);
}

/** Deletes a `discarded` Dilemma with its Options and Facts; otherwise throws `DilemmaNotDeletableError`. */
export async function deleteDiscardedDilemma(db: SqlDatabase, clock: Clock, id: number): Promise<void> {
  const deleted = await createDilemmaRepository(db, clock).deleteDiscarded(id);
  if (!deleted) throw new DilemmaNotDeletableError(id);
}

/** Discarded Dilemmas, from most recently discarded to oldest. */
export async function listDiscarded(db: SqlDatabase): Promise<DiscardedSummary[]> {
  const discarded = await createDilemmaRepository(db, READ_ONLY_CLOCK).listByStatus('discarded');
  return discarded.map((dilemma) => ({ id: dilemma.id, text: dilemma.text, updatedAt: dilemma.updatedAt }));
}
