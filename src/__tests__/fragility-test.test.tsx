// engine-fragility-test: R2 (engine 0.8.0) asks whether the harm accelerates with the size of the
// setback (fragility test) and whether the Option gains from variability. The Facts form asks both
// questions only when R2 reads them (D6), the Evaluation shows the new reasons and the new concave
// Warning text, the prefill carries both facts, rows from before v8 read as "I don't know" (concave by
// doubt), sealed Evaluations of older Engine versions still reveal and committing seals both facts
// (ES and EN). No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { setExtractDilemma, type ExtractedFacts, type ExtractionResult } from '@/llm';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const OWN = 'Aceptar un segundo proyecto';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

const TEXTS = {
  es: {
    harmLabel: 'Si el revés fuera el doble de grave, ¿el daño sería más del doble?',
    gainsLabel: '¿Pueden las sorpresas, los cambios o la variabilidad beneficiar a esta Opción?',
    convex: 'CONVEXO',
    linear: 'LINEAL',
    concave: 'CÓNCAVO',
    doubt: 'POR DUDA',
    confirm: 'Confirmar Hechos',
    concaveReasons: [
      '• Sin riesgo de Ruina.',
      '• La pérdida máxima está acotada.',
      '• El daño crece más deprisa que el tamaño del revés.',
    ],
    harmUnknownReason: '• No has declarado si el daño crece más deprisa que el tamaño del revés.',
    convexReasons: [
      '• Sin riesgo de Ruina.',
      '• La pérdida máxima está acotada.',
      '• El daño no crece más deprisa que el tamaño del revés.',
      '• La ganancia posible está abierta.',
      '• Las sorpresas y la variabilidad pueden beneficiarla.',
    ],
    noGainsReason: '• Las sorpresas y la variabilidad no la benefician.',
    gainsUnknownReason: '• No has declarado si las sorpresas y la variabilidad pueden beneficiarla.',
    firmWarning: (option: string) =>
      `«${option}» tiene un perfil cóncavo: hay riesgo de Ruina, la pérdida máxima no está acotada o el daño crece más deprisa que el revés. Los imprevistos te perjudican más de lo que te benefician.`,
    doubtWarning: (option: string) =>
      `No has declarado si «${option}» tiene riesgo de Ruina, si su pérdida máxima está acotada o si el daño se acelera con el tamaño del revés; mientras no lo hagas, se trata como cóncava.`,
  },
  en: {
    harmLabel: 'If the setback were twice as bad, would the harm be more than twice as big?',
    gainsLabel: 'Could surprises, changes or variability benefit this Option?',
    convex: 'CONVEX',
    linear: 'LINEAR',
    concave: 'CONCAVE',
    doubt: 'BY DOUBT',
    confirm: 'Confirm Facts',
    concaveReasons: [
      '• No risk of Ruin.',
      '• The maximum loss is capped.',
      '• The harm grows faster than the size of the setback.',
    ],
    harmUnknownReason: '• You have not stated whether the harm grows faster than the size of the setback.',
    convexReasons: [
      '• No risk of Ruin.',
      '• The maximum loss is capped.',
      '• The harm does not grow faster than the size of the setback.',
      '• The possible gain is open-ended.',
      '• Surprises and variability can benefit it.',
    ],
    noGainsReason: '• Surprises and variability do not benefit it.',
    gainsUnknownReason: '• You have not stated whether surprises and variability can benefit it.',
    firmWarning: (option: string) =>
      `"${option}" has a concave profile: there is a risk of Ruin, the maximum loss is not capped or the harm grows faster than the setback. Surprises hurt you more than they help.`,
    doubtWarning: (option: string) =>
      `You have not stated whether "${option}" carries a risk of Ruin, whether its maximum loss is capped or whether the harm accelerates with the size of the setback; until you do, it is treated as concave.`,
  },
} as const;

const spies: jest.SpyInstance[] = [];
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
  spies.splice(0).forEach((instance) => instance.mockRestore());
  setExtractDilemma();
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
const allText = () => screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));

const pick = (optionId: number, field: string, key: string) => screen.getByTestId(`fact-${optionId}-${field}-${key}`);
const answer = (optionId: number, field: string, key: string) => fireEvent.press(pick(optionId, field, key));
const isChecked = (optionId: number, field: string, key: string) =>
  pick(optionId, field, key).props.accessibilityState?.checked === true;
const anyChecked = (optionId: number, field: string) =>
  screen
    .queryAllByTestId(new RegExp(`^fact-${optionId}-${field}-`))
    .some((node) => node.props.accessibilityState?.checked === true);
const harmQuestion = (optionId: number) => screen.queryByTestId(`fact-${optionId}-harmAccelerates`);
const gainsQuestion = (optionId: number) => screen.queryByTestId(`fact-${optionId}-gainsFromVariability`);
const magnitudeQuestion = (optionId: number) => screen.queryByTestId(`fact-${optionId}-upsideMagnitude`);

async function answerAll(optionId: number, pairs: [string, string][]) {
  for (const [field, key] of pairs) await answer(optionId, field, key);
}

/** Canica answers with no Ruin, a bounded small L_max, harm not accelerating and an open Upside. */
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

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function seed() {
  const id = await createDraft(db(), PAST, {
    text: '¿Acepto un segundo proyecto el mes de mi entrega principal?',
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

const profileTexts = (optionId: number) => textsWithin(`evaluation-option-${optionId}-profile`);
const reasonsOf = (optionId: number) => profileTexts(optionId).filter((text) => text.startsWith('•'));

describe.each(['es', 'en'] as const)('fragility test in %s', (language) => {
  const T = TEXTS[language];
  // The status quo label is the Dilemma's own content (written in ES): it is not translated.
  const sqLabel = SQ_ES;

  it('scenarios 1, 2 and 5: harm "Yes" -> firm CONCAVE; "I don\'t know" -> CONCAVE by doubt; the questions only under D6', async () => {
    await start();
    const { id, own, sq } = await seed();
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openFacts(id);

    // The harm question appears only with Ruin "No" and a bounded loss (scenario 5).
    await answerAll(own, [
      ['reversibility', 'yes'],
      ['reversalCost', 'low'],
      ['ruinRisk', 'no'],
    ]);
    expect(harmQuestion(own)).toBeNull();
    await answer(own, 'lMaxBoundedness', 'bounded');
    expect(harmQuestion(own)).toBeTruthy();
    expect(screen.getAllByText(T.harmLabel).length).toBeGreaterThan(0);
    for (const key of ['yes', 'no', 'unknown']) expect(pick(own, 'harmAccelerates', key)).toBeTruthy();
    for (const [field, key] of [
      ['ruinRisk', 'yes'],
      ['ruinRisk', 'unknown'],
    ]) {
      await answer(own, field, key);
      expect(harmQuestion(own)).toBeNull();
      expect(gainsQuestion(own)).toBeNull();
    }
    await answer(own, 'ruinRisk', 'no');
    for (const key of ['unbounded', 'unknown']) {
      await answer(own, 'lMaxBoundedness', key);
      expect(harmQuestion(own)).toBeNull();
      expect(gainsQuestion(own)).toBeNull();
    }
    await answer(own, 'lMaxBoundedness', 'bounded');
    await answer(own, 'lMaxMagnitude', 'low');

    // Harm "No" + open Upside asks the gains question; harm "Yes" hides the Upside magnitude and gains.
    await answer(own, 'harmAccelerates', 'no');
    await answer(own, 'upsideShape', 'open');
    expect(gainsQuestion(own)).toBeTruthy();
    expect(screen.getAllByText(T.gainsLabel).length).toBeGreaterThan(0);
    await answer(own, 'upsideShape', 'bounded');
    expect(magnitudeQuestion(own)).toBeTruthy();
    await answer(own, 'harmAccelerates', 'yes');
    expect(magnitudeQuestion(own)).toBeNull();
    expect(gainsQuestion(own)).toBeNull();
    await answerAll(own, [
      ['addsComplexity', 'no'],
      ['reliesOnUntestedNovelty', 'no'],
      ['affectsOthers', 'no'],
      ['reliesOnAdviceWithoutSkin', 'no'],
      ['locksIn', 'no'],
    ]);

    // Status quo: harm "I don't know" (scenario 2).
    await fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));
    await answerAll(sq, [
      ['reversibility', 'yes'],
      ['reversalCost', 'low'],
      ['ruinRisk', 'no'],
      ['lMaxBoundedness', 'bounded'],
      ['lMaxMagnitude', 'low'],
      ['harmAccelerates', 'unknown'],
      ['upsideShape', 'open'],
      ['addsComplexity', 'no'],
      ['reliesOnUntestedNovelty', 'no'],
      ['affectsOthers', 'no'],
      ['reliesOnAdviceWithoutSkin', 'no'],
      ['locksIn', 'no'],
    ]);
    expect(gainsQuestion(sq)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: T.confirm }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');

    // Scenario 1: firm CONCAVE with the three reasons and a firm Warning naming accelerating harm.
    expect(profileTexts(own)).toContain(T.concave);
    expect(profileTexts(own)).not.toContain(T.doubt);
    expect(reasonsOf(own)).toEqual(T.concaveReasons);
    expect(textsWithin(`evaluation-warning-${own}`).join('')).toContain(T.firmWarning(OWN));
    // Scenario 2: CONCAVE by doubt with the by-doubt Warning.
    expect(profileTexts(sq)).toContain(T.concave);
    expect(profileTexts(sq)).toContain(T.doubt);
    expect(reasonsOf(sq)).toEqual([T.concaveReasons[0], T.concaveReasons[1], T.harmUnknownReason]);
    expect(textsWithin(`evaluation-warning-${sq}-doubt`).join('')).toContain(T.doubtWarning(sqLabel));

    // Scenario 11: no percentages or digits in the reasons or the Warnings.
    const evaluationTexts = [
      ...reasonsOf(own),
      ...reasonsOf(sq),
      ...textsWithin(`evaluation-warning-${own}`),
      ...textsWithin(`evaluation-warning-${sq}-doubt`),
    ];
    expect(evaluationTexts.filter((text) => /[\d%]/.test(text))).toEqual([]);
    expect(allText().filter((text) => text.includes('%'))).toEqual([]);
    expect(await db().getAll('SELECT option_id, harm_accelerates, gains_from_variability FROM option_facts ORDER BY option_id')).toEqual(
      [
        { option_id: own, harm_accelerates: 1, gains_from_variability: null },
        { option_id: sq, harm_accelerates: null, gains_from_variability: null },
      ].sort((a, b) => a.option_id - b.option_id),
    );
  });

  it('scenario 3: convex needs gains; gains "No" -> firm LINEAR; "I don\'t know" -> LINEAR by doubt', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, {
      [own]: robust(),
      [sq]: robust({ gainsFromVariability: false }),
    });
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(T.convex);
    expect(profileTexts(own)).not.toContain(T.doubt);
    expect(reasonsOf(own)).toEqual(T.convexReasons);
    expect(profileTexts(sq)).toContain(T.linear);
    expect(profileTexts(sq)).not.toContain(T.doubt);
    expect(reasonsOf(sq)).toEqual([...T.convexReasons.slice(0, 4), T.noGainsReason]);
    expect(screen.queryByTestId('evaluation-warnings')).toBeNull();

    await act(async () => router.back());
    await confirmFacts(db(), PAST, id, { [own]: robust({ gainsFromVariability: 'unknown' }), [sq]: robust() });
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(T.linear);
    expect(profileTexts(own)).toContain(T.doubt);
    expect(reasonsOf(own)).toEqual([...T.convexReasons.slice(0, 4), T.gainsUnknownReason]);
    expect(reasonsOf(own).concat(reasonsOf(sq)).filter((text) => /[\d%]/.test(text))).toEqual([]);
  });

  it('scenario 4: U >> L with gains "Yes" is CONVEX; with a medium loss the gains question is not shown (firm LINEAR, Barbell)', async () => {
    await start();
    const { id, own, sq } = await seed();
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openFacts(id);
    const base: [string, string][] = [
      ['reversibility', 'yes'],
      ['reversalCost', 'low'],
      ['ruinRisk', 'no'],
      ['lMaxBoundedness', 'bounded'],
    ];
    await answerAll(own, [
      ...base,
      ['lMaxMagnitude', 'low'],
      ['harmAccelerates', 'no'],
      ['upsideShape', 'bounded'],
    ]);
    expect(gainsQuestion(own)).toBeNull();
    await answer(own, 'upsideMagnitude', 'much_larger');
    expect(gainsQuestion(own)).toBeTruthy();
    await answerAll(own, [
      ['gainsFromVariability', 'yes'],
      ['addsComplexity', 'no'],
      ['reliesOnUntestedNovelty', 'no'],
      ['affectsOthers', 'no'],
      ['reliesOnAdviceWithoutSkin', 'no'],
      ['locksIn', 'no'],
    ]);
    await fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));
    await answerAll(sq, [
      ...base,
      ['lMaxMagnitude', 'medium'],
      ['harmAccelerates', 'no'],
      ['upsideShape', 'bounded'],
      ['addsComplexity', 'no'],
      ['reliesOnUntestedNovelty', 'no'],
      ['affectsOthers', 'no'],
      ['reliesOnAdviceWithoutSkin', 'no'],
      ['locksIn', 'no'],
    ]);
    expect(magnitudeQuestion(sq)).toBeNull();
    expect(gainsQuestion(sq)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: T.confirm }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');
    expect(profileTexts(own)).toContain(T.convex);
    expect(profileTexts(own)).not.toContain(T.doubt);
    expect(profileTexts(sq)).toContain(T.linear);
    expect(profileTexts(sq)).not.toContain(T.doubt);
    expect(reasonsOf(sq).some((text) => text === T.noGainsReason || text === T.gainsUnknownReason)).toBe(false);
    expect(screen.getByTestId(`evaluation-signal-${sq}-barbell`)).toBeTruthy();
  });
});

describe('fragility test: prefill, migration, older sealed Evaluations and commit', () => {
  it('scenario 7: the prefill fills both facts when they apply; null leaves them unanswered', async () => {
    const extracted = (overrides: Partial<ExtractedFacts>): ExtractedFacts => ({
      reversibility: 'yes',
      reversalCost: 'low',
      ruinRisk: false,
      lMaxBoundedness: 'bounded',
      lMaxMagnitude: 'low',
      harmAccelerates: null,
      upsideShape: 'open',
      upsideMagnitude: null,
      gainsFromVariability: null,
      addsComplexity: false,
      subtractiveAlternativeExists: null,
      locksIn: false,
      opensOptions: null,
      reliesOnUntestedNovelty: false,
      longStandingAlternativeExists: null,
      affectsOthers: false,
      reliesOnAdviceWithoutSkin: false,
      ruinDomains: [],
      lMaxText: '',
      upsideText: '',
      ...overrides,
    });
    const result: ExtractionResult = {
      options: [
        { description: OWN, isStatusQuo: false, facts: extracted({ harmAccelerates: false, gainsFromVariability: true }) },
        // Harm null -> unanswered; gains does not apply yet and its value is dropped.
        { description: SQ_ES, isStatusQuo: true, facts: extracted({ harmAccelerates: null, gainsFromVariability: true }) },
      ],
      candidateAssumptions: [],
      crisisSignal: false,
    };
    const proxy = jest.fn(async () => ({ ok: true as const, result }));
    setExtractDilemma(proxy);
    await start();
    const { id, own, sq } = await seed();
    await openFacts(id);
    await fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(isChecked(own, 'harmAccelerates', 'no')).toBe(true);
    expect(isChecked(own, 'gainsFromVariability', 'yes')).toBe(true);
    expect(harmQuestion(sq)).toBeTruthy();
    expect(anyChecked(sq, 'harmAccelerates')).toBe(false);
    expect(gainsQuestion(sq)).toBeNull();
    // Nothing is written or evaluated without "Confirmar Hechos".
    expect(await db().getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });

  it('scenario 8: a row from before v8 (both columns NULL) shows CONCAVE by doubt and "I don\'t know" in the form', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, {
      [own]: robust(),
      [sq]: robust({ lMaxBoundedness: 'unbounded' }),
    });
    // The v7 -> v8 migration adds both columns with NULL to every existing row (no backfill).
    await db().run('UPDATE option_facts SET harm_accelerates = NULL, gains_from_variability = NULL');
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(TEXTS.es.concave);
    expect(profileTexts(own)).toContain(TEXTS.es.doubt);
    expect(reasonsOf(own)).toEqual([TEXTS.es.concaveReasons[0], TEXTS.es.concaveReasons[1], TEXTS.es.harmUnknownReason]);
    expect(screen.getByTestId(`evaluation-warning-${own}-doubt`)).toBeTruthy();
    // Unbounded loss: unchanged firm concave, the new facts are not read.
    expect(profileTexts(sq)).toContain(TEXTS.es.concave);
    expect(profileTexts(sq)).not.toContain(TEXTS.es.doubt);

    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Hechos' }));
    await screen.findByTestId('facts-form');
    expect(isChecked(own, 'harmAccelerates', 'unknown')).toBe(true);
    expect(gainsQuestion(own)).toBeNull();
    expect(harmQuestion(sq)).toBeNull();
  });

  /** Revealed Decision whose sealed Evaluation is `sealedEvaluation` for Option `own`. */
  async function seedRevealed(build: (own: number) => { sealedFacts: unknown; sealedEvaluation: unknown; engineVersion: string }) {
    const committedAt = Date.now() - 40 * DAY_MS;
    const repos = repositories(db(), createFixedClock(new Date(committedAt)));
    const dilemma = await repos.dilemmas.create({ text: '¿Acepto?', archetype: null, language: 'es', status: 'committed' });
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

  it('scenario 9: a Decision sealed with a literal 0.7.0 convex Evaluation reveals CONVEX; a 0.8.0 concave-by-harm one reveals CONCAVE', async () => {
    await start();
    const old = await seedRevealed((own) => ({
      engineVersion: '0.7.0',
      sealedFacts: {
        options: [
          {
            optionId: own,
            ruinRisk: false,
            lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
            upside: { text: '', shape: 'bounded', magnitude: 'much_larger' },
          },
        ],
        candidateAssumptions: [],
        confirmedByUser: true,
      },
      sealedEvaluation: {
        engineVersion: '0.7.0',
        reversibility: {
          engineVersion: '0.7.0',
          class: 'canica',
          byDoubt: false,
          options: [{ optionId: own, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] }],
        },
        asymmetry: {
          engineVersion: '0.7.0',
          options: [
            {
              optionId: own,
              profile: 'convex',
              byDoubt: false,
              reasons: ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger'],
            },
          ],
          warnings: [],
        },
        barbell: { engineVersion: '0.7.0', options: [], signals: [] },
        viaNegativa: { engineVersion: '0.7.0', options: [], signals: [] },
        lindy: { engineVersion: '0.7.0', options: [], signals: [] },
        skinInTheGame: { engineVersion: '0.7.0', options: [], signals: [] },
      },
    }));
    await openReveal(old);
    expect(textsWithin('blind-review-reveal-eval-profile')).toContain('CONVEXO');
    expect(screen.queryByTestId('blind-review-reveal-eval-profile-doubt')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-evaluation-unavailable')).toBeNull();

    const current = await seedRevealed((own) => {
      const option: OptionFacts = {
        optionId: own,
        isStatusQuo: false,
        reversibility: 'yes',
        reversalCost: 'low',
        ruinRisk: false,
        ruinDomains: [],
        lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
        upside: { text: '', shape: 'open', magnitude: null },
        harmAccelerates: true,
        gainsFromVariability: null,
        affectsOthers: false,
        reliesOnAdviceWithoutSkin: false,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: false,
        addsComplexity: false,
        subtractiveAlternativeExists: false,
        locksIn: false,
        opensOptions: null,
      };
      const sealedFacts = { options: [option], candidateAssumptions: [], confirmedByUser: true };
      // A 0.8.0 sealed Evaluation has no `optionality` (R7, 0.9.0) or `iatrogenics` (R8, 0.10.0)
      // section: the current output without them, relabelled 0.8.0, is exactly what 0.8.0 sealed.
      const { optionality: _r7, iatrogenics: _r8, ...withoutR7 } = evaluate(sealedFacts);
      const sealedEvaluation = JSON.parse(JSON.stringify(withoutR7).replace(/"0\.10\.0"/g, '"0.8.0"')) as typeof withoutR7;
      expect(sealedEvaluation.engineVersion).toBe('0.8.0');
      expect('optionality' in sealedEvaluation).toBe(false);
      expect('iatrogenics' in sealedEvaluation).toBe(false);
      return { engineVersion: '0.8.0', sealedFacts, sealedEvaluation };
    });
    await act(async () => router.back());
    await openReveal(current);
    expect(textsWithin('blind-review-reveal-eval-profile')).toContain('CÓNCAVO');
    expect(screen.queryByTestId('blind-review-reveal-eval-profile-doubt')).toBeNull();
  });

  it('scenario 10: committing a convex Canica seals harmAccelerates, gainsFromVariability and the current (0.10.0) Evaluation', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: robust(), [sq]: robust({ gainsFromVariability: false }) });
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(TEXTS.es.convex);
    await fireEvent.press(screen.getByRole('button', { name: 'Comprometer Decisión' }));
    await screen.findByTestId('commit-screen');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Entregar los dos proyectos a tiempo');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'El segundo cliente acepta las fechas');
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'Tengo las tardes libres');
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
    expect(sealedFacts.options.find((o) => o.optionId === own)).toMatchObject({ harmAccelerates: false, gainsFromVariability: true });
    expect(sealedFacts.options.find((o) => o.optionId === sq)).toMatchObject({ harmAccelerates: false, gainsFromVariability: false });
    expect(sealedEvaluation.asymmetry.options.find((o) => o.optionId === own)).toMatchObject({ profile: 'convex', byDoubt: false });
    // Committed Facts stay immutable, including the new columns.
    await expect(db().run('UPDATE option_facts SET harm_accelerates = 1 WHERE option_id = ?', [own])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
  });
});
