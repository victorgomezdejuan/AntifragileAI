/**
 * Consentimiento de los eventos anónimos de la beta e identificador aleatorio (`beta-anonymous-events`,
 * D3/D4). Ambos en AsyncStorage con el prefijo `antifragile.` (los borra `deleteAllData`). Sin caché
 * en memoria: cada evento relee el almacenamiento. Ausente, inválido o lectura fallida = sin
 * consentimiento (nunca se asume). El identificador es distinto del token del proxy LLM para no
 * enlazar eventos con peticiones de extracción.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import type { Clock } from '@/lib/clock';

import { isBetaId } from './events';

export const BETA_EVENTS_CONSENT_KEY = 'antifragile.betaEventsConsent';
export const BETA_EVENTS_ID_KEY = 'antifragile.betaEventsId';

const CONSENT_VERSION = 1;

/** Generador por defecto: UUID v4 criptográfico. */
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

/** `true` solo con un consentimiento guardado válido. Nunca lanza. */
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
 * Devuelve el identificador guardado o genera, guarda y devuelve uno nuevo (también si el guardado
 * no es válido). Lanza si AsyncStorage falla o el generador produce un valor inválido.
 */
export async function getOrCreateBetaId(generate: () => string = randomBetaId): Promise<string> {
  const stored = await AsyncStorage.getItem(BETA_EVENTS_ID_KEY);
  if (isBetaId(stored)) return stored;
  const id = generate();
  if (!isBetaId(id)) throw new Error('invalid_beta_id');
  await AsyncStorage.setItem(BETA_EVENTS_ID_KEY, id);
  return id;
}

/** Guarda el consentimiento (`decidedAt` del Reloj) y crea un identificador nuevo. Lanza si falla. */
export async function grantBetaEventsConsent(clock: Clock, generate: () => string = randomBetaId): Promise<void> {
  try {
    // Re-activar = identificador nuevo (D3).
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    await getOrCreateBetaId(generate);
    await AsyncStorage.setItem(
      BETA_EVENTS_CONSENT_KEY,
      JSON.stringify({ version: CONSENT_VERSION, granted: true, decidedAt: clock.now().getTime() }),
    );
  } catch (error) {
    // Sin consentimiento a medias: no queda identificador huérfano si se puede borrar.
    await revokeBetaEventsConsent().catch(() => undefined);
    throw error;
  }
}

/** Revoca: borra consentimiento e identificador. Lanza si falla. */
export async function revokeBetaEventsConsent(): Promise<void> {
  await AsyncStorage.multiRemove([BETA_EVENTS_CONSENT_KEY, BETA_EVENTS_ID_KEY]);
}
