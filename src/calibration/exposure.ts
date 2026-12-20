/**
 * Exposure summary (`calibration-by-exposure`, D3). Pure TypeScript: no `@/db`, no Clock, no `Date`,
 * no React. Counts, over the revealed Reviews, how many recorded the Actual Loss and, of those, how
 * many kept it within the sealed L_max (Downside Check `held`), exceeded it or could not be compared,
 * and how many had an unexpected benefit. Counts only: never rates, `%` or weighted losses
 * (`docs/domain-model.md`). The Downside Check itself is derived by the caller with `@/review`.
 */
import type { DownsideCheck } from '@/review';

import { PROVISIONAL_THRESHOLD } from './overconfidence';

/** A revealed Review's exposure; `null` = recorded before v11 (no Actual Loss). */
export type ExposureSample = { downside: DownsideCheck; unexpectedGain: boolean } | null;

export interface ExposureSummary {
  /** Reviews that recorded the Actual Loss and the unexpected benefit. */
  recordedCount: number;
  /** Reviews recorded before v11 (they still count in the Overconfidence Index). */
  notRecordedCount: number;
  held: number;
  exceeded: number;
  notComparable: number;
  unexpectedGain: number;
  /** `recordedCount < PROVISIONAL_THRESHOLD`. */
  provisional: boolean;
}

const DOWNSIDE_KEYS = {
  held: 'held',
  exceeded: 'exceeded',
  not_comparable: 'notComparable',
} as const satisfies Record<DownsideCheck, keyof ExposureSummary>;

const isKnownDownside = (value: unknown): value is DownsideCheck =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(DOWNSIDE_KEYS, value);

/**
 * Counts the exposure of the samples. An unknown `downside` or a non-boolean `unexpectedGain`
 * throws a content-free `RangeError`. Invariants: `held + exceeded + notComparable = recordedCount`,
 * `unexpectedGain ≤ recordedCount`, `recordedCount + notRecordedCount = samples.length`.
 */
export function computeExposureSummary(samples: readonly ExposureSample[]): ExposureSummary {
  const counts = { held: 0, exceeded: 0, notComparable: 0 };
  let recordedCount = 0;
  let notRecordedCount = 0;
  let unexpectedGain = 0;
  for (const sample of samples) {
    if (sample === null) {
      notRecordedCount += 1;
      continue;
    }
    if (!isKnownDownside(sample.downside)) throw new RangeError('invalid_downside');
    if (typeof sample.unexpectedGain !== 'boolean') throw new RangeError('invalid_unexpected_gain');
    recordedCount += 1;
    counts[DOWNSIDE_KEYS[sample.downside]] += 1;
    if (sample.unexpectedGain) unexpectedGain += 1;
  }
  return {
    recordedCount,
    notRecordedCount,
    held: counts.held,
    exceeded: counts.exceeded,
    notComparable: counts.notComparable,
    unexpectedGain,
    provisional: recordedCount < PROVISIONAL_THRESHOLD,
  };
}
