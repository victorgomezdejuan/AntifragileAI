/**
 * LLM-written explanations for the Evaluation (`llm-explanations`), no React.
 *
 * The Engine has already decided everything (`LoadedEvaluation.view`); this module only builds the
 * request with closed slots (the body of each concave Warning and each Signal), manages the call
 * budget (at most one per Facts confirmation, recorded in `evaluation_explanation` before calling)
 * and returns a `slot id -> text` map that the screen uses instead of the template. Any failure
 * returns an empty map (templates). It never throws or logs anything.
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

/** Map `slot id` (`warning:o1`, `signal:o2:lindy`) -> already validated LLM text. */
export type ExplanationTexts = ReadonlyMap<string, string>;

const EMPTY: ExplanationTexts = new Map();

/**
 * Errors that guarantee the LLM never ran: the reservation is released and the call is retried when
 * the screen is reopened. The rest (`timeout`, `server_error`, `invalid_response`, or a gateway that
 * throws) may have consumed the call: it stays `failed` and templates are shown without retry (D4).
 */
export const NO_CALL_ERROR_CODES: readonly ExplainEvaluationErrorCode[] = [
  'not_configured',
  'token_unavailable',
  'insecure_endpoint',
  'invalid_input',
  'network',
  'rate_limited',
  'daily_cap_reached',
  'unauthorized',
];

const optionKey = (index: number): ExplanationOptionKey | null => EXPLANATION_OPTION_KEYS[index] ?? null;

/** `o<n>` key (position in presentation order) of each Option in the view. */
function optionKeys(view: EvaluationView): Map<number, ExplanationOptionKey> {
  const keys = new Map<number, ExplanationOptionKey>();
  view.options.forEach((option, index) => {
    const key = optionKey(index);
    if (key) keys.set(option.optionId, key);
  });
  return keys;
}

/** Slots of the view: Warnings (in their order), then each Option's Signals. Pure. */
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

/** Slot `id` of a concave Warning, or `null` if the Option is not in the view. */
export function warningItemId(view: EvaluationView, optionId: number): string | null {
  const option = optionKeys(view).get(optionId);
  return option ? explanationItemId('warning', option, 'concave_profile') : null;
}

/** Slot `id` of a Signal, or `null` if the Option is not in the view. */
export function signalItemId(view: EvaluationView, optionId: number, code: string): string | null {
  const option = optionKeys(view).get(optionId);
  return option ? explanationItemId('signal', option, code) : null;
}

export interface BuiltExplanationRequest {
  readonly request: ExplanationRequest;
  /** `o<n>` -> the Option's SQLite id (never leaves the device). */
  readonly keyToOptionId: ReadonlyMap<ExplanationOptionKey, number>;
}

/**
 * Explanation request built from the already computed Evaluation (pure). `null` if there are no
 * slots to explain or the request does not meet the contract (the LLM is not called).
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

/** Content of `explanations_json`: the requested slots and the validated explanations. */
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
  // Revalidated on read: no text with figures and no unrequested `id` reaches the UI from the cache.
  const result = parseExplanationResult({ explanations: (parsed as StoredExplanations).explanations }, { items });
  return result.ok ? { items, explanations: [...result.value.explanations] } : null;
}

/**
 * LLM texts applicable to the current view (pure). Empty if the row is not `ready` or its language
 * is not the active one (D6). A slot is only used if the current view has the same `id` with the
 * same code and the same `byDoubt`; otherwise that slot falls back to the template.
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

// In-memory deduplicator: two concurrent focus events for the same Dilemma share the same call.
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
 * LLM explanations for an already loaded Evaluation. If the current Facts confirmation already has a
 * row, it uses it without calling (even if `requested` or `failed`: templates). Otherwise it reserves
 * the call, calls the gateway once and stores the result. Never throws: on any error, an empty map.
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
    // The error is not logged: user content must never end up in the logs.
    return EMPTY;
  }
}
