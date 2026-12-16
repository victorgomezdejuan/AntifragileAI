// blind-review-record (D3): availability derived from `scheduled_for` and the Clock; no upper bound.
import { DAY_MS } from '@/lib/clock';

import { dayNumber, daysUntilAvailable, isReviewAvailable } from '../schedule';

const T = Date.UTC(2026, 10, 20, 10);
const DUE = T + 30 * DAY_MS;

describe('isReviewAvailable (D3)', () => {
  it('day 29 and scheduled_for − 1 ms: not available', () => {
    expect(isReviewAvailable(DUE, null, T + 29 * DAY_MS)).toBe(false);
    expect(isReviewAvailable(DUE, null, DUE - 1)).toBe(false);
  });

  it('exact day 30: available', () => {
    expect(isReviewAvailable(DUE, null, DUE)).toBe(true);
  });

  it('late review (day 430): still available', () => {
    expect(isReviewAvailable(DUE, null, T + 430 * DAY_MS)).toBe(true);
  });

  it('already recorded: never available', () => {
    expect(isReviewAvailable(DUE, DUE, DUE + DAY_MS)).toBe(false);
  });
});

describe('daysUntilAvailable / dayNumber', () => {
  it('counts whole days rounded up until day 30', () => {
    expect(daysUntilAvailable(DUE, T)).toBe(30);
    expect(daysUntilAvailable(DUE, T + 29 * DAY_MS)).toBe(1);
    expect(daysUntilAvailable(DUE, DUE - 1)).toBe(1);
    expect(daysUntilAvailable(DUE, DUE)).toBe(0);
  });

  it('the day since commitment is an integer (floor)', () => {
    expect(dayNumber(T, DUE)).toBe(30);
    expect(dayNumber(T, DUE - 1)).toBe(29);
    expect(dayNumber(T, T + 230 * DAY_MS + 5)).toBe(230);
  });
});
