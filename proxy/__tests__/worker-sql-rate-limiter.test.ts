// llm-proxy-deployment, scenarios 3 and 4: one store shared by every instance, without raw identifiers.
import { createFakeObjectStorage, type FakeObjectStorage } from '../testing/fakeObjectStorage';
import { createKeyHasher, MIN_HMAC_KEY_LENGTH } from '../worker/keyHash';
import {
  createRateLimitTable,
  createSqlRateLimiter,
  lastWindowEnd,
  purgeExpired,
  type SqlRateLimiterOptions,
} from '../worker/sqlRateLimiter';

const WINDOW = 60_000;
const TOKEN = 'install_token_ABCDEFGHIJKLMNOP_0123';
const IP = '198.51.100.23';

describe('SQL rate limiter', () => {
  let storage: FakeObjectStorage;
  let clock: number;
  let opened: number[];

  const limiter = (overrides: Partial<SqlRateLimiterOptions> = {}) =>
    createSqlRateLimiter({
      sql: storage.sql,
      scope: 'extraction:token',
      hashKey: createKeyHasher('s'.repeat(32))!,
      limit: 3,
      windowMs: WINDOW,
      now: () => clock,
      onWindowOpened: (end) => opened.push(end),
      ...overrides,
    });

  beforeEach(() => {
    storage = createFakeObjectStorage();
    createRateLimitTable(storage.sql);
    clock = 5_000_000;
    opened = [];
  });

  it('two instances over one store share the limit, until the window ends', () => {
    const first = limiter();
    const second = limiter();
    expect(first.hit('a').allowed).toBe(true);
    expect(second.hit('a').allowed).toBe(true);
    expect(first.hit('a').allowed).toBe(true);
    clock += 10_000;
    expect(second.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 50 });
    expect(first.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 50 });
    clock += 50_000;
    expect(second.hit('a').allowed).toBe(true);
  });

  it('scopes count separately and the same key has a different hash in each', () => {
    const extraction = limiter({ limit: 1 });
    const explanation = limiter({ limit: 1, scope: 'explanation:token' });
    expect(extraction.hit('a').allowed).toBe(true);
    expect(explanation.hit('a').allowed).toBe(true);
    expect(extraction.hit('a').allowed).toBe(false);
    const hashes = storage.sql.exec('SELECT key_hash FROM rate_limit').toArray().map((row) => row.key_hash);
    expect(new Set(hashes).size).toBe(2);
  });

  it('stores only scope, HMAC, window start and count: never the token or the IP', () => {
    const limited = limiter({ limit: 1 });
    for (const key of [`t:${TOKEN}`, `i:${IP}`, `t:${TOKEN}`]) limited.hit(key);
    const rows = storage.sql.exec('SELECT * FROM rate_limit').toArray();
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['count', 'key_hash', 'scope', 'window_start']);
      expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(storage.dump()).not.toContain(TOKEN);
    expect(storage.dump()).not.toContain(IP);
  });

  it('a hit purges the expired rows of every scope', () => {
    limiter({ scope: 'explanation:token' }).hit('old');
    clock += WINDOW;
    limiter().hit('new');
    expect(storage.sql.exec('SELECT scope FROM rate_limit').toArray()).toEqual([{ scope: 'extraction:token' }]);
  });

  it('announces the end of a window only when it opens one', () => {
    const limited = limiter({ limit: 1 });
    limited.hit('a');
    limited.hit('a');
    expect(opened).toEqual([clock + WINDOW]);
  });

  it('purgeExpired keeps the live rows and lastWindowEnd tells when the newest one ends', () => {
    expect(lastWindowEnd(storage.sql, WINDOW)).toBeNull();
    limiter().hit('a');
    clock += 1000;
    limiter().hit('b');
    expect(lastWindowEnd(storage.sql, WINDOW)).toBe(clock + WINDOW);
    purgeExpired(storage.sql, WINDOW, clock + WINDOW - 1);
    expect(storage.rowCount()).toBe(1);
    purgeExpired(storage.sql, WINDOW, clock + WINDOW);
    expect(storage.rowCount()).toBe(0);
  });
});

describe('key hasher', () => {
  it.each([undefined, null, 42, '', '   ', 'x'.repeat(MIN_HMAC_KEY_LENGTH - 1), ` ${'x'.repeat(31)} `])(
    'secret %p: no hasher (fail closed)',
    (secret) => expect(createKeyHasher(secret)).toBeUndefined(),
  );

  it('depends on the secret, the scope and the key, and is stable', () => {
    const hash = createKeyHasher('a'.repeat(32))!;
    expect(hash('s', 'k')).toBe(hash('s', 'k'));
    expect(hash('s', 'k')).toBe(createKeyHasher(` ${'a'.repeat(32)}\n`)!('s', 'k'));
    const others = [hash('s', 'other'), hash('other', 'k'), createKeyHasher('b'.repeat(32))!('s', 'k')];
    expect(others).not.toContain(hash('s', 'k'));
  });
});
