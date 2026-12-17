/**
 * Decision history (`decision-history`, no React). Lists every committed Decision and loads a
 * read-only detail. The DTOs are closed (anti-hindsight shield, `CONSTRAINTS.md`): only the header
 * (Dilemma text, chosen Option, sealed class), the lifecycle code and two booleans. The Sealed
 * Reasoning only arrives through `loadRevealedReview` and **only** when the Blind Review has been
 * revealed (D8). Reads never write and never log user content.
 */
import {
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  type DecisionRecord,
  type DecisionStatus,
  type ReversibilityClass,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';
import { isRevertedDecision, loadRevealedReview, type BlindReviewRevealView } from '@/review';

/** D2: lifecycle derived from the Blind Review first, then from the status. */
export type HistoryLifecycle = 'in_progress' | 'reverted' | 'reviewed' | 'revealed';

export const HISTORY_LIFECYCLES = ['in_progress', 'reverted', 'reviewed', 'revealed'] as const satisfies readonly HistoryLifecycle[];

/** Statuses listed in the "current" section (every status except `archived`). */
export const CURRENT_HISTORY_STATUSES = [
  'active',
  'pending_review',
  'reviewed',
  'reverted',
] as const satisfies readonly DecisionStatus[];

/**
 * D7: closed list item. Never Criterion, Confidence, Assumptions, Validity, Check-ins, the
 * Reevaluation log, L_max, Pre-mortem, Containment, Barbell, sealed Facts/Evaluation,
 * `engineVersion` or dates.
 */
export interface DecisionHistorySummary {
  decisionId: number;
  dilemmaText: string;
  chosenOption: { description: string; isStatusQuo: boolean };
  reversibilityClass: ReversibilityClass;
  lifecycle: HistoryLifecycle;
  isReverted: boolean;
  isArchived: boolean;
}

export interface DecisionHistoryList {
  current: DecisionHistorySummary[];
  archived: DecisionHistorySummary[];
}

/** D8: closed detail header. `canArchive` = revealed and not archived yet. */
export type DecisionHistoryView = DecisionHistorySummary & { canArchive: boolean };

export type DecisionHistoryLoadResult =
  | { status: 'not_found' }
  | { status: 'ready'; view: DecisionHistoryView; reveal: BlindReviewRevealView | null };

// Reads do not use the clock; the repositories require it in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

async function summaryOf(db: SqlDatabase, decision: DecisionRecord): Promise<DecisionHistorySummary> {
  const option = await createOptionRepository(db, READ_ONLY_CLOCK).getById(decision.chosenOptionId);
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(decision.dilemmaId);
  const review = await createBlindReviewRepository(db, READ_ONLY_CLOCK).getByDecision(decision.id);
  const isReverted = await isRevertedDecision(db, decision);
  // D2: a missing Review row counts as unrecorded.
  const lifecycle: HistoryLifecycle =
    review?.revealedAt != null ? 'revealed' : review?.recordedAt != null ? 'reviewed' : isReverted ? 'reverted' : 'in_progress';
  return {
    decisionId: decision.id,
    dilemmaText: dilemma?.text ?? '',
    chosenOption: { description: option?.description ?? '', isStatusQuo: option?.isStatusQuo ?? false },
    reversibilityClass: decision.reversibilityClass,
    lifecycle,
    isReverted,
    isArchived: decision.status === 'archived',
  };
}

/**
 * D7: every committed Decision, `current` (every status but `archived`) and `archived`, each from
 * newest to oldest (`committed_at DESC, id DESC`). N+1 reads accepted.
 */
export async function listDecisionHistory(db: SqlDatabase): Promise<DecisionHistoryList> {
  const decisions = createDecisionRepository(db, READ_ONLY_CLOCK);
  const toSummaries = async (records: DecisionRecord[]) => {
    const summaries: DecisionHistorySummary[] = [];
    for (const record of records) summaries.push(await summaryOf(db, record));
    return summaries;
  };
  return {
    current: await toSummaries(await decisions.listByStatus(CURRENT_HISTORY_STATUSES)),
    archived: await toSummaries(await decisions.listByStatus(['archived'])),
  };
}

/**
 * D8: read-only detail. Invalid id or missing Decision → `not_found` (no content). `reveal` is the
 * `loadRevealedReview` comparison **only** when the lifecycle is `revealed`; otherwise `null`.
 */
export async function loadDecisionHistory(db: SqlDatabase, decisionId: number): Promise<DecisionHistoryLoadResult> {
  if (!Number.isSafeInteger(decisionId)) return { status: 'not_found' };
  const decision = await createDecisionRepository(db, READ_ONLY_CLOCK).getById(decisionId);
  if (!decision) return { status: 'not_found' };
  const summary = await summaryOf(db, decision);
  const view: DecisionHistoryView = { ...summary, canArchive: summary.lifecycle === 'revealed' && !summary.isArchived };
  let reveal: BlindReviewRevealView | null = null;
  if (summary.lifecycle === 'revealed') {
    const loaded = await loadRevealedReview(db, decisionId);
    reveal = loaded.status === 'ready' ? loaded.view : null;
  }
  return { status: 'ready', view, reveal };
}
