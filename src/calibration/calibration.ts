/**
 * Calibration (`overconfidence-index`, no React). Reads the samples of the **revealed** Reviews
 * (`listRevealedCalibrationSamples`, the only read) and derives the Overconfidence Index every time
 * (never persisted or cached). Returns the closed DTO `CalibrationView` (D5): aggregates only,
 * never ids, texts, dates or per-Decision data. No writes and no Clock.
 */
import { createBlindReviewRepository, type SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { computeOverconfidenceIndex, type OverconfidenceIndex } from './overconfidence';

export type CalibrationDirection = 'over' | 'under' | 'none';

/** Closed view of the Calibration tab (D5). Figures in points out of 100 (D4), no `%`. */
export type CalibrationView =
  | { status: 'empty' }
  | {
      status: 'ready';
      reviewCount: number;
      provisional: boolean;
      /** Rounded mean confidence, 0–100. */
      confidencePoints: number;
      /** Rounded mean fulfillment, 0–100. */
      fulfillmentPoints: number;
      /** `confidencePoints − fulfillmentPoints` (the visible subtraction adds up), −100–100. */
      indexPoints: number;
      direction: CalibrationDirection;
    };

/** The repository requires a Clock, but this reader does not use it. */
const UNUSED_CLOCK: Clock = { now: () => new Date(0) };

/** Direction by sign only (D4), no thresholds. */
const DIRECTION_BY_SIGN: Record<number, CalibrationDirection> = { 1: 'over', 0: 'none', [-1]: 'under' };

const toPoints = (mean: number): number => {
  // `toFixed(9)` absorbs the floating-point error of `sum / (100·n) · 100` (e.g. 0.145 · 100 =
  // 14.499…): the means are rationals with denominator ≤ 100·n, so an exact .5 rounds up.
  const points = Math.round(Number((mean * 100).toFixed(9)));
  return points === 0 ? 0 : points; // normalizes -0
};

/** Converts the index into the view (D4): rounded means and I_s as their difference. */
export function toCalibrationView(index: OverconfidenceIndex | null): CalibrationView {
  if (index === null) return { status: 'empty' };
  const confidencePoints = toPoints(index.meanConfidence);
  const fulfillmentPoints = toPoints(index.meanFulfillment);
  const diff = confidencePoints - fulfillmentPoints;
  const indexPoints = diff === 0 ? 0 : diff;
  const direction = DIRECTION_BY_SIGN[Math.sign(indexPoints)];
  return {
    status: 'ready',
    reviewCount: index.reviewCount,
    provisional: index.provisional,
    confidencePoints,
    fulfillmentPoints,
    indexPoints,
    direction,
  };
}

/** Reads the revealed Reviews and returns the view. May throw (the screen shows the error without logging it). */
export async function loadCalibration(db: SqlDatabase): Promise<CalibrationView> {
  const samples = await createBlindReviewRepository(db, UNUSED_CLOCK).listRevealedCalibrationSamples();
  return toCalibrationView(computeOverconfidenceIndex(samples));
}
