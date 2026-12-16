/**
 * Emission point of the beta anonymous events (`beta-anonymous-events`, D6). The UI calls it with
 * `void trackBetaEvent(...)` after the service succeeds: it never throws or blocks the flow. The
 * whole decision to send lives in the gateway (`gateway.ts`).
 */
import type { BetaEvent } from './events';
import { getRecordBetaEvent, type BetaEventResult } from './gateway';

export async function trackBetaEvent(event: BetaEvent): Promise<BetaEventResult> {
  try {
    return await getRecordBetaEvent()(event);
  } catch {
    return { ok: false, code: 'invalid' };
  }
}
