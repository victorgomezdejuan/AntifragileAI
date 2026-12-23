/**
 * Anonymous installation token: identifies the installation to the proxy only for rate limiting. The
 * proxy issues and signs it (`proxy-abuse-hardening`); the app never generates one. It is not user
 * content, so it lives in AsyncStorage with the `antifragile.` prefix (`deleteAllData` erases it). It
 * is requested lazily and read every time (no in-memory cache).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getStorageGeneration } from '@/lib/storageGeneration';

import { ISSUED_TOKEN_PATTERN } from './extraction/contract';
import { requestInstallationToken, type TokenClientOptions, type TokenErrorCode, type TokenResult } from './tokenClient';

export const INSTALLATION_TOKEN_KEY = 'antifragile.installationToken';

const UNAVAILABLE = { ok: false, code: 'token_unavailable' } as const;

/** Issuance in flight, shared by extraction and explanations. */
let pending: { generation: number; result: Promise<TokenResult> } | null = null;

async function issueAndStore(source: TokenClientOptions, generation: number): Promise<TokenResult> {
  const issued = await requestInstallationToken(source);
  if (!issued.ok) return issued;
  // "Delete all my data" ran while waiting: the token is not written back.
  if (getStorageGeneration() !== generation) return UNAVAILABLE;
  try {
    await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, issued.token);
  } catch {
    return UNAVAILABLE;
  }
  return issued;
}

/**
 * The stored token or, if there is none, it has another shape (a UUID from an older build) or it is
 * the one the proxy has just `rejected`, a newly issued one. The expiry is not checked here: the
 * device clock is not reliable, and the proxy answers 401.
 */
async function obtainToken(
  source: TokenClientOptions,
  generation: number,
  rejected: string | null,
): Promise<TokenResult> {
  let stored: string | null;
  try {
    stored = await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
  } catch {
    return UNAVAILABLE;
  }
  let result: TokenResult;
  if (stored !== null && stored !== rejected && ISSUED_TOKEN_PATTERN.test(stored)) {
    result = { ok: true, token: stored };
  } else {
    if (pending?.generation !== generation) {
      const issuance = { generation, result: issueAndStore(source, generation) };
      pending = issuance;
      void issuance.result.finally(() => {
        if (pending === issuance) pending = null;
      });
    }
    result = await pending!.result;
  }
  // The data was deleted meanwhile: the caller must not send the Dilemma.
  return getStorageGeneration() === generation ? result : UNAVAILABLE;
}

/**
 * Runs `call` with the installation token. On `unauthorized` it renews the token and retries **once**:
 * the proxy answers 401 before calling the provider, so "one LLM call per confirmation" still holds.
 * Without a token `call` does not run. Never throws unless `call` does.
 */
export async function withInstallationToken<T extends { ok: true } | { ok: false; code: string }>(
  source: TokenClientOptions,
  call: (installationToken: string) => Promise<T>,
): Promise<T | { ok: false; code: TokenErrorCode }> {
  const generation = getStorageGeneration();
  const current = await obtainToken(source, generation, null);
  if (!current.ok) return current;
  const outcome = await call(current.token);
  if (outcome.ok || outcome.code !== 'unauthorized') return outcome;
  const renewed = await obtainToken(source, generation, current.token);
  return renewed.ok ? call(renewed.token) : renewed;
}
