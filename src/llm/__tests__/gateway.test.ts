// Injectable extraction gateway (D9): composes URL + token + fetch + client. No real network:
// `fetch` is a double and the URL is fictitious.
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
  it('scenario 8: no endpoint -> not_configured, without generating a token or calling fetch', async () => {
    const fetchFn = okFetch();
    const extract = createExtractDilemma({ getEndpoint: () => null, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('the default configuration (app.json without extractionEndpoint) gives not_configured', async () => {
    const fetchFn = okFetch();
    await expect(createExtractDilemma({ fetchFn })(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('http:// endpoint -> insecure_endpoint without fetch', async () => {
    const fetchFn = okFetch();
    const extract = createExtractDilemma({ getEndpoint: () => 'http://proxy.example.test/extract', fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('scenario 7: generates and stores the token, sends it as Bearer and reuses it; deleteAllData erases it', async () => {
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

  it('AsyncStorage failure -> token_unavailable without fetch', async () => {
    const fetchFn = okFetch();
    const spy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage'));
    const extract = createExtractDilemma({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(fetchFn).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('propagates the client codes (network down -> network)', async () => {
    const fetchFn = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(() => Promise.reject(new Error('offline')));
    const extract = createExtractDilemma({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'network' });
  });
});

describe('getExtractDilemma / setExtractDilemma', () => {
  it('replaces the active extraction and restores it without an argument', async () => {
    const original = getExtractDilemma();
    const fake: ExtractDilemma = jest.fn(async () => ({ ok: false, code: 'rate_limited' }) as const);
    setExtractDilemma(fake);
    expect(getExtractDilemma()).toBe(fake);
    setExtractDilemma();
    expect(getExtractDilemma()).toBe(original);
  });

  it('the default extraction does not use the network without a configured endpoint', async () => {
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
