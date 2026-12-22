// llm-proxy-deployment, scenarios 1 and 3 to 7: the object composes the handlers with the shared
// store. In every case it looks at the console and at everything stored.
import type { ProxyFetch } from '../anthropic';
import { PROXY_LOG_EVENT_KEYS } from '../logger';
import { DEFAULT_IP_LIMIT, DEFAULT_TOKEN_LIMIT, HOUR_MS } from '../rateLimiter';
import { createFakeObjectStorage, type FakeObjectStorage } from '../testing/fakeObjectStorage';
import { DILEMMA_TEXT_ES, explanationRequestJson, fakeFetch, fixtureText, TEST_TOKEN } from '../testing/fakes';
import { ProxyObject } from '../worker/proxyObject';

const IP = '198.51.100.23';
const HMAC_KEY = 'test-hmac-key-0123456789-0123456789';
const ENV = { ANTHROPIC_API_KEY: 'test-key', RATE_LIMIT_HMAC_KEY: HMAC_KEY, LLM_PROXY: {} };
const SECRETS = [TEST_TOKEN, IP, HMAC_KEY, 'test-key', 'Lavapiés', 'cafetería', 'private detail'];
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
    // Token and IP, on each route.
    expect(storage.rowCount()).toBe(4);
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
    const token = (i: number) => `${TEST_TOKEN}${i}`;
    for (let i = 0; i < DEFAULT_IP_LIMIT; i += 1) expect((await send(object, { token: token(i) })).status).toBe(200);
    expect((await send(object, { token: token(99) })).status).toBe(429);
    expect((await send(object, { token: token(99), ip: '198.51.100.24' })).status).toBe(200);
  });

  it.each([
    ['missing', undefined],
    ['short', 'x'.repeat(31)],
    ['padded with spaces', `${'x'.repeat(31)}   `],
  ])('RATE_LIMIT_HMAC_KEY %s: 500 config_error, one event, nothing stored or called', async (_name, key) => {
    const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
    const response = await send(createObject(fetchFn, { ...ENV, RATE_LIMIT_HMAC_KEY: key }));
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

  describe('alarm', () => {
    it('is set to the end of the newest window and leaves the store empty', async () => {
      const object = createObject(fakeFetch(200, fixtureText('valid-es.json')));
      await send(object);
      clock += 1000;
      await send(object, { token: `${TEST_TOKEN}2` });
      expect(storage.alarmAt).toBe(clock + HOUR_MS);

      clock = storage.alarmAt!;
      await object.alarm();
      expect(storage.rowCount()).toBe(0);
    });

    it('if it runs early, it keeps the live rows and comes back for them', async () => {
      const object = createObject(fakeFetch(200, fixtureText('valid-es.json')));
      await send(object);
      const windowEnd = storage.alarmAt!;
      storage.alarmAt = null;
      clock = windowEnd - 1;
      await object.alarm();
      expect(storage.rowCount()).toBe(2);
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
