// Rule 7 (Optionality, 0.9.0): literal tables, brute-force properties over 2-3 Options, Dilemma,
// negatives, determinism and independence. The tables' expected values are hand-written, not
// derived from the implementation.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyLindy,
  classifyOptionality,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  evaluate,
  type DilemmaFacts,
  type EngineInputErrorCode,
  type OptionFacts,
  type OptionalityReason,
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
type Pair = [Fact, Fact];

function facts([locksIn, opensOptions]: Pair, overrides: Partial<OptionFacts> = {}): OptionFacts {
  return option({ locksIn, opensOptions, ...overrides });
}

const OPEN: Pair = [false, null];
const UNKNOWN: Pair = [true, null];
const CLOSING: Pair = [true, false];

/** Result of X (first Option, id 1) against the other Options (ids 2, 3, ...). */
function resultOfX(x: Pair, others: Pair[]) {
  const result = classifyOptionality(
    dilemmaFacts([facts(x, { optionId: 1 }), ...others.map((o, i) => facts(o, { optionId: i + 2 }))]),
  );
  return result.options[0];
}

type Row = [Pair, Pair[], boolean, boolean, OptionalityReason[]];

// [X facts (locksIn, opensOptions), other Options' facts, signal, byDoubt, reasons of X]
const TABLE: Row[] = [
  // The 9 combinations of X against one open other Option.
  [[false, true], [OPEN], false, false, ['no_lock_in', 'opens_options']],
  [[false, false], [OPEN], false, false, ['no_lock_in']],
  [[false, null], [OPEN], false, false, ['no_lock_in']],
  [[true, true], [OPEN], false, false, ['opens_options']],
  [[null, true], [OPEN], false, false, ['opens_options']],
  [[true, false], [OPEN], true, false, ['locks_in', 'no_new_options', 'open_alternative']],
  [[true, null], [OPEN], true, true, ['locks_in', 'opens_options_unknown', 'open_alternative']],
  [[null, false], [OPEN], true, true, ['lock_in_unknown', 'no_new_options', 'open_alternative']],
  [[null, null], [OPEN], true, true, ['lock_in_unknown', 'opens_options_unknown', 'open_alternative']],
  // X closing/unknown against an unknown or closing other Option.
  [CLOSING, [UNKNOWN], true, true, ['locks_in', 'no_new_options', 'open_alternative_unknown']],
  [CLOSING, [[null, false]], true, true, ['locks_in', 'no_new_options', 'open_alternative_unknown']],
  [CLOSING, [CLOSING], false, false, ['locks_in', 'no_new_options', 'no_open_alternative']],
  [[null, null], [UNKNOWN], true, true, ['lock_in_unknown', 'opens_options_unknown', 'open_alternative_unknown']],
  [[null, false], [[null, null]], true, true, ['lock_in_unknown', 'no_new_options', 'open_alternative_unknown']],
  [[true, null], [UNKNOWN], true, true, ['locks_in', 'opens_options_unknown', 'open_alternative_unknown']],
  [[true, null], [CLOSING], false, false, ['locks_in', 'opens_options_unknown', 'no_open_alternative']],
  [[null, false], [CLOSING], false, false, ['lock_in_unknown', 'no_new_options', 'no_open_alternative']],
  [[null, null], [CLOSING], false, false, ['lock_in_unknown', 'opens_options_unknown', 'no_open_alternative']],
  // An open X does not read the other Options.
  [[false, false], [CLOSING], false, false, ['no_lock_in']],
  [[true, true], [UNKNOWN], false, false, ['opens_options']],
  // Other Option open by `opensOptions = true` even though it locks in (D3).
  [CLOSING, [[true, true]], true, false, ['locks_in', 'no_new_options', 'open_alternative']],
  // Three Options: the only open one is the second other; open beats unknown.
  [CLOSING, [CLOSING, OPEN], true, false, ['locks_in', 'no_new_options', 'open_alternative']],
  [CLOSING, [UNKNOWN, OPEN], true, false, ['locks_in', 'no_new_options', 'open_alternative']],
  [CLOSING, [CLOSING, UNKNOWN], true, true, ['locks_in', 'no_new_options', 'open_alternative_unknown']],
  [CLOSING, [CLOSING, CLOSING], false, false, ['locks_in', 'no_new_options', 'no_open_alternative']],
  // Single Option: there is no alternative.
  [CLOSING, [], false, false, ['locks_in', 'no_new_options', 'no_open_alternative']],
  [[null, null], [], false, false, ['lock_in_unknown', 'opens_options_unknown', 'no_open_alternative']],
  [[false, null], [], false, false, ['no_lock_in']],
];

const VALUES: Fact[] = [true, false, null];
const PAIRS: Pair[] = VALUES.flatMap((a) => VALUES.map((b): Pair => [a, b]));

const CANONICAL: OptionalityReason[] = [
  'locks_in',
  'no_lock_in',
  'lock_in_unknown',
  'opens_options',
  'no_new_options',
  'opens_options_unknown',
  'open_alternative',
  'open_alternative_unknown',
  'no_open_alternative',
];
const ALTERNATIVE: OptionalityReason[] = ['open_alternative', 'open_alternative_unknown', 'no_open_alternative'];

/** Every 2- and 3-Option combination of the 9 fact pairs (81 + 729). */
const DILEMMAS: Pair[][] = [
  ...PAIRS.flatMap((a) => PAIRS.map((b) => [a, b])),
  ...PAIRS.flatMap((a) => PAIRS.flatMap((b) => PAIRS.map((c) => [a, b, c]))),
];

/** Firm predicate per the letter of the rule over fully declared facts. */
function closing([locksIn, opensOptions]: Pair): boolean {
  return locksIn === true && opensOptions === false;
}
function open([locksIn, opensOptions]: Pair): boolean {
  return locksIn === false || opensOptions === true;
}
function fires(pairs: Pair[], index: number): boolean {
  return closing(pairs[index]) && pairs.some((p, i) => i !== index && open(p));
}

/** All the ways to complete the `null`s of every Option with known values. */
function completions(pairs: Pair[]): Pair[][] {
  return pairs.reduce<Pair[][]>(
    (acc, [a, b]) => {
      const as: boolean[] = a === null ? [true, false] : [a];
      const bs: boolean[] = b === null ? [true, false] : [b];
      const variants = as.flatMap((av) => bs.map((bv): Pair => [av, bv]));
      return acc.flatMap((prefix) => variants.map((v) => [...prefix, v]));
    },
    [[]],
  );
}

function run(pairs: Pair[], overrides: (i: number) => Partial<OptionFacts> = () => ({})) {
  return classifyOptionality(dilemmaFacts(pairs.map((p, i) => facts(p, { optionId: i + 1, ...overrides(i) }))));
}

describe('rule 7: literal decision table (0.9.0)', () => {
  it('covers the 9 combinations of X against one open other Option', () => {
    const keys = TABLE.filter(([, others]) => JSON.stringify(others) === JSON.stringify([OPEN])).map(
      ([x]) => JSON.stringify(x),
    );
    expect(new Set(keys).size).toBe(9);
    for (const pair of PAIRS) expect(keys).toContain(JSON.stringify(pair));
  });

  it.each(TABLE)('X=%p others=%p -> signal=%p byDoubt=%p %p', (x, others, signal, byDoubt, reasons) => {
    expect(resultOfX(x, others)).toEqual({ optionId: 1, signal, byDoubt, reasons });
  });

  it('covers every distinct reason list the rule can emit', () => {
    const seen = new Set<string>();
    for (const pairs of DILEMMAS) {
      for (const o of run(pairs).options) seen.add(JSON.stringify(o.reasons));
    }
    const inTable = new Set(TABLE.map((row) => JSON.stringify(row[4])));
    for (const reasons of seen) expect(inTable.has(reasons)).toBe(true);
    expect(seen.size).toBe(inTable.size);
  });

  it('engineVersion is the current 0.10.0 in classifyOptionality and evaluate', () => {
    expect(ENGINE_VERSION).toBe('0.10.0');
    expect(classifyOptionality(dilemmaFacts([option()])).engineVersion).toBe('0.10.0');
    const evaluation = evaluate(dilemmaFacts([option()]));
    expect(evaluation.engineVersion).toBe('0.10.0');
    expect(evaluation.optionality.engineVersion).toBe('0.10.0');
  });
});

describe('rule 7: properties over every 2-3 Option combination', () => {
  it('(a) signal iff some completion of the nulls (of X or of the others) triggers it', () => {
    for (const pairs of DILEMMAS) {
      const all = completions(pairs);
      run(pairs).options.forEach((o, index) => {
        expect(o.signal).toBe(all.some((c) => fires(c, index)));
      });
    }
  });

  it('(b) byDoubt iff signal and some completion does not trigger it', () => {
    for (const pairs of DILEMMAS) {
      const all = completions(pairs);
      run(pairs).options.forEach((o, index) => {
        expect(o.byDoubt).toBe(o.signal && !all.every((c) => fires(c, index)));
        if (o.byDoubt) expect(o.signal).toBe(true);
      });
    }
  });

  it('(c) firm implies X declared true/false and some other Option declared open', () => {
    for (const pairs of DILEMMAS) {
      run(pairs).options.forEach((o, index) => {
        if (o.signal && !o.byDoubt) {
          expect(pairs[index]).toEqual([true, false]);
          expect(pairs.some((p, i) => i !== index && open(p))).toBe(true);
        }
      });
    }
  });

  it('(d) reasons non-empty, no duplicates, canonical order; an open X has no alternative reason', () => {
    for (const pairs of DILEMMAS) {
      run(pairs).options.forEach((o, index) => {
        expect(o.reasons.length).toBeGreaterThan(0);
        expect(new Set(o.reasons).size).toBe(o.reasons.length);
        const positions = o.reasons.map((r) => CANONICAL.indexOf(r));
        expect(positions.every((p) => p >= 0)).toBe(true);
        expect([...positions].sort((x, y) => x - y)).toEqual(positions);
        const alternatives = o.reasons.filter((r) => ALTERNATIVE.includes(r));
        if (open(pairs[index])) {
          expect(alternatives).toEqual([]);
        } else {
          expect(alternatives).toHaveLength(1);
          expect(o.reasons[o.reasons.length - 1]).toBe(alternatives[0]);
          expect(o.signal).toBe(alternatives[0] !== 'no_open_alternative');
        }
      });
    }
  });

  it('(e) Signals in input order, one per Option with signal', () => {
    for (const pairs of DILEMMAS) {
      const result = run(pairs);
      expect(result.options.map((o) => o.optionId)).toEqual(pairs.map((_, i) => i + 1));
      expect(result.signals).toEqual(
        result.options
          .filter((o) => o.signal)
          .map((o) => ({ code: 'optionality', optionId: o.optionId, byDoubt: o.byDoubt })),
      );
    }
  });

  it('(f) isStatusQuo is ignored: flipping it never changes the output', () => {
    for (const pairs of DILEMMAS.slice(0, 81)) {
      const base = run(pairs);
      expect(run(pairs, (i) => ({ isStatusQuo: i === 0 }))).toEqual(base);
      expect(run(pairs, (i) => ({ isStatusQuo: i === 1 }))).toEqual(base);
    }
  });

  it('(g) fields of R1-R6 and texts do not alter the output', () => {
    for (const pairs of DILEMMAS.slice(0, 81)) {
      const base = run(pairs);
      const varied = run(pairs, () => ({
        ruinRisk: true,
        reversibility: 'no',
        reversalCost: 'high',
        ruinDomains: ['health'],
        lMax: { text: 'free text', boundedness: 'unbounded', magnitude: 'high' },
        upside: { text: 'other text', shape: 'open', magnitude: null },
        harmAccelerates: true,
        gainsFromVariability: false,
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: true,
        longStandingAlternativeExists: true,
        addsComplexity: true,
        subtractiveAlternativeExists: true,
      }));
      expect(varied).toEqual(base);
    }
  });
});

describe('rule 7: Dilemma', () => {
  it('scenario 1: firm Signal on the locking Option, none on the open status quo', () => {
    const result = classifyOptionality(
      dilemmaFacts([facts([true, false], { optionId: 4 }), facts([false, null], { optionId: 9, isStatusQuo: true })]),
    );
    expect(result).toEqual({
      engineVersion: '0.10.0',
      options: [
        { optionId: 4, signal: true, byDoubt: false, reasons: ['locks_in', 'no_new_options', 'open_alternative'] },
        { optionId: 9, signal: false, byDoubt: false, reasons: ['no_lock_in'] },
      ],
      signals: [{ code: 'optionality', optionId: 4, byDoubt: false }],
    });
  });

  it('scenario 4: every Option closing -> no Signal on any', () => {
    const result = classifyOptionality(
      dilemmaFacts([facts(CLOSING, { optionId: 1 }), facts(CLOSING, { optionId: 2, isStatusQuo: true })]),
    );
    expect(result.signals).toEqual([]);
    expect(result.options.map((o) => o.reasons)).toEqual([
      ['locks_in', 'no_new_options', 'no_open_alternative'],
      ['locks_in', 'no_new_options', 'no_open_alternative'],
    ]);
  });

  it('pre-v9 facts (both null everywhere) -> every Option by doubt', () => {
    const result = classifyOptionality(
      dilemmaFacts([option({ optionId: 1 }), option({ optionId: 2, isStatusQuo: true })]),
    );
    expect(result.signals).toEqual([
      { code: 'optionality', optionId: 1, byDoubt: true },
      { code: 'optionality', optionId: 2, byDoubt: true },
    ]);
  });

  it('exact keys; no numbers, % or prose except optionId and engineVersion; no alternative id', () => {
    const result = classifyOptionality(
      dilemmaFacts([
        facts(CLOSING, { optionId: 1 }),
        facts(OPEN, { optionId: 2 }),
        facts([null, null], { optionId: 3 }),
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
    const allowed = new Set<string>([
      'options',
      'signals',
      'signal',
      'byDoubt',
      'reasons',
      'code',
      'optionality',
      ...CANONICAL,
    ]);
    for (const [, token] of json.matchAll(/"([^"]*)"/g)) {
      expect(allowed.has(token)).toBe(true);
    }
  });
});

describe('rule 7: rejected input', () => {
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
      () => classifyOptionality(dilemmaFacts([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('no Options', () => {
    expectError(() => classifyOptionality(dilemmaFacts([])), 'no_options');
  });

  it('facts not an object', () => {
    expectError(() => classifyOptionality(null as unknown as DilemmaFacts), 'invalid_fact_value', 'facts');
  });

  it('duplicate optionId', () => {
    expectError(
      () => classifyOptionality(dilemmaFacts([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('invalid optionId %p', (optionId) => {
    expectError(
      () => classifyOptionality(dilemmaFacts([option({ optionId: optionId as number })])),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Option not an object', () => {
    expectError(
      () => classifyOptionality(dilemmaFacts([null as unknown as OptionFacts])),
      'invalid_fact_value',
      'option',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['locksIn', { locksIn: 'yes' as unknown as boolean }, 'yes'],
    ['locksIn', { locksIn: 'true' as unknown as boolean }, 'true'],
    ['locksIn', { locksIn: 1 as unknown as boolean }, '1'],
    ['locksIn', { locksIn: undefined as unknown as boolean }, 'undefined'],
    ['opensOptions', { opensOptions: 'no' as unknown as boolean }, 'no'],
    ['opensOptions', { opensOptions: 0 as unknown as boolean }, '0'],
    ['opensOptions', { opensOptions: undefined as unknown as boolean }, 'undefined'],
  ];

  it.each(invalidFields)('invalid field %s (%#): names the field and not the value', (field, overrides, value) => {
    expectError(() => classifyOptionality(dilemmaFacts([option(overrides)])), 'invalid_fact_value', field);
    // Validated on every Option, also when it is not the first one, before comparing.
    expectError(
      () => classifyOptionality(dilemmaFacts([option({ optionId: 1 }), option({ optionId: 2, ...overrides })])),
      'invalid_fact_value',
      field,
    );
    let message = '';
    try {
      classifyOptionality(dilemmaFacts([option(overrides)]));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('validates locksIn before opensOptions', () => {
    expectError(
      () =>
        classifyOptionality(
          dilemmaFacts([
            option({ locksIn: 'yes' as unknown as boolean, opensOptions: 'no' as unknown as boolean }),
          ]),
        ),
      'invalid_fact_value',
      'locksIn',
    );
  });

  it('does not validate fields it does not use', () => {
    const odd = option({
      locksIn: true,
      opensOptions: false,
      lMax: null as unknown as OptionFacts['lMax'],
      ruinRisk: 'yes' as unknown as boolean,
      affectsOthers: 'yes' as unknown as boolean,
      addsComplexity: 'yes' as unknown as boolean,
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
    });
    const result = classifyOptionality(dilemmaFacts([odd, option({ optionId: 2, locksIn: false })]));
    expect(result.options[0].signal).toBe(true);
  });
});

describe('rule 7: determinism, independence and no R1-R6 regression', () => {
  const input = (): DilemmaFacts =>
    dilemmaFacts([
      facts(CLOSING, { optionId: 1 }),
      facts([null, null], { optionId: 2, isStatusQuo: true }),
      facts(OPEN, { optionId: 3 }),
    ]);

  it('same frozen input -> same output, without mutating the input', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyOptionality(frozen);
    expect(classifyOptionality(frozen)).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it.each([true, false, null, 'yes', undefined])(
    'R1-R6 do not validate the R7 facts and their output is identical for locksIn/opensOptions = %p',
    (value) => {
      const odd = option({
        optionId: 1,
        locksIn: value as unknown as boolean,
        opensOptions: value as unknown as boolean,
      });
      const clean = option({ optionId: 1 });
      expect(classifyReversibility(dilemmaFacts([odd]))).toEqual(classifyReversibility(dilemmaFacts([clean])));
      expect(classifyAsymmetry(dilemmaFacts([odd]))).toEqual(classifyAsymmetry(dilemmaFacts([clean])));
      expect(classifyBarbell(dilemmaFacts([odd]))).toEqual(classifyBarbell(dilemmaFacts([clean])));
      expect(classifyViaNegativa(dilemmaFacts([odd]))).toEqual(classifyViaNegativa(dilemmaFacts([clean])));
      expect(classifyLindy(dilemmaFacts([odd]))).toEqual(classifyLindy(dilemmaFacts([clean])));
      expect(classifySkinInTheGame(dilemmaFacts([odd]))).toEqual(classifySkinInTheGame(dilemmaFacts([clean])));
    },
  );
});
