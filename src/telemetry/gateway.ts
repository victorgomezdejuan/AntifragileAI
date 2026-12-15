/**
 * Puerta única de los eventos anónimos de la beta (`beta-anonymous-events`, D5), con el patrón de
 * `src/llm/gateway.ts`: `getRecordBetaEvent()` / `setRecordBetaEvent()` y `createRecordBetaEvent(deps)`.
 * Orden: 1) consentimiento (si no, `no_consent` sin leer endpoint ni id ni red); 2) endpoint (`null` =
 * `not_configured` sin generar id ni red); 3) identificador; 4) construir y validar el payload
 * (`invalid` sin red); 5) enviar. Nunca lanza ni registra nada.
 */
import { platformFetch, type ClientFetch } from '@/llm/client';

import { sendBetaEventPayload, type BetaEventSendCode } from './client';
import { getBetaEventsEndpoint } from './config';
import { getOrCreateBetaId, loadBetaEventsConsent } from './consent';
import { buildBetaEventPayload, parseBetaEventPayload, type BetaEvent } from './events';

export type BetaEventErrorCode = Exclude<BetaEventSendCode, 'sent'> | 'no_consent' | 'not_configured' | 'id_unavailable' | 'invalid';

export type BetaEventResult = { ok: true; code: 'sent' } | { ok: false; code: BetaEventErrorCode };

export type RecordBetaEvent = (event: BetaEvent) => Promise<BetaEventResult>;

export interface RecordBetaEventDeps {
  loadConsent?: () => Promise<boolean>;
  getEndpoint?: () => string | null;
  getOrCreateBetaId?: () => Promise<string>;
  fetchFn?: ClientFetch;
  timeoutMs?: number;
}

export function createRecordBetaEvent({
  loadConsent = loadBetaEventsConsent,
  getEndpoint = () => getBetaEventsEndpoint(),
  getOrCreateBetaId: getId = () => getOrCreateBetaId(),
  fetchFn = platformFetch,
  timeoutMs,
}: RecordBetaEventDeps = {}): RecordBetaEvent {
  return async (event) => {
    try {
      let consent: boolean;
      try {
        consent = await loadConsent();
      } catch {
        consent = false;
      }
      if (!consent) return { ok: false, code: 'no_consent' };
      const endpoint = getEndpoint();
      if (endpoint === null) return { ok: false, code: 'not_configured' };
      let betaId: string;
      try {
        betaId = await getId();
      } catch {
        return { ok: false, code: 'id_unavailable' };
      }
      const payload = parseBetaEventPayload(buildBetaEventPayload(event, betaId));
      if (!payload.ok) return { ok: false, code: 'invalid' };
      const code = await sendBetaEventPayload(payload.value, { endpoint, fetchFn, timeoutMs });
      return code === 'sent' ? { ok: true, code } : { ok: false, code };
    } catch {
      return { ok: false, code: 'invalid' };
    }
  };
}

const defaultRecordBetaEvent: RecordBetaEvent = createRecordBetaEvent();
let current: RecordBetaEvent = defaultRecordBetaEvent;

/** La puerta activa (por defecto, la real). */
export function getRecordBetaEvent(): RecordBetaEvent {
  return current;
}

/** Sustituye la puerta activa (dobles en tests); sin argumento, restaura la real. */
export function setRecordBetaEvent(record: RecordBetaEvent = defaultRecordBetaEvent): void {
  current = record;
}
