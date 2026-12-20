/**
 * Calibration (`overconfidence-index`, no React). Reads the samples of the **revealed** Reviews
 * (`listRevealedCalibrationSamples`, the only read) and derives the Overconfidence Index every time
 * (never persisted or cached). `calibration-by-exposure` adds the index per class (Canica, Ventana)
 * and the exposure counts, with the Downside Check derived by `@/review`'s single rule. Returns the
 * closed DTO `CalibrationView` (D5): aggregates only, never ids, texts, dates or per-Decision data.
 * No writes and no Clock.
 */
import { createBlindReviewRepository, type CalibrationSampleRow, type SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';
import { compareLossWithLMax, sealedLMaxMagnitude } from '@/review';

import { computeExposureSummary, type ExposureSample, type ExposureSummary } from './exposure';
import { computeOverconfidenceIndex, type OverconfidenceIndex } from './overconfidence';

export type CalibrationDirection = 'over' | 'under' | 'none';

/** Figures of one Overconfidence Index in points out of 100 (D4), no `%`. */
export interface IndexPointsView {
  reviewCount: number;
  provisional: boolean;
  /** Rounded mean confidence, 0–100. */
  confidencePoints: number;
  /** Rounded mean fulfillment, 0–100. */
  fulfillmentPoints: number;
  /** `confidencePoints − fulfillmentPoints` (the visible subtraction adds up), −100–100. */
  indexPoints: number;
  direction: CalibrationDirection;
}

/** Index of one class (`calibration-by-exposure`, D5): empty with no revealed Review of that class. */
export type ClassIndexView = { status: 'empty' } | ({ status: 'ready' } & IndexPointsView);

/** Closed view of the Calibration tab (D5). */
export type CalibrationView =
  | { status: 'empty' }
  | ({
      status: 'ready';
      byClass: { canica: ClassIndexView; ventana: ClassIndexView };
      exposure: ExposureSummary;
    } & IndexPointsView);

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

/** Rounded means and I_s as their difference (D4). */
function toIndexPoints(index: OverconfidenceIndex): IndexPointsView {
  const confidencePoints = toPoints(index.meanConfidence);
  const fulfillmentPoints = toPoints(index.meanFulfillment);
  const diff = confidencePoints - fulfillmentPoints;
  const indexPoints = diff === 0 ? 0 : diff;
  const direction = DIRECTION_BY_SIGN[Math.sign(indexPoints)];
  return {
    reviewCount: index.reviewCount,
    provisional: index.provisional,
    confidencePoints,
    fulfillmentPoints,
    indexPoints,
    direction,
  };
}

/** Converts an index into a class view (`calibration-by-exposure`, D5). */
export function toClassIndexView(index: OverconfidenceIndex | null): ClassIndexView {
  return index === null ? { status: 'empty' } : { status: 'ready', ...toIndexPoints(index) };
}

/** Converts the overall index, the class views and the exposure counts into the view (D4, D5). */
export function toCalibrationView(
  index: OverconfidenceIndex | null,
  extra: { byClass: { canica: ClassIndexView; ventana: ClassIndexView }; exposure: ExposureSummary },
): CalibrationView {
  if (index === null) return { status: 'empty' };
  return { status: 'ready', ...toIndexPoints(index), byClass: extra.byClass, exposure: extra.exposure };
}

/**
 * D4: exposure of one sample. Legacy (pre-v11) rows → `null`. The sealed Facts are reduced to the
 * L_max size here and go no further.
 */
function toExposureSample(sample: CalibrationSampleRow): ExposureSample {
  if (sample.actualLoss === null || typeof sample.unexpectedGain !== 'boolean') return null;
  const magnitude = sealedLMaxMagnitude(sample.sealedFacts, sample.chosenOptionId);
  return { downside: compareLossWithLMax(sample.actualLoss, magnitude), unexpectedGain: sample.unexpectedGain };
}

/** Reads the revealed Reviews and returns the view. May throw (the screen shows the error without logging it). */
export async function loadCalibration(db: SqlDatabase): Promise<CalibrationView> {
  const samples = await createBlindReviewRepository(db, UNUSED_CLOCK).listRevealedCalibrationSamples();
  const overall = computeOverconfidenceIndex(samples);
  if (overall === null) return { status: 'empty' };
  const ofClass = (reversibilityClass: 'canica' | 'ventana') =>
    toClassIndexView(computeOverconfidenceIndex(samples.filter((sample) => sample.reversibilityClass === reversibilityClass)));
  return toCalibrationView(overall, {
    byClass: { canica: ofClass('canica'), ventana: ofClass('ventana') },
    exposure: computeExposureSummary(samples.map(toExposureSample)),
  });
}
