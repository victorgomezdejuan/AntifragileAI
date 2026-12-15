// beta-anonymous-events (D3/D4, escenario 5): consentimiento e identificador en AsyncStorage.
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

describe('consentimiento de eventos de la beta', () => {
  it('ausente = sin consentimiento (estado inicial)', async () => {
    expect(await loadBetaEventsConsent()).toBe(false);
  });

  it.each([
    ['JSON inválido', '{no-json'],
    ['granted false', JSON.stringify({ version: 1, granted: false, decidedAt: 1 })],
    ['versión desconocida', JSON.stringify({ version: 2, granted: true, decidedAt: 1 })],
    ['sin decidedAt', JSON.stringify({ version: 1, granted: true })],
    ['texto plano', 'true'],
    ['array', '[]'],
  ])('%s = sin consentimiento', async (_label, raw) => {
    await AsyncStorage.setItem(BETA_EVENTS_CONSENT_KEY, raw);
    expect(await loadBetaEventsConsent()).toBe(false);
  });

  it('lectura fallida = sin consentimiento (nunca lanza)', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('boom'));
    await expect(loadBetaEventsConsent()).resolves.toBe(false);
  });

  it('conceder guarda decidedAt del Reloj y crea un UUID v4; revocar borra ambas claves', async () => {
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

    // Re-activar = identificador nuevo.
    await grantBetaEventsConsent(createFixedClock(NOW));
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).not.toBe(id);
  });

  it('si el guardado falla, lanza y no deja identificador huérfano', async () => {
    // `setItem` ya es un jest.fn del mock oficial: se envuelve y se restaura su implementación.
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

  it('las claves llevan el prefijo antifragile. y el id no es el token del LLM', () => {
    expect(BETA_EVENTS_CONSENT_KEY).toBe('antifragile.betaEventsConsent');
    expect(BETA_EVENTS_ID_KEY).toBe('antifragile.betaEventsId');
  });

  it('getOrCreateBetaId regenera un id guardado inválido y rechaza un generador inválido', async () => {
    await AsyncStorage.setItem(BETA_EVENTS_ID_KEY, 'no-uuid');
    const id = await getOrCreateBetaId();
    expect(id).toMatch(BETA_ID_PATTERN);
    expect(await getOrCreateBetaId()).toBe(id);
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    await expect(getOrCreateBetaId(() => 'mal')).rejects.toThrow('invalid_beta_id');
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });
});
