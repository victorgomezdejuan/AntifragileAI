// llm-explanations (D10–D11), wired after integrating llm-facts-prefill: the gateway composes the
// `app.json` URL (`expo.extra.explanationEndpoint`), the anonymous installation token (shared with
// extraction), `fetch` and the client, with the same pattern as `createExtractDilemma`. No real
// network: `fetch` is a double and the URL is fictitious.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getDatabase, initDatabase, resetDatabaseForTests } from '@/db';
import {
  createExplainEvaluation,
  createExtractDilemma,
  getExplainEvaluation,
  getExplanationEndpoint,
  INSTALLATION_TOKEN_KEY,
  notConfiguredExplainEvaluation,
  parseExplanationRequest,
  setExplainEvaluation,
  type ExplainEvaluation,
  type ExplanationRequest,
} from '@/llm';
import { deleteAllData } from '@/privacy';

import { createFakeProxyFetch, fakeToken, reply, TOKEN_ENDPOINT } from '../testing/fakeProxyFetch';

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

const okProxy = () => createFakeProxyFetch(async () => reply(200, { result: RESULT }));
const URLS = { getEndpoint: () => ENDPOINT, getIssuanceEndpoint: () => TOKEN_ENDPOINT };

describe('explanations gateway', () => {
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

  it('defaults to the real one and, without a URL in app.json (today), responds not_configured without token or fetch', async () => {
    expect(getExplanationEndpoint()).toBeNull();
    expect(getExplainEvaluation()).not.toBe(notConfiguredExplainEvaluation);
    await expect(getExplainEvaluation()(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('setExplainEvaluation replaces the active gateway and without an argument restores the real one', async () => {
    const real = getExplainEvaluation();
    const double: ExplainEvaluation = jest.fn(async () => ({ ok: true as const, result: RESULT }));
    setExplainEvaluation(double);
    await expect(getExplainEvaluation()(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    setExplainEvaluation();
    expect(getExplainEvaluation()).toBe(real);
  });

  it('notConfiguredExplainEvaluation (double) responds not_configured without network', async () => {
    await expect(notConfiguredExplainEvaluation(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['getEndpoint', 'getIssuanceEndpoint'])('without %s: not_configured without any request', async (key) => {
    const fetchFn = jest.fn();
    const explain = createExplainEvaluation({ ...URLS, [key]: () => null, fetchFn });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });

  it('if reading the URL throws: not_configured without network', async () => {
    const fetchFn = jest.fn();
    const explain = createExplainEvaluation({
      ...URLS,
      getEndpoint: () => {
        throw new Error('x');
      },
      fetchFn,
    });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('token unavailable (invalid response or AsyncStorage fails): token_unavailable and the content is not sent', async () => {
    const { fetchFn, content } = createFakeProxyFetch(async () => reply(200, { result: RESULT }), async () => reply(200, 'x'));
    const explain = createExplainEvaluation({ ...URLS, fetchFn });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });

    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage'));
    await expect(explain(REQUEST)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(content).not.toHaveBeenCalled();
  });

  it('with URL: uses the client with the persistent token (the same as extraction) and the injected fetch', async () => {
    const { fetchFn, content, token, bearer } = okProxy();
    const explain = createExplainEvaluation({ ...URLS, fetchFn });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    expect(content).toHaveBeenCalledTimes(2);
    expect(content.mock.calls[0][0]).toBe(ENDPOINT);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(fakeToken(1));
    expect([bearer(0), bearer(1)]).toEqual([fakeToken(1), fakeToken(1)]);

    // Extraction reuses the same installation token.
    const extraction = { ...URLS, getEndpoint: () => 'https://proxy.example.test/extract', fetchFn };
    await createExtractDilemma(extraction)({ language: 'es', text: 'Un dilema ficticio' });
    expect(bearer(2)).toBe(fakeToken(1));
    expect(token).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('extraction and explanation running together share one issuance', async () => {
    const { fetchFn, token, bearer } = okProxy();
    await Promise.all([
      createExplainEvaluation({ ...URLS, fetchFn })(REQUEST),
      createExtractDilemma({ ...URLS, fetchFn })({ language: 'es', text: 'Un dilema ficticio' }),
    ]);
    expect(token).toHaveBeenCalledTimes(1);
    expect([bearer(0), bearer(1)]).toEqual([fakeToken(1), fakeToken(1)]);
  });

  it('with an http:// URL: insecure_endpoint without calling fetch', async () => {
    const fetchFn = jest.fn();
    const insecure = createExplainEvaluation({ ...URLS, getEndpoint: () => 'http://proxy.example.test', fetchFn });
    await expect(insecure(REQUEST)).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('uses platformFetch (the global fetch) by default when there is a URL', async () => {
    const { fetchFn, token, content } = okProxy();
    global.fetch = fetchFn as unknown as typeof fetch;
    const explain = createExplainEvaluation(URLS);
    await expect(explain(REQUEST)).resolves.toEqual({ ok: true, result: RESULT });
    expect([token.mock.calls.length, content.mock.calls.length]).toEqual([1, 1]);
  });

  it('deleteAllData erases the token: the next explanation uses a new one', async () => {
    const { fetchFn, bearer } = okProxy();
    const explain = createExplainEvaluation({ ...URLS, fetchFn });
    await explain(REQUEST);

    resetDatabaseForTests();
    await initDatabase();
    await deleteAllData();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();

    await explain(REQUEST);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(fakeToken(2));
    expect(bearer(1)).toBe(fakeToken(2));
    await getDatabase().close();
    resetDatabaseForTests();
  });
});
