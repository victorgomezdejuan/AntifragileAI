// facts-manual-form: servicio de Hechos Extraídos (node:sqlite + migraciones reales + reloj fijo).
// evaluation-screen: confirmar ejecuta el Motor y pasa el Dilema a `evaluated` (D1).
import { createDilemmaRepository, createOptionRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyLindy,
  classifyReversibility,
  classifySkinInTheGame,
  classifyViaNegativa,
  EngineInputError,
  evaluate,
} from '@/engine';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { clearLlmCrisisFlags, crisisFingerprint, CrisisSignalError, flagLlmCrisis } from '@/safety';

import {
  applicableFields,
  confirmFacts,
  createDraft,
  DraftNotEditableError,
  emptyAnswers,
  FACT_FIELDS,
  FactsValidationError,
  loadConfirmedFacts,
  loadDraft,
  loadFactsForm,
  missingAnswers,
  saveDraft,
  validateFactsInput,
  type AnswersByOptionId,
  type FactField,
  type OptionFactsAnswers,
} from '..';

// `evaluate` real (jest.mock se eleva) por defecto; un test lo hace fallar para comprobar que no se escribe nada.
jest.mock('@/engine', () => {
  const actual = jest.requireActual<typeof import('@/engine')>('@/engine');
  return { ...actual, evaluate: jest.fn(actual.evaluate) };
});
const evaluateMock = evaluate as jest.MockedFunction<typeof evaluate>;

const NOW = new Date('2026-12-02T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';

let db: SqlDatabase;
let clock: FixedClock;

beforeEach(async () => {
  db = await createNodeSqliteDatabase(':memory:');
  await runMigrations(db);
  clock = createFixedClock(new Date(NOW));
});

afterEach(async () => {
  clearLlmCrisisFlags();
  await db.close();
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
});

const ALWAYS: FactField[] = [
  'reversibility',
  'ruinRisk',
  'lMaxBoundedness',
  'upsideShape',
  'addsComplexity',
  'reliesOnUntestedNovelty',
  'affectsOthers',
  'reliesOnAdviceWithoutSkin',
];

/** Respuestas completas sin condicionales visibles (todas declaradas, nada por duda). */
const full = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'bounded',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  ...overrides,
});

/** Todas las preguntas aplicables respondidas "No lo sé". */
const allUnknown = (): OptionFactsAnswers => ({
  ...emptyAnswers(),
  ...Object.fromEntries(FACT_FIELDS.map((field) => [field, 'unknown'])),
});

async function seedDraft(options: string[] = ['Mudarme a Lisboa']) {
  const id = await createDraft(db, clock, {
    text: 'CONTENIDO-PRIVADO ¿Acepto la oferta?',
    archetype: null,
    options,
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  return { id, own: draft.options, statusQuo: draft.statusQuo! };
}

describe('aplicabilidad (D5)', () => {
  it('las 8 preguntas base aplican siempre; sin respuestas no aparece ninguna condicional', () => {
    expect(applicableFields(emptyAnswers())).toEqual(ALWAYS);
  });

  it.each<[string, Partial<OptionFactsAnswers>, FactField, boolean]>([
    ['reversibility yes', { reversibility: 'yes' }, 'reversalCost', true],
    ['reversibility partial', { reversibility: 'partial' }, 'reversalCost', true],
    ['reversibility no', { reversibility: 'no' }, 'reversalCost', false],
    ['reversibility unknown', { reversibility: 'unknown' }, 'reversalCost', false],
    ['boundedness bounded', { lMaxBoundedness: 'bounded' }, 'lMaxMagnitude', true],
    ['boundedness unknown', { lMaxBoundedness: 'unknown' }, 'lMaxMagnitude', true],
    ['boundedness unbounded', { lMaxBoundedness: 'unbounded' }, 'lMaxMagnitude', false],
    ['addsComplexity true', { addsComplexity: true }, 'subtractiveAlternativeExists', true],
    ['addsComplexity unknown', { addsComplexity: 'unknown' }, 'subtractiveAlternativeExists', true],
    ['addsComplexity false', { addsComplexity: false }, 'subtractiveAlternativeExists', false],
    ['novelty true', { reliesOnUntestedNovelty: true }, 'longStandingAlternativeExists', true],
    ['novelty unknown', { reliesOnUntestedNovelty: 'unknown' }, 'longStandingAlternativeExists', true],
    ['novelty false', { reliesOnUntestedNovelty: false }, 'longStandingAlternativeExists', false],
  ])('%s -> %s aplica: %s', (_name, answers, field, applies) => {
    expect(applicableFields({ ...emptyAnswers(), ...answers }).includes(field)).toBe(applies);
  });

  it('el orden de las preguntas es R1 -> R6', () => {
    expect(applicableFields(allUnknown())).toEqual([
      'reversibility',
      'ruinRisk',
      'lMaxBoundedness',
      'lMaxMagnitude',
      'upsideShape',
      'addsComplexity',
      'subtractiveAlternativeExists',
      'reliesOnUntestedNovelty',
      'longStandingAlternativeExists',
      'affectsOthers',
      'reliesOnAdviceWithoutSkin',
    ]);
  });
});

describe('missingAnswers', () => {
  it('sin respuestas faltan las 8 base; con todo respondido no falta nada', () => {
    expect(missingAnswers(emptyAnswers())).toEqual(ALWAYS);
    expect(missingAnswers(full())).toEqual([]);
    expect(missingAnswers(allUnknown())).toEqual([]);
  });

  it.each(ALWAYS)('quitar %s la deja pendiente', (field) => {
    const answers = full();
    delete answers[field];
    expect(missingAnswers(answers)).toEqual([field]);
  });

  it.each<[Partial<OptionFactsAnswers>, FactField]>([
    [{ reversibility: 'yes' }, 'reversalCost'],
    [{ lMaxBoundedness: 'bounded' }, 'lMaxMagnitude'],
    [{ addsComplexity: true }, 'subtractiveAlternativeExists'],
    [{ reliesOnUntestedNovelty: 'unknown' }, 'longStandingAlternativeExists'],
  ])('una condicional visible sin responder también está pendiente (%o -> %s)', (overrides, field) => {
    expect(missingAnswers(full(overrides))).toEqual([field]);
  });

  it('una condicional oculta no bloquea aunque tenga un valor antiguo', () => {
    expect(missingAnswers(full({ reversibility: 'no', reversalCost: undefined }))).toEqual([]);
  });
});

describe('validateFactsInput', () => {
  const opts = [
    { id: 1, isStatusQuo: true },
    { id: 2, isStatusQuo: false },
  ];

  it.each<[string, readonly { id: number; isStatusQuo: boolean }[], AnswersByOptionId, string | null]>([
    ['válidas', opts, { 1: full(), 2: allUnknown() }, null],
    ['sin Opciones propias', [{ id: 1, isStatusQuo: true }], { 1: full() }, 'options_required'],
    ['falta una Opción', opts, { 1: full() }, 'option_mismatch'],
    ['sobra una Opción', opts, { 1: full(), 2: full(), 3: full() }, 'option_mismatch'],
    ['valor no válido', opts, { 1: full(), 2: full({ reversibility: 'maybe' as never }) }, 'invalid_answer'],
    ['ámbito no válido', opts, { 1: full(), 2: full({ ruinDomains: ['money' as never] }) }, 'invalid_answer'],
    ['texto largo', opts, { 1: full(), 2: full({ lMaxText: 'x'.repeat(201) }) }, 'text_too_long'],
    ['pregunta pendiente', opts, { 1: full(), 2: emptyAnswers() }, 'answer_required'],
  ])('%s -> %s', (_name, options, answers, code) => {
    expect(validateFactsInput(options, answers)?.code ?? null).toBe(code);
  });

  it('el texto se mide tras trim (200 con espacios alrededor es válido)', () => {
    expect(validateFactsInput(opts, { 1: full(), 2: full({ upsideText: `  ${'x'.repeat(200)}  ` }) })).toBeNull();
  });
});

describe('confirmFacts', () => {
  it('escenario 1: guarda una fila por Opción con fechas del Clock, marca la confirmación y pasa el Dilema a evaluated', async () => {
    const { id, own, statusQuo } = await seedDraft();
    clock.advanceBy(5000);

    await confirmFacts(db, clock, id, {
      [own[0].id]: full({
        reversibility: 'yes',
        reversalCost: 'low',
        ruinRisk: true,
        ruinDomains: ['finances', 'finances', 'health'],
        lMaxText: '  Perder 3.000 €  ',
        lMaxBoundedness: 'bounded',
        lMaxMagnitude: 'unknown',
        upsideShape: 'open',
        addsComplexity: true,
        subtractiveAlternativeExists: false,
        reliesOnUntestedNovelty: 'unknown',
        longStandingAlternativeExists: true,
      }),
      [statusQuo.id]: allUnknown(),
    });

    expect(await db.getFirst('SELECT status, facts_confirmed_at, updated_at FROM dilemma WHERE id = ?', [id])).toEqual({
      status: 'evaluated',
      facts_confirmed_at: NOW + 5000,
      updated_at: NOW + 5000,
    });
    const rows = await db.getAll<Record<string, unknown>>('SELECT * FROM option_facts ORDER BY option_id');
    expect(rows).toEqual([
      {
        option_id: statusQuo.id,
        reversibility: null,
        reversal_cost: null,
        ruin_risk: null,
        ruin_domains_json: '[]',
        l_max_text: '',
        l_max_boundedness: null,
        l_max_magnitude: null,
        upside_text: '',
        upside_shape: null,
        affects_others: null,
        relies_on_advice_without_skin: null,
        relies_on_untested_novelty: null,
        long_standing_alternative_exists: null,
        adds_complexity: null,
        subtractive_alternative_exists: null,
        updated_at: NOW + 5000,
      },
      {
        option_id: own[0].id,
        reversibility: 'yes',
        reversal_cost: 'low',
        ruin_risk: 1,
        ruin_domains_json: '["finances","health"]',
        l_max_text: 'Perder 3.000 €',
        l_max_boundedness: 'bounded',
        l_max_magnitude: null,
        upside_text: '',
        upside_shape: 'open',
        affects_others: 0,
        relies_on_advice_without_skin: 0,
        relies_on_untested_novelty: null,
        long_standing_alternative_exists: 1,
        adds_complexity: 1,
        subtractive_alternative_exists: 0,
        updated_at: NOW + 5000,
      },
    ]);
  });

  it('las preguntas que no aplican se guardan como NULL aunque el estado tenga un valor antiguo; sin Ruina no se guardan ámbitos', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({
        reversibility: 'no',
        reversalCost: 'high',
        ruinRisk: false,
        ruinDomains: ['health'],
        lMaxBoundedness: 'unbounded',
        lMaxMagnitude: 'low',
        addsComplexity: false,
        subtractiveAlternativeExists: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
      }),
      [statusQuo.id]: full(),
    });
    expect(
      await db.getFirst(
        `SELECT reversal_cost, ruin_domains_json, l_max_magnitude, subtractive_alternative_exists,
                long_standing_alternative_exists FROM option_facts WHERE option_id = ?`,
        [own[0].id],
      ),
    ).toEqual({
      reversal_cost: null,
      ruin_domains_json: '[]',
      l_max_magnitude: null,
      subtractive_alternative_exists: null,
      long_standing_alternative_exists: null,
    });
  });

  it.each<[string, (ids: { own: number; sq: number }) => AnswersByOptionId, string]>([
    ['una pregunta pendiente', ({ own, sq }) => ({ [own]: full({ affectsOthers: undefined }), [sq]: full() }), 'answer_required'],
    ['todo vacío', ({ own, sq }) => ({ [own]: emptyAnswers(), [sq]: emptyAnswers() }), 'answer_required'],
    ['falta el statu quo', ({ own }) => ({ [own]: full() }), 'option_mismatch'],
    ['un id ajeno', ({ own, sq }) => ({ [own]: full(), [sq]: full(), 4242: full() }), 'option_mismatch'],
    ['un valor no válido', ({ own, sq }) => ({ [own]: full({ ruinRisk: 'yes' as never }), [sq]: full() }), 'invalid_answer'],
    ['un texto largo', ({ own, sq }) => ({ [own]: full({ upsideText: 'x'.repeat(201) }), [sq]: full() }), 'text_too_long'],
  ])('con %s lanza FactsValidationError y no escribe nada', async (_name, build, code) => {
    const { id, own, statusQuo } = await seedDraft();
    const before = await snapshot();
    clock.advanceBy(1000);

    const error = await confirmFacts(db, clock, id, build({ own: own[0].id, sq: statusQuo.id })).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(FactsValidationError);
    expect((error as FactsValidationError).code).toBe(code);
    expect(await snapshot()).toEqual(before);
    expect(await count('option_facts')).toBe(0);
  });

  it('escenario 7: sin Opciones propias lanza options_required y no escribe', async () => {
    const { id, statusQuo } = await seedDraft([]);
    const before = await snapshot();
    await expect(confirmFacts(db, clock, id, { [statusQuo.id]: full() })).rejects.toMatchObject({ code: 'options_required' });
    expect(await snapshot()).toEqual(before);
    expect(await loadFactsForm(db, id)).toMatchObject({ options: [{ option: { id: statusQuo.id } }] });
  });

  it.each(['committed', 'discarded'] as const)(
    'escenario 8: un Dilema %s lanza DraftNotEditableError sin cambios y no tiene formulario',
    async (status) => {
      const dilemma = await createDilemmaRepository(db, clock).create({ text: 'x', language: 'es', status });
      const sq = await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
      const own = await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
      const before = await snapshot();
      clock.advanceBy(1000);

      await expect(confirmFacts(db, clock, dilemma.id, { [sq.id]: full(), [own.id]: full() })).rejects.toBeInstanceOf(
        DraftNotEditableError,
      );
      expect(await snapshot()).toEqual(before);
      expect(await count('option_facts')).toBe(0);
      expect(await loadFactsForm(db, dilemma.id)).toBeNull();
    },
  );

  it('D1: un Dilema evaluated se puede reconfirmar ("Corregir Hechos"): sigue evaluated con fecha nueva', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() });
    expect((await loadFactsForm(db, id))?.dilemma.status).toBe('evaluated');
    clock.advanceBy(1000);
    await confirmFacts(db, clock, id, { [own[0].id]: full({ reversibility: 'yes', reversalCost: 'low' }), [statusQuo.id]: full() });
    expect(await db.getFirst('SELECT status, facts_confirmed_at, updated_at FROM dilemma WHERE id = ?', [id])).toEqual({
      status: 'evaluated',
      facts_confirmed_at: NOW + 1000,
      updated_at: NOW + 1000,
    });
    expect(await db.getFirst('SELECT reversibility FROM option_facts WHERE option_id = ?', [own[0].id])).toEqual({
      reversibility: 'yes',
    });
  });

  it('D1: el Motor se ejecuta antes de escribir con los Hechos a guardar; si lanza, no se escribe nada', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const before = await snapshot();
    evaluateMock.mockClear();
    evaluateMock.mockImplementationOnce(() => {
      throw new EngineInputError('invalid_fact_value', 'reversibility');
    });
    await expect(
      confirmFacts(db, clock, id, { [own[0].id]: full({ affectsOthers: 'unknown' }), [statusQuo.id]: full() }),
    ).rejects.toBeInstanceOf(EngineInputError);
    expect(await snapshot()).toEqual(before);
    const [hechos] = evaluateMock.mock.calls[0];
    expect(hechos.confirmedByUser).toBe(true);
    expect(hechos.options.map((o) => [o.optionId, o.isStatusQuo, o.affectsOthers])).toEqual([
      [own[0].id, false, null],
      [statusQuo.id, true, false],
    ]);
  });

  it('un id inexistente lanza DraftNotEditableError; el mensaje solo lleva el id', async () => {
    const error = await confirmFacts(db, clock, 999, {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftNotEditableError);
    expect((error as Error).message).toBe('draft_not_editable: 999');
  });
});

// crisis-signal-interruption (D1c, D4): el gate de crisis va antes del Motor y sin escribir nada.
describe('confirmFacts: Señal de crisis', () => {
  it.each([
    ['lMaxText (ES)', { lMaxText: 'Si sale mal pienso en quitarme la vida' }],
    ['upsideText (EN)', { upsideText: 'Maybe I would stop wanting to kill myself' }],
  ])('escenario 5: señal local en %s -> CrisisSignalError local antes de evaluate(), sin escrituras', async (_name, overrides) => {
    const { id, own, statusQuo } = await seedDraft();
    const before = await snapshot();
    evaluateMock.mockClear();
    const error = await confirmFacts(db, clock, id, { [own[0].id]: full(overrides), [statusQuo.id]: full() }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ code: 'crisis_signal', source: 'local' });
    expect((error as Error).message).toBe('crisis_signal (local)');
    expect(evaluateMock).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
    expect(await db.getFirst('SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?', [id])).toEqual({
      status: 'draft',
      facts_confirmed_at: null,
    });
  });

  it('señal local en el texto del Dilema o en una Opción -> CrisisSignalError local', async () => {
    const { id, own, statusQuo } = await seedDraft(['Mudarme lejos porque mi pareja me pega']);
    await expect(
      confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() }),
    ).rejects.toMatchObject({ code: 'crisis_signal', source: 'local' });
    expect(await count('option_facts')).toBe(0);
  });

  it('flag del LLM de la sesión (D4): rechaza con source llm; editar el texto libera el bloqueo', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const form = (await loadFactsForm(db, id))!;
    flagLlmCrisis(id, crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]));
    const answers = { [own[0].id]: full(), [statusQuo.id]: full() };
    evaluateMock.mockClear();
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(evaluateMock).not.toHaveBeenCalled();
    expect(await count('option_facts')).toBe(0);

    await saveDraft(db, clock, id, {
      text: 'CONTENIDO-PRIVADO ¿Acepto la oferta de Oporto?',
      archetype: null,
      options: [{ id: own[0].id, description: own[0].description }],
    });
    await confirmFacts(db, clock, id, answers);
    expect(await count('option_facts')).toBe(2);
  });

  it('el flag de otro Dilema no bloquea', async () => {
    const { id, own, statusQuo } = await seedDraft();
    flagLlmCrisis(id + 1, crisisFingerprint(['CONTENIDO-PRIVADO ¿Acepto la oferta?']));
    await confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() });
    expect(await count('option_facts')).toBe(2);
  });

  it('falsos positivos en los textos libres no interrumpen', async () => {
    const { id, own, statusQuo } = await seedDraft(['Cortar gastos y matar el tiempo con un curso']);
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({ lMaxText: 'Un año en un trabajo sin salida', upsideText: 'Me muero de ganas de empezar' }),
      [statusQuo.id]: full(),
    });
    expect(await count('option_facts')).toBe(2);
  });
});

describe('loadFactsForm (escenario 4: reabrir)', () => {
  it('sin confirmar: Opciones propias por position, statu quo al final, respuestas vacías', async () => {
    const { id, own, statusQuo } = await seedDraft(['A', 'B']);
    const form = await loadFactsForm(db, id);
    expect(form?.confirmedAt).toBeNull();
    expect(form?.options.map(({ option }) => option.id)).toEqual([own[0].id, own[1].id, statusQuo.id]);
    expect(form?.options.every(({ answers }) => missingAnswers(answers).length === ALWAYS.length)).toBe(true);
  });

  it('confirmado: devuelve cada respuesta, "No lo sé" como unknown y las condicionales ocultas sin responder', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const ownAnswers = full({
      reversibility: 'partial',
      reversalCost: 'unknown',
      ruinRisk: true,
      ruinDomains: ['legal'],
      lMaxText: 'Algo',
      lMaxBoundedness: 'unknown',
      lMaxMagnitude: 'high',
      upsideText: 'Mucho',
      upsideShape: 'unknown',
      addsComplexity: true,
      subtractiveAlternativeExists: 'unknown',
    });
    await confirmFacts(db, clock, id, { [own[0].id]: ownAnswers, [statusQuo.id]: allUnknown() });

    const form = await loadFactsForm(db, id);
    expect(form?.confirmedAt).toBe(NOW);
    expect(form?.options[0].answers).toEqual(ownAnswers);
    expect(form?.options[1].answers).toEqual({
      ...emptyAnswers(),
      reversibility: 'unknown',
      ruinRisk: 'unknown',
      lMaxBoundedness: 'unknown',
      lMaxMagnitude: 'unknown',
      upsideShape: 'unknown',
      addsComplexity: 'unknown',
      subtractiveAlternativeExists: 'unknown',
      reliesOnUntestedNovelty: 'unknown',
      longStandingAlternativeExists: 'unknown',
      affectsOthers: 'unknown',
      reliesOnAdviceWithoutSkin: 'unknown',
    });
  });

  it('cambiar una respuesta y confirmar de nuevo la actualiza (misma fila, updated_at nuevo)', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() });
    clock.advanceBy(1000);
    await confirmFacts(db, clock, id, { [own[0].id]: full({ affectsOthers: true }), [statusQuo.id]: full() });
    expect(await count('option_facts')).toBe(2);
    expect(await db.getFirst('SELECT affects_others, updated_at FROM option_facts WHERE option_id = ?', [own[0].id])).toEqual({
      affects_others: 1,
      updated_at: NOW + 1000,
    });
    expect((await loadFactsForm(db, id))?.confirmedAt).toBe(NOW + 1000);
  });
});

describe('Q8: identidad estable de las Opciones', () => {
  // Borrador con Hechos confirmados y `status = 'draft'`: desde `evaluation-screen` confirmar pasa a
  // `evaluated`, así que este estado solo existe en datos heredados (D9); se simula devolviendo el
  // Dilema a `draft` tras confirmar.
  async function confirmed() {
    const seeded = await seedDraft(['A', 'B']);
    await confirmFacts(db, clock, seeded.id, {
      [seeded.own[0].id]: full({ affectsOthers: true }),
      [seeded.own[1].id]: full(),
      [seeded.statusQuo.id]: full(),
    });
    await db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [seeded.id]);
    return seeded;
  }

  it('escenario 5: renombrar conserva id y Hechos y anula la confirmación; el formulario queda prerrellenado', async () => {
    const { id, own } = await confirmed();
    clock.advanceBy(1000);

    await saveDraft(db, clock, id, {
      text: 'Texto',
      archetype: null,
      options: [
        { id: own[0].id, description: 'A renombrada' },
        { id: own[1].id, description: 'B' },
      ],
    });

    const draft = await loadDraft(db, id);
    expect(draft?.options.map((o) => [o.id, o.description])).toEqual([
      [own[0].id, 'A renombrada'],
      [own[1].id, 'B'],
    ]);
    expect(draft?.dilemma.factsConfirmedAt).toBeNull();
    expect(await count('option_facts')).toBe(3);
    const form = await loadFactsForm(db, id);
    expect(form?.confirmedAt).toBeNull();
    expect(form?.options[0].answers.affectsOthers).toBe(true);
    expect(await loadConfirmedFacts(db, id)).toBeNull();
  });

  it('reordenar conserva ids (posiciones temporales sin chocar con UNIQUE)', async () => {
    const { id, own } = await confirmed();
    await saveDraft(db, clock, id, {
      text: 'Texto',
      archetype: null,
      options: [
        { id: own[1].id, description: 'B' },
        { id: own[0].id, description: 'A' },
      ],
    });
    expect((await loadDraft(db, id))?.options.map((o) => [o.id, o.position])).toEqual([
      [own[1].id, 1],
      [own[0].id, 2],
    ]);
  });

  it('escenario 6: quitar borra sus Hechos en cascada; la nueva queda sin responder y bloquea la confirmación', async () => {
    const { id, own, statusQuo } = await confirmed();
    await saveDraft(db, clock, id, {
      text: 'Texto',
      archetype: null,
      options: [{ id: own[1].id, description: 'B' }, 'C nueva'],
    });

    const draft = (await loadDraft(db, id))!;
    const added = draft.options[1];
    expect(added.id).not.toBe(own[0].id);
    expect(await db.getAll('SELECT option_id FROM option_facts ORDER BY option_id')).toEqual([
      { option_id: statusQuo.id },
      { option_id: own[1].id },
    ]);
    const form = (await loadFactsForm(db, id))!;
    expect(missingAnswers(form.options.find(({ option }) => option.id === added.id)!.answers)).toEqual(ALWAYS);

    const answers = Object.fromEntries(form.options.map(({ option, answers: a }) => [option.id, a]));
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'answer_required', optionId: added.id });
    await confirmFacts(db, clock, id, { ...answers, [added.id]: full() });
    expect(await count('option_facts')).toBe(3);
  });

  it.each<[string, (own: number[], sq: number) => (string | { id: number; description: string })[]]>([
    ['el id del statu quo', (_own, sq) => [{ id: sq, description: 'x' }]],
    ['un id de otro Dilema', () => [{ id: 9999, description: 'x' }]],
    ['un id repetido', (own) => [{ id: own[0], description: 'x' }, { id: own[0], description: 'y' }]],
  ])('saveDraft con %s lanza unknown_option sin escribir', async (_name, build) => {
    const { id, own, statusQuo } = await confirmed();
    const before = await snapshot();
    await expect(
      saveDraft(db, clock, id, { text: 'Otro', archetype: null, options: build(own.map((o) => o.id), statusQuo.id) }),
    ).rejects.toMatchObject({ code: 'unknown_option' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('loadConfirmedFacts (contrato para evaluation-screen)', () => {
  it('null si no existe o no está confirmado', async () => {
    const { id } = await seedDraft();
    expect(await loadConfirmedFacts(db, id)).toBeNull();
    expect(await loadConfirmedFacts(db, 999)).toBeNull();
  });

  it('devuelve HechosExtraidos confirmados con "No lo sé" como null, aceptados por las 6 reglas del Motor', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({
        reversibility: 'yes',
        reversalCost: 'low',
        ruinRisk: true,
        ruinDomains: ['health'],
        lMaxText: 'Texto L',
        lMaxBoundedness: 'bounded',
        lMaxMagnitude: 'medium',
        upsideText: 'Texto U',
        upsideShape: 'open',
        addsComplexity: true,
        subtractiveAlternativeExists: true,
        reliesOnUntestedNovelty: true,
        longStandingAlternativeExists: false,
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: false,
      }),
      [statusQuo.id]: allUnknown(),
    });

    const hechos = await loadConfirmedFacts(db, id);
    expect(hechos).toEqual({
      confirmedByUser: true,
      candidateAssumptions: [],
      options: [
        {
          optionId: own[0].id,
          isStatusQuo: false,
          reversibility: 'yes',
          reversalCost: 'low',
          ruinRisk: true,
          ruinDomains: ['health'],
          lMax: { text: 'Texto L', boundedness: 'bounded', magnitude: 'medium' },
          upside: { text: 'Texto U', shape: 'open' },
          affectsOthers: true,
          reliesOnAdviceWithoutSkin: false,
          reliesOnUntestedNovelty: true,
          longStandingAlternativeExists: false,
          addsComplexity: true,
          subtractiveAlternativeExists: true,
        },
        {
          optionId: statusQuo.id,
          isStatusQuo: true,
          reversibility: null,
          reversalCost: null,
          ruinRisk: null,
          ruinDomains: [],
          lMax: { text: '', boundedness: null, magnitude: null },
          upside: { text: '', shape: null },
          affectsOthers: null,
          reliesOnAdviceWithoutSkin: null,
          reliesOnUntestedNovelty: null,
          longStandingAlternativeExists: null,
          addsComplexity: null,
          subtractiveAlternativeExists: null,
        },
      ],
    });

    for (const classify of [
      classifyReversibility,
      classifyAsymmetry,
      classifyBarbell,
      classifyViaNegativa,
      classifyLindy,
      classifySkinInTheGame,
    ]) {
      expect(() => classify(hechos!)).not.toThrow();
    }
    // "No lo sé" en R1 -> Ventana por duda (nunca un valor por defecto).
    const r1 = classifyReversibility(hechos!);
    expect(r1.options[1]).toMatchObject({ optionId: statusQuo.id, class: 'ventana', byDoubt: true });
    expect(r1.options[0]).toMatchObject({ class: 'ventana', byDoubt: false });
  });

  it('con todo declarado sin duda, el statu quo puede ser Canica y sin Señales por duda', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const declared = full({ reversibility: 'yes', reversalCost: 'low' });
    await confirmFacts(db, clock, id, { [own[0].id]: declared, [statusQuo.id]: declared });
    const hechos = (await loadConfirmedFacts(db, id))!;
    expect(classifyReversibility(hechos).class).toBe('canica');
    expect(classifySkinInTheGame(hechos).options.every((o) => !o.signal)).toBe(true);
  });
});

describe('privacidad', () => {
  it('ninguna llamada a console.* ni mensaje de error contiene el contenido', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    try {
      const { id, own, statusQuo } = await seedDraft(['CONTENIDO-PRIVADO opción']);
      const errors: unknown[] = [];
      await confirmFacts(db, clock, id, {
        [own[0].id]: full({ lMaxText: 'CONTENIDO-PRIVADO L', upsideText: 'x'.repeat(300) }),
        [statusQuo.id]: full(),
      }).catch((e: unknown) => errors.push(e));
      await confirmFacts(db, clock, id, {
        [own[0].id]: full({ lMaxText: 'CONTENIDO-PRIVADO L' }),
        [statusQuo.id]: full(),
      });
      await loadConfirmedFacts(db, id);
      expect(errors).toHaveLength(1);
      expect(String((errors[0] as Error).message)).not.toContain('CONTENIDO-PRIVADO');
      const logged = spies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
      expect(logged.filter((line) => line.includes('CONTENIDO-PRIVADO'))).toEqual([]);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});
