// Puerta inyectable de la extracción (D9): compone URL + token + fetch + cliente. Sin red real: el
// `fetch` es un doble y la URL es ficticia.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getDatabase, initDatabase, resetDatabaseForTests } from '@/db';
import {
  createExtractDilemma,
  getExtractDilemma,
  INSTALLATION_TOKEN_KEY,
  INSTALLATION_TOKEN_PATTERN,
  setExtractDilemma,
  type ClientFetch,
  type ExtractDilemma,
  type ExtractionRequest,
} from '@/llm';
import { deleteAllData } from '@/privacy';

const ENDPOINT = 'https://proxy.example.test/extract';
const REQUEST: ExtractionRequest = { language: 'es', text: 'Un dilema ficticio', options: ['Opción ficticia'] };
const facts = {
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: null,
  lMaxMagnitude: null,
  upsideShape: null,
  addsComplexity: false,
  subtractiveAlternativeExists: null,
  reliesOnUntestedNovelty: null,
  longStandingAlternativeExists: null,
  affectsOthers: null,
  reliesOnAdviceWithoutSkin: null,
  ruinDomains: [],
  lMaxText: '',
  upsideText: '',
};
const BODY = JSON.stringify({
  result: {
    options: [
      { description: 'Opción ficticia', isStatusQuo: false, facts },
      { description: 'Seguir como ahora', isStatusQuo: true, facts },
    ],
    candidateAssumptions: [],
    crisisSignal: false,
  },
});

type FetchMock = jest.Mock<ReturnType<ClientFetch>, Parameters<ClientFetch>>;
const okFetch = (): FetchMock =>
  jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({ status: 200, text: async () => BODY }));
const bearer = (fetchFn: FetchMock, call: number) => fetchFn.mock.calls[call][1].headers.authorization;

beforeEach(async () => {
  await AsyncStorage.clear();
});

afterEach(() => {
  setExtractDilemma();
});

describe('createExtractDilemma', () => {
  it('escenario 8: sin endpoint -> not_configured, sin generar token ni llamar a fetch', async () => {
    const fetchFn = okFetch();
    const extract = createExtractDilemma({ getEndpoint: () => null, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('la configuración por defecto (app.json sin extractionEndpoint) da not_configured', async () => {
    const fetchFn = okFetch();
    await expect(createExtractDilemma({ fetchFn })(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('endpoint http:// -> insecure_endpoint sin fetch', async () => {
    const fetchFn = okFetch();
    const extract = createExtractDilemma({ getEndpoint: () => 'http://proxy.example.test/extract', fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('escenario 7: genera y guarda el token, lo envía como Bearer y lo reutiliza; deleteAllData lo borra', async () => {
    const fetchFn = okFetch();
    const extract = createExtractDilemma({ getEndpoint: () => ENDPOINT, fetchFn });

    const first = await extract(REQUEST);
    expect(first.ok).toBe(true);
    const stored = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
    expect(stored).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(fetchFn.mock.calls[0][0]).toBe(ENDPOINT);
    expect(bearer(fetchFn, 0)).toBe(`Bearer ${stored}`);
    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual(REQUEST);

    await extract(REQUEST);
    expect(bearer(fetchFn, 1)).toBe(`Bearer ${stored}`);

    resetDatabaseForTests();
    await initDatabase();
    await deleteAllData();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();

    await extract(REQUEST);
    const regenerated = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
    expect(regenerated).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(regenerated).not.toBe(stored);
    expect(bearer(fetchFn, 2)).toBe(`Bearer ${regenerated}`);
    await getDatabase().close();
    resetDatabaseForTests();
  });

  it('fallo de AsyncStorage -> token_unavailable sin fetch', async () => {
    const fetchFn = okFetch();
    const spy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage'));
    const extract = createExtractDilemma({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(fetchFn).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('propaga los códigos del cliente (red caída -> network)', async () => {
    const fetchFn = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(() => Promise.reject(new Error('offline')));
    const extract = createExtractDilemma({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'network' });
  });
});

describe('getExtractDilemma / setExtractDilemma', () => {
  it('sustituye la extracción activa y la restaura sin argumento', async () => {
    const original = getExtractDilemma();
    const fake: ExtractDilemma = jest.fn(async () => ({ ok: false, code: 'rate_limited' }) as const);
    setExtractDilemma(fake);
    expect(getExtractDilemma()).toBe(fake);
    setExtractDilemma();
    expect(getExtractDilemma()).toBe(original);
  });

  it('la extracción por defecto no usa la red sin endpoint configurado', async () => {
    const realFetch = global.fetch;
    const fetchMock = jest.fn();
    global.fetch = fetchMock;
    try {
      await expect(getExtractDilemma()(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      global.fetch = realFetch;
    }
  });
});
