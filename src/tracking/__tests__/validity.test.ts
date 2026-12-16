import type { AssumptionState, AssumptionWeight } from '@/db';

import { deriveValidity, VALIDITY_VALUES, type Validity } from '../validity';

const a = (weight: AssumptionWeight, state: AssumptionState) => ({ weight, state });

describe('deriveValidity (active-decisions-list, D2)', () => {
  it('exposes the three values in order', () => {
    expect(VALIDITY_VALUES).toEqual(['fresh', 'aging', 'stale']);
  });

  it.each<[string, ReturnType<typeof a>[], Validity]>([
    ['all intact', [a('key', 'intact'), a('secondary', 'intact')], 'fresh'],
    ['Secondary weakened', [a('key', 'intact'), a('secondary', 'weakened')], 'aging'],
    ['Key weakened', [a('key', 'weakened'), a('secondary', 'intact')], 'aging'],
    ['Secondary broken', [a('key', 'intact'), a('secondary', 'broken')], 'aging'],
    ['Key broken', [a('key', 'broken'), a('secondary', 'intact')], 'stale'],
    ['Key broken + Secondary weakened', [a('key', 'broken'), a('secondary', 'weakened')], 'stale'],
    ['Key broken among several intact Keys', [a('key', 'intact'), a('key', 'intact'), a('key', 'broken')], 'stale'],
    ['Secondaries broken and weakened without a broken Key', [a('key', 'intact'), a('secondary', 'broken'), a('secondary', 'weakened')], 'aging'],
    ['empty list (vacuously all intact)', [], 'fresh'],
  ])('%s -> %s', (_name, assumptions, expected) => {
    expect(deriveValidity(assumptions)).toBe(expected);
  });

  it('does not mutate the input', () => {
    const input = Object.freeze([Object.freeze(a('key', 'broken'))]);
    expect(deriveValidity(input)).toBe('stale');
  });
});
