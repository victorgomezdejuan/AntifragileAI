// calibration-by-exposure (D3): pure counting of the exposure of revealed Reviews — counts only,
// legacy (pre-v11) samples as not recorded, provisional threshold 5, content-free RangeErrors and
// the invariants of the summary.
import { computeExposureSummary, type ExposureSample } from '../exposure';

const e = (downside: 'held' | 'exceeded' | 'not_comparable', unexpectedGain = false): ExposureSample => ({
  downside,
  unexpectedGain,
});

const expectInvariants = (samples: readonly ExposureSample[]) => {
  const summary = computeExposureSummary(samples);
  expect(summary.held + summary.exceeded + summary.notComparable).toBe(summary.recordedCount);
  expect(summary.unexpectedGain).toBeLessThanOrEqual(summary.recordedCount);
  expect(summary.recordedCount + summary.notRecordedCount).toBe(samples.length);
  return summary;
};

describe('computeExposureSummary', () => {
  it('empty -> all zeros and provisional; exact keys', () => {
    const summary = computeExposureSummary([]);
    expect(summary).toEqual({
      recordedCount: 0,
      notRecordedCount: 0,
      held: 0,
      exceeded: 0,
      notComparable: 0,
      unexpectedGain: 0,
      provisional: true,
    });
    expect(Object.keys(summary).sort()).toEqual([
      'exceeded',
      'held',
      'notComparable',
      'notRecordedCount',
      'provisional',
      'recordedCount',
      'unexpectedGain',
    ]);
  });

  it('scenario 1: mixed counts (exceeded + gain, held, not comparable + gain, held)', () => {
    const samples = [e('exceeded', true), e('held'), e('not_comparable', true), e('held')];
    expect(expectInvariants(samples)).toEqual({
      recordedCount: 4,
      notRecordedCount: 0,
      held: 2,
      exceeded: 1,
      notComparable: 1,
      unexpectedGain: 2,
      provisional: true,
    });
  });

  it('scenario 4: legacy (null) samples count as not recorded, never in held/exceeded', () => {
    expect(expectInvariants([null, e('held', true), null])).toEqual({
      recordedCount: 1,
      notRecordedCount: 2,
      held: 1,
      exceeded: 0,
      notComparable: 0,
      unexpectedGain: 1,
      provisional: true,
    });
    expect(expectInvariants([null])).toMatchObject({ recordedCount: 0, notRecordedCount: 1, held: 0, provisional: true });
  });

  it('scenario 5: 5 recorded -> not provisional; 4 recorded (plus legacy ones) -> provisional', () => {
    const four = [e('held'), e('exceeded'), e('not_comparable'), e('held')];
    expect(computeExposureSummary([...four, null, null]).provisional).toBe(true);
    expect(computeExposureSummary([...four, e('held')]).provisional).toBe(false);
    expect(computeExposureSummary([...four, e('held'), e('held')]).provisional).toBe(false);
  });

  it.each(['held ', 'unknown', 'toString', undefined])('unknown downside %p -> RangeError without content', (downside) => {
    const bad = { downside, unexpectedGain: false } as unknown as ExposureSample;
    expect(() => computeExposureSummary([e('held'), bad])).toThrow(new RangeError('invalid_downside'));
  });

  it.each([1, 0, 'yes', null, undefined])('non-boolean unexpectedGain %p -> RangeError', (unexpectedGain) => {
    const bad = { downside: 'held', unexpectedGain } as unknown as ExposureSample;
    expect(() => computeExposureSummary([bad])).toThrow(new RangeError('invalid_unexpected_gain'));
  });
});
