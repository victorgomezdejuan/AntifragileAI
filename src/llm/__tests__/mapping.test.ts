import { FACT_FIELDS, missingAnswers, UNKNOWN } from '@/intake/facts';
import { toOptionFactsAnswers, type ExtractedFacts } from '@/llm';

const extracted = (overrides: Partial<Record<keyof ExtractedFacts, unknown>> = {}): ExtractedFacts =>
  ({
    reversibility: 'partial',
    reversalCost: 'medium',
    ruinRisk: false,
    lMaxBoundedness: 'bounded',
    lMaxMagnitude: 'low',
    upsideShape: 'open',
    upsideMagnitude: null,
    addsComplexity: false,
    subtractiveAlternativeExists: true,
    reliesOnUntestedNovelty: false,
    longStandingAlternativeExists: null,
    affectsOthers: null,
    reliesOnAdviceWithoutSkin: false,
    ruinDomains: [],
    lMaxText: 'Perder un mes',
    upsideText: '',
    ...overrides,
  }) as ExtractedFacts;

describe('toOptionFactsAnswers (extraction -> form)', () => {
  it('LLM null -> unanswered (undefined), never "I don\'t know"; removes the conditionals that do not apply', () => {
    const answers = toOptionFactsAnswers(extracted());
    expect(answers.affectsOthers).toBeUndefined();
    expect('affectsOthers' in answers).toBe(false);
    // addsComplexity = false: the subtractive alternative does not apply and is removed.
    expect('subtractiveAlternativeExists' in answers).toBe(false);
    expect('longStandingAlternativeExists' in answers).toBe(false);
    expect(answers.addsComplexity).toBe(false);
    expect(answers.reversibility).toBe('partial');
    expect(answers.lMaxText).toBe('Perder un mes');
    expect(missingAnswers(answers)).toEqual(['affectsOthers']);
  });

  it('no field is "I don\'t know" even if everything is null', () => {
    const allNull = Object.fromEntries(FACT_FIELDS.map((field) => [field, null]));
    const answers = toOptionFactsAnswers(extracted(allNull));
    for (const field of FACT_FIELDS) {
      expect(answers[field]).not.toBe(UNKNOWN);
      expect(answers[field]).toBeUndefined();
    }
    // Conditionals whose parent question is unanswered do not apply yet.
    expect(missingAnswers(answers)).toEqual([
      'reversibility',
      'ruinRisk',
      'lMaxBoundedness',
      'upsideShape',
      'addsComplexity',
      'reliesOnUntestedNovelty',
      'affectsOthers',
      'reliesOnAdviceWithoutSkin',
    ]);
  });

  it('upsideMagnitude: prefilled when it applies, null -> unanswered, removed when it does not apply', () => {
    const bounded = { ruinRisk: false, lMaxBoundedness: 'bounded', lMaxMagnitude: 'low', upsideShape: 'bounded' };
    const prefilled = toOptionFactsAnswers(extracted({ ...bounded, upsideMagnitude: 'much_larger' }));
    expect(prefilled.upsideMagnitude).toBe('much_larger');
    expect(missingAnswers(prefilled)).toEqual(['affectsOthers']);

    const silent = toOptionFactsAnswers(extracted({ ...bounded, upsideMagnitude: null }));
    expect('upsideMagnitude' in silent).toBe(false);
    expect(missingAnswers(silent)).toEqual(['upsideMagnitude', 'affectsOthers']);

    // L_max magnitude unanswered (LLM null): the question does not apply yet and the value is dropped.
    const unknownLoss = toOptionFactsAnswers(extracted({ ...bounded, lMaxMagnitude: null, upsideMagnitude: 'not_much_larger' }));
    expect(unknownLoss.upsideMagnitude).toBeUndefined();
    expect(missingAnswers(unknownLoss)).toEqual(['lMaxMagnitude', 'affectsOthers']);

    // Does not apply: medium loss, open Upside or Ruin.
    for (const overrides of [
      { lMaxMagnitude: 'medium' },
      { upsideShape: 'open' },
      { ruinRisk: true },
      { lMaxBoundedness: 'unbounded' },
    ]) {
      const answers = toOptionFactsAnswers(extracted({ ...bounded, ...overrides, upsideMagnitude: 'much_larger' }));
      expect('upsideMagnitude' in answers).toBe(false);
    }
  });

  it('keeps the conditionals that apply and the Ruin domains only with ruinRisk true', () => {
    const answers = toOptionFactsAnswers(
      extracted({
        addsComplexity: true,
        subtractiveAlternativeExists: false,
        reliesOnUntestedNovelty: true,
        longStandingAlternativeExists: true,
        ruinRisk: true,
        ruinDomains: ['finances'],
        affectsOthers: true,
      }),
    );
    expect(answers.subtractiveAlternativeExists).toBe(false);
    expect(answers.longStandingAlternativeExists).toBe(true);
    expect(answers.ruinDomains).toEqual(['finances']);
    expect(missingAnswers(answers)).toEqual([]);
    expect(toOptionFactsAnswers(extracted({ ruinDomains: ['health'] })).ruinDomains).toEqual([]);
  });
});
