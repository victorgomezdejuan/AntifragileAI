// Tipos y constantes de Hechos Extraídos y versión del Motor.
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

// Asignabilidad mutua (comprobada por el typecheck): la clase del Motor y la persistida coinciden.
const engineToDb = (value: ReversibilityClass): DbReversibilityClass => value;
const dbToEngine = (value: DbReversibilityClass): ReversibilityClass => value;

describe('Hechos Extraídos', () => {
  it('ReversibilityClass del Motor y de @/db/records son el mismo conjunto', () => {
    expect(engineToDb('ventana')).toBe('ventana');
    expect(dbToEngine('canica')).toBe('canica');
  });

  it('constantes de categorías', () => {
    expect(REVERSIBILITY_VALUES).toEqual(['yes', 'partial', 'no']);
    expect(LEVEL_VALUES).toEqual(['low', 'medium', 'high']);
    expect(RUIN_DOMAIN_VALUES).toEqual(['health', 'finances', 'reputation', 'relationships', 'legal']);
    expect(BOUNDEDNESS_VALUES).toEqual(['bounded', 'unbounded']);
    expect(UPSIDE_SHAPE_VALUES).toEqual(['open', 'bounded']);
  });

  it('Boundedness y UpsideShape se derivan de sus constantes', () => {
    const boundedness: readonly Boundedness[] = BOUNDEDNESS_VALUES;
    const shapes: readonly UpsideShape[] = UPSIDE_SHAPE_VALUES;
    expect(boundedness).toHaveLength(2);
    expect(shapes).toHaveLength(2);
  });

  it('ENGINE_VERSION es semver y vale 0.3.0', () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ENGINE_VERSION).toBe('0.3.0');
  });
});
