import { createFixedWindowRateLimiter } from '../rateLimiter';

describe('createFixedWindowRateLimiter', () => {
  it('allows up to the limit per key and then returns Retry-After until the end of the window', () => {
    let now = 1_000_000;
    const limiter = createFixedWindowRateLimiter({ limit: 2, windowMs: 60_000, now: () => now });
    expect(limiter.hit('a')).toEqual({ allowed: true });
    expect(limiter.hit('a')).toEqual({ allowed: true });
    expect(limiter.hit('b')).toEqual({ allowed: true });
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 60 });
    now += 59_500;
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 1 });
    now += 500;
    expect(limiter.hit('a')).toEqual({ allowed: true });
  });

  it('does not use the system clock: everything depends on now()', () => {
    const now = jest.fn(() => 0);
    const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 10, now });
    limiter.hit('x');
    expect(now).toHaveBeenCalled();
  });
});
