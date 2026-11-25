// Regla 4 (Via Negativa): tabla literal de 9 combinaciones, propiedades, Dilema, negativos,
// determinismo e independencia. Los esperados de la tabla están escritos a mano, no derivados de
// la implementación.
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyOptionViaNegativa,
  classifyReversibility,
  classifyViaNegativa,
  ENGINE_VERSION,
  EngineInputError,
  type EngineInputErrorCode,
  type HechosExtraidos,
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
    upside: { text: '', shape: 'bounded' },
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

/** Firme según la letra de la regla: añade complejidad y existe alternativa por sustracción. */
function isFirmCombo([a, s]: Combo): boolean {
  return a === true && s === true;
}

/** Todas las formas de completar los `null` de una combinación con valores conocidos. */
function completions([a, s]: Combo): Combo[] {
  const as: boolean[] = a === null ? [true, false] : [a];
  const ss: boolean[] = s === null ? [true, false] : [s];
  return as.flatMap((av) => ss.map((sv): Combo => [av, sv]));
}

describe('regla 4: tabla de decisión literal', () => {
  it('cubre las 9 combinaciones sin repetir', () => {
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

  it('recuento: 4 con Señal (1 firme + 3 por duda) y 5 sin Señal', () => {
    expect(TABLE.filter((row) => row[2])).toHaveLength(4);
    expect(TABLE.filter((row) => row[2] && !row[3])).toHaveLength(1);
    expect(TABLE.filter((row) => row[2] && row[3])).toHaveLength(3);
    expect(TABLE.filter((row) => !row[2])).toHaveLength(5);
  });
});

describe('regla 4: propiedades sobre las 9 combinaciones', () => {
  it('(a) firme (signal y no byDoubt) sii true / true', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt } = classify(combo);
      expect(signal && !byDoubt).toBe(isFirmCombo(combo));
    }
  });

  it('(b) signal sii alguna completación sin null es firme', () => {
    for (const combo of COMBOS) {
      expect(classify(combo).signal).toBe(completions(combo).some(isFirmCombo));
    }
  });

  it('(c) byDoubt sii signal y no firme; byDoubt implica signal', () => {
    for (const combo of COMBOS) {
      const { signal, byDoubt } = classify(combo);
      expect(byDoubt).toBe(signal && !isFirmCombo(combo));
      if (byDoubt) expect(signal).toBe(true);
    }
  });

  it('(d) monotonía: cambiar un hecho conocido por null nunca quita la Señal', () => {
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

  it('(e) reasons no vacío, sin duplicados, orden canónico; contenido según haya Señal', () => {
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

  it('(f) isStatusQuo, campos de R1-R3, R5-R6 y textos no alteran la salida', () => {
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
            lMax: { text: 'texto libre', boundedness: 'unbounded', magnitude: 'high' },
            upside: { text: 'otro texto', shape: 'open' },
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

describe('regla 4: Dilema', () => {
  it('escenario 1: Señal firme (ejemplo 2 del dominio) y statu quo sin Señal', () => {
    const result = classifyViaNegativa(
      hechos([
        facts(false, null, { optionId: 1, isStatusQuo: true }),
        facts(true, true, { optionId: 2 }),
      ]),
    );
    expect(ENGINE_VERSION).toBe('0.6.0');
    expect(result).toEqual({
      engineVersion: '0.6.0',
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

  it('escenario 2: negativos sin Señal', () => {
    const result = classifyViaNegativa(
      hechos([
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

  it('escenario 3: la duda nunca descarta la Señal', () => {
    const result = classifyViaNegativa(
      hechos([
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

  it('el statu quo recibe Señal si sus propios hechos la disparan (sin caso especial)', () => {
    const result = classifyViaNegativa(
      hechos([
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

  it('la presencia de un statu quo no crea alternativa sustractiva para otra Opción', () => {
    const result = classifyViaNegativa(
      hechos([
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

  it('una Señal por Opción con signal en orden de entrada; orden conservado', () => {
    const result = classifyViaNegativa(
      hechos([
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

  it('reordenar las Opciones solo reordena la salida (sin dependencia entre Opciones)', () => {
    const list = [
      facts(true, true, { optionId: 1 }),
      facts(null, false, { optionId: 2, isStatusQuo: true }),
      facts(null, null, { optionId: 3 }),
    ];
    const forward = classifyViaNegativa(hechos(list));
    const backward = classifyViaNegativa(hechos([...list].reverse()));
    expect(backward.options).toEqual([...forward.options].reverse());
    expect(backward.signals).toEqual([...forward.signals].reverse());
  });

  it('claves exactas y sin números ni % salvo optionId y engineVersion', () => {
    const result = classifyViaNegativa(
      hechos([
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

describe('regla 4: entrada rechazada', () => {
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
      () => classifyViaNegativa(hechos([option()], { confirmedByUser: false })),
      'facts_not_confirmed',
    );
  });

  it('sin Opciones', () => {
    expectError(() => classifyViaNegativa(hechos([])), 'no_options');
  });

  it('hechos no objeto', () => {
    expectError(
      () => classifyViaNegativa(null as unknown as HechosExtraidos),
      'invalid_fact_value',
      'hechos',
    );
  });

  it('optionId duplicado', () => {
    expectError(
      () => classifyViaNegativa(hechos([option({ optionId: 2 }), option({ optionId: 2 })])),
      'duplicate_option',
      'optionId',
    );
  });

  it.each([0, 1.5, -2, '1'])('optionId inválido %p', (optionId) => {
    expectError(
      () => classifyOptionViaNegativa(option({ optionId: optionId as number })),
      'invalid_fact_value',
      'optionId',
    );
  });

  it('Opción no objeto', () => {
    expectError(
      () => classifyViaNegativa(hechos([null as unknown as OptionFacts])),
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

  it.each(invalidFields)('campo %s inválido (%#): nombra el campo y no el valor', (field, overrides, value) => {
    expectError(() => classifyOptionViaNegativa(option(overrides)), 'invalid_fact_value', field);
    expectError(() => classifyViaNegativa(hechos([option(overrides)])), 'invalid_fact_value', field);
    let message = '';
    try {
      classifyOptionViaNegativa(option(overrides));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.replace(field, '')).not.toContain(value);
  });

  it('valida addsComplexity antes que subtractiveAlternativeExists', () => {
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

  it('no valida campos que no usa (lMax, upside, ruinRisk, reversibility, reversalCost, ruinDomains)', () => {
    const odd = option({
      addsComplexity: true,
      subtractiveAlternativeExists: true,
      lMax: null as unknown as OptionFacts['lMax'],
      upside: { text: '', shape: 'huge' as unknown as OptionFacts['upside']['shape'] },
      ruinRisk: 'yes' as unknown as boolean,
      reversibility: 'maybe' as unknown as OptionFacts['reversibility'],
      reversalCost: 'huge' as unknown as OptionFacts['reversalCost'],
      ruinDomains: 'all' as unknown as OptionFacts['ruinDomains'],
    });
    expect(classifyOptionViaNegativa(odd).signal).toBe(true);
  });
});

describe('regla 4: determinismo, independencia y no regresión de R1-R3', () => {
  const input = (): HechosExtraidos =>
    hechos([
      facts(true, true, { optionId: 1 }),
      facts(null, null, { optionId: 2, isStatusQuo: true }),
      facts(false, true, { optionId: 3, ruinDomains: ['health'] }),
    ]);

  it('misma entrada congelada -> misma salida, sin mutar la entrada', () => {
    const frozen = deepFreeze(input());
    const snapshot = JSON.stringify(frozen);
    const first = classifyViaNegativa(frozen);
    const second = classifyViaNegativa(frozen);
    expect(second).toEqual(first);
    expect(JSON.stringify(frozen)).toBe(snapshot);
  });

  it('variar campos que R4 no usa no cambia su salida', () => {
    const base = classifyViaNegativa(input());
    const varied = hechos(
      input().options.map((o) => ({
        ...o,
        isStatusQuo: !o.isStatusQuo,
        ruinRisk: null,
        reversibility: 'no' as const,
        reversalCost: 'high' as const,
        ruinDomains: ['legal', 'reputation'] as const,
        lMax: { text: 'texto libre', boundedness: null, magnitude: 'low' as const },
        upside: { text: 'otro texto', shape: 'open' as const },
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
      })),
      { candidateAssumptions: ['supuesto'] },
    );
    expect(classifyViaNegativa(varied)).toEqual(base);
  });

  it('R1-R3 no validan los campos de R4 y no cambian salvo engineVersion', () => {
    const odd = option({
      optionId: 1,
      addsComplexity: 'yes' as unknown as boolean,
      subtractiveAlternativeExists: 'no' as unknown as boolean,
    });
    const clean = option({ optionId: 1 });
    const r1 = classifyReversibility(hechos([odd]));
    const r2 = classifyAsymmetry(hechos([odd]));
    const r3 = classifyBarbell(hechos([odd]));
    expect(r1.engineVersion).toBe('0.6.0');
    expect(r2.engineVersion).toBe('0.6.0');
    expect(r3.engineVersion).toBe('0.6.0');
    expect(r1).toEqual(classifyReversibility(hechos([clean])));
    expect(r2).toEqual(classifyAsymmetry(hechos([clean])));
    expect(r3).toEqual(classifyBarbell(hechos([clean])));
    expect(r3.signals).toEqual([{ code: 'barbell', optionId: 1, byDoubt: false }]);
  });
});
