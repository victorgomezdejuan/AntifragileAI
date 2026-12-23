// llm-client-consolidation (Scenario 3): both proxy clients keep the 35 s default timeout when the
// gateway passes `timeoutMs: undefined` explicitly, as both gateways do today.
import {
  DEFAULT_CLIENT_TIMEOUT_MS,
  DEFAULT_EXPLANATION_TIMEOUT_MS,
  requestExplanations,
  requestExtraction,
  type ClientFetch,
} from '@/llm';

const EXTRACTION_INPUT = { language: 'es', text: 'Un dilema ficticio para el cliente', options: ['Opción ficticia'] };
const EXPLANATION_INPUT = {
  language: 'es',
  text: 'Un dilema ficticio para el cliente',
  options: [
    { key: 'o1', description: 'Opción ficticia', isStatusQuo: false, class: 'ventana', profile: 'concave' },
    { key: 'o2', description: 'Seguir como ahora', isStatusQuo: true, class: 'canica', profile: 'linear' },
  ],
  items: [{ id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false }],
};

describe('default timeout of the proxy clients', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('is 35 s for both', () => {
    expect([DEFAULT_CLIENT_TIMEOUT_MS, DEFAULT_EXPLANATION_TIMEOUT_MS]).toEqual([35_000, 35_000]);
  });

  it.each([
    ['requestExtraction', requestExtraction, EXTRACTION_INPUT],
    ['requestExplanations', requestExplanations, EXPLANATION_INPUT],
  ] as const)('%s with timeoutMs: undefined waits at 34,999 ms and times out at 35,000 ms', async (_name, request, input) => {
    const fetchFn = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(() => new Promise(() => undefined));
    const settled = jest.fn();
    const pending = request(input, {
      endpoint: 'https://proxy.example.test/llm',
      installationToken: 'install_token_ABCDEFGHIJKLMNOP_0123',
      fetchFn,
      timeoutMs: undefined,
    }).then(settled);

    await jest.advanceTimersByTimeAsync(34_999);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await pending;
    expect(settled).toHaveBeenCalledWith({ ok: false, code: 'timeout' });
    expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('a 429 whose body never ends is rate_limited, not timeout: the LLM did not run', async () => {
    const settled = jest.fn();
    void requestExplanations(EXPLANATION_INPUT, {
      endpoint: 'https://proxy.example.test/llm',
      installationToken: 'token',
      fetchFn: async () => ({ status: 429, text: () => new Promise<string>(() => undefined) }),
    }).then(settled);
    await jest.advanceTimersByTimeAsync(DEFAULT_EXPLANATION_TIMEOUT_MS);
    expect(settled).toHaveBeenCalledWith({ ok: false, code: 'rate_limited' });
  });
});
