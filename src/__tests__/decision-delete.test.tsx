// decision-delete: from the history detail (unrevealed scroll or revealed footer) "Borrar Decisión" /
// "Delete Decision" opens a Cancel/Delete dialog; confirming deletes the Decision and its Dilemma,
// returns to the history, cancels that Decision's reminders, removes it from Active and, on focus,
// from Calibration. Cancel writes nothing; the unrevealed detail and the dialog never show sealed
// content; a DB failure keeps the user on the detail with the generic delete error. ES and EN.
// Decisions seeded relative to the real time (screens use `systemClock`). Fake scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, StyleSheet, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { repositories } from '@/db/testing/fixtures';
import {
  NEVER_SHOWN_SENTINELS,
  SEALED_SENTINELS,
  SEEDED_CONFIDENCE,
  seedHistoryDecision,
  type HistorySeedState,
} from '@/history/testing/seedHistory';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let scheduler: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  scheduler = createFakeNotificationScheduler('granted');
  setNotificationScheduler(scheduler);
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
const textsWithin = (testID: string) =>
  screen
    .getByTestId(testID)
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children));
const textOf = (testID: string) => {
  const element = screen.getByTestId(testID);
  if (element.type === 'Text') return flatten(element.props.children);
  return textsWithin(testID).join('\n');
};
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

async function seed(state: HistorySeedState, daysAgo: number, fulfillment?: 'met' | 'partial' | 'not_met') {
  return seedHistoryDecision(db(), {
    state,
    committedAt: Date.now() - daysAgo * DAY_MS,
    dilemma: `Dilema ${state} ${daysAgo}`,
    option: `Opción ${state} ${daysAgo}`,
    fulfillment,
  });
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openCalibration(title = 'Calibración') {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname('/calibration'));
  await screen.findByTestId('calibration-screen');
}

async function openHistory(title = 'Calibración') {
  await openCalibration(title);
  await fireEvent.press(screen.getByTestId('calibration-history-link'));
  await waitFor(() => expect(screen).toHavePathname('/history'));
  await screen.findByTestId('history-screen');
}

async function backToTabs() {
  await act(async () => router.dismissAll());
}

async function openDetail(id: number) {
  await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(id) } }));
  await waitFor(() => expect(screen).toHavePathname(`/history/${id}`));
}

const historyIds = () =>
  screen
    .getByTestId('history-screen')
    .queryAll((node) => typeof node.props.testID === 'string' && /^history-item-\d+$/.test(node.props.testID))
    .map((node) => Number(String(node.props.testID).slice('history-item-'.length)))
    .filter((id, i, all) => all.indexOf(id) === i);

/** No sealed sentinel and no Confidence figure in the given texts. */
const expectNoSealedIn = (texts: string) => {
  [...SEALED_SENTINELS, ...NEVER_SHOWN_SENTINELS].forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain(String(SEEDED_CONFIDENCE));
};

const mockAlert = () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  spies.push(alert);
  return alert;
};

const dialog = (alert: jest.SpyInstance, call: number) => alert.mock.calls[call] as [string, string, AlertButton[]];

/** Every row of the Decision's Dilemma tree that still exists. */
async function leftovers(decisionId: number, dilemmaId: number) {
  const n = async (sql: string, params: number[]) => (await db().getFirst<{ n: number }>(sql, params))!.n;
  return {
    dilemma: await n('SELECT COUNT(*) AS n FROM dilemma WHERE id = ?', [dilemmaId]),
    option: await n('SELECT COUNT(*) AS n FROM option WHERE dilemma_id = ?', [dilemmaId]),
    decision: await n('SELECT COUNT(*) AS n FROM decision WHERE id = ?', [decisionId]),
    assumption: await n('SELECT COUNT(*) AS n FROM assumption WHERE decision_id = ?', [decisionId]),
    checkin: await n('SELECT COUNT(*) AS n FROM checkin WHERE decision_id = ?', [decisionId]),
    blind_review: await n('SELECT COUNT(*) AS n FROM blind_review WHERE decision_id = ?', [decisionId]),
    reevaluation: await n('SELECT COUNT(*) AS n FROM reevaluation WHERE decision_id = ?', [decisionId]),
  };
}

describe('Delete a Decision (decision-delete)', () => {
  it('scenarios 1/3 (ES): Cancel keeps it; confirming deletes it everywhere and cancels only its reminders', async () => {
    await start();
    const keep = await seed('active', 6);
    const id = await seed('active', 5);
    const dilemmaId = (await readRepos().decisions.getById(id))!.dilemmaId;
    await db().run('INSERT INTO checkin (decision_id, completed_at, changed_count) VALUES (?, ?, 0)', [id, Date.now() - DAY_MS]);
    for (const reminder of [`checkin-${id}`, `review-${id}`, `checkin-${keep}`, `review-${keep}`]) scheduler.schedule(reminder);

    await openHistory();
    expect(historyIds()).toEqual([id, keep]);
    await fireEvent.press(screen.getByTestId(`history-item-${id}`));
    await waitFor(() => expect(screen).toHavePathname(`/history/${id}`));
    await screen.findByTestId('history-detail-sealed');
    const button = screen.getByTestId('history-delete-button');
    expect(within(button).getByText('Borrar Decisión')).toBeTruthy();
    expect(StyleSheet.flatten(within(button).getByText('Borrar Decisión').props.style).color).not.toBe(semantic.ruin);
    expect(textOf('history-detail-delete-note')).toBe(
      'Borrarla elimina de este dispositivo la Decisión y su Dilema, con sus Supuestos, Check-ins y Revisión a Ciegas. Deja de contar en tu calibración.',
    );

    // Cancel: nothing deleted, the detail stays.
    const alert = mockAlert();
    await fireEvent.press(button);
    let [title, body, buttons] = dialog(alert, 0);
    expect([title, body]).toEqual([
      'Borrar esta Decisión',
      'Se borrarán de este dispositivo la Decisión y su Dilema. No se puede deshacer.',
    ]);
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Borrar', 'destructive'],
    ]);
    await act(async () => buttons[0].onPress?.());
    expect(screen).toHavePathname(`/history/${id}`);
    expect(await leftovers(id, dilemmaId)).toEqual({
      dilemma: 1,
      option: 1,
      decision: 1,
      assumption: 1,
      checkin: 1,
      blind_review: 1,
      reevaluation: 0,
    });

    // Confirm: back to the history, everything of that Decision gone, only its reminders cancelled.
    await fireEvent.press(screen.getByTestId('history-delete-button'));
    [title, body, buttons] = dialog(alert, 1);
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/history'));
    await waitFor(() => expect(historyIds()).toEqual([keep]));
    expect(scheduler.scheduled().sort()).toEqual([`checkin-${keep}`, `review-${keep}`].sort());
    expect(await leftovers(id, dilemmaId)).toEqual({
      dilemma: 0,
      option: 0,
      decision: 0,
      assumption: 0,
      checkin: 0,
      blind_review: 0,
      reevaluation: 0,
    });
    expect(await readRepos().decisions.getById(keep)).not.toBeNull();

    // Active no longer shows its card.
    await backToTabs();
    await fireEvent.press(tabButton('Activas'));
    await waitFor(() => expect(screen).toHavePathname('/active'));
    await screen.findByTestId(`active-decision-${keep}`);
    expect(screen.queryByTestId(`active-decision-${id}`)).toBeNull();
  });

  it('scenario 4 (ES): an unrevealed recorded Decision never shows sealed content (detail, dialog, after deletion)', async () => {
    await start();
    const id = await seed('reviewed', 70);
    await openHistory();
    expectNoSealedIn(textsWithin('history-screen').join('\n'));
    await openDetail(id);
    await screen.findByTestId('history-detail-sealed');
    expectNoSealedIn(textsWithin('history-detail-screen').join('\n'));
    const alert = mockAlert();
    await fireEvent.press(screen.getByTestId('history-delete-button'));
    const [title, body, buttons] = dialog(alert, 0);
    expectNoSealedIn([title, body, ...buttons.map((b) => b.text ?? '')].join('\n'));
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/history'));
    await screen.findByTestId('history-empty');
    expectNoSealedIn(textsWithin('history-screen').join('\n'));
    expect(await readRepos().decisions.getById(id)).toBeNull();
  });

  it('error (ES): a DB failure keeps the user on the detail with the generic delete error; the Decision stays listed', async () => {
    await start();
    const id = await seed('active', 5);
    await openDetail(id);
    await screen.findByTestId('history-delete-button');
    const database = db();
    const run = database.run.bind(database);
    spies.push(
      jest.spyOn(database, 'run').mockImplementation(async (sql, params) => {
        if (/^\s*DELETE FROM dilemma/i.test(sql)) throw new Error('disk I/O error');
        return run(sql, params);
      }),
    );
    const alert = mockAlert();
    await fireEvent.press(screen.getByTestId('history-delete-button'));
    const [, , buttons] = dialog(alert, 0);
    await act(async () => buttons[1].onPress?.());
    const error = await screen.findByTestId('history-detail-error-message');
    expect(error.props.accessibilityRole).toBe('alert');
    expect(flatten(error.props.children)).toBe('No se pudo borrar la Decisión. Inténtalo de nuevo.');
    expect(screen).toHavePathname(`/history/${id}`);
    expect(await readRepos().decisions.getById(id)).not.toBeNull();
    spies.pop()?.mockRestore();
    await backToTabs();
    await openHistory();
    await waitFor(() => expect(historyIds()).toEqual([id]));
  });

  it('scenario 2 (EN): deleting a revealed Decision from the comparison footer drops it from Calibration on focus', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const deleted = await seed('revealed', 80, 'met');
    const remaining = await seed('revealed', 90, 'not_met');
    await openCalibration('Calibration');
    await screen.findByTestId('calibration-indicator');
    expect(textOf('calibration-count')).toBe('Based on 2 revealed reviews');

    await openDetail(deleted);
    await screen.findByTestId('blind-review-reveal');
    const footer = screen.getByTestId('blind-review-reveal');
    const button = within(footer).getByTestId('history-delete-button');
    expect(within(button).getByText('Delete Decision')).toBeTruthy();
    expect(within(footer).getByTestId('history-archive-button')).toBeTruthy();
    expect(textOf('history-detail-delete-note')).toBe(
      'Deleting it removes the Decision and its Dilemma from this device, with its Assumptions, Check-ins and Blind Review. It stops counting in your calibration.',
    );
    const alert = mockAlert();
    await fireEvent.press(button);
    const [title, body, buttons] = dialog(alert, 0);
    expect([title, body, buttons.map((b) => [b.text, b.style])]).toEqual([
      'Delete this Decision',
      'The Decision and its Dilemma will be deleted from this device. This cannot be undone.',
      [
        ['Cancel', 'cancel'],
        ['Delete', 'destructive'],
      ],
    ]);
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/history'));
    await waitFor(() => expect(historyIds()).toEqual([remaining]));

    await backToTabs();
    await openCalibration('Calibration');
    await waitFor(() => expect(textOf('calibration-count')).toBe('Based on 1 revealed review'));
    // The remaining Review alone: not met with Confidence 87 → +87 points.
    expect(textOf('calibration-index-value')).toBe(`+${SEEDED_CONFIDENCE} points`);
  });
});
