/**
 * Platform-independent handler that issues installation tokens (`/v1/token`): method -> empty body ->
 * IP limit -> 200 `{ token }`. It never calls the provider and ignores any `authorization` header, so
 * it works without a configured provider and with the daily cap reached.
 *
 * A token does not prove that the caller is the app (`README.md`, "What the token and the cap protect
 * against"). It is never logged: each request emits one content-free `ProxyLogEvent` (`event: 'token'`).
 */
import type { ProxyRequest, ProxyResponse } from './handler';
import { consoleLogger, type ProxyErrorCode, type ProxyLogger } from './logger';
import type { RateLimiter } from './rateLimiter';

export interface TokenHandlerDeps {
  readonly issueToken: () => string;
  readonly ipLimiter: RateLimiter;
  /** Current epoch ms (the proxy does not read the clock directly). */
  readonly now: () => number;
  readonly logger?: ProxyLogger;
}

const BASE_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } as const;

export function createTokenHandler(deps: TokenHandlerDeps): (req: ProxyRequest) => Promise<ProxyResponse> {
  const logger = deps.logger ?? consoleLogger;

  const failure = (
    status: number,
    error: ProxyErrorCode,
    headers: Readonly<Record<string, string>> = {},
  ): ProxyResponse => ({ status, headers: { ...BASE_HEADERS, ...headers }, body: JSON.stringify({ error }) });

  const respond = (req: ProxyRequest): ProxyResponse => {
    if (req.method.toUpperCase() !== 'POST') return failure(405, 'method_not_allowed', { allow: 'POST' });
    if (req.body !== '') return failure(413, 'payload_too_large');
    const decision = deps.ipLimiter.hit(`i:${req.clientIp ?? 'unknown'}`);
    if (!decision.allowed) return failure(429, 'rate_limited', { 'retry-after': String(decision.retryAfterSeconds) });
    return { status: 200, headers: { ...BASE_HEADERS }, body: JSON.stringify({ token: deps.issueToken() }) };
  };

  return async function handleToken(req) {
    const startedAt = deps.now();
    let response: ProxyResponse;
    try {
      response = respond(req);
    } catch {
      // The limiter store or the issuer failed.
      response = failure(500, 'config_error');
    }
    const errorCode = response.status === 200 ? undefined : (JSON.parse(response.body).error as ProxyErrorCode);
    try {
      logger.log({
        event: 'token',
        status: response.status,
        ...(errorCode ? { errorCode } : {}),
        latencyMs: Math.max(0, deps.now() - startedAt),
      });
    } catch {
      // A logger failure neither changes the response nor exposes content.
    }
    return response;
  };
}
