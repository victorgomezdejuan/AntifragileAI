/**
 * Llamada genérica a la Messages API con timeout (`llm-explanations`). El cuerpo de un error del
 * upstream nunca se lee, reenvía ni registra: solo se distingue error, timeout o éxito.
 *
 * `handler.ts` (extracción) conserva su propia copia: consolidarla en este módulo es un pendiente
 * de mantenimiento (`PROGRESS.md`), fuera de la integración con `llm-facts-prefill`.
 */
import { ANTHROPIC_MESSAGES_URL, buildAnthropicHeaders, type ProxyFetch } from './anthropic';

export type UpstreamFailureCode = 'upstream_error' | 'upstream_timeout';

/** Fallo del upstream sin contenido (solo un código). */
export class UpstreamFailure {
  constructor(readonly code: UpstreamFailureCode) {}
}

const UPSTREAM_TIMEOUT = Symbol('upstream_timeout');

export interface UpstreamCall {
  readonly fetchFn: ProxyFetch;
  readonly apiKey: string;
  readonly body: Record<string, unknown>;
  readonly timeoutMs: number;
}

/** Texto de una respuesta 2xx del upstream. Lanza `UpstreamFailure` en cualquier otro caso. */
export async function callAnthropic({ fetchFn, apiKey, body, timeoutMs }: UpstreamCall): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof UPSTREAM_TIMEOUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(UPSTREAM_TIMEOUT);
    }, timeoutMs);
  });
  const call = (async () => {
    const response = await fetchFn(ANTHROPIC_MESSAGES_URL, {
      method: 'POST',
      headers: buildAnthropicHeaders(apiKey),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (response.status < 200 || response.status >= 300) throw new UpstreamFailure('upstream_error');
    return response.text();
  })();
  // Un rechazo tardío (tras el timeout) no debe quedar sin capturar.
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
