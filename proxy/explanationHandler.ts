/**
 * Handler del proxy de explicaciones LLM (`llm-explanations`), independiente de plataforma:
 * `ProxyRequest` -> `ProxyResponse`. Mismo orden y códigos de error que el de extracción:
 * método -> token -> tamaño -> JSON/validación -> rate limit -> config -> upstream (timeout) ->
 * validación contra los huecos pedidos -> 200 `{ result }`.
 *
 * El LLM recibe las conclusiones del Motor como datos y solo devuelve texto para huecos pedidos;
 * un `id` no pedido, una clave extra o un texto con cifras es `invalid_upstream_response` (nunca se
 * repara). Cada petición emite exactamente un `ProxyLogEvent` (`event: 'explanation'`) sin
 * contenido. No persiste nada.
 */
import { EXPLANATION_LIMITS, type ExplanationResult } from '../src/llm/explanation/contract';
import { parseExplanationRequest, parseExplanationResult } from '../src/llm/explanation/validate';

import { buildExplanationBody, readToolUse, type ProxyFetch } from './anthropic';
import { DEFAULT_UPSTREAM_TIMEOUT_MS, readProxyConfig, type ProxyEnv } from './config';
import { EXPLANATION_TOOL_NAME } from './explanationToolSchema';
import { INSTALLATION_TOKEN_PATTERN, type ProxyRequest, type ProxyResponse } from './handler';
import { consoleLogger, type ProxyErrorCode, type ProxyLogger } from './logger';
import {
  createFixedWindowRateLimiter,
  DEFAULT_IP_LIMIT,
  DEFAULT_TOKEN_LIMIT,
  HOUR_MS,
  type RateLimiter,
} from './rateLimiter';
import { callAnthropic, UpstreamFailure } from './upstream';

export interface ExplanationHandlerDeps {
  readonly env: ProxyEnv;
  readonly fetchFn: ProxyFetch;
  /** Epoch ms actual (el proxy no lee el reloj directamente). */
  readonly now: () => number;
  readonly logger?: ProxyLogger;
  /** Por defecto, limitadores propios en memoria (no compartidos con la extracción). */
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
  config_error: 500,
  upstream_error: 502,
  invalid_upstream_response: 502,
  upstream_timeout: 504,
};

class HandlerError {
  constructor(
    readonly code: ProxyErrorCode,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {}
}

const header = (headers: ProxyRequest['headers'], name: string): string | undefined => {
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  return key === undefined ? undefined : headers[key];
};

const byteLength = (value: string): number => new TextEncoder().encode(value).length;

const bearerToken = (headers: ProxyRequest['headers']): string | null => {
  const match = /^Bearer (.+)$/.exec(header(headers, 'authorization') ?? '');
  return match && INSTALLATION_TOKEN_PATTERN.test(match[1]) ? match[1] : null;
};

export function createExplanationHandler(
  deps: ExplanationHandlerDeps,
): (req: ProxyRequest) => Promise<ProxyResponse> {
  const logger = deps.logger ?? consoleLogger;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const tokenLimiter =
    deps.tokenLimiter ?? createFixedWindowRateLimiter({ limit: DEFAULT_TOKEN_LIMIT, windowMs: HOUR_MS, now: deps.now });
  const ipLimiter =
    deps.ipLimiter ?? createFixedWindowRateLimiter({ limit: DEFAULT_IP_LIMIT, windowMs: HOUR_MS, now: deps.now });

  return async function handleExplanation(req: ProxyRequest): Promise<ProxyResponse> {
    const startedAt = deps.now();
    const config = readProxyConfig(deps.env);
    let status = 500;
    let errorCode: ProxyErrorCode | undefined;
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    try {
      if (req.method.toUpperCase() !== 'POST') throw new HandlerError('method_not_allowed', { allow: 'POST' });
      const token = bearerToken(req.headers);
      if (token === null) throw new HandlerError('unauthorized');
      if (typeof req.body !== 'string' || byteLength(req.body) > EXPLANATION_LIMITS.bodyMaxBytes) {
        throw new HandlerError('payload_too_large');
      }
      let json: unknown;
      try {
        json = JSON.parse(req.body);
      } catch {
        throw new HandlerError('invalid_request');
      }
      const request = parseExplanationRequest(json);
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

      if (config.apiKey === undefined) throw new HandlerError('config_error');
      let text: string;
      try {
        text = await callAnthropic({
          fetchFn: deps.fetchFn,
          apiKey: config.apiKey,
          body: buildExplanationBody(config.explanationModel, request.value),
          timeoutMs,
        });
      } catch (error) {
        throw new HandlerError(error instanceof UpstreamFailure ? error.code : 'upstream_error');
      }

      let upstream: unknown;
      try {
        upstream = JSON.parse(text);
      } catch {
        throw new HandlerError('invalid_upstream_response');
      }
      const toolUse = readToolUse(upstream, EXPLANATION_TOOL_NAME);
      inputTokens = toolUse?.inputTokens;
      outputTokens = toolUse?.outputTokens;
      if (toolUse === null) throw new HandlerError('invalid_upstream_response');
      const result = parseExplanationResult(toolUse.input, request.value);
      if (!result.ok) throw new HandlerError('invalid_upstream_response');

      status = 200;
      const payload: { result: ExplanationResult } = { result: result.value };
      return { status, headers: { ...BASE_HEADERS }, body: JSON.stringify(payload) };
    } catch (error) {
      const failure = error instanceof HandlerError ? error : new HandlerError('upstream_error');
      errorCode = failure.code;
      status = ERROR_STATUS[failure.code];
      return { status, headers: { ...BASE_HEADERS, ...failure.headers }, body: JSON.stringify({ error: failure.code }) };
    } finally {
      try {
        logger.log({
          event: 'explanation',
          status,
          ...(errorCode ? { errorCode } : {}),
          latencyMs: Math.max(0, deps.now() - startedAt),
          model: config.explanationModel,
          ...(inputTokens !== undefined ? { inputTokens } : {}),
          ...(outputTokens !== undefined ? { outputTokens } : {}),
        });
      } catch {
        // Un fallo del logger no cambia la respuesta ni expone contenido.
      }
    }
  };
}
