/**
 * Índice de Sobreconfianza (`overconfidence-index`, D3). TypeScript puro: sin `@/db`, sin Clock,
 * sin `Date`, sin React. I_s = media(Confianza Inicial / 100) − media(Cumplimiento), sobre las
 * Revisiones a Ciegas reveladas (`docs/domain-model.md`). Aritmética entera en las sumas.
 */

/** Cumplimiento registrado (mismos valores que `Fulfillment` de `@/db`). */
export type CalibrationFulfillment = 'met' | 'partial' | 'not_met';

/** Una Revisión revelada: solo la Confianza Inicial (0–100, entera) y el Cumplimiento. */
export interface CalibrationSample {
  initialConfidence: number;
  fulfillment: CalibrationFulfillment;
}

export interface OverconfidenceIndex {
  reviewCount: number;
  /** Media de Confianza Inicial / 100, en [0, 1]. */
  meanConfidence: number;
  /** Media de Cumplimiento (1 / 0,5 / 0), en [0, 1]. */
  meanFulfillment: number;
  /** meanConfidence − meanFulfillment, en [−1, 1]. */
  index: number;
  /** `reviewCount < PROVISIONAL_THRESHOLD`. */
  provisional: boolean;
}

/** Peso de cada Cumplimiento: cumplido = 1, parcial = 0,5, no cumplido = 0. */
export const FULFILLMENT_SCORE = {
  met: 1,
  partial: 0.5,
  not_met: 0,
} as const satisfies Record<CalibrationFulfillment, number>;

/** Con menos revisiones que esto el índice es "provisional". */
export const PROVISIONAL_THRESHOLD = 5;

/** Mismo peso ×100 (entero: 100 / 50 / 0) para sumar sin error de coma flotante. */
const scoreX100 = (fulfillment: CalibrationFulfillment): number => Math.round(FULFILLMENT_SCORE[fulfillment] * 100);

const isKnownFulfillment = (value: unknown): value is CalibrationFulfillment =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(FULFILLMENT_SCORE, value);

/**
 * Calcula I_s. `null` si no hay muestras. Una muestra inválida (Confianza no entera o fuera de
 * 0–100, Cumplimiento desconocido) lanza `RangeError` sin contenido: la base ya lo impide con CHECK.
 */
export function computeOverconfidenceIndex(samples: readonly CalibrationSample[]): OverconfidenceIndex | null {
  const n = samples.length;
  if (n === 0) return null;
  let confidenceSum = 0;
  let fulfillmentSum = 0;
  for (const sample of samples) {
    const { initialConfidence, fulfillment } = sample;
    if (!Number.isInteger(initialConfidence) || initialConfidence < 0 || initialConfidence > 100) {
      throw new RangeError('invalid_initial_confidence');
    }
    if (!isKnownFulfillment(fulfillment)) {
      throw new RangeError('invalid_fulfillment');
    }
    confidenceSum += initialConfidence;
    fulfillmentSum += scoreX100(fulfillment);
  }
  const meanConfidence = confidenceSum / (100 * n);
  const meanFulfillment = fulfillmentSum / (100 * n);
  return {
    reviewCount: n,
    meanConfidence,
    meanFulfillment,
    index: meanConfidence - meanFulfillment,
    provisional: n < PROVISIONAL_THRESHOLD,
  };
}
