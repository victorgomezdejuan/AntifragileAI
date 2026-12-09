/**
 * Explicaciones redactadas por el LLM para la Evaluación (`llm-explanations`), sin React.
 *
 * El Motor ya ha decidido todo (`LoadedEvaluation.view`); aquí solo se construye la petición de
 * huecos cerrados (cuerpo de cada Aviso cóncavo y de cada Señal), se gestiona el presupuesto de
 * llamadas (como mucho una por confirmación de Hechos, registrada en `evaluation_explanation`
 * antes de llamar) y se devuelve un mapa `id de hueco -> texto` que la pantalla usa en lugar de la
 * plantilla. Cualquier fallo devuelve un mapa vacío (plantillas). Nunca lanza ni registra nada.
 */
import { createExplanationRepository, type EvaluationExplanationRecord, type SqlDatabase } from '@/db';
import { ENGINE_VERSION } from '@/engine';
import {
  EXPLANATION_OPTION_KEYS,
  explanationItemId,
  type ExplanationItem,
  type ExplanationLanguage,
  type ExplanationOptionKey,
  type ExplanationRequest,
} from '@/llm/explanation/contract';
import { parseExplanationItem, parseExplanationRequest, parseExplanationResult } from '@/llm/explanation/validate';
import { getExplainEvaluation, type ExplainEvaluation, type ExplainEvaluationErrorCode } from '@/llm/explanationGateway';
import type { Clock } from '@/lib/clock';

import type { EvaluationView, LoadedEvaluation } from './evaluation';

/** Mapa `id de hueco` (`warning:o1`, `signal:o2:lindy`) -> texto del LLM ya validado. */
export type ExplanationTexts = ReadonlyMap<string, string>;

const EMPTY: ExplanationTexts = new Map();

/**
 * Errores que garantizan que el LLM no llegó a ejecutarse: se libera la reserva y se reintentará al
 * volver a abrir la pantalla. El resto (`timeout`, `server_error`, `invalid_response`, o una puerta
 * que lanza) pudo consumir la llamada: queda `failed` y se muestran plantillas sin reintento (D4).
 */
export const NO_CALL_ERROR_CODES: readonly ExplainEvaluationErrorCode[] = [
  'not_configured',
  'token_unavailable',
  'insecure_endpoint',
  'invalid_input',
  'network',
  'rate_limited',
  'unauthorized',
];

const optionKey = (index: number): ExplanationOptionKey | null => EXPLANATION_OPTION_KEYS[index] ?? null;

/** Clave `o<n>` (posición en el orden de presentación) de cada Opción de la vista. */
function optionKeys(view: EvaluationView): Map<number, ExplanationOptionKey> {
  const keys = new Map<number, ExplanationOptionKey>();
  view.options.forEach((option, index) => {
    const key = optionKey(index);
    if (key) keys.set(option.optionId, key);
  });
  return keys;
}

/** Huecos de la vista: Avisos (en su orden) y después las Señales de cada Opción. Pura. */
export function explanationItemsFromView(view: EvaluationView): ExplanationItem[] {
  const keys = optionKeys(view);
  const items: ExplanationItem[] = [];
  for (const warning of view.warnings) {
    const option = keys.get(warning.optionId);
    if (!option) continue;
    items.push({
      id: explanationItemId('warning', option, warning.code),
      kind: 'warning',
      option,
      code: warning.code,
      byDoubt: warning.byDoubt,
    });
  }
  for (const optionView of view.options) {
    const option = keys.get(optionView.optionId);
    if (!option) continue;
    for (const signal of optionView.signals) {
      items.push({
        id: explanationItemId('signal', option, signal.code),
        kind: 'signal',
        option,
        code: signal.code,
        byDoubt: signal.byDoubt,
      });
    }
  }
  return items;
}

/** `id` del hueco de un Aviso cóncavo, o `null` si la Opción no está en la vista. */
export function warningItemId(view: EvaluationView, optionId: number): string | null {
  const option = optionKeys(view).get(optionId);
  return option ? explanationItemId('warning', option, 'concave_profile') : null;
}

/** `id` del hueco de una Señal, o `null` si la Opción no está en la vista. */
export function signalItemId(view: EvaluationView, optionId: number, code: string): string | null {
  const option = optionKeys(view).get(optionId);
  return option ? explanationItemId('signal', option, code) : null;
}

export interface BuiltExplanationRequest {
  readonly request: ExplanationRequest;
  /** `o<n>` -> id de la Opción en SQLite (no sale del dispositivo). */
  readonly keyToOptionId: ReadonlyMap<ExplanationOptionKey, number>;
}

/**
 * Petición de explicación a partir de la Evaluación ya calculada (pura). `null` si no hay huecos
 * que explicar o si la petición no cumple el contrato (no se llama al LLM).
 */
export function buildExplanationRequest(
  loaded: Pick<LoadedEvaluation, 'dilemma' | 'options' | 'view'>,
  language: ExplanationLanguage,
): BuiltExplanationRequest | null {
  const { dilemma, options, view } = loaded;
  const items = explanationItemsFromView(view);
  if (items.length === 0) return null;
  const keyToOptionId = new Map<ExplanationOptionKey, number>();
  const requestOptions = view.options.map((optionView, index) => {
    const key = optionKey(index);
    const record = options.find((option) => option.id === optionView.optionId);
    if (key) keyToOptionId.set(key, optionView.optionId);
    return {
      key,
      description: record?.description ?? '',
      isStatusQuo: record?.isStatusQuo ?? false,
      class: optionView.class,
      profile: optionView.profile,
    };
  });
  const parsed = parseExplanationRequest({ language, text: dilemma.text, options: requestOptions, items });
  return parsed.ok ? { request: parsed.value, keyToOptionId } : null;
}

/** Contenido de `explanations_json`: los huecos pedidos y las explicaciones validadas. */
interface StoredExplanations {
  items: ExplanationItem[];
  explanations: { id: string; text: string }[];
}

function readStored(json: string): StoredExplanations | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as StoredExplanations).items)) return null;
  const items: ExplanationItem[] = [];
  for (const raw of (parsed as StoredExplanations).items) {
    const item = parseExplanationItem(raw);
    if (!item.ok) return null;
    items.push(item.value);
  }
  // Se revalida al leer: ningún texto con cifras ni `id` no pedido llega a la UI desde la caché.
  const result = parseExplanationResult({ explanations: (parsed as StoredExplanations).explanations }, { items });
  return result.ok ? { items, explanations: [...result.value.explanations] } : null;
}

/**
 * Textos del LLM aplicables a la vista actual (pura). Vacío si la fila no está `ready` o su idioma
 * no es el activo (D6). Un hueco solo se usa si en la vista actual existe el mismo `id` con el
 * mismo código y el mismo `byDoubt`; si no, ese hueco vuelve a la plantilla.
 */
export function mergeExplanations(
  view: EvaluationView,
  stored: Pick<EvaluationExplanationRecord, 'state' | 'language' | 'explanationsJson'> | null,
  language: ExplanationLanguage,
): ExplanationTexts {
  if (!stored || stored.state !== 'ready' || stored.language !== language || stored.explanationsJson === null) {
    return EMPTY;
  }
  const data = readStored(stored.explanationsJson);
  if (!data) return EMPTY;
  const current = new Map(explanationItemsFromView(view).map((item) => [item.id, item]));
  const requested = new Map(data.items.map((item) => [item.id, item]));
  const texts = new Map<string, string>();
  for (const { id, text } of data.explanations) {
    const now = current.get(id);
    const then = requested.get(id);
    if (now && then && now.kind === then.kind && now.code === then.code && now.byDoubt === then.byDoubt) {
      texts.set(id, text);
    }
  }
  return texts;
}

// Deduplicador en memoria: dos focos concurrentes del mismo Dilema comparten la misma llamada.
const inFlight = new Map<number, Promise<void>>();

async function requestOnce(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  factsConfirmedAt: number,
  built: BuiltExplanationRequest,
  explain: ExplainEvaluation,
): Promise<void> {
  const repo = createExplanationRepository(db, clock);
  const claimed = await repo.markRequested(dilemmaId, factsConfirmedAt, built.request.language, ENGINE_VERSION);
  if (!claimed) return;
  let outcome: Awaited<ReturnType<ExplainEvaluation>> | null;
  try {
    outcome = await explain(built.request);
  } catch {
    outcome = null;
  }
  if (outcome && outcome.ok) {
    const result = parseExplanationResult(outcome.result, built.request);
    if (result.ok) {
      const stored: StoredExplanations = { items: [...built.request.items], explanations: [...result.value.explanations] };
      await repo.markReady(dilemmaId, factsConfirmedAt, JSON.stringify(stored));
      return;
    }
  } else if (outcome && NO_CALL_ERROR_CODES.includes(outcome.code)) {
    await repo.clear(dilemmaId, factsConfirmedAt);
    return;
  }
  await repo.markFailed(dilemmaId, factsConfirmedAt);
}

/**
 * Explicaciones LLM de una Evaluación ya cargada. Si la confirmación de Hechos actual ya tiene fila,
 * la usa sin llamar (aunque esté `requested` o `failed`: plantillas). Si no, reserva la llamada,
 * llama una vez a la puerta y guarda el resultado. Nunca lanza: ante cualquier error, mapa vacío.
 */
export async function loadExplanations(
  db: SqlDatabase,
  clock: Clock,
  loaded: Pick<LoadedEvaluation, 'dilemma' | 'options' | 'view'>,
  language: ExplanationLanguage,
  explain: ExplainEvaluation = getExplainEvaluation(),
): Promise<ExplanationTexts> {
  try {
    const { dilemma, view } = loaded;
    const factsConfirmedAt = dilemma.factsConfirmedAt;
    if (factsConfirmedAt === null) return EMPTY;
    const repo = createExplanationRepository(db, clock);
    const existing = await repo.get(dilemma.id);
    if (existing && existing.factsConfirmedAt === factsConfirmedAt) return mergeExplanations(view, existing, language);

    const built = buildExplanationRequest(loaded, language);
    if (!built) return EMPTY;
    let pending = inFlight.get(dilemma.id);
    if (!pending) {
      pending = requestOnce(db, clock, dilemma.id, factsConfirmedAt, built, explain).finally(() => {
        inFlight.delete(dilemma.id);
      });
      inFlight.set(dilemma.id, pending);
    }
    await pending;
    const stored = await repo.get(dilemma.id);
    return stored && stored.factsConfirmedAt === factsConfirmedAt ? mergeExplanations(view, stored, language) : EMPTY;
  } catch {
    // Sin registrar el error: no debe acabar contenido del usuario en los logs.
    return EMPTY;
  }
}
