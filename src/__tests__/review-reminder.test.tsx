// review-reminder: toda Decisión con la Revisión a Ciegas sin registrar tiene un recordatorio local
// `review-<id>` en su `scheduled_for` (compromiso + 30 d); comprometer lo programa, registrar el
// Resultado Real lo cancela y tocarlo abre `/blind-review/[id]` (en caliente y en frío, D5). Las
// pantallas usan `systemClock`: las Decisiones se siembran relativas a la hora real. Planificador de
// notificaciones falso; sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests, type DecisionStatus } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const SQ_EN = 'Do nothing / keep things as they are';
const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const OPTION = 'Aceptar la oferta de Lisboa';

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let fake: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  fake = createFakeNotificationScheduler('granted');
  setNotificationScheduler(fake);
});

afterEach(async () => {
  spies.splice(0).forEach((spy) => spy.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
  await i18n.changeLanguage('es');
});

const db = () => getDatabase();
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });
const reviewReminder = (decisionId: number) => fake.requests().find((request) => request.id === `review-${decisionId}`);

/** Decisión comprometida hace `daysAgo` días (hora real), con su Revisión a los 30 días. */
async function seedDecision(daysAgo: number, status: DecisionStatus = 'active') {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, own.id), status });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'Supuesto del usuario', weight: 'key' });
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  return decision.id;
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

const canica = (): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
});

/** Compromete una Canica desde la UI (`/commit/[id]`) y devuelve la Decisión creada. */
async function commitCanicaFromUi(language: 'es' | 'en') {
  const past = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
  const id = await createDraft(db(), past, {
    text: DILEMMA,
    archetype: null,
    options: [OPTION],
    language,
    statusQuoLabel: language === 'es' ? SQ_ES : SQ_EN,
  });
  const draft = (await loadDraft(db(), id))!;
  const own = draft.options[0].id;
  await confirmFacts(db(), past, id, { [own]: canica(), [draft.statusQuo!.id]: canica() });

  await act(async () => router.push({ pathname: '/commit/[id]', params: { id: String(id) } }));
  await screen.findByTestId('commit-screen');
  await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Seguir allí en un año');
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'Mi pareja encuentra trabajo');
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'El alquiler no sube');
  await fireEvent.press(screen.getByTestId('commit-submit'));
  await screen.findByTestId('commit-done');

  return (await db().getFirst<{ id: number; committed_at: number; scheduled_for: number }>(
    'SELECT d.id, d.committed_at, b.scheduled_for FROM decision d JOIN blind_review b ON b.decision_id = d.id',
  ))!;
}

describe('recordatorio de la Revisión a Ciegas (review-reminder)', () => {
  it('escenario 8 / flujo (a): comprometer una Canica desde la UI programa checkin-<id> y review-<id> en scheduled_for', async () => {
    fake.setPermission('undetermined');
    await start();
    expect(fake.permissionRequests()).toBe(0);
    const decision = await commitCanicaFromUi('es');

    await waitFor(() => expect(reviewReminder(decision.id)).toBeDefined());
    expect(decision.scheduled_for).toBe(decision.committed_at + 30 * DAY_MS);
    expect(reviewReminder(decision.id)).toEqual({
      id: `review-${decision.id}`,
      fireAt: decision.scheduled_for,
      title: 'Revisión a Ciegas',
      body: 'Han pasado 30 días: registra qué ocurrió antes de ver lo que pensabas.',
      data: { kind: 'review', decisionId: decision.id },
      channel: { id: 'review', name: 'Recordatorios de Revisión' },
    });
    expect(fake.scheduled().sort()).toEqual([`checkin-${decision.id}`, `review-${decision.id}`].sort());
    // El permiso se pide una sola vez (las sincronizaciones van encadenadas).
    expect(fake.permissionRequests()).toBe(1);
    // Escenario 6: nada del Dilema, la Opción, el Criterio ni los Supuestos en la notificación.
    const visible = JSON.stringify(reviewReminder(decision.id));
    for (const fragment of ['Lisboa', 'pareja', 'alquiler', 'Seguir allí']) expect(visible).not.toContain(fragment);
  });

  it('flujo (d): en EN la notificación usa la plantilla inglesa', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const decision = await commitCanicaFromUi('en');
    await waitFor(() => expect(reviewReminder(decision.id)).toBeDefined());
    expect(reviewReminder(decision.id)).toMatchObject({
      title: 'Blind Review',
      body: '30 days have passed: record what happened before you see what you thought.',
      channel: { id: 'review', name: 'Blind Review reminders' },
    });
  });

  it('escenario 7 / flujo (b): tocar la notificación abre /blind-review/<id>; datos inválidos no navegan', async () => {
    await start();
    const decisionId = await seedDecision(31);

    for (const invalid of [
      { kind: 'review', decisionId: String(decisionId) },
      { kind: 'review', decisionId: 1.5 },
      { kind: 'review', decisionId: 0 },
      { kind: 'review', decisionId: -2 },
      { kind: 'otro', decisionId },
      'review-1',
      null,
    ]) {
      await act(async () => fake.emitResponse(invalid));
    }
    expect(screen).toHavePathname('/');

    await act(async () => fake.emitResponse({ kind: 'review', decisionId }));
    await waitFor(() => expect(screen).toHavePathname(`/blind-review/${decisionId}`));
    await screen.findByTestId('blind-review-screen');
  });

  it('escenario 7 / flujo (b) en frío: una notificación que abrió la app lleva a /blind-review/<id>', async () => {
    await start();
    const decisionId = await seedDecision(31);
    await screen.unmount();
    fake.setLastResponse({ kind: 'review', decisionId });

    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname(`/blind-review/${decisionId}`));
    await screen.findByTestId('blind-review-screen');
    await expect(fake.getLastResponseData()).resolves.toBeNull();
  });

  it('escenario 7: los recordatorios de Check-in siguen abriendo /checkin/<id> (hook unificado)', async () => {
    await start();
    const decisionId = await seedDecision(15);
    await act(async () => fake.emitResponse({ kind: 'checkin', decisionId }));
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${decisionId}`));
    await screen.findByTestId('checkin-screen');
  });

  it('escenario 3 / flujo (c): registrar la Revisión desde /blind-review/[id] cancela review-<id>; los de otra Decisión siguen', async () => {
    await start();
    const due = await seedDecision(31);
    const other = await seedDecision(10);
    // Aviso del día 30 aún no entregado (Android lo entrega con retraso): se conserva hasta registrar.
    fake.schedule(`review-${due}`);
    fake.schedule(`checkin-${other}`);
    // Al enfocar la pestaña Revisión se sincroniza (D4): la otra Decisión queda programada y la vencida se conserva.
    await fireEvent.press(tabButton('Revisión'));
    await screen.findByTestId('review-screen');
    await waitFor(() => expect(reviewReminder(other)).toBeDefined());
    expect(reviewReminder(other)?.fireAt).toBe((await db().getFirst<{ s: number }>('SELECT scheduled_for AS s FROM blind_review WHERE decision_id = ?', [other]))!.s);
    expect(fake.scheduled()).toContain(`review-${due}`);
    await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(due) } }));
    await screen.findByTestId('blind-review-screen');

    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Me mudé y salió bien');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-met'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await screen.findByTestId('blind-review-recorded');

    expect(fake.scheduled()).not.toContain(`review-${due}`);
    expect(fake.scheduled().sort()).toEqual([`checkin-${other}`, `review-${other}`].sort());
  });
});
