// engine-optionality-signal: R7 (engine 0.9.0). The Facts form asks whether the Option locks the user
// in and, only when it does or "I don't know", whether it opens new choices without obligation (D4);
// the Evaluation shows the OPTIONALITY Signal (firm / by doubt) on an Option that closes options
// while another Option keeps them open; the prefill carries both facts; rows from before v9 read as
// "I don't know" (by doubt on every Option); older sealed Evaluations still reveal; committing seals
// both facts and the Signal; the LLM may only rewrite the Signal body (ES and EN). No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import {
  setExplainEvaluation,
  setExtractDilemma,
  type ExplainEvaluation,
  type ExplanationRequest,
  type ExtractedFacts,
  type ExtractionResult,
} from '@/llm';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const OWN = 'Firmar el contrato de exclusividad';
const OWN2 = 'Abrir una segunda línea de clientes';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

const TEXTS = {
  es: {
    locksInLabel:
      '¿Esta Opción te ata con compromisos, permanencias o costes que te impedirían tomar otros caminos más adelante?',
    opensLabel: '¿Te abre nuevas posibilidades que podrías aprovechar más adelante si te convienen, sin obligación de hacerlo?',
    title: 'OPCIONALIDAD',
    firm: 'Te ata y no te abre nuevas posibilidades, mientras que otra Opción mantiene tus opciones abiertas. Antes de cerrar puertas, pregúntate qué ganas a cambio de renunciar a elegir más adelante.',
    doubtText:
      'No has declarado si te ata, si te abre nuevas posibilidades o si otra Opción mantiene tus opciones abiertas. Revísalo antes de cerrar puertas.',
    doubt: 'POR DUDA',
    confirm: 'Confirmar Hechos',
  },
  en: {
    locksInLabel:
      'Does this Option tie you down with commitments, lock-in periods or costs that would stop you from taking other paths later?',
    opensLabel: 'Does it open new possibilities you could take up later if they suit you, with no obligation to do so?',
    title: 'OPTIONALITY',
    firm: 'It ties you down and does not open new possibilities, while another Option keeps your options open. Before closing doors, ask yourself what you gain in exchange for giving up choosing later.',
    doubtText:
      'You have not stated whether it ties you down, whether it opens new possibilities or whether another Option keeps your options open. Check it before closing doors.',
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
  setExtractDilemma();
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

const pick = (optionId: number, field: string, key: string) => screen.getByTestId(`fact-${optionId}-${field}-${key}`);
const answer = (optionId: number, field: string, key: string) => fireEvent.press(pick(optionId, field, key));
const isChecked = (optionId: number, field: string, key: string) =>
  pick(optionId, field, key).props.accessibilityState?.checked === true;
const anyChecked = (optionId: number, field: string) =>
  screen
    .queryAllByTestId(new RegExp(`^fact-${optionId}-${field}-`))
    .some((node) => node.props.accessibilityState?.checked === true);
const locksInQuestion = (optionId: number) => screen.queryByTestId(`fact-${optionId}-locksIn`);
const opensQuestion = (optionId: number) => screen.queryByTestId(`fact-${optionId}-opensOptions`);
const firmSignal = (optionId: number) => screen.queryByTestId(`evaluation-signal-${optionId}-optionality`);
const doubtSignal = (optionId: number) => screen.queryByTestId(`evaluation-signal-${optionId}-optionality-doubt`);

async function answerAll(optionId: number, pairs: [string, string][]) {
  for (const [field, key] of pairs) await answer(optionId, field, key);
}

/** Canica answers with a convex profile and no other Signal (R1-R6); lock-in "No" by default. */
const robust = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  ...overrides,
});
const ROBUST_PAIRS: [string, string][] = [
  ['reversibility', 'yes'],
  ['reversalCost', 'low'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'bounded'],
  ['lMaxMagnitude', 'low'],
  ['harmAccelerates', 'no'],
  ['upsideShape', 'open'],
  ['gainsFromVariability', 'yes'],
  ['addsComplexity', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'no'],
  ['reliesOnAdviceWithoutSkin', 'no'],
];

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function seed(options: string[] = [OWN]) {
  const id = await createDraft(db(), PAST, {
    text: '¿Firmo un contrato de exclusividad de tres años con mi cliente actual o sigo como autónomo?',
    archetype: null,
    options,
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options[0].id, own2: draft.options[1]?.id, sq: draft.statusQuo!.id };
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

describe.each(['es', 'en'] as const)('Optionality Signal in %s', (language) => {
  const T = TEXTS[language];

  it('scenario 1: lock-in "Yes" + new choices "No" against an open status quo -> firm OPTIONALITY; questions per D4', async () => {
    await start();
    const { id, own, sq } = await seed();
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openFacts(id);

    // The lock-in question is always asked; new choices only after "Yes" or "I don't know".
    expect(locksInQuestion(own)).toBeTruthy();
    expect(locksInQuestion(sq)).toBeTruthy();
    expect(screen.getAllByText(T.locksInLabel).length).toBe(2);
    expect(opensQuestion(own)).toBeNull();
    for (const key of ['yes', 'no', 'unknown']) expect(pick(own, 'locksIn', key)).toBeTruthy();
    await answerAll(own, ROBUST_PAIRS);
    await answer(own, 'locksIn', 'yes');
    expect(opensQuestion(own)).toBeTruthy();
    expect(screen.getAllByText(T.opensLabel).length).toBe(1);
    await answer(own, 'locksIn', 'no');
    expect(opensQuestion(own)).toBeNull();
    await answer(own, 'locksIn', 'unknown');
    expect(opensQuestion(own)).toBeTruthy();
    await answer(own, 'locksIn', 'yes');
    await answer(own, 'opensOptions', 'no');

    await answerAll(sq, [...ROBUST_PAIRS, ['locksIn', 'no']]);
    expect(opensQuestion(sq)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: T.confirm }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');

    expect(firmSignal(own)).toBeTruthy();
    expect(doubtSignal(own)).toBeNull();
    const texts = textsWithin(`evaluation-signal-${own}-optionality`);
    expect(texts).toContain(T.title);
    expect(texts).toContain(T.firm);
    expect(texts).not.toContain(T.doubt);
    // The status quo keeps options open: no Signal.
    expect(firmSignal(sq)).toBeNull();
    expect(doubtSignal(sq)).toBeNull();
    // Scenario 11: no percentages or digits in the Signal or the new questions.
    expect([...texts, T.locksInLabel, T.opensLabel, T.doubtText].filter((text) => /[\d%]/.test(text))).toEqual([]);
    expect(await db().getAll('SELECT option_id, locks_in, opens_options FROM option_facts ORDER BY option_id')).toEqual(
      [
        { option_id: own, locks_in: 1, opens_options: 0 },
        // Not applicable with lock-in "No": stored NULL.
        { option_id: sq, locks_in: 0, opens_options: null },
      ].sort((a, b) => a.option_id - b.option_id),
    );
  });

  it('scenarios 2-4: new choices "Yes" excludes; doubt on either side -> BY DOUBT; every Option closing -> no Signal', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, {
      [own]: robust({ locksIn: true, opensOptions: true }),
      [sq]: robust(),
    });
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    // Scenario 2: it ties you down but opens new choices -> open, no Signal.
    expect(firmSignal(own)).toBeNull();
    expect(doubtSignal(own)).toBeNull();
    expect(firmSignal(sq)).toBeNull();

    // Scenario 3a: closing Option against a status quo whose lock-in is "I don't know".
    await reevaluate(id, {
      [own]: robust({ locksIn: true, opensOptions: false }),
      [sq]: robust({ locksIn: 'unknown', opensOptions: 'unknown' }),
    });
    expect(firmSignal(own)).toBeNull();
    expect(doubtSignal(own)).toBeTruthy();
    expect(textsWithin(`evaluation-signal-${own}-optionality-doubt`)).toEqual([T.title, T.doubt, T.doubtText]);
    // The unknown status quo has only a closing alternative: no Signal.
    expect(doubtSignal(sq)).toBeNull();
    expect(firmSignal(sq)).toBeNull();

    // Scenario 3b: lock-in and new choices "I don't know" against an open status quo.
    await reevaluate(id, {
      [own]: robust({ locksIn: 'unknown', opensOptions: 'unknown' }),
      [sq]: robust(),
    });
    expect(doubtSignal(own)).toBeTruthy();
    expect(textsWithin(`evaluation-signal-${own}-optionality-doubt`)).toContain(T.doubtText);
    expect(doubtSignal(sq)).toBeNull();

    // Scenario 4: both close options -> no Signal on either.
    await reevaluate(id, {
      [own]: robust({ locksIn: true, opensOptions: false }),
      [sq]: robust({ locksIn: true, opensOptions: false }),
    });
    for (const optionId of [own, sq]) {
      expect(firmSignal(optionId)).toBeNull();
      expect(doubtSignal(optionId)).toBeNull();
    }
    expect(screen.queryByText(T.title)).toBeNull();
  });
});

describe('Optionality: prefill, migration, older sealed Evaluations, commit and explanations', () => {
  it('scenario 6: the prefill fills both facts; null leaves lock-in unanswered; new choices with lock-in "No" is dropped', async () => {
    const extracted = (overrides: Partial<ExtractedFacts>): ExtractedFacts => ({
      reversibility: 'yes',
      reversalCost: 'low',
      ruinRisk: false,
      lMaxBoundedness: 'bounded',
      lMaxMagnitude: 'low',
      harmAccelerates: false,
      upsideShape: 'open',
      upsideMagnitude: null,
      gainsFromVariability: true,
      addsComplexity: false,
      subtractiveAlternativeExists: null,
      reliesOnUntestedNovelty: false,
      longStandingAlternativeExists: null,
      affectsOthers: false,
      reliesOnAdviceWithoutSkin: false,
      locksIn: null,
      opensOptions: null,
      ruinDomains: [],
      lMaxText: '',
      upsideText: '',
      ...overrides,
    });
    const result: ExtractionResult = {
      options: [
        { description: OWN, isStatusQuo: false, facts: extracted({ locksIn: true, opensOptions: false }) },
        { description: OWN2, isStatusQuo: false, facts: extracted({ locksIn: null, opensOptions: true }) },
        { description: SQ_ES, isStatusQuo: true, facts: extracted({ locksIn: false, opensOptions: true }) },
      ],
      candidateAssumptions: [],
      crisisSignal: false,
    };
    const proxy = jest.fn(async () => ({ ok: true as const, result }));
    setExtractDilemma(proxy);
    await start();
    const { id, own, own2, sq } = await seed([OWN, OWN2]);
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Analizando…' })).toBeNull());
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(isChecked(own, 'locksIn', 'yes')).toBe(true);
    expect(isChecked(own, 'opensOptions', 'no')).toBe(true);
    // LLM null = unanswered (never "I don't know"); new choices does not apply yet.
    expect(anyChecked(own2!, 'locksIn')).toBe(false);
    expect(opensQuestion(own2!)).toBeNull();
    // Lock-in "No": new choices is not asked and its value is dropped.
    expect(isChecked(sq, 'locksIn', 'no')).toBe(true);
    expect(opensQuestion(sq)).toBeNull();
    expect(await db().getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });

  it('scenario 7: rows from before v9 (both columns NULL) show OPTIONALITY by doubt on every Option and "I don\'t know" in the form', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: robust(), [sq]: robust() });
    // The v8 -> v9 migration adds both columns with NULL to every existing row (no backfill).
    await db().run('UPDATE option_facts SET locks_in = NULL, opens_options = NULL');
    await openEvaluation(id);
    for (const optionId of [own, sq]) {
      expect(doubtSignal(optionId)).toBeTruthy();
      expect(textsWithin(`evaluation-signal-${optionId}-optionality-doubt`)).toEqual([
        TEXTS.es.title,
        TEXTS.es.doubt,
        TEXTS.es.doubtText,
      ]);
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Hechos' }));
    await screen.findByTestId('facts-form');
    for (const optionId of [own, sq]) {
      expect(isChecked(optionId, 'locksIn', 'unknown')).toBe(true);
      expect(isChecked(optionId, 'opensOptions', 'unknown')).toBe(true);
    }
  });

  /** Revealed Decision whose sealed Evaluation is built by `build` for Option `own`. */
  async function seedRevealed(build: (own: number) => { sealedFacts: unknown; sealedEvaluation: unknown; engineVersion: string }) {
    const committedAt = Date.now() - 40 * DAY_MS;
    const repos = repositories(db(), createFixedClock(new Date(committedAt)));
    const dilemma = await repos.dilemmas.create({ text: '¿Firmo?', archetype: null, language: 'es', status: 'committed' });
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

  it('scenario 8: a literal 0.8.0 sealed Evaluation reveals with no Optionality chip; a 0.9.0 one with the Signal reveals OPCIONALIDAD', async () => {
    await start();
    const old = await seedRevealed((own) => ({
      engineVersion: '0.8.0',
      sealedFacts: { options: [{ optionId: own, ruinRisk: false }], candidateAssumptions: [], confirmedByUser: true },
      sealedEvaluation: {
        engineVersion: '0.8.0',
        reversibility: {
          engineVersion: '0.8.0',
          class: 'canica',
          byDoubt: false,
          options: [{ optionId: own, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] }],
        },
        asymmetry: {
          engineVersion: '0.8.0',
          options: [
            {
              optionId: own,
              profile: 'linear',
              byDoubt: false,
              reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating', 'upside_bounded'],
            },
          ],
          warnings: [],
        },
        barbell: { engineVersion: '0.8.0', options: [], signals: [] },
        viaNegativa: { engineVersion: '0.8.0', options: [], signals: [] },
        lindy: { engineVersion: '0.8.0', options: [], signals: [] },
        skinInTheGame: { engineVersion: '0.8.0', options: [], signals: [] },
      },
    }));
    await openReveal(old);
    expect(screen.getByTestId('blind-review-reveal-evaluation')).toBeTruthy();
    expect(screen.queryByTestId('blind-review-reveal-evaluation-unavailable')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-eval-signal-optionality')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-eval-signal-optionality-doubt')).toBeNull();
    expect(screen.queryByText(TEXTS.es.title)).toBeNull();

    const current = await seedRevealed((own) => {
      const base: OptionFacts = {
        optionId: own,
        isStatusQuo: false,
        reversibility: 'yes',
        reversalCost: 'low',
        ruinRisk: false,
        ruinDomains: [],
        lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
        upside: { text: '', shape: 'open', magnitude: null },
        harmAccelerates: false,
        gainsFromVariability: true,
        affectsOthers: false,
        reliesOnAdviceWithoutSkin: false,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: false,
        addsComplexity: false,
        subtractiveAlternativeExists: false,
        locksIn: true,
        opensOptions: false,
      };
      const statusQuo: OptionFacts = { ...base, optionId: own + 1000, isStatusQuo: true, locksIn: false, opensOptions: null };
      const sealedFacts = { options: [base, statusQuo], candidateAssumptions: [], confirmedByUser: true };
      // A 0.9.0 sealed Evaluation has no `iatrogenics` section (R8 arrived in 0.10.0): the current
      // output without it, relabelled 0.9.0, is exactly what 0.9.0 sealed for these Facts.
      const { iatrogenics: _r8, ...withoutR8 } = evaluate(sealedFacts);
      const sealedEvaluation = JSON.parse(JSON.stringify(withoutR8).replace(/"0\.10\.0"/g, '"0.9.0"')) as typeof withoutR8;
      expect(sealedEvaluation.engineVersion).toBe('0.9.0');
      return { engineVersion: '0.9.0', sealedFacts, sealedEvaluation };
    });
    await act(async () => router.back());
    await openReveal(current);
    expect(textsWithin('blind-review-reveal-eval-signal-optionality')).toContain(TEXTS.es.title);
    expect(screen.queryByTestId('blind-review-reveal-eval-signal-optionality-doubt')).toBeNull();
  });

  it('scenario 9: committing a closing Canica seals locksIn/opensOptions and the Optionality Signal (current 0.10.0 Engine)', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: robust({ locksIn: true, opensOptions: false }), [sq]: robust() });
    await openEvaluation(id);
    expect(firmSignal(own)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Comprometer Decisión' }));
    await screen.findByTestId('commit-screen');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Cobrar el contrato completo sin perder otros clientes');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'El cliente renueva el volumen pactado');
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'No surge una oferta mejor este año');
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');

    const row = await db().getFirst<{ sealed_facts_json: string; sealed_evaluation_json: string; engine_version: string }>(
      'SELECT sealed_facts_json, sealed_evaluation_json, engine_version FROM decision WHERE dilemma_id = ?',
      [id],
    );
    const sealedFacts = JSON.parse(row!.sealed_facts_json) as { options: OptionFacts[] };
    const sealedEvaluation = JSON.parse(row!.sealed_evaluation_json) as ReturnType<typeof evaluate>;
    expect(row!.engine_version).toBe('0.10.0');
    expect(sealedEvaluation.engineVersion).toBe('0.10.0');
    expect(sealedFacts.options.find((o) => o.optionId === own)).toMatchObject({ locksIn: true, opensOptions: false });
    expect(sealedFacts.options.find((o) => o.optionId === sq)).toMatchObject({ locksIn: false, opensOptions: null });
    expect(sealedEvaluation.optionality).toEqual({
      engineVersion: '0.10.0',
      options: [
        { optionId: own, signal: true, byDoubt: false, reasons: ['locks_in', 'no_new_options', 'open_alternative'] },
        { optionId: sq, signal: false, byDoubt: false, reasons: ['no_lock_in'] },
      ],
      signals: [{ code: 'optionality', optionId: own, byDoubt: false }],
    });
    // Committed Facts stay immutable, including the new columns.
    await expect(db().run('UPDATE option_facts SET locks_in = 0 WHERE option_id = ?', [own])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
  });

  it.each(['es', 'en'] as const)(
    'scenario 10 (%s): the view requests slot signal:o1:optionality; a valid LLM body replaces the template body only',
    async (language) => {
      const LLM = {
        es: 'Firmar la exclusividad te cierra la puerta a otros clientes, mientras seguir como autónomo te deja elegir.',
        en: 'Signing the exclusivity closes the door to other clients, while staying freelance lets you choose.',
      } as const;
      type Outcome = Awaited<ReturnType<ExplainEvaluation>>;
      const explain = jest.fn<Promise<Outcome>, [ExplanationRequest]>(async (request) => ({
        ok: true,
        result: { explanations: [{ id: 'signal:o1:optionality', text: LLM[request.language] }] },
      }));
      setExplainEvaluation(explain);
      await start();
      const { id, own, sq } = await seed();
      await confirmFacts(db(), PAST, id, { [own]: robust({ locksIn: true, opensOptions: false }), [sq]: robust() });
      await act(async () => applyLanguagePreference(language));
      await openEvaluation(id);
      expect(await screen.findByText(LLM[language])).toBeTruthy();
      const texts = textsWithin(`evaluation-signal-${own}-optionality`);
      expect(texts).toContain(TEXTS[language].title);
      expect(texts).toContain(LLM[language]);
      expect(texts).not.toContain(TEXTS[language].firm);
      expect(explain).toHaveBeenCalledTimes(1);
      const [request] = explain.mock.calls[0];
      expect(request.items).toEqual([{ id: 'signal:o1:optionality', kind: 'signal', option: 'o1', code: 'optionality', byDoubt: false }]);
    },
  );
});
