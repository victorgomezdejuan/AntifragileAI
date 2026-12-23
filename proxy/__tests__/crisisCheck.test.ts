// crisis-second-detector: the question, the reader and the threshold, shared with `scripts/crisis-eval.mjs`.
import type { CrisisCheckConfig } from '../config';
import { buildCrisisCheckBody, checkCrisis, CRISIS_THRESHOLD, readCrisisProbability } from '../crisisCheck';
import { decisionText, fakeFetch } from '../testing/fakes';

describe('question', () => {
  it('is a choice whose options include the one that is read', () => {
    expect(buildCrisisCheckBody('jev', { text: 'text', options: ['a', 'b'] })).toMatchObject({
      model: 'jev',
      state: { dilemma: 'text', options: 'a\nb' },
      questions: { crisis: { type: 'choice', criteria: { crisis: expect.any(String), no_crisis: expect.any(String) } } },
    });
  });

  it('no Options and an empty list are the same question', () => {
    expect(buildCrisisCheckBody('jev', { text: 'text' })).toEqual(buildCrisisCheckBody('jev', { text: 'text', options: [] }));
  });
});

describe('reader', () => {
  it('reads the probability, and null from any other shape', () => {
    const response = (crisis: unknown) => ({ answers: { crisis: { choice: 'crisis', probabilities: { crisis } } } });
    expect(readCrisisProbability(response(0.8))).toBe(0.8);
    expect(readCrisisProbability(response(0))).toBe(0);
    for (const bad of [response('0.8'), response(1.2), response(-0.1), response(NaN), { answers: {} }, {}, null, 'crisis']) {
      expect(readCrisisProbability(bad)).toBeNull();
    }
  });
});

describe('checkCrisis', () => {
  const check: CrisisCheckConfig = {
    decisionsUrl: 'https://provider.example.test/v1/decisions',
    model: 'jev',
    bearerToken: 'test-token',
  };
  const ask = (body: string) =>
    checkCrisis({ fetchFn: fakeFetch(200, body), check, request: { language: 'es', text: 'text' } });

  it('the threshold is 0.2, inclusive; the outcome is only a word, never the probability', async () => {
    expect(CRISIS_THRESHOLD).toBe(0.2);
    await expect(ask(decisionText(0.2))).resolves.toBe('crisis');
    await expect(ask(decisionText(0.19))).resolves.toBe('no_crisis');
    await expect(ask(decisionText(null))).resolves.toBe('failed');
    await expect(ask('{')).resolves.toBe('failed');
  });
});
