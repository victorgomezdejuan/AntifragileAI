// llm-explanations after integrating llm-facts-prefill: the default gateway `getExplainEvaluation()` is
// the real one (URLs from `app.json` -> `expo.extra`, installation token issued by the proxy and
// `platformFetch`). The gateway is not replaced here: only the URLs are set in `Constants` and the global
// `fetch` is swapped for a double (no real network, no key).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import {
  getExplainEvaluation,
  INSTALLATION_TOKEN_KEY,
  notConfiguredExplainEvaluation,
  setExplainEvaluation,
  TOKEN_TIMEOUT_MS,
} from '@/llm';
import { createFakeProxyFetch, fakeToken, reply, TOKEN_ENDPOINT, type FakeProxyFetch } from '@/llm/testing/fakeProxyFetch';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const TEXT = '¿Dejo la consultora para abrir una cafetería con Marta?';
const OPTION = 'Abrir la cafetería';
const ENDPOINT = 'https://proxy.example.test/explain';
const clock = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

/** Firm Ventana, firm concave and firm Via Negativa. */
const CAFE: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'open',
  addsComplexity: true,
  subtractiveAlternativeExists: true,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
};
/** Convex Canica with Lindy by doubt. */
const STATUS_QUO: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  harmAccelerates: false,
  upsideShape: 'open',
  gainsFromVariability: true,
  addsComplexity: false,
  reliesOnUntestedNovelty: 'unknown',
  longStandingAlternativeExists: true,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
};

const LLM_WARNING = 'Abrir la cafetería con Marta puede costarte más de lo que te devuelve: la pérdida no tiene un techo claro.';
const LLM_VIA = 'Abrir la cafetería suma un local, un préstamo y una sociedad. Pregúntate qué podrías quitar primero.';
const NOTE = 'Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian.';
const TEMPLATE_WARNING = `«${OPTION}» tiene un perfil cóncavo: hay riesgo de Ruina, la pérdida máxima no está acotada o el daño crece más deprisa que el revés. Los imprevistos te perjudican más de lo que te benefician.`;
const TEMPLATE_VIA = 'Esta Opción añade complejidad y hay una vía por sustracción. ¿Qué puedes quitar primero?';

const PROXY_BODY = JSON.stringify({
  result: {
    explanations: [
      { id: 'warning:o1', text: LLM_WARNING },
      { id: 'signal:o1:via_negativa', text: LLM_VIA },
    ],
  },
});

const realFetch = global.fetch;
let proxy: FakeProxyFetch;
const requests = () => proxy.token.mock.calls.length + proxy.content.mock.calls.length;

// `Constants.expoConfig` is not configurable: a mutable `extra` is served on top of the real module.
const mockExtra: { current: Record<string, unknown> | undefined } = { current: undefined };
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  const base = actual.default;
  const constants = Object.create(base, {
    expoConfig: { get: () => ({ ...base.expoConfig, extra: mockExtra?.current }) },
  });
  return { __esModule: true, ...actual, default: constants };
});

const setExtra = (extra: Record<string, unknown> | undefined) => {
  mockExtra.current = extra;
};

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  // The active gateway is the real one (default); no test replaces it.
  setExplainEvaluation();
  proxy = createFakeProxyFetch(async () => reply(200, PROXY_BODY));
  global.fetch = proxy.fetchFn as unknown as typeof fetch;
});

afterEach(() => {
  mockExtra.current = undefined;
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' ? children : '';
const within = (testID: string) =>
  flatten(
    screen.container
      .queryAll((node) => node.type === 'Text')
      .filter((node) => {
        let current: typeof node | null = node;
        while (current) {
          if (current.props.testID === testID) return true;
          current = current.parent;
        }
        return false;
      })
      .map((node) => flatten(node.props.children)),
  );
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(100);
  });
const explanationRow = (id: number) =>
  db().getFirst<{ state: string }>('SELECT state FROM evaluation_explanation WHERE dilemma_id = ?', [id]);

async function seed() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
  const id = await createDraft(db(), clock, { text: TEXT, archetype: null, options: [OPTION], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  const ids = { cafe: draft.options[0].id, sq: draft.statusQuo!.id };
  await confirmFacts(db(), clock, id, { [ids.cafe]: CAFE, [ids.sq]: STATUS_QUO });
  return { id, ...ids };
}

async function openEvaluation(id: number) {
  await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
}

async function closeEvaluation() {
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/'));
}

describe('explanations gateway wired by default (app.json URL + token + platformFetch)', () => {
  it('without explanationEndpoint: templates, no note, no fetch, no token and the reservation is released', async () => {
    // Not even the extraction URL enables explanations: each endpoint has its own key.
    setExtra({ extractionEndpoint: 'https://proxy.example.test/extract', tokenEndpoint: TOKEN_ENDPOINT });
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await settle();

    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE_WARNING);
    expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain(TEMPLATE_VIA);
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(requests()).toBe(0);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
    expect(await explanationRow(id)).toBeNull();
  });

  it('with explanationEndpoint: LLM text via platformFetch with the anonymous token, a single call per confirmation', async () => {
    setExtra({ explanationEndpoint: ` ${ENDPOINT} `, tokenEndpoint: TOKEN_ENDPOINT });
    const { id, cafe, sq } = await seed();
    await openEvaluation(id);

    expect(await screen.findByText(NOTE)).toBeTruthy();
    expect(within(`evaluation-warning-${cafe}`)).toContain(LLM_WARNING);
    expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain(LLM_VIA);
    expect(screen.queryByText(TEMPLATE_WARNING)).toBeNull();
    expect(await explanationRow(id)).toEqual({ state: 'ready' });

    expect(proxy.content).toHaveBeenCalledTimes(1);
    const [url, init] = proxy.content.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(fakeToken(1));
    expect(proxy.bearer(0)).toBe(fakeToken(1));
    const body = JSON.parse(init.body) as { text: string; items: { id: string }[] };
    expect(body.text).toBe(TEXT);
    expect(body.items.map((item) => item.id)).toEqual([
      'warning:o1',
      'signal:o1:via_negativa',
      // engine-iatrogenics-signal: the concave cafe adds complexity against a convex status quo.
      'signal:o1:iatrogenics',
      'signal:o2:lindy',
    ]);
    expect(init.body).not.toMatch(/"(optionId|dilemmaId)"/);

    // Reopening does not call again (cache of the current confirmation).
    await closeEvaluation();
    await openEvaluation(id);
    expect(await screen.findByText(NOTE)).toBeTruthy();
    await settle();
    expect(proxy.content).toHaveBeenCalledTimes(1);

    // Reconfirming the Facts enables one (and only one) more call, with the same token.
    await closeEvaluation();
    clock.advanceBy(60_000);
    await confirmFacts(db(), clock, id, { [cafe]: CAFE, [sq]: STATUS_QUO });
    await openEvaluation(id);
    await screen.findByText(NOTE);
    await settle();
    expect(proxy.content).toHaveBeenCalledTimes(2);
    expect(proxy.token).toHaveBeenCalledTimes(1);
    expect(proxy.bearer(1)).toBe(fakeToken(1));
  });

  it('with an http:// explanationEndpoint it does not call fetch and keeps templates (insecure_endpoint releases the reservation)', async () => {
    setExtra({ explanationEndpoint: 'http://proxy.example.test/explain', tokenEndpoint: TOKEN_ENDPOINT });
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await settle();
    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE_WARNING);
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(requests()).toBe(0);
    expect(await explanationRow(id)).toBeNull();
  });

  it('proxy-abuse-hardening: a token request that times out keeps templates, sends no content and is retried on reopening', async () => {
    setExtra({ explanationEndpoint: ENDPOINT, tokenEndpoint: TOKEN_ENDPOINT });
    proxy = createFakeProxyFetch(
      async () => reply(200, PROXY_BODY),
      (n) => (n === 1 ? new Promise(() => undefined) : Promise.resolve(reply(200, { token: fakeToken(n) }))),
    );
    global.fetch = proxy.fetchFn as unknown as typeof fetch;
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await waitFor(() => expect(proxy.token).toHaveBeenCalledTimes(1));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(TOKEN_TIMEOUT_MS);
    });
    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE_WARNING);
    expect(proxy.content).not.toHaveBeenCalled();
    expect(await explanationRow(id)).toBeNull();

    await closeEvaluation();
    await openEvaluation(id);
    expect(await screen.findByText(NOTE)).toBeTruthy();
    expect(proxy.content).toHaveBeenCalledTimes(1);
  });

  it('the default active gateway is the real one (not the offline double)', () => {
    expect(getExplainEvaluation()).not.toBe(notConfiguredExplainEvaluation);
  });
});
