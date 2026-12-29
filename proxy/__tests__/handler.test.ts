import { DEFAULT_CLIENT_TIMEOUT_MS } from '../../src/llm/client';
import { parseExtractionResult } from '../../src/llm/extraction/validate';
import { ANTHROPIC_MESSAGES_URL, type ProxyFetch } from '../anthropic';
import { DEFAULT_ANTHROPIC_MODEL, DEFAULT_UPSTREAM_TIMEOUT_MS } from '../config';
import { buildCrisisCheckBody, CRISIS_CHECK_TIMEOUT_MS } from '../crisisCheck';
import type { DailyCap } from '../dailyCap';
import { createExtractionHandler, MAX_RETRIES, MIN_RETRY_MS, type ExtractionHandlerDeps } from '../handler';
import { SYSTEM_PROMPTS } from '../prompt';
import { createFixedWindowRateLimiter } from '../rateLimiter';
import {
  decisionText,
  DILEMMA_TEXT_EN,
  DILEMMA_TEXT_ES,
  fakeFetch,
  fakeProvider,
  fixtureText,
  hangingFetch,
  memoryLogger,
  proxyRequest,
  TEST_CHECK_ENV,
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

describe('retry after an invalid response', () => {
  type Answer = { status?: number; body: string; ms?: number };
  const VALID: Answer = { body: fixtureText('valid-es.json') };
  const NO_TOOL: Answer = { body: fixtureText('invalid-no-tool-use.json') };
  /** What the provider returned on 2026-12-29 when it failed. */
  const EMPTY: Answer = { body: JSON.stringify({ content: [], stop_reason: 'end_turn', usage: { output_tokens: 1 } }) };

  /** The LLM answers these in order; `ms` moves the clock during the call. */
  function setupAnswers(answers: Answer[], overrides: Partial<ExtractionHandlerDeps> & { callsLeft?: number } = {}) {
    const { callsLeft = 99, ...deps } = overrides;
    const bodies: Record<string, unknown>[] = [];
    let left = callsLeft;
    let reservations = 0;
    const fetchFn: ProxyFetch = async (_url, init) => {
      const { status = 200, body, ms = 0 } = answers[bodies.length];
      bodies.push(JSON.parse(init.body));
      base.advance(ms);
      return { status, text: async () => body };
    };
    const dailyCap: DailyCap = {
      reserve: () => {
        reservations += 1;
        left -= 1;
        return left >= 0 ? { allowed: true } : { allowed: false, retryAfterSeconds: 60 };
      },
    };
    const base = setup({ fetchFn, dailyCap, ...deps });
    return { ...base, bodies, reservations: () => reservations };
  }

  it('invalid, then valid -> 200 with the second answer; the reason stays in the log', async () => {
    const { handler, logger, bodies, reservations } = setupAnswers([NO_TOOL, VALID]);
    expect(await handler(proxyRequest())).toEqual(await setup().handler(proxyRequest()));
    expect(bodies).toHaveLength(2);
    expect(reservations()).toBe(2);
    expect(logger.events).toEqual([
      expect.objectContaining({ status: 200, invalidReason: 'no_tool_use', retry: 'ok', inputTokens: 1873, outputTokens: 412 }),
    ]);
    expect(logger.events[0]).not.toHaveProperty('errorCode');
  });

  it('two empty responses, then valid -> 200 on the third call', async () => {
    const { handler, logger, bodies, reservations } = setupAnswers([EMPTY, EMPTY, VALID]);
    expect((await handler(proxyRequest())).status).toBe(200);
    expect([bodies.length, reservations()]).toEqual([3, 3]);
    expect(logger.events).toEqual([expect.objectContaining({ status: 200, invalidReason: 'empty_response', retry: 'ok' })]);
  });

  it('a retry is not the same request: a longer user message and no temperature 0', async () => {
    const { handler, bodies } = setupAnswers([NO_TOOL, VALID]);
    await handler(proxyRequest());
    const [{ messages: first, ...firstRest }, { messages: second, ...secondRest }] = bodies;
    expect(firstRest).toEqual({ ...secondRest, temperature: 0 });
    expect(secondRest).not.toHaveProperty('temperature');
    expect(second).not.toEqual(first);
    const content = (messages: unknown) => (messages as { content: string }[])[0].content;
    expect(content(second).startsWith(content(first))).toBe(true);
  });

  it('a valid first answer is not asked again', async () => {
    const { handler, logger, bodies } = setupAnswers([VALID]);
    expect((await handler(proxyRequest())).status).toBe(200);
    expect(bodies).toHaveLength(1);
    expect(logger.events[0]).not.toHaveProperty('retry');
    expect(logger.events[0]).not.toHaveProperty('invalidReason');
  });

  it('only invalid answers -> 502 after the last retry, with the reason of the last one', async () => {
    const { handler, logger, bodies } = setupAnswers([NO_TOOL, EMPTY, { body: fixtureText('invalid-enum.json') }]);
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('invalid_upstream_response') });
    expect(bodies).toHaveLength(1 + MAX_RETRIES);
    expect(logger.events).toEqual([
      expect.objectContaining({ status: 502, invalidReason: 'schema_invalid_fact', retry: 'failed' }),
    ]);
  });

  it.each([
    ['invalid-json.txt', 'invalid_json'],
    ['invalid-no-tool-use.json', 'no_tool_use'],
    ['invalid-max-tokens.json', 'max_tokens'],
    ['invalid-extra-field.json', 'schema_unknown_key'],
    ['invalid-two-status-quo.json', 'schema_too_many_status_quo'],
  ])('%s is logged as %s and never returned', async (fixture, invalidReason) => {
    const answer = { body: fixtureText(fixture) };
    const { handler, logger } = setupAnswers([answer, answer, answer]);
    expect((await handler(proxyRequest())).body).toBe(errorBody('invalid_upstream_response'));
    expect(logger.events[0].invalidReason).toBe(invalidReason);
  });

  it('an error of the provider is not retried', async () => {
    const { handler, logger, bodies } = setupAnswers([{ status: 500, body: '' }]);
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('upstream_error') });
    expect(bodies).toHaveLength(1);
    expect(logger.events[0]).not.toHaveProperty('retry');
  });

  it('an error of the provider in the retry is that error', async () => {
    const { handler, logger } = setupAnswers([NO_TOOL, { status: 429, body: '' }]);
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('upstream_error') });
    expect(logger.events[0]).toMatchObject({ upstreamStatus: 429, invalidReason: 'no_tool_use', retry: 'failed' });
  });

  it('without budget for the retry the answer is still the invalid response', async () => {
    const { handler, logger, bodies } = setupAnswers([NO_TOOL], { callsLeft: 1 });
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('invalid_upstream_response') });
    expect(bodies).toHaveLength(1);
    expect(logger.events[0]).not.toHaveProperty('retry');
  });

  it('without budget for the second retry it stops after the first', async () => {
    const { handler, logger, bodies } = setupAnswers([EMPTY, EMPTY], { callsLeft: 2 });
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('invalid_upstream_response') });
    expect(bodies).toHaveLength(2);
    expect(logger.events[0]).toMatchObject({ invalidReason: 'empty_response', retry: 'failed' });
  });

  it.each([
    [MIN_RETRY_MS, 2],
    [MIN_RETRY_MS - 1, 1],
  ])('with %i ms left of the timeout there are %i calls', async (leftMs, calls) => {
    const slow = { ...NO_TOOL, ms: DEFAULT_UPSTREAM_TIMEOUT_MS - leftMs };
    const { handler, bodies } = setupAnswers([slow, VALID]);
    expect((await handler(proxyRequest())).status).toBe(calls === 2 ? 200 : 502);
    expect(bodies).toHaveLength(calls);
  });

  it('the attempts share the timeout', async () => {
    jest.useFakeTimers();
    try {
      let calls = 0;
      const base = setup({
        fetchFn: (url, init) => {
          calls += 1;
          if (calls === 2) return hangingFetch(url, init);
          base.advance(DEFAULT_UPSTREAM_TIMEOUT_MS - 6_000);
          return Promise.resolve({ status: 200, text: async () => NO_TOOL.body });
        },
      });
      let status = 0;
      const pending = base.handler(proxyRequest()).then((response) => (status = response.status));
      await jest.advanceTimersByTimeAsync(5_999);
      expect([calls, status]).toEqual([2, 0]);
      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect(status).toBe(504);
    } finally {
      jest.useRealTimers();
    }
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

describe('crisis-second-detector', () => {
  const CRISIS = '{"crisisSignal":true}';
  const answering = (status: number, body = '') => fakeFetch(status, body);

  /** Handler with the check, plus one list with every reservation and provider call, in order. */
  function setupCheck(
    decisions: ProxyFetch,
    {
      messages = answering(200, fixtureText('valid-es.json')),
      callsLeft = 99,
      ...overrides
    }: Partial<ExtractionHandlerDeps> & { messages?: ProxyFetch; callsLeft?: number } = {},
  ) {
    const steps: string[] = [];
    const provider = fakeProvider(decisions, messages);
    let left = callsLeft;
    const dailyCap: DailyCap = {
      reserve: () => {
        steps.push('reserve');
        left -= 1;
        return left >= 0 ? { allowed: true } : { allowed: false, retryAfterSeconds: 60 };
      },
    };
    const fetchFn: ProxyFetch = (url, init) => {
      steps.push(new URL(url).pathname);
      return provider(url, init);
    };
    return { ...setup({ env: TEST_CHECK_ENV, fetchFn, dailyCap, ...overrides }), steps };
  }

  const CHECK_ONLY = ['reserve', '/v1/decisions'];
  const CHECK_AND_LLM = [...CHECK_ONLY, 'reserve', '/v1/messages'];

  it.each([0.2, 0.21, 1])('scenario 1: probability %p -> exactly the crisis body, without calling the LLM', async (score) => {
    const { handler, steps, logger } = setupCheck(answering(200, decisionText(score)));
    expect(await handler(proxyRequest())).toEqual({
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      body: CRISIS,
    });
    expect(steps).toEqual(CHECK_ONLY);
    expect(logger.events).toEqual([
      { event: 'extraction', status: 200, latencyMs: 0, model: 'chat', crisisCheck: 'ok' },
    ]);
  });

  it.each([0, 0.19, 0.1999])('scenario 2: probability %p -> the same answer as without the check', async (score) => {
    const { handler, steps, logger } = setupCheck(answering(200, decisionText(score)));
    expect(await handler(proxyRequest())).toEqual(await setup().handler(proxyRequest()));
    expect(steps).toEqual(CHECK_AND_LLM);
    expect(logger.events).toEqual([
      expect.objectContaining({ status: 200, inputTokens: 1873, outputTokens: 412, crisisCheck: 'ok' }),
    ]);
  });

  it('asks about the validated text and Options, with the bearer credential of the provider', async () => {
    const decisions = answering(200, decisionText(0));
    const { handler } = setupCheck(decisions);
    await handler(proxyRequest({ json: { language: 'en', text: ` ${DILEMMA_TEXT_EN} `, options: [' One ', 'Two'] } }));
    expect(decisions.calls).toEqual([
      {
        url: 'https://provider.example.test/v1/decisions',
        headers: { 'content-type': 'application/json', authorization: 'Bearer test-token' },
        body: buildCrisisCheckBody('jev', { text: DILEMMA_TEXT_EN, options: ['One', 'Two'] }),
      },
    ]);
  });

  it('scenario 3: a low probability does not clear the flag of the LLM', async () => {
    const messages = answering(200, fixtureText('valid-crisis-es.json'));
    const { handler, steps } = setupCheck(answering(200, decisionText(0)), { messages });
    const response = await handler(proxyRequest());
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body).result.crisisSignal).toBe(true);
    expect(steps).toEqual(CHECK_AND_LLM);
  });

  it.each<[string, ProxyFetch]>([
    ['network', async () => Promise.reject(new Error('network'))],
    ['302', answering(302)],
    ['401', answering(401)],
    ['429', answering(429)],
    ['500', answering(500, decisionText(1))],
    ['invalid JSON', answering(200, '<html>')],
    ['no probability', answering(200, '{"answers":{"crisis":{"choice":"crisis"}}}')],
    ['a probability out of range', answering(200, decisionText(1.2))],
    ['a probability as text', answering(200, decisionText('0.9'))],
  ])('scenario 4: %s in the check -> the extraction runs as today', async (_name, decisions) => {
    const { handler, steps, logger } = setupCheck(decisions);
    expect(await handler(proxyRequest())).toEqual(await setup().handler(proxyRequest()));
    expect(steps).toEqual(CHECK_AND_LLM);
    expect(logger.events).toEqual([expect.objectContaining({ status: 200, crisisCheck: 'failed' })]);
    expect(logger.events[0]).not.toHaveProperty('upstreamStatus');
  });

  it('scenario 4: a failed check keeps the flag of the LLM', async () => {
    const messages = answering(200, fixtureText('valid-crisis-es.json'));
    const { handler } = setupCheck(answering(500), { messages });
    expect(JSON.parse((await handler(proxyRequest())).body).result.crisisSignal).toBe(true);
  });

  it('scenario 4: the check is given up after 3 s, and both timeouts fit in the 35 s of the app', async () => {
    expect(CRISIS_CHECK_TIMEOUT_MS + DEFAULT_UPSTREAM_TIMEOUT_MS).toBeLessThan(DEFAULT_CLIENT_TIMEOUT_MS);
    jest.useFakeTimers();
    try {
      const { handler, steps, logger } = setupCheck(hangingFetch);
      const pending = handler(proxyRequest());
      await jest.advanceTimersByTimeAsync(CRISIS_CHECK_TIMEOUT_MS - 1);
      expect(steps).toEqual(CHECK_ONLY);
      await jest.advanceTimersByTimeAsync(1);
      expect((await pending).status).toBe(200);
      expect(steps).toEqual(CHECK_AND_LLM);
      expect(logger.events[0].crisisCheck).toBe('failed');
    } finally {
      jest.useRealTimers();
    }
  });

  it.each<[string, ProxyFetch]>([
    ['would answer with an error', answering(500)],
    ['would answer outside the schema', answering(200, fixtureText('invalid-enum.json'))],
    ['would never answer', hangingFetch],
  ])('scenario 5: the LLM %s -> a flag of the check still interrupts', async (_name, messages) => {
    const { handler, steps } = setupCheck(answering(200, decisionText(0.9)), { messages, timeoutMs: 20 });
    expect(await handler(proxyRequest())).toMatchObject({ status: 200, body: CRISIS });
    expect(steps).toEqual(CHECK_ONLY);
  });

  it('an LLM failure after a check without a signal is the same error as today', async () => {
    const { handler, logger } = setupCheck(answering(200, decisionText(0)), { messages: answering(500) });
    expect(await handler(proxyRequest())).toMatchObject({ status: 502, body: errorBody('upstream_error') });
    expect(logger.events).toEqual([expect.objectContaining({ status: 502, upstreamStatus: 500, crisisCheck: 'ok' })]);
  });

  it('scenario 6: with one call left the check uses it and the LLM is not called', async () => {
    const { handler, steps, logger } = setupCheck(answering(200, decisionText(0)), { callsLeft: 1 });
    const response = await handler(proxyRequest());
    expect(response).toMatchObject({ status: 429, body: errorBody('daily_cap_reached') });
    expect(response.headers['retry-after']).toBe('60');
    expect(steps).toEqual([...CHECK_ONLY, 'reserve']);
    expect(logger.events[0]).toMatchObject({ errorCode: 'daily_cap_reached', crisisCheck: 'ok' });
  });

  it('nothing is awaited between a reservation and its provider call', async () => {
    const dailyCap: DailyCap = {
      reserve: () => {
        queueMicrotask(() => steps.push('later'));
        return { allowed: true };
      },
    };
    const { handler, steps } = setupCheck(answering(200, decisionText(0)), { dailyCap });
    await handler(proxyRequest());
    expect(steps).toEqual(['/v1/decisions', 'later', '/v1/messages', 'later']);
  });

  it('scenario 6: with one call left a flag still interrupts', async () => {
    const { handler } = setupCheck(answering(200, decisionText(0.9)), { callsLeft: 1 });
    expect(await handler(proxyRequest())).toMatchObject({ status: 200, body: CRISIS });
  });

  it('scenario 6: with none left neither is called', async () => {
    const { handler, steps, logger } = setupCheck(answering(200, decisionText(0.9)), { callsLeft: 0 });
    expect(await handler(proxyRequest())).toMatchObject({ status: 429, body: errorBody('daily_cap_reached') });
    expect(steps).toEqual(['reserve']);
    expect(logger.events[0]).not.toHaveProperty('crisisCheck');
  });

  it('scenario 8: without CRISIS_CHECK_MODEL there is one call, to the LLM, and no log key', async () => {
    const env = { ...TEST_CHECK_ENV, CRISIS_CHECK_MODEL: undefined };
    const { handler, steps, logger } = setupCheck(answering(200, decisionText(1)), { env });
    expect(await handler(proxyRequest())).toEqual(await setup().handler(proxyRequest()));
    expect(steps).toEqual(['reserve', '/v1/messages']);
    expect(logger.events[0]).not.toHaveProperty('crisisCheck');
  });

  it('a rejected request asks nobody', async () => {
    const { handler, steps } = setupCheck(answering(200, decisionText(1)));
    expect((await handler(proxyRequest({ headers: {} }))).status).toBe(401);
    expect((await handler(proxyRequest({ json: { language: 'es', text: ' ' } }))).status).toBe(400);
    expect(steps).toEqual([]);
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
