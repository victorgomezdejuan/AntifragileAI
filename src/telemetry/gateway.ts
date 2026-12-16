/**
 * Single gateway for the beta anonymous events (`beta-anonymous-events`, D5), following the
 * `src/llm/gateway.ts` pattern: `getRecordBetaEvent()` / `setRecordBetaEvent()` and `createRecordBetaEvent(deps)`.
 * Order: 1) consent (otherwise `no_consent` without reading endpoint, id or network); 2) endpoint
 * (`null` = `not_configured` without generating an id or network); 3) identifier; 4) build and
 * validate the payload (`invalid` without network); 5) send. It never throws or logs anything.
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

/** The active gateway (by default, the real one). */
export function getRecordBetaEvent(): RecordBetaEvent {
  return current;
}

/** Replaces the active gateway (doubles in tests); without an argument, restores the real one. */
export function setRecordBetaEvent(record: RecordBetaEvent = defaultRecordBetaEvent): void {
  current = record;
}
