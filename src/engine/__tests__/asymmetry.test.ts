// Rule 2 (Asymmetry, 0.8.0): literal tables (step-1 concave rows, fragility-test rows and the
// Upside step x gains from variability), properties over every combination of the seven facts R2
// reads, Dilemma, negatives, determinism and independence. The tables' expected values are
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

/** [ruinRisk, lMax.boundedness, upside.shape, lMax.magnitude, upside.magnitude, harmAccelerates, gainsFromVariability]. */
type Combo = [
  boolean | null,
  Boundedness | null,
  UpsideShape | null,
  Level | null,
  UpsideMagnitude | null,
  boolean | null,
  boolean | null,
];

const comboFacts = ([r, b, s, lm, um, h, g]: Combo, overrides: Partial<OptionFacts> = {}): OptionFacts =>
  option({
    ruinRisk: r,
    lMax: { text: '', boundedness: b, magnitude: lm },
    upside: { text: '', shape: s, magnitude: um },
    harmAccelerates: h,
    gainsFromVariability: g,
    ...overrides,
  });

/** No Ruin, bounded L_max, harm not accelerating: the Upside step and gains decide. */
function upsideStep(
  shape: UpsideShape | null,
  lMaxMagnitude: Level | null,
  upsideMagnitude: UpsideMagnitude | null,
  gains: boolean | null,
  overrides: Partial<OptionFacts> = {},
): OptionFacts {
  return comboFacts([false, 'bounded', shape, lMaxMagnitude, upsideMagnitude, false, gains], overrides);
}

// ---------------------------------------------------------------------------------------------
// Step 1: Ruin true/null or L_max unbounded/null. Unchanged from 0.7.0; harm and gains not read.
// [ruinRisk, lMax.boundedness, reasons, byDoubt] (always concave).
type Step1Row = [boolean | null, Boundedness | null, AsymmetryReason[], boolean];
const STEP1_TABLE: Step1Row[] = [
  [false, 'unbounded', ['l_max_unbounded'], false],
  [false, null, ['l_max_unknown'], true],
  [true, 'bounded', ['ruin_risk'], false],
  [true, 'unbounded', ['ruin_risk', 'l_max_unbounded'], false],
  [true, null, ['ruin_risk', 'l_max_unknown'], false],
  [null, 'bounded', ['ruin_risk_unknown'], true],
  [null, 'unbounded', ['ruin_risk_unknown', 'l_max_unbounded'], false],
  [null, null, ['ruin_risk_unknown', 'l_max_unknown'], true],
];

// Fragility test with no Ruin and a bounded L_max: harm true -> concave firm, harm null -> concave
// by doubt; the Upside facts and gains are not read.
// [harmAccelerates, upside.shape, lMax.magnitude, upside.magnitude, gains, profile, reasons, byDoubt].
type HarmRow = [
  boolean | null,
  UpsideShape | null,
  Level | null,
  UpsideMagnitude | null,
  boolean | null,
  AsymmetryProfile,
  AsymmetryReason[],
  boolean,
];
const HARM_TABLE: HarmRow[] = [
  [true, 'open', null, null, true, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_accelerates'], false],
  [true, 'bounded', 'low', 'much_larger', true, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_accelerates'], false],
  [true, 'bounded', 'medium', null, false, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_accelerates'], false],
  [true, null, null, null, null, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_accelerates'], false],
  [null, 'open', null, null, true, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_acceleration_unknown'], true],
  [
    null,
    'bounded',
    'low',
    'much_larger',
    true,
    'concave',
    ['no_ruin_risk', 'l_max_bounded', 'harm_acceleration_unknown'],
    true,
  ],
  [null, 'bounded', 'high', 'not_much_larger', false, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_acceleration_unknown'], true],
  [null, null, null, null, null, 'concave', ['no_ruin_risk', 'l_max_bounded', 'harm_acceleration_unknown'], true],
];

// Harm not accelerating: the 0.7.0 Upside step (candidate / open by doubt / linear firm) x gains.
// [upside.shape, lMax.magnitude, upside.magnitude, gains, profile, reasons, byDoubt].
type UpsideRow = [
  UpsideShape | null,
  Level | null,
  UpsideMagnitude | null,
  boolean | null,
  AsymmetryProfile,
  AsymmetryReason[],
  boolean,
];
const B: AsymmetryReason[] = ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating'];
const UPSIDE_TABLE: UpsideRow[] = [
  // candidate: open Upside
  ['open', null, null, true, 'convex', [...B, 'upside_open', 'gains_from_variability'], false],
  ['open', null, null, false, 'linear', [...B, 'upside_open', 'no_gains_from_variability'], false],
  ['open', null, null, null, 'linear', [...B, 'upside_open', 'gains_from_variability_unknown'], true],
  // candidate: bounded Upside far larger than a small L_max (U >> L)
  ['bounded', 'low', 'much_larger', true, 'convex', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger', 'gains_from_variability'], false],
  ['bounded', 'low', 'much_larger', false, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger', 'no_gains_from_variability'], false],
  ['bounded', 'low', 'much_larger', null, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger', 'gains_from_variability_unknown'], true],
  // open by doubt: unknown Upside
  [null, null, null, true, 'linear', [...B, 'upside_unknown', 'gains_from_variability'], true],
  [null, null, null, false, 'linear', [...B, 'upside_unknown', 'no_gains_from_variability'], false],
  [null, null, null, null, 'linear', [...B, 'upside_unknown', 'gains_from_variability_unknown'], true],
  // open by doubt: bounded Upside with an unknown magnitude
  ['bounded', 'low', null, true, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_magnitude_unknown', 'gains_from_variability'], true],
  ['bounded', 'low', null, false, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_magnitude_unknown', 'no_gains_from_variability'], false],
  ['bounded', 'low', null, null, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_magnitude_unknown', 'gains_from_variability_unknown'], true],
  ['bounded', null, 'much_larger', true, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_much_larger', 'gains_from_variability'], true],
  ['bounded', null, 'much_larger', false, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_much_larger', 'no_gains_from_variability'], false],
  ['bounded', null, 'much_larger', null, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_much_larger', 'gains_from_variability_unknown'], true],
  ['bounded', null, null, true, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_magnitude_unknown', 'gains_from_variability'], true],
  ['bounded', null, null, false, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_magnitude_unknown', 'no_gains_from_variability'], false],
  ['bounded', null, null, null, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_magnitude_unknown', 'gains_from_variability_unknown'], true],
  // linear firm: gains not read, no gains reason
  ['bounded', 'low', 'not_much_larger', true, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_not_much_larger'], false],
  ['bounded', 'low', 'not_much_larger', false, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_not_much_larger'], false],
  ['bounded', 'low', 'not_much_larger', null, 'linear', [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_not_much_larger'], false],
  ['bounded', null, 'not_much_larger', true, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_not_much_larger'], false],
  ['bounded', null, 'not_much_larger', false, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_not_much_larger'], false],
  ['bounded', null, 'not_much_larger', null, 'linear', [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_not_much_larger'], false],
  ['bounded', 'medium', 'much_larger', true, 'linear', [...B, 'l_max_magnitude_medium', 'upside_bounded'], false],
  ['bounded', 'medium', 'not_much_larger', false, 'linear', [...B, 'l_max_magnitude_medium', 'upside_bounded'], false],
  ['bounded', 'medium', null, null, 'linear', [...B, 'l_max_magnitude_medium', 'upside_bounded'], false],
  ['bounded', 'high', 'much_larger', true, 'linear', [...B, 'l_max_magnitude_high', 'upside_bounded'], false],
  ['bounded', 'high', 'not_much_larger', null, 'linear', [...B, 'l_max_magnitude_high', 'upside_bounded'], false],
  ['bounded', 'high', null, false, 'linear', [...B, 'l_max_magnitude_high', 'upside_bounded'], false],
];

const RUIN: (boolean | null)[] = [false, true, null];
const BOUNDED: (Boundedness | null)[] = ['bounded', 'unbounded', null];
const SHAPES: (UpsideShape | null)[] = ['open', 'bounded', null];
const L_MAX_MAGNITUDES: (Level | null)[] = ['low', 'medium', 'high', null];
const UPSIDE_MAGNITUDES: (UpsideMagnitude | null)[] = ['much_larger', 'not_much_larger', null];
const BOOLS: (boolean | null)[] = [false, true, null];

/** Every combination of the seven facts R2 reads: 3 x 3 x 3 x 4 x 3 x 3 x 3 = 2916. */
const COMBOS: Combo[] = RUIN.flatMap((r) =>
  BOUNDED.flatMap((b) =>
    SHAPES.flatMap((s) =>
      L_MAX_MAGNITUDES.flatMap((lm) =>
        UPSIDE_MAGNITUDES.flatMap((um) => BOOLS.flatMap((h) => BOOLS.map((g): Combo => [r, b, s, lm, um, h, g]))),
      ),
    ),
  ),
);

const RANK: Record<AsymmetryProfile, number> = { concave: 0, linear: 1, convex: 2 };
const CANONICAL: AsymmetryReason[] = [
  'ruin_risk',
  'ruin_risk_unknown',
  'no_ruin_risk',
  'l_max_unbounded',
  'l_max_unknown',
  'l_max_bounded',
  'harm_accelerates',
  'harm_acceleration_unknown',
  'harm_not_accelerating',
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
  'gains_from_variability',
  'no_gains_from_variability',
  'gains_from_variability_unknown',
];

function profileOf(combo: Combo): AsymmetryProfile {
  return classifyOptionAsymmetry(comboFacts(combo)).profile;
}

/** All the ways to complete a combination's `null`s with known values. */
function completions([r, b, s, lm, um, h, g]: Combo): Combo[] {
  const rs = r === null ? [false, true] : [r];
  const bs: Boundedness[] = b === null ? ['bounded', 'unbounded'] : [b];
  const ss: UpsideShape[] = s === null ? ['open', 'bounded'] : [s];
  const lms: Level[] = lm === null ? ['low', 'medium', 'high'] : [lm];
  const ums: UpsideMagnitude[] = um === null ? ['much_larger', 'not_much_larger'] : [um];
  const hs = h === null ? [false, true] : [h];
  const gs = g === null ? [false, true] : [g];
  return rs.flatMap((rv) =>
    bs.flatMap((bv) =>
      ss.flatMap((sv) =>
        lms.flatMap((lmv) =>
          ums.flatMap((umv) => hs.flatMap((hv) => gs.map((gv): Combo => [rv, bv, sv, lmv, umv, hv, gv]))),
        ),
      ),
    ),
  );
}

/** Step 1 (concave by Ruin or L_max) applies: R2 reads neither harm, the Upside nor gains. */
const isStep1 = ([r, b]: Combo): boolean => r !== false || b !== 'bounded';

/**
 * The facts R2 actually reads for this combination, the others set to `null` (D4: a fact that is
 * not read is a question the form does not ask, so it counts as undeclared for "byDoubt").
 */
function readFacts(combo: Combo): Combo {
  const [r, b, s, lm, um, h, g] = combo;
  if (isStep1(combo)) return [r, b, null, null, null, null, null];
  if (h !== false) return [r, b, null, null, null, h, null];
  const linearFirm = s === 'bounded' && (lm === 'medium' || lm === 'high' || um === 'not_much_larger');
  return [r, b, s, lm, um, h, linearFirm ? null : g];
}

describe('rule 2: literal tables (0.8.0)', () => {
  it('step-1 table covers the 8 Ruin x L_max combinations other than no Ruin + bounded', () => {
    expect(STEP1_TABLE).toHaveLength(8);
    const keys = new Set(STEP1_TABLE.map(([r, b]) => JSON.stringify([r, b])));
    expect(keys.size).toBe(8);
    expect(keys.has(JSON.stringify([false, 'bounded']))).toBe(false);
  });

  it.each(STEP1_TABLE)(
    'step 1: ruinRisk=%p boundedness=%p -> concave %p byDoubt=%p, whatever harm and gains say',
    (ruinRisk, boundedness, reasons, byDoubt) => {
      for (const h of BOOLS) {
        for (const g of BOOLS) {
          for (const s of SHAPES) {
            expect(
              classifyOptionAsymmetry(comboFacts([ruinRisk, boundedness, s, 'low', 'much_larger', h, g], { optionId: 7 })),
            ).toEqual({ optionId: 7, profile: 'concave', byDoubt, reasons });
          }
        }
      }
    },
  );

  it.each(HARM_TABLE)(
    'fragility test: harmAccelerates=%p shape=%p lMax.magnitude=%p upside.magnitude=%p gains=%p -> %s %p byDoubt=%p',
    (h, s, lm, um, g, profile, reasons, byDoubt) => {
      expect(classifyOptionAsymmetry(comboFacts([false, 'bounded', s, lm, um, h, g], { optionId: 7 }))).toEqual({
        optionId: 7,
        profile,
        byDoubt,
        reasons,
      });
    },
  );

  it('Upside x gains table: every V class with each gains value, open and bounded', () => {
    expect(UPSIDE_TABLE).toHaveLength(30);
    const keys = UPSIDE_TABLE.map(([s, lm, um, g]) => JSON.stringify([s, lm, um, g]));
    expect(new Set(keys).size).toBe(30);
    expect(UPSIDE_TABLE.filter((row) => row[4] === 'convex')).toHaveLength(2);
    expect(UPSIDE_TABLE.filter((row) => row[4] === 'convex' && row[6])).toHaveLength(0);
  });

  it.each(UPSIDE_TABLE)(
    'harm not accelerating: shape=%p lMax.magnitude=%p upside.magnitude=%p gains=%p -> %s %p byDoubt=%p',
    (s, lm, um, g, profile, reasons, byDoubt) => {
      expect(classifyOptionAsymmetry(upsideStep(s, lm, um, g, { optionId: 7 }))).toEqual({
        optionId: 7,
        profile,
        byDoubt,
        reasons,
      });
    },
  );

  it('the tables list every distinct reason list R2 can produce', () => {
    const listed = new Set([
      ...STEP1_TABLE.map((row) => JSON.stringify(row[2])),
      ...HARM_TABLE.map((row) => JSON.stringify(row[6])),
      ...UPSIDE_TABLE.map((row) => JSON.stringify(row[5])),
    ]);
    const produced = new Set(COMBOS.map((c) => JSON.stringify(classifyOptionAsymmetry(comboFacts(c)).reasons)));
    expect([...produced].sort()).toEqual([...listed].sort());
  });

  it('engineVersion is the current 0.10.0', () => {
    expect(ENGINE_VERSION).toBe('0.10.0');
    expect(classifyAsymmetry(dilemmaFacts([option()])).engineVersion).toBe('0.10.0');
  });
});

describe('rule 2: properties over every combination of the seven facts', () => {
  it('(a) convex iff no Ruin, bounded, harm false, gains true and a convex candidate, all declared', () => {
    let convex = 0;
    for (const combo of COMBOS) {
      const [r, b, s, lm, um, h, g] = combo;
      const candidate = s === 'open' || (s === 'bounded' && lm === 'low' && um === 'much_larger');
      const expected = r === false && b === 'bounded' && h === false && g === true && candidate;
      expect(profileOf(combo) === 'convex').toBe(expected);
      if (expected) convex += 1;
    }
    // open: 4 x 3 magnitude combinations; bounded: 1.
    expect(convex).toBe(12 + 1);
  });

  it('(a2) never convex by doubt', () => {
    for (const combo of COMBOS) {
      const result = classifyOptionAsymmetry(comboFacts(combo));
      if (result.profile === 'convex') expect(result.byDoubt).toBe(false);
    }
  });

  it('(a3) the facts R2 does not read for a combination do not alter its output', () => {
    for (const combo of COMBOS) {
      expect(classifyOptionAsymmetry(comboFacts(readFacts(combo)))).toEqual(
        classifyOptionAsymmetry(comboFacts(combo)),
      );
    }
  });

  it('(b) never better than the worst compatible; equal to it when the Upside shape is declared', () => {
    for (const combo of COMBOS) {
      const ranks = completions(readFacts(combo)).map((c) => RANK[profileOf(c)]);
      const rank = RANK[profileOf(combo)];
      expect(rank).toBeLessThanOrEqual(Math.min(...ranks));
      if (readFacts(combo)[2] !== null || isStep1(combo) || combo[5] !== false) {
        expect(rank).toBe(Math.min(...ranks));
      }
    }
  });

  it('(c) byDoubt iff some completion of the facts R2 reads gives a strictly better profile', () => {
    for (const combo of COMBOS) {
      const result = classifyOptionAsymmetry(comboFacts(combo));
      const better = completions(readFacts(combo)).some((c) => RANK[profileOf(c)] > RANK[result.profile]);
      expect(result.byDoubt).toBe(better);
    }
  });

  it('(d) monotonicity: setting a fact to null or worsening it never improves the profile', () => {
    const set = (c: Combo, i: number, v: Combo[number]): Combo => {
      const copy = [...c] as Combo;
      copy[i] = v;
      return copy;
    };
    const worsen: ((c: Combo) => Combo | null)[] = [
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => (c: Combo) => (c[i] === null ? null : set(c, i, null))),
      (c) => (c[0] === false ? set(c, 0, true) : null),
      (c) => (c[1] === 'bounded' ? set(c, 1, 'unbounded') : null),
      (c) => (c[2] === 'open' ? set(c, 2, 'bounded') : null),
      (c) => (c[3] === 'low' ? set(c, 3, 'medium') : null),
      (c) => (c[3] === 'medium' ? set(c, 3, 'high') : null),
      (c) => (c[4] === 'much_larger' ? set(c, 4, 'not_much_larger') : null),
      (c) => (c[5] === false ? set(c, 5, true) : null),
      (c) => (c[6] === true ? set(c, 6, false) : null),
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

  it('(f) step 1 is independent of harm, gains and the Upside facts (0.7.0 output kept)', () => {
    let checked = 0;
    for (const combo of COMBOS) {
      if (!isStep1(combo)) continue;
      const row = STEP1_TABLE.find(([r, b]) => r === combo[0] && b === combo[1])!;
      expect(classifyOptionAsymmetry(comboFacts(combo))).toEqual({
        optionId: 1,
        profile: 'concave',
        byDoubt: row[3],
        reasons: row[2],
      });
      checked += 1;
    }
    expect(checked).toBe(8 * 3 * 4 * 3 * 3 * 3);
  });

  it('(f2) harm true/null: the Upside facts and gains are not read', () => {
    for (const combo of COMBOS) {
      if (isStep1(combo) || combo[5] === false) continue;
      const reference = classifyOptionAsymmetry(comboFacts([false, 'bounded', null, null, null, combo[5], null]));
      expect(classifyOptionAsymmetry(comboFacts(combo))).toEqual(reference);
    }
  });

  it('(f3) after a linear-firm Upside step gains is not read and adds no reason', () => {
    for (const [lm, um] of [
      ['medium', null],
      ['high', 'much_larger'],
      ['low', 'not_much_larger'],
      [null, 'not_much_larger'],
    ] as [Level | null, UpsideMagnitude | null][]) {
      const base = classifyOptionAsymmetry(upsideStep('bounded', lm, um, null));
      expect(base.reasons.some((r) => r.includes('gains'))).toBe(false);
      for (const g of BOOLS) expect(classifyOptionAsymmetry(upsideStep('bounded', lm, um, g))).toEqual(base);
    }
  });

  it('(f4) with a medium/high L_max magnitude the Upside magnitude is not read', () => {
    for (const lm of ['medium', 'high'] as const) {
      const base = classifyOptionAsymmetry(upsideStep('bounded', lm, null, true));
      for (const um of UPSIDE_MAGNITUDES) {
        expect(classifyOptionAsymmetry(upsideStep('bounded', lm, um, true))).toEqual(base);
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

  it('(h) Warning iff concave, with the same byDoubt', () => {
    for (const combo of COMBOS) {
      const result = classifyAsymmetry(dilemmaFacts([comboFacts(combo)]));
      const o = result.options[0]!;
      expect(result.warnings).toEqual(
        o.profile === 'concave' ? [{ code: 'concave_profile', optionId: 1, byDoubt: o.byDoubt }] : [],
      );
    }
  });
});

describe('rule 2: Dilemma', () => {
  it('scenario 1: convex canica and linear status quo, no Warnings', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([upsideStep('open', null, null, true, { optionId: 1 }), upsideStep('bounded', 'medium', null, null, { optionId: 2, isStatusQuo: true })]),
    );
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        {
          optionId: 1,
          profile: 'convex',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating', 'upside_open', 'gains_from_variability'],
        },
        {
          optionId: 2,
          profile: 'linear',
          byDoubt: false,
          reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating', 'l_max_magnitude_medium', 'upside_bounded'],
        },
      ],
      warnings: [],
    });
  });

  it('accelerating harm makes a bounded, ruin-free Option concave with a firm Warning', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        comboFacts([false, 'bounded', 'open', null, null, true, true], { optionId: 1 }),
        comboFacts([false, 'bounded', 'open', null, null, null, true], { optionId: 2 }),
      ]),
    );
    expect(result.options).toEqual([
      { optionId: 1, profile: 'concave', byDoubt: false, reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_accelerates'] },
      {
        optionId: 2,
        profile: 'concave',
        byDoubt: true,
        reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_acceleration_unknown'],
      },
    ]);
    expect(result.warnings).toEqual([
      { code: 'concave_profile', optionId: 1, byDoubt: false },
      { code: 'concave_profile', optionId: 2, byDoubt: true },
    ]);
  });

  it('U >> L with gains: a small loss against a far larger bounded gain is convex, with no Warning', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        upsideStep('bounded', 'low', 'much_larger', true, { optionId: 1 }),
        upsideStep('bounded', 'low', 'much_larger', false, { optionId: 2 }),
        upsideStep('bounded', null, 'much_larger', true, { optionId: 3, isStatusQuo: true }),
      ]),
    );
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        {
          optionId: 1,
          profile: 'convex',
          byDoubt: false,
          reasons: [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger', 'gains_from_variability'],
        },
        {
          optionId: 2,
          profile: 'linear',
          byDoubt: false,
          reasons: [...B, 'l_max_magnitude_low', 'upside_bounded', 'upside_much_larger', 'no_gains_from_variability'],
        },
        {
          optionId: 3,
          profile: 'linear',
          byDoubt: true,
          reasons: [...B, 'l_max_magnitude_unknown', 'upside_bounded', 'upside_much_larger', 'gains_from_variability'],
        },
      ],
      warnings: [],
    });
  });

  it('scenario 2: firm concave generates a Warning', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([comboFacts([true, 'unbounded', 'open', null, null, null, null], { optionId: 3, ruinDomains: ['finances'] })]),
    );
    expect(result.options).toEqual([
      { optionId: 3, profile: 'concave', byDoubt: false, reasons: ['ruin_risk', 'l_max_unbounded'] },
    ]);
    expect(result.warnings).toEqual([{ code: 'concave_profile', optionId: 3, byDoubt: false }]);
  });

  it('one Warning per concave Option in input order, including the status quo; order preserved', () => {
    const result = classifyAsymmetry(
      dilemmaFacts([
        comboFacts([null, 'bounded', 'open', null, null, false, true], { optionId: 9 }),
        option({ optionId: 4 }),
        comboFacts([false, 'unbounded', 'bounded', null, null, false, true], { optionId: 2, isStatusQuo: true }),
        upsideStep('bounded', 'low', 'much_larger', true, { optionId: 5 }),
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
        comboFacts([true, 'unbounded', 'open', null, null, null, null], { optionId: 1 }),
        option({ optionId: 2 }),
        upsideStep('bounded', 'low', 'much_larger', true, { optionId: 3 }),
        comboFacts([false, 'bounded', 'bounded', null, null, true, null], { optionId: 4 }),
        upsideStep(null, null, null, null, { optionId: 5 }),
      ]),
    );
    expect(Object.keys(result)).toEqual(['engineVersion', 'options', 'warnings']);
    for (const o of result.options) {
      expect(Object.keys(o)).toEqual(['optionId', 'profile', 'byDoubt', 'reasons']);
    }
    expect(result.warnings).toHaveLength(2);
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
    ['harmAccelerates', { harmAccelerates: 'maybe' as unknown as boolean }, 'maybe'],
    ['harmAccelerates', { harmAccelerates: undefined as unknown as boolean }, 'undefined'],
    ['harmAccelerates', { harmAccelerates: 0 as unknown as boolean }, '0'],
    ['gainsFromVariability', { gainsFromVariability: 'often' as unknown as boolean }, 'often'],
    ['gainsFromVariability', { gainsFromVariability: undefined as unknown as boolean }, 'undefined'],
    ['gainsFromVariability', { gainsFromVariability: 1 as unknown as boolean }, '1'],
    // Validated even when R2 does not read them (open Upside, concave Option, linear-firm step).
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
    ['harmAccelerates', { ruinRisk: true, harmAccelerates: 'sometimes' as unknown as boolean }, 'sometimes'],
    ['gainsFromVariability', { ruinRisk: null, gainsFromVariability: 'lots' as unknown as boolean }, 'lots'],
    ['gainsFromVariability', { harmAccelerates: true, gainsFromVariability: 'x' as unknown as boolean }, 'x'],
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

  it('validation order: ruinRisk, lMax.boundedness, lMax.magnitude, upside.shape, upside.magnitude, harmAccelerates, gainsFromVariability', () => {
    const badLMax = { text: '', boundedness: 'small' as Boundedness, magnitude: 'giant' as Level };
    const badUpside = { text: '', shape: 'huge' as UpsideShape, magnitude: 'enormous' as UpsideMagnitude };
    const badNew = {
      harmAccelerates: 'maybe' as unknown as boolean,
      gainsFromVariability: 'often' as unknown as boolean,
    };
    const cases: [Partial<OptionFacts>, string][] = [
      [{ ruinRisk: 'yes' as unknown as boolean, lMax: badLMax, upside: badUpside, ...badNew }, 'ruinRisk'],
      [{ lMax: badLMax, upside: badUpside, ...badNew }, 'lMax.boundedness'],
      [{ lMax: { ...badLMax, boundedness: 'bounded' }, upside: badUpside, ...badNew }, 'lMax.magnitude'],
      [{ upside: badUpside, ...badNew }, 'upside.shape'],
      [{ upside: { ...badUpside, shape: 'bounded' }, ...badNew }, 'upside.magnitude'],
      [{ ...badNew }, 'harmAccelerates'],
      [{ gainsFromVariability: badNew.gainsFromVariability }, 'gainsFromVariability'],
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
      option({ optionId: 1 }),
      comboFacts([null, null, null, null, null, null, null], { optionId: 2, isStatusQuo: true }),
      comboFacts([true, 'bounded', 'bounded', null, null, null, null], { optionId: 3, ruinDomains: ['health'] }),
      upsideStep('bounded', 'low', 'much_larger', true, { optionId: 4 }),
      comboFacts([false, 'bounded', 'open', null, null, true, true], { optionId: 5 }),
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
          harmAccelerates: 'bogus' as unknown as boolean,
          gainsFromVariability: undefined as unknown as boolean,
        }),
      ]),
    );
    expect(r1).toEqual({
      engineVersion: '0.10.0',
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

  it('R1 and R3-R6 neither read nor validate upside.magnitude, harmAccelerates or gainsFromVariability', () => {
    const base = (magnitude: unknown, harm: unknown, gains: unknown) =>
      dilemmaFacts([
        option({
          optionId: 1,
          ruinRisk: false,
          lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
          upside: { text: '', shape: 'bounded', magnitude: magnitude as UpsideMagnitude },
          harmAccelerates: harm as boolean,
          gainsFromVariability: gains as boolean,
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
          harmAccelerates: harm as boolean,
          gainsFromVariability: gains as boolean,
        }),
      ]);
    const rules = [classifyReversibility, classifyBarbell, classifyViaNegativa, classifyLindy, classifySkinInTheGame];
    const values: unknown[] = [true, false, null, 'bogus', undefined];
    for (const rule of rules) {
      const reference = rule(base(null, null, null));
      for (const magnitude of ['much_larger', 'not_much_larger', 'bogus', undefined]) {
        expect(rule(base(magnitude, null, null))).toEqual(reference);
      }
      for (const harm of values) {
        for (const gains of values) expect(rule(base(null, harm, gains))).toEqual(reference);
      }
    }
  });
});
