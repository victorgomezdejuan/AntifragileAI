/**
 * Anonymous installation token (D7 of `llm-facts-prefill`): identifies the installation to the
 * proxy only for rate limiting. It is neither a secret (self-generated and forgeable) nor user
 * content, so it lives in AsyncStorage with the `antifragile.` prefix (`deleteAllData` erases it).
 * It is generated lazily on the first request and read every time (no in-memory cache: after
 * deleting all data, the next request generates a new one).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { INSTALLATION_TOKEN_PATTERN } from './extraction/contract';

export const INSTALLATION_TOKEN_KEY = 'antifragile.installationToken';

/** Default generator: cryptographic UUID v4 (36 characters, matches the proxy pattern). */
export const randomInstallationToken = (): string => Crypto.randomUUID();

/**
 * Returns the stored token or generates, stores and returns a new one (also if the stored one is
 * invalid). Throws if AsyncStorage fails or the generator produces an invalid value; the caller
 * translates that into `token_unavailable`.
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
