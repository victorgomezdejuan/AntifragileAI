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

describe('toOptionFactsAnswers (extracción -> formulario)', () => {
  it('null del LLM -> sin responder (undefined), nunca "No lo sé"; quita las condicionales que no aplican', () => {
    const answers = toOptionFactsAnswers(extracted());
    expect(answers.affectsOthers).toBeUndefined();
    expect('affectsOthers' in answers).toBe(false);
    // addsComplexity = false: la alternativa sustractiva no aplica y se quita.
    expect('subtractiveAlternativeExists' in answers).toBe(false);
    expect('longStandingAlternativeExists' in answers).toBe(false);
    expect(answers.addsComplexity).toBe(false);
    expect(answers.reversibility).toBe('partial');
    expect(answers.lMaxText).toBe('Perder un mes');
    expect(missingAnswers(answers)).toEqual(['affectsOthers']);
  });

  it('ningún campo es "No lo sé" aunque todo sea null', () => {
    const allNull = Object.fromEntries(FACT_FIELDS.map((field) => [field, null]));
    const answers = toOptionFactsAnswers(extracted(allNull));
    for (const field of FACT_FIELDS) {
      expect(answers[field]).not.toBe(UNKNOWN);
      expect(answers[field]).toBeUndefined();
    }
    // Las condicionales con su pregunta padre sin responder no aplican todavía.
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

  it('conserva las condicionales que aplican y los ámbitos de Ruina solo con ruinRisk true', () => {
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
