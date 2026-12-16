/**
 * Sends a beta event payload (`beta-anonymous-events`, D1/D5). Only `https://`, body
 * `JSON.stringify(payload)` and a `content-type` header (no `authorization` or LLM token). The
 * response is ignored (2xx = `sent`). It never throws or logs anything. The network goes through
 * `platformFetch` from `@/llm/client` (the app's only network call), injected as `fetchFn`.
 */
import type { ClientFetch } from '@/llm/client';

import type { BetaEventPayload } from './events';

export type BetaEventSendCode = 'sent' | 'insecure_endpoint' | 'network' | 'timeout' | 'server_error';

export const DEFAULT_BETA_EVENTS_TIMEOUT_MS = 10_000;

const TIMEOUT = Symbol('timeout');

/** 2xx (no `>`/`<` comparisons on one line: the UI-literal guard mistakes them for JSX). */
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
    // A late rejection (after the timeout) must not go uncaught.
    call.catch(() => undefined);
    const outcome = await Promise.race([call, timeout]);
    return outcome === TIMEOUT ? 'timeout' : outcome;
  } catch {
    return controller.signal.aborted ? 'timeout' : 'network';
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
