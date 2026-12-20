// Seeding for the `decision-history` tests (unit and flow). Tests only: never imported from app
// code (it uses `src/db/testing/`). Every sealed field holds a sentinel so the tests can prove that
// nothing sealed reaches an unrevealed Decision.
import { createReevaluationRepository, type SqlDatabase } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { revertDecision } from '@/tracking';

/** Sealed or recorded strings that must never appear before the reveal. */
export const SEALED_SENTINELS = [
  'SENTINEL-CRITERION',
  'SENTINEL-LMAX',
  'SENTINEL-PREMORTEM',
  'SENTINEL-CONTAINMENT',
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-ASSUMPTION',
  'SENTINEL-OUTCOME',
  'SENTINEL-SHOCK',
  'SENTINEL-ENGINE',
] as const;

/**
 * Never shown, not even after the reveal. The sealed L_max (`SENTINEL-LMAX`) left this list with
 * `review-exposure-outcome` (D6): it is shown only after the reveal, so it stays in
 * `SEALED_SENTINELS` and the revealed tests assert it positively.
 */
export const NEVER_SHOWN_SENTINELS = [
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-ASSUMPTION',
  'SENTINEL-JUSTIFICATION',
  'SENTINEL-ENGINE',
] as const;

/** Initial Confidence of every seeded Decision (a number that appears nowhere else). */
export const SEEDED_CONFIDENCE = 87;

export type HistorySeedState =
  | 'active'
  | 'pending_review'
  | 'reverted'
  | 'reviewed'
  | 'revealed'
  | 'reverted_revealed'
  | 'archived';

export interface HistorySeed {
  state: HistorySeedState;
  /** Epoch ms of the commitment (the Review is scheduled 30 days later). */
  committedAt: number;
  dilemma?: string;
  option?: string;
  isStatusQuo?: boolean;
  /** Ventana with a real sealed Evaluation (built by the test with `evaluate`). */
  ventana?: { sealedFacts: unknown; sealedEvaluation: unknown };
  fulfillment?: 'met' | 'partial' | 'not_met';
}

/**
 * Seeds one committed Decision in the given state. `reverted*` go through `revertDecision` (with a
 * previous `maintain` row whose justification is a sentinel); `archived` is a revealed `reviewed`
 * one archived with `markArchived`. Returns the Decision id.
 */
export async function seedHistoryDecision(db: SqlDatabase, seed: HistorySeed): Promise<number> {
  const { committedAt, state } = seed;
  const clock = createFixedClock(new Date(committedAt));
  const repos = repositories(db, clock);
  const dilemma = await repos.dilemmas.create({ text: seed.dilemma ?? 'Dilemma', language: 'es', status: 'committed' });
  const option = await repos.options.create({
    dilemmaId: dilemma.id,
    position: 0,
    description: seed.option ?? 'Option',
    isStatusQuo: seed.isStatusQuo ?? false,
  });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    ...(seed.ventana
      ? {
          reversibilityClass: 'ventana' as const,
          preMortem: 'SENTINEL-PREMORTEM',
          containmentPlan: 'SENTINEL-CONTAINMENT',
          sealedFacts: seed.ventana.sealedFacts,
          sealedEvaluation: seed.ventana.sealedEvaluation,
        }
      : {}),
    successCriterion: 'SENTINEL-CRITERION',
    initialConfidence: SEEDED_CONFIDENCE,
    lMax: 'SENTINEL-LMAX',
    barbellSafe: 'SENTINEL-SAFE',
    barbellBet: 'SENTINEL-BET',
    engineVersion: 'SENTINEL-ENGINE',
    status: state === 'pending_review' ? 'pending_review' : 'active',
  });
  const reverts = state === 'reverted' || state === 'reverted_revealed';
  await repos.assumptions.create({
    decisionId: decision.id,
    position: 0,
    text: 'SENTINEL-ASSUMPTION',
    weight: 'key',
    state: reverts ? 'broken' : 'intact',
  });
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (reverts) {
    clock.set(new Date(committedAt + DAY_MS));
    await createReevaluationRepository(db, clock).insert({
      decisionId: decision.id,
      action: 'maintain',
      justification: 'SENTINEL-JUSTIFICATION',
      dilemmaId: null,
      createdAt: committedAt + DAY_MS,
    });
    clock.set(new Date(committedAt + 2 * DAY_MS));
    await revertDecision(db, clock, decision.id);
  }
  if (state === 'reviewed' || state === 'revealed' || state === 'reverted_revealed' || state === 'archived') {
    const recordedAt = committedAt + 31 * DAY_MS;
    await repos.reviews.record(
      decision.id,
      {
        recordedAt,
        actualOutcome: 'SENTINEL-OUTCOME',
        fulfillment: seed.fulfillment ?? 'partial',
        unforeseenShocks: ['SENTINEL-SHOCK'],
        actualLoss: 'small',
        unexpectedGain: false,
      },
      recordedAt,
    );
    clock.set(new Date(recordedAt));
    if (!reverts) await repos.decisions.markReviewed(decision.id);
    if (state !== 'reviewed') {
      await repos.reviews.markRevealed(decision.id, committedAt + 32 * DAY_MS);
    }
    if (state === 'archived') {
      clock.set(new Date(committedAt + 33 * DAY_MS));
      await repos.decisions.markArchived(decision.id);
    }
  }
  return decision.id;
}
