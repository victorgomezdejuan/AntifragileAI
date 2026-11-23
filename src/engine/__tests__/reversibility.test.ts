// Regla 1 (Reversibilidad): tabla literal de 48 combinaciones, Dilema, negativos, determinismo y
// propiedades. Los esperados de la tabla están escritos a mano, no derivados de la implementación.
import {
  classifyOptionReversibility,
  classifyReversibility,
  ENGINE_VERSION,
  EngineInputError,
  type EngineInputErrorCode,
  type HechosExtraidos,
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
    upside: { text: '', shape: null },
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

type Row = [
  Reversibility | null,
  boolean | null,
  Level | null,
  ReversibilityClass,
  ReversibilityReason[],
  boolean,
];

// [reversibility, ruinRisk, reversalCost, clase, reasons, byDoubt]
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
  // reversibility = no (el coste de reversión no aplica)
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
  // reversibility = null (desconocida)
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

describe('regla 1: tabla de decisión por Opción', () => {
  it('la tabla cubre exactamente las 48 combinaciones, sin repetir', () => {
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

  it('caso de duda de la regla 1: parcial sin dato de coste -> Ventana por duda', () => {
    expect(classify('partial', false, null)).toEqual({
      optionId: 1,
      class: 'ventana',
      byDoubt: true,
      reasons: ['reversal_cost_unknown'],
    });
  });
});

describe('regla 1: propiedades sobre las 48 combinaciones', () => {
  const VENTANA_ORDER: ReversibilityReason[] = [
    'irreversible',
    'reversibility_unknown',
    'ruin_risk',
    'ruin_risk_unknown',
    'reversal_cost_high',
    'reversal_cost_unknown',
  ];
  const FIRM: ReversibilityReason[] = ['irreversible', 'ruin_risk', 'reversal_cost_high'];

  it('canica sii reversibilidad yes/partial, ruinRisk false y coste low/medium', () => {
    combinations().forEach(([r, ruin, c]) => {
      const expected =
        (r === 'yes' || r === 'partial') && ruin === false && (c === 'low' || c === 'medium');
      expect(classify(r, ruin, c).class === 'canica').toBe(expected);
    });
  });

  it('reasons nunca vacío, sin duplicados y en orden canónico; byDoubt implica ventana', () => {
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

  it('monotonía: empeorar un hecho (o volverlo desconocido) nunca convierte Ventana en Canica', () => {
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

describe('regla 1: clasificación del Dilema', () => {
  it('escenario 1: Canica rápida', () => {
    const result = classifyReversibility(
      hechos([option({ optionId: 1 }), option({ optionId: 2, isStatusQuo: true })]),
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

  it('escenario 2: Ventana firme; el statu quo sigue siendo Canica', () => {
    const result = classifyReversibility(
      hechos([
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

  it('escenario 3: duda -> Ventana; si es la única Ventana, el Dilema es por duda', () => {
    const result = classifyReversibility(
      hechos([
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

  it('una Ventana firme junto a una por duda hace el Dilema Ventana no por duda', () => {
    const result = classifyReversibility(
      hechos([
        option({ optionId: 1, reversalCost: null }),
        option({ optionId: 2, reversalCost: 'high' }),
      ]),
    );
    expect(result.class).toBe('ventana');
    expect(result.byDoubt).toBe(false);
  });

  it('un statu quo Ventana hace Ventana al Dilema (no actuar también puede ser irreversible)', () => {
    const result = classifyReversibility(
      hechos([
        option({ optionId: 1 }),
        option({ optionId: 2, isStatusQuo: true, reversibility: 'no' }),
      ]),
    );
    expect(result.class).toBe('ventana');
    expect(result.byDoubt).toBe(false);
  });

  it('conserva el orden de las Opciones de la entrada', () => {
    const result = classifyReversibility(
      hechos([option({ optionId: 9 }), option({ optionId: 3 }), option({ optionId: 5 })]),
    );
    expect(result.options.map((o) => o.optionId)).toEqual([9, 3, 5]);
  });

  it('la salida solo contiene códigos y la versión (sin prosa ni números salvo ids)', () => {
    const result = classifyReversibility(hechos([option({ optionId: 1, ruinRisk: null })]));
    expect(Object.keys(result).sort()).toEqual(['byDoubt', 'class', 'engineVersion', 'options']);
    expect(Object.keys(result.options[0]).sort()).toEqual(['byDoubt', 'class', 'optionId', 'reasons']);
  });
});

describe('regla 1: entrada rechazada', () => {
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

  it('Hechos no confirmados -> facts_not_confirmed (aunque serían Canica)', () => {
    expectEngineError(
      () => classifyReversibility(hechos([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('sin Opciones -> no_options', () => {
    expectEngineError(() => classifyReversibility(hechos([])), 'no_options');
  });

  it('optionId duplicado -> duplicate_option', () => {
    expectEngineError(
      () => classifyReversibility(hechos([option({ optionId: 4 }), option({ optionId: 4 })])),
      'duplicate_option',
    );
  });

  it.each<[string, Partial<Record<keyof OptionFacts, unknown>>]>([
    ['reversibility maybe', { reversibility: 'maybe' }],
    ['reversibility undefined', { reversibility: undefined }],
    ['reversalCost extreme', { reversalCost: 'extreme' }],
    ['ruinRisk como texto', { ruinRisk: 'yes' }],
    ['ruinDomains con valor inválido', { ruinDomains: ['finances', 'love'] }],
    ['ruinDomains no array', { ruinDomains: 'finances' }],
    ['optionId 0', { optionId: 0 }],
    ['optionId 1.5', { optionId: 1.5 }],
    ['optionId negativo', { optionId: -2 }],
    ['optionId texto', { optionId: '1' }],
  ])('%s -> invalid_fact_value', (_label, overrides) => {
    const bad = { ...option(), ...overrides } as unknown as OptionFacts;
    expectEngineError(() => classifyOptionReversibility(bad), 'invalid_fact_value');
    expectEngineError(() => classifyReversibility(hechos([bad])), 'invalid_fact_value');
  });

  it('una Opción inválida invalida todo el Dilema aunque el resto sea Canica', () => {
    const bad = option({ optionId: 2, reversibility: 'maybe' as unknown as Reversibility });
    expectEngineError(
      () => classifyReversibility(hechos([option({ optionId: 1 }), bad])),
      'invalid_fact_value',
    );
  });

  it('el mensaje del error no incluye contenido del usuario', () => {
    const bad = option({
      lMax: { text: 'SECRETO', boundedness: null, magnitude: null },
      reversalCost: 'SECRETO' as unknown as Level,
    });
    expect(() => classifyOptionReversibility(bad)).toThrow(
      new EngineInputError('invalid_fact_value', 'reversalCost'),
    );
    try {
      classifyOptionReversibility(bad);
    } catch (error) {
      expect((error as Error).message).toBe('invalid_fact_value: reversalCost');
      expect((error as Error).message).not.toContain('SECRETO');
    }
  });
});

describe('regla 1: determinismo y aislamiento', () => {
  it('escenario 5: misma entrada congelada -> misma salida, sin mutar la entrada', () => {
    const input = deepFreeze(
      hechos([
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

  it('cambiar campos de R2–R6, textos o ruinDomains no altera la salida', () => {
    combinations().forEach(([r, ruin, c]) => {
      const base = option({ reversibility: r, ruinRisk: ruin, reversalCost: c });
      const varied = option({
        reversibility: r,
        ruinRisk: ruin,
        reversalCost: c,
        isStatusQuo: true,
        ruinDomains: ['health', 'legal', 'reputation'],
        lMax: { text: 'perder 12 meses de ahorro', boundedness: 'unbounded', magnitude: 'high' },
        upside: { text: 'aprender', shape: 'open' },
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
        addsComplexity: true,
        subtractiveAlternativeExists: false,
      });
      expect(classifyOptionReversibility(varied)).toEqual(classifyOptionReversibility(base));
      expect(
        classifyReversibility(hechos([varied], { candidateAssumptions: ['a', 'b'] })),
      ).toEqual(classifyReversibility(hechos([base])));
    });
  });
});
