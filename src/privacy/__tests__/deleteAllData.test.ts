// delete-all-data: `deleteAllData` service (in-memory database with real migrations, in-memory
// AsyncStorage and a fake notification scheduler).
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createLlmCrisisFlagRepository, getDatabase, initDatabase, MIGRATIONS, resetDatabaseForTests } from '@/db';
import { committedDecision, FIXED_NOW, repositories } from '@/db/testing/fixtures';
import { deleteExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { i18n, restoreLanguagePreference } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { createExtractDilemma, INSTALLATION_TOKEN_KEY } from '@/llm';
import { createFakeProxyFetch, fakeToken, reply, TOKEN_ENDPOINT } from '@/llm/testing/fakeProxyFetch';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { DISCLAIMER_ACCEPTANCE_KEY, restoreDisclaimerAcceptance, saveDisclaimerAcceptance } from '@/onboarding';
import { createFixedClock } from '@/lib/clock';
import { syncReviewReminders } from '@/review';
import { crisisFingerprint } from '@/safety';
import {
  BETA_EVENTS_CONSENT_KEY,
  BETA_EVENTS_ID_KEY,
  createRecordBetaEvent,
  grantBetaEventsConsent,
  loadBetaEventsConsent,
} from '@/telemetry';
import { maintainDecision, reopenDecision, syncCheckinReminders } from '@/tracking';

import { APP_STORAGE_PREFIX, deleteAllData, DeleteAllDataError, setExportSink } from '..';
import { expoExportSink } from '../expoExportSink';
import { createFakeExportSink, type FakeExportSink } from '../testing/fakeExportSink';
import { nonEmptyTables, SEEDED_SECRET, seedUserData } from '../testing/seedUserData';

const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
const THIRD_PARTY_KEY = 'third.party';
const SEEDED_TOKEN = fakeToken(99);

let scheduler: FakeNotificationScheduler;
let exportSink: FakeExportSink;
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
  // Anonymous install token of the LLM proxy (`llm-facts-prefill`).
  await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, SEEDED_TOKEN);
  // Consent and identifier of the beta's anonymous events (`beta-anonymous-events`, D10).
  await grantBetaEventsConsent(createFixedClock(FIXED_NOW));
  await restoreLanguagePreference();
  await restoreDisclaimerAcceptance();

  scheduler = createFakeNotificationScheduler();
  scheduler.schedule('checkin-14');
  scheduler.schedule('review-30');
  setNotificationScheduler(scheduler);
  // A previous export left its file in the export directory (`local-data-export`, D6).
  exportSink = createFakeExportSink();
  await exportSink.share({ fileName: 'antifragileai-export-2026-11-20.json', contents: SEEDED_SECRET, mimeType: 'application/json', dialogTitle: 'x' });
  setExportSink(exportSink);
});

afterEach(async () => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  setExportSink(expoExportSink);
  await getDatabase().close();
  resetDatabaseForTests();
  await i18n.changeLanguage('es');
});

const appKeys = async () => (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(APP_STORAGE_PREFIX));

const extractWith = (fetchFn: ReturnType<typeof createFakeProxyFetch>['fetchFn']) =>
  createExtractDilemma({
    getEndpoint: () => 'https://proxy.example.test/v1/extract',
    getIssuanceEndpoint: () => TOKEN_ENDPOINT,
    fetchFn,
  })({ language: 'es', text: SEEDED_SECRET });

describe('deleteAllData', () => {
  it('proxy-abuse-hardening (scenario 11): a token issued during the deletion is not written back and the Dilemma is not sent', async () => {
    await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
    let release = () => {};
    const { fetchFn, token, content } = createFakeProxyFetch(
      async () => reply(500, ''),
      (n) => new Promise((resolve) => (release = () => resolve(reply(200, { token: fakeToken(n) })))),
    );
    const extraction = extractWith(fetchFn);
    await new Promise((resolve) => setImmediate(resolve));
    expect(token).toHaveBeenCalledTimes(1);

    await deleteAllData();
    release();

    await expect(extraction).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(await appKeys()).toEqual([]);
    expect(content).not.toHaveBeenCalled();
  });

  it.each([
    ['arrives before the storage step', false],
    ['arrives after an earlier step has failed', true],
  ])('proxy-abuse-hardening (scenario 11): a token that %s is not stored and the Dilemma is not sent', async (_case, stepFails) => {
    await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
    let release = () => {};
    const { fetchFn, token, content } = createFakeProxyFetch(
      async () => reply(500, ''),
      (n) => new Promise((resolve) => (release = () => resolve(reply(200, { token: fakeToken(n) })))),
    );
    const extraction = extractWith(fetchFn);
    await new Promise((resolve) => setImmediate(resolve));
    expect(token).toHaveBeenCalledTimes(1);

    // Already a mock (`jest.setup.ts`): only its calls are cleared, a restored spy would break it.
    const stored = jest.mocked(AsyncStorage.setItem);
    stored.mockClear();
    spies.push(
      jest.spyOn(exportSink, 'clear').mockImplementationOnce(async () => {
        if (stepFails) throw new Error('boom');
        release();
        // The answer is handled completely before the deletion reaches the storage step.
        await extraction;
      }),
    );

    if (stepFails) {
      await expect(deleteAllData()).rejects.toMatchObject({ code: 'delete_failed', step: 'exports' });
      release();
    } else {
      await deleteAllData();
    }

    await expect(extraction).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(stored).not.toHaveBeenCalledWith(INSTALLATION_TOKEN_KEY, expect.anything());
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
    expect(content).not.toHaveBeenCalled();
  });

  it('proxy-abuse-hardening (scenario 11): a request started during the deletion does not store its token or send the Dilemma after it', async () => {
    let release = () => {};
    const { fetchFn, token, content } = createFakeProxyFetch(
      async () => reply(500, ''),
      (n) => new Promise((resolve) => (release = () => resolve(reply(200, { token: fakeToken(n) })))),
    );
    let extraction: ReturnType<typeof extractWith> | undefined;
    spies.push(
      jest.spyOn(exportSink, 'clear').mockImplementationOnce(async () => {
        await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
        extraction = extractWith(fetchFn);
        await new Promise((resolve) => setImmediate(resolve));
      }),
    );

    await deleteAllData();
    expect(token).toHaveBeenCalledTimes(1);
    release();

    await expect(extraction).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(await appKeys()).toEqual([]);
    expect(content).not.toHaveBeenCalled();
  });

  it('scenario 1: empty migrated database, no notifications or antifragile.* keys, system language and disclaimer not accepted', async () => {
    expect(await nonEmptyTables(getDatabase())).toEqual(
      expect.arrayContaining([
        'assumption',
        'assumption_change',
        'blind_review',
        'checkin',
        'decision',
        'dilemma',
        'evaluation_explanation',
        'llm_crisis_flag',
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
    // Scenario 7 of `llm-explanations`: the explanations cache exists and is empty.
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM evaluation_explanation')).toEqual({ n: 0 });
    expect(await db.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
    expect(jest.mocked(deleteExpoSqliteDatabase)).toHaveBeenCalledWith('antifragile.db');
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
    // beta-anonymous-events (scenario 6): deleting revokes; the next event is `no_consent` with no network.
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
    const fetchFn = jest.fn();
    await expect(
      createRecordBetaEvent({ getEndpoint: () => 'https://events.test/beta', fetchFn })({ name: 'dilema_evaluado' }),
    ).resolves.toEqual({ ok: false, code: 'no_consent' });
    expect(fetchFn).not.toHaveBeenCalled();
    // The next request asks for a new token (no in-memory cache).
    const proxy = createFakeProxyFetch(async () => reply(500, ''));
    await extractWith(proxy.fetchFn);
    expect(proxy.bearer(0)).toBe(fakeToken(1));
    await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
    expect(await AsyncStorage.getItem(THIRD_PARTY_KEY)).toBe('keep');
    // System language (es-ES in Jest) and disclaimer not accepted, in memory and in storage.
    expect(i18n.language).toBe('es');
    expect(await restoreLanguagePreference()).toBe('system');
    expect(await restoreDisclaimerAcceptance()).toBe(false);
  });

  it('checkin-reminders (scenario 7): cancels the reminders scheduled by syncCheckinReminders and empties checkin', async () => {
    await syncCheckinReminders(getDatabase(), createFixedClock(FIXED_NOW), scheduler);
    expect(scheduler.requests().map((request) => request.id)).toEqual([expect.stringMatching(/^checkin-\d+$/)]);
    expect(scheduler.scheduled().length).toBeGreaterThan(1);

    await deleteAllData();

    expect(scheduler.scheduled()).toEqual([]);
    await expect(scheduler.listScheduledIds()).resolves.toEqual([]);
    expect(await getDatabase().getFirst('SELECT COUNT(*) AS n FROM checkin')).toEqual({ n: 0 });
  });

  it('review-reminder (scenario 8): cancels the reminders scheduled by syncReviewReminders', async () => {
    await syncReviewReminders(getDatabase(), createFixedClock(FIXED_NOW), scheduler);
    expect(scheduler.requests().map((request) => request.id)).toEqual([expect.stringMatching(/^review-\d+$/)]);
    expect(scheduler.scheduled()).toEqual(expect.arrayContaining(['checkin-14']));

    await deleteAllData();

    expect(scheduler.scheduled()).toEqual([]);
    await expect(scheduler.listScheduledIds()).resolves.toEqual([]);
    expect(await getDatabase().getFirst('SELECT COUNT(*) AS n FROM blind_review')).toEqual({ n: 0 });
  });

  it('stale-reevaluation (scenario 8): empties reevaluation and deletes the linked Dilemma (database recreated at the latest version)', async () => {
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
    expect(await fresh.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
  });

  it('persist-llm-crisis-flag (scenario 6): deletes the persisted LLM crisis flags with the database (recreated at the latest version)', async () => {
    const db = getDatabase();
    const flags = createLlmCrisisFlagRepository(db);
    const { id } = (await db.getFirst<{ id: number }>("SELECT id FROM dilemma WHERE status = 'evaluated'"))!;
    const fingerprint = crisisFingerprint(['fictitious text', 'fictitious Option']);
    await flags.flag(id, fingerprint);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM llm_crisis_flag')).toEqual({ n: 2 });

    await deleteAllData();

    const fresh = getDatabase();
    expect(await nonEmptyTables(fresh)).toEqual([]);
    expect(await fresh.getFirst('SELECT COUNT(*) AS n FROM llm_crisis_flag')).toEqual({ n: 0 });
    await expect(createLlmCrisisFlagRepository(fresh).isFlagged(id, fingerprint)).resolves.toBe(false);
    expect(LATEST_VERSION).toBe(12);
    expect(await fresh.getFirst('PRAGMA user_version')).toEqual({ user_version: 12 });
  });

  it('review-process-reflection: deletes the Process Reflections with the database (recreated at the latest version)', async () => {
    const db = getDatabase();
    const clock = createFixedClock(FIXED_NOW);
    const repos = repositories(db, clock);
    const { decision } = await committedDecision(repos);
    await repos.reviews.create({ decisionId: decision.id, scheduledFor: 0 });
    await db.run(
      `UPDATE blind_review SET recorded_at = 1, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]',
         actual_loss = 'none', unexpected_gain = 0 WHERE decision_id = ?`,
      [decision.id],
    );
    await db.run("UPDATE decision SET status = 'reviewed' WHERE id = ?", [decision.id]);
    await repos.reviews.markRevealed(decision.id, 2);
    await expect(
      repos.reflections.insert(decision.id, { alternatives: SEEDED_SECRET, attribution: 'mixed', nextTime: SEEDED_SECRET }, 3),
    ).resolves.toBe(true);
    expect(await nonEmptyTables(db)).toEqual(expect.arrayContaining(['process_reflection']));

    await deleteAllData();

    const fresh = getDatabase();
    expect(await nonEmptyTables(fresh)).toEqual([]);
    expect(await fresh.getFirst('SELECT COUNT(*) AS n FROM process_reflection')).toEqual({ n: 0 });
    expect(await fresh.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
  });

  it('local-data-export (scenario 6): empties the export directory after the database and before the notifications', async () => {
    const clear = jest.spyOn(exportSink, 'clear');
    const cancelAll = jest.spyOn(scheduler, 'cancelAll');
    spies.push(clear, cancelAll);
    expect(exportSink.stored()).toHaveLength(1);

    await deleteAllData();

    expect(exportSink.stored()).toEqual([]);
    expect(clear).toHaveBeenCalledTimes(1);
    const databaseOrder = jest.mocked(deleteExpoSqliteDatabase).mock.invocationCallOrder.at(-1)!;
    expect(clear.mock.invocationCallOrder[0]).toBeGreaterThan(databaseOrder);
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(cancelAll.mock.invocationCallOrder[0]);
  });

  it('retrying on already deleted data is idempotent', async () => {
    await deleteAllData();
    await expect(deleteAllData()).resolves.toBeUndefined();
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
  });

  it('scenario 4: if the database fails, nothing else changes and the database stays usable with its data', async () => {
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error(`disk error ${SEEDED_SECRET}`));

    const error = await deleteAllData().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DeleteAllDataError);
    expect(error).toMatchObject({ code: 'delete_failed', step: 'database' });
    expect(scheduler.scheduled()).toEqual(['checkin-14', 'review-30']);
    expect(await appKeys()).toEqual(expect.arrayContaining([LANGUAGE_PREFERENCE_KEY, DISCLAIMER_ACCEPTANCE_KEY]));
    expect(await restoreDisclaimerAcceptance()).toBe(true);
    // In memory (Jest) reopening gives another database; what matters is that there is a usable connection.
    await expect(getDatabase().getFirst('SELECT 1 AS ok')).resolves.toEqual({ ok: 1 });
  });

  it.each([
    ['exports', () => jest.spyOn(exportSink, 'clear').mockRejectedValueOnce(new Error(`boom ${SEEDED_SECRET}`))],
    ['notifications', () => jest.spyOn(scheduler, 'cancelAll').mockRejectedValueOnce(new Error('boom'))],
    ['storage', () => jest.spyOn(AsyncStorage, 'multiRemove').mockRejectedValueOnce(new Error('boom'))],
  ] as const)('scenario 5: if %s fails, the acceptance remains and retrying completes the deletion', async (step, breakStep) => {
    spies.push(breakStep());

    await expect(deleteAllData()).rejects.toMatchObject({ code: 'delete_failed', step });
    expect(await restoreDisclaimerAcceptance()).toBe(true);
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).not.toBeNull();

    await deleteAllData();
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
    expect(exportSink.stored()).toEqual([]);
    expect(scheduler.scheduled()).toEqual([]);
    expect(await appKeys()).toEqual([]);
    expect(await restoreDisclaimerAcceptance()).toBe(false);
  });

  it('privacy: the error and the log contain neither user content nor the original error', async () => {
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
