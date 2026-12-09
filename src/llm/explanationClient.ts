/**
 * Cliente del proxy de explicaciones LLM (`llm-explanations`): segunda salida permitida del
 * contenido de un Dilema (texto y Opciones) fuera del dispositivo, junto con `client.ts`. Solo
 * llama a endpoints `https://`, valida la petición antes de enviar y vuelve a validar la respuesta
 * contra los huecos pedidos con el mismo validador que el proxy. Usa el `fetchFn` inyectado.
 * Nunca lanza, no registra nada y sus errores son códigos sin contenido.
 *
 * Mismo comportamiento que `requestExtraction`; consolidar ambos clientes es un pendiente de
 * mantenimiento (`PROGRESS.md`). Solo lo llama la puerta `explanationGateway.ts`.
 */
import type { ClientFetch } from './client';
import type { ExplanationResult } from './explanation/contract';
import { parseExplanationRequest, parseExplanationResult } from './explanation/validate';

export type ExplanationClientErrorCode =
  | 'invalid_input'
  | 'insecure_endpoint'
  | 'network'
  | 'timeout'
  | 'rate_limited'
  | 'unauthorized'
  | 'server_error'
  | 'invalid_response';

export type ExplanationClientResult =
  | { ok: true; result: ExplanationResult }
  | { ok: false; code: ExplanationClientErrorCode };

export interface ExplanationClientOptions {
  endpoint: string;
  installationToken: string;
  fetchFn: ClientFetch;
  /** Por defecto 35 s (algo más que el timeout del proxy hacia el LLM). */
  timeoutMs?: number;
}

export const DEFAULT_EXPLANATION_TIMEOUT_MS = 35_000;

const TIMEOUT = Symbol('timeout');

const statusCode = (status: number): ExplanationClientErrorCode => {
  if (status === 429) return 'rate_limited';
  if (status === 401) return 'unauthorized';
  if (status === 400 || status === 413) return 'invalid_input';
  return 'server_error';
};

export async function requestExplanations(
  input: unknown,
  { endpoint, installationToken, fetchFn, timeoutMs = DEFAULT_EXPLANATION_TIMEOUT_MS }: ExplanationClientOptions,
): Promise<ExplanationClientResult> {
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return { ok: false, code: 'insecure_endpoint' };
  const request = parseExplanationRequest(input);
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
      const parsed = parseExplanationResult((body as { result: unknown }).result, request.value);
      return parsed.ok ? ({ ok: true, result: parsed.value } as const) : ({ ok: false, code: 'invalid_response' } as const);
    })();
    // Un rechazo tardío (tras el timeout) no debe quedar sin capturar.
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
