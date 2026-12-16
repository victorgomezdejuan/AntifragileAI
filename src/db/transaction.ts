import type { SqlDatabase } from './types';

// Per-connection queue (D9 of `commit-canica-decision`): the last enqueued transaction. SQLite does
// not allow two concurrent `BEGIN`s on the same connection; the queue serializes them.
const queues = new WeakMap<SqlDatabase, Promise<unknown>>();

// Multi-line signatures: the UI-literal guard works per line and mistakes `>(...)<` for JSX.

/**
 * Runs `fn` inside a transaction: COMMIT if it finishes, ROLLBACK and rethrow if it fails.
 * Transactions on the same connection are serialized (per-connection queue): one starts when
 * the previous one has finished, successfully or with an error (a failure does not block the queue).
 * **They do not nest**: calling `withTransaction` inside `fn` on the same connection would wait for
 * the outer transaction, which in turn waits for `fn` (deadlock).
 */
export function withTransaction<T>(
  db: SqlDatabase,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = queues.get(db) ?? Promise.resolve();
  const run = previous.then(() => runTransaction(db, fn));
  // The queue stores a promise that never rejects so the next one always runs.
  queues.set(
    db,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

async function runTransaction<T>(
  db: SqlDatabase,
  fn: () => Promise<T>,
): Promise<T> {
  await db.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    await db.exec('COMMIT');
    return result;
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
}
