// Extracted Facts types and constants and Engine version.
import type { ReversibilityClass as DbReversibilityClass } from '@/db/records';
import {
  BOUNDEDNESS_VALUES,
  ENGINE_VERSION,
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  UPSIDE_SHAPE_VALUES,
  type Boundedness,
  type ReversibilityClass,
  type UpsideShape,
} from '@/engine';

// Mutual assignability (checked by the typecheck): the Engine class and the persisted one match.
const engineToDb = (value: ReversibilityClass): DbReversibilityClass => value;
const dbToEngine = (value: DbReversibilityClass): ReversibilityClass => value;

describe('Extracted Facts', () => {
  it('ReversibilityClass from the Engine and from @/db/records are the same set', () => {
    expect(engineToDb('ventana')).toBe('ventana');
    expect(dbToEngine('canica')).toBe('canica');
  });

  it('category constants', () => {
    expect(REVERSIBILITY_VALUES).toEqual(['yes', 'partial', 'no']);
    expect(LEVEL_VALUES).toEqual(['low', 'medium', 'high']);
    expect(RUIN_DOMAIN_VALUES).toEqual(['health', 'finances', 'reputation', 'relationships', 'legal']);
    expect(BOUNDEDNESS_VALUES).toEqual(['bounded', 'unbounded']);
    expect(UPSIDE_SHAPE_VALUES).toEqual(['open', 'bounded']);
  });

  it('Boundedness and UpsideShape are derived from their constants', () => {
    const boundedness: readonly Boundedness[] = BOUNDEDNESS_VALUES;
    const shapes: readonly UpsideShape[] = UPSIDE_SHAPE_VALUES;
    expect(boundedness).toHaveLength(2);
    expect(shapes).toHaveLength(2);
  });

  it('ENGINE_VERSION is semver and equals 0.10.0', () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ENGINE_VERSION).toBe('0.10.0');
  });
});
