// overconfidence-index: cálculo puro de I_s (pesos 1 / 0,5 / 0, umbral provisional 5, validación)
// y su vista en puntos (redondeo coherente, -0, dirección por signo).
import { toCalibrationView } from '../calibration';
import {
  computeOverconfidenceIndex,
  FULFILLMENT_SCORE,
  PROVISIONAL_THRESHOLD,
  type CalibrationFulfillment,
  type CalibrationSample,
} from '../overconfidence';

const s = (initialConfidence: number, fulfillment: CalibrationFulfillment): CalibrationSample => ({
  initialConfidence,
  fulfillment,
});

describe('computeOverconfidenceIndex', () => {
  it('pesos: cumplido = 1, parcial = 0,5, no cumplido = 0', () => {
    expect(FULFILLMENT_SCORE).toEqual({ met: 1, partial: 0.5, not_met: 0 });
    expect(computeOverconfidenceIndex([s(0, 'met')])?.meanFulfillment).toBe(1);
    expect(computeOverconfidenceIndex([s(0, 'partial')])?.meanFulfillment).toBe(0.5);
    expect(computeOverconfidenceIndex([s(0, 'not_met')])?.meanFulfillment).toBe(0);
  });

  it('escenario 1: (80, met), (60, partial), (40, not_met)', () => {
    const index = computeOverconfidenceIndex([s(80, 'met'), s(60, 'partial'), s(40, 'not_met')]);
    expect(index).toEqual({
      reviewCount: 3,
      meanConfidence: 0.6,
      meanFulfillment: 0.5,
      index: expect.closeTo(0.1, 10),
      provisional: true,
    });
    expect(toCalibrationView(index)).toEqual({
      status: 'ready',
      reviewCount: 3,
      provisional: true,
      confidencePoints: 60,
      fulfillmentPoints: 50,
      indexPoints: 10,
      direction: 'over',
    });
  });

  it.each([
    [[s(100, 'met')], 0, 'none'],
    [[s(0, 'met')], -100, 'under'],
    [[s(100, 'not_met')], 100, 'over'],
  ] as const)('escenario 2: signo y bordes %j -> %d puntos (%s)', (samples, points, direction) => {
    const index = computeOverconfidenceIndex(samples);
    expect(index?.index).toBe(points / 100);
    const view = toCalibrationView(index);
    expect(view).toMatchObject({ status: 'ready', indexPoints: points, direction });
  });

  it(`umbral provisional: ${PROVISIONAL_THRESHOLD} revisiones no es provisional; 4 sí`, () => {
    expect(PROVISIONAL_THRESHOLD).toBe(5);
    const four = Array.from({ length: 4 }, () => s(50, 'partial'));
    expect(computeOverconfidenceIndex(four)?.provisional).toBe(true);
    expect(computeOverconfidenceIndex([...four, s(50, 'partial')])?.provisional).toBe(false);
    expect(computeOverconfidenceIndex([...four, s(50, 'partial'), s(1, 'met')])?.provisional).toBe(false);
  });

  it('vacío -> null y vista empty', () => {
    expect(computeOverconfidenceIndex([])).toBeNull();
    expect(toCalibrationView(null)).toEqual({ status: 'empty' });
  });

  it.each([101, -1, 50.5, Number.NaN])('Confianza %p -> RangeError sin contenido', (confidence) => {
    expect(() => computeOverconfidenceIndex([s(50, 'met'), s(confidence, 'met')])).toThrow(
      new RangeError('invalid_initial_confidence'),
    );
  });

  it('Cumplimiento desconocido -> RangeError', () => {
    const bad = { initialConfidence: 50, fulfillment: 'mostly' } as unknown as CalibrationSample;
    expect(() => computeOverconfidenceIndex([bad])).toThrow(new RangeError('invalid_fulfillment'));
    const proto = { initialConfidence: 50, fulfillment: 'toString' } as unknown as CalibrationSample;
    expect(() => computeOverconfidenceIndex([proto])).toThrow(RangeError);
  });
});

describe('toCalibrationView', () => {
  it('redondeo coherente: el I_s mostrado es la resta de las medias redondeadas', () => {
    // Medias exactas 10,25 y 37,5 -> "10 de 100", "38 de 100", I_s −28 (Math.round(−27,25) daría −27).
    const index = computeOverconfidenceIndex([s(10, 'met'), s(10, 'partial'), s(10, 'not_met'), s(11, 'not_met')]);
    expect(toCalibrationView(index)).toEqual({
      status: 'ready',
      reviewCount: 4,
      provisional: true,
      confidencePoints: 10,
      fulfillmentPoints: 38,
      indexPoints: -28,
      direction: 'under',
    });
  });

  it('redondea el ,5 exacto hacia arriba pese al error de coma flotante (29/2 = 14,5 -> 15)', () => {
    const view = toCalibrationView(computeOverconfidenceIndex([s(14, 'not_met'), s(15, 'not_met')]));
    expect(view).toMatchObject({ confidencePoints: 15, fulfillmentPoints: 0, indexPoints: 15 });
  });

  it('normaliza -0 a 0', () => {
    const view = toCalibrationView({ reviewCount: 1, meanConfidence: 0, meanFulfillment: 0, index: -0, provisional: true });
    expect(view).toMatchObject({ indexPoints: 0, confidencePoints: 0, fulfillmentPoints: 0, direction: 'none' });
    if (view.status !== 'ready') throw new Error('expected ready');
    expect(Object.is(view.indexPoints, -0)).toBe(false);
    expect(Object.is(view.confidencePoints, -0)).toBe(false);
    // Medias distintas que se igualan al redondear: sin desviación visible.
    const near = toCalibrationView({ reviewCount: 1, meanConfidence: 0.501, meanFulfillment: 0.5, index: 0.001, provisional: true });
    expect(near).toMatchObject({ indexPoints: 0, direction: 'none' });
  });
});
