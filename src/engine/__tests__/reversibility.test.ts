// Rule 1 (Reversibility): literal table of 48 combinations, Dilemma, negatives, determinism and
// properties. The table's expected values are hand-written, not derived from the implementation.
import {
  classifyOptionReversibility,
  classifyReversibility,
  ENGINE_VERSION,
  EngineInputError,
  type EngineInputErrorCode,
  type DilemmaFacts,
  type Level,
  type OptionFacts,
  type Reversibility,
  type ReversibilityClass,
  type ReversibilityReason,
} from '@/engine';

function option(overrides: Partial<OptionFacts> = {}): OptionFacts {
  return {
    optionId: 1,
    isStatusQuo: false,
    reversibility: 'yes',
    reversalCost: 'low',
    ruinRisk: false,
    ruinDomains: [],
    lMax: { text: '', boundedness: null, magnitude: null },
    upside: { text: '', shape: null, magnitude: null },
    harmAccelerates: null,
    gainsFromVariability: null,
    affectsOthers: null,
    reliesOnAdviceWithoutSkin: null,
    reliesOnUntestedNovelty: null,
    longStandingAlternativeExists: null,
    addsComplexity: null,
    subtractiveAlternativeExists: null,
    locksIn: null,
    opensOptions: null,
    ...overrides,
  };
}

function dilemmaFacts(options: OptionFacts[], overrides: Partial<DilemmaFacts> = {}): DilemmaFacts {
  return { options, candidateAssumptions: [], confirmedByUser: true, ...overrides };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value as object).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

type Row = [
  Reversibility | null,
  boolean | null,
  Level | null,
  ReversibilityClass,
  ReversibilityReason[],
  boolean,
];

// [reversibility, ruinRisk, reversalCost, class, reasons, byDoubt]
const TABLE: Row[] = [
  // reversibility = yes
  ['yes', false, 'low', 'canica', ['reversible', 'reversal_cost_low', 'no_ruin_risk'], false],
  ['yes', false, 'medium', 'canica', ['reversible', 'reversal_cost_medium', 'no_ruin_risk'], false],
  ['yes', false, 'high', 'ventana', ['reversal_cost_high'], false],
  ['yes', false, null, 'ventana', ['reversal_cost_unknown'], true],
  ['yes', true, 'low', 'ventana', ['ruin_risk'], false],
  ['yes', true, 'medium', 'ventana', ['ruin_risk'], false],
  ['yes', true, 'high', 'ventana', ['ruin_risk', 'reversal_cost_high'], false],
  ['yes', true, null, 'ventana', ['ruin_risk', 'reversal_cost_unknown'], false],
  ['yes', null, 'low', 'ventana', ['ruin_risk_unknown'], true],
  ['yes', null, 'medium', 'ventana', ['ruin_risk_unknown'], true],
  ['yes', null, 'high', 'ventana', ['ruin_risk_unknown', 'reversal_cost_high'], false],
  ['yes', null, null, 'ventana', ['ruin_risk_unknown', 'reversal_cost_unknown'], true],
  // reversibility = partial
  ['partial', false, 'low', 'canica', ['partially_reversible', 'reversal_cost_low', 'no_ruin_risk'], false],
  ['partial', false, 'medium', 'canica', ['partially_reversible', 'reversal_cost_medium', 'no_ruin_risk'], false],
  ['partial', false, 'high', 'ventana', ['reversal_cost_high'], false],
  ['partial', false, null, 'ventana', ['reversal_cost_unknown'], true],
  ['partial', true, 'low', 'ventana', ['ruin_risk'], false],
  ['partial', true, 'medium', 'ventana', ['ruin_risk'], false],
  ['partial', true, 'high', 'ventana', ['ruin_risk', 'reversal_cost_high'], false],
  ['partial', true, null, 'ventana', ['ruin_risk', 'reversal_cost_unknown'], false],
  ['partial', null, 'low', 'ventana', ['ruin_risk_unknown'], true],
  ['partial', null, 'medium', 'ventana', ['ruin_risk_unknown'], true],
  ['partial', null, 'high', 'ventana', ['ruin_risk_unknown', 'reversal_cost_high'], false],
  ['partial', null, null, 'ventana', ['ruin_risk_unknown', 'reversal_cost_unknown'], true],
  // reversibility = no (the reversal cost does not apply)
  ['no', false, 'low', 'ventana', ['irreversible'], false],
  ['no', false, 'medium', 'ventana', ['irreversible'], false],
  ['no', false, 'high', 'ventana', ['irreversible'], false],
  ['no', false, null, 'ventana', ['irreversible'], false],
  ['no', true, 'low', 'ventana', ['irreversible', 'ruin_risk'], false],
  ['no', true, 'medium', 'ventana', ['irreversible', 'ruin_risk'], false],
  ['no', true, 'high', 'ventana', ['irreversible', 'ruin_risk'], false],
  ['no', true, null, 'ventana', ['irreversible', 'ruin_risk'], false],
  ['no', null, 'low', 'ventana', ['irreversible', 'ruin_risk_unknown'], false],
  ['no', null, 'medium', 'ventana', ['irreversible', 'ruin_risk_unknown'], false],
  ['no', null, 'high', 'ventana', ['irreversible', 'ruin_risk_unknown'], false],
  ['no', null, null, 'ventana', ['irreversible', 'ruin_risk_unknown'], false],
  // reversibility = null (unknown)
  [null, false, 'low', 'ventana', ['reversibility_unknown'], true],
  [null, false, 'medium', 'ventana', ['reversibility_unknown'], true],
  [null, false, 'high', 'ventana', ['reversibility_unknown', 'reversal_cost_high'], false],
  [null, false, null, 'ventana', ['reversibility_unknown', 'reversal_cost_unknown'], true],
  [null, true, 'low', 'ventana', ['reversibility_unknown', 'ruin_risk'], false],
  [null, true, 'medium', 'ventana', ['reversibility_unknown', 'ruin_risk'], false],
  [null, true, 'high', 'ventana', ['reversibility_unknown', 'ruin_risk', 'reversal_cost_high'], false],
  [null, true, null, 'ventana', ['reversibility_unknown', 'ruin_risk', 'reversal_cost_unknown'], false],
  [null, null, 'low', 'ventana', ['reversibility_unknown', 'ruin_risk_unknown'], true],
  [null, null, 'medium', 'ventana', ['reversibility_unknown', 'ruin_risk_unknown'], true],
  [null, null, 'high', 'ventana', ['reversibility_unknown', 'ruin_risk_unknown', 'reversal_cost_high'], false],
  [null, null, null, 'ventana', ['reversibility_unknown', 'ruin_risk_unknown', 'reversal_cost_unknown'], true],
];

const REVERSIBILITIES: (Reversibility | null)[] = ['yes', 'partial', 'no', null];
const RUIN_RISKS: (boolean | null)[] = [false, true, null];
const COSTS: (Level | null)[] = ['low', 'medium', 'high', null];

function combinations(): [Reversibility | null, boolean | null, Level | null][] {
  return REVERSIBILITIES.flatMap((r) =>
    RUIN_RISKS.flatMap((ruin) =>
      COSTS.map((c): [Reversibility | null, boolean | null, Level | null] => [r, ruin, c]),
    ),
  );
}

function classify(r: Reversibility | null, ruin: boolean | null, c: Level | null) {
  return classifyOptionReversibility(
    option({ reversibility: r, ruinRisk: ruin, reversalCost: c }),
  );
}

describe('rule 1: per-Option decision table', () => {
  it('the table covers exactly the 48 combinations, without repetition', () => {
    expect(TABLE).toHaveLength(48);
    const keys = new Set(TABLE.map(([r, ruin, c]) => JSON.stringify([r, ruin, c])));
    expect(keys.size).toBe(48);
    combinations().forEach((combo) => expect(keys.has(JSON.stringify(combo))).toBe(true));
  });

  it.each(TABLE)(
    'reversibility=%p ruinRisk=%p reversalCost=%p -> %s %p byDoubt=%p',
    (r, ruin, c, expectedClass, expectedReasons, expectedByDoubt) => {
      expect(classifyOptionReversibility(
        option({ optionId: 7, reversibility: r, ruinRisk: ruin, reversalCost: c }),
      )).toEqual({
        optionId: 7,
        class: expectedClass,
        byDoubt: expectedByDoubt,
        reasons: expectedReasons,
      });
    },
  );

  it('rule 1 doubt case: partial without cost data -> Ventana by doubt', () => {
    expect(classify('partial', false, null)).toEqual({
      optionId: 1,
      class: 'ventana',
      byDoubt: true,
      reasons: ['reversal_cost_unknown'],
    });
  });
});

describe('rule 1: properties over the 48 combinations', () => {
  const VENTANA_ORDER: ReversibilityReason[] = [
    'irreversible',
    'reversibility_unknown',
    'ruin_risk',
    'ruin_risk_unknown',
    'reversal_cost_high',
    'reversal_cost_unknown',
  ];
  const FIRM: ReversibilityReason[] = ['irreversible', 'ruin_risk', 'reversal_cost_high'];

  it('canica iff reversibility yes/partial, ruinRisk false and cost low/medium', () => {
    combinations().forEach(([r, ruin, c]) => {
      const expected =
        (r === 'yes' || r === 'partial') && ruin === false && (c === 'low' || c === 'medium');
      expect(classify(r, ruin, c).class === 'canica').toBe(expected);
    });
  });

  it('reasons never empty, no duplicates and in canonical order; byDoubt implies ventana', () => {
    combinations().forEach(([r, ruin, c]) => {
      const result = classify(r, ruin, c);
      expect(result.reasons.length).toBeGreaterThan(0);
      expect(new Set(result.reasons).size).toBe(result.reasons.length);
      if (result.class === 'ventana') {
        const indexes = result.reasons.map((reason) => VENTANA_ORDER.indexOf(reason));
        indexes.forEach((index) => expect(index).toBeGreaterThanOrEqual(0));
        expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);
        expect(result.byDoubt).toBe(!result.reasons.some((reason) => FIRM.includes(reason)));
      } else {
        expect(result.byDoubt).toBe(false);
        expect(result.reasons).toHaveLength(3);
        expect(['reversible', 'partially_reversible']).toContain(result.reasons[0]);
        expect(['reversal_cost_low', 'reversal_cost_medium']).toContain(result.reasons[1]);
        expect(result.reasons[2]).toBe('no_ruin_risk');
      }
      if (result.byDoubt) expect(result.class).toBe('ventana');
    });
  });

  it('monotonicity: worsening a fact (or making it unknown) never turns Ventana into Canica', () => {
    const worseReversibility: Record<string, (Reversibility | null)[]> = {
      yes: ['partial', 'no', null],
      partial: ['no', null],
      no: [null],
      null: [],
    };
    const worseRuin: Record<string, (boolean | null)[]> = {
      false: [true, null],
      true: [null],
      null: [],
    };
    const worseCost: Record<string, (Level | null)[]> = {
      low: ['medium', 'high', null],
      medium: ['high', null],
      high: [null],
      null: [],
    };
    let checked = 0;
    combinations().forEach(([r, ruin, c]) => {
      if (classify(r, ruin, c).class !== 'ventana') return;
      worseReversibility[String(r)].forEach((w) => {
        expect(classify(w, ruin, c).class).toBe('ventana');
        checked += 1;
      });
      worseRuin[String(ruin)].forEach((w) => {
        expect(classify(r, w, c).class).toBe('ventana');
        checked += 1;
      });
      worseCost[String(c)].forEach((w) => {
        expect(classify(r, ruin, w).class).toBe('ventana');
        checked += 1;
      });
    });
    expect(checked).toBeGreaterThan(0);
  });
});

describe('rule 1: Dilemma classification', () => {
  it('scenario 1: quick Canica', () => {
    const result = classifyReversibility(
      dilemmaFacts([option({ optionId: 1 }), option({ optionId: 2, isStatusQuo: true })]),
    );
    expect(result).toEqual({
      engineVersion: ENGINE_VERSION,
      class: 'canica',
      byDoubt: false,
      options: [
        { optionId: 1, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] },
        { optionId: 2, class: 'canica', byDoubt: false, reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'] },
      ],
    });
  });

  it('scenario 2: firm Ventana; the status quo is still Canica', () => {
    const result = classifyReversibility(
      dilemmaFacts([
        option({ optionId: 1, reversibility: 'no', ruinRisk: true, ruinDomains: ['finances'] }),
        option({ optionId: 2, isStatusQuo: true }),
      ]),
    );
    expect(result.class).toBe('ventana');
    expect(result.byDoubt).toBe(false);
    expect(result.options[0]).toEqual({
      optionId: 1,
      class: 'ventana',
      byDoubt: false,
      reasons: ['irreversible', 'ruin_risk'],
    });
    expect(result.options[1].class).toBe('canica');
  });

  it('scenario 3: doubt -> Ventana; if it is the only Ventana, the Dilemma is by doubt', () => {
    const result = classifyReversibility(
      dilemmaFacts([
        option({ optionId: 1, reversibility: 'partial', reversalCost: null, ruinRisk: false }),
        option({ optionId: 2, isStatusQuo: true }),
      ]),
    );
    expect(result.options[0]).toEqual({
      optionId: 1,
      class: 'ventana',
      byDoubt: true,
      reasons: ['reversal_cost_unknown'],
    });
    expect(result.class).toBe('ventana');
    expect(result.byDoubt).toBe(true);
  });

  it('a firm Ventana next to one by doubt makes the Dilemma Ventana not by doubt', () => {
    const result = classifyReversibility(
      dilemmaFacts([
        option({ optionId: 1, reversalCost: null }),
        option({ optionId: 2, reversalCost: 'high' }),
      ]),
    );
    expect(result.class).toBe('ventana');
    expect(result.byDoubt).toBe(false);
  });

  it('a Ventana status quo makes the Dilemma Ventana (not acting can also be irreversible)', () => {
    const result = classifyReversibility(
      dilemmaFacts([
        option({ optionId: 1 }),
        option({ optionId: 2, isStatusQuo: true, reversibility: 'no' }),
      ]),
    );
    expect(result.class).toBe('ventana');
    expect(result.byDoubt).toBe(false);
  });

  it('preserves the input order of the Options', () => {
    const result = classifyReversibility(
      dilemmaFacts([option({ optionId: 9 }), option({ optionId: 3 }), option({ optionId: 5 })]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 3, 5]);
  });

  it('the output only contains codes and the version (no prose or numbers except ids)', () => {
    const result = classifyReversibility(dilemmaFacts([option({ optionId: 1, ruinRisk: null })]));
    expect(Object.keys(result).sort()).toEqual(['byDoubt', 'class', 'engineVersion', 'options']);
    expect(Object.keys(result.options[0]).sort()).toEqual(['byDoubt', 'class', 'optionId', 'reasons']);
  });
});

describe('rule 1: rejected input', () => {
  function expectEngineError(fn: () => unknown, code: EngineInputErrorCode) {
    let caught: unknown;
    try {
      fn();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EngineInputError);
    expect((caught as EngineInputError).code).toBe(code);
    expect((caught as EngineInputError).name).toBe('EngineInputError');
  }

  it('Facts not confirmed -> facts_not_confirmed (even if they would be Canica)', () => {
    expectEngineError(
      () => classifyReversibility(dilemmaFacts([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('no Options -> no_options', () => {
    expectEngineError(() => classifyReversibility(dilemmaFacts([])), 'no_options');
  });

  it('duplicate optionId -> duplicate_option', () => {
    expectEngineError(
      () => classifyReversibility(dilemmaFacts([option({ optionId: 4 }), option({ optionId: 4 })])),
      'duplicate_option',
    );
  });

  it.each<[string, Partial<Record<keyof OptionFacts, unknown>>]>([
    ['reversibility maybe', { reversibility: 'maybe' }],
    ['reversibility undefined', { reversibility: undefined }],
    ['reversalCost extreme', { reversalCost: 'extreme' }],
    ['ruinRisk as text', { ruinRisk: 'yes' }],
    ['ruinDomains with invalid value', { ruinDomains: ['finances', 'love'] }],
    ['ruinDomains not an array', { ruinDomains: 'finances' }],
    ['optionId 0', { optionId: 0 }],
    ['optionId 1.5', { optionId: 1.5 }],
    ['optionId negative', { optionId: -2 }],
    ['optionId text', { optionId: '1' }],
  ])('%s -> invalid_fact_value', (_label, overrides) => {
    const bad = { ...option(), ...overrides } as unknown as OptionFacts;
    expectEngineError(() => classifyOptionReversibility(bad), 'invalid_fact_value');
    expectEngineError(() => classifyReversibility(dilemmaFacts([bad])), 'invalid_fact_value');
  });

  it('one invalid Option invalidates the whole Dilemma even if the rest is Canica', () => {
    const bad = option({ optionId: 2, reversibility: 'maybe' as unknown as Reversibility });
    expectEngineError(
      () => classifyReversibility(dilemmaFacts([option({ optionId: 1 }), bad])),
      'invalid_fact_value',
    );
  });

  it('the error message does not include user content', () => {
    const bad = option({
      lMax: { text: 'SECRET', boundedness: null, magnitude: null },
      reversalCost: 'SECRET' as unknown as Level,
    });
    expect(() => classifyOptionReversibility(bad)).toThrow(
      new EngineInputError('invalid_fact_value', 'reversalCost'),
    );
    try {
      classifyOptionReversibility(bad);
    } catch (error) {
      expect((error as Error).message).toBe('invalid_fact_value: reversalCost');
      expect((error as Error).message).not.toContain('SECRET');
    }
  });
});

describe('rule 1: determinism and isolation', () => {
  it('scenario 5: same frozen input -> same output, without mutating the input', () => {
    const input = deepFreeze(
      dilemmaFacts([
        option({ optionId: 1, reversibility: 'partial', reversalCost: null }),
        option({ optionId: 2, isStatusQuo: true, ruinRisk: true, ruinDomains: ['health'] }),
      ]),
    );
    const snapshot = JSON.stringify(input);
    const first = classifyReversibility(input);
    const second = classifyReversibility(input);
    expect(second).toEqual(first);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('changing R2–R6 fields, texts or ruinDomains does not alter the output', () => {
    combinations().forEach(([r, ruin, c]) => {
      const base = option({ reversibility: r, ruinRisk: ruin, reversalCost: c });
      const varied = option({
        reversibility: r,
        ruinRisk: ruin,
        reversalCost: c,
        isStatusQuo: true,
        ruinDomains: ['health', 'legal', 'reputation'],
        lMax: { text: 'lose 12 months of savings', boundedness: 'unbounded', magnitude: 'high' },
        upside: { text: 'learn', shape: 'open', magnitude: null },
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
        addsComplexity: true,
        subtractiveAlternativeExists: false,
      });
      expect(classifyOptionReversibility(varied)).toEqual(classifyOptionReversibility(base));
      expect(
        classifyReversibility(dilemmaFacts([varied], { candidateAssumptions: ['a', 'b'] })),
      ).toEqual(classifyReversibility(dilemmaFacts([base])));
    });
  });
});
