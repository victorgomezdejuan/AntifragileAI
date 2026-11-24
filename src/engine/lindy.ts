/**
 * Regla 5 del Motor Heurístico (Lindy): Señal Lindy por Opción cuando la Opción se apoya en una
 * novedad sin historial (`reliesOnUntestedNovelty`) y existe una práctica longeva equivalente
 * (`longStandingAlternativeExists`), que se declara en la propia Opción. Una novedad sin
 * equivalente longevo no recibe Señal. El Motor no mira otras Opciones ni lee `isStatusQuo`, nunca
 * calcula ni emite edades, años o duraciones, y nunca nombra ni redacta la práctica longeva (eso es
 * texto del usuario/LLM y de la UI).
 * Ante la duda (`null`) se emite la Señal si alguna forma de completar los hechos desconocidos la
 * dispararía (nunca se pierde un aviso de prudencia por duda).
 * Pura y determinista: no muta la entrada, sin reloj, azar ni IO. Independiente de R1–R4.
 */
import { EngineInputError } from './errors';
import type { HechosExtraidos, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type LindyReason =
  // novedad sin historial
  | 'relies_on_novelty'
  | 'no_novelty_reliance'
  | 'relies_on_novelty_unknown'
  // práctica longeva equivalente
  | 'long_standing_alternative'
  | 'no_long_standing_alternative'
  | 'long_standing_alternative_unknown';

export interface OptionLindy {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (novedad, práctica longeva), sin duplicados, nunca vacío. */
  readonly reasons: readonly LindyReason[];
}

export interface LindySignal {
  readonly code: 'lindy';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface LindyEvaluation {
  readonly engineVersion: string;
  /** Mismo orden que la entrada. */
  readonly options: readonly OptionLindy[];
  /** Una Señal por cada Opción con `signal`, en el orden de entrada. */
  readonly signals: readonly LindySignal[];
}

/** Valida en tiempo de ejecución los campos que usa la regla 5 (la entrada puede venir de JSON). */
function validateLindyOption(facts: unknown): asserts facts is OptionFacts {
  const { reliesOnUntestedNovelty, longStandingAlternativeExists } = validateOptionBase(facts);
  if (reliesOnUntestedNovelty !== null && typeof reliesOnUntestedNovelty !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'reliesOnUntestedNovelty');
  }
  if (longStandingAlternativeExists !== null && typeof longStandingAlternativeExists !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'longStandingAlternativeExists');
  }
}

/** Señal Lindy de una Opción según la regla 5. Lanza `EngineInputError` si no es válida. */
export function classifyOptionLindy(facts: OptionFacts): OptionLindy {
  validateLindyOption(facts);
  const { optionId, reliesOnUntestedNovelty, longStandingAlternativeExists } = facts;

  // Hechos declarados que excluyen la Señal.
  const excluding: LindyReason[] = [];
  if (reliesOnUntestedNovelty === false) excluding.push('no_novelty_reliance');
  if (longStandingAlternativeExists === false) excluding.push('no_long_standing_alternative');

  if (excluding.length > 0) {
    return { optionId, signal: false, byDoubt: false, reasons: excluding };
  }

  // Ningún hecho declarado la excluye: Señal, por duda si algún hecho es desconocido.
  const reasons: LindyReason[] = [
    reliesOnUntestedNovelty === true ? 'relies_on_novelty' : 'relies_on_novelty_unknown',
    longStandingAlternativeExists === true
      ? 'long_standing_alternative'
      : 'long_standing_alternative_unknown',
  ];
  const byDoubt = reliesOnUntestedNovelty === null || longStandingAlternativeExists === null;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Señal Lindy de cada Opción recibida (incluido el statu quo, sin caso especial) y la lista de
 * Señales en el orden de entrada. Solo evalúa Hechos confirmados por el usuario. Sin agregación al
 * Dilema ni referencias entre Opciones.
 */
export function classifyLindy(hechos: HechosExtraidos): LindyEvaluation {
  validateEnvelope(hechos);

  const checkDuplicate = createDuplicateGuard();
  const options = hechos.options.map((facts) => {
    const result = classifyOptionLindy(facts);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: LindySignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'lindy', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
