/**
 * Beta anonymous events (`beta-anonymous-events`, D2). Pure TypeScript: types, construction and
 * validation of the closed payload. The payload carries only the event name, the schema version,
 * the random beta identifier and, in `decision_comprometida`, the class of the path. Never user
 * text, entity ids, dates or numbers (except `schema`). Extending it requires changing the
 * `CONSTRAINTS.md` rule first.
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

/** `trackBetaEvent` input: only `decision_comprometida` carries the class. */
export type BetaEvent =
  | { name: 'decision_comprometida'; decisionClass: BetaDecisionClass }
  | { name: Exclude<BetaEventName, 'decision_comprometida'> };

/** Exact body that is sent (D2). */
export type BetaEventPayload =
  | { schema: typeof BETA_EVENT_SCHEMA_VERSION; event: 'decision_comprometida'; betaId: string; decisionClass: BetaDecisionClass }
  | { schema: typeof BETA_EVENT_SCHEMA_VERSION; event: Exclude<BetaEventName, 'decision_comprometida'>; betaId: string };

/** UUID v4 (shape of `expo-crypto` `randomUUID`). */
export const BETA_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isBetaId = (value: unknown): value is string => typeof value === 'string' && BETA_ID_PATTERN.test(value);

const isEventName = (value: unknown): value is BetaEventName =>
  typeof value === 'string' && (BETA_EVENT_NAMES as readonly string[]).includes(value);

const isDecisionClass = (value: unknown): value is BetaDecisionClass =>
  typeof value === 'string' && (BETA_DECISION_CLASSES as readonly string[]).includes(value);

/** Builds the payload from the event (only the D2 keys, even if the input carries more). */
export function buildBetaEventPayload(event: BetaEvent, betaId: string): BetaEventPayload {
  if (event.name === 'decision_comprometida') {
    return { schema: BETA_EVENT_SCHEMA_VERSION, event: event.name, betaId, decisionClass: event.decisionClass };
  }
  return { schema: BETA_EVENT_SCHEMA_VERSION, event: event.name, betaId };
}

/**
 * Validates a payload: plain object with exact keys, `schema === 1`, name in the list, `betaId` a
 * UUID v4 and `decisionClass` present only (and mandatorily) in `decision_comprometida`.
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
