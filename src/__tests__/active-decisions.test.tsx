// active-decisions-list: the Active tab lists in-flight Decisions (`active`/`pending_review`)
// as Decision Cards with a per-class band, class chip, derived Validity chip, chosen Option
// and Dilemma text; in-memory Validity filters and an empty state. Never shows
// Sealed Reasoning (D3), the Barbell parts (D4), or `%`. No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import {
  getDatabase,
  resetDatabaseForTests,
  type AssumptionState,
  type AssumptionWeight,
  type DecisionStatus,
  type ReversibilityClass,
} from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const SQ_ES = 'No actuar / mantener la situación actual';
const SENTINELS = [
  'SENTINEL-CRITERION',
  'SENTINEL-LMAX',
  'SENTINEL-PREMORTEM',
  'SENTINEL-CONTAINMENT',
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-ASSUMPTION',
];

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
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });
const cardIds = () =>
  screen
    .queryAllByTestId(/^active-decision-\d+$/)
    .map((node) => Number(String(node.props.testID).replace('active-decision-', '')));
const chipText = (testID: string) => flatten(within(screen.getByTestId(testID)).getByText(/.+/).props.children);
const bandColor = (id: number) =>
  StyleSheet.flatten(screen.getByTestId(`active-decision-band-${id}`).props.style).borderLeftColor;

const clock = createFixedClock(new Date('2026-03-01T09:00:00.000Z'));

type SeedOptions = {
  klass?: ReversibilityClass;
  status?: DecisionStatus;
  assumptions?: [AssumptionWeight, AssumptionState][];
  barbell?: boolean;
  text?: string;
  option?: string;
};

/** Seeds a committed Dilemma with its Decision and Assumptions (with state) and advances the clock one day. */
async function seedDecision(opts: SeedOptions = {}) {
  const repos = repositories(db(), clock);
  const dilemma = await repos.dilemmas.create({ text: opts.text ?? 'Mi Dilema', language: 'es', status: 'committed' });
  await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
  const own = await repos.options.create({
    dilemmaId: dilemma.id,
    position: 1,
    description: opts.option ?? 'Mi Opción',
    isStatusQuo: false,
  });
  const ventana = opts.klass === 'ventana';
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    reversibilityClass: opts.klass ?? 'canica',
    successCriterion: 'SENTINEL-CRITERION',
    initialConfidence: 73,
    lMax: 'SENTINEL-LMAX',
    preMortem: ventana ? 'SENTINEL-PREMORTEM' : null,
    containmentPlan: ventana ? 'SENTINEL-CONTAINMENT' : null,
    barbellSafe: opts.barbell ? 'SENTINEL-SAFE' : null,
    barbellBet: opts.barbell ? 'SENTINEL-BET' : null,
    status: opts.status ?? 'active',
  });
  const assumptions = opts.assumptions ?? [
    ['key', 'intact'],
    ['secondary', 'intact'],
  ];
  for (const [position, [weight, state]] of assumptions.entries()) {
    await repos.assumptions.create({ decisionId: decision.id, position, text: 'SENTINEL-ASSUMPTION', weight, state });
  }
  clock.advanceBy(DAY_MS);
  return decision.id;
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openActive(title = 'Activas') {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname('/active'));
  await screen.findByTestId('active-decisions-screen');
}

/** Scenario 1: A Fresh (Canica), B Aging (Canica), C Stale (Ventana), in that commit order. */
async function seedThree() {
  const a = await seedDecision({ text: 'Dilema A', option: 'Opción A', assumptions: [['key', 'intact'], ['secondary', 'intact']] });
  const b = await seedDecision({ text: 'Dilema B', option: 'Opción B', assumptions: [['key', 'intact'], ['secondary', 'weakened']] });
  const c = await seedDecision({
    klass: 'ventana',
    text: 'Dilema C',
    option: 'Opción C',
    assumptions: [['key', 'broken'], ['secondary', 'intact']],
  });
  return { a, b, c };
}

describe('Active tab (active-decisions-list)', () => {
  it('scenario 1: three Decisions in the three Validity states, with band and chips; no Sealed Reasoning or %', async () => {
    await start();
    const { a, b, c } = await seedThree();
    await openActive();

    await waitFor(() => expect(cardIds()).toEqual([c, b, a]));
    expect(chipText(`active-decision-validity-${a}`)).toBe('FRESH');
    expect(chipText(`active-decision-validity-${b}`)).toBe('AGING');
    expect(chipText(`active-decision-validity-${c}`)).toBe('STALE');
    expect(chipText(`active-decision-class-${a}`)).toBe('CANICA');
    expect(chipText(`active-decision-class-${b}`)).toBe('CANICA');
    expect(chipText(`active-decision-class-${c}`)).toBe('VENTANA');
    expect(bandColor(a)).toBe(semantic.convex);
    expect(bandColor(b)).toBe(semantic.convex);
    expect(bandColor(c)).toBe(semantic.ruin);
    expect(StyleSheet.flatten(screen.getByTestId(`active-decision-band-${c}`).props.style).borderLeftWidth).toBe(3);

    for (const [id, letter] of [[a, 'A'], [b, 'B'], [c, 'C']] as const) {
      expect(screen.getByTestId(`active-decision-option-${id}`).props.children).toBe(`Opción ${letter}`);
      expect(screen.getByTestId(`active-decision-dilemma-${id}`).props.children).toBe(`Dilema ${letter}`);
    }

    const texts = allText();
    SENTINELS.forEach((sentinel) => expect(texts.join('\n')).not.toContain(sentinel));
    expect(texts.some((text) => text.includes('%'))).toBe(false);
    expect(texts.some((text) => text.includes('73'))).toBe(false);
    expect(screen.queryByTestId(/^active-decision-barbell-/)).toBeNull();
    // `assumption-checkin` (D8): the whole card is a single button that only navigates to the Check-in;
    // there are no other controls inside (Validity is not editable).
    const card = screen.getByTestId(`active-decision-${a}`);
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe('Abrir el Check-in de Supuestos de Opción A');
    expect(within(card).queryAllByRole('radio')).toHaveLength(0);
    expect(within(screen.getByTestId(`active-decision-validity-${a}`)).queryAllByRole('button')).toHaveLength(0);
    await fireEvent.press(card);
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${a}`));
  });

  it('scenario 2: Key intact + Secondary broken is AGING, not STALE', async () => {
    await start();
    const id = await seedDecision({ assumptions: [['key', 'intact'], ['secondary', 'broken']] });
    await openActive();
    await screen.findByTestId(`active-decision-${id}`);
    expect(chipText(`active-decision-validity-${id}`)).toBe('AGING');
  });

  it('scenario 3: filters show counts and filter in memory', async () => {
    await start();
    const { a, b, c } = await seedThree();
    await openActive();
    await waitFor(() => expect(cardIds()).toHaveLength(3));

    expect(screen.getByRole('button', { name: 'Todas (3)' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Fresh (1)' })).not.toBeSelected();
    expect(screen.getByRole('button', { name: 'Aging (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stale (1)' })).toBeTruthy();
    expect(screen.getByTestId('active-decisions-filter-all')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Stale (1)' }));
    expect(cardIds()).toEqual([c]);
    expect(screen.getByRole('button', { name: 'Stale (1)' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Todas (3)' })).not.toBeSelected();

    await fireEvent.press(screen.getByRole('button', { name: 'Fresh (1)' }));
    expect(cardIds()).toEqual([a]);
    await fireEvent.press(screen.getByRole('button', { name: 'Aging (1)' }));
    expect(cardIds()).toEqual([b]);

    await fireEvent.press(screen.getByRole('button', { name: 'Todas (3)' }));
    expect(cardIds()).toEqual([c, b, a]);
    for (const filter of ['all', 'fresh', 'aging', 'stale']) {
      expect(StyleSheet.flatten(screen.getByTestId(`active-decisions-filter-${filter}`).props.style).minHeight).toBeGreaterThanOrEqual(44);
    }
  });

  it('scenario 4: a filter with no results shows the message and no cards', async () => {
    await start();
    await seedDecision();
    await seedDecision();
    await openActive();
    await waitFor(() => expect(cardIds()).toHaveLength(2));

    await fireEvent.press(screen.getByRole('button', { name: 'Stale (0)' }));
    expect(cardIds()).toEqual([]);
    expect(screen.getByTestId('active-decisions-filter-empty').props.children).toBe('Ninguna Decisión activa en Stale.');
  });

  it('scenario 5: with no in-flight Decisions there is an empty state without filters; "Plantear un Dilema" opens /dilemma/new', async () => {
    await start();
    // Only out-of-flight Decisions and an uncommitted Dilemma.
    await seedDecision({ status: 'reviewed' });
    await seedDecision({ status: 'archived' });
    await seedDecision({ status: 'reverted' });
    await repositories(db(), clock).dilemmas.create({ text: 'Sin comprometer', language: 'es' });
    await openActive();

    expect(await screen.findByTestId('active-decisions-empty')).toBeTruthy();
    expect(screen.getByText('Aún no tienes Decisiones activas')).toBeTruthy();
    expect(screen.queryByTestId('active-decisions-filters')).toBeNull();
    expect(cardIds()).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();

    await fireEvent.press(within(screen.getByTestId('active-decisions-empty')).getByRole('button', { name: 'Plantear un Dilema' }));
    await waitFor(() => expect(screen).toHavePathname('/dilemma/new'));
  });

  it('includes Decisions pending review', async () => {
    await start();
    const pending = await seedDecision({ status: 'pending_review' });
    await openActive();
    await waitFor(() => expect(cardIds()).toEqual([pending]));
  });

  it('scenario 6: with a sealed Barbell shows the template Bar and the note, never the parts text', async () => {
    await start();
    const plain = await seedDecision();
    const withBarbell = await seedDecision({ barbell: true });
    await openActive();
    await screen.findByTestId(`active-decision-${withBarbell}`);

    expect(screen.getByTestId(`active-decision-barbell-${withBarbell}`)).toBeTruthy();
    expect(screen.queryByTestId(`active-decision-barbell-${plain}`)).toBeNull();
    expect(screen.getByText('Parte segura ~90')).toBeTruthy();
    expect(screen.getByText('Apuesta convexa ~10')).toBeTruthy();
    expect(
      screen.getByText('Estructura Barbell sellada: verás sus partes al registrar el Resultado Real.'),
    ).toBeTruthy();
    const texts = allText().join('\n');
    expect(texts).not.toContain('SENTINEL-SAFE');
    expect(texts).not.toContain('SENTINEL-BET');
  });

  it('scenario 7: a real commit shows up as FRESH when the tab is refocused', async () => {
    await start();
    await openActive();
    expect(await screen.findByTestId('active-decisions-empty')).toBeTruthy();

    const answers: OptionFactsAnswers = {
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
    };
    const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
    const id = await createDraft(db(), PAST, {
      text: '¿Pruebo un curso de cerámica?',
      archetype: null,
      options: ['Apuntarme'],
      language: 'es',
      statusQuoLabel: SQ_ES,
    });
    const draft = (await loadDraft(db(), id))!;
    const own = draft.options[0].id;
    await confirmFacts(db(), PAST, id, { [own]: answers, [draft.statusQuo!.id]: answers });

    await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
    await screen.findByTestId('evaluation-screen');
    await fireEvent.press(screen.getByRole('button', { name: 'Comprometer Decisión' }));
    await screen.findByTestId('commit-screen');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Ir a 6 de 8 clases');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'Tengo libres los martes');
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'El taller sigue abierto');
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');
    await fireEvent.press(screen.getByTestId('commit-done-back'));
    await waitFor(() => expect(screen).toHavePathname('/'));

    await openActive();
    await waitFor(() => expect(cardIds()).toHaveLength(1));
    const [decisionId] = cardIds();
    expect(chipText(`active-decision-validity-${decisionId}`)).toBe('FRESH');
    expect(chipText(`active-decision-class-${decisionId}`)).toBe('CANICA');
    expect(screen.getByTestId(`active-decision-option-${decisionId}`).props.children).toBe('Apuntarme');
    const texts = allText().join('\n');
    expect(texts).not.toContain('Ir a 6 de 8 clases');
    expect(texts).not.toContain('Tengo libres los martes');
  });

  it('scenario 8: in English, filters, chips, notes and empty state come from the EN catalog; user text is not translated', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    await openActive('Active');
    expect(await screen.findByText('No active Decisions yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();

    const id = await seedDecision({ klass: 'ventana', barbell: true, text: 'Mi Dilema en español', option: 'Opción propia' });
    await fireEvent.press(tabButton('Intake'));
    await openActive('Active');
    await screen.findByTestId(`active-decision-${id}`);

    expect(screen.getByRole('button', { name: 'All (1)' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Stale (0)' })).toBeTruthy();
    expect(chipText(`active-decision-validity-${id}`)).toBe('FRESH');
    expect(chipText(`active-decision-class-${id}`)).toBe('WINDOW');
    expect(screen.getByText('CHOSEN OPTION')).toBeTruthy();
    expect(screen.getByText('Opción propia')).toBeTruthy();
    expect(screen.getByText('Mi Dilema en español')).toBeTruthy();
    expect(
      screen.getByText('Barbell structure sealed: you will see its parts once you record the Actual Outcome.'),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Aging (0)' }));
    expect(screen.getByTestId('active-decisions-filter-empty').props.children).toBe('No active Decisions in Aging.');
  });

  it('a load error shows a warning, with no empty state and no console logging', async () => {
    await start();
    const getAll = jest.spyOn(db(), 'getAll').mockRejectedValueOnce(new Error('SENTINEL-ERROR'));
    const consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
    try {
      await openActive();
      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(screen.getByText('No se pudieron cargar tus Decisiones. Vuelve a abrir la pestaña.')).toBeTruthy();
      expect(screen.queryByTestId('active-decisions-empty')).toBeNull();
      consoleSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    } finally {
      getAll.mockRestore();
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
  });
});
