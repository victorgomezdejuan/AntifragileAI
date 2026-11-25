// Regla 2 (Asimetría): tabla literal de 27 combinaciones, propiedades, Dilema, negativos,
// determinismo e independencia. Los esperados de la tabla están escritos a mano, no derivados de
// la implementación.
import {
  classifyAsymmetry,
  classifyOptionAsymmetry,
  classifyOptionReversibility,
  classifyReversibility,
  ENGINE_VERSION,
  EngineInputError,
  type AsymmetryProfile,
  type AsymmetryReason,
  type Boundedness,
  type EngineInputErrorCode,
  type HechosExtraidos,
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
    lMax: { text: '', boundedness: 'bounded', magnitude: null },
    upside: { text: '', shape: 'open' },
    affectsOthers: null,
    reliesOnAdviceWithoutSkin: null,
    reliesOnUntestedNovelty: null,
    longStandingAlternativeExists: null,
    addsComplexity: null,
    subtractiveAlternativeExists: null,
    ...overrides,
  };
}

function hechos(options: OptionFacts[], overrides: Partial<HechosExtraidos> = {}): HechosExtraidos {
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
): OptionFacts {
  return option({
    ruinRisk,
    lMax: { text: '', boundedness, magnitude: null },
    upside: { text: '', shape },
    ...overrides,
  });
}

type Row = [
  boolean | null,
  Boundedness | null,
  UpsideShape | null,
  AsymmetryProfile,
  AsymmetryReason[],
  boolean,
];

// [ruinRisk, lMax.boundedness, upside.shape, perfil, reasons, byDoubt]
const TABLE: Row[] = [
  // ruinRisk = false
  [false, 'bounded', 'open', 'convex', ['no_ruin_risk', 'l_max_bounded', 'upside_open'], false],
  [false, 'bounded', 'bounded', 'linear', ['no_ruin_risk', 'l_max_bounded', 'upside_bounded'], false],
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

const RUIN: (boolean | null)[] = [false, true, null];
const BOUNDED: (Boundedness | null)[] = ['bounded', 'unbounded', null];
const SHAPES: (UpsideShape | null)[] = ['open', 'bounded', null];

type Combo = [boolean | null, Boundedness | null, UpsideShape | null];
const COMBOS: Combo[] = RUIN.flatMap((r) =>
  BOUNDED.flatMap((b) => SHAPES.map((s): Combo => [r, b, s])),
);

const RANK: Record<AsymmetryProfile, number> = { concave: 0, linear: 1, convex: 2 };
const CANONICAL: AsymmetryReason[] = [
  'ruin_risk',
  'ruin_risk_unknown',
  'no_ruin_risk',
  'l_max_unbounded',
  'l_max_unknown',
  'l_max_bounded',
  'upside_open',
  'upside_bounded',
  'upside_unknown',
];

function profileOf([r, b, s]: Combo): AsymmetryProfile {
  return classifyOptionAsymmetry(facts(r, b, s)).profile;
}

/** Todas las formas de completar los `null` de una combinación con valores conocidos. */
function completions([r, b, s]: Combo): Combo[] {
  const rs = r === null ? [false, true] : [r];
  const bs: Boundedness[] = b === null ? ['bounded', 'unbounded'] : [b];
  const ss: UpsideShape[] = s === null ? ['open', 'bounded'] : [s];
  return rs.flatMap((rv) => bs.flatMap((bv) => ss.map((sv): Combo => [rv, bv, sv])));
}

describe('regla 2: tabla de decisión literal', () => {
  it('cubre las 27 combinaciones sin repetir', () => {
    expect(TABLE).toHaveLength(27);
    const keys = TABLE.map(([r, b, s]) => JSON.stringify([r, b, s]));
    expect(new Set(keys).size).toBe(27);
    for (const combo of COMBOS) {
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

  it('Aviso sii cóncava: 24 de 27 combinaciones', () => {
    const concave = TABLE.filter((row) => row[3] === 'concave');
    expect(concave).toHaveLength(24);
  });
});

describe('regla 2: propiedades sobre las 27 combinaciones', () => {
  it('(a) convex sii false/bounded/open', () => {
    for (const combo of COMBOS) {
      const [r, b, s] = combo;
      expect(profileOf(combo) === 'convex').toBe(r === false && b === 'bounded' && s === 'open');
    }
  });

  it('(b) peor compatible: el perfil es el mínimo de sus completaciones', () => {
    for (const combo of COMBOS) {
      const ranks = completions(combo).map((c) => RANK[profileOf(c)]);
      expect(RANK[profileOf(combo)]).toBe(Math.min(...ranks));
    }
  });

  it('(c) byDoubt sii alguna completación da un perfil estrictamente mejor', () => {
    for (const combo of COMBOS) {
      const [r, b, s] = combo;
      const result = classifyOptionAsymmetry(facts(r, b, s));
      const better = completions(combo).some((c) => RANK[profileOf(c)] > RANK[result.profile]);
      expect(result.byDoubt).toBe(better);
    }
  });

  it('(d) monotonía: pasar a null o empeorar un hecho nunca mejora el perfil', () => {
    const worsen: ((c: Combo) => Combo | null)[] = [
      ([r, b, s]) => (r === null ? null : [null, b, s]),
      ([r, b, s]) => (b === null ? null : [r, null, s]),
      ([r, b, s]) => (s === null ? null : [r, b, null]),
      ([r, b, s]) => (r === false ? [true, b, s] : null),
      ([r, b, s]) => (b === 'bounded' ? [r, 'unbounded', s] : null),
      ([r, b, s]) => (s === 'open' ? [r, b, 'bounded'] : null),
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

  it('(e) reasons no vacío, sin duplicados, en orden canónico; byDoubt implica algún *_unknown', () => {
    for (const [r, b, s] of COMBOS) {
      const { reasons, byDoubt } = classifyOptionAsymmetry(facts(r, b, s));
      expect(reasons.length).toBeGreaterThan(0);
      expect(new Set(reasons).size).toBe(reasons.length);
      const positions = reasons.map((reason) => CANONICAL.indexOf(reason));
      expect(positions.every((p) => p >= 0)).toBe(true);
      expect([...positions].sort((x, y) => x - y)).toEqual(positions);
      if (byDoubt) expect(reasons.some((reason) => reason.endsWith('_unknown'))).toBe(true);
    }
  });

  it('(f) lMax.magnitude no altera la salida', () => {
    for (const [r, b, s] of COMBOS) {
      const base = classifyOptionAsymmetry(facts(r, b, s));
      for (const magnitude of ['low', 'medium', 'high', null] as const) {
        const varied = facts(r, b, s, { lMax: { text: '', boundedness: b, magnitude } });
        expect(classifyOptionAsymmetry(varied)).toEqual(base);
      }
    }
  });

  it('(g) coherencia con R1: ruinRisk true/null implica cóncava y Ventana', () => {
    for (const [r, b, s] of COMBOS) {
      if (r === false) continue;
      const f = facts(r, b, s);
      expect(classifyOptionAsymmetry(f).profile).toBe('concave');
      expect(classifyOptionReversibility(f).class).toBe('ventana');
    }
  });
});

describe('regla 2: Dilema', () => {
  it('escenario 1: canica convexa y statu quo lineal, sin Avisos', () => {
    const result = classifyAsymmetry(
      hechos([
        facts(false, 'bounded', 'open', { optionId: 1 }),
        facts(false, 'bounded', 'bounded', { optionId: 2, isStatusQuo: true }),
      ]),
    );
    expect(ENGINE_VERSION).toBe('0.6.0');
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
          reasons: ['no_ruin_risk', 'l_max_bounded', 'upside_bounded'],
        },
      ],
      warnings: [],
    });
  });

  it('escenario 2: cóncava firme genera Aviso', () => {
    const result = classifyAsymmetry(
      hechos([facts(true, 'unbounded', 'open', { optionId: 3, ruinDomains: ['finances'] })]),
    );
    expect(result.options).toEqual([
      { optionId: 3, profile: 'concave', byDoubt: false, reasons: ['ruin_risk', 'l_max_unbounded'] },
    ]);
    expect(result.warnings).toEqual([{ code: 'concave_profile', optionId: 3, byDoubt: false }]);
  });

  it('escenario 3: la duda nunca mejora el perfil', () => {
    const result = classifyAsymmetry(
      hechos([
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

  it('un Aviso por cada cóncava en orden de entrada, incluido el statu quo; orden conservado', () => {
    const result = classifyAsymmetry(
      hechos([
        facts(null, 'bounded', 'open', { optionId: 9 }),
        facts(false, 'bounded', 'open', { optionId: 4 }),
        facts(false, 'unbounded', 'bounded', { optionId: 2, isStatusQuo: true }),
        facts(false, 'bounded', 'bounded', { optionId: 5 }),
      ]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 4, 2, 5]);
    expect(result.warnings).toEqual([
      { code: 'concave_profile', optionId: 9, byDoubt: true },
      { code: 'concave_profile', optionId: 2, byDoubt: false },
    ]);
  });

  it('claves exactas y sin números salvo optionId', () => {
    const result = classifyAsymmetry(
      hechos([
        facts(true, 'unbounded', 'open', { optionId: 1 }),
        facts(false, 'bounded', 'open', { optionId: 2 }),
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

describe('regla 2: entrada rechazada', () => {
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

  it('Hechos no confirmados', () => {
    expectError(
      () => classifyAsymmetry(hechos([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('sin Opciones', () => {
    expectError(() => classifyAsymmetry(hechos([])), 'no_options');
  });

  it('hechos no objeto', () => {
    expectError(
      () => classifyAsymmetry(null as unknown as HechosExtraidos),
      'invalid_fact_value',
      'hechos',
    );
  });

  it('optionId duplicado', () => {
    expectError(
      () => classifyAsymmetry(hechos([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('optionId inválido %p', (optionId) => {
    expectError(
      () => classifyOptionAsymmetry(option({ optionId: optionId as number })),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Opción no objeto', () => {
    expectError(
      () => classifyAsymmetry(hechos([null as unknown as OptionFacts])),
      'invalid_fact_value',
      'option',
    );
  });

  const invalidFields: [string, Partial<OptionFacts>, string][] = [
    ['lMax.boundedness', { lMax: { text: '', boundedness: 'small' as Boundedness, magnitude: null } }, 'small'],
    ['upside.shape', { upside: { text: '', shape: 'huge' as UpsideShape } }, 'huge'],
    ['lMax', { lMax: null as unknown as OptionFacts['lMax'] }, 'null'],
    ['upside', { upside: undefined as unknown as OptionFacts['upside'] }, 'undefined'],
    ['ruinRisk', { ruinRisk: 'yes' as unknown as boolean }, 'yes'],
  ];

  it.each(invalidFields)('campo %s inválido: nombra el campo y no el valor', (field, overrides, value) => {
    expectError(() => classifyOptionAsymmetry(option(overrides)), 'invalid_fact_value', field);
    expectError(() => classifyAsymmetry(hechos([option(overrides)])), 'invalid_fact_value', field);
    // El mensaje es exactamente `código: campo`: nunca contiene el valor inválido.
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

  it('no valida campos que no usa (reversibility, reversalCost, ruinDomains, magnitude)', () => {
    const odd = option({
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      reversalCost: 'huge' as unknown as OptionFacts['reversalCost'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
      lMax: { text: '', boundedness: 'bounded', magnitude: 'giant' as unknown as null },
    });
    expect(classifyOptionAsymmetry(odd).profile).toBe('convex');
  });
});

describe('regla 2: determinismo, independencia y no regresión de R1', () => {
  const input = (): HechosExtraidos =>
    hechos([
      facts(false, 'bounded', 'open', { optionId: 1 }),
      facts(null, null, null, { optionId: 2, isStatusQuo: true }),
      facts(true, 'bounded', 'bounded', { optionId: 3, ruinDomains: ['health'] }),
    ]);

  it('misma entrada congelada -> misma salida, sin mutar la entrada', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyAsymmetry(frozen);
    const second = classifyAsymmetry(frozen);
    expect(second).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('variar campos que R2 no usa no cambia su salida', () => {
    const base = classifyAsymmetry(input());
    const varied = hechos(
      input().options.map((o) => ({
        ...o,
        reversibility: 'no' as const,
        reversalCost: 'high' as const,
        ruinDomains: ['legal', 'reputation'] as const,
        lMax: { ...o.lMax, text: 'texto libre', magnitude: 'high' as const },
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

  it('R1 no cambia salvo engineVersion y no valida campos de R2', () => {
    const r1 = classifyReversibility(
      hechos([
        option({
          optionId: 1,
          lMax: { text: '', boundedness: 'small' as Boundedness, magnitude: null },
          upside: undefined as unknown as OptionFacts['upside'],
        }),
      ]),
    );
    expect(r1).toEqual({
      engineVersion: '0.6.0',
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
});
