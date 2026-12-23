/**
 * Shared HTTPS exchange with the LLM proxy (`llm-client-consolidation`), used by `client.ts`
 * (extraction) and `explanationClient.ts` (explanations). It only calls `https://` endpoints,
 * validates the input before sending and re-validates the response with the caller's parsers.
 * It never throws, logs nothing and its errors are content-free codes.
 *
 * Internal: it can send any content, so only those two clients may import it (guarded by
 * `llm-boundaries.test.ts`) and `index.ts` does not re-export it.
 */
import { isSecureEndpoint } from './config';

export type ProxyClientErrorCode =
  | 'invalid_input'
  | 'insecure_endpoint'
  | 'network'
  | 'timeout'
  | 'rate_limited'
  | 'daily_cap_reached'
  | 'unauthorized'
  | 'server_error'
  | 'invalid_response';

export type ProxyClientResult<T, Code extends string = ProxyClientErrorCode> =
  | { ok: true; result: T }
  | { ok: false; code: Code };

/** Subset of `fetch` used by the clients (injected; in tests, a double). */
export type ClientFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; text(): Promise<string> }>;

export interface ProxyClientOptions {
  endpoint: string;
  installationToken: string;
  fetchFn: ClientFetch;
  timeoutMs: number;
}

/** What differs between endpoints: the request and result validators. */
export interface ProxyExchange<Req, Res> {
  parseRequest: (input: unknown) => { ok: true; value: Req } | { ok: false };
  parseResult: (result: unknown, request: Req) => { ok: true; value: Res } | { ok: false };
  /**
   * Extraction only (`crisis-second-detector`): a 200 whose body is exactly `{"crisisSignal":true}` is
   * `crisis_signal`. Without it, that body is `invalid_response`.
   */
  acceptsCrisisSignal?: boolean;
}

export type ProxyCrisisCode = 'crisis_signal';

const TIMEOUT = Symbol('timeout');

/** Whether a 429 is the proxy's global daily cap; anything else is the caller's own rate limit. */
async function isDailyCap(response: { text(): Promise<string> }): Promise<boolean> {
  try {
    return JSON.stringify(JSON.parse(await response.text())) === '{"error":"daily_cap_reached"}';
  } catch {
    return false;
  }
}

const isCrisisSignal = (body: unknown): boolean => JSON.stringify(body) === '{"crisisSignal":true}';

const statusCode = (status: number): ProxyClientErrorCode => {
  if (status === 401) return 'unauthorized';
  if (status === 400 || status === 413) return 'invalid_input';
  return 'server_error';
};

export function requestFromProxy<Req, Res>(
  input: unknown,
  exchange: ProxyExchange<Req, Res> & { acceptsCrisisSignal: true },
  options: ProxyClientOptions,
): Promise<ProxyClientResult<Res, ProxyClientErrorCode | ProxyCrisisCode>>;
export function requestFromProxy<Req, Res>(
  input: unknown,
  exchange: ProxyExchange<Req, Res> & { acceptsCrisisSignal?: false },
  options: ProxyClientOptions,
): Promise<ProxyClientResult<Res>>;
export async function requestFromProxy<Req, Res>(
  input: unknown,
  { parseRequest, parseResult, acceptsCrisisSignal = false }: ProxyExchange<Req, Res>,
  { endpoint, installationToken, fetchFn, timeoutMs }: ProxyClientOptions,
): Promise<ProxyClientResult<Res, ProxyClientErrorCode | ProxyCrisisCode>> {
  if (!isSecureEndpoint(endpoint)) return { ok: false, code: 'insecure_endpoint' };
  const request = parseRequest(input);
  if (!request.ok) return { ok: false, code: 'invalid_input' };

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let limited = false;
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
      if (response.status === 429) {
        limited = true;
        return { ok: false, code: (await isDailyCap(response)) ? 'daily_cap_reached' : 'rate_limited' } as const;
      }
      if (response.status !== 200) return { ok: false, code: statusCode(response.status) } as const;
      let body: unknown;
      try {
        body = JSON.parse(await response.text());
      } catch {
        return { ok: false, code: 'invalid_response' } as const;
      }
      if (acceptsCrisisSignal && isCrisisSignal(body)) return { ok: false, code: 'crisis_signal' } as const;
      if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).join() !== 'result') {
        return { ok: false, code: 'invalid_response' } as const;
      }
      const parsed = parseResult((body as { result: unknown }).result, request.value);
      return parsed.ok ? ({ ok: true, result: parsed.value } as const) : ({ ok: false, code: 'invalid_response' } as const);
    })();
    // A late rejection (after the timeout) must not go uncaught.
    call.catch(() => undefined);
    const outcome = await Promise.race([call, timeout]);
    // A 429 whose body never ends still means that the LLM did not run.
    if (outcome === TIMEOUT) return { ok: false, code: limited ? 'rate_limited' : 'timeout' };
    return outcome;
  } catch {
    return { ok: false, code: controller.signal.aborted ? 'timeout' : 'network' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
