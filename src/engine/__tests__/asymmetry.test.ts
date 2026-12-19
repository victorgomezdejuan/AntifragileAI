// Rule 2 (Asymmetry): literal table of the 27 shape combinations (magnitudes unknown), literal table
// of the 12 magnitude combinations with a bounded Upside (0.7.0, U >> L), properties over every
// combination, Dilemma, negatives, determinism and independence. The tables' expected values are
// hand-written, not derived from the implementation.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyLindy,
  classifyOptionAsymmetry,
  classifyOptionReversibility,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  type AsymmetryProfile,
  type AsymmetryReason,
  type Boundedness,
  type EngineInputErrorCode,
  type DilemmaFacts,
  type Level,
  type OptionFacts,
  type UpsideMagnitude,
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
    lMax: { text: '', boundedness: 'bounded', magnitude: null },
    upside: { text: '', shape: 'open', magnitude: null },
    affectsOthers: null,
    reliesOnAdviceWithoutSkin: null,
    reliesOnUntestedNovelty: null,
    longStandingAlternativeExists: null,
    addsComplexity: null,
    subtractiveAlternativeExists: null,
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
  ruinRisk: boolean | null,
  boundedness: Boundedness | null,
  shape: UpsideShape | null,
  overrides: Partial<OptionFacts> = {},
  lMaxMagnitude: Level | null = null,
  upsideMagnitude: UpsideMagnitude | null = null,
): OptionFacts {
  return option({
    ruinRisk,
    lMax: { text: '', boundedness, magnitude: lMaxMagnitude },
    upside: { text: '', shape, magnitude: upsideMagnitude },
    ...overrides,
  });
}

/** No Ruin, bounded L_max and bounded Upside with the given magnitudes. */
function boundedUpside(
  lMaxMagnitude: Level | null,
  upsideMagnitude: UpsideMagnitude | null,
  overrides: Partial<OptionFacts> = {},
): OptionFacts {
  return facts(false, 'bounded', 'bounded', overrides, lMaxMagnitude, upsideMagnitude);
}

type Row = [
  boolean | null,
  Boundedness | null,
  UpsideShape | null,
  AsymmetryProfile,
  AsymmetryReason[],
  boolean,
];

// [ruinRisk, lMax.boundedness, upside.shape, profile, reasons, byDoubt] with both magnitudes `null`.
const TABLE: Row[] = [
  // ruinRisk = false
  [false, 'bounded', 'open', 'convex', ['no_ruin_risk', 'l_max_bounded', 'upside_open'], false],
  [
    false,
    'bounded',
    'bounded',
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded', 'upside_magnitude_unknown'],
    true,
  ],
  [false, 'bounded', null, 'linear', ['no_ruin_risk', 'l_max_bounded', 'upside_unknown'], true],
  [false, 'unbounded', 'open', 'concave', ['l_max_unbounded'], false],
  [false, 'unbounded', 'bounded', 'concave', ['l_max_unbounded'], false],
  [false, 'unbounded', null, 'concave', ['l_max_unbounded'], false],
  [false, null, 'open', 'concave', ['l_max_unknown'], true],
  [false, null, 'bounded', 'concave', ['l_max_unknown'], true],
  [false, null, null, 'concave', ['l_max_unknown'], true],
  // ruinRisk = true
  [true, 'bounded', 'open', 'concave', ['ruin_risk'], false],
  [true, 'bounded', 'bounded', 'concave', ['ruin_risk'], false],
  [true, 'bounded', null, 'concave', ['ruin_risk'], false],
  [true, 'unbounded', 'open', 'concave', ['ruin_risk', 'l_max_unbounded'], false],
  [true, 'unbounded', 'bounded', 'concave', ['ruin_risk', 'l_max_unbounded'], false],
  [true, 'unbounded', null, 'concave', ['ruin_risk', 'l_max_unbounded'], false],
  [true, null, 'open', 'concave', ['ruin_risk', 'l_max_unknown'], false],
  [true, null, 'bounded', 'concave', ['ruin_risk', 'l_max_unknown'], false],
  [true, null, null, 'concave', ['ruin_risk', 'l_max_unknown'], false],
  // ruinRisk = null
  [null, 'bounded', 'open', 'concave', ['ruin_risk_unknown'], true],
  [null, 'bounded', 'bounded', 'concave', ['ruin_risk_unknown'], true],
  [null, 'bounded', null, 'concave', ['ruin_risk_unknown'], true],
  [null, 'unbounded', 'open', 'concave', ['ruin_risk_unknown', 'l_max_unbounded'], false],
  [null, 'unbounded', 'bounded', 'concave', ['ruin_risk_unknown', 'l_max_unbounded'], false],
  [null, 'unbounded', null, 'concave', ['ruin_risk_unknown', 'l_max_unbounded'], false],
  [null, null, 'open', 'concave', ['ruin_risk_unknown', 'l_max_unknown'], true],
  [null, null, 'bounded', 'concave', ['ruin_risk_unknown', 'l_max_unknown'], true],
  [null, null, null, 'concave', ['ruin_risk_unknown', 'l_max_unknown'], true],
];

type MagnitudeRow = [Level | null, UpsideMagnitude | null, AsymmetryProfile, AsymmetryReason[], boolean];

// No Ruin, bounded L_max, bounded Upside:
// [lMax.magnitude, upside.magnitude, profile, reasons, byDoubt]. 1 convex, 8 firm linear,
// 3 linear by doubt (D2 of the spec).
const MAGNITUDE_TABLE: MagnitudeRow[] = [
  [
    'low',
    'much_larger',
    'convex',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger'],
    false,
  ],
  [
    'low',
    'not_much_larger',
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_not_much_larger'],
    false,
  ],
  [
    'low',
    null,
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_magnitude_unknown'],
    true,
  ],
  ['medium', 'much_larger', 'linear', ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_medium', 'upside_bounded'], false],
  [
    'medium',
    'not_much_larger',
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_medium', 'upside_bounded'],
    false,
  ],
  ['medium', null, 'linear', ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_medium', 'upside_bounded'], false],
  ['high', 'much_larger', 'linear', ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_high', 'upside_bounded'], false],
  ['high', 'not_much_larger', 'linear', ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_high', 'upside_bounded'], false],
  ['high', null, 'linear', ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_high', 'upside_bounded'], false],
  [
    null,
    'much_larger',
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded', 'upside_much_larger'],
    true,
  ],
  [
    null,
    'not_much_larger',
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded', 'upside_not_much_larger'],
    false,
  ],
  [
    null,
    null,
    'linear',
    ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded', 'upside_magnitude_unknown'],
    true,
  ],
];

const RUIN: (boolean | null)[] = [false, true, null];
const BOUNDED: (Boundedness | null)[] = ['bounded', 'unbounded', null];
const SHAPES: (UpsideShape | null)[] = ['open', 'bounded', null];
const L_MAX_MAGNITUDES: (Level | null)[] = ['low', 'medium', 'high', null];
const UPSIDE_MAGNITUDES: (UpsideMagnitude | null)[] = ['much_larger', 'not_much_larger', null];

type ShapeCombo = [boolean | null, Boundedness | null, UpsideShape | null];
const SHAPE_COMBOS: ShapeCombo[] = RUIN.flatMap((r) =>
  BOUNDED.flatMap((b) => SHAPES.map((s): ShapeCombo => [r, b, s])),
);

/** [ruinRisk, lMax.boundedness, upside.shape, lMax.magnitude, upside.magnitude]: 324 combinations. */
type Combo = [boolean | null, Boundedness | null, UpsideShape | null, Level | null, UpsideMagnitude | null];
const COMBOS: Combo[] = SHAPE_COMBOS.flatMap(([r, b, s]) =>
  L_MAX_MAGNITUDES.flatMap((lm) => UPSIDE_MAGNITUDES.map((um): Combo => [r, b, s, lm, um])),
);

const RANK: Record<AsymmetryProfile, number> = { concave: 0, linear: 1, convex: 2 };
const CANONICAL: AsymmetryReason[] = [
  'ruin_risk',
  'ruin_risk_unknown',
  'no_ruin_risk',
  'l_max_unbounded',
  'l_max_unknown',
  'l_max_bounded',
  'l_max_magnitude_low',
  'l_max_magnitude_medium',
  'l_max_magnitude_high',
  'l_max_magnitude_unknown',
  'upside_open',
  'upside_bounded',
  'upside_unknown',
  'upside_much_larger',
  'upside_not_much_larger',
  'upside_magnitude_unknown',
];

const comboFacts = ([r, b, s, lm, um]: Combo, overrides: Partial<OptionFacts> = {}): OptionFacts =>
  facts(r, b, s, overrides, lm, um);

function profileOf(combo: Combo): AsymmetryProfile {
  return classifyOptionAsymmetry(comboFacts(combo)).profile;
}

/** All the ways to complete a combination's `null`s with known values. */
function completions([r, b, s, lm, um]: Combo): Combo[] {
  const rs = r === null ? [false, true] : [r];
  const bs: Boundedness[] = b === null ? ['bounded', 'unbounded'] : [b];
  const ss: UpsideShape[] = s === null ? ['open', 'bounded'] : [s];
  const lms: Level[] = lm === null ? ['low', 'medium', 'high'] : [lm];
  const ums: UpsideMagnitude[] = um === null ? ['much_larger', 'not_much_larger'] : [um];
  return rs.flatMap((rv) =>
    bs.flatMap((bv) => ss.flatMap((sv) => lms.flatMap((lmv) => ums.map((umv): Combo => [rv, bv, sv, lmv, umv])))),
  );
}

/** R2 reads the magnitudes only with no Ruin, bounded L_max and bounded Upside. */
const readsMagnitudes = ([r, b, s]: Combo): boolean => r === false && b === 'bounded' && s === 'bounded';

describe('rule 2: literal decision table (magnitudes unknown)', () => {
  it('covers the 27 shape combinations without repetition', () => {
    expect(TABLE).toHaveLength(27);
    const keys = TABLE.map(([r, b, s]) => JSON.stringify([r, b, s]));
    expect(new Set(keys).size).toBe(27);
    for (const combo of SHAPE_COMBOS) {
      expect(keys).toContain(JSON.stringify(combo));
    }
  });

  it.each(TABLE)(
    'ruinRisk=%p boundedness=%p shape=%p -> %s %p byDoubt=%p',
    (ruinRisk, boundedness, shape, profile, reasons, byDoubt) => {
      expect(classifyOptionAsymmetry(facts(ruinRisk, boundedness, shape, { optionId: 7 }))).toEqual({
        optionId: 7,
        profile,
        byDoubt,
        reasons,
      });
    },
  );

  it('Warning iff concave: 24 of 27 combinations', () => {
    const concave = TABLE.filter((row) => row[3] === 'concave');
    expect(concave).toHaveLength(24);
  });
});

describe('rule 2: literal magnitude table (bounded Upside, U >> L)', () => {
  it('covers the 12 magnitude combinations: 1 convex, 8 firm linear, 3 linear by doubt', () => {
    expect(MAGNITUDE_TABLE).toHaveLength(12);
    const keys = MAGNITUDE_TABLE.map(([lm, um]) => JSON.stringify([lm, um]));
    expect(new Set(keys).size).toBe(12);
    for (const lm of L_MAX_MAGNITUDES) {
      for (const um of UPSIDE_MAGNITUDES) expect(keys).toContain(JSON.stringify([lm, um]));
    }
    expect(MAGNITUDE_TABLE.filter((row) => row[2] === 'convex')).toHaveLength(1);
    expect(MAGNITUDE_TABLE.filter((row) => row[2] === 'linear' && !row[4])).toHaveLength(8);
    expect(MAGNITUDE_TABLE.filter((row) => row[2] === 'linear' && row[4])).toHaveLength(3);
  });

  it.each(MAGNITUDE_TABLE)(
    'lMax.magnitude=%p upside.magnitude=%p -> %s %p byDoubt=%p',
    (lMaxMagnitude, upsideMagnitude, profile, reasons, byDoubt) => {
      expect(classifyOptionAsymmetry(boundedUpside(lMaxMagnitude, upsideMagnitude, { optionId: 7 }))).toEqual({
        optionId: 7,
        profile,
        byDoubt,
        reasons,
      });
    },
  );
});

describe('rule 2: properties over every combination (shapes x magnitudes)', () => {
  it('(a) convex iff false/bounded/open, or false/bounded/bounded with a low L_max and a far larger Upside', () => {
    for (const combo of COMBOS) {
      const [r, b, s, lm, um] = combo;
      const expected =
        r === false && b === 'bounded' && (s === 'open' || (s === 'bounded' && lm === 'low' && um === 'much_larger'));
      expect(profileOf(combo) === 'convex').toBe(expected);
    }
  });

  it('(a2) never convex by doubt; convex with a bounded Upside requires low and much_larger declared', () => {
    let convex = 0;
    for (const combo of COMBOS) {
      const result = classifyOptionAsymmetry(comboFacts(combo));
      if (result.profile !== 'convex') continue;
      convex += 1;
      expect(result.byDoubt).toBe(false);
      if (combo[2] === 'bounded') {
        expect(combo[3]).toBe('low');
        expect(combo[4]).toBe('much_larger');
      }
    }
    expect(convex).toBe(12 + 1);
  });

  it('(b) never better than the worst compatible; equal to it when the Upside shape is declared', () => {
    for (const combo of COMBOS) {
      const ranks = completions(combo).map((c) => RANK[profileOf(c)]);
      const rank = RANK[profileOf(combo)];
      expect(rank).toBeLessThanOrEqual(Math.min(...ranks));
      // With an unknown shape the 0.6.0 output is kept (linear by doubt), even when every bounded
      // completion would be convex.
      if (combo[2] !== null) expect(rank).toBe(Math.min(...ranks));
    }
  });

  it('(c) byDoubt iff some completion gives a strictly better profile', () => {
    for (const combo of COMBOS) {
      const result = classifyOptionAsymmetry(comboFacts(combo));
      const better = completions(combo).some((c) => RANK[profileOf(c)] > RANK[result.profile]);
      expect(result.byDoubt).toBe(better);
    }
  });

  it('(d) monotonicity: setting a fact to null or worsening it never improves the profile', () => {
    const worsen: ((c: Combo) => Combo | null)[] = [
      ([r, b, s, lm, um]) => (r === null ? null : [null, b, s, lm, um]),
      ([r, b, s, lm, um]) => (b === null ? null : [r, null, s, lm, um]),
      ([r, b, s, lm, um]) => (s === null ? null : [r, b, null, lm, um]),
      ([r, b, s, lm, um]) => (lm === null ? null : [r, b, s, null, um]),
      ([r, b, s, lm, um]) => (um === null ? null : [r, b, s, lm, null]),
      ([r, b, s, lm, um]) => (r === false ? [true, b, s, lm, um] : null),
      ([r, b, s, lm, um]) => (b === 'bounded' ? [r, 'unbounded', s, lm, um] : null),
      ([r, b, s, lm, um]) => (s === 'open' ? [r, b, 'bounded', lm, um] : null),
      ([r, b, s, lm, um]) => (lm === 'low' ? [r, b, s, 'medium', um] : null),
      ([r, b, s, lm, um]) => (lm === 'medium' ? [r, b, s, 'high', um] : null),
      ([r, b, s, lm, um]) => (um === 'much_larger' ? [r, b, s, lm, 'not_much_larger'] : null),
    ];
    let checked = 0;
    for (const combo of COMBOS) {
      for (const change of worsen) {
        const worse = change(combo);
        if (worse === null) continue;
        checked += 1;
        expect(RANK[profileOf(worse)]).toBeLessThanOrEqual(RANK[profileOf(combo)]);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('(e) reasons non-empty, no duplicates, in canonical order; byDoubt implies some *_unknown', () => {
    for (const combo of COMBOS) {
      const { reasons, byDoubt } = classifyOptionAsymmetry(comboFacts(combo));
      expect(reasons.length).toBeGreaterThan(0);
      expect(new Set(reasons).size).toBe(reasons.length);
      const positions = reasons.map((reason) => CANONICAL.indexOf(reason));
      expect(positions.every((p) => p >= 0)).toBe(true);
      expect([...positions].sort((x, y) => x - y)).toEqual(positions);
      if (byDoubt) expect(reasons.some((reason) => reason.endsWith('_unknown'))).toBe(true);
    }
  });

  it('(f) outside the bounded-Upside branch the magnitudes do not alter the output (0.6.0 output kept)', () => {
    let checked = 0;
    for (const combo of COMBOS) {
      if (readsMagnitudes(combo)) continue;
      const [r, b, s] = combo;
      const row = TABLE.find(([tr, tb, ts]) => tr === r && tb === b && ts === s)!;
      expect(classifyOptionAsymmetry(comboFacts(combo))).toEqual({
        optionId: 1,
        profile: row[3],
        byDoubt: row[5],
        reasons: row[4],
      });
      checked += 1;
    }
    expect(checked).toBe(324 - 12);
  });

  it('(f2) with a medium/high L_max magnitude the Upside magnitude is not read', () => {
    for (const lm of ['medium', 'high'] as const) {
      const base = classifyOptionAsymmetry(boundedUpside(lm, null));
      for (const um of UPSIDE_MAGNITUDES) {
        expect(classifyOptionAsymmetry(boundedUpside(lm, um))).toEqual(base);
      }
    }
  });

  it('(g) consistency with R1: ruinRisk true/null implies concave and Ventana', () => {
    for (const combo of COMBOS) {
      if (combo[0] === false) continue;
      const f = comboFacts(combo);
      expect(classifyOptionAsymmetry(f).profile).toBe('concave');
      expect(classifyOptionReversibility(f).class).toBe('ventana');
    }
  });
});

describe('rule 2: Dilemma', () => {
  it('scenario 1: convex canica and linear status quo, no Warnings', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        facts(false, 'bounded', 'open', { optionId: 1 }),
        facts(false, 'bounded', 'bounded', { optionId: 2, isStatusQuo: true }, 'medium'),
      ]),
    );
    expect(ENGINE_VERSION).toBe('0.7.0');
    expect(result).toEqual({
      engineVersion: ENGINE_VERSION,
      options: [
        {
          optionId: 1,
          profile: 'convex',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_open'],
        },
        {
          optionId: 2,
          profile: 'linear',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_medium', 'upside_bounded'],
        },
      ],
      warnings: [],
    });
  });

  it('U >> L: a small loss against a far larger bounded gain is convex, with no Warning', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        boundedUpside('low', 'much_larger', { optionId: 1 }),
        boundedUpside('low', 'not_much_larger', { optionId: 2 }),
        boundedUpside(null, 'much_larger', { optionId: 3, isStatusQuo: true }),
      ]),
    );
    expect(result).toEqual({
      engineVersion: '0.7.0',
      options: [
        {
          optionId: 1,
          profile: 'convex',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger'],
        },
        {
          optionId: 2,
          profile: 'linear',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_low', 'upside_bounded', 'upside_not_much_larger'],
        },
        {
          optionId: 3,
          profile: 'linear',
          byDoubt: true,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'l_max_magnitude_unknown', 'upside_bounded', 'upside_much_larger'],
        },
      ],
      warnings: [],
    });
  });

  it('scenario 2: firm concave generates a Warning', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([facts(true, 'unbounded', 'open', { optionId: 3, ruinDomains: ['finances'] })]),
    );
    expect(result.options).toEqual([
      { optionId: 3, profile: 'concave', byDoubt: false, reasons: ['ruin_risk', 'l_max_unbounded'] },
    ]);
    expect(result.warnings).toEqual([{ code: 'concave_profile', optionId: 3, byDoubt: false }]);
  });

  it('scenario 3: doubt never improves the profile', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        facts(false, null, 'open', { optionId: 1 }),
        facts(false, 'bounded', null, { optionId: 2 }),
      ]),
    );
    expect(result.options).toEqual([
      { optionId: 1, profile: 'concave', byDoubt: true, reasons: ['l_max_unknown'] },
      {
        optionId: 2,
        profile: 'linear',
        byDoubt: true,
        reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_unknown'],
      },
    ]);
    expect(result.warnings).toEqual([{ code: 'concave_profile', optionId: 1, byDoubt: true }]);
  });

  it('one Warning per concave Option in input order, including the status quo; order preserved', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        facts(null, 'bounded', 'open', { optionId: 9 }),
        facts(false, 'bounded', 'open', { optionId: 4 }),
        facts(false, 'unbounded', 'bounded', { optionId: 2, isStatusQuo: true }),
        boundedUpside('low', 'much_larger', { optionId: 5 }),
      ]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 4, 2, 5]);
    expect(result.warnings).toEqual([
      { code: 'concave_profile', optionId: 9, byDoubt: true },
      { code: 'concave_profile', optionId: 2, byDoubt: false },
    ]);
  });

  it('exact keys and no numbers except optionId', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        facts(true, 'unbounded', 'open', { optionId: 1 }),
        facts(false, 'bounded', 'open', { optionId: 2 }),
        boundedUpside('low', 'much_larger', { optionId: 3 }),
        boundedUpside(null, null, { optionId: 4 }),
      ]),
    );
    expect(Object.keys(result)).toEqual(['engineVersion', 'options', 'warnings']);
    for (const o of result.options) {
      expect(Object.keys(o)).toEqual(['optionId', 'profile', 'byDoubt', 'reasons']);
    }
    expect(result.warnings).toHaveLength(1);
    for (const w of result.warnings) {
      expect(Object.keys(w)).toEqual(['code', 'optionId', 'byDoubt']);
    }
    const json = JSON.stringify(result)
      .replace(/"engineVersion":"[^"]*"/, '')
      .replace(/"optionId":\d+/g, '');
    expect(json).not.toMatch(/\d|%/);
  });
});

describe('rule 2: rejected input', () => {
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
      () => classifyAsymmetry(dilemmaFacts([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('no Options', () => {
    expectError(() => classifyAsymmetry(dilemmaFacts([])), 'no_options');
  });

  it('facts not an object', () => {
    expectError(
      () => classifyAsymmetry(null as unknown as DilemmaFacts),
      'invalid_fact_value',
      'facts',
    );
  });

  it('duplicate optionId', () => {
    expectError(
      () => classifyAsymmetry(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('invalid optionId %p', (optionId) => {
    expectError(
      () => classifyOptionAsymmetry(option({ optionId: optionId as number })),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Option not an object', () => {
    expectError(
      () => classifyAsymmetry(dilemmaFacts([null as unknown as OptionFacts])),
      'invalid_fact_value',
      'option',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['lMax.boundedness', { lMax: { text: '', boundedness: 'small' as Boundedness, magnitude: null } }, 'small'],
    ['upside.shape', { upside: { text: '', shape: 'huge' as UpsideShape, magnitude: null } }, 'huge'],
    ['lMax', { lMax: null as unknown as OptionFacts['lMax'] }, 'null'],
    ['upside', { upside: undefined as unknown as OptionFacts['upside'] }, 'undefined'],
    ['ruinRisk', { ruinRisk: 'yes' as unknown as boolean }, 'yes'],
    ['lMax.magnitude', { lMax: { text: '', boundedness: 'bounded', magnitude: 'giant' as Level } }, 'giant'],
    [
      'lMax.magnitude',
      { lMax: { text: '', boundedness: 'bounded', magnitude: undefined as unknown as Level } },
      'undefined',
    ],
    [
      'upside.magnitude',
      { upside: { text: '', shape: 'bounded', magnitude: 'enormous' as UpsideMagnitude } },
      'enormous',
    ],
    [
      'upside.magnitude',
      { upside: { text: '', shape: 'bounded', magnitude: undefined as unknown as UpsideMagnitude } },
      'undefined',
    ],
    // Validated even when R2 does not read them (open Upside, concave Option).
    [
      'upside.magnitude',
      { ruinRisk: true, upside: { text: '', shape: 'open', magnitude: 'low' as unknown as UpsideMagnitude } },
      'low',
    ],
    [
      'lMax.magnitude',
      { ruinRisk: true, lMax: { text: '', boundedness: 'unbounded', magnitude: 'tiny' as unknown as Level } },
      'tiny',
    ],
  ];

  it.each(invalidFields)('invalid field %s: names the field and not the value', (field, overrides, value) => {
    expectError(() => classifyOptionAsymmetry(option(overrides)), 'invalid_fact_value', field);
    expectError(() => classifyAsymmetry(dilemmaFacts([option(overrides)])), 'invalid_fact_value', field);
    // The message is exactly `code: field`: it never contains the invalid value.
    expect(() => classifyOptionAsymmetry(option(overrides))).toThrow(
      new EngineInputError('invalid_fact_value', field),
    );
    let message = '';
    try {
      classifyOptionAsymmetry(option(overrides));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('validation order: ruinRisk, lMax.boundedness, lMax.magnitude, upside.shape, upside.magnitude', () => {
    const badLMax = { text: '', boundedness: 'small' as Boundedness, magnitude: 'giant' as Level };
    const badUpside = { text: '', shape: 'huge' as UpsideShape, magnitude: 'enormous' as UpsideMagnitude };
    const cases: [Partial<OptionFacts>, string][] = [
      [{ ruinRisk: 'yes' as unknown as boolean, lMax: badLMax, upside: badUpside }, 'ruinRisk'],
      [{ lMax: badLMax, upside: badUpside }, 'lMax.boundedness'],
      [{ lMax: { ...badLMax, boundedness: 'bounded' }, upside: badUpside }, 'lMax.magnitude'],
      [{ upside: badUpside }, 'upside.shape'],
      [{ upside: { ...badUpside, shape: 'bounded' } }, 'upside.magnitude'],
    ];
    for (const [overrides, field] of cases) {
      expect(() => classifyOptionAsymmetry(option(overrides))).toThrow(
        new EngineInputError('invalid_fact_value', field),
      );
    }
  });

  it('does not validate fields it does not use (reversibility, reversalCost, ruinDomains, texts)', () => {
    const odd = option({
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      reversalCost: 'huge' as unknown as OptionFacts['reversalCost'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
      lMax: { text: 42 as unknown as string, boundedness: 'bounded', magnitude: null },
    });
    expect(classifyOptionAsymmetry(odd).profile).toBe('convex');
  });
});

describe('rule 2: determinism, independence and no R1 regression', () => {
  const input = (): DilemmaFacts =>
    dilemmaFacts([
      facts(false, 'bounded', 'open', { optionId: 1 }),
      facts(null, null, null, { optionId: 2, isStatusQuo: true }),
      facts(true, 'bounded', 'bounded', { optionId: 3, ruinDomains: ['health'] }),
      boundedUpside('low', 'much_larger', { optionId: 4 }),
    ]);

  it('same frozen input -> same output, without mutating the input', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyAsymmetry(frozen);
    const second = classifyAsymmetry(frozen);
    expect(second).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('varying fields R2 does not use does not change its output', () => {
    const base = classifyAsymmetry(input());
    const varied = dilemmaFacts(
      input().options.map((o) => ({
        ...o,
        reversibility: 'no' as const,
        reversalCost: 'high' as const,
        ruinDomains: ['legal', 'reputation'] as const,
        lMax: { ...o.lMax, text: 'texto libre' },
        upside: { ...o.upside, text: 'otro texto' },
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
        addsComplexity: true,
        subtractiveAlternativeExists: false,
      })),
      { candidateAssumptions: ['supuesto'] },
    );
    expect(classifyAsymmetry(varied)).toEqual(base);
  });

  it('R1 does not change except engineVersion and does not validate R2 fields', () => {
    const r1 = classifyReversibility(
      dilemmaFacts([
        option({
          optionId: 1,
          lMax: { text: '', boundedness: 'small' as Boundedness, magnitude: null },
          upside: undefined as unknown as OptionFacts['upside'],
        }),
      ]),
    );
    expect(r1).toEqual({
      engineVersion: '0.7.0',
      class: 'canica',
      byDoubt: false,
      options: [
        {
          optionId: 1,
          class: 'canica',
          byDoubt: false,
          reasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'],
        },
      ],
    });
  });

  it('R1 and R3-R6 neither read nor validate upside.magnitude: identical output for every value', () => {
    const base = (magnitude: unknown) =>
      dilemmaFacts([
        option({
          optionId: 1,
          ruinRisk: false,
          lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
          upside: { text: '', shape: 'bounded', magnitude: magnitude as UpsideMagnitude },
          addsComplexity: true,
          subtractiveAlternativeExists: true,
          reliesOnUntestedNovelty: true,
          longStandingAlternativeExists: true,
          affectsOthers: true,
          reliesOnAdviceWithoutSkin: true,
        }),
        option({
          optionId: 2,
          lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
          upside: { text: '', shape: 'bounded', magnitude: magnitude as UpsideMagnitude },
        }),
      ]);
    const rules = [classifyReversibility, classifyBarbell, classifyViaNegativa, classifyLindy, classifySkinInTheGame];
    for (const rule of rules) {
      const reference = rule(base(null));
      for (const magnitude of ['much_larger', 'not_much_larger', 'bogus', undefined]) {
        expect(rule(base(magnitude))).toEqual(reference);
      }
    }
  });
});
