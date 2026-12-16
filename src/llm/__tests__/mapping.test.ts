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
