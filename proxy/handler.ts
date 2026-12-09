/**
 * Handler del proxy de extracción LLM, independiente de plataforma: `ProxyRequest` ->
 * `ProxyResponse`. Un adaptador serverless (fuera de alcance) traduce su petición a estos tipos y
 * pasa el entorno, `fetch` y el reloj.
 *
 * Orden: método -> token -> tamaño -> JSON/validación -> rate limit -> config -> upstream (timeout)
 * -> validación -> 200. Los errores son `{ "error": "<code>" }` sin contenido; el cuerpo del
 * upstream nunca se reenvía ni se registra. Cada petición emite exactamente un `ProxyLogEvent`.
 * No persiste nada (sin disco ni caché de contenido).
 */
import { EXTRACTION_LIMITS, INSTALLATION_TOKEN_PATTERN, type ExtractionResult } from '../src/llm/extraction/contract';
import { parseExtractionRequest, parseExtractionResult } from '../src/llm/extraction/validate';

import { ANTHROPIC_MESSAGES_URL, buildAnthropicBody, buildAnthropicHeaders, readToolUse, type ProxyFetch } from './anthropic';
import { DEFAULT_UPSTREAM_TIMEOUT_MS, readProxyConfig, type ProxyEnv } from './config';
import { consoleLogger, type ProxyErrorCode, type ProxyLogger } from './logger';
import {
  createFixedWindowRateLimiter,
  DEFAULT_IP_LIMIT,
  DEFAULT_TOKEN_LIMIT,
  HOUR_MS,
  type RateLimiter,
} from './rateLimiter';

export interface ProxyRequest {
  readonly method: string;
  /** Cabeceras; los nombres se comparan sin distinguir mayúsculas. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  /** Cuerpo en bruto. */
  readonly body: string;
  /** IP del cliente si el adaptador la conoce (solo para el rate limiting en memoria). */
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
  /** Epoch ms actual (el proxy no lee el reloj directamente). */
  readonly now: () => number;
  readonly logger?: ProxyLogger;
  readonly tokenLimiter?: RateLimiter;
  readonly ipLimiter?: RateLimiter;
  readonly timeoutMs?: number;
}

/** Token anónimo de instalación (definido en el contrato compartido). */
export { INSTALLATION_TOKEN_PATTERN };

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

const UPSTREAM_TIMEOUT = Symbol('upstream_timeout');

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

export function createExtractionHandler(deps: ExtractionHandlerDeps): (req: ProxyRequest) => Promise<ProxyResponse> {
  const logger = deps.logger ?? consoleLogger;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const tokenLimiter =
    deps.tokenLimiter ?? createFixedWindowRateLimiter({ limit: DEFAULT_TOKEN_LIMIT, windowMs: HOUR_MS, now: deps.now });
  const ipLimiter =
    deps.ipLimiter ?? createFixedWindowRateLimiter({ limit: DEFAULT_IP_LIMIT, windowMs: HOUR_MS, now: deps.now });

  async function callUpstream(apiKey: string, body: Record<string, unknown>) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<typeof UPSTREAM_TIMEOUT>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(UPSTREAM_TIMEOUT);
      }, timeoutMs);
    });
    const call = (async () => {
      const response = await deps.fetchFn(ANTHROPIC_MESSAGES_URL, {
        method: 'POST',
        headers: buildAnthropicHeaders(apiKey),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      // El cuerpo de un error del upstream nunca se lee, reenvía ni registra.
      if (response.status < 200 || response.status >= 300) throw new HandlerError('upstream_error');
      return response.text();
    })();
    call.catch(() => undefined);
    try {
      const outcome = await Promise.race([call, timeout]);
      if (outcome === UPSTREAM_TIMEOUT) throw new HandlerError('upstream_timeout');
      return outcome;
    } catch (error) {
      if (error instanceof HandlerError) throw error;
      throw new HandlerError(controller.signal.aborted ? 'upstream_timeout' : 'upstream_error');
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  return async function handleExtraction(req: ProxyRequest): Promise<ProxyResponse> {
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

      if (config.apiKey === undefined) throw new HandlerError('config_error');
      const text = await callUpstream(config.apiKey, buildAnthropicBody(config.model, request.value));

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
        });
      } catch {
        // Un fallo del logger no cambia la respuesta ni expone contenido.
      }
    }
  };
}
