/**
 * Punto de emisión de los eventos anónimos de la beta (`beta-anonymous-events`, D6). La UI lo llama
 * con `void trackBetaEvent(...)` tras el éxito del servicio: nunca lanza ni bloquea el flujo. Toda la
 * decisión de enviar está en la puerta (`gateway.ts`).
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
