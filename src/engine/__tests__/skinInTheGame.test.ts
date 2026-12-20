// Rule 6 (Skin in the Game): literal table of 9 combinations, properties, Dilemma, negatives,
// determinism and independence. The table's expected values are hand-written, not derived from
// the implementation.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyLindy,
  classifyOptionSkinInTheGame,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  type EngineInputErrorCode,
  type DilemmaFacts,
  type OptionFacts,
  type SkinInTheGameReason,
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
  affectsOthers: Fact,
  reliesOnAdviceWithoutSkin: Fact,
  overrides: Partial<OptionFacts> = {},
): OptionFacts {
  return option({ affectsOthers, reliesOnAdviceWithoutSkin, ...overrides });
}

type Row = [Fact, Fact, boolean, boolean, SkinInTheGameReason[]];

// [affectsOthers, reliesOnAdviceWithoutSkin, signal, byDoubt, reasons]
const TABLE: Row[] = [
  [true, true, true, false, ['affects_others', 'advice_without_skin']],
  [true, false, true, false, ['affects_others']],
  [true, null, true, false, ['affects_others', 'advice_without_skin_unknown']],
  [false, true, true, false, ['advice_without_skin']],
  [null, true, true, false, ['affects_others_unknown', 'advice_without_skin']],
  [null, null, true, true, ['affects_others_unknown', 'advice_without_skin_unknown']],
  [null, false, true, true, ['affects_others_unknown']],
  [false, null, true, true, ['advice_without_skin_unknown']],
  [false, false, false, false, ['no_others_affected', 'no_advice_without_skin']],
];

const VALUES: Fact[] = [true, false, null];

type Combo = [Fact, Fact];
const COMBOS: Combo[] = VALUES.flatMap((a) => VALUES.map((c): Combo => [a, c]));

const CANONICAL: SkinInTheGameReason[] = [
  'affects_others',
  'no_others_affected',
  'affects_others_unknown',
  'advice_without_skin',
  'no_advice_without_skin',
  'advice_without_skin_unknown',
];
const EXCLUDING: SkinInTheGameReason[] = ['no_others_affected', 'no_advice_without_skin'];

function classify([a, c]: Combo, overrides: Partial<OptionFacts> = {}) {
  return classifyOptionSkinInTheGame(facts(a, c, overrides));
}

/** Firm predicate per the letter of the rule: affected people the decision-maker does not bear "or" advice without risk. */
function fires([a, c]: Combo): boolean {
  return a === true || c === true;
}

/** All the ways to complete a combination's `null`s with known values. */
function completions([a, c]: Combo): Combo[] {
  const as: boolean[] = a === null ? [true, false] : [a];
  const cs: boolean[] = c === null ? [true, false] : [c];
  return as.flatMap((av) => cs.map((cv): Combo => [av, cv]));
}

describe('rule 6: literal decision table', () => {
  it('covers the 9 combinations without repetition', () => {
    expect(TABLE).toHaveLength(9);
    const keys = TABLE.map(([a, c]) => JSON.stringify([a, c]));
    expect(new Set(keys).size).toBe(9);
    for (const combo of COMBOS) {
      expect(keys).toContain(JSON.stringify(combo));
    }
  });

  it.each(TABLE)(
    'affectsOthers=%p reliesOnAdviceWithoutSkin=%p -> signal=%p byDoubt=%p %p',
    (affectsOthers, reliesOnAdviceWithoutSkin, signal, byDoubt, reasons) => {
      expect(
        classifyOptionSkinInTheGame(
          facts(affectsOthers, reliesOnAdviceWithoutSkin, { optionId: 7 }),
        ),
      ).toEqual({ optionId: 7, signal, byDoubt, reasons });
    },
  );

  it('count: 8 with Signal (5 firm + 3 by doubt) and 1 without Signal', () => {
    expect(TABLE.filter((row) => row[2])).toHaveLength(8);
    expect(TABLE.filter((row) => row[2] && !row[3])).toHaveLength(5);
    expect(TABLE.filter((row) => row[2] && row[3])).toHaveLength(3);
    expect(TABLE.filter((row) => !row[2])).toHaveLength(1);
  });
});

describe('rule 6: properties over the 9 combinations', () => {
  it('(a) firm (signal and not byDoubt) iff some fact is true', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt } = classify(combo);
      expect(signal && !byDoubt).toBe(combo.some((f) => f === true));
    }
  });

  it('(b) signal iff some completion without null triggers the predicate', () => {
    for (const combo of COMBOS) {
      expect(classify(combo).signal).toBe(completions(combo).some(fires));
    }
  });

  it('(c) byDoubt iff signal and some completion does not trigger it; byDoubt implies signal', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt } = classify(combo);
      expect(byDoubt).toBe(signal && !completions(combo).every(fires));
      if (byDoubt) expect(signal).toBe(true);
    }
  });

  it('(d) monotonicity: false -> null never removes the Signal; null -> true never removes it or adds byDoubt', () => {
    const replace = (combo: Combo, index: 0 | 1, value: Fact): Combo =>
      index === 0 ? [value, combo[1]] : [combo[0], value];
    let falseToNull = 0;
    let nullToTrue = 0;
    for (const combo of COMBOS) {
      const before = classify(combo);
      for (const index of [0, 1] as const) {
        if (combo[index] === false) {
          falseToNull += 1;
          const after = classify(replace(combo, index, null));
          if (before.signal) expect(after.signal).toBe(true);
        }
        if (combo[index] === null) {
          nullToTrue += 1;
          const after = classify(replace(combo, index, true));
          if (before.signal) expect(after.signal).toBe(true);
          if (!before.byDoubt) expect(after.byDoubt).toBe(false);
          expect(after.signal).toBe(true);
          expect(after.byDoubt).toBe(false);
        }
      }
    }
    expect(falseToNull).toBe(6);
    expect(nullToTrue).toBe(6);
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
        expect(reasons.some((reason) => EXCLUDING.includes(reason))).toBe(false);
        expect(reasons).toHaveLength(combo.filter((f) => f !== false).length);
        expect(byDoubt).toBe(reasons.every((reason) => reason.endsWith('_unknown')));
      } else {
        expect(byDoubt).toBe(false);
        expect(reasons).toEqual(EXCLUDING);
      }
    }
  });

  it('(f) isStatusQuo, fields of R1-R5 and texts do not alter the output', () => {
    for (const combo of COMBOS) {
      const base = classify(combo);
      for (const isStatusQuo of [false, true]) {
        for (const ruinRisk of [false, true, null]) {
          for (const addsComplexity of [false, true, null]) {
            for (const reliesOnUntestedNovelty of [false, true, null]) {
              const varied = classify(combo, {
                isStatusQuo,
                ruinRisk,
                addsComplexity,
                reliesOnUntestedNovelty,
                subtractiveAlternativeExists: true,
                longStandingAlternativeExists: true,
                reversibility: 'no',
                reversalCost: 'high',
                ruinDomains: ['health', 'legal'],
                lMax: { text: 'free text', boundedness: 'unbounded', magnitude: 'high' },
                upside: { text: 'other text', shape: 'open', magnitude: null },
              });
              expect(varied).toEqual(base);
            }
          }
        }
      }
    }
  });
});

describe('rule 6: Dilemma', () => {
  it('scenario 1: firm Signal for affected people ("Should I recommend my brother invest in X?") and status quo without Signal', () => {
    const result = classifySkinInTheGame(
      dilemmaFacts([
        facts(false, false, { optionId: 1, isStatusQuo: true }),
        facts(true, false, { optionId: 2 }),
      ]),
    );
    expect(ENGINE_VERSION).toBe('0.10.0');
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        {
          optionId: 1,
          signal: false,
          byDoubt: false,
          reasons: ['no_others_affected', 'no_advice_without_skin'],
        },
        { optionId: 2, signal: true, byDoubt: false, reasons: ['affects_others'] },
      ],
      signals: [{ code: 'skin_in_the_game', optionId: 2, byDoubt: false }],
    });
  });

  it('scenario 2: firm Signal for advice from someone who bears no consequences', () => {
    const result = classifySkinInTheGame(
      dilemmaFacts([facts(false, true, { optionId: 1 }), facts(null, true, { optionId: 2 })]),
    );
    expect(result.options).toEqual([
      { optionId: 1, signal: true, byDoubt: false, reasons: ['advice_without_skin'] },
      {
        optionId: 2,
        signal: true,
        byDoubt: false,
        reasons: ['affects_others_unknown', 'advice_without_skin'],
      },
    ]);
    expect(result.signals).toEqual([
      { code: 'skin_in_the_game', optionId: 1, byDoubt: false },
      { code: 'skin_in_the_game', optionId: 2, byDoubt: false },
    ]);
  });

  it('scenario 3: doubt never discards the Signal; only false/false avoids it', () => {
    const result = classifySkinInTheGame(
      dilemmaFacts([
        facts(null, null, { optionId: 1 }),
        facts(null, false, { optionId: 2 }),
        facts(false, null, { optionId: 3 }),
        facts(false, false, { optionId: 4 }),
      ]),
    );
    expect(result.options).toEqual([
      {
        optionId: 1,
        signal: true,
        byDoubt: true,
        reasons: ['affects_others_unknown', 'advice_without_skin_unknown'],
      },
      { optionId: 2, signal: true, byDoubt: true, reasons: ['affects_others_unknown'] },
      { optionId: 3, signal: true, byDoubt: true, reasons: ['advice_without_skin_unknown'] },
      {
        optionId: 4,
        signal: false,
        byDoubt: false,
        reasons: ['no_others_affected', 'no_advice_without_skin'],
      },
    ]);
    expect(result.signals).toEqual([
      { code: 'skin_in_the_game', optionId: 1, byDoubt: true },
      { code: 'skin_in_the_game', optionId: 2, byDoubt: true },
      { code: 'skin_in_the_game', optionId: 3, byDoubt: true },
    ]);
  });

  it('the status quo gets a Signal if its own facts trigger it (no special case)', () => {
    const result = classifySkinInTheGame(
      dilemmaFacts([
        facts(true, false, { optionId: 1, isStatusQuo: true }),
        facts(false, false, { optionId: 2 }),
      ]),
    );
    expect(result.options[0]).toEqual({
      optionId: 1,
      signal: true,
      byDoubt: false,
      reasons: ['affects_others'],
    });
    expect(result.signals).toEqual([{ code: 'skin_in_the_game', optionId: 1, byDoubt: false }]);
  });

  it('one Signal per Option with signal in input order; order preserved', () => {
    const result = classifySkinInTheGame(
      dilemmaFacts([
        facts(false, false, { optionId: 9 }),
        facts(null, false, { optionId: 4 }),
        facts(false, false, { optionId: 2, isStatusQuo: true }),
        facts(true, true, { optionId: 5 }),
      ]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 4, 2, 5]);
    expect(result.signals).toEqual([
      { code: 'skin_in_the_game', optionId: 4, byDoubt: true },
      { code: 'skin_in_the_game', optionId: 5, byDoubt: false },
    ]);
  });

  it('reordering the Options only reorders the output (no dependency between Options)', () => {
    const list = [
      facts(true, false, { optionId: 1 }),
      facts(false, false, { optionId: 2, isStatusQuo: true }),
      facts(null, null, { optionId: 3 }),
    ];
    const forward = classifySkinInTheGame(dilemmaFacts(list));
    const backward = classifySkinInTheGame(dilemmaFacts([...list].reverse()));
    expect(backward.options).toEqual([...forward.options].reverse());
    expect(backward.signals).toEqual([...forward.signals].reverse());
  });

  it('exact keys; no numbers, % or prose except optionId and engineVersion', () => {
    const result = classifySkinInTheGame(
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
    // All remaining strings are known keys or codes (no names or free text).
    const allowed = new Set<string>([
      'options',
      'signals',
      'signal',
      'byDoubt',
      'reasons',
      'code',
      'skin_in_the_game',
      ...CANONICAL,
    ]);
    for (const [, token] of json.matchAll(/"([^"]*)"/g)) {
      expect(allowed.has(token)).toBe(true);
    }
  });
});

describe('rule 6: rejected input', () => {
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
      () => classifySkinInTheGame(dilemmaFacts([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('no Options', () => {
    expectError(() => classifySkinInTheGame(dilemmaFacts([])), 'no_options');
  });

  it('facts not an object', () => {
    expectError(
      () => classifySkinInTheGame(null as unknown as DilemmaFacts),
      'invalid_fact_value',
      'facts',
    );
  });

  it('duplicate optionId', () => {
    expectError(
      () => classifySkinInTheGame(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('invalid optionId %p', (optionId) => {
    expectError(
      () => classifyOptionSkinInTheGame(option({ optionId: optionId as number })),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Option not an object', () => {
    expectError(
      () => classifySkinInTheGame(dilemmaFacts([null as unknown as OptionFacts])),
      'invalid_fact_value',
      'option',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['affectsOthers', { affectsOthers: 'yes' as unknown as boolean }, 'yes'],
    ['affectsOthers', { affectsOthers: 'true' as unknown as boolean }, 'true'],
    ['affectsOthers', { affectsOthers: 1 as unknown as boolean }, '1'],
    ['affectsOthers', { affectsOthers: undefined as unknown as boolean }, 'undefined'],
    [
      'reliesOnAdviceWithoutSkin',
      { reliesOnAdviceWithoutSkin: 'no' as unknown as boolean },
      'no',
    ],
    ['reliesOnAdviceWithoutSkin', { reliesOnAdviceWithoutSkin: 0 as unknown as boolean }, '0'],
    [
      'reliesOnAdviceWithoutSkin',
      { reliesOnAdviceWithoutSkin: undefined as unknown as boolean },
      'undefined',
    ],
  ];

  it.each(invalidFields)('invalid field %s (%#): names the field and not the value', (field, overrides, value) => {
    expectError(() => classifyOptionSkinInTheGame(option(overrides)), 'invalid_fact_value', field);
    expectError(
      () => classifySkinInTheGame(dilemmaFacts([option(overrides)])),
      'invalid_fact_value',
      field,
    );
    let message = '';
    try {
      classifyOptionSkinInTheGame(option(overrides));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('validates affectsOthers before reliesOnAdviceWithoutSkin', () => {
    expectError(
      () =>
        classifyOptionSkinInTheGame(
          option({
            affectsOthers: 'yes' as unknown as boolean,
            reliesOnAdviceWithoutSkin: 'no' as unknown as boolean,
          }),
        ),
      'invalid_fact_value',
      'affectsOthers',
    );
  });

  it('does not validate fields it does not use (lMax, upside, ruinRisk, reliesOnUntestedNovelty, ...)', () => {
    const odd = option({
      affectsOthers: true,
      reliesOnAdviceWithoutSkin: false,
      lMax: null as unknown as OptionFacts['lMax'],
      upside: { text: '', shape: 'huge' as unknown as OptionFacts['upside']['shape'], magnitude: null },
      ruinRisk: 'yes' as unknown as boolean,
      reliesOnUntestedNovelty: 'yes' as unknown as boolean,
      longStandingAlternativeExists: 'no' as unknown as boolean,
      addsComplexity: 'yes' as unknown as boolean,
      subtractiveAlternativeExists: 'no' as unknown as boolean,
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      reversalCost: 'huge' as unknown as OptionFacts['reversalCost'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
    });
    expect(classifyOptionSkinInTheGame(odd).signal).toBe(true);
  });
});

describe('rule 6: determinism, independence and no R1-R5 regression', () => {
  const input = (): DilemmaFacts =>
    dilemmaFacts([
      facts(true, false, { optionId: 1 }),
      facts(null, null, { optionId: 2, isStatusQuo: true }),
      facts(false, false, { optionId: 3, ruinDomains: ['health'] }),
    ]);

  it('same frozen input -> same output, without mutating the input', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifySkinInTheGame(frozen);
    const second = classifySkinInTheGame(frozen);
    expect(second).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('varying fields R6 does not use does not change its output', () => {
    const base = classifySkinInTheGame(input());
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
        reliesOnUntestedNovelty: true,
        longStandingAlternativeExists: true,
        addsComplexity: true,
        subtractiveAlternativeExists: false,
      })),
      { candidateAssumptions: ['assumption'] },
    );
    expect(classifySkinInTheGame(varied)).toEqual(base);
  });

  it('R1-R5 do not validate the R6 fields and do not change except engineVersion', () => {
    const odd = option({
      optionId: 1,
      affectsOthers: 'yes' as unknown as boolean,
      reliesOnAdviceWithoutSkin: 'yes' as unknown as boolean,
    });
    const clean = option({ optionId: 1 });
    const r1 = classifyReversibility(dilemmaFacts([odd]));
    const r2 = classifyAsymmetry(dilemmaFacts([odd]));
    const r3 = classifyBarbell(dilemmaFacts([odd]));
    const r4 = classifyViaNegativa(dilemmaFacts([odd]));
    const r5 = classifyLindy(dilemmaFacts([odd]));
    for (const r of [r1, r2, r3, r4, r5]) {
      expect(r.engineVersion).toBe('0.10.0');
    }
    expect(r1).toEqual(classifyReversibility(dilemmaFacts([clean])));
    expect(r2).toEqual(classifyAsymmetry(dilemmaFacts([clean])));
    expect(r3).toEqual(classifyBarbell(dilemmaFacts([clean])));
    expect(r4).toEqual(classifyViaNegativa(dilemmaFacts([clean])));
    expect(r5).toEqual(classifyLindy(dilemmaFacts([clean])));
  });
});
