/**
 * Hechos Extraídos: entrada canónica del Motor Heurístico.
 * TypeScript puro, sin dependencias. Desconocido = `null` ("no declarado / no lo sé"):
 * el Motor nunca lo sustituye por un valor por defecto.
 * Todos los campos son estables: los de R1 (reversibilidad, coste, Ruina), los de R2
 * (`lMax.boundedness`, `upside.shape`), el de R3 (`lMax.magnitude`), los de R4 (`addsComplexity`,
 * `subtractiveAlternativeExists`), los de R5 (`reliesOnUntestedNovelty`,
 * `longStandingAlternativeExists`) y los de R6 (`affectsOthers`, `reliesOnAdviceWithoutSkin`).
 * `ruinDomains` es informativo.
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
/** L_max acotada o no (R2). */
export const BOUNDEDNESS_VALUES = ['bounded', 'unbounded'] as const;
/** Upside abierto o acotado (R2). */
export const UPSIDE_SHAPE_VALUES = ['open', 'bounded'] as const;

export type Reversibility = (typeof REVERSIBILITY_VALUES)[number];
export type Level = (typeof LEVEL_VALUES)[number];
export type RuinDomain = (typeof RUIN_DOMAIN_VALUES)[number];
/** L_max acotada o no. */
export type Boundedness = (typeof BOUNDEDNESS_VALUES)[number];
export type UpsideShape = (typeof UPSIDE_SHAPE_VALUES)[number];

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
  /**
   * `boundedness`: R2 y R3 (estable). `magnitude`: R3 (estable, Barbell); relativa a la situación
   * del usuario: `low` = se absorbe sin consecuencias relevantes, `medium` = duele pero se
   * recupera, `high` = importante pero acotada y recuperable.
   * `text` es contenido del usuario: el Motor no lo lee.
   */
  readonly lMax: {
    readonly text: string;
    readonly boundedness: Boundedness | null;
    readonly magnitude: Level | null;
  };
  /** `shape`: R2 y R3 (estable). `text` es contenido del usuario: el Motor no lo lee. */
  readonly upside: { readonly text: string; readonly shape: UpsideShape | null };
  /**
   * R6 (estable): las consecuencias de la Opción recaen sobre otras personas y el decisor no las
   * asume en medida comparable (decide por otros o recomienda sin arriesgar nada) → `true`; el
   * decisor asume las consecuencias que impone, o nadie más se ve afectado → `false`; no declarado
   * → `null`. Que la decisión "afecte" a otros no basta si el decisor comparte el riesgo.
   */
  readonly affectsOthers: boolean | null;
  /**
   * R6 (estable): la Opción se basa en consejo o recomendación de alguien que no asume
   * consecuencias si sale mal (`true`), no se basa en un consejo así (`false`), no declarado
   * (`null`). El Motor no nombra al asesor.
   */
  readonly reliesOnAdviceWithoutSkin: boolean | null;
  /**
   * R5 (estable): el resultado de la Opción depende de algo nuevo (herramienta, método, proveedor,
   * idea, producto) sin historial de supervivencia en usos comparables (`true`), no depende de
   * nada así (`false`), no declarado (`null`). Cualitativo: sin antigüedad, años ni fechas.
   */
  readonly reliesOnUntestedNovelty: boolean | null;
  /**
   * R5 (estable): existe una práctica longeva equivalente (persigue el mismo objetivo y ha
   * sobrevivido largo tiempo en uso) que la Opción desplaza o podría sustituir. Se declara en la
   * Opción que se apoya en la novedad; el Motor no mira otras Opciones ni el statu quo.
   */
  readonly longStandingAlternativeExists: boolean | null;
  /**
   * R4 (estable): la Opción añade complejidad, compromisos, dependencias o puntos únicos de fallo
   * respecto a la situación actual (`true`), no los añade (`false`), no declarado (`null`).
   */
  readonly addsComplexity: boolean | null;
  /**
   * R4 (estable): existe una vía por sustracción para esta Opción (quitar un gasto, dependencia,
   * compromiso o punto único de fallo que persigue el mismo objetivo o reduce la vulnerabilidad
   * antes de o en lugar de la Opción), incluido "mantener el statu quo con una eliminación".
   * Se declara en la Opción que añade complejidad; el Motor no mira otras Opciones.
   */
  readonly subtractiveAlternativeExists: boolean | null;
}

export interface HechosExtraidos {
  readonly options: readonly OptionFacts[];
  /** Supuestos candidatos (texto del usuario; el Motor no lo lee). */
  readonly candidateAssumptions: readonly string[];
  readonly confirmedByUser: boolean;
}
