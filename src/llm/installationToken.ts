/**
 * Token anónimo de instalación (D7 de `llm-facts-prefill`): identifica la instalación ante el proxy
 * solo para el rate limiting. No es un secreto (autogenerado y falsificable) ni contenido del
 * usuario, así que vive en AsyncStorage con el prefijo `antifragile.` (lo borra `deleteAllData`).
 * Se genera perezosamente en la primera petición y se lee cada vez (sin caché en memoria: tras
 * borrar todos los datos, la siguiente petición genera otro).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { INSTALLATION_TOKEN_PATTERN } from './extraction/contract';

export const INSTALLATION_TOKEN_KEY = 'antifragile.installationToken';

/** Generador por defecto: UUID v4 criptográfico (36 caracteres, cumple el patrón del proxy). */
export const randomInstallationToken = (): string => Crypto.randomUUID();

/**
 * Devuelve el token guardado o genera, guarda y devuelve uno nuevo (también si el guardado no es
 * válido). Lanza si AsyncStorage falla o el generador produce un valor inválido; el llamador lo
 * traduce a `token_unavailable`.
 */
export async function getOrCreateInstallationToken(
  generate: () => string = randomInstallationToken,
): Promise<string> {
  const stored = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
  if (stored !== null && INSTALLATION_TOKEN_PATTERN.test(stored)) return stored;
  const token = generate();
  if (!INSTALLATION_TOKEN_PATTERN.test(token)) throw new Error('invalid_installation_token');
  await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, token);
  return token;
}
