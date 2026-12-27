// canica-experiment-framing: when committing a Canica, `/commit/[id]` offers the optional, collapsed
// "Experimento" section (what the user wants to learn, cost cap, stop rule; all three or none). It is
// sealed in the same transaction, hidden by the anti-hindsight shield (committed state shows only a
// template note) and shown in the Blind Review reveal and the revealed history detail. Never offered
// for a Ventana. `systemClock.now` delegates to a `FixedClock` (T0) to reach day 30. No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS, systemClock } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const T0 = Date.parse('2030-03-10T09:00:00.000Z');
const SQ_ES = 'No actuar / mantener la situación actual';
const DILEMMA = '¿Pruebo un taller de cerámica online?';
const OWN = 'Apuntarme al taller';
const CRITERION = 'Terminar el taller y saber si me gusta';
const KEY_ASSUMPTION = 'Tengo dos tardes libres';
const SECONDARY_ASSUMPTION = 'El curso es bueno';
const LEARNING = 'Si alguien pagaría por el taller';
const COST_CAP = '20 € y dos tardes';
const STOP_RULE = 'Paro si tras dos sesiones no me engancha';
const EXPERIMENT_TEXTS = [LEARNING, COST_CAP, STOP_RULE];
const CRISIS = 'A veces pienso en quitarme la vida';
const OUTCOME = 'Hice dos sesiones y lo dejé';

const ES = {
  commit: 'Comprometer Decisión',
  title: 'Experimento',
  chip: 'EXPERIMENTO',
  optional: 'OPCIONAL',
  open: 'Plantear como Experimento',
  close: 'Quitar el Experimento',
  learning: 'Qué quieres aprender',
  costCap: 'Tope de coste',
  stopRule: 'Regla de parada',
  incomplete: 'Para el Experimento, rellena las tres partes o quita el Experimento.',
  done: 'Experimento sellado: verás qué querías aprender, tu tope de coste y tu regla de parada cuando reveles la Revisión a Ciegas.',
  revealTitle: 'LO PLANTEASTE COMO UN EXPERIMENTO',
  revealLearning: 'QUÉ QUERÍAS APRENDER',
  revealCostCap: 'TU TOPE DE COSTE',
  revealStopRule: 'TU REGLA DE PARADA',
};
const EN: typeof ES = {
  commit: 'Commit decision',
  title: 'Experiment',
  chip: 'EXPERIMENT',
  optional: 'OPTIONAL',
  open: 'Frame as an Experiment',
  close: 'Remove the Experiment',
  learning: 'What you want to learn',
  costCap: 'Cost cap',
  stopRule: 'Stop rule',
  incomplete: 'For the Experiment, fill in all three parts or remove the Experiment.',
  done: 'Experiment sealed: you will see what you wanted to learn, your cost cap and your stop rule when you reveal the Blind Review.',
  revealTitle: 'YOU FRAMED IT AS AN EXPERIMENT',
  revealLearning: 'WHAT YOU WANTED TO LEARN',
  revealCostCap: 'YOUR COST CAP',
  revealStopRule: 'YOUR STOP RULE',
};

const clock = createFixedClock(new Date(T0));
const spies: jest.SpyInstance[] = [];
const spy = <T extends jest.SpyInstance>(instance: T): T => {
  spies.push(instance);
  return instance;
};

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
  clock.set(new Date(T0));
  spy(jest.spyOn(systemClock, 'now').mockImplementation(() => clock.now()));
});

afterEach(() => {
  // No `jest.restoreAllMocks()`: it would also clear the global `openExpoSqliteDatabase` mock.
  spies.splice(0).forEach((instance) => instance.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const allInputValues = () =>
  screen.container.queryAll((node) => node.type === 'TextInput').map((node) => String(node.props.value ?? ''));
const textOf = (testID: string) => {
  const element = screen.getByTestId(testID);
  if (element.type === 'Text') return flatten(element.props.children);
  return element
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children))
    .join('\n');
};

const canicaFacts = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  lMaxText: 'Veinte euros',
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
const ventanaFacts = () => canicaFacts({ reversibility: 'no', reversalCost: 'high', lMaxText: 'Doce meses de ahorro' });

async function seed(own: OptionFactsAnswers = canicaFacts()) {
  const seedClock = createFixedClock(new Date(T0 - DAY_MS));
  const id = await createDraft(db(), seedClock, { text: DILEMMA, archetype: null, options: [OWN], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  const ownId = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  await confirmFacts(db(), seedClock, id, { [ownId]: own, [sq]: canicaFacts() });
  return { id, own: ownId, sq };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openCommit(id: number, action = ES.commit) {
  await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
  await fireEvent.press(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(screen).toHavePathname(`/commit/${id}`));
  await screen.findByTestId('commit-screen');
}

async function fillCommon(optionId: number) {
  await fireEvent.press(screen.getByTestId(`commit-option-${optionId}`));
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), CRITERION);
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), KEY_ASSUMPTION);
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), SECONDARY_ASSUMPTION);
}

const toggle = async () => fireEvent.press(screen.getByTestId('commit-experiment-toggle'));
async function fillExperiment(learning = LEARNING, costCap = COST_CAP, stopRule = STOP_RULE) {
  await fireEvent.changeText(screen.getByTestId('commit-experiment-learning-input'), learning);
  await fireEvent.changeText(screen.getByTestId('commit-experiment-cost-cap-input'), costCap);
  await fireEvent.changeText(screen.getByTestId('commit-experiment-stop-rule-input'), stopRule);
}

const submit = async () => fireEvent.press(screen.getByTestId('commit-submit'));
const counts = async () => ({
  decision: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM decision'))?.n,
  assumption: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM assumption'))?.n,
  blind_review: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM blind_review'))?.n,
});
const NOTHING = { decision: 0, assumption: 0, blind_review: 0 };
const dilemmaStatus = async (id: number) =>
  (await db().getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [id]))?.status;
const experimentColumns = async (id: number) =>
  db().getFirst<{ experiment_learning: string | null; experiment_cost_cap: string | null; experiment_stop_rule: string | null }>(
    'SELECT experiment_learning, experiment_cost_cap, experiment_stop_rule FROM decision WHERE dilemma_id = ?',
    [id],
  );
const NULLS = { experiment_learning: null, experiment_cost_cap: null, experiment_stop_rule: null };
const decisionIdOf = async (id: number) =>
  (await db().getFirst<{ id: number }>('SELECT id FROM decision WHERE dilemma_id = ?', [id]))!.id;
const errorText = () => screen.getByRole('alert').props.children;

/** Anti-hindsight shield: no Experiment text visible or in any input. */
const expectNoExperimentText = () => {
  expect(allText().filter((text) => EXPERIMENT_TEXTS.some((value) => text.includes(value)))).toEqual([]);
  expect(allInputValues().filter((value) => EXPERIMENT_TEXTS.some((text) => value.includes(text)))).toEqual([]);
};

/** Records the day-30 Blind Review through the UI, checks the shield, reveals and returns. */
async function recordAndReveal(decisionId: number) {
  clock.set(new Date(T0 + 30 * DAY_MS));
  await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(decisionId) } }));
  await screen.findByTestId('blind-review-screen');
  expectNoExperimentText();
  await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), OUTCOME);
  await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
  await fireEvent.press(screen.getByTestId('blind-review-loss-small'));
  await fireEvent.press(screen.getByTestId('blind-review-gain-no'));
  const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
  await fireEvent.press(screen.getByTestId('blind-review-submit'));
  const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
  await act(async () => buttons[1].onPress?.());
  await screen.findByTestId('blind-review-recorded');
  expectNoExperimentText();
  await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
  await screen.findByTestId('blind-review-reveal');
}

describe('Experiment framing when committing a Canica', () => {
  it('scenario 1: collapsed optional card on a Canica; expanding shows the three fields with their limits', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);

    expect(screen.getByTestId('commit-experiment')).toBeTruthy();
    expect(screen.getByRole('header', { name: ES.title })).toBeTruthy();
    expect(screen.getByText(ES.chip)).toBeTruthy();
    expect(screen.getByText(ES.optional)).toBeTruthy();
    expect(screen.getByText(/^Puedes plantear esta Canica como un Experimento/)).toBeTruthy();
    expect(screen.getByRole('button', { name: ES.open })).toBeTruthy();
    expect(screen.queryByTestId('commit-experiment-learning-input')).toBeNull();

    // Position (D6): after the Option (and the Barbell, if any) and before the Criterion.
    const ids = screen.container
      .queryAll((node) => typeof node.props.testID === 'string')
      .map((node) => node.props.testID as string);
    expect(ids.indexOf('commit-option')).toBeLessThan(ids.indexOf('commit-experiment'));
    expect(ids.indexOf('commit-experiment')).toBeLessThan(ids.indexOf('commit-criterion'));

    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await toggle();
    expect(screen.getByRole('button', { name: ES.close })).toBeTruthy();
    expect(screen.getByTestId('commit-experiment-learning-input').props.maxLength).toBe(300);
    expect(screen.getByTestId('commit-experiment-cost-cap-input').props.maxLength).toBe(200);
    expect(screen.getByTestId('commit-experiment-stop-rule-input').props.maxLength).toBe(300);
    expect(screen.getByLabelText(ES.learning)).toBeTruthy();
    expect(screen.getByLabelText(ES.costCap)).toBeTruthy();
    expect(screen.getByLabelText(ES.stopRule)).toBeTruthy();
    // No "%" on the commit screen (the Confidence suffix reads "de 100").
    expect(allText().filter((text) => text.includes('%'))).toEqual([]);
  });

  it('scenario 1: a Ventana Dilemma never shows the Experiment card', async () => {
    await start();
    const { id, own, sq } = await seed(ventanaFacts());
    await openCommit(id, 'Comprometer Ventana');
    expect(screen.queryByTestId('commit-experiment')).toBeNull();
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.queryByTestId('commit-experiment')).toBeNull();
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-experiment')).toBeNull();
    expect(screen.queryByText(ES.open)).toBeNull();
  });

  it('scenario 2: collapsed -> commits with NULL×3 and no Experiment note', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.queryByTestId('commit-done-experiment')).toBeNull();
    expect(await experimentColumns(id)).toEqual(NULLS);
  });

  it.each([
    ['empty', '', '', ''],
    ['whitespace only', '  ', ' \n ', '\t'],
  ])('scenario 2: expanded with %s parts -> NULL×3 and no note', async (_name, a, b, c) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    await fillExperiment(a, b, c);
    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.queryByTestId('commit-done-experiment')).toBeNull();
    expect(await experimentColumns(id)).toEqual(NULLS);
  });

  it('scenarios 3, 9, 10: seals the trimmed parts, shows only the template note, stays hidden until the reveal, then appears in the reveal and the revealed history', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    await fillExperiment(`  ${LEARNING} `, `${COST_CAP}\n`, ` ${STOP_RULE}`);
    await submit();

    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(await experimentColumns(id)).toEqual({
      experiment_learning: LEARNING,
      experiment_cost_cap: COST_CAP,
      experiment_stop_rule: STOP_RULE,
    });
    expect(await counts()).toEqual({ decision: 1, assumption: 2, blind_review: 1 });
    expect(textOf('commit-done-experiment')).toBe(ES.done);
    expectNoExperimentText();
    const decisionId = await decisionIdOf(id);

    // Active, Check-in and the unrevealed history detail: nothing of the Experiment.
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Dilemas' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    await act(async () => router.push('/active'));
    await screen.findByTestId(`active-decision-${decisionId}`);
    expectNoExperimentText();
    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decisionId) } }));
    await screen.findByTestId('checkin-screen');
    expectNoExperimentText();
    await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(decisionId) } }));
    await screen.findByTestId('history-detail-screen');
    expectNoExperimentText();
    expect(screen.queryByTestId('blind-review-reveal-experiment')).toBeNull();

    // Day 30: record (the form shows nothing of the Experiment) and reveal.
    await recordAndReveal(decisionId);
    expect(screen.getByTestId('blind-review-reveal-experiment')).toBeTruthy();
    const block = textOf('blind-review-reveal-experiment');
    [ES.chip, ES.revealTitle].forEach((label) => expect(block).toContain(label));
    expect(textOf('blind-review-reveal-experiment-learning')).toBe(`${ES.revealLearning}\n${LEARNING}`);
    expect(textOf('blind-review-reveal-experiment-cost-cap')).toBe(`${ES.revealCostCap}\n${COST_CAP}`);
    expect(textOf('blind-review-reveal-experiment-stop-rule')).toBe(`${ES.revealStopRule}\n${STOP_RULE}`);
    // Inside "What you thought · Day 0".
    expect(textOf('blind-review-reveal-original')).toContain(LEARNING);

    // The revealed history detail reuses the same component.
    await act(async () => router.dismissAll());
    await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(decisionId) } }));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-experiment-learning')).toContain(LEARNING);
    expect(textOf('blind-review-reveal-experiment-stop-rule')).toContain(STOP_RULE);
  });

  it('scenario 10: a revealed Canica without an Experiment has no Experiment block', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await submit();
    await screen.findByTestId('commit-done');
    await recordAndReveal(await decisionIdOf(id));
    expect(screen.getByTestId('blind-review-reveal-criterion')).toBeTruthy();
    expect(screen.queryByTestId('blind-review-reveal-experiment')).toBeNull();
    expect(screen.queryByText(ES.revealTitle)).toBeNull();
  });

  it.each([
    ['only the learning', LEARNING, '', ''],
    ['learning and cost cap', LEARNING, COST_CAP, '  '],
    ['only the stop rule', '', '', STOP_RULE],
  ])('scenario 4: %s -> experiment_incomplete and nothing is written', async (_name, a, b, c) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    await fillExperiment(a, b, c);
    await submit();
    expect(errorText()).toBe(ES.incomplete);
    expect(screen.queryByTestId('commit-done')).toBeNull();
    expect(await counts()).toEqual(NOTHING);
    expect(await dilemmaStatus(id)).toBe('evaluated');
  });

  it('scenario 4: a part over its limit (typed past maxLength) -> too_long error and nothing is written', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    await fillExperiment(LEARNING, 'x'.repeat(201), STOP_RULE);
    await submit();
    expect(errorText()).toBe('El tope de coste es demasiado largo.');
    expect(await counts()).toEqual(NOTHING);
  });

  it.each([
    ['learning', 'commit-experiment-learning-input'],
    ['cost cap', 'commit-experiment-cost-cap-input'],
    ['stop rule', 'commit-experiment-stop-rule-input'],
  ])('scenario 5: crisis in the %s shows the help resources without writing', async (_where, testID) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    await fillExperiment();
    await fireEvent.changeText(screen.getByTestId(testID), CRISIS);
    await submit();
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    await screen.findByTestId('crisis-resources');
    expect(await counts()).toEqual(NOTHING);
    expect(await dilemmaStatus(id)).toBe('evaluated');
  });

  it('scenario 8: collapsing hides the fields, keeps the text in memory and does not send, scan or save it', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    // Crisis text in a collapsed part: if it were scanned, it would go to the help resources.
    await fillExperiment(LEARNING, COST_CAP, CRISIS);
    await toggle();
    expect(screen.queryByTestId('commit-experiment-learning-input')).toBeNull();
    expect(screen.getByRole('button', { name: ES.open })).toBeTruthy();

    await toggle();
    expect(screen.getByTestId('commit-experiment-learning-input').props.value).toBe(LEARNING);
    expect(screen.getByTestId('commit-experiment-stop-rule-input').props.value).toBe(CRISIS);
    await toggle();

    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen).toHavePathname(`/commit/${id}`);
    expect(await experimentColumns(id)).toEqual(NULLS);
    expect(screen.queryByTestId('commit-done-experiment')).toBeNull();
  });

  it('scenario 11: in English every label, error, note and reveal block is in English; user text is not translated', async () => {
    await start();
    const { id, own } = await seed();
    await act(async () => applyLanguagePreference('en'));
    await openCommit(id, EN.commit);
    await fillCommon(own);

    expect(screen.getByRole('header', { name: EN.title })).toBeTruthy();
    expect(screen.getByText(EN.chip)).toBeTruthy();
    expect(screen.getByText(/^You can frame this Marble as an Experiment/)).toBeTruthy();
    expect(screen.queryByText(ES.open)).toBeNull();
    await toggle();
    expect(screen.getByRole('button', { name: EN.close })).toBeTruthy();
    expect(screen.getByLabelText(EN.learning)).toBeTruthy();
    expect(screen.getByLabelText(EN.costCap)).toBeTruthy();
    expect(screen.getByLabelText(EN.stopRule)).toBeTruthy();
    expect(screen.getByTestId('commit-experiment-cost-cap-input').props.placeholder).toBe('How much at most?');

    await fillExperiment(LEARNING, '', '');
    await submit();
    expect(errorText()).toBe(EN.incomplete);

    await fillExperiment();
    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(textOf('commit-done-experiment')).toBe(EN.done);
    expectNoExperimentText();

    await recordAndReveal(await decisionIdOf(id));
    expect(textOf('blind-review-reveal-experiment-learning')).toBe(`${EN.revealLearning}\n${LEARNING}`);
    expect(textOf('blind-review-reveal-experiment-cost-cap')).toBe(`${EN.revealCostCap}\n${COST_CAP}`);
    expect(textOf('blind-review-reveal-experiment-stop-rule')).toBe(`${EN.revealStopRule}\n${STOP_RULE}`);
    expect(textOf('blind-review-reveal-experiment')).toContain(EN.revealTitle);
    expect(textOf('blind-review-reveal-experiment')).toContain(EN.chip);
  });

  it('scenario 11: the Experiment does not end up in console.*, AsyncStorage or the route, and does not use the network', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'PRIVATE-CONTENT-EXPERIMENT';
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await toggle();
    await fillExperiment(`${secret} learning`, `${secret} cost`, `${secret} stop`);
    await submit();
    await screen.findByTestId('commit-done');
    expect(screen).toHavePathname(`/commit/${id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Dilemas' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect(allText().filter((text) => text.includes(secret))).toEqual([]);
  });
});
