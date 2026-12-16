import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * AsyncStorage key for the disclaimer acceptance. JSON value `{"version": n, "acceptedAt": ms}`.
 * `delete-all-data` must remove it (so acceptance is requested again).
 */
export const DISCLAIMER_ACCEPTANCE_KEY = 'antifragile.disclaimerAcceptance';

/**
 * Current version of the disclaimer text (`disclaimer.*` in the catalogs). A material change to the
 * text MUST bump this number (re-requests acceptance) and update the fingerprint in
 * `__tests__/disclaimer-copy.test.ts`.
 */
export const DISCLAIMER_VERSION = 1;

/** What is written on acceptance. */
export type DisclaimerAcceptance = { version: number; acceptedAt: number };

/**
 * What is read: only `version` decides whether the acceptance is valid; `acceptedAt` is for traceability
 * and, if missing or not a number, is read as `null`.
 */
export type StoredDisclaimerAcceptance = { version: number; acceptedAt: number | null };

/**
 * Parses the stored value. Missing, invalid JSON, not an object or non-integer `version` -> `null`. Pure.
 */
export function parseDisclaimerAcceptance(raw: string | null): StoredDisclaimerAcceptance | null {
  if (raw == null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { version, acceptedAt } = value as Record<string, unknown>;
  if (typeof version !== 'number' || !Number.isInteger(version)) return null;
  return { version, acceptedAt: typeof acceptedAt === 'number' && Number.isFinite(acceptedAt) ? acceptedAt : null };
}

/** The acceptance covers the current version of the text. */
export function isAcceptanceCurrent(acceptance: StoredDisclaimerAcceptance | null): boolean {
  return acceptance != null && acceptance.version >= DISCLAIMER_VERSION;
}

/** Reads the stored acceptance. Any error -> `null` (the disclaimer is shown). Never throws. */
export async function loadDisclaimerAcceptance(): Promise<StoredDisclaimerAcceptance | null> {
  try {
    return parseDisclaimerAcceptance(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY));
  } catch {
    return null;
  }
}

/** Saves the acceptance of the current version. Returns `false` on failure, without throwing. */
export async function saveDisclaimerAcceptance(acceptedAt: number): Promise<boolean> {
  try {
    const value: DisclaimerAcceptance = { version: DISCLAIMER_VERSION, acceptedAt };
    await AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
