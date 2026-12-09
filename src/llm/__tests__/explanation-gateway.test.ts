// llm-explanations (D10–D11), cableada tras integrar llm-facts-prefill: la puerta compone la URL de
// `app.json` (`expo.extra.explanationEndpoint`), el token anónimo de instalación (compartido con la
// extracción), el `fetch` y el cliente, con el mismo patrón que `createExtractDilemma`. Sin red real:
// el `fetch` es un doble y la URL es ficticia.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getDatabase, initDatabase, resetDatabaseForTests } from '@/db';
import {
  createExplainEvaluation,
  createExtractDilemma,
  getExplainEvaluation,
  getExplanationEndpoint,
  INSTALLATION_TOKEN_KEY,
  INSTALLATION_TOKEN_PATTERN,
  notConfiguredExplainEvaluation,
  parseExplanationRequest,
  setExplainEvaluation,
  type ClientFetch,
  type ExplainEvaluation,
  type ExplanationRequest,
} from '@/llm';
import { deleteAllData } from '@/privacy';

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

const ENDPOINT = 'https://proxy.example.test/explain';
const RESULT = { explanations: [{ id: 'warning:o1', text: 'The loss of moving has no clear ceiling.' }] };

type FetchMock = jest.Mock<ReturnType<ClientFetch>, Parameters<ClientFetch>>;
const okFetch = (): FetchMock =>
  jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ result: RESULT }),
  }));
const bearer = (fetchFn: FetchMock, call: number) => fetchFn.mock.calls[call][1].headers.authorization;

describe('puerta de explicaciones', () => {
  const realFetch = global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(async () => {
    await AsyncStorage.clear();
    fetchSpy = jest.fn(() => Promise.reject(new Error('offline')));
    global.fetch = fetchSpy;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    setExplainEvaluation();
    global.fetch = realFetch;
  });

  it('por defecto es la real y, sin URL en app.json (hoy), responde not_configured sin token ni fetch', async () => {
    expect(getExplanationEndpoint()).toBeNull();
    expect(getExplainEvaluation()).not.toBe(notConfiguredExplainEvaluation);
    await expect(getExplainEvaluation()(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('setExplainEvaluation sustituye la puerta activa y sin argumento restaura la real', async () => {
    const real = getExplainEvaluation();
    const double: ExplainEvaluation = jest.fn(async () => ({ ok: true as const, result: RESULT }));
    setExplainEvaluation(double);
    await expect(getExplainEvaluation()(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    setExplainEvaluation();
    expect(getExplainEvaluation()).toBe(real);
  });

  it('notConfiguredExplainEvaluation (doble) responde not_configured sin red', async () => {
    await expect(notConfiguredExplainEvaluation(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sin endpoint: not_configured sin generar token ni llamar a fetch', async () => {
    const fetchFn = okFetch();
    const generateToken = jest.fn(() => 'install_token_ABCDEFGHIJKLMNOP_0123');
    const explain = createExplainEvaluation({ getEndpoint: () => null, generateToken, fetchFn });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(generateToken).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('si leer la URL lanza: not_configured sin red', async () => {
    const fetchFn = okFetch();
    const explain = createExplainEvaluation({
      getEndpoint: () => {
        throw new Error('x');
      },
      fetchFn,
    });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('token no disponible (generador inválido o AsyncStorage falla): token_unavailable sin red', async () => {
    const fetchFn = okFetch();
    const invalid = createExplainEvaluation({ getEndpoint: () => ENDPOINT, generateToken: () => 'short', fetchFn });
    await expect(invalid(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });

    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage'));
    const failing = createExplainEvaluation({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(failing(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('con URL: usa el cliente con el token persistente (el mismo que la extracción) y el fetch inyectado', async () => {
    const fetchFn = okFetch();
    const explain = createExplainEvaluation({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[0][0]).toBe(ENDPOINT);
    const token = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
    expect(token).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(bearer(fetchFn, 0)).toBe(`Bearer ${token}`);
    expect(bearer(fetchFn, 1)).toBe(`Bearer ${token}`);

    // La extracción reutiliza el mismo token de instalación.
    const extractFetch: FetchMock = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({
      status: 500,
      text: async () => '',
    }));
    await createExtractDilemma({ getEndpoint: () => 'https://proxy.example.test/extract', fetchFn: extractFetch })({
      language: 'es',
      text: 'Un dilema ficticio',
    });
    expect(bearer(extractFetch, 0)).toBe(`Bearer ${token}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('con URL http://: insecure_endpoint sin llamar a fetch', async () => {
    const fetchFn = okFetch();
    const insecure = createExplainEvaluation({ getEndpoint: () => 'http://proxy.example.test', fetchFn });
    await expect(insecure(REQUEST)).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('por defecto usa platformFetch (el fetch global) cuando hay URL', async () => {
    const globalFetch = jest.fn(async () => ({ status: 200, text: async () => JSON.stringify({ result: RESULT }) }));
    global.fetch = globalFetch as unknown as typeof fetch;
    const explain = createExplainEvaluation({ getEndpoint: () => ENDPOINT });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    expect(globalFetch).toHaveBeenCalledTimes(1);
  });

  it('deleteAllData borra el token: la siguiente explicación usa uno nuevo', async () => {
    const fetchFn = okFetch();
    const explain = createExplainEvaluation({ getEndpoint: () => ENDPOINT, fetchFn });
    await explain(REQUEST);
    const before = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);

    resetDatabaseForTests();
    await initDatabase();
    await deleteAllData();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();

    await explain(REQUEST);
    const after = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
    expect(after).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(after).not.toBe(before);
    expect(bearer(fetchFn, 1)).toBe(`Bearer ${after}`);
    await getDatabase().close();
    resetDatabaseForTests();
  });
});
