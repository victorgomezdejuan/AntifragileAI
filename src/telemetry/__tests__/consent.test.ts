// beta-anonymous-events (D3/D4, scenario 5): consent and identifier in AsyncStorage.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createFixedClock } from '@/lib/clock';

import {
  BETA_EVENTS_CONSENT_KEY,
  BETA_EVENTS_ID_KEY,
  BETA_ID_PATTERN,
  getOrCreateBetaId,
  grantBetaEventsConsent,
  loadBetaEventsConsent,
  revokeBetaEventsConsent,
} from '..';

const NOW = new Date('2026-12-15T10:00:00.000Z');

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});

describe('beta events consent', () => {
  it('missing = no consent (initial state)', async () => {
    expect(await loadBetaEventsConsent()).toBe(false);
  });

  it.each([
    ['invalid JSON', '{no-json'],
    ['granted false', JSON.stringify({ version: 1, granted: false, decidedAt: 1 })],
    ['unknown version', JSON.stringify({ version: 2, granted: true, decidedAt: 1 })],
    ['no decidedAt', JSON.stringify({ version: 1, granted: true })],
    ['plain text', 'true'],
    ['array', '[]'],
  ])('%s = no consent', async (_label, raw) => {
    await AsyncStorage.setItem(BETA_EVENTS_CONSENT_KEY, raw);
    expect(await loadBetaEventsConsent()).toBe(false);
  });

  it('failed read = no consent (never throws)', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('boom'));
    await expect(loadBetaEventsConsent()).resolves.toBe(false);
  });

  it('granting stores decidedAt from the Clock and creates a UUID v4; revoking deletes both keys', async () => {
    await grantBetaEventsConsent(createFixedClock(NOW));
    expect(JSON.parse((await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)) ?? 'null')).toEqual({
      version: 1,
      granted: true,
      decidedAt: NOW.getTime(),
    });
    const id = await AsyncStorage.getItem(BETA_EVENTS_ID_KEY);
    expect(id).toMatch(BETA_ID_PATTERN);
    expect(await loadBetaEventsConsent()).toBe(true);

    await revokeBetaEventsConsent();
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
    expect(await loadBetaEventsConsent()).toBe(false);

    // Re-enabling = new identifier.
    await grantBetaEventsConsent(createFixedClock(NOW));
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).not.toBe(id);
  });

  it('if storing fails, throws and leaves no orphan identifier', async () => {
    // `setItem` is already a jest.fn from the official mock: it is wrapped and its implementation restored.
    const setItem = jest.mocked(AsyncStorage.setItem);
    const original = setItem.getMockImplementation();
    setItem.mockImplementation(async (key, value) => {
      if (key === BETA_EVENTS_CONSENT_KEY) throw new Error('boom');
      return original?.(key, value);
    });
    try {
      await expect(grantBetaEventsConsent(createFixedClock(NOW))).rejects.toThrow();
    } finally {
      if (original) setItem.mockImplementation(original);
    }
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
    expect(await loadBetaEventsConsent()).toBe(false);
  });

  it('the keys carry the antifragile. prefix and the id is not the LLM token', () => {
    expect(BETA_EVENTS_CONSENT_KEY).toBe('antifragile.betaEventsConsent');
    expect(BETA_EVENTS_ID_KEY).toBe('antifragile.betaEventsId');
  });

  it('getOrCreateBetaId regenerates an invalid stored id and rejects an invalid generator', async () => {
    await AsyncStorage.setItem(BETA_EVENTS_ID_KEY, 'no-uuid');
    const id = await getOrCreateBetaId();
    expect(id).toMatch(BETA_ID_PATTERN);
    expect(await getOrCreateBetaId()).toBe(id);
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    await expect(getOrCreateBetaId(() => 'mal')).rejects.toThrow('invalid_beta_id');
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });
});
