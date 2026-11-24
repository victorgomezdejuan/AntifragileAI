/**
 * Regla 3 del Motor Heurístico (Barbell): Señal Barbell por Opción "intermedia", es decir, con
 * L_max acotada pero no pequeña (magnitud `medium` o `high`) y Upside acotado: el "centro
 * moderado" que conviene partir en un núcleo ultra-seguro y una apuesta pequeña convexa.
 * Ante la duda (`null`) se emite la Señal si alguna forma de completar los hechos desconocidos la
 * dispararía (nunca se pierde un aviso de prudencia por duda). Barbell a nivel de decisión, nunca
 * de cartera: la Señal es estructural, sin cifras de reparto (el "~90/10" es texto de la UI).
 * Pura y determinista: no muta la entrada, sin reloj, azar ni IO. Independiente de R1 y R2.
 */
import { EngineInputError } from './errors';
import {
  BOUNDEDNESS_VALUES,
  LEVEL_VALUES,
  UPSIDE_SHAPE_VALUES,
  type HechosExtraidos,
  type OptionFacts,
} from './facts';
import { createDuplicateGuard, isOneOf, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type BarbellReason =
  // L_max acotada o no
  | 'l_max_bounded'
  | 'l_max_unbounded'
  | 'l_max_unknown'
  // magnitud de L_max (solo si L_max no es no acotada)
  | 'l_max_magnitude_low'
  | 'l_max_magnitude_medium'
  | 'l_max_magnitude_high'
  | 'l_max_magnitude_unknown'
  // forma del Upside
  | 'upside_bounded'
  | 'upside_open'
  | 'upside_unknown';

export interface OptionBarbell {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (L_max acotada, magnitud, Upside), sin duplicados, nunca vacío. */
  readonly reasons: readonly BarbellReason[];
}

export interface BarbellSignal {
  readonly code: 'barbell';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface BarbellEvaluation {
  readonly engineVersion: string;
  /** Mismo orden que la entrada. */
  readonly options: readonly OptionBarbell[];
  /** Una Señal por cada Opción con `signal`, en el orden de entrada. */
  readonly signals: readonly BarbellSignal[];
}

/** Valida en tiempo de ejecución los campos que usa la regla 3 (la entrada puede venir de JSON). */
function validateBarbellOption(facts: unknown): asserts facts is OptionFacts {
  const { lMax, upside } = validateOptionBase(facts);
  if (lMax === null || typeof lMax !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'lMax');
  }
  const { boundedness, magnitude } = lMax as Record<string, unknown>;
  if (boundedness !== null && !isOneOf(BOUNDEDNESS_VALUES, boundedness)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.boundedness');
  }
  if (magnitude !== null && !isOneOf(LEVEL_VALUES, magnitude)) {
    throw new EngineInputError('invalid_fact_value', 'lMax.magnitude');
  }
  if (upside === null || typeof upside !== 'object') {
    throw new EngineInputError('invalid_fact_value', 'upside');
  }
  const { shape } = upside as Record<string, unknown>;
  if (shape !== null && !isOneOf(UPSIDE_SHAPE_VALUES, shape)) {
    throw new EngineInputError('invalid_fact_value', 'upside.shape');
  }
}

/** Señal Barbell de una Opción según la regla 3. Lanza `EngineInputError` si no es válida. */
export function classifyOptionBarbell(facts: OptionFacts): OptionBarbell {
  validateBarbellOption(facts);
  const { optionId } = facts;
  const boundedness = facts.lMax.boundedness;
  const magnitude = facts.lMax.magnitude;
  const shape = facts.upside.shape;

  // Hechos declarados que excluyen la Señal (la magnitud de una L_max no acotada no se lee).
  const excluding: BarbellReason[] = [];
  if (boundedness === 'unbounded') excluding.push('l_max_unbounded');
  else if (magnitude === 'low') excluding.push('l_max_magnitude_low');
  if (shape === 'open') excluding.push('upside_open');

  if (excluding.length > 0) {
    return { optionId, signal: false, byDoubt: false, reasons: excluding };
  }

  // Ningún hecho declarado la excluye: Señal, por duda si algún hecho es desconocido.
  const reasons: BarbellReason[] = [
    boundedness === 'bounded' ? 'l_max_bounded' : 'l_max_unknown',
    magnitude === 'medium'
      ? 'l_max_magnitude_medium'
      : magnitude === 'high'
        ? 'l_max_magnitude_high'
        : 'l_max_magnitude_unknown',
    shape === 'bounded' ? 'upside_bounded' : 'upside_unknown',
  ];
  const byDoubt = boundedness === null || magnitude === null || shape === null;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Señal Barbell de cada Opción recibida (incluido el statu quo, sin caso especial) y la lista de
 * Señales en el orden de entrada. Solo evalúa Hechos confirmados por el usuario. Sin agregación
 * al Dilema: "la Opción elegida" la resuelve quien consuma la Señal de esa Opción.
 */
export function classifyBarbell(hechos: HechosExtraidos): BarbellEvaluation {
  validateEnvelope(hechos);

  const checkDuplicate = createDuplicateGuard();
  const options = hechos.options.map((facts) => {
    const result = classifyOptionBarbell(facts);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: BarbellSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'barbell', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
