/// <reference types="node" />
// delete-all-data: el usuario borra todos sus datos desde Ajustes y la app vuelve al primer arranque.
// Base en fichero real (node:sqlite) con migraciones reales; `deleteExpoSqliteDatabase` borra el
// fichero como `deleteDatabaseAsync` en el dispositivo; planificador de notificaciones falso.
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

type Locales = ReturnType<typeof getLocales>;
const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
// `seedUserData` siembra en `FIXED_NOW` (compromiso, Check-in a +14 d, Revisión a +30 d). Las pantallas leen
// `systemClock`, así que se fija a +15 d: Decisión `active` con Check-in (+28 d) y Revisión (+30 d) futuros,
// sin depender de la fecha real (con la hora real, desde FIXED_NOW + 30 d `promoteDueReviews` la pasaba a
// `pending_review` y quitaba sus recordatorios).
const NOW = new Date(FIXED_NOW.getTime() + 15 * DAY_MS);
const SEEDED_TABLES = ['assumption', 'assumption_change', 'blind_review', 'checkin', 'decision', 'dilemma', 'evaluation_explanation', 'option', 'option_facts'];

let tmpDir: string;
let file: string;
let scheduler: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];

const appKeys = async () => (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(APP_STORAGE_PREFIX));

/** Aviso aceptado, idioma `en` guardado, datos de usuario y 2 notificaciones programadas. */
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
  // `checkin-reminders`: al arrancar, la sincronización sustituye el `checkin-14` sembrado por el de la
  // Decisión activa sembrada, y `review-reminder` programa su `review-<id>`; el `other-30` (otro prefijo) sigue intacto.
  const decision = await getDatabase().getFirst<{ id: number }>("SELECT id FROM decision WHERE status = 'active'");
  expect(scheduler.scheduled().sort()).toEqual([`checkin-${decision!.id}`, 'other-30', `review-${decision!.id}`]);
}

/** Desde Ajustes (en inglés por la preferencia guardada) abre la confirmación. */
async function openConfirmation() {
  await renderRouter('./app', { initialUrl: '/ajustes' });
  await fireEvent.press(screen.getByRole('link', { name: 'Delete all my data' }));
  expect(screen).toHavePathname('/borrar-datos');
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

describe('borrar todos los datos', () => {
  it('escenarios 1 y 2: borra base, notificaciones y claves, vuelve al onboarding en el idioma del sistema y la app sigue funcionando', async () => {
    await seedEverything();
    await openConfirmation();

    // La confirmación explica qué se borra y que es irreversible.
    expect(screen.getByText('Everything AntifragileAI keeps on this device will be deleted:')).toBeTruthy();
    expect(screen.getByText('Your Dilemmas, Drafts, Facts, Decisions, Assumptions and Reviews.')).toBeTruthy();
    expect(screen.getByText('Your language preference, the acceptance of the notice and your choice about anonymous events.')).toBeTruthy();
    expect(screen.getByText('Scheduled reminders.')).toBeTruthy();
    expect(screen.getByText(/can't be undone/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Delete everything' });
    expect(confirm.props.accessibilityHint).toBe('Permanently deletes all your data from this device');

    await fireEvent.press(confirm);

    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    // Onboarding en el idioma del sistema (es-ES).
    expect(screen.getByRole('header', { name: 'Antes de empezar' })).toBeTruthy();
    expect(screen.queryByTestId('delete-data-screen')).toBeNull();

    const db = getDatabase();
    expect(await nonEmptyTables(db)).toEqual([]);
    expect(await db.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
    expect(fs.readFileSync(file).includes(Buffer.from('CONTENIDO-PRIVADO'))).toBe(false);

    // Escenario 2: al aceptar, Intake vacío y crear un Borrador funciona sobre la base nueva.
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

  it('escenario 3: cancelar vuelve a Ajustes sin borrar nada', async () => {
    await seedEverything();
    await openConfirmation();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen).toHavePathname('/ajustes');
    await expectNothingDeleted();
  });

  it('escenario 4: si falla el borrado de la base, muestra el error, no toca nada más y el Dilema sigue en Intake', async () => {
    await seedEverything();
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error(`disk error ${SEEDED_SECRET}`));
    await openConfirmation();

    await fireEvent.press(confirmButton());

    const error = await screen.findByTestId('delete-data-error');
    expect(error).toHaveTextContent('Not all data could be deleted. Try again.');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(error).not.toHaveTextContent(/CONTENIDO-PRIVADO|disk error/);
    expect(screen).toHavePathname('/borrar-datos');
    expect(confirmButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete everything' })).toBeTruthy();
    await expectNothingDeleted();

    // La base reabierta sigue usable: el Dilema sembrado aparece en Intake. `seedUserData` confirma sus
    // Hechos y, desde `evaluation-screen`, confirmar evalúa: aparece en Evaluados, no en Borradores.
    await act(async () => router.navigate('/'));
    expect(await screen.findByRole('button', { name: `Open Evaluation: ${SEEDED_SECRET}` })).toBeTruthy();
  });

  it.each([
    ['notifications', () => jest.spyOn(scheduler, 'cancelAll').mockRejectedValueOnce(new Error('boom'))],
    ['AsyncStorage', () => jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('boom'))],
  ] as const)('escenario 5: si fallan %s, muestra el error, no sale al onboarding y reintentar completa el borrado', async (_step, breakStep) => {
    await seedEverything();
    spies.push(breakStep());
    await openConfirmation();

    await fireEvent.press(confirmButton());

    expect(await screen.findByTestId('delete-data-error')).toHaveTextContent('Not all data could be deleted. Try again.');
    expect(screen).toHavePathname('/borrar-datos');
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).not.toBeNull();

    await fireEvent.press(confirmButton());

    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
  });

  it('escenario 6: deep link a /borrar-datos sin aviso aceptado -> onboarding', async () => {
    await renderRouter('./app', { initialUrl: '/borrar-datos' });

    expect(screen).toHavePathname('/onboarding');
    expect(screen.queryByTestId('delete-data-screen')).toBeNull();
  });
});
