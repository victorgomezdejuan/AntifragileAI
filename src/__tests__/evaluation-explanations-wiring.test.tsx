// llm-explanations tras integrar llm-facts-prefill: la puerta por defecto `getExplainEvaluation()` es
// la real (URL de `app.json` -> `expo.extra.explanationEndpoint`, token anónimo de instalación y
// `platformFetch`). Aquí no se sustituye la puerta: solo se fija la URL en `Constants` y se cambia el
// `fetch` global por un doble (sin red real ni key).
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
  INSTALLATION_TOKEN_PATTERN,
  notConfiguredExplainEvaluation,
  setExplainEvaluation,
} from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const TEXT = '¿Dejo la consultora para abrir una cafetería con Marta?';
const OPTION = 'Abrir la cafetería';
const ENDPOINT = 'https://proxy.example.test/explain';
const clock = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

/** Ventana firme, cóncava firme y Via Negativa firme. */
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
};
/** Canica convexa con Lindy por duda. */
const STATUS_QUO: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: 'unknown',
  longStandingAlternativeExists: true,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
};

const LLM_WARNING = 'Abrir la cafetería con Marta puede costarte más de lo que te devuelve: la pérdida no tiene un techo claro.';
const LLM_VIA = 'Abrir la cafetería suma un local, un préstamo y una sociedad. Pregúntate qué podrías quitar primero.';
const NOTE = 'Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian.';
const TEMPLATE_WARNING = `«${OPTION}» tiene un perfil cóncavo: la pérdida máxima no está acotada o hay riesgo de Ruina. Lo que puedes perder pesa más que lo que puedes ganar.`;
const TEMPLATE_VIA = 'Esta Opción añade complejidad y hay una vía por sustracción. ¿Qué puedes quitar primero?';

const PROXY_BODY = JSON.stringify({
  result: {
    explanations: [
      { id: 'warning:o1', text: LLM_WARNING },
      { id: 'signal:o1:via_negativa', text: LLM_VIA },
    ],
  },
});

type FetchArgs = [string, { method: string; headers: Record<string, string>; body: string }];
const realFetch = global.fetch;
let fetchMock: jest.Mock<Promise<{ status: number; text: () => Promise<string> }>, FetchArgs>;

// `Constants.expoConfig` no es configurable: se sirve un `extra` mutable sobre el módulo real.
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
  // La puerta activa es la real (por defecto); ningún test la sustituye.
  setExplainEvaluation();
  fetchMock = jest.fn<ReturnType<typeof fetchMock>, FetchArgs>(async () => ({ status: 200, text: async () => PROXY_BODY }));
  global.fetch = fetchMock as unknown as typeof fetch;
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

describe('puerta de explicaciones cableada por defecto (URL de app.json + token + platformFetch)', () => {
  it('sin explanationEndpoint: plantillas, sin nota, sin fetch, sin token y la reserva se libera', async () => {
    // Ni siquiera la URL de extracción activa las explicaciones: cada endpoint tiene su clave.
    setExtra({ extractionEndpoint: 'https://proxy.example.test/extract' });
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await settle();

    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE_WARNING);
    expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain(TEMPLATE_VIA);
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
    expect(await explanationRow(id)).toBeNull();
  });

  it('con explanationEndpoint: texto del LLM vía platformFetch con el token anónimo, una sola llamada por confirmación', async () => {
    setExtra({ explanationEndpoint: ` ${ENDPOINT} ` });
    const { id, cafe, sq } = await seed();
    await openEvaluation(id);

    expect(await screen.findByText(NOTE)).toBeTruthy();
    expect(within(`evaluation-warning-${cafe}`)).toContain(LLM_WARNING);
    expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain(LLM_VIA);
    expect(screen.queryByText(TEMPLATE_WARNING)).toBeNull();
    expect(await explanationRow(id)).toEqual({ state: 'ready' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    const token = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
    expect(token).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(init.headers.authorization).toBe(`Bearer ${token}`);
    const body = JSON.parse(init.body) as { text: string; items: { id: string }[] };
    expect(body.text).toBe(TEXT);
    expect(body.items.map((item) => item.id)).toEqual(['warning:o1', 'signal:o1:via_negativa', 'signal:o2:lindy']);
    expect(init.body).not.toMatch(/"(optionId|dilemmaId)"/);

    // Reabrir no vuelve a llamar (caché de la confirmación actual).
    await closeEvaluation();
    await openEvaluation(id);
    expect(await screen.findByText(NOTE)).toBeTruthy();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Reconfirmar los Hechos habilita una (y solo una) llamada más, con el mismo token.
    await closeEvaluation();
    clock.advanceBy(60_000);
    await confirmFacts(db(), clock, id, { [cafe]: CAFE, [sq]: STATUS_QUO });
    await openEvaluation(id);
    await screen.findByText(NOTE);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].headers.authorization).toBe(`Bearer ${token}`);
  });

  it('con explanationEndpoint http:// no llama a fetch y deja plantillas (insecure_endpoint libera la reserva)', async () => {
    setExtra({ explanationEndpoint: 'http://proxy.example.test/explain' });
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await settle();
    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE_WARNING);
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await explanationRow(id)).toBeNull();
  });

  it('la puerta activa por defecto es la real (no el doble sin red)', () => {
    expect(getExplainEvaluation()).not.toBe(notConfiguredExplainEvaluation);
  });
});
