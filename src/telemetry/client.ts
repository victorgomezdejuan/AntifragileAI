/**
 * Envío de un payload de evento de la beta (`beta-anonymous-events`, D1/D5). Solo `https://`, cuerpo
 * `JSON.stringify(payload)` y cabecera `content-type` (sin `authorization` ni token del LLM). La
 * respuesta se ignora (2xx = `sent`). Nunca lanza ni registra nada. La red pasa por `platformFetch`
 * de `@/llm/client` (única llamada a la red de la app), inyectado como `fetchFn`.
 */
import type { ClientFetch } from '@/llm/client';

import type { BetaEventPayload } from './events';

export type BetaEventSendCode = 'sent' | 'insecure_endpoint' | 'network' | 'timeout' | 'server_error';

export const DEFAULT_BETA_EVENTS_TIMEOUT_MS = 10_000;

const TIMEOUT = Symbol('timeout');

/** 2xx (sin comparaciones `>`/`<` en una línea: la guarda de literales de UI las confunde con JSX). */
const isSuccess = (status: number): boolean => Math.floor(status / 100) === 2;

export async function sendBetaEventPayload(
  payload: BetaEventPayload,
  { endpoint, fetchFn, timeoutMs = DEFAULT_BETA_EVENTS_TIMEOUT_MS }: { endpoint: string; fetchFn: ClientFetch; timeoutMs?: number },
): Promise<BetaEventSendCode> {
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return 'insecure_endpoint';

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(TIMEOUT);
    }, timeoutMs);
  });

  try {
    const call = (async (): Promise<BetaEventSendCode> => {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      return isSuccess(response.status) ? 'sent' : 'server_error';
    })();
    // Un rechazo tardío (tras el timeout) no debe quedar sin capturar.
    call.catch(() => undefined);
    const outcome = await Promise.race([call, timeout]);
    return outcome === TIMEOUT ? 'timeout' : outcome;
  } catch {
    return controller.signal.aborted ? 'timeout' : 'network';
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
