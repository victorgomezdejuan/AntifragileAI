// Evaluación (composición R1–R6): claves exactas, igual a cada regla por separado, sin cifras salvo
// `optionId`/`engineVersion`, entrada no mutada y errores propagados.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyLindy,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  evaluate,
  type HechosExtraidos,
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
    lMax: { text: 'texto 123', boundedness: 'bounded', magnitude: 'medium' },
    upside: { text: 'upside 456', shape: 'bounded' },
    affectsOthers: null,
    reliesOnAdviceWithoutSkin: true,
    reliesOnUntestedNovelty: null,
    longStandingAlternativeExists: true,
    addsComplexity: true,
    subtractiveAlternativeExists: null,
    ...overrides,
  };
}

function hechos(options: OptionFacts[], overrides: Partial<HechosExtraidos> = {}): HechosExtraidos {
  return { options, candidateAssumptions: ['supuesto 789'], confirmedByUser: true, ...overrides };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value as object).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const SAMPLE = hechos([
  option({ optionId: 7, reversibility: 'no', lMax: { text: '', boundedness: 'unbounded', magnitude: null } }),
  option({ optionId: 3, isStatusQuo: true, reversibility: null, ruinRisk: null }),
  option({ optionId: 12, affectsOthers: false, reliesOnAdviceWithoutSkin: false, addsComplexity: false }),
]);

describe('evaluate (composición R1–R6)', () => {
  it('devuelve exactamente las claves de la Evaluación', () => {
    expect(Object.keys(evaluate(SAMPLE)).sort()).toEqual(
      ['asymmetry', 'barbell', 'engineVersion', 'lindy', 'reversibility', 'skinInTheGame', 'viaNegativa'].sort(),
    );
  });

  it('cada parte es la salida íntegra de su regla, con el mismo orden de Opciones', () => {
    const result = evaluate(SAMPLE);
    expect(result.engineVersion).toBe(ENGINE_VERSION);
    expect(result.reversibility).toEqual(classifyReversibility(SAMPLE));
    expect(result.asymmetry).toEqual(classifyAsymmetry(SAMPLE));
    expect(result.barbell).toEqual(classifyBarbell(SAMPLE));
    expect(result.viaNegativa).toEqual(classifyViaNegativa(SAMPLE));
    expect(result.lindy).toEqual(classifyLindy(SAMPLE));
    expect(result.skinInTheGame).toEqual(classifySkinInTheGame(SAMPLE));
    expect(result.reversibility.options.map((o) => o.optionId)).toEqual([7, 3, 12]);
  });

  it('no contiene cifras salvo optionId y engineVersion (ni el texto del usuario)', () => {
    const json = JSON.stringify(evaluate(SAMPLE), (key, value: unknown) =>
      key === 'optionId' || key === 'engineVersion' ? undefined : value,
    );
    expect(json).not.toMatch(/\d/);
    expect(json).not.toContain('texto');
    expect(json).not.toContain('supuesto');
  });

  it('es determinista y no muta la entrada', () => {
    const frozen = deepFreeze(hechos([option({ optionId: 2 }), option({ optionId: 5, isStatusQuo: true })]));
    expect(evaluate(frozen)).toEqual(evaluate(frozen));
  });

  it('propaga los errores de entrada de las reglas', () => {
    expect(() => evaluate(hechos([option()], { confirmedByUser: false }))).toThrow(EngineInputError);
    expect(() => evaluate(hechos([]))).toThrow(EngineInputError);
    expect(() => evaluate(hechos([option(), option()]))).toThrow(EngineInputError);
    expect(() => evaluate(hechos([option({ lMax: { text: '', boundedness: 'x' as never, magnitude: null } })]))).toThrow(
      EngineInputError,
    );
  });
});
