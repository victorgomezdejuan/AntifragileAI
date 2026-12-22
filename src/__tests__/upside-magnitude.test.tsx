// engine-upside-magnitude: a bounded Upside far larger than a small L_max (U >> L) is convex. The Facts
// form asks for the Upside magnitude only when R2 reads it (D5), the Evaluation shows the new reasons,
// the prefill carries the new fact, rows from before v7 read as "I don't know", sealed Evaluations of
// older Engine versions still reveal and committing seals the new fact (ES and EN). No network.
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
const OWN = 'Dar una charla en el congreso';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

const TEXTS = {
  es: {
    label: 'Comparada con esa pérdida máxima, ¿cómo es la ganancia posible?',
    muchLarger: 'Mucho mayor',
    notMuchLarger: 'No mucho mayor',
    convex: 'CONVEXO',
    linear: 'LINEAL',
    doubt: 'POR DUDA',
    confirm: 'Confirmar Hechos',
    reasons: [
      '• Sin riesgo de Ruina.',
      '• La pérdida máxima está acotada.',
      '• El daño no crece más deprisa que el tamaño del revés.',
      '• La pérdida máxima es pequeña para ti.',
      '• La ganancia posible está limitada.',
      '• La ganancia posible es mucho mayor que la pérdida máxima.',
      '• Las sorpresas y la variabilidad pueden beneficiarla.',
    ],
    medium: '• La pérdida máxima duele, aunque te recuperas.',
    notMuchLargerReason: '• La ganancia posible no es mucho mayor que la pérdida máxima.',
    upsideUnknownReason: '• No has declarado si la ganancia posible es mucho mayor que la pérdida máxima.',
    lMaxUnknownReason: '• No has declarado cómo de grande es la pérdida máxima para ti.',
  },
  en: {
    label: 'Compared with that maximum loss, how big is the possible gain?',
    muchLarger: 'Far larger',
    notMuchLarger: 'Not far larger',
    convex: 'CONVEX',
    linear: 'LINEAR',
    doubt: 'BY DOUBT',
    confirm: 'Confirm Facts',
    reasons: [
      '• No risk of Ruin.',
      '• The maximum loss is capped.',
      '• The harm does not grow faster than the size of the setback.',
      '• The maximum loss is small for you.',
      '• The possible gain is limited.',
      '• The possible gain is far larger than the maximum loss.',
      '• Surprises and variability can benefit it.',
    ],
    medium: '• The maximum loss would hurt, though you would recover.',
    notMuchLargerReason: '• The possible gain is not far larger than the maximum loss.',
    upsideUnknownReason: '• You have not stated whether the possible gain is far larger than the maximum loss.',
    lMaxUnknownReason: '• You have not stated how big the maximum loss is for you.',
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
const question = (optionId: number) => screen.queryByTestId(`fact-${optionId}-upsideMagnitude`);

async function answerAll(optionId: number, pairs: [string, string][]) {
  for (const [field, key] of pairs) await answer(optionId, field, key);
}

/** Canica answers with no Ruin, a bounded small L_max and a bounded Upside (the U >> L case). */
const uGreaterThanL = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  harmAccelerates: false,
  upsideShape: 'bounded',
  upsideMagnitude: 'much_larger',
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
    text: '¿Me presento al congreso?',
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

describe.each(['es', 'en'] as const)('Upside magnitude (U >> L) in %s', (language) => {
  const T = TEXTS[language];

  it('scenarios 1 and 4: the question appears only for no Ruin + bounded + small loss + Upside with a ceiling; "Far larger" -> CONVEX', async () => {
    await start();
    const { id, own, sq } = await seed();
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openFacts(id);

    // Own Option: the question appears once the four conditions hold, right after the Upside shape.
    await answerAll(own, [
      ['reversibility', 'yes'],
      ['reversalCost', 'low'],
      ['ruinRisk', 'no'],
      ['lMaxBoundedness', 'bounded'],
      ['lMaxMagnitude', 'low'],
      ['harmAccelerates', 'no'],
    ]);
    expect(question(own)).toBeNull();
    await answer(own, 'upsideShape', 'bounded');
    expect(question(own)).toBeTruthy();
    expect(screen.getAllByText(T.label).length).toBeGreaterThan(0);
    expect(screen.getAllByText(T.muchLarger).length).toBeGreaterThan(0);
    expect(screen.getAllByText(T.notMuchLarger).length).toBeGreaterThan(0);
    expect(pick(own, 'upsideMagnitude', 'unknown')).toBeTruthy();
    // Unknown L_max magnitude also asks; medium hides it again.
    await answer(own, 'lMaxMagnitude', 'unknown');
    expect(question(own)).toBeTruthy();
    await answer(own, 'lMaxMagnitude', 'medium');
    expect(question(own)).toBeNull();
    await answer(own, 'lMaxMagnitude', 'low');
    await answerAll(own, [
      ['upsideMagnitude', 'much_larger'],
      ['gainsFromVariability', 'yes'],
      ['addsComplexity', 'no'],
      ['reliesOnUntestedNovelty', 'no'],
      ['affectsOthers', 'no'],
      ['reliesOnAdviceWithoutSkin', 'no'],
      ['locksIn', 'no'],
    ]);

    // Status quo: medium loss with a ceiling -> the question is not shown (scenario 4).
    await answerAll(sq, [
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
    ]);
    expect(question(sq)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: T.confirm }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');

    // Scenario 1: CONVEX, firm, with the reasons in order (0.8.0: plus harm and gains) and no Barbell Signal.
    const own_ = profileTexts(own);
    expect(own_).toContain(T.convex);
    expect(own_).not.toContain(T.doubt);
    expect(own_.filter((text) => text.startsWith('•'))).toEqual(T.reasons);
    expect(screen.queryByTestId(`evaluation-signal-${own}-barbell`)).toBeNull();
    expect(screen.queryByTestId(`evaluation-signal-${own}-barbell-doubt`)).toBeNull();
    // Scenario 4: firm LINEAR with the medium-loss reason; the Barbell Signal as before.
    const sq_ = profileTexts(sq);
    expect(sq_).toContain(T.linear);
    expect(sq_).not.toContain(T.doubt);
    expect(sq_).toContain(T.medium);
    expect(screen.getByTestId(`evaluation-signal-${sq}-barbell`)).toBeTruthy();

    expect(allText().filter((text) => text.includes('%'))).toEqual([]);
    expect(
      await db().getAll('SELECT option_id, upside_magnitude FROM option_facts ORDER BY option_id'),
    ).toEqual(
      [
        { option_id: own, upside_magnitude: 'much_larger' },
        { option_id: sq, upside_magnitude: null },
      ].sort((a, b) => a.option_id - b.option_id),
    );
  });

  it('scenarios 2 and 3: "Not far larger" is firm LINEAR; "I don\'t know" (Upside or L_max magnitude) is LINEAR by doubt, never convex', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, {
      [own]: uGreaterThanL({ upsideMagnitude: 'not_much_larger' }),
      [sq]: uGreaterThanL({ upsideMagnitude: 'unknown' }),
    });
    if (language === 'en') await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(T.linear);
    expect(profileTexts(own)).not.toContain(T.doubt);
    expect(profileTexts(own)).toContain(T.notMuchLargerReason);
    expect(profileTexts(sq)).toContain(T.linear);
    expect(profileTexts(sq)).toContain(T.doubt);
    expect(profileTexts(sq)).toContain(T.upsideUnknownReason);
    expect(screen.queryByText(T.convex)).toBeNull();

    // L_max magnitude "I don't know" with "Far larger": linear by doubt as well.
    await act(async () => router.back());
    await confirmFacts(db(), PAST, id, {
      [own]: uGreaterThanL({ lMaxMagnitude: 'unknown' }),
      [sq]: uGreaterThanL({ lMaxMagnitude: 'unknown', upsideMagnitude: 'unknown' }),
    });
    await openEvaluation(id);
    for (const optionId of [own, sq]) {
      expect(profileTexts(optionId)).toContain(T.linear);
      expect(profileTexts(optionId)).toContain(T.doubt);
      expect(profileTexts(optionId)).toContain(T.lMaxUnknownReason);
    }
    expect(screen.queryByText(T.convex)).toBeNull();
  });
});

describe('Upside magnitude: unchanged cases, prefill, migration, older sealed Evaluations and commit', () => {
  it('scenario 5: open or unknown Upside, Ruin not "No" or L_max not bounded -> the question is not shown', async () => {
    await start();
    const { id, own } = await seed();
    await openFacts(id);
    await answerAll(own, [
      ['ruinRisk', 'no'],
      ['lMaxBoundedness', 'bounded'],
      ['lMaxMagnitude', 'low'],
      ['harmAccelerates', 'no'],
      ['upsideShape', 'bounded'],
    ]);
    expect(question(own)).toBeTruthy();
    for (const [field, key] of [
      ['upsideShape', 'open'],
      ['upsideShape', 'unknown'],
    ]) {
      await answer(own, field, key);
      expect(question(own)).toBeNull();
    }
    await answer(own, 'upsideShape', 'bounded');
    for (const key of ['yes', 'unknown']) {
      await answer(own, 'ruinRisk', key);
      expect(question(own)).toBeNull();
    }
    await answer(own, 'ruinRisk', 'no');
    for (const key of ['unbounded', 'unknown']) {
      await answer(own, 'lMaxBoundedness', key);
      expect(question(own)).toBeNull();
    }
    await answer(own, 'lMaxBoundedness', 'bounded');
    expect(question(own)).toBeTruthy();
  });

  it('scenario 7: the prefill fills the answer when it applies; null leaves it unanswered', async () => {
    const extracted = (overrides: Partial<ExtractedFacts>): ExtractedFacts => ({
      reversibility: 'yes',
      reversalCost: 'low',
      ruinRisk: false,
      lMaxBoundedness: 'bounded',
      lMaxMagnitude: 'low',
      harmAccelerates: false,
      upsideShape: 'bounded',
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
        { description: OWN, isStatusQuo: false, facts: extracted({ upsideMagnitude: 'much_larger' }) },
        { description: SQ_ES, isStatusQuo: true, facts: extracted({ upsideMagnitude: null }) },
      ],
      candidateAssumptions: [],
      crisisSignal: false,
    };
    const proxy = jest.fn(async () => ({ ok: true as const, result }));
    setExtractDilemma(proxy);
    await start();
    const { id, own, sq } = await seed();
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Analizando…' })).toBeNull());
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(isChecked(own, 'upsideMagnitude', 'much_larger')).toBe(true);
    expect(question(sq)).toBeTruthy();
    expect(anyChecked(sq, 'upsideMagnitude')).toBe(false);
    // Nothing is written or evaluated without "Confirmar Hechos".
    expect(await db().getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });

  it('scenario 8: a row from before v7 (upside_magnitude NULL) shows LINEAR by doubt and "I don\'t know" in the form', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: uGreaterThanL(), [sq]: uGreaterThanL({ lMaxMagnitude: 'high' }) });
    // The v6 -> v7 migration adds the column with NULL to every existing row (no backfill).
    await db().run('UPDATE option_facts SET upside_magnitude = NULL');
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(TEXTS.es.linear);
    expect(profileTexts(own)).toContain(TEXTS.es.doubt);
    expect(profileTexts(own)).toContain(TEXTS.es.upsideUnknownReason);
    // High loss: the Upside magnitude is not read, firm linear as before.
    expect(profileTexts(sq)).toContain(TEXTS.es.linear);
    expect(profileTexts(sq)).not.toContain(TEXTS.es.doubt);

    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Hechos' }));
    await screen.findByTestId('facts-form');
    expect(isChecked(own, 'upsideMagnitude', 'unknown')).toBe(true);
    expect(question(sq)).toBeNull();
  });

  /** Revealed Decision whose sealed Evaluation is `sealedEvaluation` for Option `own`. */
  async function seedRevealed(build: (own: number) => { sealedFacts: unknown; sealedEvaluation: unknown; engineVersion: string }) {
    const committedAt = Date.now() - 40 * DAY_MS;
    const repos = repositories(db(), createFixedClock(new Date(committedAt)));
    const dilemma = await repos.dilemmas.create({ text: '¿Me presento?', archetype: null, language: 'es', status: 'committed' });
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

  it('scenario 9: a Decision sealed with a literal 0.6.0 Evaluation reveals LINEAR; a current-Engine U >> L one reveals CONVEX', async () => {
    await start();
    const old = await seedRevealed((own) => ({
      engineVersion: '0.6.0',
      sealedFacts: {
        options: [{ optionId: own, lMax: { text: '', boundedness: 'bounded', magnitude: 'low' }, upside: { text: '', shape: 'bounded' } }],
        candidateAssumptions: [],
        confirmedByUser: true,
      },
      sealedEvaluation: {
        engineVersion: '0.6.0',
        reversibility: {
          engineVersion: '0.6.0',
          class: 'canica',
          byDoubt: false,
          options: [{ optionId: own, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] }],
        },
        asymmetry: {
          engineVersion: '0.6.0',
          options: [{ optionId: own, profile: 'linear', byDoubt: false, reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_bounded'] }],
          warnings: [],
        },
        barbell: { engineVersion: '0.6.0', options: [], signals: [] },
        viaNegativa: { engineVersion: '0.6.0', options: [], signals: [] },
        lindy: { engineVersion: '0.6.0', options: [], signals: [] },
        skinInTheGame: { engineVersion: '0.6.0', options: [], signals: [] },
      },
    }));
    await openReveal(old);
    expect(textsWithin('blind-review-reveal-eval-profile')).toContain('LINEAL');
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
        upside: { text: '', shape: 'bounded', magnitude: 'much_larger' },
        harmAccelerates: false,
        gainsFromVariability: true,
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
      return { engineVersion: '0.10.0', sealedFacts, sealedEvaluation: evaluate(sealedFacts) };
    });
    await openReveal(current);
    expect(textsWithin('blind-review-reveal-eval-profile')).toContain('CONVEXO');
    expect(screen.queryByTestId('blind-review-reveal-eval-profile-doubt')).toBeNull();
  });

  it('scenario 10: committing a U >> L Canica seals upside.magnitude and the current (0.10.0) Evaluation', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own]: uGreaterThanL(), [sq]: uGreaterThanL({ upsideMagnitude: 'not_much_larger' }) });
    await openEvaluation(id);
    expect(profileTexts(own)).toContain(TEXTS.es.convex);
    await fireEvent.press(screen.getByRole('button', { name: 'Comprometer Decisión' }));
    await screen.findByTestId('commit-screen');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Dar la charla y recibir dos contactos');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'Me aceptan la propuesta');
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'Tengo tiempo para prepararla');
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
    expect(sealedFacts.options.find((o) => o.optionId === own)?.upside.magnitude).toBe('much_larger');
    expect(sealedFacts.options.find((o) => o.optionId === sq)?.upside.magnitude).toBe('not_much_larger');
    expect(sealedEvaluation.asymmetry.options.find((o) => o.optionId === own)).toMatchObject({ profile: 'convex', byDoubt: false });
    // Committed Facts stay immutable.
    await expect(db().run("UPDATE option_facts SET upside_magnitude = NULL WHERE option_id = ?", [own])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
  });
});
