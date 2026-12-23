import { requestExtraction, type ClientFetch } from '@/llm';

const ENDPOINT = 'https://proxy.example.test/extract';
const TOKEN = 'install_token_ABCDEFGHIJKLMNOP_0123';
const INPUT = { language: 'es', text: 'Un dilema ficticio para el cliente', options: ['Opción ficticia'] };

const facts = {
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: null,
  lMaxMagnitude: null,
  harmAccelerates: null,
  upsideShape: null,
  upsideMagnitude: null,
  gainsFromVariability: null,
  addsComplexity: false,
  subtractiveAlternativeExists: null,
  reliesOnUntestedNovelty: null,
  longStandingAlternativeExists: null,
  affectsOthers: null,
  reliesOnAdviceWithoutSkin: null,
  locksIn: false,
  opensOptions: null,
  ruinDomains: [],
  lMaxText: '',
  upsideText: '',
};
const VALID_RESULT = {
  options: [
    { description: 'Opción ficticia', isStatusQuo: false, facts },
    { description: 'Seguir como ahora', isStatusQuo: true, facts },
  ],
  candidateAssumptions: [],
  crisisSignal: false,
};

type FetchMock = jest.Mock<ReturnType<ClientFetch>, Parameters<ClientFetch>>;

function fetchReturning(status: number, body: string): FetchMock {
  return jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({ status, text: async () => body }));
}

const options = (fetchFn: ClientFetch, extra: { endpoint?: string; timeoutMs?: number } = {}) => ({
  endpoint: ENDPOINT,
  installationToken: TOKEN,
  fetchFn,
  ...extra,
});

describe('requestExtraction (proxy client)', () => {
  it('rejects non-https:// endpoints without calling fetch', async () => {
    const fetchFn = fetchReturning(200, JSON.stringify({ result: VALID_RESULT }));
    for (const endpoint of ['http://proxy.example.test/extract', 'proxy.example.test', 'HTTP://x', '']) {
      await expect(requestExtraction(INPUT, options(fetchFn, { endpoint }))).resolves.toEqual({
        ok: false,
        code: 'insecure_endpoint',
      });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('validates the input before sending', async () => {
    const fetchFn = fetchReturning(200, '{}');
    await expect(requestExtraction({ language: 'fr', text: 'x' }, options(fetchFn))).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('valid 200 -> ok with the validated result; sends POST with token and JSON', async () => {
    const fetchFn = fetchReturning(200, JSON.stringify({ result: VALID_RESULT }));
    const outcome = await requestExtraction(INPUT, options(fetchFn));
    expect(outcome).toEqual({ ok: true, result: VALID_RESULT });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(init.body)).toEqual(INPUT);
  });

  it.each([
    ['200 out of schema (confidence)', 200, JSON.stringify({ result: { ...VALID_RESULT, confidence: 0.8 } }), 'invalid_response'],
    ['200 with an extra key in the envelope', 200, JSON.stringify({ result: VALID_RESULT, debug: 'x' }), 'invalid_response'],
    ['200 without JSON', 200, '<html>', 'invalid_response'],
    ['429', 429, '{"error":"rate_limited"}', 'rate_limited'],
    ['429 of the daily cap', 429, '{"error":"daily_cap_reached"}', 'daily_cap_reached'],
    ['429 with an extra key', 429, '{"error":"daily_cap_reached","x":1}', 'rate_limited'],
    ['429 with another code', 429, '{"error":"private"}', 'rate_limited'],
    ['429 without JSON', 429, '<html>', 'rate_limited'],
    ['the cap code with another status', 503, '{"error":"daily_cap_reached"}', 'server_error'],
    ['401', 401, '{"error":"unauthorized"}', 'unauthorized'],
    ['400', 400, '{"error":"invalid_request"}', 'invalid_input'],
    ['500', 500, '{"error":"config_error"}', 'server_error'],
    ['502', 502, '{"error":"upstream_error"}', 'server_error'],
    ['504', 504, '{"error":"upstream_timeout"}', 'server_error'],
  ])('%s -> %s', async (_name, status, body, code) => {
    await expect(requestExtraction(INPUT, options(fetchReturning(status, body)))).resolves.toEqual({ ok: false, code });
  });

  // crisis-second-detector (D7): the proxy flagged the Dilemma without an extraction.
  it('200 with exactly the crisis body -> crisis_signal', async () => {
    const fetchFn = fetchReturning(200, '{"crisisSignal":true}');
    await expect(requestExtraction(INPUT, options(fetchFn))).resolves.toEqual({ ok: false, code: 'crisis_signal' });
  });

  it.each([
    ['false', 200, '{"crisisSignal":false}', 'invalid_response'],
    ['a string', 200, '{"crisisSignal":"true"}', 'invalid_response'],
    ['an extra key', 200, '{"crisisSignal":true,"score":0.9}', 'invalid_response'],
    ['a result as well', 200, JSON.stringify({ crisisSignal: true, result: VALID_RESULT }), 'invalid_response'],
    ['inside a list', 200, '[{"crisisSignal":true}]', 'invalid_response'],
    ['another status', 502, '{"crisisSignal":true}', 'server_error'],
  ])('crisis body with %s -> not accepted', async (_name, status, body, code) => {
    await expect(requestExtraction(INPUT, options(fetchReturning(status, body)))).resolves.toEqual({ ok: false, code });
  });

  it('fetch rejects -> network (does not throw)', async () => {
    const fetchFn: ClientFetch = async () => {
      throw new TypeError('Network request failed');
    };
    await expect(requestExtraction(INPUT, options(fetchFn))).resolves.toEqual({ ok: false, code: 'network' });
  });

  it('timeout -> timeout and aborts the request (fake timers)', async () => {
    jest.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const fetchFn: ClientFetch = (_url, init) => {
        signal = init.signal;
        return new Promise(() => undefined);
      };
      const pending = requestExtraction(INPUT, options(fetchFn, { timeoutMs: 5000 }));
      await jest.advanceTimersByTimeAsync(5000);
      await expect(pending).resolves.toEqual({ ok: false, code: 'timeout' });
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
