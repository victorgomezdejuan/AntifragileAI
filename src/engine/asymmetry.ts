/**
 * Regla 2 del Motor Heurístico (Asimetría): Perfil de Asimetría convexo / lineal / cóncavo por
 * Opción a partir de hechos declarados (riesgo de Ruina, L_max acotada o no, Upside abierto o
 * acotado). Riesgo de Ruina o L_max no acotada -> cóncavo; L_max acotada sin Ruina y Upside
 * abierto -> convexo; Upside acotado -> lineal. Ante la duda (`null`), el peor perfil compatible
 * con los hechos declarados. Toda Opción cóncava genera un Aviso. Sin cifras ni probabilidades.
 * Pura y determinista: no muta la entrada, sin reloj, azar ni IO. Independiente de la regla 1.
 */
import { EngineInputError } from './errors';
import {
  BOUNDEDNESS_VALUES,
  UPSIDE_SHAPE_VALUES,
  type HechosExtraidos,
  type OptionFacts,
} from './facts';
import { createDuplicateGuard, isOneOf, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type AsymmetryProfile = 'convex' | 'linear' | 'concave';

export type AsymmetryReason =
  // cóncavo firme
  | 'ruin_risk'
  | 'l_max_unbounded'
  // cóncavo por duda
  | 'ruin_risk_unknown'
  | 'l_max_unknown'
  // base de lineal/convexo
  | 'no_ruin_risk'
  | 'l_max_bounded'
  // convexo / lineal / lineal por duda
  | 'upside_open'
  | 'upside_bounded'
  | 'upside_unknown';

export interface OptionAsymmetry {
  readonly optionId: number;
  readonly profile: AsymmetryProfile;
  /** Algún modo de completar los hechos desconocidos daría un perfil estrictamente mejor. */
  readonly byDoubt: boolean;
  /** Orden canónico (Ruina, L_max, Upside), sin duplicados, nunca vacío. */
  readonly reasons: readonly AsymmetryReason[];
}

export interface AsymmetryWarning {
  readonly code: 'concave_profile';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface AsymmetryEvaluation {
  readonly engineVersion: string;
  /** Mismo orden que la entrada. */
  readonly options: readonly OptionAsymmetry[];
  /** Un Aviso por cada Opción cóncava, en el orden de entrada. */
  readonly warnings: readonly AsymmetryWarning[];
}

/** Valida en tiempo de ejecución los campos que usa la regla 2 (la entrada puede venir de JSON). */
function validateAsymmetryOption(facts: unknown): asserts facts is OptionFacts {
  const { ruinRisk, lMax, upside } = validateOptionBase(facts);
  if (ruinRisk !== null && typeof ruinRisk !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'ruinRisk');
  }
  if (lMax === null || typeof lMax !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'lMax');
  }
  const { boundedness } = lMax as Record<string, unknown>;
  if (boundedness !== null && !isOneOf(BOUNDEDNESS_VALUES, boundedness)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.boundedness');
  }
  if (upside === null || typeof upside !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'upside');
  }
  const { shape } = upside as Record<string, unknown>;
  if (shape !== null && !isOneOf(UPSIDE_SHAPE_VALUES, shape)) {
    throw new EngineInputError('invalid_fact_value', 'upside.shape');
  }
}

/** Perfil de Asimetría de una Opción según la regla 2. Lanza `EngineInputError` si no es válida. */
export function classifyOptionAsymmetry(facts: OptionFacts): OptionAsymmetry {
  validateAsymmetryOption(facts);
  const { optionId, ruinRisk } = facts;
  const boundedness = facts.lMax.boundedness;
  const shape = facts.upside.shape;
  const concaveReasons: AsymmetryReason[] = [];

  if (ruinRisk === true) concaveReasons.push('ruin_risk');
  else if (ruinRisk === null) concaveReasons.push('ruin_risk_unknown');

  if (boundedness === 'unbounded') concaveReasons.push('l_max_unbounded');
  else if (boundedness === null) concaveReasons.push('l_max_unknown');

  if (concaveReasons.length > 0) {
    // Cóncavo: el Upside no influye. Es por duda si ningún motivo es firme.
    const firm = concaveReasons.includes('ruin_risk') || concaveReasons.includes('l_max_unbounded');
    return { optionId, profile: 'concave', byDoubt: !firm, reasons: concaveReasons };
  }

  // Sin Ruina y L_max acotada: decide la forma del Upside.
  if (shape === 'open') {
    return {
      optionId,
      profile: 'convex',
      byDoubt: false,
      reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_open'],
    };
  }
  if (shape === 'bounded') {
    return {
      optionId,
      profile: 'linear',
      byDoubt: false,
      reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_bounded'],
    };
  }
  // Upside desconocido: nunca convexo.
  return {
    optionId,
    profile: 'linear',
    byDoubt: true,
    reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_unknown'],
  };
}

/**
 * Perfil de Asimetría de cada Opción recibida (incluido el statu quo) y un Aviso por cada Opción
 * cóncava. Solo evalúa Hechos confirmados por el usuario. No hay perfil agregado del Dilema.
 */
export function classifyAsymmetry(hechos: HechosExtraidos): AsymmetryEvaluation {
  validateEnvelope(hechos);

  const checkDuplicate = createDuplicateGuard();
  const options = hechos.options.map((facts) => {
    const result = classifyOptionAsymmetry(facts);
    checkDuplicate(result.optionId);
    return result;
  });

  const warnings: AsymmetryWarning[] = options
    .filter((o) => o.profile === 'concave')
    .map((o) => ({ code: 'concave_profile', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, warnings };
}
