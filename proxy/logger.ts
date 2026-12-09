/**
 * Logger del proxy. Solo acepta `ProxyLogEvent` (sin campos de texto libre) y el logger por defecto
 * serializa únicamente sus claves permitidas. Único fichero de `proxy/` que usa `console`.
 * Nunca se registran el cuerpo de la petición, el token, la IP ni la respuesta del modelo.
 */
export type ProxyErrorCode =
  | 'method_not_allowed'
  | 'unauthorized'
  | 'payload_too_large'
  | 'invalid_request'
  | 'rate_limited'
  | 'config_error'
  | 'upstream_error'
  | 'invalid_upstream_response'
  | 'upstream_timeout';

export interface ProxyLogEvent {
  /** `extraction` (`handler.ts`) o `explanation` (`explanationHandler.ts`). */
  readonly event: 'extraction' | 'explanation';
  readonly status: number;
  readonly errorCode?: ProxyErrorCode;
  readonly latencyMs: number;
  readonly model: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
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
] as const;

/** Copia solo las claves permitidas (defensa ante casts que añadan campos). */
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
