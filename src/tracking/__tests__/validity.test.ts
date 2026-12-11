import type { AssumptionState, AssumptionWeight } from '@/db';

import { deriveValidity, VALIDITY_VALUES, type Validity } from '../validity';

const a = (weight: AssumptionWeight, state: AssumptionState) => ({ weight, state });

describe('deriveValidity (active-decisions-list, D2)', () => {
  it('expone los tres valores en orden', () => {
    expect(VALIDITY_VALUES).toEqual(['fresh', 'aging', 'stale']);
  });

  it.each<[string, ReturnType<typeof a>[], Validity]>([
    ['todos intactos', [a('key', 'intact'), a('secondary', 'intact')], 'fresh'],
    ['Secundario debilitado', [a('key', 'intact'), a('secondary', 'weakened')], 'aging'],
    ['Clave debilitado', [a('key', 'weakened'), a('secondary', 'intact')], 'aging'],
    ['Secundario roto', [a('key', 'intact'), a('secondary', 'broken')], 'aging'],
    ['Clave roto', [a('key', 'broken'), a('secondary', 'intact')], 'stale'],
    ['Clave roto + Secundario debilitado', [a('key', 'broken'), a('secondary', 'weakened')], 'stale'],
    ['Clave roto entre varios Clave intactos', [a('key', 'intact'), a('key', 'intact'), a('key', 'broken')], 'stale'],
    ['Secundarios rotos y debilitados sin Clave roto', [a('key', 'intact'), a('secondary', 'broken'), a('secondary', 'weakened')], 'aging'],
    ['lista vacía (vacuamente todos intactos)', [], 'fresh'],
  ])('%s -> %s', (_name, assumptions, expected) => {
    expect(deriveValidity(assumptions)).toBe(expected);
  });

  it('no muta la entrada', () => {
    const input = Object.freeze([Object.freeze(a('key', 'broken'))]);
    expect(deriveValidity(input)).toBe('stale');
  });
});
