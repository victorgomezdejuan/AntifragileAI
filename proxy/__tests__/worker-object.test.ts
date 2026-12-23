// llm-proxy-deployment, scenarios 1 and 3 to 7: the object composes the handlers with the shared
// store. In every case it looks at the console and at everything stored.
import type { ProxyFetch } from '../anthropic';
import { PROXY_LOG_EVENT_KEYS } from '../logger';
import { DEFAULT_IP_LIMIT, DEFAULT_ISSUANCE_LIMIT, DEFAULT_TOKEN_LIMIT, HOUR_MS } from '../rateLimiter';
import { createFakeObjectStorage, type FakeObjectStorage } from '../testing/fakeObjectStorage';
import {
  decisionText,
  DILEMMA_TEXT_ES,
  explanationRequestJson,
  fakeFetch,
  fakeProvider,
  fixtureText,
  hangingFetch,
  issueTestToken,
  TEST_CHECK_ENV,
  TEST_SIGNING_KEY,
  TEST_TOKEN,
} from '../testing/fakes';
import { ProxyObject } from '../worker/proxyObject';
import { DAY_MS } from '../worker/sqlDailyCap';
import { TOKEN_LIFETIME_MS } from '../worker/tokenAuthority';

const IP = '198.51.100.23';
const HMAC_KEY = 'test-hmac-key-0123456789-0123456789';
const ENV = {
  ANTHROPIC_API_KEY: 'test-key',
  RATE_LIMIT_HMAC_KEY: HMAC_KEY,
  TOKEN_SIGNING_KEY: TEST_SIGNING_KEY,
  DAILY_CALL_CAP: '1000',
  LLM_PROXY: {},
};
const SECRETS = [TEST_TOKEN, IP, HMAC_KEY, TEST_SIGNING_KEY, 'test-key', 'Lavapiés', 'cafetería', 'private detail'];
const EXTRACTION = { language: 'es', text: DILEMMA_TEXT_ES };

interface Call {
  path?: string;
  method?: string;
  token?: string;
  ip?: string;
  body?: BodyInit;
}

describe('proxy object', () => {
  let storage: FakeObjectStorage;
  let clock: number;
  let consoleSpies: jest.SpyInstance[];

  beforeEach(() => {
    storage = createFakeObjectStorage();
    clock = 1_700_000_000_000;
    consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
  });

  afterEach(() => consoleSpies.forEach((spy) => spy.mockRestore()));

  const createObject = (fetchFn: ProxyFetch, env: Record<string, unknown> = ENV) =>
    new ProxyObject({ storage }, env, { fetchFn, now: () => clock });

  const send = (object: ProxyObject, call: Call = {}) => {
    const method = call.method ?? 'POST';
    return object.fetch(
      new Request(`https://llm-proxy.internal${call.path ?? '/v1/extract'}`, {
        method,
        headers: { authorization: `Bearer ${call.token ?? TEST_TOKEN}`, 'x-client-ip': call.ip ?? IP },
        body: method === 'POST' ? (call.body ?? JSON.stringify(EXTRACTION)) : undefined,
      }),
    );
  };

  const events = () => consoleSpies[0].mock.calls.map(([line]) => JSON.parse(line));

  /** `count` content-free events on the console, and no secret there, in the store or in `text`. */
  const expectPrivate = (count: number, text = '') => {
    expect(events()).toHaveLength(count);
    for (const event of events()) {
      for (const key of Object.keys(event)) expect(PROXY_LOG_EVENT_KEYS).toContain(key);
    }
    expect(consoleSpies.slice(1).every((spy) => spy.mock.calls.length === 0)).toBe(true);
    const seen = JSON.stringify(consoleSpies.map((spy) => spy.mock.calls)) + storage.dump() + text;
    for (const secret of SECRETS) expect(seen).not.toContain(secret);
  };

  it('success on both routes: the result, one event each and no raw identifier stored', async () => {
    const extraction = await send(createObject(fakeFetch(200, fixtureText('valid-es.json'))));
    expect(extraction.status).toBe(200);
    expect(extraction.headers.get('cache-control')).toBe('no-store');
    expect((await extraction.json()).result.crisisSignal).toBe(false);

    const explanation = await send(createObject(fakeFetch(200, fixtureText('explanation-valid-es.json'))), {
      path: '/v1/explain',
      body: JSON.stringify(explanationRequestJson('es')),
    });
    expect(explanation.status).toBe(200);
    expect((await explanation.json()).result.explanations.length).toBeGreaterThan(0);

    expect(events().map(({ event }) => event)).toEqual(['extraction', 'explanation']);
    // Token and IP, on each route, and the total of the day.
    expect(storage.rowCount()).toBe(5);
    expectPrivate(2);
  });

  it.each([
    ['405', { method: 'GET' }, 405, 'method_not_allowed'],
    ['401', { token: 'nope' }, 401, 'unauthorized'],
    ['413', { body: 'x'.repeat(16 * 1024 + 1) }, 413, 'payload_too_large'],
    ['400', { body: '{"text":"cafetería"}' }, 400, 'invalid_request'],
  ])('%s: the handler answers, without calling the upstream or storing anything', async (_name, call, status, error) => {
    const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
    const response = await send(createObject(fetchFn), call);
    const text = await response.text();
    expect(response.status).toBe(status);
    expect(JSON.parse(text)).toEqual({ error });
    expect(fetchFn.calls).toHaveLength(0);
    expect(storage.rowCount()).toBe(0);
    expectPrivate(1, text);
  });

  it('a BOM counts: a truncated body that starts with one is still 413', async () => {
    const body = new Uint8Array(16 * 1024 + 1).fill(120);
    body.set([0xef, 0xbb, 0xbf]);
    expect((await send(createObject(fakeFetch(200, '')), { body })).status).toBe(413);
  });

  it('token limit shared by two objects over the same store, separate per route', async () => {
    const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
    const objects = [createObject(fetchFn), createObject(fetchFn)];
    for (let i = 0; i < DEFAULT_TOKEN_LIMIT; i += 1) expect((await send(objects[i % 2])).status).toBe(200);
    for (const object of objects) {
      const denied = await send(object);
      expect(denied.status).toBe(429);
      expect(denied.headers.get('retry-after')).toBe('3600');
    }
    expect(fetchFn.calls).toHaveLength(DEFAULT_TOKEN_LIMIT);
    expectPrivate(DEFAULT_TOKEN_LIMIT + 2);

    const explain = createObject(fakeFetch(200, fixtureText('explanation-valid-es.json')));
    const body = JSON.stringify(explanationRequestJson('es'));
    expect((await send(explain, { path: '/v1/explain', body })).status).toBe(200);

    clock += HOUR_MS;
    expect((await send(objects[0])).status).toBe(200);
  });

  it('IP limit with a different token each time', async () => {
    const object = createObject(fakeFetch(200, fixtureText('valid-es.json')));
    for (let i = 0; i < DEFAULT_IP_LIMIT; i += 1) {
      expect((await send(object, { token: issueTestToken() })).status).toBe(200);
    }
    expect((await send(object, { token: issueTestToken() })).status).toBe(429);
    expect((await send(object, { token: issueTestToken(), ip: '198.51.100.24' })).status).toBe(200);
  });

  it.each([
    ['RATE_LIMIT_HMAC_KEY', 'missing', undefined],
    ['RATE_LIMIT_HMAC_KEY', 'short', 'x'.repeat(31)],
    ['RATE_LIMIT_HMAC_KEY', 'padded with spaces', `${'x'.repeat(31)}   `],
    ['TOKEN_SIGNING_KEY', 'missing', undefined],
    ['TOKEN_SIGNING_KEY', 'short', 'x'.repeat(31)],
    ['TOKEN_SIGNING_KEY', 'padded with spaces', `${'x'.repeat(31)}   `],
    ['DAILY_CALL_CAP', 'missing', undefined],
    ['DAILY_CALL_CAP', 'not a plain integer', '1e3'],
    ['DAILY_CALL_CAP', 'a number instead of text', 200],
  ])('%s %s: 500 config_error, one event, nothing stored or called', async (name, _case, value) => {
    const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
    const env = { ...ENV, [name]: value };
    for (const path of ['/v1/explain', '/v1/token']) {
      expect((await send(createObject(fetchFn, env), { path, body: '' })).status).toBe(500);
    }
    expect(events().map(({ event, errorCode }) => [event, errorCode])).toEqual([
      ['explanation', 'config_error'],
      ['token', 'config_error'],
    ]);
    consoleSpies[0].mockClear();
    const response = await send(createObject(fetchFn, env));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'config_error' });
    expect(fetchFn.calls).toHaveLength(0);
    expect(storage.rowCount()).toBe(0);
    expect(events()).toEqual([expect.objectContaining({ event: 'extraction', status: 500, errorCode: 'config_error' })]);
    expectPrivate(1);
  });

  it('invalid provider configuration: 500 config_error without calling the upstream', async () => {
    const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
    const response = await send(createObject(fetchFn, { ...ENV, ANTHROPIC_AUTH_TOKEN: 'test-token' }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'config_error' });
    expect(fetchFn.calls).toHaveLength(0);
    expectPrivate(1);
  });

  it('upstream error: 502, its status only in the log', async () => {
    const response = await send(createObject(fakeFetch(401, 'private detail')));
    const text = await response.text();
    expect(response.status).toBe(502);
    expect(text).toBe('{"error":"upstream_error"}');
    expect(events()[0].upstreamStatus).toBe(401);
    expectPrivate(1, text);
  });

  it.each(['CREATE', 'DELETE', 'SELECT', 'INSERT'])(
    'the store throws on %s: an error response, never the upstream or an exception',
    async (statement) => {
      const { exec } = storage.sql;
      storage.sql.exec = (query, ...bindings) => {
        if (query.startsWith(statement)) throw new Error('private detail');
        return exec(query, ...bindings);
      };
      const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
      const response = await send(createObject(fetchFn));
      const text = await response.text();
      expect(response.status).toBeGreaterThanOrEqual(500);
      expect(fetchFn.calls).toHaveLength(0);
      storage.sql.exec = exec;
      expectPrivate(events().length, text);
    },
  );

  it('the upstream and the alarm reject: no content and no unhandled rejection', async () => {
    storage.setAlarm = () => Promise.reject(new Error('private detail'));
    const response = await send(createObject(async () => Promise.reject(new Error('private detail'))));
    const text = await response.text();
    expect(response.status).toBe(502);
    expectPrivate(1, text);
  });

  describe('installation tokens', () => {
    const issue = async (object: ProxyObject, call: Call = {}): Promise<string> => {
      const response = await send(object, { path: '/v1/token', body: '', ...call });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(Object.keys(body)).toEqual(['token']);
      return body.token;
    };

    it('an issued token works on both routes, and neither it nor the IP is logged or stored', async () => {
      const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
      const object = createObject(fetchFn);
      const token = await issue(object);
      expect(fetchFn.calls).toHaveLength(0);
      expect((await send(object, { token })).status).toBe(200);
      const explain = createObject(fakeFetch(200, fixtureText('explanation-valid-es.json')));
      const body = JSON.stringify(explanationRequestJson('es'));
      expect((await send(explain, { path: '/v1/explain', body, token })).status).toBe(200);
      expect(events()[0]).toEqual({ event: 'token', status: 200, latencyMs: 0 });
      expectPrivate(3);
      expect(JSON.stringify(events()) + storage.dump()).not.toContain(token.slice(11, 43));
    });

    it('is issued with no valid provider and with the cap reached', async () => {
      await issue(createObject(fakeFetch(200, ''), { ...ENV, ANTHROPIC_API_KEY: undefined, DAILY_CALL_CAP: '0' }));
    });

    it('forged tokens: the same 401 on both routes, no provider call and no row stored', async () => {
      const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
      const object = createObject(fetchFn);
      const other = createObject(fetchFn, { ...ENV, TOKEN_SIGNING_KEY: 'another-key-0123456789-0123456789-01' });
      const foreign = await issue(other);
      const expired = await issue(object);
      clock += TOKEN_LIFETIME_MS;
      storage = createFakeObjectStorage();
      const checked = createObject(fetchFn);
      const flipped = TEST_TOKEN.slice(0, -1) + (TEST_TOKEN.endsWith('0') ? '1' : '0');
      const forged = ['6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', flipped, TEST_TOKEN.toUpperCase(), foreign, expired];
      for (const path of ['/v1/extract', '/v1/explain']) {
        for (const token of forged) {
          const response = await send(checked, { path, token });
          expect([response.status, await response.text()]).toEqual([401, '{"error":"unauthorized"}']);
        }
      }
      expect(fetchFn.calls).toHaveLength(0);
      expect(storage.rowCount()).toBe(0);
    });

    it('the 11th issuance in an hour from one IP is 429; a /64 of IPv6 counts as one IP on every route', async () => {
      const object = createObject(fakeFetch(200, fixtureText('valid-es.json')));
      for (let i = 0; i < DEFAULT_ISSUANCE_LIMIT; i += 1) await issue(object, { ip: `2001:db8:1:2::${i + 1}` });
      const denied = await send(object, { path: '/v1/token', body: '', ip: '2001:db8:1:2:ffff::9' });
      expect([denied.status, await denied.json()]).toEqual([429, { error: 'rate_limited' }]);
      expect(denied.headers.get('retry-after')).toBe('3600');
      await issue(object, { ip: '2001:db8:1:3::1' });

      for (let i = 0; i < DEFAULT_IP_LIMIT; i += 1) {
        expect((await send(object, { token: issueTestToken(), ip: `2001:db8:1:2::${i + 1}` })).status).toBe(200);
      }
      expect((await send(object, { token: issueTestToken(), ip: '2001:db8:1:2:a::1' })).status).toBe(429);

      clock += HOUR_MS;
      await issue(object, { ip: '2001:db8:1:2::1' });
    });
  });

  describe('daily cap', () => {
    const env = (cap: number) => ({ ...ENV, DAILY_CALL_CAP: String(cap) });
    const explainCall = () => ({ path: '/v1/explain', body: JSON.stringify(explanationRequestJson('es')) });

    it('is shared by both routes, every token and IP and two objects, until 00:00 UTC', async () => {
      const extractionFetch = fakeFetch(200, fixtureText('valid-es.json'));
      const explanationFetch = fakeFetch(200, fixtureText('explanation-valid-es.json'));
      const first = createObject(extractionFetch, env(3));
      const second = createObject(explanationFetch, env(3));
      clock = 19_675 * DAY_MS + 10 * HOUR_MS;
      expect((await send(first)).status).toBe(200);
      expect((await send(second, { ...explainCall(), token: issueTestToken(), ip: '192.0.2.1' })).status).toBe(200);
      expect((await send(first, { token: issueTestToken(), ip: '192.0.2.2' })).status).toBe(200);
      for (const [object, call] of [[first, {}], [second, explainCall()]] as const) {
        const denied = await send(object, { ...call, token: issueTestToken(), ip: '192.0.2.3' });
        expect([denied.status, await denied.json()]).toEqual([429, { error: 'daily_cap_reached' }]);
        expect(denied.headers.get('retry-after')).toBe(String(14 * 3600));
      }
      expect(extractionFetch.calls.length + explanationFetch.calls.length).toBe(3);

      clock = 19_676 * DAY_MS;
      expect((await send(second, explainCall())).status).toBe(200);
      expectPrivate(6);
    });

    // crisis-second-detector: the check is one more call of the same cap.
    it('the crisis check counts as a call: with a cap of 3, one Dilemma and the check of the next', async () => {
      const provider = fakeProvider(fakeFetch(200, decisionText(0)), fakeFetch(200, fixtureText('valid-es.json')));
      const object = createObject(provider, { ...env(3), ...TEST_CHECK_ENV, ANTHROPIC_API_KEY: undefined });
      expect((await send(object)).status).toBe(200);
      for (let i = 0; i < 2; i += 1) {
        expect(await (await send(object)).json()).toEqual({ error: 'daily_cap_reached' });
      }
      expect(provider.paths).toEqual(['/v1/decisions', '/v1/messages', '/v1/decisions']);
      expectPrivate(3);
    });

    it('a flag of the crisis check: only the signal, one call and nothing about it stored', async () => {
      const provider = fakeProvider(fakeFetch(200, decisionText(0.7312)), fakeFetch(500, ''));
      const object = createObject(provider, { ...env(9), ...TEST_CHECK_ENV, ANTHROPIC_API_KEY: undefined });
      const text = await (await send(object)).text();
      expect(text).toBe('{"crisisSignal":true}');
      expect(provider.paths).toEqual(['/v1/decisions']);
      // Token, IP and the total of the day, as in any other request.
      expect(storage.rowCount()).toBe(3);
      expect(storage.dump()).not.toMatch(/7312|crisis/i);
      expectPrivate(1, text);
    });

    it('two concurrent requests with one call left make exactly one provider call', async () => {
      const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
      const objects = [createObject(fetchFn, env(1)), createObject(fetchFn, env(1))];
      const statuses = (await Promise.all(objects.map((object) => send(object)))).map(({ status }) => status);
      expect(statuses.sort()).toEqual([200, 429]);
      expect(fetchFn.calls).toHaveLength(1);
    });

    it('a failed call stays counted', async () => {
      expect((await send(createObject(fakeFetch(500, ''), env(1)))).status).toBe(502);
      expect((await send(createObject(fakeFetch(200, fixtureText('valid-es.json')), env(1)))).status).toBe(429);
    });

    it('a timed-out call stays counted', async () => {
      jest.useFakeTimers();
      try {
        const pending = send(createObject(hangingFetch, env(1)));
        await jest.advanceTimersByTimeAsync(30_000);
        expect((await pending).status).toBe(504);
        expect((await send(createObject(hangingFetch, env(1)))).status).toBe(429);
      } finally {
        jest.useRealTimers();
      }
    });

    it('a request rejected before the provider does not count', async () => {
      const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
      const object = createObject(fetchFn, env(DEFAULT_TOKEN_LIMIT + 1));
      const token = issueTestToken();
      for (let i = 0; i < DEFAULT_TOKEN_LIMIT; i += 1) expect((await send(object, { token })).status).toBe(200);
      const noProvider = createObject(fetchFn, { ...env(DEFAULT_TOKEN_LIMIT + 1), ANTHROPIC_API_KEY: undefined });
      const rejected = [
        await send(object, { token: 'nope' }),
        await send(object, { body: 'x'.repeat(16 * 1024 + 1) }),
        await send(object, { body: '{}' }),
        await send(object, { token }),
        await send(noProvider),
      ];
      expect(rejected.map(({ status }) => status)).toEqual([401, 413, 400, 429, 500]);
      expect((await send(object)).status).toBe(200);
      const denied = await send(object);
      expect(await denied.json()).toEqual({ error: 'daily_cap_reached' });
    });

    it('a cap of 0 stops every call', async () => {
      const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
      expect(await (await send(createObject(fetchFn, env(0)))).json()).toEqual({ error: 'daily_cap_reached' });
      expect(fetchFn.calls).toHaveLength(0);
    });
  });

  describe('alarm', () => {
    it('is set to the end of the newest window and leaves the store empty', async () => {
      const object = createObject(fakeFetch(200, fixtureText('valid-es.json')));
      await send(object);
      clock += 1000;
      await send(object, { token: issueTestToken() });
      expect(storage.alarmAt).toBe(clock + HOUR_MS);

      clock = storage.alarmAt!;
      await object.alarm();
      // Only the total of the day is left: it identifies nobody.
      expect(storage.dump()).toBe('[["rate_limit",[]],["daily_usage",[{"day":19675,"count":2}]]]');
    });

    it('if it runs early, it keeps the live rows and comes back for them', async () => {
      const object = createObject(fakeFetch(200, fixtureText('valid-es.json')));
      await send(object);
      const windowEnd = storage.alarmAt!;
      storage.alarmAt = null;
      clock = windowEnd - 1;
      await object.alarm();
      expect(storage.rowCount()).toBe(3);
      expect(storage.alarmAt).toBe(windowEnd);
    });

    it('a new object without previous requests can run it, and a store failure is retried without throwing', async () => {
      const object = createObject(fakeFetch(200, ''));
      await expect(object.alarm()).resolves.toBeUndefined();
      expect(storage.alarmAt).toBeNull();
      storage.sql.exec = () => {
        throw new Error('private detail');
      };
      await expect(object.alarm()).resolves.toBeUndefined();
      expect(storage.alarmAt).toBe(clock + HOUR_MS);
    });
  });
});
