// proxy-abuse-hardening: the real gateways of the app against the real Worker and object, wired in
// memory (`fetchFn` calls the Worker). Only the provider is a double.
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  createExplainEvaluation,
  createExtractDilemma,
  INSTALLATION_TOKEN_KEY,
  type ClientFetch,
  type ExplanationRequest,
} from '../../src/llm';
import { createFakeObjectStorage, type FakeObjectStorage } from '../testing/fakeObjectStorage';
import {
  decisionText,
  DILEMMA_TEXT_ES,
  explanationRequestJson,
  fakeFetch,
  fixtureText,
  TEST_CHECK_ENV,
  TEST_SIGNING_KEY,
} from '../testing/fakes';
import type { ObjectNamespace, WorkerEnv } from '../worker/platform';
import { ProxyObject } from '../worker/proxyObject';
import { createWorkerFetch, euObject } from '../worker/router';
import { TOKEN_LIFETIME_MS } from '../worker/tokenAuthority';

const ORIGIN = 'https://proxy.example.test';
const OLD_UUID = '6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const EXTRACTION = { language: 'es', text: DILEMMA_TEXT_ES } as const;
const EXPLANATION = explanationRequestJson('es') as unknown as ExplanationRequest;

describe('installation token between the app and the proxy', () => {
  let storage: FakeObjectStorage;
  let clock: number;
  let env: Record<string, string>;
  let sent: { path: string; authorization: string | null; status: number }[];
  let extractionProvider = fakeFetch(200, fixtureText('valid-es.json'));
  const explanationProvider = fakeFetch(200, fixtureText('explanation-valid-es.json'));

  const fetchFn: ClientFetch = async (url, init) => {
    const provider = url.endsWith('/v1/explain') ? explanationProvider : extractionProvider;
    // A new object per request over the same store: nothing may depend on its memory.
    const object = new ProxyObject({ storage }, env, { fetchFn: provider, now: () => clock });
    const namespace: ObjectNamespace = {
      jurisdiction: () => namespace,
      idFromName: (name) => name,
      get: () => ({ fetch: (internal, forwarded) => object.fetch(new Request(internal, forwarded)) }),
    };
    const request = new Request(url, { ...init, headers: { ...init.headers, 'cf-connecting-ip': '2001:db8::1' } });
    const response = await createWorkerFetch(euObject)(request, { ...env, LLM_PROXY: namespace } as WorkerEnv);
    sent.push({ path: new URL(url).pathname, authorization: init.headers.authorization ?? null, status: response.status });
    return { status: response.status, text: () => response.text() };
  };
  const urls = { getIssuanceEndpoint: () => `${ORIGIN}/v1/token`, fetchFn };
  const extract = createExtractDilemma({ ...urls, getEndpoint: () => `${ORIGIN}/v1/extract` });
  const explain = createExplainEvaluation({ ...urls, getEndpoint: () => `${ORIGIN}/v1/explain` });
  const trace = () => sent.map(({ path, status }) => `${path} ${status}`);
  const stored = () => AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    storage = createFakeObjectStorage();
    clock = 1_700_000_000_000;
    sent = [];
    env = {
      ANTHROPIC_API_KEY: 'test-key',
      RATE_LIMIT_HMAC_KEY: 'test-hmac-key-0123456789-0123456789',
      TOKEN_SIGNING_KEY: TEST_SIGNING_KEY,
      DAILY_CALL_CAP: '200',
    };
    extractionProvider = fakeFetch(200, fixtureText('valid-es.json'));
    explanationProvider.calls.length = 0;
  });

  afterEach(() => jest.restoreAllMocks());

  it('first use: a token, then the extraction; the explanation reuses it', async () => {
    expect((await extract(EXTRACTION)).ok).toBe(true);
    expect((await explain(EXPLANATION)).ok).toBe(true);
    expect(trace()).toEqual(['/v1/token 200', '/v1/extract 200', '/v1/explain 200']);
    expect(sent.map(({ authorization }) => authorization)).toEqual([
      null,
      `Bearer ${await stored()}`,
      `Bearer ${await stored()}`,
    ]);
  });

  it('the UUID of an older build is replaced and never sent', async () => {
    await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, OLD_UUID);
    expect((await extract(EXTRACTION)).ok).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(OLD_UUID);
    expect(await stored()).not.toBe(OLD_UUID);
  });

  it.each([
    ['30 days later', () => (clock += TOKEN_LIFETIME_MS)],
    ['after rotating the signing key', () => (env = { ...env, TOKEN_SIGNING_KEY: `${TEST_SIGNING_KEY}-rotated` })],
  ])('%s the app renews the token and the provider is called once per request', async (_name, change) => {
    await extract(EXTRACTION);
    const first = await stored();
    sent = [];
    change();
    expect((await explain(EXPLANATION)).ok).toBe(true);
    expect(trace()).toEqual(['/v1/explain 401', '/v1/token 200', '/v1/explain 200']);
    expect(await stored()).not.toBe(first);
    expect(explanationProvider.calls).toHaveLength(1);
  });

  it('the cap reaches the app as daily_cap_reached, without calling the provider or renewing', async () => {
    env = { ...env, DAILY_CALL_CAP: '1' };
    expect((await extract(EXTRACTION)).ok).toBe(true);
    await expect(explain(EXPLANATION)).resolves.toEqual({ ok: false, code: 'daily_cap_reached' });
    await expect(extract(EXTRACTION)).resolves.toEqual({ ok: false, code: 'daily_cap_reached' });
    expect(extractionProvider.calls.length + explanationProvider.calls.length).toBe(1);
    expect(trace().filter((line) => line.startsWith('/v1/token'))).toHaveLength(1);
  });

  it('crisis-second-detector: a flag of the check reaches the app as crisis_signal; the explanations do not ask', async () => {
    const { ANTHROPIC_API_KEY: _unused, ...rest } = env;
    env = { ...rest, ...TEST_CHECK_ENV };
    extractionProvider = fakeFetch(200, decisionText(0.9));
    await expect(extract(EXTRACTION)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(extractionProvider.calls.map(({ url }) => url)).toEqual(['https://provider.example.test/v1/decisions']);
    expect((await explain(EXPLANATION)).ok).toBe(true);
    expect(explanationProvider.calls.map(({ url }) => url)).toEqual(['https://provider.example.test/v1/messages']);
  });

  it('a misconfigured proxy issues nothing: token_unavailable, and the content is not sent', async () => {
    env = { ...env, TOKEN_SIGNING_KEY: 'short' };
    await expect(extract(EXTRACTION)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(trace()).toEqual(['/v1/token 500']);
    expect(await stored()).toBeNull();
  });
});
