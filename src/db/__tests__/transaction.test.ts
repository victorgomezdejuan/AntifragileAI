// commit-canica-decision (D9): `withTransaction` serializes a connection's transactions.
import { withTransaction } from '../transaction';
import { migratedDatabase } from '../testing/fixtures';
import type { SqlDatabase } from '../types';

let db: SqlDatabase;

beforeEach(async () => {
  ({ db } = await migratedDatabase());
});

afterEach(async () => {
  await db.close();
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('withTransaction', () => {
  it('two concurrent transactions on the same connection both finish, in order', async () => {
    const order: string[] = [];
    const first = withTransaction(db, async () => {
      order.push('first:start');
      // Yields: without the queue, the second one would `BEGIN` inside this transaction.
      await tick();
      await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('a', 'es', 'draft', 1, 1)");
      await tick();
      order.push('first:end');
      return 1;
    });
    const second = withTransaction(db, async () => {
      order.push('second:start');
      await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('b', 'es', 'draft', 2, 2)");
      order.push('second:end');
      return 2;
    });

    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
    expect(await db.getAll('SELECT text FROM dilemma ORDER BY id')).toEqual([{ text: 'a' }, { text: 'b' }]);
  });

  it('a failure rolls back, is rethrown and does not block the queue', async () => {
    const failing = withTransaction(db, async () => {
      await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('x', 'es', 'draft', 1, 1)");
      await tick();
      throw new Error('boom');
    });
    const next = withTransaction(db, async () => {
      await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('y', 'es', 'draft', 2, 2)");
      return 'ok';
    });

    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
    expect(await db.getAll('SELECT text FROM dilemma ORDER BY id')).toEqual([{ text: 'y' }]);
    // The connection is left outside any transaction: another transaction works.
    await expect(withTransaction(db, async () => 'again')).resolves.toBe('again');
  });

  it('queues are per connection: another connection does not wait', async () => {
    const other = (await migratedDatabase()).db;
    try {
      let release: () => void = () => undefined;
      const blocker = new Promise<void>((resolve) => {
        release = resolve;
      });
      const slow = withTransaction(db, () => blocker);
      await expect(withTransaction(other, async () => 'other')).resolves.toBe('other');
      release();
      await slow;
    } finally {
      await other.close();
    }
  });
});
