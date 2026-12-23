// llm-explanations (D10): explanations proxy client with injected fetch (no network).
import { requestExplanations, type ClientFetch } from '@/llm';

const ENDPOINT = 'https://proxy.example.test/explain';
const TOKEN = 'install_token_ABCDEFGHIJKLMNOP_0123';
const INPUT = {
  language: 'es',
  text: 'Un dilema ficticio para el cliente',
  options: [
    { key: 'o1', description: 'Opción ficticia', isStatusQuo: false, class: 'ventana', profile: 'concave' },
    { key: 'o2', description: 'Seguir como ahora', isStatusQuo: true, class: 'canica', profile: 'linear' },
  ],
  items: [
    { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
    { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: true },
  ],
};
const VALID_RESULT = { explanations: [{ id: 'warning:o1', text: 'La pérdida de esta Opción no tiene techo claro.' }] };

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

describe('requestExplanations (proxy client)', () => {
  it('rejects non-https:// endpoints without calling fetch', async () => {
    const fetchFn = fetchReturning(200, JSON.stringify({ result: VALID_RESULT }));
    for (const endpoint of ['http://proxy.example.test/explain', 'proxy.example.test', 'HTTP://x', '']) {
      await expect(requestExplanations(INPUT, options(fetchFn, { endpoint }))).resolves.toEqual({
        ok: false,
        code: 'insecure_endpoint',
      });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('validates the input before sending', async () => {
    const fetchFn = fetchReturning(200, '{}');
    await expect(requestExplanations({ ...INPUT, items: [] }, options(fetchFn))).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends POST with token and the normalized request and returns the validated result', async () => {
    const fetchFn = fetchReturning(200, JSON.stringify({ result: VALID_RESULT }));
    await expect(requestExplanations(INPUT, options(fetchFn))).resolves.toEqual({ ok: true, result: VALID_RESULT });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(init.body)).toEqual(INPUT);
  });

  it.each([
    [429, 'rate_limited'],
    [401, 'unauthorized'],
    [400, 'invalid_input'],
    [413, 'invalid_input'],
    [500, 'server_error'],
    [502, 'server_error'],
    [504, 'server_error'],
  ])('HTTP %s -> %s', async (status, code) => {
    await expect(requestExplanations(INPUT, options(fetchReturning(status, '{"error":"x"}')))).resolves.toEqual({
      ok: false,
      code,
    });
  });

  it.each([
    ['broken JSON', '{'],
    ['no result', JSON.stringify({ data: VALID_RESULT })],
    ['the crisis body, only valid for the extraction', '{"crisisSignal":true}'],
    ['extra key next to result', JSON.stringify({ result: VALID_RESULT, class: 'canica' })],
    ['unrequested id', JSON.stringify({ result: { explanations: [{ id: 'warning:o2', text: 'x' }] } })],
    ['text with a number', JSON.stringify({ result: { explanations: [{ id: 'warning:o1', text: 'Un 70% falla.' }] } })],
  ])('invalid 200 response (%s) -> invalid_response', async (_name, body) => {
    await expect(requestExplanations(INPUT, options(fetchReturning(200, body)))).resolves.toEqual({
      ok: false,
      code: 'invalid_response',
    });
  });

  it('fetch that throws -> network (never throws)', async () => {
    const fetchFn = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => {
      throw new Error('offline');
    });
    await expect(requestExplanations(INPUT, options(fetchFn))).resolves.toEqual({ ok: false, code: 'network' });
  });

  it('fetch that does not respond -> timeout', async () => {
    const fetchFn = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(() => new Promise(() => undefined));
    await expect(requestExplanations(INPUT, options(fetchFn, { timeoutMs: 5 }))).resolves.toEqual({
      ok: false,
      code: 'timeout',
    });
    expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
