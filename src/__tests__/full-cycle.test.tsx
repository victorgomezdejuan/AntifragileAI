// full-cycle-integration-test (success criterion 1 of the brief): a single walk through the UI, in ES and
// in EN, from Dilemma → Facts → Ventana Evaluation → commitment → day-14 Check-in that leaves the
// Decision Stale → day-30 Blind Review (record and reveal) → I_s in Calibration.
// All time is controlled by a `FixedClock` that `systemClock.now` delegates to (D1): never the real time
// nor fake timers. Nothing is seeded with repositories or SQL (D2); the database is only read for assertions.
// Fake notification scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS, systemClock } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { expectAccessibleControls } from '@/components/testing/accessibilityAudit';
import '@/navigation/testing/preloadRoutes';
import { tabButton } from '@/navigation/testing/tabs';

/** Deliberately far from the real date: the result does not depend on the day it runs. */
const T0 = Date.parse('2030-01-15T09:00:00.000Z');

/** Hand-written literals (not `i18n.t`): a broken translation must make the cycle fail. */
type Lang = {
  lang: 'es' | 'en';
  tabs: { intake: string; active: string; review: string; calibration: string };
  newDilemma: string;
  dilemmaLabel: string;
  optionLabel: string;
  removeOption2: string;
  saveDraft: string;
  openDraft: string;
  completeFacts: string;
  confirmFacts: string;
  ventanaChip: string;
  commitVentana: string;
  committedTitle: string;
  backToIntake: string;
  checkinDue: string;
  openCheckin: string;
  saveCheckin: string;
  backToActive: string;
  reevaluationAlert: string;
  availableIn16: string;
  availableIn1: string;
  day30: string;
  recordTitle: string;
  recordButtons: [string, string];
  originalTitle: string;
  confidence70: string;
  outcomeTitle: string;
  partial: string;
  calibrationIndex: string;
  calibrationConfidence: string;
  calibrationFulfillment: string;
  calibrationCount: string;
  user: {
    dilemma: string;
    option: string;
    lMax: string;
    preMortem: string;
    containment: string;
    criterion: string;
    keyAssumption: string;
    secondaryAssumption: string;
    outcome: string;
  };
};

const LANGS: Lang[] = [
  {
    lang: 'es',
    tabs: { intake: 'Intake', active: 'Activas', review: 'Revisión', calibration: 'Calibración' },
    newDilemma: 'Plantear un Dilema',
    dilemmaLabel: 'Tu Dilema',
    optionLabel: 'Opción 1',
    removeOption2: 'Quitar Opción 2',
    saveDraft: 'Guardar borrador',
    openDraft: 'Abrir borrador: ',
    completeFacts: 'Completar Hechos',
    confirmFacts: 'Confirmar Hechos',
    ventanaChip: 'VENTANA',
    commitVentana: 'Comprometer Ventana',
    committedTitle: 'Decisión comprometida',
    backToIntake: 'Volver a Intake',
    checkinDue: 'CHECK-IN PENDIENTE',
    openCheckin: 'Abrir el Check-in de Supuestos de ',
    saveCheckin: 'Guardar Check-in',
    backToActive: 'Volver a Activas',
    reevaluationAlert: 'ALERTA DE REEVALUACIÓN',
    availableIn16: 'Disponible en 16 días',
    availableIn1: 'Disponible en 1 día',
    day30: 'Día 30',
    recordTitle: 'Registrar es definitivo',
    recordButtons: ['Cancelar', 'Registrar'],
    originalTitle: 'Lo que pensabas · Día 0',
    confidence70: '70 de 100',
    outcomeTitle: 'Lo que ocurrió · Día 30',
    partial: 'Parcial',
    calibrationIndex: 'ÍNDICE DE SOBRECONFIANZA\n+20 puntos\nSobreconfianza',
    calibrationConfidence: 'Confianza media\n70 de 100',
    calibrationFulfillment: 'Cumplimiento medio\n50 de 100',
    calibrationCount: 'Basado en 1 revisión revelada',
    user: {
      dilemma: '¿Dejo mi empleo para montar un estudio?',
      option: 'Dejar el empleo',
      lMax: 'Doce meses de ahorro',
      preMortem: 'Al sexto mes no tenía clientes y gasté el colchón',
      containment: 'Si en cuatro meses no facturo, vuelvo a buscar empleo',
      criterion: 'Facturar lo mismo que mi sueldo en un año',
      keyAssumption: 'Tengo tres clientes interesados',
      secondaryAssumption: 'El alquiler no sube',
      outcome: 'Conseguí dos clientes pero facturo la mitad',
    },
  },
  {
    lang: 'en',
    tabs: { intake: 'Intake', active: 'Active', review: 'Review', calibration: 'Calibration' },
    newDilemma: 'Raise a Dilemma',
    dilemmaLabel: 'Your Dilemma',
    optionLabel: 'Option 1',
    removeOption2: 'Remove Option 2',
    saveDraft: 'Save draft',
    openDraft: 'Open draft: ',
    completeFacts: 'Complete Facts',
    confirmFacts: 'Confirm Facts',
    ventanaChip: 'WINDOW',
    commitVentana: 'Commit Window',
    committedTitle: 'Decision committed',
    backToIntake: 'Back to Intake',
    checkinDue: 'CHECK-IN DUE',
    openCheckin: 'Open the Assumption Check-in for ',
    saveCheckin: 'Save Check-in',
    backToActive: 'Back to Active',
    reevaluationAlert: 'RE-EVALUATION ALERT',
    availableIn16: 'Available in 16 days',
    availableIn1: 'Available in 1 day',
    day30: 'Day 30',
    recordTitle: 'Recording is final',
    recordButtons: ['Cancel', 'Record'],
    originalTitle: 'What you thought · Day 0',
    confidence70: '70 out of 100',
    outcomeTitle: 'What happened · Day 30',
    partial: 'Partial',
    calibrationIndex: 'OVERCONFIDENCE INDEX\n+20 points\nOverconfidence',
    calibrationConfidence: 'Average confidence\n70 out of 100',
    calibrationFulfillment: 'Average fulfillment\n50 out of 100',
    calibrationCount: 'Based on 1 revealed review',
    user: {
      dilemma: 'Do I quit my job to start a studio?',
      option: 'Quit the job',
      lMax: 'Twelve months of savings',
      preMortem: 'By month six I had no clients and spent the cushion',
      containment: 'If I am not invoicing in four months, I look for a job again',
      criterion: 'Invoice as much as my salary within a year',
      keyAssumption: 'I have three interested clients',
      secondaryAssumption: 'The rent does not go up',
      outcome: 'I got two clients but invoice half as much',
    },
  },
];

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let fake: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];
const clock = createFixedClock(new Date(T0));

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  fake = createFakeNotificationScheduler('granted');
  setNotificationScheduler(fake);
  // D1: screens read `systemClock.now()` on every call; delegate to the simulated clock.
  clock.set(new Date(T0));
  spies.push(jest.spyOn(systemClock, 'now').mockImplementation(() => clock.now()));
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
const chipText = (testID: string) => flatten(within(screen.getByTestId(testID)).getByText(/.+/).props.children);

async function openTab(title: string, path: string, testID: string) {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname(path));
  await screen.findByTestId(testID);
}

type DecisionRow = { id: number; status: string; reversibility_class: string; committed_at: number };
const decisionRow = async () => (await db().getFirst<DecisionRow>('SELECT id, status, reversibility_class, committed_at FROM decision'))!;
type ReviewRow = { scheduled_for: number; recorded_at: number | null; fulfillment: string | null; revealed_at: number | null };
const reviewRow = async () =>
  (await db().getFirst<ReviewRow>('SELECT scheduled_for, recorded_at, fulfillment, revealed_at FROM blind_review'))!;

/** Anti-hindsight shield: no sealed data (not even the Confidence) on screen. */
function expectNothingSealed(L: Lang, { allowCriterion = false } = {}) {
  const sealed = [L.user.preMortem, L.user.containment, L.user.lMax, L.user.keyAssumption, L.user.secondaryAssumption];
  if (!allowCriterion) sealed.push(L.user.criterion);
  const texts = allText();
  expect(texts.filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
  expect(texts.filter((text) => /(^|\D)70(\D|$)/.test(text))).toEqual([]);
}

/** Scenario 1: Draft via "Plantear un Dilema", Facts via the form → Ventana Evaluation. */
async function createDilemmaAndEvaluate(L: Lang) {
  await fireEvent.press(screen.getByRole('button', { name: L.newDilemma }));
  await waitFor(() => expect(screen).toHavePathname('/dilemma/new'));
  expectAccessibleControls();
  await fireEvent.changeText(screen.getByLabelText(L.dilemmaLabel), L.user.dilemma);
  await fireEvent.changeText(screen.getByLabelText(L.optionLabel), L.user.option);
  await fireEvent.press(screen.getByRole('button', { name: L.removeOption2 }));
  await fireEvent.press(screen.getByRole('button', { name: L.saveDraft }));
  await waitFor(() => expect(screen).toHavePathname('/'));

  await fireEvent.press(await screen.findByRole('button', { name: `${L.openDraft}${L.user.dilemma}` }));
  await screen.findByTestId('draft-editor');
  expectAccessibleControls();
  const dilemma = (await db().getFirst<{ id: number; language: string; status: string }>('SELECT id, language, status FROM dilemma'))!;
  expect(dilemma).toMatchObject({ language: L.lang, status: 'draft' });
  await fireEvent.press(screen.getByRole('button', { name: L.completeFacts }));
  await waitFor(() => expect(screen).toHavePathname(`/facts/${dilemma.id}`));
  await screen.findByTestId('facts-form');
  expectAccessibleControls();

  const options = await db().getAll<{ id: number; is_status_quo: number }>(
    'SELECT id, is_status_quo FROM option WHERE dilemma_id = ? ORDER BY position',
    [dilemma.id],
  );
  const own = options.find((o) => o.is_status_quo === 0)!.id;
  const sq = options.find((o) => o.is_status_quo === 1)!.id;
  const answer = (optionId: number, field: string, key: string) => fireEvent.press(screen.getByTestId(`fact-${optionId}-${field}-${key}`));

  // Own Option: irreversible, bounded L_max (text and magnitude), without opening other conditionals.
  for (const [field, key] of [
    ['reversibility', 'no'],
    ['ruinRisk', 'no'],
    ['lMaxBoundedness', 'bounded'],
    ['lMaxMagnitude', 'high'],
    // engine-fragility-test (D6): no Ruin + bounded loss asks whether the harm accelerates.
    ['harmAccelerates', 'no'],
    ['upsideShape', 'bounded'],
    ['addsComplexity', 'no'],
    ['reliesOnUntestedNovelty', 'no'],
    ['affectsOthers', 'no'],
    ['reliesOnAdviceWithoutSkin', 'no'],
    ['locksIn', 'no'],
  ]) {
    await answer(own, field, key);
  }
  await fireEvent.changeText(screen.getByTestId(`fact-${own}-lMaxText`), L.user.lMax);
  // Status quo: Canica.
  for (const [field, key] of [
    ['reversibility', 'yes'],
    ['reversalCost', 'low'],
    ['ruinRisk', 'no'],
    ['lMaxBoundedness', 'bounded'],
    ['lMaxMagnitude', 'low'],
    ['harmAccelerates', 'no'],
    ['upsideShape', 'bounded'],
    // engine-upside-magnitude (D5): small loss + bounded Upside asks for the Upside magnitude.
    ['upsideMagnitude', 'not_much_larger'],
    ['addsComplexity', 'no'],
    ['reliesOnUntestedNovelty', 'no'],
    ['affectsOthers', 'no'],
    ['reliesOnAdviceWithoutSkin', 'no'],
    ['locksIn', 'no'],
  ]) {
    await answer(sq, field, key);
  }
  await fireEvent.press(screen.getByRole('button', { name: L.confirmFacts }));
  await waitFor(() => expect(screen).toHavePathname(`/evaluation/${dilemma.id}`));
  await screen.findByTestId('evaluation-screen');
  expect(chipText('evaluation-class-chip')).toBe(L.ventanaChip);
  expect(screen.getByRole('button', { name: L.commitVentana })).toBeTruthy();
  expectAccessibleControls();
  expect((await db().getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [dilemma.id]))?.status).toBe('evaluated');
  return { dilemmaId: dilemma.id, own };
}

/** Scenario 2: commitment of the Ventana with the Ventana Button (long press). */
async function commitVentana(L: Lang, dilemmaId: number, own: number) {
  await fireEvent.press(screen.getByRole('button', { name: L.commitVentana }));
  await waitFor(() => expect(screen).toHavePathname(`/commit/${dilemmaId}`));
  await screen.findByTestId('commit-screen');
  await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
  expect(screen.getByTestId('commit-ventana-lmax-input').props.value).toBe(L.user.lMax);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), L.user.preMortem);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), L.user.containment);
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), L.user.criterion);
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), L.user.keyAssumption);
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  expectAccessibleControls();
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), L.user.secondaryAssumption);
  await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');

  await screen.findByTestId('commit-done');
  expect(screen.getByRole('header', { name: L.committedTitle })).toBeTruthy();
  expectAccessibleControls();
  const decision = await decisionRow();
  expect(decision).toMatchObject({ status: 'active', reversibility_class: 'ventana', committed_at: T0 });
  expect((await reviewRow()).scheduled_for).toBe(T0 + 30 * DAY_MS);
  const request = (id: string) => fake.requests().find((r) => r.id === id);
  await waitFor(() => expect(request(`review-${decision.id}`)).toBeDefined());
  expect(request(`checkin-${decision.id}`)?.fireAt).toBe(T0 + 14 * DAY_MS);
  expect(request(`review-${decision.id}`)?.fireAt).toBe(T0 + 30 * DAY_MS);
  // Templates without user content.
  const visible = JSON.stringify(fake.requests().map(({ title, body }) => ({ title, body })));
  Object.values(L.user).forEach((value) => expect(visible).not.toContain(value));
  expectNothingSealed(L);
  expect(allInputValues()).toEqual([]);

  await fireEvent.press(screen.getByRole('button', { name: L.backToIntake }));
  await waitFor(() => expect(screen).toHavePathname('/'));
  return decision.id;
}

/** Scenario 3: the Check-in is due on exactly day 14 and a Broken Key leaves the Decision Stale. */
async function checkinToStale(L: Lang, decisionId: number) {
  clock.set(new Date(T0 + 14 * DAY_MS - 1));
  await openTab(L.tabs.active, '/active', 'active-decisions-screen');
  await screen.findByTestId(`active-decision-${decisionId}`);
  expect(chipText(`active-decision-validity-${decisionId}`)).toBe('FRESH');
  expect(screen.queryByTestId(`active-decision-checkin-due-${decisionId}`)).toBeNull();
  expect(screen.queryByText(L.checkinDue)).toBeNull();
  expectNothingSealed(L);

  clock.advanceBy(1);
  await openTab(L.tabs.intake, '/', 'draft-list');
  await openTab(L.tabs.active, '/active', 'active-decisions-screen');
  await waitFor(() => expect(chipText(`active-decision-checkin-due-${decisionId}`)).toBe(L.checkinDue));
  expectAccessibleControls();

  await fireEvent.press(screen.getByRole('button', { name: `${L.openCheckin}${L.user.option}` }));
  await waitFor(() => expect(screen).toHavePathname(`/checkin/${decisionId}`));
  await screen.findByTestId('checkin-screen');
  expectAccessibleControls();
  const key = (await db().getFirst<{ id: number }>("SELECT id FROM assumption WHERE decision_id = ? AND weight = 'key'", [decisionId]))!;
  await fireEvent.press(screen.getByTestId(`checkin-assumption-${key.id}-broken`));
  await fireEvent.press(screen.getByRole('button', { name: L.saveCheckin }));
  await screen.findByTestId('checkin-saved');
  expect(screen.getByTestId('checkin-stale-note')).toBeTruthy();
  expectAccessibleControls();

  await fireEvent.press(screen.getByRole('button', { name: L.backToActive }));
  await waitFor(() => expect(screen).toHavePathname('/active'));
  await waitFor(() => expect(chipText(`active-decision-validity-${decisionId}`)).toBe('STALE'));
  expect(within(screen.getByTestId(`active-decision-reevaluation-${decisionId}`)).getByText(L.reevaluationAlert)).toBeTruthy();
  expectAccessibleControls();
  expect((await decisionRow()).status).toBe('active');

  await openTab(L.tabs.review, '/review', 'review-screen');
  const scheduled = await screen.findByTestId('review-section-scheduled');
  expect(within(scheduled).getByTestId(`review-item-${decisionId}`)).toBeTruthy();
  expect(flatten(screen.getByTestId(`review-item-days-${decisionId}`).props.children)).toBe(L.availableIn16);
  expectAccessibleControls();
}

/** Scenario 4: the Review opens on exactly day 30 and is recorded with partial Fulfillment. */
async function recordReview(L: Lang, decisionId: number) {
  clock.set(new Date(T0 + 30 * DAY_MS - 1));
  await openTab(L.tabs.active, '/active', 'active-decisions-screen');
  await openTab(L.tabs.review, '/review', 'review-screen');
  await waitFor(() => expect(flatten(screen.getByTestId(`review-item-days-${decisionId}`).props.children)).toBe(L.availableIn1));
  expect(screen.queryByTestId('review-section-available')).toBeNull();
  expect((await decisionRow()).status).toBe('active');

  clock.set(new Date(T0 + 30 * DAY_MS));
  await openTab(L.tabs.active, '/active', 'active-decisions-screen');
  await openTab(L.tabs.review, '/review', 'review-screen');
  const available = await screen.findByTestId('review-section-available');
  const item = within(available).getByTestId(`review-item-${decisionId}`);
  expect(screen.queryByTestId('review-section-scheduled')).toBeNull();
  expect((await decisionRow()).status).toBe('pending_review');

  await fireEvent.press(item);
  await waitFor(() => expect(screen).toHavePathname(`/blind-review/${decisionId}`));
  await screen.findByTestId('blind-review-screen');
  expect(chipText('blind-review-day')).toBe(L.day30);
  expect(within(screen.getByTestId('blind-review-criterion')).getByText(L.user.criterion)).toBeTruthy();
  expectNothingSealed(L, { allowCriterion: true });
  expectAccessibleControls();

  await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), L.user.outcome);
  await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
  await fireEvent.press(screen.getByTestId('blind-review-loss-small'));
  await fireEvent.press(screen.getByTestId('blind-review-gain-no'));
  expectAccessibleControls();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  spies.push(alert);
  await fireEvent.press(screen.getByTestId('blind-review-submit'));
  expect(alert).toHaveBeenCalledTimes(1);
  const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
  expect(title).toBe(L.recordTitle);
  expect(buttons.map((b) => b.text)).toEqual(L.recordButtons);
  await act(async () => buttons[1].onPress?.());

  await screen.findByTestId('blind-review-recorded');
  expectAccessibleControls();
  expect((await decisionRow()).status).toBe('reviewed');
  expect(await reviewRow()).toMatchObject({ recorded_at: T0 + 30 * DAY_MS, fulfillment: 'partial', revealed_at: null });
  await waitFor(() => expect(fake.scheduled()).not.toContain(`review-${decisionId}`));
  expect(fake.scheduled()).not.toContain(`checkin-${decisionId}`);
  expectNothingSealed(L);
}

/** Scenario 5: reveal (Day 0 versus Day 30) and I_s in Calibration. */
async function revealAndCalibrate(L: Lang) {
  await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
  await screen.findByTestId('blind-review-reveal');
  expect(textOf('blind-review-reveal-original')).toContain(L.originalTitle);
  expect(textOf('blind-review-reveal-criterion')).toContain(L.user.criterion);
  expect(textOf('blind-review-reveal-confidence')).toContain(L.confidence70);
  expect(textOf('blind-review-reveal-premortem')).toContain(L.user.preMortem);
  expect(textOf('blind-review-reveal-containment')).toContain(L.user.containment);
  expect(textOf('blind-review-reveal-outcome')).toContain(L.outcomeTitle);
  expect(textOf('blind-review-reveal-outcome-text')).toContain(L.user.outcome);
  expect(textOf('blind-review-reveal-fulfillment')).toContain(L.partial);
  expectAccessibleControls();
  expect(allText().filter((text) => text.includes('%'))).toEqual([]);
  expect((await reviewRow()).revealed_at).toBe(T0 + 30 * DAY_MS);

  await fireEvent.press(screen.getByTestId('blind-review-back-to-list'));
  await waitFor(() => expect(screen).toHavePathname('/review'));
  await openTab(L.tabs.calibration, '/calibration', 'calibration-screen');
  await screen.findByTestId('calibration-indicator');
  expect(textOf('calibration-index')).toBe(L.calibrationIndex);
  expect(textOf('calibration-confidence')).toBe(L.calibrationConfidence);
  expect(textOf('calibration-fulfillment')).toBe(L.calibrationFulfillment);
  expect(textOf('calibration-count')).toBe(L.calibrationCount);
  expect(textOf('calibration-provisional')).toBe('PROVISIONAL');
  expectAccessibleControls();
  expect(allText().filter((text) => text.includes('%'))).toEqual([]);
}

describe.each(LANGS)('full cycle with simulated clock ($lang)', (L) => {
  it(
    'Dilemma → Ventana Evaluation → commitment → day-14 Check-in (Stale) → day-30 Review → reveal → I_s',
    async () => {
      await renderRouter('./app', { initialUrl: '/' });
      await screen.findByTestId('drafts-empty');
      if (L.lang === 'en') await act(async () => applyLanguagePreference('en'));
      expectAccessibleControls();

      const { dilemmaId, own } = await createDilemmaAndEvaluate(L);
      const decisionId = await commitVentana(L, dilemmaId, own);
      await checkinToStale(L, decisionId);
      await recordReview(L, decisionId);
      await revealAndCalibrate(L);
    },
    120_000,
  );
});
