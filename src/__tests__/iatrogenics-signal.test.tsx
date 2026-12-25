// engine-iatrogenics-signal: R8 (engine 0.10.0). No new question: the Evaluation shows the
// IATROGENICS Signal (firm / by doubt) on an Option that adds complexity and whose Asymmetry Profile
// is worse than the status quo's; the status quo never gets it. Older (0.9.0) sealed Evaluations
// still reveal with no Iatrogenics chip; committing seals the R8 section and 0.10.0; the LLM may only
// rewrite the Signal body (ES and EN). No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { setExplainEvaluation, type ExplainEvaluation, type ExplanationRequest } from '@/llm';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const OWN = 'Contratar una agencia para rehacer la web';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

const TEXTS = {
  es: {
    title: 'IATROGENIA',
    firm: 'Añade complejidad y su Perfil de Asimetría es peor que el de no actuar. Quien propone intervenir debe demostrar que mejora lo que ya tienes: pregúntate qué ganas que no te dé mantener la situación actual.',
    doubtText:
      'No has declarado si añade complejidad o si su Perfil de Asimetría es peor que el de no actuar. Compáralo con mantener la situación actual antes de intervenir.',
    doubt: 'POR DUDA',
    confirm: 'Confirmar Hechos',
  },
  en: {
    title: 'IATROGENICS',
    firm: 'It adds complexity and its Asymmetry Profile is worse than doing nothing. Whoever proposes to intervene must show it improves on what you already have: ask yourself what you gain that keeping things as they are would not give you.',
    doubtText:
      'You have not stated whether it adds complexity or whether its Asymmetry Profile is worse than doing nothing. Compare it with keeping things as they are before intervening.',
    doubt: 'BY DOUBT',
    confirm: 'Confirm Facts',
  },
} as const;

const realFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  setNotificationScheduler(createFakeNotificationScheduler('granted'));
});

afterEach(() => {
  setExplainEvaluation();
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(flatten).join('')
    : typeof children === 'string' || typeof children === 'number'
      ? String(children)
      : '';
/** Visible texts inside the element with `testID` (in tree order). */
const textsWithin = (testID: string) =>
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
    .map((node) => flatten(node.props.children));

const answer = (optionId: number, field: string, key: string) =>
  fireEvent.press(screen.getByTestId(`fact-${optionId}-${field}-${key}`));
const firmSignal = (optionId: number) => screen.queryByTestId(`evaluation-signal-${optionId}-iatrogenics`);
const doubtSignal = (optionId: number) => screen.queryByTestId(`evaluation-signal-${optionId}-iatrogenics-doubt`);

async function answerAll(optionId: number, pairs: [string, string][]) {
  for (const [field, key] of pairs) await answer(optionId, field, key);
}

/** Linear firm Canica (no Ruin, bounded medium loss, harm does not accelerate, bounded Upside). */
const linear = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'medium',
  harmAccelerates: false,
  upsideShape: 'bounded',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  ...overrides,
});
/** Concave firm Canica (unbounded loss) that adds complexity, with no subtractive path. */
const intervention = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers =>
  linear({
    lMaxBoundedness: 'unbounded',
    lMaxMagnitude: undefined,
    harmAccelerates: undefined,
    upsideShape: 'open',
    addsComplexity: true,
    subtractiveAlternativeExists: false,
    ...overrides,
  });
/** Convex Canica (small loss, open Upside, gains from variability). */
const convex = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers =>
  linear({ lMaxMagnitude: 'low', upsideShape: 'open', gainsFromVariability: true, ...overrides });

const LINEAR_PAIRS: [string, string][] = [
  ['reversibility', 'yes'],
  ['reversalCost', 'low'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'bounded'],
  ['lMaxMagnitude', 'medium'],
  ['harmAccelerates', 'no'],
  ['upsideShape', 'bounded'],
  ['addsComplexity', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'no'],
  ['reliesOnAdviceWithoutSkin', 'no'],
  ['locksIn', 'no'],
];
const INTERVENTION_PAIRS: [string, string][] = [
  ['reversibility', 'yes'],
  ['reversalCost', 'low'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'unbounded'],
  ['upsideShape', 'open'],
  ['addsComplexity', 'yes'],
  ['subtractiveAlternativeExists', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'no'],
  ['reliesOnAdviceWithoutSkin', 'no'],
  ['locksIn', 'no'],
];

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function seed() {
  const id = await createDraft(db(), PAST, {
    text: '¿Contrato una agencia para rehacer mi web, que ya funciona, o la dejo como está?',
    archetype: null,
    options: [OWN],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options[0].id, sq: draft.statusQuo!.id };
}

async function openFacts(id: number) {
  await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
  await screen.findByTestId('facts-form');
}

async function openEvaluation(id: number) {
  await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
}

async function reevaluate(id: number, answers: Record<number, OptionFactsAnswers>) {
  await act(async () => router.back());
  await confirmFacts(db(), PAST, id, answers);
  await openEvaluation(id);
}

function expectNoSignal(optionId: number) {
  expect(firmSignal(optionId)).toBeNull();
  expect(doubtSignal(optionId)).toBeNull();
}

describe.each(['es', 'en'] as const)('Iatrogenics Signal in %s', (language) => {
  const T = TEXTS[language];

  it('scenario 1: a concave intervention that adds complexity against a linear status quo -> firm IATROGENICS; none on the status quo', async () => {
    await start();
    const { id, own, sq } = await seed();
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openFacts(id);
    // No new question: the form asks exactly what it asked before 0.10.0.
    expect(screen.queryByTestId(`fact-${own}-isStatusQuo`)).toBeNull();
    await answerAll(own, INTERVENTION_PAIRS);
    await fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));
    await answerAll(sq, LINEAR_PAIRS);
    await fireEvent.press(screen.getByRole('button', { name: T.confirm }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');

    expect(firmSignal(own)).toBeTruthy();
    expect(doubtSignal(own)).toBeNull();
    const texts = textsWithin(`evaluation-signal-${own}-iatrogenics`);
    expect(texts).toEqual([T.title, T.firm]);
    // The status quo is never flagged.
    expectNoSignal(sq);
    // Scenario 9: no percentages or digits in the Signal texts.
    expect([...texts, T.doubtText].filter((text) => /[\d%]/.test(text))).toEqual([]);
  });

  it('scenarios 2-4: complexity "No" excludes; "I don\'t know" or a by-doubt status quo -> BY DOUBT; not worse -> no Signal', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: intervention({ addsComplexity: false }), [sq]: linear() });
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    // Scenario 2: adds no complexity -> no Signal.
    expectNoSignal(own);
    expectNoSignal(sq);

    // Scenario 3a: complexity "I don't know" -> by doubt.
    await reevaluate(id, { [own]: intervention({ addsComplexity: 'unknown', subtractiveAlternativeExists: 'unknown' }), [sq]: linear() });
    expect(firmSignal(own)).toBeNull();
    expect(textsWithin(`evaluation-signal-${own}-iatrogenics-doubt`)).toEqual([T.title, T.doubt, T.doubtText]);
    expectNoSignal(sq);

    // Scenario 3b: complexity "Yes" but the status quo's Ruin is "I don't know" (concave by doubt).
    await reevaluate(id, { [own]: intervention(), [sq]: linear({ ruinRisk: 'unknown' }) });
    expect(firmSignal(own)).toBeNull();
    expect(textsWithin(`evaluation-signal-${own}-iatrogenics-doubt`)).toEqual([T.title, T.doubt, T.doubtText]);
    expectNoSignal(sq);

    // Scenario 4a: as linear as the status quo -> not worse, no Signal.
    await reevaluate(id, { [own]: linear({ addsComplexity: true, subtractiveAlternativeExists: false }), [sq]: linear() });
    expectNoSignal(own);
    // Scenario 4b: convex -> never worse.
    await reevaluate(id, { [own]: convex({ addsComplexity: true, subtractiveAlternativeExists: false }), [sq]: linear() });
    expectNoSignal(own);
    expect(screen.queryByText(T.title)).toBeNull();
  });
});

describe('Iatrogenics: older sealed Evaluations, commit and explanations', () => {
  /** Revealed Decision whose sealed Evaluation is built by `build` for Option `own`. */
  async function seedRevealed(build: (own: number) => { sealedFacts: unknown; sealedEvaluation: unknown; engineVersion: string }) {
    const committedAt = Date.now() - 40 * DAY_MS;
    const repos = repositories(db(), createFixedClock(new Date(committedAt)));
    const dilemma = await repos.dilemmas.create({ text: '¿Contrato?', archetype: null, language: 'es', status: 'committed' });
    const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OWN, isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, own.id), ...build(own.id), status: 'reviewed' });
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'Fue bien', fulfillment = 'met', unforeseen_shocks_json = '[]', revealed_at = ? WHERE id = ?",
      [committedAt + 31 * DAY_MS, committedAt + 32 * DAY_MS, review.id],
    );
    return decision.id;
  }

  async function openReveal(decisionId: number) {
    await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(decisionId) } }));
    await screen.findByTestId('blind-review-reveal');
  }

  /** Concave intervention that adds complexity (own) and a linear status quo: R8 fires firmly on own. */
  function sealedFactsFor(own: number) {
    const base: OptionFacts = {
      optionId: own,
      isStatusQuo: false,
      reversibility: 'yes',
      reversalCost: 'low',
      ruinRisk: false,
      ruinDomains: [],
      lMax: { text: '', boundedness: 'unbounded', magnitude: null },
      upside: { text: '', shape: 'open', magnitude: null },
      harmAccelerates: null,
      gainsFromVariability: null,
      affectsOthers: false,
      reliesOnAdviceWithoutSkin: false,
      reliesOnUntestedNovelty: false,
      longStandingAlternativeExists: null,
      addsComplexity: true,
      subtractiveAlternativeExists: false,
      locksIn: false,
      opensOptions: null,
    };
    const statusQuo: OptionFacts = {
      ...base,
      optionId: own + 1000,
      isStatusQuo: true,
      lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
      upside: { text: '', shape: 'bounded', magnitude: null },
      harmAccelerates: false,
      addsComplexity: false,
      subtractiveAlternativeExists: null,
    };
    return { options: [base, statusQuo], candidateAssumptions: [], confirmedByUser: true };
  }

  it('scenario 6: a 0.9.0 sealed Evaluation (no iatrogenics section) reveals with no chip; a 0.10.0 one with the Signal reveals IATROGENIA', async () => {
    await start();
    const old = await seedRevealed((own) => {
      const sealedFacts = sealedFactsFor(own);
      // A 0.9.0 sealed Evaluation has no `iatrogenics` section (R8 arrived in 0.10.0): the current
      // output without it, relabelled 0.9.0, is exactly what 0.9.0 sealed for these Facts.
      const { iatrogenics: _r8, ...withoutR8 } = evaluate(sealedFacts);
      const sealedEvaluation = JSON.parse(JSON.stringify(withoutR8).replace(/"0\.10\.0"/g, '"0.9.0"')) as typeof withoutR8;
      expect(sealedEvaluation.engineVersion).toBe('0.9.0');
      expect('iatrogenics' in sealedEvaluation).toBe(false);
      return { engineVersion: '0.9.0', sealedFacts, sealedEvaluation };
    });
    await openReveal(old);
    expect(screen.getByTestId('blind-review-reveal-evaluation')).toBeTruthy();
    expect(screen.queryByTestId('blind-review-reveal-evaluation-unavailable')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-eval-signal-iatrogenics')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-eval-signal-iatrogenics-doubt')).toBeNull();
    expect(screen.queryByText(TEXTS.es.title)).toBeNull();

    const current = await seedRevealed((own) => {
      const sealedFacts = sealedFactsFor(own);
      const sealedEvaluation = evaluate(sealedFacts);
      expect(sealedEvaluation.engineVersion).toBe('0.10.0');
      return { engineVersion: '0.10.0', sealedFacts, sealedEvaluation };
    });
    await act(async () => router.back());
    await openReveal(current);
    expect(textsWithin('blind-review-reveal-eval-signal-iatrogenics')).toContain(TEXTS.es.title);
    expect(screen.queryByTestId('blind-review-reveal-eval-signal-iatrogenics-doubt')).toBeNull();
  });

  it('scenario 7: committing a flagged Canica seals the iatrogenics section and 0.10.0; the Signal never blocks', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: intervention(), [sq]: linear() });
    await openEvaluation(id);
    expect(firmSignal(own)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Comprometer Decisión' }));
    await screen.findByTestId('commit-screen');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'La nueva web trae más contactos que la actual');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '55');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'La agencia entrega a tiempo');
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'Los clientes actuales no se pierden con el cambio');
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');

    const row = await db().getFirst<{ sealed_evaluation_json: string; engine_version: string }>(
      'SELECT sealed_evaluation_json, engine_version FROM decision WHERE dilemma_id = ?',
      [id],
    );
    const sealedEvaluation = JSON.parse(row!.sealed_evaluation_json) as ReturnType<typeof evaluate>;
    expect(row!.engine_version).toBe('0.10.0');
    expect(sealedEvaluation.engineVersion).toBe('0.10.0');
    // Input order of the confirmed Facts (user Options, then the status quo).
    expect(sealedEvaluation.iatrogenics).toEqual({
      engineVersion: '0.10.0',
      options: [
        { optionId: own, signal: true, byDoubt: false, reasons: ['adds_complexity', 'worse_than_status_quo'] },
        { optionId: sq, signal: false, byDoubt: false, reasons: ['is_status_quo'] },
      ],
      signals: [{ code: 'iatrogenics', optionId: own, byDoubt: false }],
    });
  });

  it.each(['es', 'en'] as const)(
    'scenario 8 (%s): the view requests slot signal:o1:iatrogenics; a valid LLM body replaces the template body only',
    async (language) => {
      const LLM = {
        es: 'Rehacer una web que ya funciona añade dependencias; pregúntate qué te da la agencia que no tengas ya.',
        en: 'Rebuilding a website that already works adds dependencies; ask what the agency gives you that you do not already have.',
      } as const;
      type Outcome = Awaited<ReturnType<ExplainEvaluation>>;
      const explain = jest.fn<Promise<Outcome>, [ExplanationRequest]>(async (request) => ({
        ok: true,
        result: { explanations: [{ id: 'signal:o1:iatrogenics', text: LLM[request.language] }] },
      }));
      setExplainEvaluation(explain);
      await start();
      const { id, own, sq } = await seed();
      await confirmFacts(db(), PAST, id, { [own]: intervention(), [sq]: linear() });
      await act(async () => applyLanguagePreference(language));
      await openEvaluation(id);
      expect(await screen.findByText(LLM[language])).toBeTruthy();
      const texts = textsWithin(`evaluation-signal-${own}-iatrogenics`);
      expect(texts).toContain(TEXTS[language].title);
      expect(texts).toContain(LLM[language]);
      expect(texts).not.toContain(TEXTS[language].firm);
      expect(explain).toHaveBeenCalledTimes(1);
      const [request] = explain.mock.calls[0];
      expect(request.items).toContainEqual({
        id: 'signal:o1:iatrogenics',
        kind: 'signal',
        option: 'o1',
        code: 'iatrogenics',
        byDoubt: false,
      });
      // The status quo has no iatrogenics slot.
      expect(request.items.filter((item) => item.code === 'iatrogenics')).toHaveLength(1);
    },
  );
});
