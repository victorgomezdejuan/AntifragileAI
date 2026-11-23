// Tipos y constantes de Hechos Extraídos y versión del Motor.
import type { ReversibilityClass as DbReversibilityClass } from '@/db/records';
import {
  ENGINE_VERSION,
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  type ReversibilityClass,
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
  });

  it('ENGINE_VERSION es semver y vale 0.1.0', () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ENGINE_VERSION).toBe('0.1.0');
  });
});
