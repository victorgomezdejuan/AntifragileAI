/// <reference types="node" />
// delete-all-data: the user deletes all their data from Settings and the app returns to first launch.
// Real file database (node:sqlite) with real migrations; `deleteExpoSqliteDatabase` deletes the
// file like `deleteDatabaseAsync` on the device; fake notification scheduler.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { getDatabase, initDatabase, MIGRATIONS, resetDatabaseForTests } from '@/db';
import { FIXED_NOW } from '@/db/testing/fixtures';
import { deleteExpoSqliteDatabase, openExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { i18n } from '@/i18n';
import { DAY_MS, systemClock } from '@/lib/clock';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { DISCLAIMER_ACCEPTANCE_KEY, saveDisclaimerAcceptance } from '@/onboarding';
import { APP_STORAGE_PREFIX } from '@/privacy';
import { nonEmptyTables, SEEDED_SECRET, seedUserData } from '@/privacy/testing/seedUserData';
import '@/navigation/testing/preloadRoutes';

type Locales = ReturnType<typeof getLocales>;
const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
// `seedUserData` seeds at `FIXED_NOW` (commit, Check-in at +14 d, Review at +30 d). The screens read
// `systemClock`, so it is pinned to +15 d: an `active` Decision with future Check-in (+28 d) and Review (+30 d),
// without depending on the real date (with real time, from FIXED_NOW + 30 d `promoteDueReviews` moved it to
// `pending_review` and removed its reminders).
const NOW = new Date(FIXED_NOW.getTime() + 15 * DAY_MS);
// Marker prefix of the seeded user content, to look for it in the database file and in error messages.
const SECRET_MARKER = SEEDED_SECRET.split(' ')[0];
const SEEDED_TABLES = ['assumption', 'assumption_change', 'blind_review', 'checkin', 'decision', 'dilemma', 'evaluation_explanation', 'llm_crisis_flag', 'option', 'option_facts'];

let tmpDir: string;
let file: string;
let scheduler: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];

const appKeys = async () => (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(APP_STORAGE_PREFIX));

/** Accepted disclaimer, saved `en` language, user data and 2 scheduled notifications. */
async function seedEverything() {
  await saveDisclaimerAcceptance(0);
  await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
  await seedUserData(await initDatabase());
  scheduler.schedule('checkin-14');
  scheduler.schedule('other-30');
}

async function expectNothingDeleted() {
  expect(await nonEmptyTables(getDatabase())).toEqual(SEEDED_TABLES);
  expect(await appKeys()).toEqual(expect.arrayContaining([LANGUAGE_PREFERENCE_KEY, DISCLAIMER_ACCEPTANCE_KEY]));
  // `checkin-reminders`: on launch, the sync replaces the seeded `checkin-14` with the one for the seeded
  // active Decision, and `review-reminder` schedules its `review-<id>`; `other-30` (another prefix) stays intact.
  const decision = await getDatabase().getFirst<{ id: number }>("SELECT id FROM decision WHERE status = 'active'");
  expect(scheduler.scheduled().sort()).toEqual([`checkin-${decision!.id}`, 'other-30', `review-${decision!.id}`]);
}

/** From Settings (in English due to the saved preference) opens the confirmation. */
async function openConfirmation() {
  await renderRouter('./app', { initialUrl: '/settings' });
  await fireEvent.press(screen.getByRole('link', { name: 'Delete all my data' }));
  expect(screen).toHavePathname('/delete-data');
  expect(await screen.findByTestId('delete-data-screen')).toBeTruthy();
}

const confirmButton = () => screen.getByTestId('delete-data-confirm');

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  jest.mocked(getLocales).mockReturnValue([
    { languageTag: 'es-ES', languageCode: 'es', regionCode: 'ES' },
  ] as unknown as Locales);
  await i18n.changeLanguage('es');
  spies.push(jest.spyOn(systemClock, 'now').mockReturnValue(NOW));
  spies.push(jest.spyOn(console, 'info').mockImplementation(() => undefined));
  spies.push(jest.spyOn(console, 'warn').mockImplementation(() => undefined));

  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-delete-'));
  file = path.join(tmpDir, 'antifragile.db');
  jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(file));
  jest.mocked(deleteExpoSqliteDatabase).mockImplementation(async () => {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      fs.rmSync(file + suffix, { force: true });
    }
  });
  scheduler = createFakeNotificationScheduler();
  setNotificationScheduler(scheduler);
});

afterEach(async () => {
  await getDatabase()
    .close()
    .catch(() => undefined);
  resetDatabaseForTests();
  spies.splice(0).forEach((instance) => instance.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(':memory:'));
  jest.mocked(deleteExpoSqliteDatabase).mockImplementation(async () => undefined);
  await i18n.changeLanguage('es');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('delete all data', () => {
  it('scenarios 1 and 2: deletes database, notifications and keys, returns to onboarding in the system language and the app keeps working', async () => {
    await seedEverything();
    await openConfirmation();

    // The confirmation explains what is deleted and that it is irreversible.
    expect(screen.getByText('Everything AntifragileAI keeps on this device will be deleted:')).toBeTruthy();
    expect(screen.getByText('Your Dilemmas, Drafts, Facts, Decisions, Assumptions and Reviews.')).toBeTruthy();
    expect(screen.getByText('Your language preference, the acceptance of the notice and your choice about anonymous events.')).toBeTruthy();
    expect(screen.getByText('Scheduled reminders.')).toBeTruthy();
    // local-data-export: the last export file in the app cache is deleted too.
    expect(screen.getByText('The last export the app keeps temporarily (not copies you already saved elsewhere).')).toBeTruthy();
    expect(screen.getByText(/can't be undone/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Delete everything' });
    expect(confirm.props.accessibilityHint).toBe('Permanently deletes all your data from this device');

    await fireEvent.press(confirm);

    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    // Onboarding in the system language (es-ES).
    expect(screen.getByRole('header', { name: 'Antes de empezar' })).toBeTruthy();
    expect(screen.queryByTestId('delete-data-screen')).toBeNull();

    const db = getDatabase();
    expect(await nonEmptyTables(db)).toEqual([]);
    expect(await db.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
    expect(fs.readFileSync(file).includes(Buffer.from(SECRET_MARKER))).toBe(false);

    // Scenario 2: after accepting, Intake is empty and creating a Draft works on the new database.
    await fireEvent.press(screen.getByRole('button', { name: 'Entiendo y acepto' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByText('Aún no tienes borradores. Plantea tu primer Dilema.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Plantear un Dilema' }));
    await fireEvent.changeText(screen.getByLabelText('Tu Dilema'), 'Dilema tras borrar');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByRole('button', { name: 'Abrir borrador: Dilema tras borrar' })).toBeTruthy();
    expect(await getDatabase().getAll('SELECT text FROM dilemma')).toEqual([{ text: 'Dilema tras borrar' }]);
  });

  it('scenario 3: cancel returns to Settings without deleting anything', async () => {
    await seedEverything();
    await openConfirmation();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen).toHavePathname('/settings');
    await expectNothingDeleted();
  });

  it('scenario 4: if deleting the database fails, shows the error, touches nothing else and the Dilemma stays in Intake', async () => {
    await seedEverything();
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error(`disk error ${SEEDED_SECRET}`));
    await openConfirmation();

    await fireEvent.press(confirmButton());

    const error = await screen.findByTestId('delete-data-error');
    expect(error).toHaveTextContent('Not all data could be deleted. Try again.');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(error).not.toHaveTextContent(new RegExp(`${SECRET_MARKER}|disk error`));
    expect(screen).toHavePathname('/delete-data');
    expect(confirmButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete everything' })).toBeTruthy();
    await expectNothingDeleted();

    // The reopened database is still usable: the seeded Dilemma appears in Intake. `seedUserData` confirms its
    // Facts and, since `evaluation-screen`, confirming evaluates: it appears in Evaluated, not in Drafts.
    await act(async () => router.navigate('/'));
    expect(await screen.findByRole('button', { name: `Open Evaluation: ${SEEDED_SECRET}` })).toBeTruthy();
  });

  it.each([
    ['notifications', () => jest.spyOn(scheduler, 'cancelAll').mockRejectedValueOnce(new Error('boom'))],
    ['AsyncStorage', () => jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('boom'))],
  ] as const)('scenario 5: if %s fail, shows the error, does not go to onboarding and retrying completes the deletion', async (_step, breakStep) => {
    await seedEverything();
    spies.push(breakStep());
    await openConfirmation();

    await fireEvent.press(confirmButton());

    expect(await screen.findByTestId('delete-data-error')).toHaveTextContent('Not all data could be deleted. Try again.');
    expect(screen).toHavePathname('/delete-data');
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).not.toBeNull();

    await fireEvent.press(confirmButton());

    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
  });

  it('scenario 6: deep link to /delete-data without an accepted disclaimer -> onboarding', async () => {
    await renderRouter('./app', { initialUrl: '/delete-data' });

    expect(screen).toHavePathname('/onboarding');
    expect(screen.queryByTestId('delete-data-screen')).toBeNull();
  });
});
