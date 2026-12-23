import { parseExtractionResult } from '../../src/llm/extraction/validate';
import { ANTHROPIC_MESSAGES_URL } from '../anthropic';
import { DEFAULT_ANTHROPIC_MODEL } from '../config';
import { createExtractionHandler, type ExtractionHandlerDeps } from '../handler';
import { SYSTEM_PROMPTS } from '../prompt';
import { createFixedWindowRateLimiter } from '../rateLimiter';
import {
  DILEMMA_TEXT_EN,
  DILEMMA_TEXT_ES,
  fakeFetch,
  fixtureText,
  hangingFetch,
  memoryLogger,
  proxyRequest,
  TEST_ENV,
  TEST_GUARDS,
  TEST_TOKEN,
} from '../testing/fakes';

function setup(overrides: Partial<ExtractionHandlerDeps> = {}) {
  const logger = memoryLogger();
  const fetchFn = fakeFetch(200, fixtureText('valid-es.json'));
  let clock = 1_700_000_000_000;
  const now = () => clock;
  const handler = createExtractionHandler({ ...TEST_GUARDS, env: TEST_ENV, fetchFn, now, logger, ...overrides });
  return { handler, logger, fetchFn, advance: (ms: number) => (clock += ms) };
}

const errorBody = (code: string) => JSON.stringify({ error: code });

describe('scenario 1: valid extraction', () => {
  it.each([
    ['es', DILEMMA_TEXT_ES, 'valid-es.json'],
    ['en', DILEMMA_TEXT_EN, 'valid-en.json'],
    ['es', DILEMMA_TEXT_ES, 'valid-crisis-es.json'],
  ] as const)('%s (%s) -> 200 with validated result', async (language, text, fixture) => {
    const fetchFn = fakeFetch(200, fixtureText(fixture));
    const { handler, logger } = setup({ fetchFn, env: { ...TEST_ENV, ANTHROPIC_MODEL: 'claude-test-model' } });
    const response = await handler(proxyRequest({ json: { language, text, options: ['Una opción'] } }));

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = JSON.parse(response.body);
    expect(Object.keys(body)).toEqual(['result']);
    expect(parseExtractionResult(body.result).ok).toBe(true);

    expect(fetchFn.calls).toHaveLength(1);
    const [call] = fetchFn.calls;
    expect(call.url).toBe(ANTHROPIC_MESSAGES_URL);
    expect(call.headers['x-api-key']).toBe('test-key');
    expect(call.headers['anthropic-version']).toBe('2023-06-01');
    expect(call.body.model).toBe('claude-test-model');
    expect(call.body.temperature).toBe(0);
    expect(call.body.max_tokens).toBe(2048);
    expect(call.body.tool_choice).toEqual({ type: 'tool', name: 'record_extraction' });
    expect(call.body.system).toBe(SYSTEM_PROMPTS[language]);
    const messages = call.body.messages as { role: string; content: string }[];
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toContain(text);
    expect(messages[0].content).toContain('Una opción');

    expect(logger.events).toEqual([
      { event: 'extraction', status: 200, latencyMs: 0, model: 'claude-test-model', inputTokens: 1873, outputTokens: 412 },
    ]);
  });

  it('without ANTHROPIC_MODEL uses the default model', async () => {
    const { handler, fetchFn } = setup();
    expect((await handler(proxyRequest())).status).toBe(200);
    expect(fetchFn.calls[0].body.model).toBe(DEFAULT_ANTHROPIC_MODEL);
    expect(DEFAULT_ANTHROPIC_MODEL).toBe('claude-sonnet-5-5');
  });
});

describe('scenario 2: out-of-schema response -> controlled error', () => {
  it.each([
    'invalid-no-tool-use.json',
    'invalid-extra-field.json',
    'invalid-enum.json',
    'invalid-two-status-quo.json',
    'invalid-seven-options.json',
    'invalid-text-201.json',
    'invalid-max-tokens.json',
    'invalid-json.txt',
  ])('%s -> 502 invalid_upstream_response', async (fixture) => {
    const { handler, logger } = setup({ fetchFn: fakeFetch(200, fixtureText(fixture)) });
    const response = await handler(proxyRequest());
    expect(response.status).toBe(502);
    expect(response.body).toBe(errorBody('invalid_upstream_response'));
    expect(logger.events).toHaveLength(1);
    expect(logger.events[0]).toMatchObject({ status: 502, errorCode: 'invalid_upstream_response' });
  });
});

describe('scenario 3: invalid request', () => {
  it('GET -> 405 with Allow', async () => {
    const { handler, fetchFn } = setup();
    const response = await handler(proxyRequest({ method: 'GET' }));
    expect(response).toMatchObject({ status: 405, body: errorBody('method_not_allowed') });
    expect(response.headers.allow).toBe('POST');
    expect(fetchFn.calls).toHaveLength(0);
  });

  it.each([
    ['no header', {}],
    ['short token', { authorization: 'Bearer short' }],
    ['token with disallowed characters', { authorization: 'Bearer install token with spaces!!!!' }],
    ['no Bearer', { authorization: TEST_TOKEN }],
    ['a UUID (the old self-generated format)', { authorization: 'Bearer 6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' }],
  ])('token %s -> 401 without calling the upstream', async (_name, headers) => {
    const { handler, fetchFn } = setup();
    const response = await handler(proxyRequest({ headers }));
    expect(response).toMatchObject({ status: 401, body: errorBody('unauthorized') });
    expect(fetchFn.calls).toHaveLength(0);
  });

  it('the header is read case-insensitively', async () => {
    const { handler } = setup();
    const response = await handler(
      proxyRequest({ headers: { Authorization: `Bearer ${TEST_TOKEN}` } }),
    );
    expect(response.status).toBe(200);
  });

  it.each([
    ['empty text', { language: 'es', text: '  ' }],
    ['text of 2001', { language: 'es', text: 'x'.repeat(2001) }],
    ['language fr', { language: 'fr', text: 'Bonjour' }],
    ['6 Options', { language: 'es', text: 'x', options: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['extra key', { language: 'es', text: 'x', debug: true }],
  ])('%s -> 400 without calling the upstream', async (_name, json) => {
    const { handler, fetchFn } = setup();
    const response = await handler(proxyRequest({ json }));
    expect(response).toMatchObject({ status: 400, body: errorBody('invalid_request') });
    expect(fetchFn.calls).toHaveLength(0);
  });

  it('invalid JSON -> 400', async () => {
    const { handler } = setup();
    expect((await handler(proxyRequest({ body: '{"language":' }))).status).toBe(400);
  });

  it('body > 16 KB -> 413', async () => {
    const { handler, fetchFn } = setup();
    const response = await handler(proxyRequest({ body: JSON.stringify({ language: 'es', text: 'x'.repeat(17_000) }) }));
    expect(response).toMatchObject({ status: 413, body: errorBody('payload_too_large') });
    expect(fetchFn.calls).toHaveLength(0);
  });
});

describe('scenario 4: rate limiting', () => {
  it('3rd request in the window -> 429 with Retry-After; after the window it returns to 200', async () => {
    let clock = 0;
    const now = () => clock;
    const { handler, fetchFn } = setup({
      now,
      tokenLimiter: createFixedWindowRateLimiter({ limit: 2, windowMs: 60_000, now }),
    });
    expect((await handler(proxyRequest())).status).toBe(200);
    expect((await handler(proxyRequest())).status).toBe(200);
    const limited = await handler(proxyRequest());
    expect(limited).toMatchObject({ status: 429, body: errorBody('rate_limited') });
    expect(limited.headers['retry-after']).toBe('60');
    expect(fetchFn.calls).toHaveLength(2);
    clock += 60_000;
    expect((await handler(proxyRequest())).status).toBe(200);
  });

  it('also limits by IP when the adapter passes it', async () => {
    let clock = 0;
    const now = () => clock;
    const { handler } = setup({ now, ipLimiter: createFixedWindowRateLimiter({ limit: 1, windowMs: 1000, now }) });
    expect((await handler(proxyRequest())).status).toBe(200);
    expect((await handler(proxyRequest())).status).toBe(429);
    expect((await handler(proxyRequest({ clientIp: undefined }))).status).toBe(200);
  });

  it('default: 10 requests per token per hour', async () => {
    const { handler } = setup({ ipLimiter: { hit: () => ({ allowed: true }) } });
    for (let i = 0; i < 10; i += 1) expect((await handler(proxyRequest())).status).toBe(200);
    expect((await handler(proxyRequest())).status).toBe(429);
  });
});

describe('scenario 5: upstream and configuration failures', () => {
  it('upstream 500 with the text in the body -> 502 upstream_error without that text', async () => {
    const upstreamBody = JSON.stringify({ type: 'error', error: { message: `echo: ${DILEMMA_TEXT_ES}` } });
    const { handler, logger } = setup({ fetchFn: fakeFetch(500, upstreamBody) });
    const response = await handler(proxyRequest());
    expect(response).toMatchObject({ status: 502, body: errorBody('upstream_error') });
    expect(JSON.stringify(response)).not.toContain('Lavapiés');
    expect(JSON.stringify(logger.events)).not.toContain('Lavapiés');
  });

  it('fetch that rejects -> 502 upstream_error', async () => {
    const { handler } = setup({ fetchFn: async () => Promise.reject(new Error('boom')) });
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('upstream_error') });
  });

  it('fetch that never resolves -> 504 after the timeout', async () => {
    const { handler, logger } = setup({ fetchFn: hangingFetch, timeoutMs: 20 });
    const response = await handler(proxyRequest());
    expect(response).toMatchObject({ status: 504, body: errorBody('upstream_timeout') });
    expect(logger.events[0]).toMatchObject({ status: 504, errorCode: 'upstream_timeout' });
  });

  it.each([{}, { ANTHROPIC_API_KEY: '  ' }])('no API key -> 500 config_error without calling fetch', async (env) => {
    const { handler, fetchFn } = setup({ env });
    expect(await handler(proxyRequest())).toMatchObject({ status: 500, body: errorBody('config_error') });
    expect(fetchFn.calls).toHaveLength(0);
  });
});
