/**
 * Overconfidence Index (`overconfidence-index`, D3). Pure TypeScript: no `@/db`, no Clock,
 * no `Date`, no React. I_s = mean(Initial Confidence / 100) − mean(Fulfillment), over the
 * revealed Blind Reviews (`docs/domain-model.md`). Integer arithmetic in the sums.
 */

/** Recorded Fulfillment (same values as `Fulfillment` in `@/db`). */
export type CalibrationFulfillment = 'met' | 'partial' | 'not_met';

/** A revealed Review: only the Initial Confidence (0–100, integer) and the Fulfillment. */
export interface CalibrationSample {
  initialConfidence: number;
  fulfillment: CalibrationFulfillment;
}

export interface OverconfidenceIndex {
  reviewCount: number;
  /** Mean of Initial Confidence / 100, in [0, 1]. */
  meanConfidence: number;
  /** Mean Fulfillment (1 / 0.5 / 0), in [0, 1]. */
  meanFulfillment: number;
  /** meanConfidence − meanFulfillment, in [−1, 1]. */
  index: number;
  /** `reviewCount < PROVISIONAL_THRESHOLD`. */
  provisional: boolean;
}

/** Weight of each Fulfillment: met = 1, partial = 0.5, not met = 0. */
export const FULFILLMENT_SCORE = {
  met: 1,
  partial: 0.5,
  not_met: 0,
} as const satisfies Record<CalibrationFulfillment, number>;

/** With fewer reviews than this the index is "provisional". */
export const PROVISIONAL_THRESHOLD = 5;

/** Same weight ×100 (integer: 100 / 50 / 0) to sum without floating-point error. */
const scoreX100 = (fulfillment: CalibrationFulfillment): number => Math.round(FULFILLMENT_SCORE[fulfillment] * 100);

const isKnownFulfillment = (value: unknown): value is CalibrationFulfillment =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(FULFILLMENT_SCORE, value);

/**
 * Computes I_s. `null` if there are no samples. An invalid sample (non-integer Confidence or outside
 * 0–100, unknown Fulfillment) throws a content-free `RangeError`: the database already prevents it with CHECK.
 */
export function computeOverconfidenceIndex(samples: readonly CalibrationSample[]): OverconfidenceIndex | null {
  const n = samples.length;
  if (n === 0) return null;
  let confidenceSum = 0;
  let fulfillmentSum = 0;
  for (const sample of samples) {
    const { initialConfidence, fulfillment } = sample;
    if (!Number.isInteger(initialConfidence) || initialConfidence < 0 || initialConfidence > 100) {
      throw new RangeError('invalid_initial_confidence');
    }
    if (!isKnownFulfillment(fulfillment)) {
      throw new RangeError('invalid_fulfillment');
    }
    confidenceSum += initialConfidence;
    fulfillmentSum += scoreX100(fulfillment);
  }
  const meanConfidence = confidenceSum / (100 * n);
  const meanFulfillment = fulfillmentSum / (100 * n);
  return {
    reviewCount: n,
    meanConfidence,
    meanFulfillment,
    index: meanConfidence - meanFulfillment,
    provisional: n < PROVISIONAL_THRESHOLD,
  };
}
