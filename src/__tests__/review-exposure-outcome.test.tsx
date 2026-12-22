// review-exposure-outcome: the Blind Review form asks, blind and mandatorily, the Actual Loss and
// whether an unexpected benefit appeared; nothing of the sealed L_max reaches the form. Once
// revealed, the comparison shows the sealed L_max text and size next to the loss, the benefit and
// the derived Downside Check (held / exceeded / not comparable), also in the revealed history
// detail; Reviews recorded before v11 show a template note. Screens use `systemClock`: Decisions
// are seeded with `committed_at` relative to real time. Fake notification scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render as renderComponent } from '@testing-library/react-native';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, StyleSheet, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import type { BlindReviewRevealView } from '@/review';
import { BlindReviewReveal } from '@/review/components/BlindReviewReveal';
import { semantic } from '@/theme';
import '@/navigation/testing/preloadRoutes';

const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const CRITERION = 'Seguir en Lisboa dentro de un año con trabajo';
const LMAX_TEXT = 'SENTINEL-LMAX-TEXT perder 3.000 € de ahorro';

const realFetch = global.fetch;
let fetchMock: jest.Mock;
const spies: jest.SpyInstance[] = [];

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
  spies.splice(0).forEach((spy) => spy.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const readRepos = () => repositories(db(), createFixedClock(new Date(0)));
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const textOf = (testID: string) =>
  screen
    .getByTestId(testID)
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children))
    .join('\n');

type Magnitude = OptionFacts['lMax']['magnitude'];

const facts = (optionId: number, magnitude: Magnitude): OptionFacts => ({
  optionId,
  isStatusQuo: false,
  reversibility: 'no',
  reversalCost: 'high',
  ruinRisk: false,
  ruinDomains: [],
  lMax: { text: 'SENTINEL-FACT-LMAX', boundedness: 'bounded', magnitude },
  upside: { text: 'SENTINEL-FACT-UPSIDE', shape: 'bounded', magnitude: null },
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
});

type SeedOptions = { daysAgo: number; magnitude: Magnitude; lMax?: string; ventana?: boolean; option?: string };

/** Decision committed `daysAgo` days ago with a real sealed Evaluation and a sealed L_max size. */
async function seedDecision({ daysAgo, magnitude, lMax = LMAX_TEXT, ventana = true, option = 'Aceptar la oferta de Lisboa' }: SeedOptions) {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, archetype: 'housing', language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: option, isStatusQuo: false });
  const sealedFacts = { options: [facts(own.id, magnitude)], candidateAssumptions: [], confirmedByUser: true };
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    ...(ventana ? { reversibilityClass: 'ventana' as const, preMortem: 'Pre-mortem', containmentPlan: 'Contención' } : {}),
    sealedFacts,
    sealedEvaluation: evaluate(sealedFacts),
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax,
  });
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  return decision.id;
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

/** Back to the tabs (the form, the reveal and the history detail are stack screens on top). */
async function backToTabs() {
  await act(async () => router.dismissAll());
}

async function openForm(decisionId: number) {
  await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(decisionId) } }));
  await screen.findByTestId('blind-review-screen');
}

const RADIOS = [
  ...['none', 'small', 'medium', 'large', 'unrecoverable'].map((v) => `blind-review-loss-${v}`),
  'blind-review-gain-yes',
  'blind-review-gain-no',
];

/** Blind form: no L_max text or size block, no radio checked. */
const expectBlindForm = () => {
  const texts = allText().join('\n');
  expect(texts).not.toContain('SENTINEL-LMAX-TEXT');
  expect(texts).not.toContain('SENTINEL-FACT');
  expect(texts).not.toContain('%');
  expect(screen.queryByTestId('blind-review-reveal-lmax')).toBeNull();
  expect(screen.queryByTestId('blind-review-reveal-lmax-size')).toBeNull();
  RADIOS.forEach((id) => expect(screen.getByTestId(id).props.accessibilityState).toMatchObject({ checked: false }));
};

async function submitAndConfirm() {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  spies.push(alert);
  await fireEvent.press(screen.getByTestId('blind-review-submit'));
  const [, , buttons] = alert.mock.calls[alert.mock.calls.length - 1] as [string, string, AlertButton[]];
  await act(async () => buttons[1].onPress?.());
  await screen.findByTestId('blind-review-recorded');
}

async function recordAndReveal(decisionId: number, loss: string, gain: 'yes' | 'no') {
  await openForm(decisionId);
  await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Me mudé y volví a los tres meses');
  await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
  await fireEvent.press(screen.getByTestId(`blind-review-loss-${loss}`));
  await fireEvent.press(screen.getByTestId(`blind-review-gain-${gain}`));
  await submitAndConfirm();
  await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
  await screen.findByTestId('blind-review-reveal');
}

const chipColor = (testID: string, label: string) =>
  StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(label).props.style).color;

describe('Blind Review: Actual Loss and unexpected benefit (review-exposure-outcome)', () => {
  it('scenarios 1/2/4 (ES): blind mandatory answers, recorded once, revealed with the sealed L_max and an exceeded Downside Check', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    spies.push(...consoleSpies);
    await start();
    const decisionId = await seedDecision({ daysAgo: 31, magnitude: 'low' });
    await openForm(decisionId);
    // Only the Criterion from the Sealed Reasoning; nothing of the L_max; nothing preselected.
    expect(within(screen.getByTestId('blind-review-criterion')).getByText(CRITERION)).toBeTruthy();
    expectBlindForm();
    expect(screen.getByText('03 · ¿Cuánto perdiste de verdad?')).toBeTruthy();
    expect(screen.getByText('04 · ¿Apareció un beneficio que no esperabas?')).toBeTruthy();
    expect(screen.getByText('05 · Shocks imprevistos')).toBeTruthy();
    expect(screen.getByTestId('blind-review-loss').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByTestId('blind-review-gain').props.accessibilityRole).toBe('radiogroup');

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Me mudé y volví a los tres meses');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-not_met'));
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(flatten(screen.getByTestId('blind-review-error-message').props.children)).toBe('Elige cuánto perdiste de verdad.');
    await fireEvent.press(screen.getByTestId('blind-review-loss-large'));
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(flatten(screen.getByTestId('blind-review-error-message').props.children)).toBe(
      'Elige si apareció un beneficio que no esperabas.',
    );
    expect(alert).not.toHaveBeenCalled();
    expect((await readRepos().reviews.getByDecision(decisionId))?.recordedAt).toBeNull();

    await fireEvent.press(screen.getByTestId('blind-review-gain-yes'));
    expect(screen.getByTestId('blind-review-loss-large').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('blind-review-gain-yes').props.accessibilityState).toMatchObject({ checked: true });
    alert.mockRestore();
    await submitAndConfirm();
    expect(allText().join('\n')).not.toContain('SENTINEL-LMAX-TEXT');
    expect(await readRepos().reviews.getByDecision(decisionId)).toMatchObject({
      actualLoss: 'large',
      unexpectedGain: true,
      revealedAt: null,
    });

    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-lmax')).toBe(`TU L_MAX (PÉRDIDA MÁXIMA)\n${LMAX_TEXT}`);
    expect(textOf('blind-review-reveal-lmax-size')).toBe('TAMAÑO DE TU L_MAX\nPequeña');
    expect(textOf('blind-review-reveal-loss')).toBe('PÉRDIDA REAL\nGrande');
    expect(textOf('blind-review-reveal-gain')).toBe('BENEFICIO INESPERADO\nSí apareció');
    expect(textOf('blind-review-reveal-downside-exceeded')).toBe(
      'TU PÉRDIDA FRENTE A TU L_MAX\nSUPERÓ TU L_MAX\nTu pérdida real fue mayor que la pérdida máxima que sellaste.',
    );
    // D8: amber, never coral.
    expect(chipColor('blind-review-reveal-downside-exceeded', 'SUPERÓ TU L_MAX')).toBe(semantic.heuristic);
    // Order inside the cards: L_max after the Containment Plan; exposure after Fulfillment, before shocks.
    const originalIds = screen
      .getByTestId('blind-review-reveal-original')
      .queryAll((node) => typeof node.props.testID === 'string' && node.type === 'View')
      .map((node) => node.props.testID as string);
    expect(originalIds.indexOf('blind-review-reveal-lmax')).toBeGreaterThan(originalIds.indexOf('blind-review-reveal-containment'));
    const outcomeIds = screen
      .getByTestId('blind-review-reveal-outcome')
      .queryAll((node) => typeof node.props.testID === 'string' && node.type === 'View')
      .map((node) => node.props.testID as string);
    expect(outcomeIds.indexOf('blind-review-reveal-loss')).toBeGreaterThan(outcomeIds.indexOf('blind-review-reveal-fulfillment'));
    expect(outcomeIds.indexOf('blind-review-reveal-downside-exceeded')).toBeLessThan(outcomeIds.indexOf('blind-review-reveal-shocks'));
    const texts = allText().join('\n');
    expect(texts).not.toContain('%');
    expect(texts).not.toContain('SENTINEL-FACT');

    // Privacy: no user content in console.* or AsyncStorage; the route carries only the id.
    consoleSpies.forEach((spy) =>
      spy.mock.calls.forEach((call) => expect(JSON.stringify(call)).not.toMatch(/SENTINEL|Lisboa|tres meses/)),
    );
    const keys = await AsyncStorage.getAllKeys();
    const stored = JSON.stringify(await AsyncStorage.multiGet(keys));
    expect(stored).not.toMatch(/SENTINEL|tres meses|large/);
    expect(screen).toHavePathname(`/blind-review/${decisionId}`);
  });

  it('D7: the form is identical whatever the sealed L_max size (it does not depend on it)', async () => {
    await start();
    const low = await seedDecision({ daysAgo: 31, magnitude: 'low' });
    const high = await seedDecision({ daysAgo: 31, magnitude: 'high', lMax: 'SENTINEL-LMAX-TEXT otro texto' });
    await openForm(low);
    expectBlindForm();
    const lowTexts = allText().filter((text) => !text.startsWith('Día'));
    await backToTabs();
    await openForm(high);
    expectBlindForm();
    const highTexts = allText().filter((text) => !text.startsWith('Día'));
    expect(highTexts).toEqual(lowTexts);
  });

  it('scenario 3: a medium sealed L_max with a small loss is held (neutral chip)', async () => {
    await start();
    const decisionId = await seedDecision({ daysAgo: 31, magnitude: 'medium', lMax: 'Perder 3.000 € de ahorro' });
    await recordAndReveal(decisionId, 'small', 'no');
    expect(textOf('blind-review-reveal-lmax')).toContain('Perder 3.000 € de ahorro');
    expect(textOf('blind-review-reveal-lmax-size')).toContain('Media');
    expect(textOf('blind-review-reveal-gain')).toContain('No apareció');
    expect(textOf('blind-review-reveal-downside-held')).toContain('DENTRO DE TU L_MAX');
    expect(chipColor('blind-review-reveal-downside-held', 'DENTRO DE TU L_MAX')).not.toBe(semantic.ruin);
    expect(chipColor('blind-review-reveal-downside-held', 'DENTRO DE TU L_MAX')).not.toBe(semantic.heuristic);
  });

  it('scenario 4: an unrecoverable loss exceeds even with no sealed size, and is not coral', async () => {
    await start();
    const decisionId = await seedDecision({ daysAgo: 31, magnitude: null, ventana: false });
    await recordAndReveal(decisionId, 'unrecoverable', 'no');
    expect(textOf('blind-review-reveal-loss')).toContain('Irrecuperable');
    expect(chipColor('blind-review-reveal-downside-exceeded', 'SUPERÓ TU L_MAX')).toBe(semantic.heuristic);
    expect(chipColor('blind-review-reveal-downside-exceeded', 'SUPERÓ TU L_MAX')).not.toBe(semantic.ruin);
  });

  it('scenarios 5/7 (ES): a Canica without size or L_max text is not comparable; the revealed history detail shows the same blocks, the unrevealed one none', async () => {
    await start();
    const canica = await seedDecision({ daysAgo: 31, magnitude: null, lMax: '', ventana: false });
    const pending = await seedDecision({ daysAgo: 31, magnitude: 'low', option: 'Otra opción' });
    await recordAndReveal(canica, 'small', 'yes');
    expect(textOf('blind-review-reveal-lmax')).toBe('TU L_MAX (PÉRDIDA MÁXIMA)\nNo escribiste el texto de tu pérdida máxima.');
    expect(textOf('blind-review-reveal-lmax-size')).toBe('TAMAÑO DE TU L_MAX\nNo declaraste el tamaño.');
    expect(textOf('blind-review-reveal-downside-not_comparable')).toBe(
      'TU PÉRDIDA FRENTE A TU L_MAX\nNO COMPARABLE\nNo sellaste el tamaño de tu pérdida máxima, así que no se puede comparar.',
    );

    await backToTabs();
    await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(canica) } }));
    await waitFor(() => expect(screen).toHavePathname(`/history/${canica}`));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-lmax-size')).toContain('No declaraste el tamaño.');
    expect(textOf('blind-review-reveal-loss')).toContain('Pequeña');
    expect(screen.getByTestId('blind-review-reveal-downside-not_comparable')).toBeTruthy();

    await backToTabs();
    await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(pending) } }));
    await waitFor(() => expect(screen).toHavePathname(`/history/${pending}`));
    await screen.findByTestId('history-detail-sealed');
    expect(screen.queryByTestId('blind-review-reveal-lmax')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-loss')).toBeNull();
    expect(allText().join('\n')).not.toContain('SENTINEL-LMAX-TEXT');
  });

  it('scenarios 1/3/8 (EN): labels, errors, reveal blocks and the Downside Check come from the EN catalog; user text is not translated', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const decisionId = await seedDecision({ daysAgo: 31, magnitude: 'low' });
    await openForm(decisionId);
    expectBlindForm();
    expect(screen.getByText('03 · How much did you actually lose?')).toBeTruthy();
    expect(screen.getByText('04 · Did a benefit you did not expect appear?')).toBeTruthy();
    ['None', 'Small', 'Medium', 'Large', 'Unrecoverable', 'Yes', 'No'].forEach((label) => expect(screen.getByText(label)).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'It went badly');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-met'));
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(flatten(screen.getByTestId('blind-review-error-message').props.children)).toBe('Choose how much you actually lost.');
    await fireEvent.press(screen.getByTestId('blind-review-loss-large'));
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(flatten(screen.getByTestId('blind-review-error-message').props.children)).toBe(
      'Choose whether a benefit you did not expect appeared.',
    );
    await fireEvent.press(screen.getByTestId('blind-review-gain-yes'));
    await submitAndConfirm();
    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-lmax')).toBe(`YOUR L_MAX (MAXIMUM LOSS)\n${LMAX_TEXT}`);
    expect(textOf('blind-review-reveal-lmax-size')).toBe('SIZE OF YOUR L_MAX\nSmall');
    expect(textOf('blind-review-reveal-loss')).toBe('ACTUAL LOSS\nLarge');
    expect(textOf('blind-review-reveal-gain')).toBe('UNEXPECTED BENEFIT\nIt appeared');
    expect(textOf('blind-review-reveal-downside-exceeded')).toBe(
      'YOUR LOSS AGAINST YOUR L_MAX\nEXCEEDED YOUR L_MAX\nYour actual loss was larger than the maximum loss you sealed.',
    );
    expect(allText().join('\n')).not.toContain('%');
  });
});

describe('scenario 6: Review recorded before v11 (legacy, exposure null)', () => {
  const legacyView = (overrides: Partial<BlindReviewRevealView['original']['lMax']> = {}): BlindReviewRevealView => ({
    decisionId: 1,
    dilemmaText: DILEMMA,
    chosenOption: { description: 'Aceptar la oferta de Lisboa', isStatusQuo: false },
    reversibilityClass: 'ventana',
    isReverted: false,
    recordedDayNumber: 31,
    original: {
      successCriterion: CRITERION,
      initialConfidence: 87,
      preMortem: null,
      containmentPlan: null,
      experiment: null,
      lMax: { text: LMAX_TEXT, magnitude: 'medium', ...overrides },
      evaluation: null,
    },
    outcome: { actualOutcome: 'x', fulfillment: 'met', unforeseenShocks: [], exposure: null },
  });

  it.each([
    ['es', 'Esta Revisión se registró antes de preguntar por la pérdida real y el beneficio inesperado.', 'Media'],
    ['en', 'This Review was recorded before the app asked about the actual loss and the unexpected benefit.', 'Medium'],
  ])('%s: shows the L_max and the template note instead of the loss, benefit and Downside Check', async (language, note, size) => {
    await i18n.changeLanguage(language);
    const view = await renderComponent(<BlindReviewReveal view={legacyView()} onBackToList={() => undefined} />);
    const textIn = (testID: string) =>
      view
        .getByTestId(testID)
        .queryAll((node) => node.type === 'Text')
        .map((node) => flatten(node.props.children))
        .join('\n');
    expect(textIn('blind-review-reveal-exposure-missing')).toBe(note);
    expect(textIn('blind-review-reveal-lmax')).toContain(LMAX_TEXT);
    expect(textIn('blind-review-reveal-lmax-size')).toContain(size);
    expect(view.queryByTestId('blind-review-reveal-loss')).toBeNull();
    expect(view.queryByTestId('blind-review-reveal-gain')).toBeNull();
    expect(view.queryByTestId(/^blind-review-reveal-downside-/)).toBeNull();
    view.unmount();
  });
});
