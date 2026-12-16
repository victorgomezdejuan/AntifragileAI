// checkin-reminders: cada Decisión `active` sin Resultado Real tiene un recordatorio local
// `checkin-<id>` a 14 días de su último Check-in (o del compromiso); comprometer lo programa, un
// Check-in (también "Todo sigue igual") lo reprograma, tocarlo abre el Check-in y, con las
// notificaciones denegadas, Activas marca y explica los pendientes. Planificador falso; sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const SQ_ES = 'No actuar / mantener la situación actual';
const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const OPTION = 'Aceptar la oferta de Lisboa';

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let fake: FakeNotificationScheduler;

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

afterEach(() => {
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const chipText = (testID: string) => flatten(within(screen.getByTestId(testID)).getByText(/.+/).props.children);
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });
const reminderFor = (decisionId: number) => fake.requests().find((request) => request.id === `checkin-${decisionId}`);

/** Decisión `active` comprometida en `committedAt` (epoch ms del sistema, como usan las pantallas). */
async function seedDecision(committedAt: number) {
  const clock = createFixedClock(new Date(committedAt));
  const repos = repositories(db(), clock);
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: OPTION, isStatusQuo: false });
  const decision = await repos.decisions.create(canicaDecision(dilemma.id, own.id));
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'Supuesto del usuario', weight: 'key' });
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  return decision;
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openActivas(title = 'Activas') {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname('/active'));
  await screen.findByTestId('active-decisions-screen');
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

describe('recordatorios de Check-in (checkin-reminders)', () => {
  it('escenario 1 / flujo (a): comprometer una Canica pide el permiso y programa checkin-<id> a committed_at + 14 d', async () => {
    fake.setPermission('undetermined');
    await start();
    expect(fake.permissionRequests()).toBe(0);
    const past = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
    const id = await createDraft(db(), past, { text: DILEMMA, archetype: null, options: [OPTION], language: 'es', statusQuoLabel: SQ_ES });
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
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');

    const decision = (await db().getFirst<{ id: number; committed_at: number }>('SELECT id, committed_at FROM decision'))!;
    await waitFor(() => expect(reminderFor(decision.id)).toBeDefined());
    expect(fake.permissionRequests()).toBe(1);
    expect(reminderFor(decision.id)).toEqual({
      id: `checkin-${decision.id}`,
      fireAt: decision.committed_at + 14 * DAY_MS,
      title: 'Check-in de Supuestos',
      body: 'Han pasado 14 días: revisa si tus Supuestos siguen en pie.',
      data: { kind: 'checkin', decisionId: decision.id },
      channel: { id: 'checkin', name: 'Recordatorios de Check-in' },
    });
    // Escenario 8: nada del Dilema, la Opción ni los Supuestos en la notificación.
    const visible = JSON.stringify(reminderFor(decision.id));
    for (const fragment of ['Lisboa', 'pareja', 'alquiler', 'Seguir allí']) expect(visible).not.toContain(fragment);
  });

  it('escenario 2 / flujo (b): "Todo sigue igual" registra el Check-in y reprograma a completed_at + 14 d', async () => {
    const committedAt = Date.now() - 10 * DAY_MS;
    await start();
    const decision = await seedDecision(committedAt);
    await openActivas();
    await screen.findByTestId(`active-decision-${decision.id}`);
    // Al enfocar Activas se programa desde el compromiso; a 10 días aún no está pendiente.
    await waitFor(() => expect(reminderFor(decision.id)?.fireAt).toBe(committedAt + 14 * DAY_MS));
    expect(screen.queryByTestId(`active-decision-checkin-due-${decision.id}`)).toBeNull();

    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decision.id) } }));
    await screen.findByTestId('checkin-screen');
    // Sin cambios: "Guardar Check-in" deshabilitado y "Todo sigue igual" visible.
    expect(screen.getByTestId('checkin-save')).toBeDisabled();
    const unchanged = screen.getByRole('button', { name: 'Todo sigue igual' });
    await fireEvent.press(unchanged);
    expect(await screen.findByTestId('checkin-saved-unchanged')).toHaveTextContent('Check-in guardado: todo sigue igual.');
    expect(screen.getByTestId('checkin-saved-unchanged').props.accessibilityLiveRegion).toBe('polite');
    expect(screen.queryByTestId('checkin-confirm-unchanged')).toBeNull();

    const rows = await db().getAll<{ completed_at: number; changed_count: number }>(
      'SELECT completed_at, changed_count FROM checkin WHERE decision_id = ?',
      [decision.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].changed_count).toBe(0);
    expect(rows[0].completed_at).toBeGreaterThan(committedAt);
    await waitFor(() => expect(reminderFor(decision.id)?.fireAt).toBe(rows[0].completed_at + 14 * DAY_MS));
    // Ningún Supuesto cambió.
    expect(await db().getAll('SELECT state FROM assumption WHERE decision_id = ?', [decision.id])).toEqual([{ state: 'intact' }]);
  });

  it('flujo (b bis): guardar un Check-in con cambios también reprograma y oculta "Todo sigue igual" mientras hay cambios', async () => {
    await start();
    const decision = await seedDecision(Date.now() - 20 * DAY_MS);
    const assumption = (await db().getFirst<{ id: number }>('SELECT id FROM assumption WHERE decision_id = ?', [decision.id]))!;
    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decision.id) } }));
    await screen.findByTestId('checkin-screen');
    await fireEvent.press(screen.getByTestId(`checkin-assumption-${assumption.id}-weakened`));
    expect(screen.queryByTestId('checkin-confirm-unchanged')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkin-save'));
    await screen.findByTestId('checkin-saved');
    const row = (await db().getFirst<{ completed_at: number; changed_count: number }>(
      'SELECT completed_at, changed_count FROM checkin WHERE decision_id = ?',
      [decision.id],
    ))!;
    expect(row.changed_count).toBe(1);
    await waitFor(() => expect(reminderFor(decision.id)?.fireAt).toBe(row.completed_at + 14 * DAY_MS));
  });

  it.each([
    ['es', 'Activas', 'CHECK-IN PENDIENTE', 'Recordatorios desactivados', 'Check-ins pendientes: 1.'],
    ['en', 'Active', 'CHECK-IN DUE', 'Reminders turned off', 'Check-ins due: 1.'],
  ] as const)(
    'escenario 4 / flujo (c) (%s): permiso denegado y Decisión de hace 15 días: chip, aviso con 1 pendiente y nada programado',
    async (language, tab, chip, title, count) => {
      fake.setPermission('denied');
      fake.schedule('other-9');
      await renderRouter('./app', { initialUrl: '/' });
      await screen.findByTestId('drafts-empty');
      await act(async () => applyLanguagePreference(language));
      const due = await seedDecision(Date.now() - 15 * DAY_MS);
      const fresh = await seedDecision(Date.now() - 3 * DAY_MS);
      await openActivas(tab);
      await screen.findByTestId(`active-decision-checkin-due-${due.id}`);

      expect(chipText(`active-decision-checkin-due-${due.id}`)).toBe(chip);
      expect(screen.queryByTestId(`active-decision-checkin-due-${fresh.id}`)).toBeNull();
      // Ámbar (aviso no crítico), nunca coral.
      expect(JSON.stringify(screen.getByTestId(`active-decision-checkin-due-${due.id}`).props.style)).not.toContain(semantic.ruin);
      const off = await screen.findByTestId('active-decisions-reminders-off');
      expect(within(off).getByText(title)).toBeTruthy();
      expect(within(off).getByText(new RegExp(count.replace('.', '\\.')))).toBeTruthy();
      expect(fake.scheduled()).toEqual(['other-9']);
      expect(fake.permissionRequests()).toBe(0);
    },
  );

  it('con permiso concedido el chip sigue visible y no hay aviso de recordatorios desactivados', async () => {
    await start();
    const due = await seedDecision(Date.now() - 15 * DAY_MS);
    await openActivas();
    await screen.findByTestId(`active-decision-checkin-due-${due.id}`);
    await waitFor(() => expect(reminderFor(due.id)).toBeDefined());
    expect(screen.queryByTestId('active-decisions-reminders-off')).toBeNull();
  });

  it('escenario 5 / flujo (d): tocar la notificación abre su Check-in; datos inválidos no navegan', async () => {
    await start();
    const decision = await seedDecision(Date.now() - 15 * DAY_MS);

    for (const invalid of [{ kind: 'checkin', decisionId: String(decision.id) }, { kind: 'checkin', decisionId: 1.5 }, { kind: 'otro', decisionId: decision.id }, null]) {
      await act(async () => fake.emitResponse(invalid));
    }
    expect(screen).toHavePathname('/');

    await act(async () => fake.emitResponse({ kind: 'checkin', decisionId: decision.id }));
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${decision.id}`));
    await screen.findByTestId('checkin-screen');
  });

  it('flujo (e): arranque en frío desde una notificación abre el Check-in de esa Decisión', async () => {
    // La Decisión existe en una base anterior: se siembra tras abrir la base y antes de leer la respuesta.
    await start();
    const decision = await seedDecision(Date.now() - 15 * DAY_MS);
    await screen.unmount();
    fake.setLastResponse({ kind: 'checkin', decisionId: decision.id });

    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${decision.id}`));
    await screen.findByTestId('checkin-screen');
    // La respuesta se consume una vez.
    await expect(fake.getLastResponseData()).resolves.toBeNull();
  });

  it('una notificación de una Decisión que ya no admite Check-in muestra el "no disponible"', async () => {
    await start();
    await act(async () => fake.emitResponse({ kind: 'checkin', decisionId: 999 }));
    await waitFor(() => expect(screen).toHavePathname('/checkin/999'));
    await screen.findByTestId('checkin-unavailable');
  });

  it('sin aviso aceptado no se navega desde una notificación ni se pide el permiso', async () => {
    await AsyncStorage.clear();
    fake.setPermission('undetermined');
    fake.setLastResponse({ kind: 'checkin', decisionId: 1 });
    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    await act(async () => fake.emitResponse({ kind: 'checkin', decisionId: 1 }));
    expect(screen).toHavePathname('/onboarding');
    expect(fake.permissionRequests()).toBe(0);
  });
});
