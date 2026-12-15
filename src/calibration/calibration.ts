/**
 * Calibración (`overconfidence-index`, sin React). Lee las muestras de las Revisiones **reveladas**
 * (`listRevealedCalibrationSamples`, única lectura) y deriva el Índice de Sobreconfianza cada vez
 * (nunca se persiste ni se cachea). Devuelve el DTO cerrado `CalibrationView` (D5): solo agregados,
 * nunca ids, textos, fechas ni datos por Decisión. Sin escrituras y sin Clock.
 */
import { createBlindReviewRepository, type SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { computeOverconfidenceIndex, type OverconfidenceIndex } from './overconfidence';

export type CalibrationDirection = 'over' | 'under' | 'none';

/** Vista cerrada de la pestaña Calibración (D5). Cifras en puntos sobre 100 (D4), sin `%`. */
export type CalibrationView =
  | { status: 'empty' }
  | {
      status: 'ready';
      reviewCount: number;
      provisional: boolean;
      /** Confianza media redondeada, 0–100. */
      confidencePoints: number;
      /** Cumplimiento medio redondeado, 0–100. */
      fulfillmentPoints: number;
      /** `confidencePoints − fulfillmentPoints` (la resta visible cuadra), −100–100. */
      indexPoints: number;
      direction: CalibrationDirection;
    };

/** El repositorio exige un Clock, pero este lector no lo usa. */
const UNUSED_CLOCK: Clock = { now: () => new Date(0) };

/** Dirección solo por signo (D4), sin umbrales. */
const DIRECTION_BY_SIGN: Record<number, CalibrationDirection> = { 1: 'over', 0: 'none', [-1]: 'under' };

const toPoints = (mean: number): number => {
  // `toFixed(9)` absorbe el error de coma flotante de `suma / (100·n) · 100` (p. ej. 0,145 · 100 =
  // 14,499…): las medias son racionales con denominador ≤ 100·n, así que el ,5 exacto redondea arriba.
  const points = Math.round(Number((mean * 100).toFixed(9)));
  return points === 0 ? 0 : points; // normaliza -0
};

/** Convierte el índice en la vista (D4): medias redondeadas e I_s como su resta. */
export function toCalibrationView(index: OverconfidenceIndex | null): CalibrationView {
  if (index === null) return { status: 'empty' };
  const confidencePoints = toPoints(index.meanConfidence);
  const fulfillmentPoints = toPoints(index.meanFulfillment);
  const diff = confidencePoints - fulfillmentPoints;
  const indexPoints = diff === 0 ? 0 : diff;
  const direction = DIRECTION_BY_SIGN[Math.sign(indexPoints)];
  return {
    status: 'ready',
    reviewCount: index.reviewCount,
    provisional: index.provisional,
    confidencePoints,
    fulfillmentPoints,
    indexPoints,
    direction,
  };
}

/** Lee las Revisiones reveladas y devuelve la vista. Puede lanzar (la pantalla muestra el error sin registrarlo). */
export async function loadCalibration(db: SqlDatabase): Promise<CalibrationView> {
  const samples = await createBlindReviewRepository(db, UNUSED_CLOCK).listRevealedCalibrationSamples();
  return toCalibrationView(computeOverconfidenceIndex(samples));
}
