// proxy-abuse-hardening, scenario 1 and 3: the issuance endpoint.
import type { ProxyRequest } from '../handler';
import { createFixedWindowRateLimiter } from '../rateLimiter';
import { memoryLogger, TEST_TOKEN } from '../testing/fakes';
import { createTokenHandler, type TokenHandlerDeps } from '../tokenHandler';

const REQUEST: ProxyRequest = { method: 'POST', headers: {}, body: '', clientIp: '203.0.113.7' };

function setup(overrides: Partial<TokenHandlerDeps> = {}) {
  const logger = memoryLogger();
  const now = () => 0;
  const ipLimiter = createFixedWindowRateLimiter({ limit: 2, windowMs: 60_000, now });
  const issueToken = jest.fn(() => TEST_TOKEN);
  return { logger, issueToken, handler: createTokenHandler({ issueToken, ipLimiter, now, logger, ...overrides }) };
}

describe('token handler', () => {
  it('empty POST: 200 with only the token, whatever the authorization header, and one event without it', async () => {
    const { handler, logger } = setup();
    const response = await handler({ ...REQUEST, headers: { authorization: 'Bearer nope' } });
    expect(response).toMatchObject({ status: 200, body: JSON.stringify({ token: TEST_TOKEN }) });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(logger.events).toEqual([{ event: 'token', status: 200, latencyMs: 0 }]);
  });

  it.each([
    ['another method', { method: 'GET' }, 405, 'method_not_allowed'],
    ['a body', { body: ' ' }, 413, 'payload_too_large'],
  ])('%s: rejected without issuing or using the limit', async (_name, overrides, status, error) => {
    const hit = jest.fn(() => ({ allowed: true }) as const);
    const { handler, issueToken, logger } = setup({ ipLimiter: { hit } });
    const response = await handler({ ...REQUEST, ...overrides });
    expect(response).toMatchObject({ status, body: JSON.stringify({ error }) });
    expect(response.headers.allow).toBe(status === 405 ? 'POST' : undefined);
    expect(issueToken).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
    expect(logger.events).toEqual([{ event: 'token', status, errorCode: error, latencyMs: 0 }]);
  });

  it('limits by IP; requests without one share a bucket', async () => {
    const { handler } = setup();
    for (const clientIp of ['203.0.113.7', undefined]) {
      await handler({ ...REQUEST, clientIp });
      await handler({ ...REQUEST, clientIp });
      const denied = await handler({ ...REQUEST, clientIp });
      expect(denied).toMatchObject({ status: 429, body: '{"error":"rate_limited"}' });
      expect(denied.headers['retry-after']).toBe('60');
    }
  });

  it('a limiter that throws issues nothing, and its message goes nowhere', async () => {
    const hit = () => {
      throw new Error('private detail');
    };
    const { handler, issueToken, logger } = setup({ ipLimiter: { hit } });
    const response = await handler(REQUEST);
    expect(response.status).toBe(500);
    expect(issueToken).not.toHaveBeenCalled();
    expect(JSON.stringify([response, logger.events])).not.toContain('private detail');
  });
});
