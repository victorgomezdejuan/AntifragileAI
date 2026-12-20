// Rule 8 (Iatrogenics, 0.10.0): literal tables over the 5 R2 outcomes of an Option X and the status
// quo SQ, brute-force properties over a pool of R2 fact vectors (with completions of the unknowns),
// Dilemma cases, negatives, determinism and independence. The tables' expected values are
// hand-written, not derived from the implementation.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyIatrogenics,
  classifyLindy,
  classifyOptionAsymmetry,
  classifyOptionality,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  evaluate,
  type AsymmetryProfile,
  type DilemmaFacts,
  type EngineInputErrorCode,
  type IatrogenicsReason,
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
    lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
    upside: { text: '', shape: 'bounded', magnitude: 'not_much_larger' },
    harmAccelerates: false,
    gainsFromVariability: false,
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

/** The R2 facts of an Option (the only facts of other rules that R8 reads, through R2). */
type R2Facts = Pick<OptionFacts, 'ruinRisk' | 'lMax' | 'upside' | 'harmAccelerates' | 'gainsFromVariability'>;

function r2(
  ruinRisk: boolean | null,
  boundedness: OptionFacts['lMax']['boundedness'],
  lMaxMagnitude: OptionFacts['lMax']['magnitude'],
  shape: OptionFacts['upside']['shape'],
  upsideMagnitude: OptionFacts['upside']['magnitude'],
  harmAccelerates: boolean | null,
  gainsFromVariability: boolean | null,
): R2Facts {
  return {
    ruinRisk,
    lMax: { text: '', boundedness, magnitude: lMaxMagnitude },
    upside: { text: '', shape, magnitude: upsideMagnitude },
    harmAccelerates,
    gainsFromVariability,
  };
}

// One fact vector per R2 outcome (checked literally below).
const CF = r2(true, 'bounded', 'medium', 'bounded', 'not_much_larger', false, false); // concave firm (Ruin)
const CD = r2(null, 'bounded', 'medium', 'bounded', 'not_much_larger', false, false); // concave by doubt (Ruin unknown)
const LF = r2(false, 'bounded', 'medium', 'bounded', 'not_much_larger', false, false); // linear firm
const LD = r2(false, 'bounded', 'low', 'open', null, false, null); // linear by doubt (gains unknown)
const CV = r2(false, 'bounded', 'low', 'open', null, false, true); // convex

type Outcome = 'CF' | 'CD' | 'LF' | 'LD' | 'CV';
const OUTCOMES: Record<Outcome, R2Facts> = { CF, CD, LF, LD, CV };

type Complexity = boolean | null;

/** Result of X (id 1, not the status quo) against the status quo (id 2). */
function resultOfX(x: R2Facts, sq: R2Facts, addsComplexity: Complexity) {
  const result = classifyIatrogenics(
    dilemmaFacts([option({ optionId: 1, addsComplexity, ...x }), option({ optionId: 2, isStatusQuo: true, ...sq })]),
  );
  return result.options[0];
}

type Row = [Outcome, Outcome, Complexity, boolean, boolean, IatrogenicsReason[]];

const W: IatrogenicsReason = 'worse_than_status_quo';
const U: IatrogenicsReason = 'worse_than_status_quo_unknown';
const N: IatrogenicsReason = 'not_worse_than_status_quo';

// [X outcome, SQ outcome, addsComplexity, signal, byDoubt, reasons of X]
const TABLE: Row[] = [
  // addsComplexity = true: firm if worse, by doubt if worse unknown, none if not worse.
  ['CF', 'CF', true, false, false, ['adds_complexity', N]],
  ['CF', 'CD', true, true, true, ['adds_complexity', U]],
  ['CF', 'LF', true, true, false, ['adds_complexity', W]],
  ['CF', 'LD', true, true, false, ['adds_complexity', W]],
  ['CF', 'CV', true, true, false, ['adds_complexity', W]],
  ['CD', 'CF', true, false, false, ['adds_complexity', N]],
  ['CD', 'CD', true, true, true, ['adds_complexity', U]],
  ['CD', 'LF', true, true, true, ['adds_complexity', U]],
  ['CD', 'LD', true, true, true, ['adds_complexity', U]],
  ['CD', 'CV', true, true, true, ['adds_complexity', U]],
  ['LF', 'CF', true, false, false, ['adds_complexity', N]],
  ['LF', 'CD', true, true, true, ['adds_complexity', U]],
  ['LF', 'LF', true, false, false, ['adds_complexity', N]],
  ['LF', 'LD', true, true, true, ['adds_complexity', U]],
  ['LF', 'CV', true, true, false, ['adds_complexity', W]],
  ['LD', 'CF', true, false, false, ['adds_complexity', N]],
  ['LD', 'CD', true, true, true, ['adds_complexity', U]],
  ['LD', 'LF', true, false, false, ['adds_complexity', N]],
  ['LD', 'LD', true, true, true, ['adds_complexity', U]],
  ['LD', 'CV', true, true, true, ['adds_complexity', U]],
  ['CV', 'CF', true, false, false, ['adds_complexity', N]],
  ['CV', 'CD', true, false, false, ['adds_complexity', N]],
  ['CV', 'LF', true, false, false, ['adds_complexity', N]],
  ['CV', 'LD', true, false, false, ['adds_complexity', N]],
  ['CV', 'CV', true, false, false, ['adds_complexity', N]],
  // addsComplexity = null: by doubt if worse or worse unknown, none if not worse.
  ['CF', 'CF', null, false, false, ['adds_complexity_unknown', N]],
  ['CF', 'CD', null, true, true, ['adds_complexity_unknown', U]],
  ['CF', 'LF', null, true, true, ['adds_complexity_unknown', W]],
  ['CF', 'LD', null, true, true, ['adds_complexity_unknown', W]],
  ['CF', 'CV', null, true, true, ['adds_complexity_unknown', W]],
  ['CD', 'CF', null, false, false, ['adds_complexity_unknown', N]],
  ['CD', 'CD', null, true, true, ['adds_complexity_unknown', U]],
  ['CD', 'LF', null, true, true, ['adds_complexity_unknown', U]],
  ['CD', 'LD', null, true, true, ['adds_complexity_unknown', U]],
  ['CD', 'CV', null, true, true, ['adds_complexity_unknown', U]],
  ['LF', 'CF', null, false, false, ['adds_complexity_unknown', N]],
  ['LF', 'CD', null, true, true, ['adds_complexity_unknown', U]],
  ['LF', 'LF', null, false, false, ['adds_complexity_unknown', N]],
  ['LF', 'LD', null, true, true, ['adds_complexity_unknown', U]],
  ['LF', 'CV', null, true, true, ['adds_complexity_unknown', W]],
  ['LD', 'CF', null, false, false, ['adds_complexity_unknown', N]],
  ['LD', 'CD', null, true, true, ['adds_complexity_unknown', U]],
  ['LD', 'LF', null, false, false, ['adds_complexity_unknown', N]],
  ['LD', 'LD', null, true, true, ['adds_complexity_unknown', U]],
  ['LD', 'CV', null, true, true, ['adds_complexity_unknown', U]],
  ['CV', 'CF', null, false, false, ['adds_complexity_unknown', N]],
  ['CV', 'CD', null, false, false, ['adds_complexity_unknown', N]],
  ['CV', 'LF', null, false, false, ['adds_complexity_unknown', N]],
  ['CV', 'LD', null, false, false, ['adds_complexity_unknown', N]],
  ['CV', 'CV', null, false, false, ['adds_complexity_unknown', N]],
];

const OUTCOME_KEYS: Outcome[] = ['CF', 'CD', 'LF', 'LD', 'CV'];

describe('rule 8: literal decision table (0.10.0)', () => {
  it.each([
    ['CF', 'concave', false],
    ['CD', 'concave', true],
    ['LF', 'linear', false],
    ['LD', 'linear', true],
    ['CV', 'convex', false],
  ] as const)('the %s vector is R2 %s with byDoubt %p', (key, profile, byDoubt) => {
    expect(classifyOptionAsymmetry(option(OUTCOMES[key]))).toMatchObject({ profile, byDoubt });
  });

  it('covers the 25 X x SQ outcomes for addsComplexity true and null (4 worse, 10 worse unknown, 11 not worse)', () => {
    for (const complexity of [true, null]) {
      const rows = TABLE.filter((row) => row[2] === complexity);
      expect(new Set(rows.map(([x, sq]) => `${x}/${sq}`)).size).toBe(25);
      const comparison = rows.map((row) => row[5][1]);
      expect(comparison.filter((r) => r === W)).toHaveLength(4);
      expect(comparison.filter((r) => r === U)).toHaveLength(10);
      expect(comparison.filter((r) => r === N)).toHaveLength(11);
    }
  });

  it.each(TABLE)('X=%s SQ=%s addsComplexity=%p -> signal=%p byDoubt=%p %p', (x, sq, complexity, signal, byDoubt, reasons) => {
    expect(resultOfX(OUTCOMES[x], OUTCOMES[sq], complexity)).toEqual({ optionId: 1, signal, byDoubt, reasons });
  });

  it.each(OUTCOME_KEYS.flatMap((x) => OUTCOME_KEYS.map((sq) => [x, sq] as const)))(
    'addsComplexity = false: no Signal and only no_added_complexity (X=%s SQ=%s)',
    (x, sq) => {
      expect(resultOfX(OUTCOMES[x], OUTCOMES[sq], false)).toEqual({
        optionId: 1,
        signal: false,
        byDoubt: false,
        reasons: ['no_added_complexity'],
      });
    },
  );

  it.each(OUTCOME_KEYS.flatMap((sq) => [true, false, null].map((c) => [sq, c] as const)))(
    'the status quo is never flagged and its addsComplexity is not read (SQ=%s addsComplexity=%p)',
    (sq, complexity) => {
      const result = classifyIatrogenics(
        dilemmaFacts([
          option({ optionId: 1, addsComplexity: true, ...CF }),
          option({ optionId: 2, isStatusQuo: true, addsComplexity: complexity, ...OUTCOMES[sq] }),
        ]),
      );
      expect(result.options[1]).toEqual({ optionId: 2, signal: false, byDoubt: false, reasons: ['is_status_quo'] });
    },
  );

  it('no status quo in the input -> no Signal (no_status_quo)', () => {
    const result = classifyIatrogenics(
      dilemmaFacts([
        option({ optionId: 1, addsComplexity: true, ...CF }),
        option({ optionId: 2, addsComplexity: null, ...CD }),
        option({ optionId: 3, addsComplexity: false, ...LF }),
      ]),
    );
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        { optionId: 1, signal: false, byDoubt: false, reasons: ['adds_complexity', 'no_status_quo'] },
        { optionId: 2, signal: false, byDoubt: false, reasons: ['adds_complexity_unknown', 'no_status_quo'] },
        { optionId: 3, signal: false, byDoubt: false, reasons: ['no_added_complexity'] },
      ],
      signals: [],
    });
  });

  it('engineVersion is the current 0.10.0 in classifyIatrogenics and evaluate', () => {
    expect(ENGINE_VERSION).toBe('0.10.0');
    const input = dilemmaFacts([option({ optionId: 1, isStatusQuo: true })]);
    expect(classifyIatrogenics(input).engineVersion).toBe('0.10.0');
    const evaluation = evaluate(input);
    expect(evaluation.engineVersion).toBe('0.10.0');
    expect(evaluation.iatrogenics.engineVersion).toBe('0.10.0');
    expect(evaluation.iatrogenics).toEqual(classifyIatrogenics(input));
  });
});

// Brute force: a pool of R2 fact vectors (every outcome, several unknowns, all unknown).
const POOL: R2Facts[] = [
  CF,
  CD,
  LF,
  LD,
  CV,
  r2(false, 'unbounded', null, null, null, null, null), // concave firm (unbounded)
  r2(false, 'bounded', 'low', 'open', null, true, true), // concave firm (harm accelerates)
  r2(null, 'bounded', 'low', 'open', null, false, true), // concave by doubt, could be convex
  r2(false, 'bounded', 'low', 'open', null, null, true), // concave by doubt (harm unknown)
  r2(false, null, 'medium', 'bounded', 'not_much_larger', false, false), // concave by doubt (L_max unknown)
  r2(false, 'bounded', 'low', 'bounded', 'not_much_larger', false, null), // linear firm
  r2(false, 'bounded', 'low', null, null, false, true), // linear by doubt (Upside unknown)
  r2(false, 'bounded', null, 'bounded', 'much_larger', false, true), // linear by doubt (L_max magnitude unknown)
  r2(false, 'bounded', 'low', 'bounded', 'much_larger', false, true), // convex (U >> L)
  r2(null, 'bounded', 'low', 'open', null, null, null), // several unknowns
  r2(false, 'bounded', null, null, null, false, null), // several unknowns
  r2(null, null, null, null, null, null, null), // everything unknown
];

/** All ways to complete the unknown R2 facts of a vector. */
function completionsOf(v: R2Facts): R2Facts[] {
  const pick = <T>(value: T | null, domain: readonly T[]): readonly T[] => (value === null ? domain : [value]);
  const out: R2Facts[] = [];
  for (const ruin of pick(v.ruinRisk, [true, false]))
    for (const bounded of pick(v.lMax.boundedness, ['bounded', 'unbounded'] as const))
      for (const lMag of pick(v.lMax.magnitude, ['low', 'medium', 'high'] as const))
        for (const shape of pick(v.upside.shape, ['open', 'bounded'] as const))
          for (const uMag of pick(v.upside.magnitude, ['much_larger', 'not_much_larger'] as const))
            for (const harm of pick(v.harmAccelerates, [true, false]))
              for (const gains of pick(v.gainsFromVariability, [true, false]))
                out.push(r2(ruin, bounded, lMag, shape, uMag, harm, gains));
  return out;
}

const RANK: Record<AsymmetryProfile, number> = { concave: 0, linear: 1, convex: 2 };
/** Ranks of the R2 profile of every completion of each pool vector (computed once). */
const POSSIBLE = POOL.map((v) => completionsOf(v).map((c) => RANK[classifyOptionAsymmetry(option(c)).profile]));
const COMPLEXITIES: Complexity[] = [true, false, null];

interface Case {
  readonly x: number;
  readonly sq: number;
  readonly complexity: Complexity;
  /** Whether the status quo goes first in the input. */
  readonly sqFirst: boolean;
}

const CASES: Case[] = POOL.flatMap((_, x) =>
  POOL.flatMap((__, sq) =>
    COMPLEXITIES.flatMap((complexity) => [true, false].map((sqFirst) => ({ x, sq, complexity, sqFirst }))),
  ),
);

function runCase({ x, sq, complexity, sqFirst }: Case, extra: Partial<OptionFacts> = {}) {
  const xOption = option({ optionId: 1, addsComplexity: complexity, ...extra, ...POOL[x] });
  const sqOption = option({ optionId: 2, isStatusQuo: true, addsComplexity: true, ...extra, ...POOL[sq] });
  const result = classifyIatrogenics(dilemmaFacts(sqFirst ? [sqOption, xOption] : [xOption, sqOption]));
  return {
    result,
    xResult: result.options.find((o) => o.optionId === 1)!,
    sqResult: result.options.find((o) => o.optionId === 2)!,
  };
}

/** Some completion of the unknowns triggers the rule. */
function someTriggers({ x, sq, complexity }: Case): boolean {
  if (complexity === false) return false;
  return POSSIBLE[x].some((rx) => POSSIBLE[sq].some((rs) => rx < rs));
}
/** Every completion of the unknowns triggers the rule. */
function allTrigger({ x, sq, complexity }: Case): boolean {
  if (complexity !== true) return false;
  return POSSIBLE[x].every((rx) => POSSIBLE[sq].every((rs) => rx < rs));
}

const CANONICAL: IatrogenicsReason[] = [
  'is_status_quo',
  'adds_complexity',
  'no_added_complexity',
  'adds_complexity_unknown',
  'worse_than_status_quo',
  'worse_than_status_quo_unknown',
  'not_worse_than_status_quo',
  'no_status_quo',
];

describe('rule 8: properties over a pool of R2 fact vectors and their completions', () => {
  it('the pool covers every R2 outcome and vectors with several unknowns', () => {
    const outcomes = new Set(POOL.map((v) => JSON.stringify(classifyOptionAsymmetry(option(v))).match(/"profile":"\w+","byDoubt":\w+/)![0]));
    expect(outcomes.size).toBe(5);
    expect(POSSIBLE[POOL.length - 1]).toHaveLength(192);
  });

  it('(P1) if some completion triggers it, there is a Signal', () => {
    for (const c of CASES) {
      if (someTriggers(c)) expect(runCase(c).xResult.signal).toBe(true);
    }
  });

  it('(P2) firm implies every completion triggers it; firm needs addsComplexity true and X not by doubt', () => {
    let firm = 0;
    for (const c of CASES) {
      const { xResult } = runCase(c);
      if (xResult.signal && !xResult.byDoubt) {
        firm += 1;
        expect(allTrigger(c)).toBe(true);
        expect(c.complexity).toBe(true);
        expect(classifyOptionAsymmetry(option(POOL[c.x])).byDoubt).toBe(false);
      }
    }
    expect(firm).toBeGreaterThan(0);
  });

  it('a Signal that no completion triggers only comes from the D2 over-approximation (X linear, SQ concave by doubt)', () => {
    for (const c of CASES) {
      const { xResult } = runCase(c);
      if (xResult.signal && !someTriggers(c)) {
        expect(xResult.byDoubt).toBe(true);
        expect(classifyOptionAsymmetry(option(POOL[c.x])).profile).toBe('linear');
        expect(classifyOptionAsymmetry(option(POOL[c.sq]))).toMatchObject({ profile: 'concave', byDoubt: true });
      }
    }
  });

  it('(P3) the status quo is never flagged', () => {
    for (const c of CASES) {
      expect(runCase(c).sqResult).toEqual({ optionId: 2, signal: false, byDoubt: false, reasons: ['is_status_quo'] });
    }
  });

  it('(P4) subtractiveAlternativeExists, texts and the facts of other rules never change the output', () => {
    for (const c of CASES.filter((_, i) => i % 3 === 0)) {
      const base = runCase(c).result;
      const varied = runCase(c, {
        reversibility: 'no',
        reversalCost: 'high',
        ruinDomains: ['health'],
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: true,
        longStandingAlternativeExists: true,
        subtractiveAlternativeExists: true,
        locksIn: true,
        opensOptions: false,
      }).result;
      expect(varied).toEqual(base);
      const texts = classifyIatrogenics(
        dilemmaFacts(
          base.options.map((o) => {
            const v = POOL[o.optionId === 1 ? c.x : c.sq];
            return option({
              optionId: o.optionId,
              isStatusQuo: o.optionId === 2,
              addsComplexity: o.optionId === 1 ? c.complexity : true,
              ...v,
              lMax: { ...v.lMax, text: 'free text' },
              upside: { ...v.upside, text: 'other text' },
            });
          }),
          { candidateAssumptions: ['an assumption'] },
        ),
      );
      expect(texts).toEqual(base);
    }
  });

  it('reasons never empty, no duplicates, canonical order; byDoubt only with a Signal; Signals in input order', () => {
    for (const c of CASES) {
      const { result } = runCase(c);
      for (const o of result.options) {
        expect(o.reasons.length).toBeGreaterThan(0);
        expect(new Set(o.reasons).size).toBe(o.reasons.length);
        const positions = o.reasons.map((r) => CANONICAL.indexOf(r));
        expect(positions.every((p) => p >= 0)).toBe(true);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
        if (o.byDoubt) expect(o.signal).toBe(true);
        // byDoubt <=> Signal and not (addsComplexity true and firmly worse).
        if (o.signal) {
          expect(o.byDoubt).toBe(!(o.reasons[0] === 'adds_complexity' && o.reasons[1] === 'worse_than_status_quo'));
        }
      }
      expect(result.signals).toEqual(
        result.options
          .filter((o) => o.signal)
          .map((o) => ({ code: 'iatrogenics', optionId: o.optionId, byDoubt: o.byDoubt })),
      );
    }
  });

  it('the position of the status quo in the input does not change X', () => {
    for (const c of CASES.filter((x) => x.sqFirst)) {
      expect(runCase(c).xResult).toEqual(runCase({ ...c, sqFirst: false }).xResult);
    }
  });
});

describe('rule 8: Dilemma', () => {
  it('scenario 1: firm Signal on the intervention, none on the status quo', () => {
    const result = classifyIatrogenics(
      dilemmaFacts([
        option({ optionId: 4, addsComplexity: true, ...r2(false, 'unbounded', null, 'open', null, null, null) }),
        option({ optionId: 9, isStatusQuo: true, ...LF }),
      ]),
    );
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        { optionId: 4, signal: true, byDoubt: false, reasons: ['adds_complexity', 'worse_than_status_quo'] },
        { optionId: 9, signal: false, byDoubt: false, reasons: ['is_status_quo'] },
      ],
      signals: [{ code: 'iatrogenics', optionId: 4, byDoubt: false }],
    });
  });

  it('three Options, status quo first: only the worse intervention that adds complexity is flagged', () => {
    const result = classifyIatrogenics(
      dilemmaFacts([
        option({ optionId: 3, isStatusQuo: true, ...LF }),
        option({ optionId: 1, addsComplexity: true, ...CF }),
        option({ optionId: 2, addsComplexity: true, ...CV }),
      ]),
    );
    expect(result.options.map((o) => [o.optionId, o.signal, o.byDoubt, o.reasons])).toEqual([
      [3, false, false, ['is_status_quo']],
      [1, true, false, ['adds_complexity', 'worse_than_status_quo']],
      [2, false, false, ['adds_complexity', 'not_worse_than_status_quo']],
    ]);
    expect(result.signals).toEqual([{ code: 'iatrogenics', optionId: 1, byDoubt: false }]);
  });

  it('three Options, status quo last: Signals in input order', () => {
    const result = classifyIatrogenics(
      dilemmaFacts([
        option({ optionId: 5, addsComplexity: null, ...LF }),
        option({ optionId: 6, addsComplexity: true, ...CF }),
        option({ optionId: 7, isStatusQuo: true, ...CV }),
      ]),
    );
    expect(result.signals).toEqual([
      { code: 'iatrogenics', optionId: 5, byDoubt: true },
      { code: 'iatrogenics', optionId: 6, byDoubt: false },
    ]);
  });

  it('a single Option that is the status quo has no Signal', () => {
    const result = classifyIatrogenics(dilemmaFacts([option({ optionId: 1, isStatusQuo: true, addsComplexity: true, ...CF })]));
    expect(result.signals).toEqual([]);
  });

  it('exact keys; no numbers, % or prose except optionId and engineVersion; no status quo id', () => {
    const result = classifyIatrogenics(
      dilemmaFacts([
        option({ optionId: 1, addsComplexity: true, ...CF }),
        option({ optionId: 2, addsComplexity: null, ...LD }),
        option({ optionId: 3, addsComplexity: false, ...CF }),
        option({ optionId: 8, isStatusQuo: true, ...CV }),
      ]),
    );
    expect(Object.keys(result)).toEqual(['engineVersion', 'options', 'signals']);
    for (const o of result.options) {
      expect(Object.keys(o)).toEqual(['optionId', 'signal', 'byDoubt', 'reasons']);
    }
    expect(result.signals).toHaveLength(2);
    for (const s of result.signals) {
      expect(Object.keys(s)).toEqual(['code', 'optionId', 'byDoubt']);
      expect(s.optionId).not.toBe(8);
    }
    const signalsJson = JSON.stringify(result.signals);
    expect(signalsJson).not.toContain('8');
    const json = JSON.stringify(result)
      .replace(/"engineVersion":"[^"]*"/, '')
      .replace(/"optionId":\d+/g, '');
    expect(json).not.toMatch(/\d|%/);
    const allowed = new Set<string>([
      'options',
      'signals',
      'signal',
      'byDoubt',
      'reasons',
      'code',
      'iatrogenics',
      ...CANONICAL,
    ]);
    for (const [, token] of json.matchAll(/"([^"]*)"/g)) {
      expect(allowed.has(token)).toBe(true);
    }
    // No profile names: the status quo's profile is not emitted.
    expect(json).not.toMatch(/convex|linear|concave/);
  });
});

describe('rule 8: rejected input', () => {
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

  const sq = () => option({ optionId: 9, isStatusQuo: true });

  it('Facts not confirmed', () => {
    expectError(() => classifyIatrogenics(dilemmaFacts([option()], { confirmedByUser: false })), 'facts_not_confirmed');
  });

  it('no Options', () => {
    expectError(() => classifyIatrogenics(dilemmaFacts([])), 'no_options');
  });

  it('facts not an object', () => {
    expectError(() => classifyIatrogenics(null as unknown as DilemmaFacts), 'invalid_fact_value', 'facts');
  });

  it('duplicate optionId', () => {
    expectError(
      () => classifyIatrogenics(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('invalid optionId %p', (optionId) => {
    expectError(
      () => classifyIatrogenics(dilemmaFacts([option({ optionId: optionId as number })])),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Option not an object', () => {
    expectError(() => classifyIatrogenics(dilemmaFacts([null as unknown as OptionFacts])), 'invalid_fact_value', 'option');
  });

  it('more than one status quo', () => {
    expectError(
      () =>
        classifyIatrogenics(
          dilemmaFacts([option({ optionId: 1 }), option({ optionId: 2, isStatusQuo: true }), sq()]),
        ),
      'invalid_fact_value',
      'isStatusQuo',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['isStatusQuo', { isStatusQuo: undefined as unknown as boolean }, 'undefined'],
    ['isStatusQuo', { isStatusQuo: null as unknown as boolean }, 'null'],
    ['isStatusQuo', { isStatusQuo: 0 as unknown as boolean }, '0'],
    ['isStatusQuo', { isStatusQuo: 'true' as unknown as boolean }, 'true'],
    ['addsComplexity', { addsComplexity: 'yes' as unknown as boolean }, 'yes'],
    ['addsComplexity', { addsComplexity: 1 as unknown as boolean }, '1'],
    ['addsComplexity', { addsComplexity: undefined as unknown as boolean }, 'undefined'],
    ['ruinRisk', { ruinRisk: 'yes' as unknown as boolean }, 'yes'],
    ['lMax.boundedness', { lMax: { text: '', boundedness: 'odd' as never, magnitude: null } }, 'odd'],
    ['gainsFromVariability', { gainsFromVariability: 'maybe' as unknown as boolean }, 'maybe'],
  ];

  it.each(invalidFields)('invalid field %s (%#): names the field and not the value', (field, overrides, value) => {
    expectError(() => classifyIatrogenics(dilemmaFacts([option(overrides)])), 'invalid_fact_value', field);
    // Validated on every Option (also the status quo, and when it is not the first) before comparing.
    expectError(
      () => classifyIatrogenics(dilemmaFacts([option({ optionId: 1, addsComplexity: false }), option({ optionId: 2, ...overrides })])),
      'invalid_fact_value',
      field,
    );
    if (field !== 'isStatusQuo') {
      expectError(
        () =>
          classifyIatrogenics(
            dilemmaFacts([option({ optionId: 1, addsComplexity: false }), option({ optionId: 2, isStatusQuo: true, ...overrides })]),
          ),
        'invalid_fact_value',
        field,
      );
    }
    let message = '';
    try {
      classifyIatrogenics(dilemmaFacts([option(overrides)]));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('validates base, then isStatusQuo, then addsComplexity, then R2 fields', () => {
    const bad = {
      isStatusQuo: 'x' as unknown as boolean,
      addsComplexity: 'x' as unknown as boolean,
      ruinRisk: 'x' as unknown as boolean,
    };
    expectError(() => classifyIatrogenics(dilemmaFacts([option(bad)])), 'invalid_fact_value', 'isStatusQuo');
    expectError(
      () => classifyIatrogenics(dilemmaFacts([option({ ...bad, isStatusQuo: false })])),
      'invalid_fact_value',
      'addsComplexity',
    );
    expectError(
      () => classifyIatrogenics(dilemmaFacts([option({ ...bad, isStatusQuo: false, addsComplexity: true })])),
      'invalid_fact_value',
      'ruinRisk',
    );
  });

  it('does not validate fields it does not use', () => {
    const odd = option({
      optionId: 1,
      addsComplexity: true,
      ...CF,
      affectsOthers: 'yes' as unknown as boolean,
      subtractiveAlternativeExists: 'yes' as unknown as boolean,
      locksIn: 'yes' as unknown as boolean,
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
    });
    const result = classifyIatrogenics(dilemmaFacts([odd, option({ optionId: 2, isStatusQuo: true, ...LF })]));
    expect(result.options[0].signal).toBe(true);
  });
});

describe('rule 8: determinism, independence and no R1-R7 regression', () => {
  const input = (): DilemmaFacts =>
    dilemmaFacts([
      option({ optionId: 1, addsComplexity: true, ...CF }),
      option({ optionId: 2, isStatusQuo: true, ...CD }),
      option({ optionId: 3, addsComplexity: null, ...LF }),
    ]);

  it('same frozen input -> same output, without mutating the input', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyIatrogenics(frozen);
    expect(classifyIatrogenics(frozen)).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('R2 is reused: its by-doubt outcome drives the R8 doubt', () => {
    const result = classifyIatrogenics(input());
    expect(classifyAsymmetry(input()).options.map((o) => [o.profile, o.byDoubt])).toEqual([
      ['concave', false],
      ['concave', true],
      ['linear', false],
    ]);
    expect(result.signals).toEqual([
      { code: 'iatrogenics', optionId: 1, byDoubt: true },
      { code: 'iatrogenics', optionId: 3, byDoubt: true },
    ]);
  });

  it.each([true, false, 'yes', undefined, null])(
    'R1-R7 do not validate isStatusQuo and their output is identical for isStatusQuo = %p',
    (value) => {
      const odd = option({ optionId: 1, isStatusQuo: value as unknown as boolean });
      const clean = option({ optionId: 1 });
      const pair = (o: OptionFacts) => dilemmaFacts([o, option({ optionId: 2, locksIn: false })]);
      expect(classifyReversibility(pair(odd))).toEqual(classifyReversibility(pair(clean)));
      expect(classifyAsymmetry(pair(odd))).toEqual(classifyAsymmetry(pair(clean)));
      expect(classifyBarbell(pair(odd))).toEqual(classifyBarbell(pair(clean)));
      expect(classifyViaNegativa(pair(odd))).toEqual(classifyViaNegativa(pair(clean)));
      expect(classifyLindy(pair(odd))).toEqual(classifyLindy(pair(clean)));
      expect(classifySkinInTheGame(pair(odd))).toEqual(classifySkinInTheGame(pair(clean)));
      expect(classifyOptionality(pair(odd))).toEqual(classifyOptionality(pair(clean)));
    },
  );
});
