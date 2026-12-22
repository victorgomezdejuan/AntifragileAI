/**
 * Messages API call with a timeout, shared by both handlers (`handler.ts` and
 * `explanationHandler.ts`). The body of an upstream error is never read, forwarded or logged:
 * only error, timeout or success are distinguished.
 */
import { buildAnthropicHeaders, type ProxyFetch } from './anthropic';
import type { ProviderUpstream } from './config';

export type UpstreamFailureCode = 'upstream_error' | 'upstream_timeout';

/** Content-free upstream failure: a code and, for a non-2xx response, its HTTP status (only for the log). */
export class UpstreamFailure {
  constructor(
    readonly code: UpstreamFailureCode,
    readonly upstreamStatus?: number,
  ) {}
}

const UPSTREAM_TIMEOUT = Symbol('upstream_timeout');

export interface UpstreamCall {
  readonly fetchFn: ProxyFetch;
  readonly upstream: ProviderUpstream;
  readonly body: Record<string, unknown>;
  readonly timeoutMs: number;
}

/** Text of a 2xx upstream response. Throws `UpstreamFailure` in any other case. */
export async function callAnthropic({ fetchFn, upstream, body, timeoutMs }: UpstreamCall): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof UPSTREAM_TIMEOUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(UPSTREAM_TIMEOUT);
    }, timeoutMs);
  });
  const call = (async () => {
    const response = await fetchFn(upstream.messagesUrl, {
      method: 'POST',
      headers: buildAnthropicHeaders(upstream.credential),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new UpstreamFailure('upstream_error', response.status);
    }
    return response.text();
  })();
  // A late rejection (after the timeout) must not go uncaught.
  call.catch(() => undefined);
  try {
    const outcome = await Promise.race([call, timeout]);
    if (outcome === UPSTREAM_TIMEOUT) throw new UpstreamFailure('upstream_timeout');
    return outcome;
  } catch (error) {
    if (error instanceof UpstreamFailure) throw error;
    throw new UpstreamFailure(controller.signal.aborted ? 'upstream_timeout' : 'upstream_error');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
