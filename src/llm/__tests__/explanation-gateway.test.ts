// llm-explanations (D10–D11): puerta inyectable. Por defecto no hay proxy configurado en esta base:
// `not_configured` sin red.
import {
  createExplainEvaluation,
  getExplainEvaluation,
  notConfiguredExplainEvaluation,
  parseExplanationRequest,
  setExplainEvaluation,
  type ClientFetch,
  type ExplainEvaluation,
  type ExplanationRequest,
} from '@/llm';

const REQUEST: ExplanationRequest = (() => {
  const parsed = parseExplanationRequest({
    language: 'en',
    text: 'A fictional dilemma',
    options: [{ key: 'o1', description: 'Move', isStatusQuo: false, class: 'ventana', profile: 'concave' }],
    items: [{ id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false }],
  });
  if (!parsed.ok) throw new Error(parsed.code);
  return parsed.value;
})();

const TOKEN = 'install_token_ABCDEFGHIJKLMNOP_0123';
const RESULT = { explanations: [{ id: 'warning:o1', text: 'The loss of moving has no clear ceiling.' }] };

const okFetch = () =>
  jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ result: RESULT }),
  }));

describe('puerta de explicaciones', () => {
  const realFetch = global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    fetchSpy = jest.fn(() => Promise.reject(new Error('offline')));
    global.fetch = fetchSpy;
  });

  afterEach(() => {
    setExplainEvaluation(notConfiguredExplainEvaluation);
    global.fetch = realFetch;
  });

  it('por defecto responde not_configured sin usar fetch', async () => {
    expect(getExplainEvaluation()).toBe(notConfiguredExplainEvaluation);
    await expect(getExplainEvaluation()(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('setExplainEvaluation sustituye la puerta activa', async () => {
    const double: ExplainEvaluation = jest.fn(async () => ({ ok: true as const, result: RESULT }));
    setExplainEvaluation(double);
    await expect(getExplainEvaluation()(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
  });

  type Source = () => string | null | Promise<string | null>;
  const failingToken: Source = async () => {
    throw new Error('x');
  };
  it.each<[string, Source, Source]>([
    ['sin URL', () => null, () => TOKEN],
    ['sin token', () => 'https://proxy.example.test/explain', async () => null],
    ['token que lanza', () => 'https://proxy.example.test/explain', failingToken],
  ])('createExplainEvaluation %s -> not_configured sin red', async (_name, getEndpoint, getInstallationToken) => {
    const fetchFn = okFetch();
    const explain = createExplainEvaluation({ getEndpoint, getInstallationToken, fetchFn });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('createExplainEvaluation con URL y token usa el cliente (https) y el fetch inyectado', async () => {
    const fetchFn = okFetch();
    const explain = createExplainEvaluation({
      getEndpoint: () => 'https://proxy.example.test/explain',
      getInstallationToken: async () => TOKEN,
      fetchFn,
    });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const insecure = createExplainEvaluation({ getEndpoint: () => 'http://proxy.example.test', getInstallationToken: () => TOKEN, fetchFn });
    await expect(insecure(REQUEST)).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
