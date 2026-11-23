import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Clave de la aceptación del aviso en AsyncStorage. Valor JSON `{"version": n, "acceptedAt": ms}`.
 * Debe borrarla `delete-all-data` (con ello se vuelve a pedir la aceptación).
 */
export const DISCLAIMER_ACCEPTANCE_KEY = 'antifragile.disclaimerAcceptance';

/**
 * Versión vigente del texto del aviso (`disclaimer.*` en los catálogos). Un cambio material del
 * texto MUST subir este número (re-pide la aceptación) y actualizar la huella de
 * `__tests__/disclaimer-copy.test.ts`.
 */
export const DISCLAIMER_VERSION = 1;

/** Lo que se escribe al aceptar. */
export type DisclaimerAcceptance = { version: number; acceptedAt: number };

/**
 * Lo que se lee: solo `version` decide si la aceptación vale; `acceptedAt` es trazabilidad y,
 * si falta o no es un número, se lee como `null`.
 */
export type StoredDisclaimerAcceptance = { version: number; acceptedAt: number | null };

/**
 * Parsea el valor guardado. Ausente, JSON inválido, no objeto o `version` no entera -> `null`. Pura.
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

/** La aceptación cubre la versión vigente del texto. */
export function isAcceptanceCurrent(acceptance: StoredDisclaimerAcceptance | null): boolean {
  return acceptance != null && acceptance.version >= DISCLAIMER_VERSION;
}

/** Lee la aceptación guardada. Cualquier error -> `null` (se muestra el aviso). Nunca lanza. */
export async function loadDisclaimerAcceptance(): Promise<StoredDisclaimerAcceptance | null> {
  try {
    return parseDisclaimerAcceptance(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY));
  } catch {
    return null;
  }
}

/** Guarda la aceptación de la versión vigente. Devuelve `false` si falla, sin lanzar. */
export async function saveDisclaimerAcceptance(acceptedAt: number): Promise<boolean> {
  try {
    const value: DisclaimerAcceptance = { version: DISCLAIMER_VERSION, acceptedAt };
    await AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
