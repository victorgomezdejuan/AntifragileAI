import { createFixedWindowRateLimiter, type FixedWindowOptions, type RateLimiter } from '../rateLimiter';
import { createFakeObjectStorage } from '../testing/fakeObjectStorage';
import { createKeyHasher } from '../worker/keyHash';
import { createRateLimitTable, createSqlRateLimiter } from '../worker/sqlRateLimiter';

const createSqlVersion = (options: FixedWindowOptions): RateLimiter => {
  const { sql } = createFakeObjectStorage();
  createRateLimitTable(sql);
  return createSqlRateLimiter({
    ...options,
    sql,
    scope: 'test',
    hashKey: createKeyHasher('k'.repeat(32))!,
    onWindowOpened: () => undefined,
  });
};

// The same cases on both versions: the shared store must not change the semantics.
describe.each([
  ['createFixedWindowRateLimiter', createFixedWindowRateLimiter],
  ['createSqlRateLimiter', createSqlVersion],
])('%s', (_name, create) => {
  it('allows up to the limit per key and then returns Retry-After until the end of the window', () => {
    let now = 1_000_000;
    const limiter = create({ limit: 2, windowMs: 60_000, now: () => now });
    expect(limiter.hit('a')).toEqual({ allowed: true });
    expect(limiter.hit('a')).toEqual({ allowed: true });
    expect(limiter.hit('b')).toEqual({ allowed: true });
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 60 });
    now += 59_500;
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 1 });
    now += 500;
    expect(limiter.hit('a')).toEqual({ allowed: true });
  });

  it('the window is fixed: later hits do not extend it, and the count restarts after it', () => {
    let now = 0;
    const limiter = create({ limit: 2, windowMs: 1000, now: () => now });
    limiter.hit('a');
    now = 900;
    limiter.hit('a');
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 1 });
    now = 1000;
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(false);
  });

  it('does not use the system clock: everything depends on now()', () => {
    const now = jest.fn(() => 0);
    const limiter = create({ limit: 1, windowMs: 10, now });
    limiter.hit('x');
    expect(now).toHaveBeenCalled();
  });
});
