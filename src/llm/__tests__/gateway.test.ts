// Injectable extraction gateway (D9): composes URL + token + fetch + client. No real network:
// `fetch` is a double and the URL is fictitious.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getDatabase, initDatabase, resetDatabaseForTests } from '@/db';
import {
  createExtractDilemma,
  getExtractDilemma,
  INSTALLATION_TOKEN_KEY,
  setExtractDilemma,
  type ExtractDilemma,
  type ExtractionRequest,
} from '@/llm';
import { deleteAllData } from '@/privacy';

import { createFakeProxyFetch, fakeToken, reply, TOKEN_ENDPOINT } from '../testing/fakeProxyFetch';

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

const okProxy = () => createFakeProxyFetch(async () => reply(200, BODY));
const URLS = { getEndpoint: () => ENDPOINT, getIssuanceEndpoint: () => TOKEN_ENDPOINT };

beforeEach(async () => {
  await AsyncStorage.clear();
});

afterEach(() => {
  setExtractDilemma();
});

describe('createExtractDilemma', () => {
  it.each(['getEndpoint', 'getIssuanceEndpoint'])('scenario 8: without %s -> not_configured, without any request', async (key) => {
    const fetchFn = jest.fn();
    const extract = createExtractDilemma({ ...URLS, [key]: () => null, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('the default configuration (app.json without extractionEndpoint) gives not_configured', async () => {
    const fetchFn = jest.fn();
    await expect(createExtractDilemma({ fetchFn })(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('http:// endpoint -> insecure_endpoint without fetch', async () => {
    const fetchFn = jest.fn();
    const extract = createExtractDilemma({ ...URLS, getEndpoint: () => 'http://proxy.example.test/extract', fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('scenario 7: requests and stores the token, sends it as Bearer and reuses it; deleteAllData erases it', async () => {
    const { fetchFn, content, token, bearer } = okProxy();
    const extract = createExtractDilemma({ ...URLS, fetchFn });

    const first = await extract(REQUEST);
    expect(first.ok).toBe(true);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(fakeToken(1));
    expect(content.mock.calls[0][0]).toBe(ENDPOINT);
    expect(bearer(0)).toBe(fakeToken(1));
    expect(JSON.parse(content.mock.calls[0][1].body)).toEqual(REQUEST);
    // The token request carries nothing about the Dilemma.
    expect(token.mock.calls[0][1].body).toBe('');

    await extract(REQUEST);
    expect(bearer(1)).toBe(fakeToken(1));
    expect(token).toHaveBeenCalledTimes(1);

    resetDatabaseForTests();
    await initDatabase();
    await deleteAllData();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();

    await extract(REQUEST);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(fakeToken(2));
    expect(bearer(2)).toBe(fakeToken(2));
    await getDatabase().close();
    resetDatabaseForTests();
  });

  it('AsyncStorage failure -> token_unavailable without fetch', async () => {
    const fetchFn = jest.fn();
    const spy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage'));
    const extract = createExtractDilemma({ ...URLS, fetchFn });
    await expect(extract(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(fetchFn).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('propagates the client codes (network down -> network)', async () => {
    const { fetchFn } = createFakeProxyFetch(() => Promise.reject(new Error('offline')));
    const extract = createExtractDilemma({ ...URLS, fetchFn });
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
