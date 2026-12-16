/**
 * Consent for the beta anonymous events and random identifier (`beta-anonymous-events`, D3/D4).
 * Both in AsyncStorage with the `antifragile.` prefix (`deleteAllData` erases them). No in-memory
 * cache: every event re-reads storage. Missing, invalid or failed read = no consent (it is never
 * assumed). The identifier is distinct from the LLM proxy token so that events cannot be linked to
 * extraction requests.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import type { Clock } from '@/lib/clock';

import { isBetaId } from './events';

export const BETA_EVENTS_CONSENT_KEY = 'antifragile.betaEventsConsent';
export const BETA_EVENTS_ID_KEY = 'antifragile.betaEventsId';

const CONSENT_VERSION = 1;

/** Default generator: cryptographic UUID v4. */
export const randomBetaId = (): string => Crypto.randomUUID();

const isValidConsent = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.version === CONSENT_VERSION &&
    record.granted === true &&
    typeof record.decidedAt === 'number' &&
    Number.isFinite(record.decidedAt)
  );
};

/** `true` only with a valid stored consent. Never throws. */
export async function loadBetaEventsConsent(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY);
    if (raw === null) return false;
    return isValidConsent(JSON.parse(raw));
  } catch {
    return false;
  }
}

/**
 * Returns the stored identifier or generates, stores and returns a new one (also if the stored one
 * is invalid). Throws if AsyncStorage fails or the generator produces an invalid value.
 */
export async function getOrCreateBetaId(generate: () => string = randomBetaId): Promise<string> {
  const stored = await AsyncStorage.getItem(BETA_EVENTS_ID_KEY);
  if (isBetaId(stored)) return stored;
  const id = generate();
  if (!isBetaId(id)) throw new Error('invalid_beta_id');
  await AsyncStorage.setItem(BETA_EVENTS_ID_KEY, id);
  return id;
}

/** Stores the consent (`decidedAt` from the Clock) and creates a new identifier. Throws on failure. */
export async function grantBetaEventsConsent(clock: Clock, generate: () => string = randomBetaId): Promise<void> {
  try {
    // Re-enabling = new identifier (D3).
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    await getOrCreateBetaId(generate);
    await AsyncStorage.setItem(
      BETA_EVENTS_CONSENT_KEY,
      JSON.stringify({ version: CONSENT_VERSION, granted: true, decidedAt: clock.now().getTime() }),
    );
  } catch (error) {
    // No half-done consent: no orphan identifier is left if it can be deleted.
    await revokeBetaEventsConsent().catch(() => undefined);
    throw error;
  }
}

/** Revokes: deletes consent and identifier. Throws on failure. */
export async function revokeBetaEventsConsent(): Promise<void> {
  await AsyncStorage.multiRemove([BETA_EVENTS_CONSENT_KEY, BETA_EVENTS_ID_KEY]);
}
