/**
 * Regla 4 del Motor Heurístico (Via Negativa): Señal Via Negativa por Opción cuando la Opción
 * añade complejidad/compromisos (`addsComplexity`) y existe una alternativa por sustracción
 * (`subtractiveAlternativeExists`), incluido "mantener el statu quo con una eliminación", que se
 * declara en la propia Opción. El Motor no mira otras Opciones ni lee `isStatusQuo`, y nunca
 * redacta ni elige la alternativa sustractiva (eso es texto del usuario/LLM y de la UI).
 * Ante la duda (`null`) se emite la Señal si alguna forma de completar los hechos desconocidos la
 * dispararía (nunca se pierde un aviso de prudencia por duda).
 * Pura y determinista: no muta la entrada, sin reloj, azar ni IO. Independiente de R1, R2 y R3.
 */
import { EngineInputError } from './errors';
import type { HechosExtraidos, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type ViaNegativaReason =
  // complejidad añadida
  | 'adds_complexity'
  | 'no_added_complexity'
  | 'adds_complexity_unknown'
  // alternativa por sustracción
  | 'subtractive_alternative'
  | 'no_subtractive_alternative'
  | 'subtractive_alternative_unknown';

export interface OptionViaNegativa {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (complejidad, alternativa sustractiva), sin duplicados, nunca vacío. */
  readonly reasons: readonly ViaNegativaReason[];
}

export interface ViaNegativaSignal {
  readonly code: 'via_negativa';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface ViaNegativaEvaluation {
  readonly engineVersion: string;
  /** Mismo orden que la entrada. */
  readonly options: readonly OptionViaNegativa[];
  /** Una Señal por cada Opción con `signal`, en el orden de entrada. */
  readonly signals: readonly ViaNegativaSignal[];
}

/** Valida en tiempo de ejecución los campos que usa la regla 4 (la entrada puede venir de JSON). */
function validateViaNegativaOption(facts: unknown): asserts facts is OptionFacts {
  const { addsComplexity, subtractiveAlternativeExists } = validateOptionBase(facts);
  if (addsComplexity !== null && typeof addsComplexity !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'addsComplexity');
  }
  if (subtractiveAlternativeExists !== null && typeof subtractiveAlternativeExists !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'subtractiveAlternativeExists');
  }
}

/** Señal Via Negativa de una Opción según la regla 4. Lanza `EngineInputError` si no es válida. */
export function classifyOptionViaNegativa(facts: OptionFacts): OptionViaNegativa {
  validateViaNegativaOption(facts);
  const { optionId, addsComplexity, subtractiveAlternativeExists } = facts;

  // Hechos declarados que excluyen la Señal.
  const excluding: ViaNegativaReason[] = [];
  if (addsComplexity === false) excluding.push('no_added_complexity');
  if (subtractiveAlternativeExists === false) excluding.push('no_subtractive_alternative');

  if (excluding.length > 0) {
    return { optionId, signal: false, byDoubt: false, reasons: excluding };
  }

  // Ningún hecho declarado la excluye: Señal, por duda si algún hecho es desconocido.
  const reasons: ViaNegativaReason[] = [
    addsComplexity === true ? 'adds_complexity' : 'adds_complexity_unknown',
    subtractiveAlternativeExists === true
      ? 'subtractive_alternative'
      : 'subtractive_alternative_unknown',
  ];
  const byDoubt = addsComplexity === null || subtractiveAlternativeExists === null;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Señal Via Negativa de cada Opción recibida (incluido el statu quo, sin caso especial) y la lista
 * de Señales en el orden de entrada. Solo evalúa Hechos confirmados por el usuario. Sin agregación
 * al Dilema ni referencias entre Opciones.
 */
export function classifyViaNegativa(hechos: HechosExtraidos): ViaNegativaEvaluation {
  validateEnvelope(hechos);

  const checkDuplicate = createDuplicateGuard();
  const options = hechos.options.map((facts) => {
    const result = classifyOptionViaNegativa(facts);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: ViaNegativaSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'via_negativa', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
