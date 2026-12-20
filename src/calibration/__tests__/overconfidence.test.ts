// overconfidence-index: pure computation of I_s (weights 1 / 0.5 / 0, provisional threshold 5, validation)
// and its view in points (consistent rounding, -0, direction by sign). Since `calibration-by-exposure`
// the points logic shared by the overall view and each class view is `toClassIndexView`.
import { toClassIndexView } from '../calibration';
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
  it('weights: met = 1, partial = 0.5, not met = 0', () => {
    expect(FULFILLMENT_SCORE).toEqual({ met: 1, partial: 0.5, not_met: 0 });
    expect(computeOverconfidenceIndex([s(0, 'met')])?.meanFulfillment).toBe(1);
    expect(computeOverconfidenceIndex([s(0, 'partial')])?.meanFulfillment).toBe(0.5);
    expect(computeOverconfidenceIndex([s(0, 'not_met')])?.meanFulfillment).toBe(0);
  });

  it('scenario 1: (80, met), (60, partial), (40, not_met)', () => {
    const index = computeOverconfidenceIndex([s(80, 'met'), s(60, 'partial'), s(40, 'not_met')]);
    expect(index).toEqual({
      reviewCount: 3,
      meanConfidence: 0.6,
      meanFulfillment: 0.5,
      index: expect.closeTo(0.1, 10),
      provisional: true,
    });
    expect(toClassIndexView(index)).toEqual({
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
  ] as const)('scenario 2: sign and edges %j -> %d points (%s)', (samples, points, direction) => {
    const index = computeOverconfidenceIndex(samples);
    expect(index?.index).toBe(points / 100);
    const view = toClassIndexView(index);
    expect(view).toMatchObject({ status: 'ready', indexPoints: points, direction });
  });

  it(`provisional threshold: ${PROVISIONAL_THRESHOLD} reviews is not provisional; 4 is`, () => {
    expect(PROVISIONAL_THRESHOLD).toBe(5);
    const four = Array.from({ length: 4 }, () => s(50, 'partial'));
    expect(computeOverconfidenceIndex(four)?.provisional).toBe(true);
    expect(computeOverconfidenceIndex([...four, s(50, 'partial')])?.provisional).toBe(false);
    expect(computeOverconfidenceIndex([...four, s(50, 'partial'), s(1, 'met')])?.provisional).toBe(false);
  });

  it('empty -> null and empty view', () => {
    expect(computeOverconfidenceIndex([])).toBeNull();
    expect(toClassIndexView(null)).toEqual({ status: 'empty' });
  });

  it.each([101, -1, 50.5, Number.NaN])('Confidence %p -> RangeError without content', (confidence) => {
    expect(() => computeOverconfidenceIndex([s(50, 'met'), s(confidence, 'met')])).toThrow(
      new RangeError('invalid_initial_confidence'),
    );
  });

  it('unknown Fulfillment -> RangeError', () => {
    const bad = { initialConfidence: 50, fulfillment: 'mostly' } as unknown as CalibrationSample;
    expect(() => computeOverconfidenceIndex([bad])).toThrow(new RangeError('invalid_fulfillment'));
    const proto = { initialConfidence: 50, fulfillment: 'toString' } as unknown as CalibrationSample;
    expect(() => computeOverconfidenceIndex([proto])).toThrow(RangeError);
  });
});

describe('toClassIndexView (points logic of every index view)', () => {
  it('consistent rounding: the displayed I_s is the difference of the rounded means', () => {
    // Exact means 10.25 and 37.5 -> "10 of 100", "38 of 100", I_s −28 (Math.round(−27.25) would give −27).
    const index = computeOverconfidenceIndex([s(10, 'met'), s(10, 'partial'), s(10, 'not_met'), s(11, 'not_met')]);
    expect(toClassIndexView(index)).toEqual({
      status: 'ready',
      reviewCount: 4,
      provisional: true,
      confidencePoints: 10,
      fulfillmentPoints: 38,
      indexPoints: -28,
      direction: 'under',
    });
  });

  it('rounds an exact .5 up despite floating-point error (29/2 = 14.5 -> 15)', () => {
    const view = toClassIndexView(computeOverconfidenceIndex([s(14, 'not_met'), s(15, 'not_met')]));
    expect(view).toMatchObject({ confidencePoints: 15, fulfillmentPoints: 0, indexPoints: 15 });
  });

  it('normalizes -0 to 0', () => {
    const view = toClassIndexView({ reviewCount: 1, meanConfidence: 0, meanFulfillment: 0, index: -0, provisional: true });
    expect(view).toMatchObject({ indexPoints: 0, confidencePoints: 0, fulfillmentPoints: 0, direction: 'none' });
    if (view.status !== 'ready') throw new Error('expected ready');
    expect(Object.is(view.indexPoints, -0)).toBe(false);
    expect(Object.is(view.confidencePoints, -0)).toBe(false);
    // Different means that become equal when rounded: no visible deviation.
    const near = toClassIndexView({ reviewCount: 1, meanConfidence: 0.501, meanFulfillment: 0.5, index: 0.001, provisional: true });
    expect(near).toMatchObject({ indexPoints: 0, direction: 'none' });
  });
});
