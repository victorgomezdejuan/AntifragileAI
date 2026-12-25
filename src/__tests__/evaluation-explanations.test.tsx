// llm-explanations: the Evaluation replaces the body of Warnings and Signals with LLM explanations
// (double gateway with recorded responses; no network, no key) and falls back to templates if the LLM fails.
// The LLM cannot alter class, profile, Warnings or Signals: the tree of chips and testIDs does not change.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { ENGINE_VERSION } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import {
  setExplainEvaluation,
  type ExplainEvaluation,
  type ExplainEvaluationErrorCode,
  type ExplanationRequest,
} from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const TEXT = '¿Dejo la consultora para abrir una cafetería con Marta?';
const OPTION = 'Abrir la cafetería';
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

// Recorded responses (same as the proxy fixtures): Warning and Via Negativa for o1; Lindy for o2 is omitted.
const LLM = {
  es: {
    warning: 'Abrir la cafetería con Marta puede costarte más de lo que te devuelve: la pérdida no tiene un techo claro.',
    via: 'Abrir la cafetería suma un local, un préstamo y una sociedad. Pregúntate qué podrías quitar primero.',
  },
  en: {
    warning: 'Opening the café with Marta could cost more than it returns: the loss has no clear ceiling.',
    via: 'Opening the café adds premises, a loan and a partnership. Ask what you could remove first.',
  },
} as const;
const NOTE = {
  es: 'Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian.',
  en: "Explanations written by AI from the Heuristic Engine's conclusions; the conclusions do not change.",
} as const;
const TEMPLATE = {
  warning: `«${OPTION}» tiene un perfil cóncavo: hay riesgo de Ruina, la pérdida máxima no está acotada o el daño crece más deprisa que el revés. Los imprevistos te perjudican más de lo que te benefician.`,
  via: 'Esta Opción añade complejidad y hay una vía por sustracción. ¿Qué puedes quitar primero?',
  lindyDoubt:
    'No has declarado si depende de algo nuevo sin historial o si hay una práctica longeva equivalente. Compruébalo antes de apostar por lo nuevo.',
};

type Outcome = Awaited<ReturnType<ExplainEvaluation>>;
type Gateway = jest.Mock<Promise<Outcome>, [ExplanationRequest]>;
const gateway = (outcome: (request: ExplanationRequest) => Outcome | Promise<Outcome>): Gateway =>
  jest.fn<Promise<Outcome>, [ExplanationRequest]>(async (request) => outcome(request));
const recorded = (): Gateway =>
  gateway((request) => ({
    ok: true,
    result: {
      explanations: [
        { id: 'warning:o1', text: LLM[request.language].warning },
        { id: 'signal:o1:via_negativa', text: LLM[request.language].via },
      ],
    },
  }));

const realFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  setExplainEvaluation();
  // Neither the default gateway nor the doubles use the network.
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' ? children : '';
const insideEvaluation = (node: { props: { testID?: unknown }; parent: unknown }) => {
  let current = node as { props: { testID?: unknown }; parent: unknown } | null;
  while (current) {
    if (current.props.testID === 'evaluation-screen') return true;
    current = current.parent as typeof current;
  }
  return false;
};
/** All the text of the Evaluation screen (without Intake, which stays below in the stack). */
const allText = () =>
  screen.container
    .queryAll((node) => node.type === 'Text' && insideEvaluation(node))
    .map((node) => flatten(node.props.children));
const evaluationIds = () => [
  ...new Set(
    screen.container
      .queryAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('evaluation-'))
      .map((node) => node.props.testID as string),
  ),
];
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
// `renderRouter` enables fake timers: advancing the clock also flushes pending promises.
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(100);
  });
const explanationRow = (id: number) =>
  db().getFirst<{ state: string; language: string }>('SELECT state, language FROM evaluation_explanation WHERE dilemma_id = ?', [id]);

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

describe('LLM-written explanations in the Evaluation', () => {
  it.each(['es', 'en'] as const)(
    'scenario 1 (%s): returned slots show the LLM text, the rest the template, with a note and a single call',
    async (language) => {
      const explain = recorded();
      setExplainEvaluation(explain);
      const { id, cafe, sq } = await seed();
      await act(async () => applyLanguagePreference(language));
      await openEvaluation(id);

      expect(await screen.findByText(NOTE[language])).toBeTruthy();
      expect(within(`evaluation-warning-${cafe}`)).toContain(LLM[language].warning);
      expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain(LLM[language].via);
      // Lindy by doubt was not returned: template in the active language.
      expect(within(`evaluation-signal-${sq}-lindy-doubt`)).toContain(
        language === 'es' ? TEMPLATE.lindyDoubt : 'You have not stated whether it depends on something new',
      );
      if (language === 'es') {
        expect(screen.queryByText(TEMPLATE.warning)).toBeNull();
        expect(screen.queryByText(TEMPLATE.via)).toBeNull();
      }

      expect(explain).toHaveBeenCalledTimes(1);
      const [request] = explain.mock.calls[0];
      expect(request.language).toBe(language);
      expect(request.text).toBe(TEXT);
      expect(request.options.map((o) => [o.key, o.description, o.isStatusQuo, o.class, o.profile])).toEqual([
        ['o1', OPTION, false, 'ventana', 'concave'],
        ['o2', SQ_ES, true, 'canica', 'convex'],
      ]);
      expect(request.items.map((item) => item.id)).toEqual([
        'warning:o1',
        'signal:o1:via_negativa',
        // engine-iatrogenics-signal: the concave cafe adds complexity against a convex status quo.
        'signal:o1:iatrogenics',
        'signal:o2:lindy',
      ]);
      // No SQLite ids in the request.
      expect(JSON.stringify(request)).not.toMatch(/"(optionId|dilemmaId)"/);
      expect(await explanationRow(id)).toEqual({ state: 'ready', language });
    },
  );

  it('scenario 2: refocusing or reopening does not call again; reconfirming the Facts does', async () => {
    const explain = recorded();
    setExplainEvaluation(explain);
    const { id, cafe, sq } = await seed();
    await openEvaluation(id);
    await screen.findByText(NOTE.es);

    await closeEvaluation();
    await openEvaluation(id);
    expect(await screen.findByText(NOTE.es)).toBeTruthy();
    expect(within(`evaluation-warning-${cafe}`)).toContain(LLM.es.warning);
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);

    await closeEvaluation();
    clock.advanceBy(60_000);
    await confirmFacts(db(), clock, id, { [cafe]: CAFE, [sq]: STATUS_QUO });
    await openEvaluation(id);
    await screen.findByText(NOTE.es);
    expect(explain).toHaveBeenCalledTimes(2);
  });

  it('scenario 3: with every gateway error, or if it throws, exactly the templates are shown and no note', async () => {
    const { id } = await seed();
    // Baseline: the default gateway of this base (no proxy configured, no network).
    await openEvaluation(id);
    await settle();
    const baseline = allText();
    expect(baseline).toContain(TEMPLATE.warning);
    expect(baseline).toContain(TEMPLATE.via);
    expect(baseline).not.toContain(NOTE.es);
    expect(await explanationRow(id)).toBeNull();
    await closeEvaluation();

    const codes: ExplainEvaluationErrorCode[] = [
      'not_configured',
      'token_unavailable',
      'insecure_endpoint',
      'invalid_input',
      'network',
      'rate_limited',
      'daily_cap_reached',
      'unauthorized',
      'timeout',
      'server_error',
      'invalid_response',
    ];
    for (const code of codes) {
      await db().run('DELETE FROM evaluation_explanation');
      const failing = gateway(() => ({ ok: false, code }));
      setExplainEvaluation(failing);
      await openEvaluation(id);
      await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
      await settle();
      expect(allText()).toEqual(baseline);
      await closeEvaluation();
    }

    await db().run('DELETE FROM evaluation_explanation');
    const throwing = gateway(() => {
      throw new Error(`boom ${TEXT}`);
    });
    setExplainEvaluation(throwing);
    await openEvaluation(id);
    await waitFor(() => expect(throwing).toHaveBeenCalledTimes(1));
    await settle();
    expect(allText()).toEqual(baseline);
  });

  it.each([
    ['network', 2, null],
    ['not_configured', 2, null],
    ['daily_cap_reached', 2, null],
    ['token_unavailable', 2, null],
    ['timeout', 1, 'failed'],
    ['server_error', 1, 'failed'],
    ['invalid_response', 1, 'failed'],
  ] as const)('scenario 3: after %s, reopening calls %s time(s) in total', async (code, calls, state) => {
    const failing = gateway(() => ({ ok: false, code }));
    setExplainEvaluation(failing);
    const { id } = await seed();
    await openEvaluation(id);
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    await settle();
    expect((await explanationRow(id))?.state ?? null).toBe(state);

    await closeEvaluation();
    await openEvaluation(id);
    await settle();
    expect(failing).toHaveBeenCalledTimes(calls);
    expect(screen.queryByText(NOTE.es)).toBeNull();
  });

  it.each([
    ['extra class key', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }], class: 'canica' }],
    ['empty warnings', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }], warnings: [] }],
    ['confidence', { explanations: [{ id: 'warning:o1', text: LLM.es.warning, confidence: 'alta' }] }],
    ['Warning the Engine did not emit', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }, { id: 'warning:o2', text: 'Seguir también es cóncavo.' }] }],
    ['duplicate id', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }, { id: 'warning:o1', text: LLM.es.via }] }],
    ['text with a figure', { explanations: [{ id: 'warning:o1', text: 'Un 70% de las cafeterías cierran.' }] }],
  ])('scenario 4: an out-of-contract response (%s) is discarded entirely and templates are shown', async (_name, result) => {
    const bad = gateway(() => ({ ok: true, result }) as unknown as Outcome);
    setExplainEvaluation(bad);
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await waitFor(() => expect(bad).toHaveBeenCalledTimes(1));
    await settle();
    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE.warning);
    expect(screen.queryByText(LLM.es.warning)).toBeNull();
    expect(screen.queryByText(NOTE.es)).toBeNull();
    // Except the step counter ("1 de 5"), which is not about the Evaluation.
    expect(allText().filter((text) => /[0-9%]/.test(text) && !/^\d+ de \d+$/.test(text))).toEqual([]);
    expect(await explanationRow(id)).toEqual({ state: 'failed', language: 'es' });
  });

  it('scenario 4: with a valid response, class, profile, Warnings, Signals, BY DOUBT and testIDs do not change', async () => {
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await settle();
    const baselineIds = evaluationIds();
    const baselineText = allText();
    await closeEvaluation();

    setExplainEvaluation(recorded());
    await openEvaluation(id);
    await screen.findByText(NOTE.es);

    expect(evaluationIds().filter((testID) => testID !== 'evaluation-llm-note')).toEqual(baselineIds);
    // Same text except the two replaced bodies and the note.
    const expected = baselineText.map((text) =>
      text === TEMPLATE.warning ? LLM.es.warning : text === TEMPLATE.via ? LLM.es.via : text,
    );
    expect(allText().filter((text) => text !== NOTE.es)).toEqual(expected);
    // The chips are still templates (the LLM text only fills the body).
    expect(within('evaluation-class')).toContain('VENTANA');
    expect(within(`evaluation-warning-${cafe}`)).toContain('CÓNCAVO');
    expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain('VIA NEGATIVA');
    expect(within(`evaluation-option-${cafe}-profile`)).toContain('CÓNCAVO');
  });

  it('scenario 5: ready row in es and app in en -> EN templates without calling', async () => {
    const explain = recorded();
    setExplainEvaluation(explain);
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await screen.findByText(NOTE.es);
    await closeEvaluation();

    await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(NOTE.en)).toBeNull();
    expect(screen.queryByText(LLM.es.warning)).toBeNull();
    expect(within(`evaluation-warning-${cafe}`)).toContain(`"${OPTION}" has a concave profile`);
  });

  it('scenario 5: a slot saved as firm that is now by doubt uses the template', async () => {
    const explain = recorded();
    setExplainEvaluation(explain);
    const { id, cafe, sq } = await seed();
    const confirmedAt = (await db().getFirst<{ f: number }>('SELECT facts_confirmed_at AS f FROM dilemma WHERE id = ?', [id]))!.f;
    await db().run(
      `INSERT INTO evaluation_explanation (dilemma_id, facts_confirmed_at, language, engine_version, state, explanations_json, updated_at)
       VALUES (?, ?, 'es', ?, 'ready', ?, 1)`,
      [
        id,
        confirmedAt,
        ENGINE_VERSION,
        JSON.stringify({
          items: [
            { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
            { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: false },
          ],
          explanations: [
            { id: 'warning:o1', text: LLM.es.warning },
            { id: 'signal:o2:lindy', text: 'Lindy firme: lo longevo suele seguir.' },
          ],
        }),
      ],
    );
    await openEvaluation(id);
    await screen.findByText(NOTE.es);
    expect(within(`evaluation-warning-${cafe}`)).toContain(LLM.es.warning);
    expect(within(`evaluation-signal-${sq}-lindy-doubt`)).toContain(TEMPLATE.lindyDoubt);
    expect(screen.queryByText('Lindy firme: lo longevo suele seguir.')).toBeNull();
    expect(explain).not.toHaveBeenCalled();
  });
});
