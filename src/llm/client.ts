/**
 * LLM extraction proxy client: the only way Dilemma content leaves the device. It only calls
 * `https://` endpoints (the text travels encrypted), validates the input before sending and
 * re-validates the response with the same validator as the proxy.
 * It never throws, logs nothing and its errors are content-free codes.
 */
import type { ExtractionResult } from './extraction/contract';
import { parseExtractionRequest, parseExtractionResult } from './extraction/validate';

export type ExtractionClientErrorCode =
  | 'invalid_input'
  | 'insecure_endpoint'
  | 'network'
  | 'timeout'
  | 'rate_limited'
  | 'unauthorized'
  | 'server_error'
  | 'invalid_response';

export type ExtractionClientResult =
  | { ok: true; result: ExtractionResult }
  | { ok: false; code: ExtractionClientErrorCode };

/** Subset of `fetch` used by the client (injected; in tests, a double). */
export type ClientFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; text(): Promise<string> }>;

/** Platform (React Native) `fetch` shaped as `ClientFetch`: the app's only `fetch(`. */
export const platformFetch: ClientFetch = (url, init) => fetch(url, init);

export interface ExtractionClientOptions {
  endpoint: string;
  installationToken: string;
  fetchFn: ClientFetch;
  /** Defaults to 35 s (slightly more than the proxy's timeout towards the LLM). */
  timeoutMs?: number;
}

export const DEFAULT_CLIENT_TIMEOUT_MS = 35_000;

const TIMEOUT = Symbol('timeout');

const statusCode = (status: number): ExtractionClientErrorCode => {
  if (status === 429) return 'rate_limited';
  if (status === 401) return 'unauthorized';
  if (status === 400 || status === 413) return 'invalid_input';
  return 'server_error';
};

export async function requestExtraction(
  input: unknown,
  { endpoint, installationToken, fetchFn, timeoutMs = DEFAULT_CLIENT_TIMEOUT_MS }: ExtractionClientOptions,
): Promise<ExtractionClientResult> {
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return { ok: false, code: 'insecure_endpoint' };
  const request = parseExtractionRequest(input);
  if (!request.ok) return { ok: false, code: 'invalid_input' };

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(TIMEOUT);
    }, timeoutMs);
  });

  try {
    const call = (async () => {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${installationToken}` },
        body: JSON.stringify(request.value),
        signal: controller.signal,
      });
      if (response.status !== 200) return { ok: false, code: statusCode(response.status) } as const;
      let body: unknown;
      try {
        body = JSON.parse(await response.text());
      } catch {
        return { ok: false, code: 'invalid_response' } as const;
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).join() !== 'result') {
        return { ok: false, code: 'invalid_response' } as const;
      }
      const parsed = parseExtractionResult((body as { result: unknown }).result);
      return parsed.ok ? ({ ok: true, result: parsed.value } as const) : ({ ok: false, code: 'invalid_response' } as const);
    })();
    // A late rejection (after the timeout) must not go uncaught.
    call.catch(() => undefined);
    const outcome = await Promise.race([call, timeout]);
    if (outcome === TIMEOUT) return { ok: false, code: 'timeout' };
    return outcome;
  } catch {
    return { ok: false, code: controller.signal.aborted ? 'timeout' : 'network' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
