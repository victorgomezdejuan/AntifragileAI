/**
 * Regla 1 del Motor Heurístico (Reversibilidad): Ventana o Canica.
 * Canica solo con hechos positivos: reversibilidad sí/parcial, sin riesgo de Ruina y coste de
 * reversión bajo/medio. Cualquier otro caso (incluido un hecho desconocido) -> Ventana.
 * Pura y determinista: no muta la entrada, sin reloj, azar ni IO.
 */
import { EngineInputError } from './errors';
import {
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  type HechosExtraidos,
  type OptionFacts,
} from './facts';
import { ENGINE_VERSION } from './version';

export type ReversibilityClass = 'ventana' | 'canica';

export type ReversibilityReason =
  // disparadores firmes
  | 'irreversible'
  | 'ruin_risk'
  | 'reversal_cost_high'
  // duda
  | 'reversibility_unknown'
  | 'ruin_risk_unknown'
  | 'reversal_cost_unknown'
  // canica
  | 'reversible'
  | 'partially_reversible'
  | 'reversal_cost_low'
  | 'reversal_cost_medium'
  | 'no_ruin_risk';

export interface OptionReversibility {
  readonly optionId: number;
  readonly class: ReversibilityClass;
  /** Ventana causada solo por hechos desconocidos. */
  readonly byDoubt: boolean;
  /** Orden canónico, sin duplicados, nunca vacío. */
  readonly reasons: readonly ReversibilityReason[];
}

export interface ReversibilityEvaluation {
  readonly engineVersion: string;
  /** Clase del Dilema: Ventana si alguna Opción es Ventana. */
  readonly class: ReversibilityClass;
  /** Ventana y todas sus Opciones Ventana son por duda. */
  readonly byDoubt: boolean;
  /** Mismo orden que la entrada. */
  readonly options: readonly OptionReversibility[];
}

const FIRM_REASONS: readonly ReversibilityReason[] = [
  'irreversible',
  'ruin_risk',
  'reversal_cost_high',
];

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}

/** Valida en tiempo de ejecución los campos que usa la regla 1 (la entrada puede venir de JSON). */
function validateOption(facts: unknown): asserts facts is OptionFacts {
  if (facts === null || typeof facts !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'option');
  }
  const { optionId, reversibility, reversalCost, ruinRisk, ruinDomains } = facts as Record<
    string,
    unknown
  >;
  if (typeof optionId !== 'number' || !Number.isInteger(optionId) || optionId <= 0) {
    throw new EngineInputError('invalid_fact_value', 'optionId');
  }
  if (reversibility !== null && !isOneOf(REVERSIBILITY_VALUES, reversibility)) {
    throw new EngineInputError('invalid_fact_value', 'reversibility');
  }
  if (reversalCost !== null && !isOneOf(LEVEL_VALUES, reversalCost)) {
    throw new EngineInputError('invalid_fact_value', 'reversalCost');
  }
  if (ruinRisk !== null && typeof ruinRisk !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'ruinRisk');
  }
  if (!Array.isArray(ruinDomains) || !ruinDomains.every((d) => isOneOf(RUIN_DOMAIN_VALUES, d))) {
    throw new EngineInputError('invalid_fact_value', 'ruinDomains');
  }
}

/** Clasifica una Opción según la regla 1. Lanza `EngineInputError` si un valor no es válido. */
export function classifyOptionReversibility(facts: OptionFacts): OptionReversibility {
  validateOption(facts);
  const { optionId, reversibility, reversalCost, ruinRisk } = facts;
  const reasons: ReversibilityReason[] = [];

  if (reversibility === 'no') reasons.push('irreversible');
  else if (reversibility === null) reasons.push('reversibility_unknown');

  if (ruinRisk === true) reasons.push('ruin_risk');
  else if (ruinRisk === null) reasons.push('ruin_risk_unknown');

  // Si es irreversible, el coste de reversión no aplica y se ignora.
  if (reversibility !== 'no') {
    if (reversalCost === 'high') reasons.push('reversal_cost_high');
    else if (reversalCost === null) reasons.push('reversal_cost_unknown');
  }

  if (reasons.length > 0) {
    return {
      optionId,
      class: 'ventana',
      byDoubt: !reasons.some((r) => FIRM_REASONS.includes(r)),
      reasons,
    };
  }

  // Sin motivos: reversibilidad yes/partial, coste low/medium y ruinRisk false.
  return {
    optionId,
    class: 'canica',
    byDoubt: false,
    reasons: [
      reversibility === 'yes' ? 'reversible' : 'partially_reversible',
      reversalCost === 'low' ? 'reversal_cost_low' : 'reversal_cost_medium',
      'no_ruin_risk',
    ],
  };
}

/**
 * Clasifica el Dilema: Ventana si alguna Opción recibida (incluido el statu quo) es Ventana.
 * Solo evalúa Hechos confirmados por el usuario. El llamador decide qué Opciones pasa.
 */
export function classifyReversibility(hechos: HechosExtraidos): ReversibilityEvaluation {
  const input: unknown = hechos;
  if (input === null || typeof input !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'hechos');
  }
  if (hechos.confirmedByUser !== true) {
    throw new EngineInputError('facts_not_confirmed');
  }
  if (!Array.isArray(hechos.options) || hechos.options.length === 0) {
    throw new EngineInputError('no_options');
  }

  const seen: number[] = [];
  const options = hechos.options.map((facts) => {
    const result = classifyOptionReversibility(facts);
    if (seen.includes(result.optionId)) {
      throw new EngineInputError('duplicate_option', 'optionId');
    }
    seen.push(result.optionId);
    return result;
  });

  const ventanas = options.filter((o) => o.class === 'ventana');
  const isVentana = ventanas.length > 0;
  return {
    engineVersion: ENGINE_VERSION,
    class: isVentana ? 'ventana' : 'canica',
    byDoubt: isVentana && ventanas.every((o) => o.byDoubt),
    options,
  };
}
