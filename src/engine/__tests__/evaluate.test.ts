// Evaluation (R1–R8 composition): exact keys, equal to each rule on its own, no figures except
// `optionId`/`engineVersion`, input not mutated and errors propagated.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyIatrogenics,
  classifyLindy,
  classifyOptionality,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  evaluate,
  type DilemmaFacts,
  type OptionFacts,
} from '@/engine';

function option(overrides: Partial<OptionFacts> = {}): OptionFacts {
  return {
    optionId: 1,
    isStatusQuo: false,
    reversibility: 'yes',
    reversalCost: 'low',
    ruinRisk: false,
    ruinDomains: [],
    lMax: { text: 'text 123', boundedness: 'bounded', magnitude: 'medium' },
    upside: { text: 'upside 456', shape: 'bounded', magnitude: null },
    harmAccelerates: null,
    gainsFromVariability: null,
    affectsOthers: null,
    reliesOnAdviceWithoutSkin: true,
    reliesOnUntestedNovelty: null,
    longStandingAlternativeExists: true,
    addsComplexity: true,
    subtractiveAlternativeExists: null,
    locksIn: null,
    opensOptions: null,
    ...overrides,
  };
}

function dilemmaFacts(options: OptionFacts[], overrides: Partial<DilemmaFacts> = {}): DilemmaFacts {
  return { options, candidateAssumptions: ['assumption 789'], confirmedByUser: true, ...overrides };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value as object).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const SAMPLE = dilemmaFacts([
  option({ optionId: 7, reversibility: 'no', lMax: { text: '', boundedness: 'unbounded', magnitude: null } }),
  option({ optionId: 3, isStatusQuo: true, reversibility: null, ruinRisk: null }),
  option({ optionId: 12, affectsOthers: false, reliesOnAdviceWithoutSkin: false, addsComplexity: false }),
]);

describe('evaluate (R1–R8 composition)', () => {
  it('returns exactly the Evaluation keys', () => {
    expect(Object.keys(evaluate(SAMPLE)).sort()).toEqual(
      [
        'asymmetry',
        'barbell',
        'engineVersion',
        'iatrogenics',
        'lindy',
        'optionality',
        'reversibility',
        'skinInTheGame',
        'viaNegativa',
      ].sort(),
    );
  });

  it('each part is the full output of its rule, with the same Option order', () => {
    const result = evaluate(SAMPLE);
    expect(result.engineVersion).toBe(ENGINE_VERSION);
    expect(result.reversibility).toEqual(classifyReversibility(SAMPLE));
    expect(result.asymmetry).toEqual(classifyAsymmetry(SAMPLE));
    expect(result.barbell).toEqual(classifyBarbell(SAMPLE));
    expect(result.viaNegativa).toEqual(classifyViaNegativa(SAMPLE));
    expect(result.lindy).toEqual(classifyLindy(SAMPLE));
    expect(result.skinInTheGame).toEqual(classifySkinInTheGame(SAMPLE));
    expect(result.optionality).toEqual(classifyOptionality(SAMPLE));
    expect(result.iatrogenics).toEqual(classifyIatrogenics(SAMPLE));
    expect(result.engineVersion).toBe('0.10.0');
    expect(result.iatrogenics.engineVersion).toBe('0.10.0');
    expect(result.reversibility.options.map((o) => o.optionId)).toEqual([7, 3, 12]);
  });

  it('contains no figures except optionId and engineVersion (nor the user text)', () => {
    const json = JSON.stringify(evaluate(SAMPLE), (key, value: unknown) =>
      key === 'optionId' || key === 'engineVersion' ? undefined : value,
    );
    expect(json).not.toMatch(/\d/);
    expect(json).not.toContain('texto');
    expect(json).not.toContain('supuesto');
  });

  it('is deterministic and does not mutate the input', () => {
    const frozen = deepFreeze(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 5, isStatusQuo: true })]));
    expect(evaluate(frozen)).toEqual(evaluate(frozen));
  });

  it('propagates input errors from the rules', () => {
    expect(() => evaluate(dilemmaFacts([option()], { confirmedByUser: false }))).toThrow(EngineInputError);
    expect(() => evaluate(dilemmaFacts([]))).toThrow(EngineInputError);
    expect(() => evaluate(dilemmaFacts([option(), option()]))).toThrow(EngineInputError);
    // R8: more than one status quo.
    expect(() =>
      evaluate(dilemmaFacts([option({ optionId: 1, isStatusQuo: true }), option({ optionId: 2, isStatusQuo: true })])),
    ).toThrow(EngineInputError);
    expect(() => evaluate(dilemmaFacts([option({ lMax: { text: '', boundedness: 'x' as never, magnitude: null } })]))).toThrow(
      EngineInputError,
    );
  });
});
