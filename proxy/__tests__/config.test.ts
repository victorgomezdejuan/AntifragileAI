// llm-proxy-deployment, scenarios 5 and 6: the provider is chosen by configuration and a wrong one
// never calls the upstream.
import { ANTHROPIC_MESSAGES_URL } from '../anthropic';
import { DEFAULT_ANTHROPIC_MODEL, readDailyCallCap, readProxyConfig, type ProxyEnv } from '../config';
import { createExplanationHandler } from '../explanationHandler';
import { createExtractionHandler } from '../handler';
import { explanationRequestJson, fakeFetch, fixtureText, memoryLogger, proxyRequest, TEST_GUARDS } from '../testing/fakes';

const CUSTOM: ProxyEnv = {
  ANTHROPIC_BASE_URL: 'https://provider.example.test',
  ANTHROPIC_AUTH_TOKEN: 'test-token',
  ANTHROPIC_MODEL: 'chat',
};

const HANDLERS = [
  ['extraction', createExtractionHandler, 'valid-es.json', undefined],
  ['explanation', createExplanationHandler, 'explanation-valid-es.json', explanationRequestJson('es')],
] as const;

describe('readProxyConfig', () => {
  it('only ANTHROPIC_API_KEY: the default host and models', () => {
    expect(readProxyConfig({ ANTHROPIC_API_KEY: ' test-key ' })).toEqual({
      upstream: { messagesUrl: ANTHROPIC_MESSAGES_URL, credential: { scheme: 'api_key', value: 'test-key' } },
      model: DEFAULT_ANTHROPIC_MODEL,
      explanationModel: DEFAULT_ANTHROPIC_MODEL,
    });
  });

  it('custom base URL with its token and model', () => {
    expect(readProxyConfig(CUSTOM)).toEqual({
      upstream: {
        messagesUrl: 'https://provider.example.test/v1/messages',
        credential: { scheme: 'bearer', value: 'test-token' },
      },
      model: 'chat',
      explanationModel: 'chat',
    });
  });

  it.each([
    ['https://provider.example.test/', 'https://provider.example.test/v1/messages'],
    ['https://provider.example.test/anthropic//', 'https://provider.example.test/anthropic/v1/messages'],
    ['https://provider.example.test:8443/a/b', 'https://provider.example.test:8443/a/b/v1/messages'],
  ])('base URL %s -> %s', (baseUrl, messagesUrl) => {
    expect(readProxyConfig({ ...CUSTOM, ANTHROPIC_BASE_URL: baseUrl }).upstream?.messagesUrl).toBe(messagesUrl);
  });

  it('the default host written out still takes the API key', () => {
    const env = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'https://api.anthropic.com/' };
    expect(readProxyConfig(env).upstream?.messagesUrl).toBe(ANTHROPIC_MESSAGES_URL);
  });
});

describe('readDailyCallCap', () => {
  it.each([
    ['0', 0],
    ['1', 1],
    ['200', 200],
    ['999999', 999_999],
  ])('%s', (value, cap) => {
    expect(readDailyCallCap({ DAILY_CALL_CAP: value })).toBe(cap);
  });

  it.each([undefined, '', ' ', '-1', '+5', '1.5', '1e3', '0x10', '007', '200 ', '1000000', 'Infinity', 'none'])(
    'invalid %p: undefined',
    (value) => {
      expect(readDailyCallCap({ DAILY_CALL_CAP: value })).toBeUndefined();
    },
  );
});

const INVALID: [string, ProxyEnv][] = [
  ['nothing', {}],
  ['both credentials', { ...CUSTOM, ANTHROPIC_API_KEY: 'test-key' }],
  ['both credentials on the default host', { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_AUTH_TOKEN: 'test-token' }],
  ['API key with a custom host', { ...CUSTOM, ANTHROPIC_AUTH_TOKEN: undefined, ANTHROPIC_API_KEY: 'test-key' }],
  ['token without a base URL', { ...CUSTOM, ANTHROPIC_BASE_URL: undefined }],
  ['token with the default host', { ...CUSTOM, ANTHROPIC_BASE_URL: 'https://api.anthropic.com' }],
  ['custom host without a model', { ...CUSTOM, ANTHROPIC_MODEL: '  ' }],
  ['crisis check on the default host', { ANTHROPIC_API_KEY: 'test-key', CRISIS_CHECK_MODEL: 'jev' }],
  ...[
    'http://provider.example.test',
    'provider.example.test',
    'https://user:pass@provider.example.test',
    'https://provider.example.test?x=1',
    'https://provider.example.test/?',
    'https://provider.example.test/#a',
    'https://',
  ].map((baseUrl): [string, ProxyEnv] => [`base URL ${baseUrl}`, { ...CUSTOM, ANTHROPIC_BASE_URL: baseUrl }]),
];

describe('crisis check (crisis-second-detector, D5)', () => {
  it.each([undefined, '', '  '])('CRISIS_CHECK_MODEL %p: no check', (value) => {
    expect(readProxyConfig({ ...CUSTOM, CRISIS_CHECK_MODEL: value })).not.toHaveProperty('crisisCheck');
  });

  it('same base URL and credential as the Messages API', () => {
    const env = { ...CUSTOM, ANTHROPIC_BASE_URL: 'https://provider.example.test/a/', CRISIS_CHECK_MODEL: ' jev ' };
    expect(readProxyConfig(env)).toMatchObject({
      upstream: { messagesUrl: 'https://provider.example.test/a/v1/messages' },
      crisisCheck: {
        decisionsUrl: 'https://provider.example.test/a/v1/decisions',
        model: 'jev',
        bearerToken: 'test-token',
      },
    });
  });

  it.each([undefined, 'https://api.anthropic.com'])('on the default host (%p) the provider is invalid', (baseUrl) => {
    const env = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: baseUrl, CRISIS_CHECK_MODEL: 'jev' };
    const config = readProxyConfig(env);
    expect(config.upstream).toBeUndefined();
    expect(config).not.toHaveProperty('crisisCheck');
  });
});

describe.each(HANDLERS)('%s handler with each provider', (_name, create, fixture, json) => {
  it.each(INVALID)('%s: 500 config_error without calling the upstream', async (_case, env) => {
    const fetchFn = fakeFetch(200, fixtureText(fixture));
    const response = await create({ ...TEST_GUARDS, env, fetchFn, now: () => 0, logger: memoryLogger() })(proxyRequest({ json }));
    expect(response.status).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ error: 'config_error' });
    expect(fetchFn.calls).toHaveLength(0);
  });

  it('custom provider: Bearer without x-api-key, to its URL and with its model', async () => {
    const fetchFn = fakeFetch(200, fixtureText(fixture));
    const response = await create({ ...TEST_GUARDS, env: CUSTOM, fetchFn, now: () => 0, logger: memoryLogger() })(proxyRequest({ json }));
    expect(response.status).toBe(200);
    expect(fetchFn.calls).toHaveLength(1);
    const [call] = fetchFn.calls;
    expect(call.url).toBe('https://provider.example.test/v1/messages');
    expect(call.headers).toEqual({
      'content-type': 'application/json',
      authorization: 'Bearer test-token',
      'anthropic-version': '2023-06-01',
    });
    expect(call.body.model).toBe('chat');
  });

  it('only ANTHROPIC_API_KEY: the headers are exactly the ones of Anthropic', async () => {
    const fetchFn = fakeFetch(200, fixtureText(fixture));
    const env = { ANTHROPIC_API_KEY: 'test-key' };
    await create({ ...TEST_GUARDS, env, fetchFn, now: () => 0, logger: memoryLogger() })(proxyRequest({ json }));
    expect(fetchFn.calls[0].url).toBe(ANTHROPIC_MESSAGES_URL);
    expect(fetchFn.calls[0].headers).toEqual({
      'content-type': 'application/json',
      'x-api-key': 'test-key',
      'anthropic-version': '2023-06-01',
    });
  });

  it.each([302, 401, 429, 500])('provider status %i: logged as upstreamStatus, not returned', async (status) => {
    const logger = memoryLogger();
    const fetchFn = fakeFetch(status, '{"error":"private detail"}');
    const response = await create({ ...TEST_GUARDS, env: CUSTOM, fetchFn, now: () => 0, logger })(proxyRequest({ json }));
    expect(response).toMatchObject({ status: 502, body: '{"error":"upstream_error"}' });
    expect(logger.events).toEqual([expect.objectContaining({ errorCode: 'upstream_error', upstreamStatus: status })]);
  });

  it('no upstreamStatus on success or when the provider did not answer', async () => {
    const logger = memoryLogger();
    const deps = { ...TEST_GUARDS, env: CUSTOM, now: () => 0, logger };
    await create({ ...deps, fetchFn: fakeFetch(200, fixtureText(fixture)) })(proxyRequest({ json }));
    await create({ ...deps, fetchFn: async () => Promise.reject(new Error('network')) })(proxyRequest({ json }));
    expect(logger.events.map((event) => event.status)).toEqual([200, 502]);
    for (const event of logger.events) expect(event).not.toHaveProperty('upstreamStatus');
  });
});
