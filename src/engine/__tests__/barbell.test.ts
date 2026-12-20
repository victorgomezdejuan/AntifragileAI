// Rule 3 (Barbell): literal table of 36 combinations, properties, Dilemma, negatives,
// determinism and independence. The table's expected values are hand-written, not derived from
// the implementation.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyOptionAsymmetry,
  classifyOptionBarbell,
  classifyOptionReversibility,
  classifyReversibility,
  ENGINE_VERSION,
  EngineInputError,
  type BarbellReason,
  type Boundedness,
  type EngineInputErrorCode,
  type DilemmaFacts,
  type Level,
  type OptionFacts,
  type UpsideShape,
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
    // Declared non-accelerating harm and gains from variability, so R2 reaches its Upside step (0.8.0).
    harmAccelerates: false,
    gainsFromVariability: true,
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

function facts(
  boundedness: Boundedness | null,
  magnitude: Level | null,
  shape: UpsideShape | null,
  overrides: Partial<OptionFacts> = {},
): OptionFacts {
  return option({
    lMax: { text: '', boundedness, magnitude },
    upside: { text: '', shape, magnitude: null },
    ...overrides,
  });
}

type Row = [Boundedness | null, Level | null, UpsideShape | null, boolean, boolean, BarbellReason[]];

// [lMax.boundedness, lMax.magnitude, upside.shape, signal, byDoubt, reasons]
const TABLE: Row[] = [
  // boundedness = bounded
  ['bounded', 'low', 'bounded', false, false, ['l_max_magnitude_low']],
  ['bounded', 'low', 'open', false, false, ['l_max_magnitude_low', 'upside_open']],
  ['bounded', 'low', null, false, false, ['l_max_magnitude_low']],
  ['bounded', 'medium', 'bounded', true, false, ['l_max_bounded', 'l_max_magnitude_medium', 'upside_bounded']],
  ['bounded', 'medium', 'open', false, false, ['upside_open']],
  ['bounded', 'medium', null, true, true, ['l_max_bounded', 'l_max_magnitude_medium', 'upside_unknown']],
  ['bounded', 'high', 'bounded', true, false, ['l_max_bounded', 'l_max_magnitude_high', 'upside_bounded']],
  ['bounded', 'high', 'open', false, false, ['upside_open']],
  ['bounded', 'high', null, true, true, ['l_max_bounded', 'l_max_magnitude_high', 'upside_unknown']],
  ['bounded', null, 'bounded', true, true, ['l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded']],
  ['bounded', null, 'open', false, false, ['upside_open']],
  ['bounded', null, null, true, true, ['l_max_bounded', 'l_max_magnitude_unknown', 'upside_unknown']],
  // boundedness = unbounded (magnitude is not read)
  ['unbounded', 'low', 'bounded', false, false, ['l_max_unbounded']],
  ['unbounded', 'low', 'open', false, false, ['l_max_unbounded', 'upside_open']],
  ['unbounded', 'low', null, false, false, ['l_max_unbounded']],
  ['unbounded', 'medium', 'bounded', false, false, ['l_max_unbounded']],
  ['unbounded', 'medium', 'open', false, false, ['l_max_unbounded', 'upside_open']],
  ['unbounded', 'medium', null, false, false, ['l_max_unbounded']],
  ['unbounded', 'high', 'bounded', false, false, ['l_max_unbounded']],
  ['unbounded', 'high', 'open', false, false, ['l_max_unbounded', 'upside_open']],
  ['unbounded', 'high', null, false, false, ['l_max_unbounded']],
  ['unbounded', null, 'bounded', false, false, ['l_max_unbounded']],
  ['unbounded', null, 'open', false, false, ['l_max_unbounded', 'upside_open']],
  ['unbounded', null, null, false, false, ['l_max_unbounded']],
  // boundedness = null
  [null, 'low', 'bounded', false, false, ['l_max_magnitude_low']],
  [null, 'low', 'open', false, false, ['l_max_magnitude_low', 'upside_open']],
  [null, 'low', null, false, false, ['l_max_magnitude_low']],
  [null, 'medium', 'bounded', true, true, ['l_max_unknown', 'l_max_magnitude_medium', 'upside_bounded']],
  [null, 'medium', 'open', false, false, ['upside_open']],
  [null, 'medium', null, true, true, ['l_max_unknown', 'l_max_magnitude_medium', 'upside_unknown']],
  [null, 'high', 'bounded', true, true, ['l_max_unknown', 'l_max_magnitude_high', 'upside_bounded']],
  [null, 'high', 'open', false, false, ['upside_open']],
  [null, 'high', null, true, true, ['l_max_unknown', 'l_max_magnitude_high', 'upside_unknown']],
  [null, null, 'bounded', true, true, ['l_max_unknown', 'l_max_magnitude_unknown', 'upside_bounded']],
  [null, null, 'open', false, false, ['upside_open']],
  [null, null, null, true, true, ['l_max_unknown', 'l_max_magnitude_unknown', 'upside_unknown']],
];

const BOUNDED: (Boundedness | null)[] = ['bounded', 'unbounded', null];
const MAGNITUDES: (Level | null)[] = ['low', 'medium', 'high', null];
const SHAPES: (UpsideShape | null)[] = ['bounded', 'open', null];

type Combo = [Boundedness | null, Level | null, UpsideShape | null];
const COMBOS: Combo[] = BOUNDED.flatMap((b) =>
  MAGNITUDES.flatMap((m) => SHAPES.map((s): Combo => [b, m, s])),
);

const CANONICAL: BarbellReason[] = [
  'l_max_bounded',
  'l_max_unbounded',
  'l_max_unknown',
  'l_max_magnitude_low',
  'l_max_magnitude_medium',
  'l_max_magnitude_high',
  'l_max_magnitude_unknown',
  'upside_bounded',
  'upside_open',
  'upside_unknown',
];
const EXCLUDING: BarbellReason[] = ['l_max_unbounded', 'l_max_magnitude_low', 'upside_open'];

function classify([b, m, s]: Combo, overrides: Partial<OptionFacts> = {}) {
  return classifyOptionBarbell(facts(b, m, s, overrides));
}

/** Firm per the letter of the rule: bounded L_max, medium or high magnitude, bounded Upside. */
function isFirmCombo([b, m, s]: Combo): boolean {
  return b === 'bounded' && (m === 'medium' || m === 'high') && s === 'bounded';
}

/** All the ways to complete a combination's `null`s with known values. */
function completions([b, m, s]: Combo): Combo[] {
  const bs: Boundedness[] = b === null ? ['bounded', 'unbounded'] : [b];
  const ms: Level[] = m === null ? ['low', 'medium', 'high'] : [m];
  const ss: UpsideShape[] = s === null ? ['bounded', 'open'] : [s];
  return bs.flatMap((bv) => ms.flatMap((mv) => ss.map((sv): Combo => [bv, mv, sv])));
}

describe('rule 3: literal decision table', () => {
  it('covers the 36 combinations without repetition', () => {
    expect(TABLE).toHaveLength(36);
    const keys = TABLE.map(([b, m, s]) => JSON.stringify([b, m, s]));
    expect(new Set(keys).size).toBe(36);
    for (const combo of COMBOS) {
      expect(keys).toContain(JSON.stringify(combo));
    }
  });

  it.each(TABLE)(
    'boundedness=%p magnitude=%p shape=%p -> signal=%p byDoubt=%p %p',
    (boundedness, magnitude, shape, signal, byDoubt, reasons) => {
      expect(classifyOptionBarbell(facts(boundedness, magnitude, shape, { optionId: 7 }))).toEqual({
        optionId: 7,
        signal,
        byDoubt,
        reasons,
      });
    },
  );

  it('count: 12 with Signal (2 firm + 10 by doubt) and 24 without Signal', () => {
    expect(TABLE.filter((row) => row[3])).toHaveLength(12);
    expect(TABLE.filter((row) => row[3] && !row[4])).toHaveLength(2);
    expect(TABLE.filter((row) => row[3] && row[4])).toHaveLength(10);
    expect(TABLE.filter((row) => !row[3])).toHaveLength(24);
  });
});

describe('rule 3: properties over the 36 combinations', () => {
  it('(a) firm (signal and not byDoubt) iff bounded / medium|high / bounded', () => {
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
      ([b, m, s]) => (b === null ? null : [null, m, s]),
      ([b, m, s]) => (m === null ? null : [b, null, s]),
      ([b, m, s]) => (s === null ? null : [b, m, null]),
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
        expect(reasons).toHaveLength(3);
        expect(byDoubt).toBe(reasons.some((reason) => reason.endsWith('_unknown')));
      } else {
        expect(reasons.every((reason) => EXCLUDING.includes(reason))).toBe(true);
        if (combo[0] === 'unbounded') expect(reasons).not.toContain('l_max_magnitude_low');
      }
    }
  });

  it('(f) ruinRisk, isStatusQuo and fields of R1 and R4-R6 do not alter the output', () => {
    for (const combo of COMBOS) {
      const base = classify(combo);
      for (const ruinRisk of [false, true, null]) {
        for (const isStatusQuo of [false, true]) {
          const varied = classify(combo, {
            ruinRisk,
            isStatusQuo,
            reversibility: 'no',
            reversalCost: 'high',
            ruinDomains: ['health', 'legal'],
            affectsOthers: true,
            reliesOnAdviceWithoutSkin: false,
            reliesOnUntestedNovelty: true,
            longStandingAlternativeExists: false,
            addsComplexity: true,
            subtractiveAlternativeExists: true,
          });
          expect(varied).toEqual(base);
        }
      }
    }
  });

  it('(g) consistency with R2: signal implies non-convex profile; firm without Ruin implies linear', () => {
    for (const combo of COMBOS) {
      for (const ruinRisk of [false, true, null]) {
        const f = facts(combo[0], combo[1], combo[2], { ruinRisk });
        const barbell = classifyOptionBarbell(f);
        const asymmetry = classifyOptionAsymmetry(f);
        if (barbell.signal) expect(asymmetry.profile).not.toBe('convex');
        if (barbell.signal && !barbell.byDoubt && ruinRisk === false) {
          expect(asymmetry.profile).toBe('linear');
          expect(asymmetry.byDoubt).toBe(false);
        }
      }
    }
  });
});

describe('rule 3: Dilemma', () => {
  it('scenario 1: firm middle-ground Option and small-loss status quo', () => {
    const result = classifyBarbell(
      dilemmaFacts([
        facts('bounded', 'high', 'bounded', { optionId: 1 }),
        facts('bounded', 'low', 'bounded', { optionId: 2, isStatusQuo: true }),
      ]),
    );
    expect(ENGINE_VERSION).toBe('0.10.0');
    expect(result).toEqual({
      engineVersion: ENGINE_VERSION,
      options: [
        {
          optionId: 1,
          signal: true,
          byDoubt: false,
          reasons: ['l_max_bounded', 'l_max_magnitude_high', 'upside_bounded'],
        },
        { optionId: 2, signal: false, byDoubt: false, reasons: ['l_max_magnitude_low'] },
      ],
      signals: [{ code: 'barbell', optionId: 1, byDoubt: false }],
    });
  });

  it('scenario 2: open Upside, unbounded L_max or low magnitude have no Signal', () => {
    const result = classifyBarbell(
      dilemmaFacts([
        facts('bounded', 'low', 'open', { optionId: 1 }),
        facts('unbounded', 'high', 'bounded', { optionId: 2 }),
        facts('bounded', 'low', 'bounded', { optionId: 3 }),
        facts('bounded', 'high', 'open', { optionId: 4 }),
      ]),
    );
    expect(result.options).toEqual([
      { optionId: 1, signal: false, byDoubt: false, reasons: ['l_max_magnitude_low', 'upside_open'] },
      { optionId: 2, signal: false, byDoubt: false, reasons: ['l_max_unbounded'] },
      { optionId: 3, signal: false, byDoubt: false, reasons: ['l_max_magnitude_low'] },
      { optionId: 4, signal: false, byDoubt: false, reasons: ['upside_open'] },
    ]);
    expect(result.signals).toEqual([]);
  });

  it('scenario 3: doubt never discards the Signal', () => {
    const result = classifyBarbell(
      dilemmaFacts([
        facts('bounded', null, 'bounded', { optionId: 1 }),
        facts(null, 'medium', null, { optionId: 2 }),
        facts('bounded', null, 'open', { optionId: 3 }),
      ]),
    );
    expect(result.options).toEqual([
      {
        optionId: 1,
        signal: true,
        byDoubt: true,
        reasons: ['l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded'],
      },
      {
        optionId: 2,
        signal: true,
        byDoubt: true,
        reasons: ['l_max_unknown', 'l_max_magnitude_medium', 'upside_unknown'],
      },
      { optionId: 3, signal: false, byDoubt: false, reasons: ['upside_open'] },
    ]);
    expect(result.signals).toEqual([
      { code: 'barbell', optionId: 1, byDoubt: true },
      { code: 'barbell', optionId: 2, byDoubt: true },
    ]);
  });

  it('one Signal per Option with signal in input order, including the status quo; order preserved', () => {
    const result = classifyBarbell(
      dilemmaFacts([
        facts('bounded', 'medium', null, { optionId: 9 }),
        facts('bounded', 'medium', 'open', { optionId: 4 }),
        facts('bounded', 'high', 'bounded', { optionId: 2, isStatusQuo: true }),
        facts('unbounded', 'high', 'bounded', { optionId: 5 }),
      ]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 4, 2, 5]);
    expect(result.signals).toEqual([
      { code: 'barbell', optionId: 9, byDoubt: true },
      { code: 'barbell', optionId: 2, byDoubt: false },
    ]);
  });

  it('exact keys and no numbers (no 90/10 or %) except optionId and engineVersion', () => {
    const result = classifyBarbell(
      dilemmaFacts([
        facts('bounded', 'high', 'bounded', { optionId: 1 }),
        facts(null, null, null, { optionId: 2 }),
        facts('unbounded', 'low', 'open', { optionId: 3 }),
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

describe('rule 3: rejected input', () => {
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
      () => classifyBarbell(dilemmaFacts([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('no Options', () => {
    expectError(() => classifyBarbell(dilemmaFacts([])), 'no_options');
  });

  it('facts not an object', () => {
    expectError(
      () => classifyBarbell(null as unknown as DilemmaFacts),
      'invalid_fact_value',
      'facts',
    );
  });

  it('duplicate optionId', () => {
    expectError(
      () => classifyBarbell(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('invalid optionId %p', (optionId) => {
    expectError(
      () => classifyOptionBarbell(option({ optionId: optionId as number })),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Option not an object', () => {
    expectError(
      () => classifyBarbell(dilemmaFacts([null as unknown as OptionFacts])),
      'invalid_fact_value',
      'option',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['lMax.magnitude', { lMax: { text: '', boundedness: 'bounded', magnitude: 'huge' as Level } }, 'huge'],
    ['lMax.magnitude', { lMax: { text: '', boundedness: 'bounded', magnitude: 'LOW' as Level } }, 'LOW'],
    ['lMax.magnitude', { lMax: { text: '', boundedness: 'bounded', magnitude: 2 as unknown as Level } }, '2'],
    ['lMax.boundedness', { lMax: { text: '', boundedness: 'small' as Boundedness, magnitude: null } }, 'small'],
    ['upside.shape', { upside: { text: '', shape: 'huge' as UpsideShape, magnitude: null } }, 'huge'],
    ['lMax', { lMax: null as unknown as OptionFacts['lMax'] }, 'null'],
    ['upside', { upside: undefined as unknown as OptionFacts['upside'] }, 'undefined'],
  ];

  it.each(invalidFields)('invalid field %s (%#): names the field and not the value', (field, overrides, value) => {
    expectError(() => classifyOptionBarbell(option(overrides)), 'invalid_fact_value', field);
    expectError(() => classifyBarbell(dilemmaFacts([option(overrides)])), 'invalid_fact_value', field);
    let message = '';
    try {
      classifyOptionBarbell(option(overrides));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('invalid magnitude with unbounded L_max is also rejected (validated even if not read)', () => {
    expectError(
      () =>
        classifyOptionBarbell(
          option({ lMax: { text: '', boundedness: 'unbounded', magnitude: 'huge' as Level } }),
        ),
      'invalid_fact_value',
      'lMax.magnitude',
    );
  });

  it('does not validate fields it does not use (ruinRisk, reversibility, reversalCost, ruinDomains)', () => {
    const odd = option({
      ruinRisk: 'yes' as unknown as boolean,
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      reversalCost: 'huge' as unknown as OptionFacts['reversalCost'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
    });
    expect(classifyOptionBarbell(odd).signal).toBe(true);
  });
});

describe('rule 3: determinism, independence and no R1 and R2 regression', () => {
  const input = (): DilemmaFacts =>
    dilemmaFacts([
      facts('bounded', 'high', 'bounded', { optionId: 1 }),
      facts(null, null, null, { optionId: 2, isStatusQuo: true }),
      facts('bounded', 'medium', 'open', { optionId: 3, ruinDomains: ['health'] }),
    ]);

  it('same frozen input -> same output, without mutating the input', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyBarbell(frozen);
    const second = classifyBarbell(frozen);
    expect(second).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('varying fields R3 does not use does not change its output', () => {
    const base = classifyBarbell(input());
    const varied = dilemmaFacts(
      input().options.map((o) => ({
        ...o,
        isStatusQuo: !o.isStatusQuo,
        ruinRisk: null,
        reversibility: 'no' as const,
        reversalCost: 'high' as const,
        ruinDomains: ['legal', 'reputation'] as const,
        lMax: { ...o.lMax, text: 'free text' },
        upside: { ...o.upside, text: 'other text' },
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
        addsComplexity: true,
        subtractiveAlternativeExists: false,
      })),
      { candidateAssumptions: ['assumption'] },
    );
    expect(classifyBarbell(varied)).toEqual(base);
  });

  it('R1 does not validate lMax.magnitude; R2 validates it since 0.7.0 and reads the fragility test since 0.8.0', () => {
    const odd = option({
      optionId: 1,
      lMax: { text: '', boundedness: 'bounded', magnitude: 'huge' as Level },
      upside: { text: '', shape: 'open', magnitude: null },
    });
    expect(classifyOptionReversibility(odd).class).toBe('canica');
    expect(classifyReversibility(dilemmaFacts([odd])).engineVersion).toBe('0.10.0');
    // Since 0.7.0 R2 reads the L_max magnitude (U >> L) and therefore validates it.
    expect(() => classifyAsymmetry(dilemmaFacts([odd]))).toThrow('invalid_fact_value: lMax.magnitude');
    const valid = option({ ...odd, lMax: { text: '', boundedness: 'bounded', magnitude: 'high' } });
    expect(classifyAsymmetry(dilemmaFacts([valid]))).toEqual({
      engineVersion: '0.10.0',
      options: [
        {
          optionId: 1,
          profile: 'convex',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating', 'upside_open', 'gains_from_variability'],
        },
      ],
      warnings: [],
    });
  });
});
