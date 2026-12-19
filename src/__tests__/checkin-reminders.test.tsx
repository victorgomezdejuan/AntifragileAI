// checkin-reminders: every `active` Decision without an Actual Outcome has a local reminder
// `checkin-<id>` 14 days after its last Check-in (or the commit); committing schedules it, a
// Check-in (also "Todo sigue igual") reschedules it, tapping it opens the Check-in and, with
// notifications denied, Active flags and explains the due ones. Fake scheduler; no network.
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

/** `active` Decision committed at `committedAt` (system epoch ms, as the screens use). */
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

async function openActive(title = 'Activas') {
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
  harmAccelerates: false,
  upsideShape: 'open',
  gainsFromVariability: true,
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
});

describe('Check-in reminders (checkin-reminders)', () => {
  it('scenario 1 / flow (a): committing a Canica requests permission and schedules checkin-<id> at committed_at + 14 d', async () => {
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
    // Scenario 8: nothing from the Dilemma, the Option or the Assumptions in the notification.
    const visible = JSON.stringify(reminderFor(decision.id));
    for (const fragment of ['Lisboa', 'pareja', 'alquiler', 'Seguir allí']) expect(visible).not.toContain(fragment);
  });

  it('scenario 2 / flow (b): "Todo sigue igual" records the Check-in and reschedules to completed_at + 14 d', async () => {
    const committedAt = Date.now() - 10 * DAY_MS;
    await start();
    const decision = await seedDecision(committedAt);
    await openActive();
    await screen.findByTestId(`active-decision-${decision.id}`);
    // Focusing Active schedules from the commit; at 10 days it is not due yet.
    await waitFor(() => expect(reminderFor(decision.id)?.fireAt).toBe(committedAt + 14 * DAY_MS));
    expect(screen.queryByTestId(`active-decision-checkin-due-${decision.id}`)).toBeNull();

    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decision.id) } }));
    await screen.findByTestId('checkin-screen');
    // No changes: "Guardar Check-in" disabled and "Todo sigue igual" visible.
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
    // No Assumption changed.
    expect(await db().getAll('SELECT state FROM assumption WHERE decision_id = ?', [decision.id])).toEqual([{ state: 'intact' }]);
  });

  it('flow (b bis): saving a Check-in with changes also reschedules and hides "Todo sigue igual" while there are changes', async () => {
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
    'scenario 4 / flow (c) (%s): permission denied and a 15-day-old Decision: chip, warning with 1 due and nothing scheduled',
    async (language, tab, chip, title, count) => {
      fake.setPermission('denied');
      fake.schedule('other-9');
      await renderRouter('./app', { initialUrl: '/' });
      await screen.findByTestId('drafts-empty');
      await act(async () => applyLanguagePreference(language));
      const due = await seedDecision(Date.now() - 15 * DAY_MS);
      const fresh = await seedDecision(Date.now() - 3 * DAY_MS);
      await openActive(tab);
      await screen.findByTestId(`active-decision-checkin-due-${due.id}`);

      expect(chipText(`active-decision-checkin-due-${due.id}`)).toBe(chip);
      expect(screen.queryByTestId(`active-decision-checkin-due-${fresh.id}`)).toBeNull();
      // Amber (non-critical warning), never coral.
      expect(JSON.stringify(screen.getByTestId(`active-decision-checkin-due-${due.id}`).props.style)).not.toContain(semantic.ruin);
      const off = await screen.findByTestId('active-decisions-reminders-off');
      expect(within(off).getByText(title)).toBeTruthy();
      expect(within(off).getByText(new RegExp(count.replace('.', '\\.')))).toBeTruthy();
      expect(fake.scheduled()).toEqual(['other-9']);
      expect(fake.permissionRequests()).toBe(0);
    },
  );

  it('with permission granted the chip stays visible and there is no reminders-off warning', async () => {
    await start();
    const due = await seedDecision(Date.now() - 15 * DAY_MS);
    await openActive();
    await screen.findByTestId(`active-decision-checkin-due-${due.id}`);
    await waitFor(() => expect(reminderFor(due.id)).toBeDefined());
    expect(screen.queryByTestId('active-decisions-reminders-off')).toBeNull();
  });

  it('scenario 5 / flow (d): tapping the notification opens its Check-in; invalid data does not navigate', async () => {
    await start();
    const decision = await seedDecision(Date.now() - 15 * DAY_MS);

    for (const invalid of [{ kind: 'checkin', decisionId: String(decision.id) }, { kind: 'checkin', decisionId: 1.5 }, { kind: 'other', decisionId: decision.id }, null]) {
      await act(async () => fake.emitResponse(invalid));
    }
    expect(screen).toHavePathname('/');

    await act(async () => fake.emitResponse({ kind: 'checkin', decisionId: decision.id }));
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${decision.id}`));
    await screen.findByTestId('checkin-screen');
  });

  it('flow (e): a cold start from a notification opens that Decision Check-in', async () => {
    // The Decision exists in an earlier database: it is seeded after opening the database and before reading the response.
    await start();
    const decision = await seedDecision(Date.now() - 15 * DAY_MS);
    await screen.unmount();
    fake.setLastResponse({ kind: 'checkin', decisionId: decision.id });

    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${decision.id}`));
    await screen.findByTestId('checkin-screen');
    // The response is consumed once.
    await expect(fake.getLastResponseData()).resolves.toBeNull();
  });

  it('a notification for a Decision that no longer allows a Check-in shows "unavailable"', async () => {
    await start();
    await act(async () => fake.emitResponse({ kind: 'checkin', decisionId: 999 }));
    await waitFor(() => expect(screen).toHavePathname('/checkin/999'));
    await screen.findByTestId('checkin-unavailable');
  });

  it('without an accepted disclaimer it does not navigate from a notification or request permission', async () => {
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
