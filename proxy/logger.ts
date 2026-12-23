/**
 * Proxy logger. It only accepts `ProxyLogEvent` (no free-text fields) and the default logger
 * serializes only its allowed keys. The only file in `proxy/` that uses `console`.
 * The request body, the token, the IP and the model response are never logged.
 */
export type ProxyErrorCode =
  | 'method_not_allowed'
  | 'unauthorized'
  | 'payload_too_large'
  | 'invalid_request'
  | 'rate_limited'
  | 'daily_cap_reached'
  | 'config_error'
  | 'upstream_error'
  | 'invalid_upstream_response'
  | 'upstream_timeout';

export interface ProxyLogEvent {
  /** `extraction` (`handler.ts`), `explanation` (`explanationHandler.ts`) or `token` (`tokenHandler.ts`). */
  readonly event: 'extraction' | 'explanation' | 'token';
  readonly status: number;
  readonly errorCode?: ProxyErrorCode;
  readonly latencyMs: number;
  /** Absent in `token` events, which use no model. */
  readonly model?: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  /** HTTP status of a non-2xx provider response (e.g. 401 expired key, 429 quota). Never sent to the client. */
  readonly upstreamStatus?: number;
  /**
   * `extraction` events with a configured crisis check: whether the detector **answered**, never what
   * it answered (`crisisCheck.ts`). Do not add a more explicit field.
   */
  readonly crisisCheck?: 'ok' | 'failed';
}

export interface ProxyLogger {
  log(event: ProxyLogEvent): void;
}

export const PROXY_LOG_EVENT_KEYS = [
  'event',
  'status',
  'errorCode',
  'latencyMs',
  'model',
  'inputTokens',
  'outputTokens',
  'upstreamStatus',
  'crisisCheck',
] as const;

/** Copies only the allowed keys (defense against casts that add fields). */
export function sanitizeLogEvent(event: ProxyLogEvent): ProxyLogEvent {
  const source = event as unknown as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const key of PROXY_LOG_EVENT_KEYS) {
    if (source[key] !== undefined) clean[key] = source[key];
  }
  return clean as unknown as ProxyLogEvent;
}

export const consoleLogger: ProxyLogger = {
  log(event) {
    console.log(JSON.stringify(sanitizeLogEvent(event)));
  },
};
