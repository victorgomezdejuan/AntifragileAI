/**
 * Eventos anónimos de la beta (`beta-anonymous-events`, D2). TypeScript puro: tipos, construcción y
 * validación del payload cerrado. El payload lleva solo el nombre del evento, la versión del esquema,
 * el identificador aleatorio de la beta y, en `decision_comprometida`, la clase de la vía. Nunca
 * texto del usuario, ids de entidades, fechas ni cifras (salvo `schema`). Ampliarlo exige cambiar
 * antes la regla de `CONSTRAINTS.md`.
 */

export const BETA_EVENT_SCHEMA_VERSION = 1;

export const BETA_EVENT_NAMES = [
  'dilema_evaluado',
  'decision_comprometida',
  'checkin_completado',
  'revision_revelada',
] as const;

export type BetaEventName = (typeof BETA_EVENT_NAMES)[number];

export const BETA_DECISION_CLASSES = ['canica', 'ventana'] as const;

export type BetaDecisionClass = (typeof BETA_DECISION_CLASSES)[number];

/** Entrada de `trackBetaEvent`: solo `decision_comprometida` lleva la clase. */
export type BetaEvent =
  | { name: 'decision_comprometida'; decisionClass: BetaDecisionClass }
  | { name: Exclude<BetaEventName, 'decision_comprometida'> };

/** Cuerpo exacto que se envía (D2). */
export type BetaEventPayload =
  | { schema: typeof BETA_EVENT_SCHEMA_VERSION; event: 'decision_comprometida'; betaId: string; decisionClass: BetaDecisionClass }
  | { schema: typeof BETA_EVENT_SCHEMA_VERSION; event: Exclude<BetaEventName, 'decision_comprometida'>; betaId: string };

/** UUID v4 (forma de `expo-crypto` `randomUUID`). */
export const BETA_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isBetaId = (value: unknown): value is string => typeof value === 'string' && BETA_ID_PATTERN.test(value);

const isEventName = (value: unknown): value is BetaEventName =>
  typeof value === 'string' && (BETA_EVENT_NAMES as readonly string[]).includes(value);

const isDecisionClass = (value: unknown): value is BetaDecisionClass =>
  typeof value === 'string' && (BETA_DECISION_CLASSES as readonly string[]).includes(value);

/** Construye el payload a partir del evento (solo las claves de D2, aunque la entrada traiga más). */
export function buildBetaEventPayload(event: BetaEvent, betaId: string): BetaEventPayload {
  if (event.name === 'decision_comprometida') {
    return { schema: BETA_EVENT_SCHEMA_VERSION, event: event.name, betaId, decisionClass: event.decisionClass };
  }
  return { schema: BETA_EVENT_SCHEMA_VERSION, event: event.name, betaId };
}

/**
 * Valida un payload: objeto plano con claves exactas, `schema === 1`, nombre en la lista, `betaId`
 * UUID v4 y `decisionClass` presente solo (y obligatoriamente) en `decision_comprometida`.
 */
export function parseBetaEventPayload(input: unknown): { ok: true; value: BetaEventPayload } | { ok: false } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ok: false };
  if (Object.getPrototypeOf(input) !== Object.prototype) return { ok: false };
  const record = input as Record<string, unknown>;
  const { schema, event, betaId } = record;
  if (schema !== BETA_EVENT_SCHEMA_VERSION || !isEventName(event) || !isBetaId(betaId)) return { ok: false };
  const keys = Object.keys(record).sort();
  if (event === 'decision_comprometida') {
    if (keys.join() !== 'betaId,decisionClass,event,schema' || !isDecisionClass(record.decisionClass)) {
      return { ok: false };
    }
    return { ok: true, value: { schema, event, betaId, decisionClass: record.decisionClass } };
  }
  if (keys.join() !== 'betaId,event,schema') return { ok: false };
  return { ok: true, value: { schema, event, betaId } };
}
