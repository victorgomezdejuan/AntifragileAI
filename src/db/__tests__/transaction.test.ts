// commit-canica-decision (D9): `withTransaction` serializa las transacciones de una conexión.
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
  it('dos transacciones concurrentes sobre la misma conexión terminan las dos, en orden', async () => {
    const order: string[] = [];
    const first = withTransaction(db, async () => {
      order.push('first:start');
      // Cede el turno: sin cola, la segunda haría `BEGIN` dentro de esta transacción.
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

  it('un fallo hace ROLLBACK, se relanza y no bloquea la cola', async () => {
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
    // La conexión queda fuera de transacción: otra transacción funciona.
    await expect(withTransaction(db, async () => 'again')).resolves.toBe('again');
  });

  it('las colas son por conexión: otra conexión no espera', async () => {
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
