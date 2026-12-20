// Rule 4 (Via Negativa): literal table of 9 combinations, properties, Dilemma, negatives,
// determinism and independence. The table's expected values are hand-written, not derived from
// the implementation.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyOptionViaNegativa,
  classifyReversibility,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  type EngineInputErrorCode,
  type DilemmaFacts,
  type OptionFacts,
  type ViaNegativaReason,
} from '@/engine';

function option(overrides: Partial<OptionFacts> = {}): OptionFacts {
  return {
    optionId: 1,
    isStatusQuo: false,
    reversibility: 'yes',
    reversalCost: 'low',
    ruinRisk: false,
    ruinDomains: [],
    lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
    upside: { text: '', shape: 'bounded', magnitude: null },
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

type Fact = boolean | null;

function facts(
  addsComplexity: Fact,
  subtractiveAlternativeExists: Fact,
  overrides: Partial<OptionFacts> = {},
): OptionFacts {
  return option({ addsComplexity, subtractiveAlternativeExists, ...overrides });
}

type Row = [Fact, Fact, boolean, boolean, ViaNegativaReason[]];

// [addsComplexity, subtractiveAlternativeExists, signal, byDoubt, reasons]
const TABLE: Row[] = [
  [true, true, true, false, ['adds_complexity', 'subtractive_alternative']],
  [true, null, true, true, ['adds_complexity', 'subtractive_alternative_unknown']],
  [null, true, true, true, ['adds_complexity_unknown', 'subtractive_alternative']],
  [null, null, true, true, ['adds_complexity_unknown', 'subtractive_alternative_unknown']],
  [false, true, false, false, ['no_added_complexity']],
  [false, null, false, false, ['no_added_complexity']],
  [true, false, false, false, ['no_subtractive_alternative']],
  [null, false, false, false, ['no_subtractive_alternative']],
  [false, false, false, false, ['no_added_complexity', 'no_subtractive_alternative']],
];

const VALUES: Fact[] = [true, false, null];

type Combo = [Fact, Fact];
const COMBOS: Combo[] = VALUES.flatMap((a) => VALUES.map((s): Combo => [a, s]));

const CANONICAL: ViaNegativaReason[] = [
  'adds_complexity',
  'no_added_complexity',
  'adds_complexity_unknown',
  'subtractive_alternative',
  'no_subtractive_alternative',
  'subtractive_alternative_unknown',
];
const EXCLUDING: ViaNegativaReason[] = ['no_added_complexity', 'no_subtractive_alternative'];

function classify([a, s]: Combo, overrides: Partial<OptionFacts> = {}) {
  return classifyOptionViaNegativa(facts(a, s, overrides));
}

/** Firm per the letter of the rule: adds complexity and a subtractive alternative exists. */
function isFirmCombo([a, s]: Combo): boolean {
  return a === true && s === true;
}

/** All the ways to complete a combination's `null`s with known values. */
function completions([a, s]: Combo): Combo[] {
  const as: boolean[] = a === null ? [true, false] : [a];
  const ss: boolean[] = s === null ? [true, false] : [s];
  return as.flatMap((av) => ss.map((sv): Combo => [av, sv]));
}

describe('rule 4: literal decision table', () => {
  it('covers the 9 combinations without repetition', () => {
    expect(TABLE).toHaveLength(9);
    const keys = TABLE.map(([a, s]) => JSON.stringify([a, s]));
    expect(new Set(keys).size).toBe(9);
    for (const combo of COMBOS) {
      expect(keys).toContain(JSON.stringify(combo));
    }
  });

  it.each(TABLE)(
    'addsComplexity=%p subtractiveAlternativeExists=%p -> signal=%p byDoubt=%p %p',
    (addsComplexity, subtractiveAlternativeExists, signal, byDoubt, reasons) => {
      expect(
        classifyOptionViaNegativa(facts(addsComplexity, subtractiveAlternativeExists, { optionId: 7 })),
      ).toEqual({ optionId: 7, signal, byDoubt, reasons });
    },
  );

  it('count: 4 with Signal (1 firm + 3 by doubt) and 5 without Signal', () => {
    expect(TABLE.filter((row) => row[2])).toHaveLength(4);
    expect(TABLE.filter((row) => row[2] && !row[3])).toHaveLength(1);
    expect(TABLE.filter((row) => row[2] && row[3])).toHaveLength(3);
    expect(TABLE.filter((row) => !row[2])).toHaveLength(5);
  });
});

describe('rule 4: properties over the 9 combinations', () => {
  it('(a) firm (signal and not byDoubt) iff true / true', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt } = classify(combo);
      expect(signal && !byDoubt).toBe(isFirmCombo(combo));
    }
  });

  it('(b) signal iff some completion without null is firm', () => {
    for (const combo of COMBOS) {
      expect(classify(combo).signal).toBe(completions(combo).some(isFirmCombo));
    }
  });

  it('(c) byDoubt iff signal and not firm; byDoubt implies signal', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt } = classify(combo);
      expect(byDoubt).toBe(signal && !isFirmCombo(combo));
      if (byDoubt) expect(signal).toBe(true);
    }
  });

  it('(d) monotonicity: changing a known fact to null never removes the Signal', () => {
    const toNull: ((c: Combo) => Combo | null)[] = [
      ([a, s]) => (a === null ? null : [null, s]),
      ([a, s]) => (s === null ? null : [a, null]),
    ];
    let checked = 0;
    for (const combo of COMBOS) {
      if (!classify(combo).signal) continue;
      for (const change of toNull) {
        const doubtful = change(combo);
        if (doubtful === null) continue;
        checked += 1;
        expect(classify(doubtful).signal).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('(e) reasons non-empty, no duplicates, canonical order; content depends on whether there is a Signal', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt, reasons } = classify(combo);
      expect(reasons.length).toBeGreaterThan(0);
      expect(new Set(reasons).size).toBe(reasons.length);
      const positions = reasons.map((reason) => CANONICAL.indexOf(reason));
      expect(positions.every((p) => p >= 0)).toBe(true);
      expect([...positions].sort((x, y) => x - y)).toEqual(positions);
      if (signal) {
        expect(reasons).toHaveLength(2);
        expect(reasons.some((reason) => EXCLUDING.includes(reason))).toBe(false);
        expect(byDoubt).toBe(reasons.some((reason) => reason.endsWith('_unknown')));
      } else {
        expect(byDoubt).toBe(false);
        expect(reasons.every((reason) => EXCLUDING.includes(reason))).toBe(true);
      }
    }
  });

  it('(f) isStatusQuo, fields of R1-R3, R5-R6 and texts do not alter the output', () => {
    for (const combo of COMBOS) {
      const base = classify(combo);
      for (const isStatusQuo of [false, true]) {
        for (const ruinRisk of [false, true, null]) {
          const varied = classify(combo, {
            isStatusQuo,
            ruinRisk,
            reversibility: 'no',
            reversalCost: 'high',
            ruinDomains: ['health', 'legal'],
            lMax: { text: 'free text', boundedness: 'unbounded', magnitude: 'high' },
            upside: { text: 'other text', shape: 'open', magnitude: null },
            affectsOthers: true,
            reliesOnAdviceWithoutSkin: false,
            reliesOnUntestedNovelty: true,
            longStandingAlternativeExists: false,
          });
          expect(varied).toEqual(base);
        }
      }
    }
  });
});

describe('rule 4: Dilemma', () => {
  it('scenario 1: firm Signal (domain example 2) and status quo without Signal', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(false, null, { optionId: 1, isStatusQuo: true }),
        facts(true, true, { optionId: 2 }),
      ]),
    );
    expect(ENGINE_VERSION).toBe('0.10.0');
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        { optionId: 1, signal: false, byDoubt: false, reasons: ['no_added_complexity'] },
        {
          optionId: 2,
          signal: true,
          byDoubt: false,
          reasons: ['adds_complexity', 'subtractive_alternative'],
        },
      ],
      signals: [{ code: 'via_negativa', optionId: 2, byDoubt: false }],
    });
  });

  it('scenario 2: negatives without Signal', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(true, false, { optionId: 1 }),
        facts(false, true, { optionId: 2 }),
        facts(false, false, { optionId: 3 }),
      ]),
    );
    expect(result.options).toEqual([
      { optionId: 1, signal: false, byDoubt: false, reasons: ['no_subtractive_alternative'] },
      { optionId: 2, signal: false, byDoubt: false, reasons: ['no_added_complexity'] },
      {
        optionId: 3,
        signal: false,
        byDoubt: false,
        reasons: ['no_added_complexity', 'no_subtractive_alternative'],
      },
    ]);
    expect(result.signals).toEqual([]);
  });

  it('scenario 3: doubt never discards the Signal', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(null, null, { optionId: 1 }),
        facts(true, null, { optionId: 2 }),
        facts(null, false, { optionId: 3 }),
      ]),
    );
    expect(result.options).toEqual([
      {
        optionId: 1,
        signal: true,
        byDoubt: true,
        reasons: ['adds_complexity_unknown', 'subtractive_alternative_unknown'],
      },
      {
        optionId: 2,
        signal: true,
        byDoubt: true,
        reasons: ['adds_complexity', 'subtractive_alternative_unknown'],
      },
      { optionId: 3, signal: false, byDoubt: false, reasons: ['no_subtractive_alternative'] },
    ]);
    expect(result.signals).toEqual([
      { code: 'via_negativa', optionId: 1, byDoubt: true },
      { code: 'via_negativa', optionId: 2, byDoubt: true },
    ]);
  });

  it('the status quo gets a Signal if its own facts trigger it (no special case)', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(true, true, { optionId: 1, isStatusQuo: true }),
        facts(false, false, { optionId: 2 }),
      ]),
    );
    expect(result.options[0]).toEqual({
      optionId: 1,
      signal: true,
      byDoubt: false,
      reasons: ['adds_complexity', 'subtractive_alternative'],
    });
    expect(result.signals).toEqual([{ code: 'via_negativa', optionId: 1, byDoubt: false }]);
  });

  it('the presence of a status quo does not create a subtractive alternative for another Option', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(null, null, { optionId: 1, isStatusQuo: true }),
        facts(true, false, { optionId: 2 }),
      ]),
    );
    expect(result.options[1]).toEqual({
      optionId: 2,
      signal: false,
      byDoubt: false,
      reasons: ['no_subtractive_alternative'],
    });
    expect(result.signals).toEqual([{ code: 'via_negativa', optionId: 1, byDoubt: true }]);
  });

  it('one Signal per Option with signal in input order; order preserved', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(true, null, { optionId: 9 }),
        facts(false, true, { optionId: 4 }),
        facts(true, true, { optionId: 2, isStatusQuo: true }),
        facts(null, false, { optionId: 5 }),
      ]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 4, 2, 5]);
    expect(result.signals).toEqual([
      { code: 'via_negativa', optionId: 9, byDoubt: true },
      { code: 'via_negativa', optionId: 2, byDoubt: false },
    ]);
  });

  it('reordering the Options only reorders the output (no dependency between Options)', () => {
    const list = [
      facts(true, true, { optionId: 1 }),
      facts(null, false, { optionId: 2, isStatusQuo: true }),
      facts(null, null, { optionId: 3 }),
    ];
    const forward = classifyViaNegativa(dilemmaFacts(list));
    const backward = classifyViaNegativa(dilemmaFacts([...list].reverse()));
    expect(backward.options).toEqual([...forward.options].reverse());
    expect(backward.signals).toEqual([...forward.signals].reverse());
  });

  it('exact keys and no numbers or % except optionId and engineVersion', () => {
    const result = classifyViaNegativa(
      dilemmaFacts([
        facts(true, true, { optionId: 1 }),
        facts(null, null, { optionId: 2 }),
        facts(false, false, { optionId: 3 }),
      ]),
    );
    expect(Object.keys(result)).toEqual(['engineVersion', 'options', 'signals']);
    for (const o of result.options) {
      expect(Object.keys(o)).toEqual(['optionId', 'signal', 'byDoubt', 'reasons']);
    }
    expect(result.signals).toHaveLength(2);
    for (const s of result.signals) {
      expect(Object.keys(s)).toEqual(['code', 'optionId', 'byDoubt']);
    }
    const json = JSON.stringify(result)
      .replace(/"engineVersion":"[^"]*"/, '')
      .replace(/"optionId":\d+/g, '');
    expect(json).not.toMatch(/\d|%/);
  });
});

describe('rule 4: rejected input', () => {
  function expectError(fn: () => unknown, code: EngineInputErrorCode, field?: string): void {
    let caught: unknown;
    try {
      fn();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(EngineInputError);
    const error = caught as EngineInputError;
    expect(error.code).toBe(code);
    expect(error.message).toBe(field ? `${code}: ${field}` : code);
  }

  it('Facts not confirmed', () => {
    expectError(
      () => classifyViaNegativa(dilemmaFacts([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('no Options', () => {
    expectError(() => classifyViaNegativa(dilemmaFacts([])), 'no_options');
  });

  it('facts not an object', () => {
    expectError(
      () => classifyViaNegativa(null as unknown as DilemmaFacts),
      'invalid_fact_value',
      'facts',
    );
  });

  it('duplicate optionId', () => {
    expectError(
      () => classifyViaNegativa(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('invalid optionId %p', (optionId) => {
    expectError(
      () => classifyOptionViaNegativa(option({ optionId: optionId as number })),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Option not an object', () => {
    expectError(
      () => classifyViaNegativa(dilemmaFacts([null as unknown as OptionFacts])),
      'invalid_fact_value',
      'option',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['addsComplexity', { addsComplexity: 'yes' as unknown as boolean }, 'yes'],
    ['addsComplexity', { addsComplexity: 'true' as unknown as boolean }, 'true'],
    ['addsComplexity', { addsComplexity: 1 as unknown as boolean }, '1'],
    ['addsComplexity', { addsComplexity: undefined as unknown as boolean }, 'undefined'],
    ['subtractiveAlternativeExists', { subtractiveAlternativeExists: 'no' as unknown as boolean }, 'no'],
    ['subtractiveAlternativeExists', { subtractiveAlternativeExists: 0 as unknown as boolean }, '0'],
    [
      'subtractiveAlternativeExists',
      { subtractiveAlternativeExists: undefined as unknown as boolean },
      'undefined',
    ],
  ];

  it.each(invalidFields)('invalid field %s (%#): names the field and not the value', (field, overrides, value) => {
    expectError(() => classifyOptionViaNegativa(option(overrides)), 'invalid_fact_value', field);
    expectError(() => classifyViaNegativa(dilemmaFacts([option(overrides)])), 'invalid_fact_value', field);
    let message = '';
    try {
      classifyOptionViaNegativa(option(overrides));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('validates addsComplexity before subtractiveAlternativeExists', () => {
    expectError(
      () =>
        classifyOptionViaNegativa(
          option({
            addsComplexity: 'yes' as unknown as boolean,
            subtractiveAlternativeExists: 'no' as unknown as boolean,
          }),
        ),
      'invalid_fact_value',
      'addsComplexity',
    );
  });

  it('does not validate fields it does not use (lMax, upside, ruinRisk, reversibility, reversalCost, ruinDomains)', () => {
    const odd = option({
      addsComplexity: true,
      subtractiveAlternativeExists: true,
      lMax: null as unknown as OptionFacts['lMax'],
      upside: { text: '', shape: 'huge' as unknown as OptionFacts['upside']['shape'], magnitude: null },
      ruinRisk: 'yes' as unknown as boolean,
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      reversalCost: 'huge' as unknown as OptionFacts['reversalCost'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
    });
    expect(classifyOptionViaNegativa(odd).signal).toBe(true);
  });
});

describe('rule 4: determinism, independence and no R1-R3 regression', () => {
  const input = (): DilemmaFacts =>
    dilemmaFacts([
      facts(true, true, { optionId: 1 }),
      facts(null, null, { optionId: 2, isStatusQuo: true }),
      facts(false, true, { optionId: 3, ruinDomains: ['health'] }),
    ]);

  it('same frozen input -> same output, without mutating the input', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyViaNegativa(frozen);
    const second = classifyViaNegativa(frozen);
    expect(second).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('varying fields R4 does not use does not change its output', () => {
    const base = classifyViaNegativa(input());
    const varied = dilemmaFacts(
      input().options.map((o) => ({
        ...o,
        isStatusQuo: !o.isStatusQuo,
        ruinRisk: null,
        reversibility: 'no' as const,
        reversalCost: 'high' as const,
        ruinDomains: ['legal', 'reputation'] as const,
        lMax: { text: 'free text', boundedness: null, magnitude: 'low' as const },
        upside: { text: 'other text', shape: 'open' as const, magnitude: null },
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
      })),
      { candidateAssumptions: ['assumption'] },
    );
    expect(classifyViaNegativa(varied)).toEqual(base);
  });

  it('R1-R3 do not validate the R4 fields and do not change except engineVersion', () => {
    const odd = option({
      optionId: 1,
      addsComplexity: 'yes' as unknown as boolean,
      subtractiveAlternativeExists: 'no' as unknown as boolean,
    });
    const clean = option({ optionId: 1 });
    const r1 = classifyReversibility(dilemmaFacts([odd]));
    const r2 = classifyAsymmetry(dilemmaFacts([odd]));
    const r3 = classifyBarbell(dilemmaFacts([odd]));
    expect(r1.engineVersion).toBe('0.10.0');
    expect(r2.engineVersion).toBe('0.10.0');
    expect(r3.engineVersion).toBe('0.10.0');
    expect(r1).toEqual(classifyReversibility(dilemmaFacts([clean])));
    expect(r2).toEqual(classifyAsymmetry(dilemmaFacts([clean])));
    expect(r3).toEqual(classifyBarbell(dilemmaFacts([clean])));
    expect(r3.signals).toEqual([{ code: 'barbell', optionId: 1, byDoubt: false }]);
  });
});
