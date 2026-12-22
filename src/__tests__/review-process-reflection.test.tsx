// review-process-reflection: after revealing a Blind Review the comparison offers, collapsed and
// optional, a Process Reflection (alternative histories, decision vs chance, next time) that is
// saved once after a dialog, shown read-only afterwards (also in the revealed history detail and
// after archiving), never offered before the reveal or on an archived Decision without one, gated
// for crisis signals and never shown with figures. Screens use `systemClock`: Decisions are seeded
// with `committed_at` relative to real time. Fake notification scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const OPTION = 'Aceptar la oferta de Lisboa';
const ALTERNATIVES = 'SENTINEL-ALT pudo salir peor si el piso no aparecía';
const NEXT_TIME = 'SENTINEL-NEXT preguntar antes a mi pareja';
const CRISIS_TEXT = 'A veces pienso en quitarme la vida';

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
const reflectionRows = () => db().getAll<Record<string, unknown>>('SELECT * FROM process_reflection');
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
const reflectionNodes = () =>
  screen.container.queryAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('process-reflection'));
const ATTRIBUTIONS = ['mostly_decision', 'mixed', 'mostly_chance', 'unclear'];

/** Decision committed `daysAgo` days ago with its Blind Review at day 30. */
async function seedDecision(daysAgo = 31, option = OPTION) {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: option, isStatusQuo: false });
  const decision = await repos.decisions.create(canicaDecision(dilemma.id, own.id));
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  return decision.id;
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function backToTabs() {
  await act(async () => router.dismissAll());
}

async function openReview(decisionId: number, testID = 'blind-review-screen') {
  await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(decisionId) } }));
  await screen.findByTestId(testID);
}

async function openHistory(decisionId: number) {
  await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(decisionId) } }));
  await waitFor(() => expect(screen).toHavePathname(`/history/${decisionId}`));
}

/** Spies on `Alert.alert` and presses the button at `index` of the last dialog. */
function alertSpy() {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  spies.push(alert);
  return {
    alert,
    press: async (index: number) => {
      const [, , buttons] = alert.mock.calls[alert.mock.calls.length - 1] as [string, string, AlertButton[]];
      await act(async () => buttons[index].onPress?.());
    },
  };
}

async function record(decisionId: number) {
  await openReview(decisionId);
  await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Me mudé y volví a los tres meses');
  await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
  await fireEvent.press(screen.getByTestId('blind-review-loss-small'));
  await fireEvent.press(screen.getByTestId('blind-review-gain-no'));
  const { alert, press } = alertSpy();
  await fireEvent.press(screen.getByTestId('blind-review-submit'));
  await press(1);
  alert.mockRestore();
  await screen.findByTestId('blind-review-recorded');
}

async function recordAndReveal(decisionId: number) {
  await record(decisionId);
  await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
  await screen.findByTestId('blind-review-reveal');
  await screen.findByTestId('process-reflection');
}

/** Saves a reflection from the expanded form through the dialog. */
async function saveThroughDialog() {
  const { alert, press } = alertSpy();
  await fireEvent.press(screen.getByTestId('process-reflection-save'));
  expect(alert).toHaveBeenCalledTimes(1);
  await press(1);
  alert.mockRestore();
  await screen.findByTestId('process-reflection-saved');
}

describe('Process Reflection (review-process-reflection)', () => {
  it('scenarios 1/2/3/5/7 (ES): collapsed and optional after the reveal; empty and crisis submits write nothing; saved once and read-only', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    spies.push(...consoleSpies);
    await start();
    const id = await seedDecision();

    // Before the reveal (form, recorded state): never offered.
    await openReview(id);
    expect(reflectionNodes()).toEqual([]);
    await record(id);
    expect(reflectionNodes()).toEqual([]);
    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('process-reflection');

    // Scenario 1: collapsed card after the outcome card and before the locked note.
    expect(screen.queryByTestId('process-reflection-form')).toBeNull();
    expect(textOf('process-reflection')).toBe(
      'Reflexiona sobre el proceso\nOpcional, una sola vez: ¿de qué otras formas pudo salir y cuánto fue tu decisión frente al azar?\nReflexionar sobre el proceso',
    );
    const ids = screen
      .getByTestId('blind-review-reveal')
      .queryAll((node) => typeof node.props.testID === 'string' && node.type === 'View')
      .map((node) => node.props.testID as string);
    expect(ids.indexOf('process-reflection')).toBeGreaterThan(ids.indexOf('blind-review-reveal-outcome'));
    expect(ids.indexOf('process-reflection')).toBeLessThan(ids.indexOf('blind-review-reveal-locked'));

    // Leaving without reflecting writes nothing and the panel is offered again.
    await backToTabs();
    await openReview(id, 'blind-review-reveal');
    await screen.findByTestId('process-reflection-start');
    expect(await reflectionRows()).toEqual([]);

    await fireEvent.press(screen.getByTestId('process-reflection-start'));
    await screen.findByTestId('process-reflection-form');
    // D3: no radio preselected, four neutral qualitative labels.
    expect(screen.getByTestId('process-reflection-attribution').props.accessibilityRole).toBe('radiogroup');
    ATTRIBUTIONS.forEach((code) =>
      expect(screen.getByTestId(`process-reflection-attribution-${code}`).props.accessibilityState).toMatchObject({ checked: false }),
    );
    ['Sobre todo mi decisión', 'Ambas cosas', 'Sobre todo el azar', 'No sabría decirlo'].forEach((label) =>
      expect(screen.getByText(label)).toBeTruthy(),
    );
    expect(screen.getByTestId('process-reflection-alternatives').props.maxLength).toBe(500);
    expect(screen.getByTestId('process-reflection-next-time').props.maxLength).toBe(300);

    // Scenario 3: empty submit → error, no dialog, nothing written.
    const { alert } = alertSpy();
    await fireEvent.press(screen.getByTestId('process-reflection-save'));
    expect(flatten(screen.getByTestId('process-reflection-error').props.children)).toBe('Responde al menos una de las preguntas.');
    expect(screen.getByTestId('process-reflection-error').props.accessibilityRole).toBe('alert');
    expect(alert).not.toHaveBeenCalled();

    // Tapping the selected radio clears it (the question is optional).
    await fireEvent.press(screen.getByTestId('process-reflection-attribution-mixed'));
    expect(screen.getByTestId('process-reflection-attribution-mixed').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId('process-reflection-attribution-mixed'));
    expect(screen.getByTestId('process-reflection-attribution-mixed').props.accessibilityState).toMatchObject({ checked: false });

    // Scenario 5: crisis phrase → help resources, no dialog, nothing written.
    await fireEvent.changeText(screen.getByTestId('process-reflection-next-time'), CRISIS_TEXT);
    await fireEvent.press(screen.getByTestId('process-reflection-save'));
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    expect(alert).not.toHaveBeenCalled();
    expect(await reflectionRows()).toEqual([]);
    alert.mockRestore();
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname(`/blind-review/${id}`));

    // Scenario 2: valid save through the dialog.
    await fireEvent.changeText(screen.getByTestId('process-reflection-next-time'), '   ');
    await fireEvent.changeText(screen.getByTestId('process-reflection-alternatives'), ALTERNATIVES);
    expect(flatten(screen.getByTestId('process-reflection-alternatives-count').props.children)).toBe(`${ALTERNATIVES.length}/500`);
    await fireEvent.press(screen.getByTestId('process-reflection-attribution-mostly_chance'));
    const dialog = alertSpy();
    await fireEvent.press(screen.getByTestId('process-reflection-save'));
    expect(dialog.alert.mock.calls[0].slice(0, 2)).toEqual(['¿Guardar tu reflexión?', 'Una vez guardada no se puede editar.']);
    const buttons = dialog.alert.mock.calls[0][2] as AlertButton[];
    expect(buttons.map((b) => b.text)).toEqual(['Cancelar', 'Guardar reflexión']);
    await dialog.press(1);
    await screen.findByTestId('process-reflection-saved');
    dialog.alert.mockRestore();

    const rows = await reflectionRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ decision_id: id, alternatives: ALTERNATIVES, attribution: 'mostly_chance', next_time: null });
    expect(screen.queryByTestId('process-reflection-form')).toBeNull();
    expect(screen.queryByTestId('process-reflection-alternatives')).toBeNull();
    expect(screen.queryByTestId('process-reflection-saved-next-time')).toBeNull();
    expect(textOf('process-reflection-saved-alternatives')).toBe(`¿DE QUÉ OTRAS FORMAS PUDO SALIR, RAZONABLEMENTE?\n${ALTERNATIVES}`);
    expect(textOf('process-reflection-saved-attribution')).toBe(
      '¿EL RESULTADO SE DEBIÓ SOBRE TODO A TU DECISIÓN O AL AZAR?\nSobre todo el azar',
    );
    expect(allText()).toContain('Guardada. No se puede editar.');
    expect(allText().join('\n')).not.toContain('%');

    // Reopened from the Review list: still saved, read-only.
    await backToTabs();
    await openReview(id, 'blind-review-reveal');
    await screen.findByTestId('process-reflection-saved');
    expect(screen.queryByTestId('process-reflection-start')).toBeNull();

    // Privacy: no user content in console.* or AsyncStorage; the route carries only the id.
    consoleSpies.forEach((spy) =>
      spy.mock.calls.forEach((call) => expect(JSON.stringify(call)).not.toMatch(/SENTINEL|quitarme|mostly_chance/)),
    );
    const keys = await AsyncStorage.getAllKeys();
    expect(JSON.stringify(await AsyncStorage.multiGet(keys))).not.toMatch(/SENTINEL|quitarme|mostly_chance/);
    expect(screen).toHavePathname(`/blind-review/${id}`);
  });

  it('scenarios 4/6 (ES): not before the reveal anywhere; revealed history detail shows the panel; archiving keeps a saved one and hides an empty one', async () => {
    await start();
    const pending = await seedDecision(31, 'Opción pendiente');
    const active = await seedDecision(2, 'Opción activa');
    const withReflection = await seedDecision(31, 'Opción con reflexión');
    const withoutReflection = await seedDecision(31, 'Opción sin reflexión');

    // Active tab, Check-in, Review list and unrevealed history details never render it.
    await act(async () => router.push('/active'));
    await screen.findByTestId(`active-decision-${active}`);
    expect(reflectionNodes()).toEqual([]);
    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(active) } }));
    await screen.findByTestId('checkin-screen');
    expect(reflectionNodes()).toEqual([]);
    await backToTabs();
    await record(pending);
    await backToTabs();
    await openReview(pending, 'blind-review-already-recorded');
    expect(reflectionNodes()).toEqual([]);
    await backToTabs();
    await act(async () => router.push('/review'));
    await waitFor(() => expect(screen).toHavePathname('/review'));
    await screen.findByText('Opción pendiente');
    expect(reflectionNodes()).toEqual([]);
    for (const id of [pending, active]) {
      await openHistory(id);
      await screen.findByTestId('history-detail-sealed');
      expect(reflectionNodes()).toEqual([]);
      await backToTabs();
    }

    // Revealed history detail: same panel; save one there.
    await recordAndReveal(withReflection);
    await backToTabs();
    await openHistory(withReflection);
    await screen.findByTestId('process-reflection');
    await fireEvent.press(screen.getByTestId('process-reflection-start'));
    await fireEvent.press(screen.getByTestId('process-reflection-attribution-unclear'));
    await fireEvent.changeText(screen.getByTestId('process-reflection-next-time'), NEXT_TIME);
    await saveThroughDialog();
    expect(textOf('process-reflection-saved-attribution')).toContain('No sabría decirlo');
    expect(textOf('process-reflection-saved-next-time')).toContain(NEXT_TIME);
    expect(screen.queryByTestId('process-reflection-saved-alternatives')).toBeNull();

    // Archive it: the saved reflection stays, read-only.
    const archiveDialog = alertSpy();
    await fireEvent.press(screen.getByTestId('history-archive-button'));
    await archiveDialog.press(1);
    archiveDialog.alert.mockRestore();
    await screen.findByTestId('history-detail-archived');
    await screen.findByTestId('process-reflection-saved');
    expect(screen.queryByTestId('process-reflection-start')).toBeNull();
    await backToTabs();

    // Archived without a reflection: nothing shown.
    await recordAndReveal(withoutReflection);
    await backToTabs();
    await openHistory(withoutReflection);
    await screen.findByTestId('process-reflection');
    const second = alertSpy();
    await fireEvent.press(screen.getByTestId('history-archive-button'));
    await second.press(1);
    second.alert.mockRestore();
    await screen.findByTestId('history-detail-archived');
    await waitFor(() => expect(reflectionNodes()).toEqual([]));
    expect(await reflectionRows()).toEqual([expect.objectContaining({ decision_id: withReflection, attribution: 'unclear' })]);
  });

  it('scenario 8 (EN): copy, radios, errors and the saved card come from the EN catalog; user text is not translated', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const id = await seedDecision();
    await recordAndReveal(id);
    expect(textOf('process-reflection')).toBe(
      'Reflect on the process\nOptional, once: how else could it have turned out, and how much was your decision versus chance?\nReflect on the process',
    );
    await fireEvent.press(screen.getByTestId('process-reflection-start'));
    ['Mostly my decision', 'Both', 'Mostly chance', "I can't tell"].forEach((label) => expect(screen.getByText(label)).toBeTruthy());
    ['HOW ELSE COULD IT PLAUSIBLY HAVE TURNED OUT?', 'WHAT WOULD YOU CHANGE NEXT TIME?'].forEach((label) =>
      expect(screen.getByText(label)).toBeTruthy(),
    );
    expect(screen.getByTestId('process-reflection-attribution').props.accessibilityLabel).toBe(
      'WAS THE OUTCOME MOSTLY DUE TO YOUR DECISION OR TO CHANCE?',
    );
    await fireEvent.press(screen.getByTestId('process-reflection-save'));
    expect(flatten(screen.getByTestId('process-reflection-error').props.children)).toBe('Answer at least one of the questions.');

    await fireEvent.changeText(screen.getByTestId('process-reflection-alternatives'), ALTERNATIVES);
    await fireEvent.press(screen.getByTestId('process-reflection-attribution-mostly_decision'));
    await fireEvent.changeText(screen.getByTestId('process-reflection-next-time'), NEXT_TIME);
    await saveThroughDialog();
    expect(textOf('process-reflection-saved')).toBe(
      [
        'YOUR PROCESS REFLECTION',
        'HOW ELSE COULD IT PLAUSIBLY HAVE TURNED OUT?',
        ALTERNATIVES,
        'WAS THE OUTCOME MOSTLY DUE TO YOUR DECISION OR TO CHANCE?',
        'Mostly my decision',
        'WHAT WOULD YOU CHANGE NEXT TIME?',
        NEXT_TIME,
        'Saved. It cannot be edited.',
      ].join('\n'),
    );
    expect(allText().join('\n')).not.toContain('%');
  });
});
