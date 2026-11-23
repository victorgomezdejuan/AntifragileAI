/**
 * Hechos Extraídos: entrada canónica del Motor Heurístico.
 * TypeScript puro, sin dependencias. Desconocido = `null` ("no declarado / no lo sé"):
 * el Motor nunca lo sustituye por un valor por defecto.
 * Los campos de R2–R6 son provisionales; los de R1 (reversibilidad, coste, Ruina) son estables.
 */

export const REVERSIBILITY_VALUES = ['yes', 'partial', 'no'] as const;
export const LEVEL_VALUES = ['low', 'medium', 'high'] as const;
export const RUIN_DOMAIN_VALUES = [
  'health',
  'finances',
  'reputation',
  'relationships',
  'legal',
] as const;

export type Reversibility = (typeof REVERSIBILITY_VALUES)[number];
export type Level = (typeof LEVEL_VALUES)[number];
export type RuinDomain = (typeof RUIN_DOMAIN_VALUES)[number];
/** L_max acotada o no. */
export type Boundedness = 'bounded' | 'unbounded';
export type UpsideShape = 'open' | 'bounded';

export interface OptionFacts {
  /** Id de la Opción (entero > 0, único en el Dilema). */
  readonly optionId: number;
  readonly isStatusQuo: boolean;
  /** R1. */
  readonly reversibility: Reversibility | null;
  /** R1. */
  readonly reversalCost: Level | null;
  /** R1 (y R2). */
  readonly ruinRisk: boolean | null;
  /** Informativo: R1 lo valida pero no lo usa para clasificar. */
  readonly ruinDomains: readonly RuinDomain[];
  /** R2, R3 (provisional). `text` es contenido del usuario: el Motor no lo lee. */
  readonly lMax: {
    readonly text: string;
    readonly boundedness: Boundedness | null;
    readonly magnitude: Level | null;
  };
  /** R2, R3 (provisional). `text` es contenido del usuario: el Motor no lo lee. */
  readonly upside: { readonly text: string; readonly shape: UpsideShape | null };
  /** R6 (provisional): afectados distintos del decisor. */
  readonly affectsOthers: boolean | null;
  /** R6 (provisional). */
  readonly reliesOnAdviceWithoutSkin: boolean | null;
  /** R5 (provisional). */
  readonly reliesOnUntestedNovelty: boolean | null;
  /** R5 (provisional). */
  readonly longStandingAlternativeExists: boolean | null;
  /** R4 (provisional). */
  readonly addsComplexity: boolean | null;
  /** R4 (provisional). */
  readonly subtractiveAlternativeExists: boolean | null;
}

export interface HechosExtraidos {
  readonly options: readonly OptionFacts[];
  /** Supuestos candidatos (texto del usuario; el Motor no lo lee). */
  readonly candidateAssumptions: readonly string[];
  readonly confirmedByUser: boolean;
}
