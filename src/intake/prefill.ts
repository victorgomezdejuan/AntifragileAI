/**
 * Facts form prefill from the LLM extraction (`llm-facts-prefill`). No React.
 *
 * The prefill only **proposes** answers in memory: it does not write `option_facts` and does not
 * touch `facts_confirmed_at` or `status` (D2). The only path to `evaluated` is still "Confirm
 * Facts" (`confirmFacts`). Only blank Options are prefilled (D3), matched by normalized description
 * (D4), with `toOptionFactsAnswers` (LLM `null` = unanswered). The only Dilemma write is
 * `addProposedOptions` (D5), an explicit user action that goes through `saveDraft`; `requestPrefill`
 * only writes the LLM crisis flag (a content fingerprint, `persist-llm-crisis-flag`).
 * None of this logs content: errors are codes.
 */
import { createLlmCrisisFlagRepository, type SqlDatabase } from '@/db';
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
import { crisisFingerprint, hasCrisisSignal } from '@/safety';

import { DRAFT_LIMITS, loadDraft, saveDraft } from './drafts';
import { DraftNotEditableError } from './errors';
import {
  applicableFields,
  dilemmaContentTexts,
  emptyAnswers,
  FACT_FIELDS,
  isLlmCrisisFlagged,
  loadFactsForm,
  missingAnswers,
  type AnswersByOptionId,
  type FactsForm,
  type OptionFactsAnswers,
} from './facts';

/** Comparable description (D4): no extra whitespace and lowercase. */
export const normalizeDescription = (value: string): string => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/** Proxy request: the Dilemma's language, its text and the user Option descriptions in order (no status quo). */
export function buildExtractionRequest(form: FactsForm): ExtractionRequest {
  const own = form.options.filter(({ option }) => !option.isStatusQuo).map(({ option }) => option.description);
  return {
    language: form.dilemma.language,
    text: form.dilemma.text,
    ...(own.length > 0 ? { options: own } : {}),
  };
}

/** An Option is blank if it has no answers, no texts and no Ruin domains. */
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
  /** Blank Options that were prefilled. */
  prefilledOptionIds: number[];
  /** Blank Options with no matching returned Option (they stay blank). */
  unmatchedOptionIds: number[];
}

/**
 * Applies an extraction to the current answers (D3–D4). Pure: returns a new object. Options with
 * any answer are left untouched; the status quo matches the `isStatusQuo` Option and each user
 * Option matches the returned non-status-quo Option with the same normalized description (each one
 * used once). Extra LLM Options are ignored.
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

export interface PrefillCoverage {
  /** Questions the extraction answered. */
  answered: number;
  /** Questions that apply in the Options that were blank (matched or not). */
  total: number;
  /** Whether it proposed any optional free text (L_max or Upside), which is not a question. */
  hasTexts: boolean;
}

/**
 * What an extraction contributed (`prefill-coverage-notice`): only the Options that were blank
 * count, so the user's own answers are never attributed to the AI. `excludedOptionId`: the status quo
 * while the user is not comparing it. Pure; counts only, no content.
 */
export function prefillCoverage(
  { answers, prefilledOptionIds, unmatchedOptionIds }: AppliedExtraction,
  excludedOptionId?: number,
): PrefillCoverage {
  const coverage: PrefillCoverage = { answered: 0, total: 0, hasTexts: false };
  for (const id of [...prefilledOptionIds, ...unmatchedOptionIds]) {
    if (id === excludedOptionId) continue;
    const option = answers[id] ?? emptyAnswers();
    const applicable = applicableFields(option).length;
    coverage.total += applicable;
    coverage.answered += applicable - missingAnswers(option).length;
    if (option.lMaxText.trim().length > 0 || option.upsideText.trim().length > 0) coverage.hasTexts = true;
  }
  return coverage;
}

/** Below half of the questions, the form suggests adding detail to the text. */
export const isLowCoverage = ({ answered, total }: PrefillCoverage): boolean => answered * 2 < total;

/**
 * Options proposed by the LLM for a Draft with no user Options (D5): no status quo, no normalized
 * duplicates nor ones equal to the stored status quo, within the Draft limits.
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
 * Requests the extraction of a Draft (`draft` only) through the injectable gateway. Never throws: a
 * Dilemma that is not a Draft -> `unavailable`; an unexpected extraction failure -> `server_error`.
 *
 * Crisis signal (`crisis-signal-interruption`, `persist-llm-crisis-flag`): local detection and the
 * persisted LLM flag of the current content are checked **before** calling the gateway (with either,
 * nothing is sent to the proxy) and, if the gateway answers `crisis_signal` (the proxy's crisis check,
 * `crisis-second-detector`) or the LLM returns `crisisSignal: true`, any result is discarded, the
 * content fingerprint is persisted in `llm_crisis_flag` (its only write point; a write failure still
 * returns `crisis_signal`) and `crisis_signal` is returned.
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
  try {
    if (await isLlmCrisisFlagged(db, form)) return { ok: false, code: 'crisis_signal' };
  } catch {
    return { ok: false, code: 'unavailable' };
  }
  let outcome: Awaited<ReturnType<ExtractDilemma>>;
  try {
    outcome = await extract(buildExtractionRequest(form));
  } catch {
    return { ok: false, code: 'server_error' };
  }
  if (!outcome.ok && outcome.code !== 'crisis_signal') return { ok: false, code: outcome.code };
  if (!outcome.ok || outcome.result.crisisSignal) {
    try {
      await createLlmCrisisFlagRepository(db).flag(dilemmaId, crisisFingerprint(content));
    } catch {
      // Degrades to the pre-v6 behaviour for this content (no logs: they could reveal the Dilemma).
    }
    return { ok: false, code: 'crisis_signal' };
  }
  return { ok: true, form, result: outcome.result };
}

/**
 * Adds the proposed Options selected by the user to the Draft (D5), keeping the text, the archetype
 * and the current Options (`saveDraft`, in place). With no descriptions it writes nothing.
 * Throws `DraftNotEditableError` if it is no longer a Draft and `DraftValidationError` if they are invalid.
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
