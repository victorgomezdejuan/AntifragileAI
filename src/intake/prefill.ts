/**
 * Prefill del formulario de Hechos con la extracción del LLM (`llm-facts-prefill`). Sin React.
 *
 * El prefill solo **propone** respuestas en memoria: no escribe `option_facts`, no toca
 * `facts_confirmed_at` ni `status` (D2). El único camino a `evaluated` sigue siendo "Confirmar
 * Hechos" (`confirmFacts`). Solo se prerrellenan Opciones en blanco (D3), casadas por descripción
 * normalizada (D4), con `toOptionFactsAnswers` (`null` del LLM = sin responder). La única escritura
 * es `addProposedOptions` (D5), una acción explícita del usuario que pasa por `saveDraft`.
 * Nada de esto registra contenido: los errores son códigos.
 */
import type { SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';
import {
  getExtractDilemma,
  toOptionFactsAnswers,
  type ExtractDilemma,
  type ExtractDilemmaErrorCode,
  type ExtractedOption,
  type ExtractionRequest,
  type ExtractionResult,
} from '@/llm';
import { crisisFingerprint, flagLlmCrisis, hasCrisisSignal } from '@/safety';

import { DRAFT_LIMITS, loadDraft, saveDraft } from './drafts';
import { DraftNotEditableError } from './errors';
import { dilemmaContentTexts, FACT_FIELDS, loadFactsForm, type AnswersByOptionId, type FactsForm, type OptionFactsAnswers } from './facts';

/** Descripción comparable (D4): sin espacios de más y en minúsculas. */
export const normalizeDescription = (value: string): string => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/** Petición al proxy: idioma del Dilema, su texto y las descripciones propias en orden (sin statu quo). */
export function buildExtractionRequest(form: FactsForm): ExtractionRequest {
  const own = form.options.filter(({ option }) => !option.isStatusQuo).map(({ option }) => option.description);
  return {
    language: form.dilemma.language,
    text: form.dilemma.text,
    ...(own.length > 0 ? { options: own } : {}),
  };
}

/** Una Opción está en blanco si no tiene ninguna respuesta, ni textos, ni ámbitos de Ruina. */
export function isBlankAnswers(answers: OptionFactsAnswers | undefined): boolean {
  if (!answers) return true;
  return (
    FACT_FIELDS.every((field) => answers[field] === undefined) &&
    answers.ruinDomains.length === 0 &&
    answers.lMaxText.trim().length === 0 &&
    answers.upsideText.trim().length === 0
  );
}

export interface AppliedExtraction {
  answers: Record<number, OptionFactsAnswers>;
  /** Opciones en blanco que se han prerrellenado. */
  prefilledOptionIds: number[];
  /** Opciones en blanco sin Opción devuelta que case (siguen en blanco). */
  unmatchedOptionIds: number[];
}

/**
 * Aplica una extracción a las respuestas actuales (D3–D4). Pura: devuelve un objeto nuevo. Las
 * Opciones con alguna respuesta no se tocan; el statu quo casa con la Opción `isStatusQuo` y cada
 * Opción propia con la Opción devuelta no statu quo de igual descripción normalizada (una vez cada
 * una). Las Opciones extra del LLM se ignoran.
 */
export function applyExtraction(
  form: FactsForm,
  current: AnswersByOptionId,
  result: ExtractionResult,
): AppliedExtraction {
  const answers: Record<number, OptionFactsAnswers> = { ...current };
  const prefilledOptionIds: number[] = [];
  const unmatchedOptionIds: number[] = [];
  const used = new Set<ExtractedOption>();
  for (const { option } of form.options) {
    if (!isBlankAnswers(current[option.id])) continue;
    const key = normalizeDescription(option.description);
    const match = result.options.find((candidate) =>
      option.isStatusQuo
        ? candidate.isStatusQuo && !used.has(candidate)
        : !candidate.isStatusQuo && !used.has(candidate) && normalizeDescription(candidate.description) === key,
    );
    if (!match) {
      unmatchedOptionIds.push(option.id);
      continue;
    }
    used.add(match);
    answers[option.id] = toOptionFactsAnswers(match.facts);
    prefilledOptionIds.push(option.id);
  }
  return { answers, prefilledOptionIds, unmatchedOptionIds };
}

/**
 * Opciones propuestas por el LLM para un Borrador sin Opciones propias (D5): sin statu quo, sin
 * duplicados normalizados ni iguales al statu quo guardado, dentro de los límites del Borrador.
 */
export function proposedOptions(result: ExtractionResult, statusQuoDescription: string): string[] {
  const seen = new Set<string>([normalizeDescription(statusQuoDescription)]);
  const proposals: string[] = [];
  for (const option of result.options) {
    if (option.isStatusQuo) continue;
    const description = option.description.trim();
    const key = normalizeDescription(description);
    if (description.length === 0 || description.length > DRAFT_LIMITS.optionMax || seen.has(key)) continue;
    seen.add(key);
    proposals.push(description);
    if (proposals.length === DRAFT_LIMITS.userOptionsMax) break;
  }
  return proposals;
}

export type PrefillErrorCode = ExtractDilemmaErrorCode | 'unavailable' | 'crisis_signal';

export type PrefillResult =
  | { ok: true; form: FactsForm; result: ExtractionResult }
  | { ok: false; code: PrefillErrorCode };

/**
 * Pide la extracción de un Borrador (solo `draft`) a través de la puerta inyectable. No escribe en
 * la base y nunca lanza: un Dilema que no es Borrador -> `unavailable`; un fallo inesperado de la
 * extracción -> `server_error`.
 *
 * Señal de crisis (`crisis-signal-interruption`): la detección local se ejecuta **antes** de llamar
 * a la puerta (D1b; con señal no se envía nada al proxy) y, si el LLM devuelve `crisisSignal: true`,
 * el resultado se descarta, se marca el Dilema en memoria (D4) y se devuelve `crisis_signal` (D3).
 */
export async function requestPrefill(
  db: SqlDatabase,
  dilemmaId: number,
  extract: ExtractDilemma = getExtractDilemma(),
): Promise<PrefillResult> {
  let form: FactsForm | null;
  try {
    form = await loadFactsForm(db, dilemmaId);
  } catch {
    return { ok: false, code: 'unavailable' };
  }
  if (!form || form.dilemma.status !== 'draft') return { ok: false, code: 'unavailable' };
  const content = dilemmaContentTexts(form);
  if (hasCrisisSignal(content)) return { ok: false, code: 'crisis_signal' };
  let outcome: Awaited<ReturnType<ExtractDilemma>>;
  try {
    outcome = await extract(buildExtractionRequest(form));
  } catch {
    return { ok: false, code: 'server_error' };
  }
  if (!outcome.ok) return { ok: false, code: outcome.code };
  if (outcome.result.crisisSignal) {
    flagLlmCrisis(dilemmaId, crisisFingerprint(content));
    return { ok: false, code: 'crisis_signal' };
  }
  return { ok: true, form, result: outcome.result };
}

/**
 * Añade al Borrador las Opciones propuestas que el usuario ha seleccionado (D5), conservando el
 * texto, el arquetipo y las Opciones actuales (`saveDraft`, en sitio). Sin descripciones no escribe.
 * Lanza `DraftNotEditableError` si ya no es Borrador y `DraftValidationError` si no son válidas.
 */
export async function addProposedOptions(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  descriptions: readonly string[],
): Promise<void> {
  if (descriptions.length === 0) return;
  const draft = await loadDraft(db, dilemmaId);
  if (!draft) throw new DraftNotEditableError(dilemmaId);
  await saveDraft(db, clock, dilemmaId, {
    text: draft.dilemma.text,
    archetype: draft.dilemma.archetype,
    options: [...draft.options.map(({ id, description }) => ({ id, description })), ...descriptions],
  });
}
