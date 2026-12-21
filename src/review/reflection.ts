/**
 * Process Reflection (`review-process-reflection`, no React). After revealing a Blind Review the user
 * may write, optionally and **once**, how else it could plausibly have turned out (alternative
 * histories), whether the outcome was mostly due to their decision or to chance (qualitative, never a
 * figure) and what they would change next time (D2–D6). Stored on the device only (`process_reflection`,
 * v12), immutable, never shown before the reveal and **never** read by any metric (D9): Calibration,
 * exposure counts, beta events, notifications and the LLM do not import this module. Never logs user
 * content: errors carry a code and an id.
 */
import {
  createBlindReviewRepository,
  createDecisionRepository,
  createProcessReflectionRepository,
  withTransaction,
  type Attribution,
  type NewProcessReflection,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { READ_ONLY_CLOCK, RECORDED_STATUSES } from './blindReview';
import { ProcessReflectionError, type ProcessReflectionErrorCode } from './errors';

/** Limits (D2), lengths after `trim`. */
export const REFLECTION_LIMITS = {
  alternativesMax: 500,
  nextTimeMax: 300,
} as const;

/** Attribution scale (D3), in UI order; qualitative, no numeric values, no default. */
export const ATTRIBUTION_VALUES = [
  'mostly_decision',
  'mixed',
  'mostly_chance',
  'unclear',
] as const satisfies readonly Attribution[];

/** Raw form input: each answer optional (`null`/blank = not answered). */
export interface ProcessReflectionInput {
  alternatives: string | null | undefined;
  attribution: Attribution | null | undefined;
  nextTime: string | null | undefined;
}

export type ProcessReflectionInputCode = Extract<
  ProcessReflectionErrorCode,
  'reflection_empty' | 'alternatives_too_long' | 'invalid_attribution' | 'next_time_too_long'
>;

export type ProcessReflectionValidation =
  | { ok: true; value: NewProcessReflection }
  | { ok: false; code: ProcessReflectionInputCode };

/** Closed read DTO (D6): exactly these keys; no ids, dates or sealed data. */
export interface ProcessReflectionView {
  alternatives: string | null;
  attribution: Attribution | null;
  nextTime: string | null;
}

export type ProcessReflectionLoadResult =
  | { status: 'unavailable' }
  | { status: 'open' }
  | { status: 'saved'; reflection: ProcessReflectionView };

const isAttribution = (value: unknown): value is Attribution =>
  (ATTRIBUTION_VALUES as readonly unknown[]).includes(value);

const isWritableStatus = (status: string): boolean => (RECORDED_STATUSES as readonly string[]).includes(status);

const trimmedOrNull = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/** Crisis gate (D4/D8): both free texts, local and offline; boolean only. */
export function processReflectionHasCrisisSignal(input: Pick<ProcessReflectionInput, 'alternatives' | 'nextTime'>): boolean {
  const texts = [input.alternatives, input.nextTime].filter((text): text is string => typeof text === 'string');
  return hasCrisisSignal(texts);
}

/**
 * Pure validation (D2): texts trimmed (`''` → `null`); at least one answer; order
 * `reflection_empty` → `alternatives_too_long` → `invalid_attribution` → `next_time_too_long`.
 */
export function validateProcessReflectionInput(input: ProcessReflectionInput): ProcessReflectionValidation {
  const alternatives = trimmedOrNull(input.alternatives);
  const nextTime = trimmedOrNull(input.nextTime);
  const rawAttribution = input.attribution ?? null;
  if (alternatives === null && rawAttribution === null && nextTime === null) {
    return { ok: false, code: 'reflection_empty' };
  }
  if (alternatives !== null && alternatives.length > REFLECTION_LIMITS.alternativesMax) {
    return { ok: false, code: 'alternatives_too_long' };
  }
  if (rawAttribution !== null && !isAttribution(rawAttribution)) return { ok: false, code: 'invalid_attribution' };
  if (nextTime !== null && nextTime.length > REFLECTION_LIMITS.nextTimeMax) {
    return { ok: false, code: 'next_time_too_long' };
  }
  return { ok: true, value: { alternatives, attribution: rawAttribution, nextTime } };
}

/**
 * Saves the reflection (D4): valid id (`not_found`), crisis gate **before** validating
 * (`CrisisSignalError('local')`, nothing written), validation by code and, in **one** transaction:
 * existing Decision (`not_found`) and the guarded `processReflectionRepository.insert`. If it does
 * not write, re-reads: reflection exists → `already_saved`; no Review or not revealed →
 * `not_revealed`; Decision not `reviewed`/`reverted` → `not_eligible`; otherwise `state_conflict`.
 * Never touches `blind_review` or `decision`; no reminders, beta events or LLM.
 */
export async function saveProcessReflection(
  db: SqlDatabase,
  clock: Clock,
  decisionId: number,
  input: ProcessReflectionInput,
): Promise<void> {
  if (!Number.isSafeInteger(decisionId)) throw new ProcessReflectionError('not_found', decisionId);
  if (processReflectionHasCrisisSignal(input)) throw new CrisisSignalError('local');
  const validation = validateProcessReflectionInput(input);
  if (!validation.ok) throw new ProcessReflectionError(validation.code, decisionId);

  const decisions = createDecisionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  const reflections = createProcessReflectionRepository(db, clock);
  const now = clock.now().getTime();
  await withTransaction(db, async () => {
    const decision = await decisions.getById(decisionId);
    if (!decision) throw new ProcessReflectionError('not_found', decisionId);
    if (await reflections.insert(decisionId, validation.value, now)) return;
    if (await reflections.getByDecision(decisionId)) throw new ProcessReflectionError('already_saved', decisionId);
    const review = await reviews.getByDecision(decisionId);
    if (!review || review.revealedAt === null) throw new ProcessReflectionError('not_revealed', decisionId);
    if (!isWritableStatus(decision.status)) throw new ProcessReflectionError('not_eligible', decisionId);
    throw new ProcessReflectionError('state_conflict', decisionId);
  });
}

/**
 * Loads the panel state (D6): `unavailable` (invalid id, missing Decision or Review, not revealed, or
 * a Decision that can no longer be written without a saved reflection, e.g. `archived`, D5); `open`
 * (revealed, `reviewed`/`reverted`, none saved); `saved` with the closed `ProcessReflectionView`.
 */
export async function loadProcessReflection(db: SqlDatabase, decisionId: number): Promise<ProcessReflectionLoadResult> {
  if (!Number.isSafeInteger(decisionId)) return { status: 'unavailable' };
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'unavailable' };
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decisionId);
  if (!review || review.revealedAt === null) return { status: 'unavailable' };
  const saved = await createProcessReflectionRepository(db, READ_ONLY_CLOCK).getByDecision(decisionId);
  if (saved) {
    return {
      status: 'saved',
      reflection: {
        alternatives: saved.alternatives,
        attribution: isAttribution(saved.attribution) ? saved.attribution : null,
        nextTime: saved.nextTime,
      },
    };
  }
  return isWritableStatus(decision.status) ? { status: 'open' } : { status: 'unavailable' };
}
