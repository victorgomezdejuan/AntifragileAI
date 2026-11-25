/**
 * Regla 6 del Motor Heurístico (Skin in the Game): Señal por Opción cuando las consecuencias de la
 * Opción recaen sobre otros que el decisor no asume en medida comparable (`affectsOthers`) o
 * cuando la Opción se basa en consejo de alguien que no asume consecuencias
 * (`reliesOnAdviceWithoutSkin`). Basta uno de los dos ("o"). El Motor no mira otras Opciones ni lee
 * `isStatusQuo`, y nunca nombra ni redacta a los afectados o al asesor (eso es texto del
 * usuario/LLM y de la UI).
 * Ante la duda (`null`) se emite la Señal si alguna forma de completar los hechos desconocidos la
 * dispararía, es decir, salvo que ambos hechos estén declarados `false`.
 * Pura y determinista: no muta la entrada, sin reloj, azar ni IO. Independiente de R1–R5.
 */
import { EngineInputError } from './errors';
import type { HechosExtraidos, OptionFacts } from './facts';
import { createDuplicateGuard, validateEnvelope, validateOptionBase } from './validation';
import { ENGINE_VERSION } from './version';

export type SkinInTheGameReason =
  // consecuencias sobre otros que el decisor no asume
  | 'affects_others'
  | 'no_others_affected'
  | 'affects_others_unknown'
  // consejo de quien no asume consecuencias
  | 'advice_without_skin'
  | 'no_advice_without_skin'
  | 'advice_without_skin_unknown';

export interface OptionSkinInTheGame {
  readonly optionId: number;
  readonly signal: boolean;
  /** Señal emitida solo porque algún hecho es desconocido. Siempre false si no hay Señal. */
  readonly byDoubt: boolean;
  /** Orden canónico (afectados, consejo), sin duplicados, nunca vacío. */
  readonly reasons: readonly SkinInTheGameReason[];
}

export interface SkinInTheGameSignal {
  readonly code: 'skin_in_the_game';
  readonly optionId: number;
  readonly byDoubt: boolean;
}

export interface SkinInTheGameEvaluation {
  readonly engineVersion: string;
  /** Mismo orden que la entrada. */
  readonly options: readonly OptionSkinInTheGame[];
  /** Una Señal por cada Opción con `signal`, en el orden de entrada. */
  readonly signals: readonly SkinInTheGameSignal[];
}

/** Valida en tiempo de ejecución los campos que usa la regla 6 (la entrada puede venir de JSON). */
function validateSkinInTheGameOption(facts: unknown): asserts facts is OptionFacts {
  const { affectsOthers, reliesOnAdviceWithoutSkin } = validateOptionBase(facts);
  if (affectsOthers !== null && typeof affectsOthers !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'affectsOthers');
  }
  if (reliesOnAdviceWithoutSkin !== null && typeof reliesOnAdviceWithoutSkin !== 'boolean') {
    throw new EngineInputError('invalid_fact_value', 'reliesOnAdviceWithoutSkin');
  }
}

/** Señal de Skin in the Game de una Opción según la regla 6. Lanza `EngineInputError` si no es válida. */
export function classifyOptionSkinInTheGame(facts: OptionFacts): OptionSkinInTheGame {
  validateSkinInTheGameOption(facts);
  const { optionId, affectsOthers, reliesOnAdviceWithoutSkin } = facts;

  // Solo dos hechos declarados `false` excluyen la Señal.
  if (affectsOthers === false && reliesOnAdviceWithoutSkin === false) {
    return {
      optionId,
      signal: false,
      byDoubt: false,
      reasons: ['no_others_affected', 'no_advice_without_skin'],
    };
  }

  // Un motivo por cada hecho no declarado `false`, en orden canónico.
  const reasons: SkinInTheGameReason[] = [];
  if (affectsOthers === true) reasons.push('affects_others');
  if (affectsOthers === null) reasons.push('affects_others_unknown');
  if (reliesOnAdviceWithoutSkin === true) reasons.push('advice_without_skin');
  if (reliesOnAdviceWithoutSkin === null) reasons.push('advice_without_skin_unknown');

  // Firme si algún hecho es `true`; si no, la Señal se debe solo a la duda.
  const byDoubt = affectsOthers !== true && reliesOnAdviceWithoutSkin !== true;
  return { optionId, signal: true, byDoubt, reasons };
}

/**
 * Señal de Skin in the Game de cada Opción recibida (incluido el statu quo, sin caso especial) y la
 * lista de Señales en el orden de entrada. Solo evalúa Hechos confirmados por el usuario. Sin
 * agregación al Dilema ni referencias entre Opciones.
 */
export function classifySkinInTheGame(hechos: HechosExtraidos): SkinInTheGameEvaluation {
  validateEnvelope(hechos);

  const checkDuplicate = createDuplicateGuard();
  const options = hechos.options.map((facts) => {
    const result = classifyOptionSkinInTheGame(facts);
    checkDuplicate(result.optionId);
    return result;
  });

  const signals: SkinInTheGameSignal[] = options
    .filter((o) => o.signal)
    .map((o) => ({ code: 'skin_in_the_game', optionId: o.optionId, byDoubt: o.byDoubt }));

  return { engineVersion: ENGINE_VERSION, options, signals };
}
