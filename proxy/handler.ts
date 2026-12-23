/**
 * Platform-independent LLM extraction proxy handler: `ProxyRequest` -> `ProxyResponse`. A
 * platform adapter (`worker/`, Cloudflare Workers) translates its request into these types and passes
 * the environment, `fetch`, the clock and the shared limiters.
 *
 * Order: method -> token -> size -> JSON/validation -> rate limit -> config -> (daily cap -> crisis
 * check, if configured) -> daily cap -> upstream (timeout) -> validation -> 200. If the crisis check
 * flags, the answer is 200 `{"crisisSignal":true}` and the LLM is not called; if it fails, the extraction
 * runs all the same and its own `crisisSignal` still counts. Errors are content-free
 * `{ "error": "<code>" }`; the upstream body is never forwarded or logged. Each request emits exactly
 * one `ProxyLogEvent`.
 * The handler persists nothing (no disk, no content cache); an injected limiter may store HMAC keys
 * (`worker/sqlRateLimiter.ts`).
 */
import { EXTRACTION_LIMITS, type ExtractionResult } from '../src/llm/extraction/contract';
import { parseExtractionRequest, parseExtractionResult } from '../src/llm/extraction/validate';

import { buildAnthropicBody, readToolUse, type ProxyFetch } from './anthropic';
import { DEFAULT_UPSTREAM_TIMEOUT_MS, readProxyConfig, type ProxyEnv } from './config';
import { checkCrisis } from './crisisCheck';
import type { DailyCap } from './dailyCap';
import { consoleLogger, type ProxyErrorCode, type ProxyLogEvent, type ProxyLogger } from './logger';
import {
  createFixedWindowRateLimiter,
  DEFAULT_IP_LIMIT,
  DEFAULT_TOKEN_LIMIT,
  HOUR_MS,
  type RateLimiter,
} from './rateLimiter';
import { callAnthropic, UpstreamFailure } from './upstream';

export interface ProxyRequest {
  readonly method: string;
  /** Headers; names are compared case-insensitively. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  /** Raw body. */
  readonly body: string;
  /** Client IP if the adapter knows it (only for rate limiting). */
  readonly clientIp?: string;
}

export interface ProxyResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface ExtractionHandlerDeps {
  readonly env: ProxyEnv;
  readonly fetchFn: ProxyFetch;
  /** Current epoch ms (the proxy does not read the clock directly). */
  readonly now: () => number;
  /** Whether this proxy issued the token and it has not expired. Required: there is no permissive default. */
  readonly verifyToken: (token: string) => boolean;
  /** Global cap on provider calls, shared by both endpoints. Required: there is no permissive default. */
  readonly dailyCap: DailyCap;
  readonly logger?: ProxyLogger;
  readonly tokenLimiter?: RateLimiter;
  readonly ipLimiter?: RateLimiter;
  readonly timeoutMs?: number;
}

const BASE_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } as const;

const ERROR_STATUS: Readonly<Record<ProxyErrorCode, number>> = {
  method_not_allowed: 405,
  unauthorized: 401,
  payload_too_large: 413,
  invalid_request: 400,
  rate_limited: 429,
  daily_cap_reached: 429,
  config_error: 500,
  upstream_error: 502,
  invalid_upstream_response: 502,
  upstream_timeout: 504,
};

class HandlerError {
  constructor(
    readonly code: ProxyErrorCode,
    readonly headers: Readonly<Record<string, string>> = {},
    readonly upstreamStatus?: number,
  ) {}
}

const header = (headers: ProxyRequest['headers'], name: string): string | undefined => {
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  return key === undefined ? undefined : headers[key];
};

/** Exact body when the crisis check flags: not a fabricated `ExtractionResult`, and no score or detector name. */
const CRISIS_BODY = JSON.stringify({ crisisSignal: true });

const byteLength = (value: string): number => new TextEncoder().encode(value).length;

const bearerToken = (headers: ProxyRequest['headers']): string | null =>
  /^Bearer (.+)$/.exec(header(headers, 'authorization') ?? '')?.[1] ?? null;

export function createExtractionHandler(deps: ExtractionHandlerDeps): (req: ProxyRequest) => Promise<ProxyResponse> {
  const logger = deps.logger ?? consoleLogger;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const tokenLimiter =
    deps.tokenLimiter ?? createFixedWindowRateLimiter({ limit: DEFAULT_TOKEN_LIMIT, windowMs: HOUR_MS, now: deps.now });
  const ipLimiter =
    deps.ipLimiter ?? createFixedWindowRateLimiter({ limit: DEFAULT_IP_LIMIT, windowMs: HOUR_MS, now: deps.now });

  /**
   * Counts one provider call. Always the last step before it, with no `await` in between: concurrent
   * requests cannot exceed the cap.
   */
  const reserveCall = (): void => {
    const budget = deps.dailyCap.reserve();
    if (!budget.allowed) {
      throw new HandlerError('daily_cap_reached', { 'retry-after': String(budget.retryAfterSeconds) });
    }
  };

  return async function handleExtraction(req: ProxyRequest): Promise<ProxyResponse> {
    const startedAt = deps.now();
    const config = readProxyConfig(deps.env);
    let status = 500;
    let errorCode: ProxyErrorCode | undefined;
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    let upstreamStatus: number | undefined;
    let crisisCheck: ProxyLogEvent['crisisCheck'];

    try {
      if (req.method.toUpperCase() !== 'POST') throw new HandlerError('method_not_allowed', { allow: 'POST' });
      const token = bearerToken(req.headers);
      if (token === null || !deps.verifyToken(token)) throw new HandlerError('unauthorized');
      if (typeof req.body !== 'string' || byteLength(req.body) > EXTRACTION_LIMITS.bodyMaxBytes) {
        throw new HandlerError('payload_too_large');
      }
      let json: unknown;
      try {
        json = JSON.parse(req.body);
      } catch {
        throw new HandlerError('invalid_request');
      }
      const request = parseExtractionRequest(json);
      if (!request.ok) throw new HandlerError('invalid_request');

      for (const [limiter, key] of [
        [tokenLimiter, `t:${token}`],
        [ipLimiter, req.clientIp ? `i:${req.clientIp}` : null],
      ] as const) {
        if (key === null) continue;
        const decision = limiter.hit(key);
        if (!decision.allowed) {
          throw new HandlerError('rate_limited', { 'retry-after': String(decision.retryAfterSeconds) });
        }
      }

      if (config.upstream === undefined) throw new HandlerError('config_error');
      if (config.crisisCheck !== undefined) {
        reserveCall();
        const outcome = await checkCrisis({
          fetchFn: deps.fetchFn,
          check: config.crisisCheck,
          request: request.value,
        });
        crisisCheck = outcome === 'failed' ? 'failed' : 'ok';
        if (outcome === 'crisis') {
          status = 200;
          return { status, headers: { ...BASE_HEADERS }, body: CRISIS_BODY };
        }
      }

      reserveCall();
      let text: string;
      try {
        text = await callAnthropic({
          fetchFn: deps.fetchFn,
          upstream: config.upstream,
          body: buildAnthropicBody(config.model, request.value),
          timeoutMs,
        });
      } catch (error) {
        if (error instanceof UpstreamFailure) throw new HandlerError(error.code, {}, error.upstreamStatus);
        throw new HandlerError('upstream_error');
      }

      let upstream: unknown;
      try {
        upstream = JSON.parse(text);
      } catch {
        throw new HandlerError('invalid_upstream_response');
      }
      const toolUse = readToolUse(upstream);
      inputTokens = toolUse?.inputTokens;
      outputTokens = toolUse?.outputTokens;
      if (toolUse === null) throw new HandlerError('invalid_upstream_response');
      const result = parseExtractionResult(toolUse.input);
      if (!result.ok) throw new HandlerError('invalid_upstream_response');

      status = 200;
      const payload: { result: ExtractionResult } = { result: result.value };
      return { status, headers: { ...BASE_HEADERS }, body: JSON.stringify(payload) };
    } catch (error) {
      const failure = error instanceof HandlerError ? error : new HandlerError('upstream_error');
      errorCode = failure.code;
      upstreamStatus = failure.upstreamStatus;
      status = ERROR_STATUS[failure.code];
      return { status, headers: { ...BASE_HEADERS, ...failure.headers }, body: JSON.stringify({ error: failure.code }) };
    } finally {
      try {
        logger.log({
          event: 'extraction',
          status,
          ...(errorCode ? { errorCode } : {}),
          latencyMs: Math.max(0, deps.now() - startedAt),
          model: config.model,
          ...(inputTokens !== undefined ? { inputTokens } : {}),
          ...(outputTokens !== undefined ? { outputTokens } : {}),
          ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
          ...(crisisCheck !== undefined ? { crisisCheck } : {}),
        });
      } catch {
        // A logger failure neither changes the response nor exposes content.
      }
    }
  };
}
