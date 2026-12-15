// delete-all-data: servicio `deleteAllData` (base en memoria con migraciones reales, AsyncStorage
// en memoria y planificador de notificaciones falso).
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getDatabase, initDatabase, MIGRATIONS, resetDatabaseForTests } from '@/db';
import { committedDecision, FIXED_NOW, repositories } from '@/db/testing/fixtures';
import { deleteExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { i18n, restoreLanguagePreference } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { getOrCreateInstallationToken, INSTALLATION_TOKEN_KEY } from '@/llm';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { DISCLAIMER_ACCEPTANCE_KEY, restoreDisclaimerAcceptance, saveDisclaimerAcceptance } from '@/onboarding';
import { createFixedClock } from '@/lib/clock';
import { syncReviewReminders } from '@/review';
import { clearLlmCrisisFlags, crisisFingerprint, flagLlmCrisis, isLlmCrisisFlagged } from '@/safety';
import {
  BETA_EVENTS_CONSENT_KEY,
  BETA_EVENTS_ID_KEY,
  createRecordBetaEvent,
  grantBetaEventsConsent,
  loadBetaEventsConsent,
} from '@/telemetry';
import { maintainDecision, reopenDecision, syncCheckinReminders } from '@/tracking';

import { APP_STORAGE_PREFIX, deleteAllData, DeleteAllDataError } from '..';
import { nonEmptyTables, SEEDED_SECRET, seedUserData } from '../testing/seedUserData';

const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
const THIRD_PARTY_KEY = 'third.party';
const SEEDED_TOKEN = 'install_token_SEEDED_0000000000_0001';

let scheduler: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  spies.push(jest.spyOn(console, 'info').mockImplementation(() => undefined));
  spies.push(jest.spyOn(console, 'warn').mockImplementation(() => undefined));

  await seedUserData(await initDatabase());
  await saveDisclaimerAcceptance(0);
  await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
  await AsyncStorage.setItem(THIRD_PARTY_KEY, 'keep');
  // Token anónimo de instalación del proxy LLM (`llm-facts-prefill`).
  await getOrCreateInstallationToken(() => SEEDED_TOKEN);
  // Consentimiento e identificador de los eventos anónimos de la beta (`beta-anonymous-events`, D10).
  await grantBetaEventsConsent(createFixedClock(FIXED_NOW));
  await restoreLanguagePreference();
  await restoreDisclaimerAcceptance();

  scheduler = createFakeNotificationScheduler();
  scheduler.schedule('checkin-14');
  scheduler.schedule('review-30');
  setNotificationScheduler(scheduler);
});

afterEach(async () => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  await getDatabase().close();
  resetDatabaseForTests();
  await i18n.changeLanguage('es');
});

const appKeys = async () => (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(APP_STORAGE_PREFIX));

describe('deleteAllData', () => {
  it('escenario 1: base vacía y migrada, sin notificaciones ni claves antifragile.*, idioma del sistema y aviso sin aceptar', async () => {
    expect(await nonEmptyTables(getDatabase())).toEqual(
      expect.arrayContaining([
        'assumption',
        'assumption_change',
        'blind_review',
        'checkin',
        'decision',
        'dilemma',
        'evaluation_explanation',
        'option',
        'option_facts',
      ]),
    );
    expect(await appKeys()).toEqual(
      expect.arrayContaining([
        LANGUAGE_PREFERENCE_KEY,
        DISCLAIMER_ACCEPTANCE_KEY,
        INSTALLATION_TOKEN_KEY,
        BETA_EVENTS_CONSENT_KEY,
        BETA_EVENTS_ID_KEY,
      ]),
    );
    expect(await loadBetaEventsConsent()).toBe(true);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(SEEDED_TOKEN);
    expect(i18n.language).toBe('en');

    await deleteAllData();

    const db = getDatabase();
    expect(await nonEmptyTables(db)).toEqual([]);
    // Escenario 7 de `llm-explanations`: la caché de explicaciones existe y está vacía.
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM evaluation_explanation')).toEqual({ n: 0 });
    expect(await db.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
    expect(jest.mocked(deleteExpoSqliteDatabase)).toHaveBeenCalledWith('antifragile.db');
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
    // beta-anonymous-events (escenario 6): borrar revoca; el siguiente evento es `no_consent` sin red.
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
    const fetchFn = jest.fn();
    await expect(
      createRecordBetaEvent({ getEndpoint: () => 'https://events.test/beta', fetchFn })({ name: 'dilema_evaluado' }),
    ).resolves.toEqual({ ok: false, code: 'no_consent' });
    expect(fetchFn).not.toHaveBeenCalled();
    // La siguiente petición genera un token nuevo (sin caché en memoria).
    expect(await getOrCreateInstallationToken(() => 'install_token_AFTER_DELETE_000_0002')).not.toBe(SEEDED_TOKEN);
    await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
    expect(await AsyncStorage.getItem(THIRD_PARTY_KEY)).toBe('keep');
    // Idioma del sistema (es-ES en Jest) y aviso sin aceptar en memoria y en el almacenamiento.
    expect(i18n.language).toBe('es');
    expect(await restoreLanguagePreference()).toBe('system');
    expect(await restoreDisclaimerAcceptance()).toBe(false);
  });

  it('checkin-reminders (escenario 7): cancela los recordatorios programados por syncCheckinReminders y vacía checkin', async () => {
    await syncCheckinReminders(getDatabase(), createFixedClock(FIXED_NOW), scheduler);
    expect(scheduler.requests().map((request) => request.id)).toEqual([expect.stringMatching(/^checkin-\d+$/)]);
    expect(scheduler.scheduled().length).toBeGreaterThan(1);

    await deleteAllData();

    expect(scheduler.scheduled()).toEqual([]);
    await expect(scheduler.listScheduledIds()).resolves.toEqual([]);
    expect(await getDatabase().getFirst('SELECT COUNT(*) AS n FROM checkin')).toEqual({ n: 0 });
  });

  it('review-reminder (escenario 8): cancela los recordatorios programados por syncReviewReminders', async () => {
    await syncReviewReminders(getDatabase(), createFixedClock(FIXED_NOW), scheduler);
    expect(scheduler.requests().map((request) => request.id)).toEqual([expect.stringMatching(/^review-\d+$/)]);
    expect(scheduler.scheduled()).toEqual(expect.arrayContaining(['checkin-14']));

    await deleteAllData();

    expect(scheduler.scheduled()).toEqual([]);
    await expect(scheduler.listScheduledIds()).resolves.toEqual([]);
    expect(await getDatabase().getFirst('SELECT COUNT(*) AS n FROM blind_review')).toEqual({ n: 0 });
  });

  it('stale-reevaluation (escenario 8): vacía reevaluation y borra el Dilema vinculado (base recreada en v5)', async () => {
    const db = getDatabase();
    const clock = createFixedClock(FIXED_NOW);
    const repos = repositories(db, clock);
    const { decision } = await committedDecision(repos);
    await repos.assumptions.create({ decisionId: decision.id, position: 0, text: SEEDED_SECRET, weight: 'key', state: 'broken' });
    await maintainDecision(db, clock, decision.id, SEEDED_SECRET);
    const { dilemmaId } = await reopenDecision(db, clock, decision.id);
    expect(await nonEmptyTables(db)).toEqual(expect.arrayContaining(['reevaluation']));
    expect((await repos.dilemmas.getById(dilemmaId))?.replacesDecisionId).toBe(decision.id);

    await deleteAllData();

    const fresh = getDatabase();
    expect(await nonEmptyTables(fresh)).toEqual([]);
    expect(await fresh.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 0 });
    expect(await fresh.getFirst('PRAGMA user_version')).toEqual({ user_version: 5 });
  });

  it('crisis-signal-interruption (D4): vacía los flags de crisis del LLM de la sesión (estado en memoria)', async () => {
    const fingerprint = crisisFingerprint(['texto ficticio', 'Opción ficticia']);
    flagLlmCrisis(1, fingerprint);
    flagLlmCrisis(2, fingerprint);
    try {
      await deleteAllData();
      expect(isLlmCrisisFlagged(1, fingerprint)).toBe(false);
      expect(isLlmCrisisFlagged(2, fingerprint)).toBe(false);
    } finally {
      clearLlmCrisisFlags();
    }
  });

  it('reintentar sobre datos ya borrados es idempotente', async () => {
    await deleteAllData();
    await expect(deleteAllData()).resolves.toBeUndefined();
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
  });

  it('escenario 4: si falla la base, no cambia nada más y la base sigue usable con sus datos', async () => {
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error(`disk error ${SEEDED_SECRET}`));

    const error = await deleteAllData().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DeleteAllDataError);
    expect(error).toMatchObject({ code: 'delete_failed', step: 'database' });
    expect(scheduler.scheduled()).toEqual(['checkin-14', 'review-30']);
    expect(await appKeys()).toEqual(expect.arrayContaining([LANGUAGE_PREFERENCE_KEY, DISCLAIMER_ACCEPTANCE_KEY]));
    expect(await restoreDisclaimerAcceptance()).toBe(true);
    // En memoria (Jest) reabrir da otra base; lo que importa es que hay conexión usable.
    await expect(getDatabase().getFirst('SELECT 1 AS ok')).resolves.toEqual({ ok: 1 });
  });

  it.each([
    ['notifications', () => jest.spyOn(scheduler, 'cancelAll').mockRejectedValueOnce(new Error('boom'))],
    ['storage', () => jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('boom'))],
  ] as const)('escenario 5: si falla %s, la aceptación sigue y reintentar completa el borrado', async (step, breakStep) => {
    spies.push(breakStep());

    await expect(deleteAllData()).rejects.toMatchObject({ code: 'delete_failed', step });
    expect(await restoreDisclaimerAcceptance()).toBe(true);
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).not.toBeNull();

    await deleteAllData();
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
    expect(await restoreDisclaimerAcceptance()).toBe(false);
  });

  it('privacidad: el error y el log no contienen contenido del usuario ni el error original', async () => {
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error(`disk error ${SEEDED_SECRET}`));
    const warn = spies[1];

    const error = (await deleteAllData().catch((e: unknown) => e)) as DeleteAllDataError;

    const serialized = `${error.message} ${String(error)} ${JSON.stringify(error)} ${error.stack ?? ''}`;
    expect(serialized).not.toContain('CONTENIDO-PRIVADO');
    expect(serialized).not.toContain('disk error');
    expect(error.message).toBe('delete_failed: database');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('CONTENIDO-PRIVADO');
  });
});
