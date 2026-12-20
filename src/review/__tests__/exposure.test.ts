// review-exposure-outcome (D4/D5): the Downside Check is a pure, exhaustive table over the five
// Actual Loss values and the four sealed sizes, and the sealed size is read defensively from the
// sealed Facts JSON (never throws).
import type { ActualLoss } from '@/db';

import {
  ACTUAL_LOSS_VALUES,
  compareLossWithLMax,
  sealedLMaxMagnitude,
  type DownsideCheck,
  type SealedLMaxMagnitude,
} from '../exposure';

describe('compareLossWithLMax (D4)', () => {
  const TABLE: Record<ActualLoss, Record<'low' | 'medium' | 'high' | 'null', DownsideCheck>> = {
    none: { low: 'held', medium: 'held', high: 'held', null: 'held' },
    small: { low: 'held', medium: 'held', high: 'held', null: 'not_comparable' },
    medium: { low: 'exceeded', medium: 'held', high: 'held', null: 'not_comparable' },
    large: { low: 'exceeded', medium: 'exceeded', high: 'held', null: 'not_comparable' },
    unrecoverable: { low: 'exceeded', medium: 'exceeded', high: 'exceeded', null: 'exceeded' },
  };
  const MAGNITUDES: (SealedLMaxMagnitude | null)[] = ['low', 'medium', 'high', null];

  it('lists the five losses in UI order', () => {
    expect(ACTUAL_LOSS_VALUES).toEqual(['none', 'small', 'medium', 'large', 'unrecoverable']);
  });

  it.each(ACTUAL_LOSS_VALUES.flatMap((loss) => MAGNITUDES.map((magnitude) => [loss, magnitude] as const)))(
    'loss %s against sealed size %s',
    (loss, magnitude) => {
      expect(compareLossWithLMax(loss, magnitude)).toBe(TABLE[loss][magnitude ?? 'null']);
    },
  );

  it('covers the full 5 × 4 table (20 cells) with the expected totals', () => {
    const results = ACTUAL_LOSS_VALUES.flatMap((loss) => MAGNITUDES.map((magnitude) => compareLossWithLMax(loss, magnitude)));
    expect(results).toHaveLength(20);
    expect(results.filter((r) => r === 'held')).toHaveLength(10);
    expect(results.filter((r) => r === 'exceeded')).toHaveLength(7);
    expect(results.filter((r) => r === 'not_comparable')).toHaveLength(3);
  });
});

describe('sealedLMaxMagnitude (D5)', () => {
  const facts = (lMax: unknown, optionId = 2) => ({
    options: [
      { optionId: 1, lMax: { text: '', boundedness: 'bounded', magnitude: 'high' } },
      { optionId, lMax },
    ],
    candidateAssumptions: [],
    confirmedByUser: true,
  });

  it('reads the size of the chosen Option only', () => {
    expect(sealedLMaxMagnitude(facts({ text: 'x', boundedness: 'bounded', magnitude: 'low' }), 2)).toBe('low');
    expect(sealedLMaxMagnitude(facts({ text: 'x', boundedness: 'bounded', magnitude: 'medium' }), 2)).toBe('medium');
    expect(sealedLMaxMagnitude(facts({ text: 'x', boundedness: null, magnitude: 'high' }), 2)).toBe('high');
    expect(sealedLMaxMagnitude(facts({ text: 'x', boundedness: 'bounded', magnitude: 'low' }), 1)).toBe('high');
  });

  it.each([
    ['another Option id', facts({ text: 'x', boundedness: 'bounded', magnitude: 'low' }), 9],
    ['missing lMax', { options: [{ optionId: 2 }] }, 2],
    ['null magnitude (Canica, "I don\'t know")', facts({ text: '', boundedness: 'bounded', magnitude: null }), 2],
    ['unbounded L_max', facts({ text: 'x', boundedness: 'unbounded', magnitude: 'low' }), 2],
    ['unknown value', facts({ text: 'x', boundedness: 'bounded', magnitude: 'huge' }), 2],
    ['numeric value', facts({ text: 'x', boundedness: 'bounded', magnitude: 1 }), 2],
    ['lMax as a string', facts('low'), 2],
    ['options not an array', { options: 'x' }, 2],
    ['null', null, 2],
    ['a string', 'facts', 2],
    ['an array', [{ optionId: 2, lMax: { magnitude: 'low' } }], 2],
    ['a number', 42, 2],
    ['undefined', undefined, 2],
  ])('%s → null, never throws', (_label, sealed, optionId) => {
    expect(() => sealedLMaxMagnitude(sealed, optionId)).not.toThrow();
    expect(sealedLMaxMagnitude(sealed, optionId)).toBeNull();
  });
});
