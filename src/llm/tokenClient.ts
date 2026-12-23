/**
 * Requests an installation token from the proxy (`POST /v1/token`, `proxy-abuse-hardening`). It
 * receives no Dilemma data and sends an empty body. Never throws or logs. Its codes all guarantee that
 * the LLM did not run (`NO_CALL_ERROR_CODES`), so a timeout is `network`, never `timeout`.
 */
import type { ClientFetch } from './client';
import { isSecureEndpoint } from './config';
import { ISSUED_TOKEN_PATTERN } from './extraction/contract';

export type TokenErrorCode = 'network' | 'rate_limited' | 'token_unavailable';

export type TokenResult = { ok: true; token: string } | { ok: false; code: TokenErrorCode };

export interface TokenClientOptions {
  endpoint: string;
  fetchFn: ClientFetch;
}

export const TOKEN_TIMEOUT_MS = 10_000;

function readToken(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body !== 'object' || body === null || Object.keys(body).join() !== 'token') return null;
    const { token } = body as { token: unknown };
    return typeof token === 'string' && ISSUED_TOKEN_PATTERN.test(token) ? token : null;
  } catch {
    return null;
  }
}

export async function requestInstallationToken({ endpoint, fetchFn }: TokenClientOptions): Promise<TokenResult> {
  if (!isSecureEndpoint(endpoint)) return { ok: false, code: 'token_unavailable' };

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<TokenResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, code: 'network' });
    }, TOKEN_TIMEOUT_MS);
  });
  const call = async (): Promise<TokenResult> => {
    try {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '',
        signal: controller.signal,
      });
      if (response.status === 429) return { ok: false, code: 'rate_limited' };
      if (response.status !== 200) return { ok: false, code: 'token_unavailable' };
      const token = readToken(await response.text());
      return token === null ? { ok: false, code: 'token_unavailable' } : { ok: true, token };
    } catch {
      return { ok: false, code: 'network' };
    }
  };

  try {
    return await Promise.race([call(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
