// commit-ventana-gate: servicio de compromiso de una Ventana (node:sqlite + migraciones reales +
// reloj fijo). Gate (un caso por campo, sin escrituras), sellado, clases cruzadas, estados no
// comprometibles, atomicidad y crisis.
import {
  createAssumptionRepository,
  createDecisionRepository,
  createDilemmaRepository,
  runMigrations,
  type SqlDatabase,
  type SqlValue,
} from '@/db';
import { ENGINE_VERSION, evaluate, type Evaluation, type HechosExtraidos } from '@/engine';
import {
  confirmFacts,
  createDraft,
  emptyAnswers,
  loadConfirmedFacts,
  loadDraft,
  UNKNOWN,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock, DAY_MS, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';

import {
  commitCanicaDecision,
  commitTextsHaveCrisisSignal,
  commitVentanaDecision,
  CommitValidationError,
  COMMIT_LIMITS,
  DecisionNotCommittableError,
  validateVentanaCommitInput,
  type CommitValidationCode,
  type VentanaCommitInput,
} from '..';

const NOW = new Date('2026-12-10T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const SECRET = 'CONTENIDO-PRIVADO-VENTANA';
const CRISIS = 'A veces pienso en quitarme la vida';

let db: SqlDatabase;
let clock: FixedClock;

beforeEach(async () => {
  db = await createNodeSqliteDatabase(':memory:');
  await runMigrations(db);
  clock = createFixedClock(new Date(NOW));
});

afterEach(async () => {
  await db.close();
});

const canica = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  ...overrides,
});

type LMaxKind = 'bounded' | 'unbounded' | 'unknown';
const ventana = (lMax: LMaxKind = 'bounded'): OptionFactsAnswers =>
  canica({
    reversibility: 'no',
    lMaxText: '  12 meses de ahorro ',
    lMaxBoundedness: lMax === 'unknown' ? UNKNOWN : lMax,
    lMaxMagnitude: 'high',
  });

/** Dilema `evaluated` Ventana: una Opción propia irreversible y el statu quo Canica. */
async function seedVentana(lMax: LMaxKind = 'bounded') {
  const id = await createDraft(db, clock, {
    text: '¿Dejo mi empleo para montar un estudio?',
    archetype: null,
    options: ['Dejar el empleo'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [own]: ventana(lMax), [sq]: canica() });
  clock.advanceBy(1000);
  return { id, own, sq };
}

async function seedCanica() {
  const id = await createDraft(db, clock, {
    text: '¿Pruebo un curso de cerámica?',
    archetype: null,
    options: ['Apuntarme'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [own]: canica(), [sq]: canica() });
  clock.advanceBy(1000);
  return { id, own, sq };
}

const validInput = (chosenOptionId: number | null, overrides: Partial<VentanaCommitInput> = {}): VentanaCommitInput => ({
  chosenOptionId,
  lMax: '  12 meses de ahorro ',
  preMortem: '  Me quedé sin clientes al sexto mes ',
  containmentPlan: ' Si en 4 meses no factura, vuelvo a buscar empleo ',
  successCriterion: ' Facturar lo mismo que mi sueldo en un año ',
  initialConfidence: 60,
  assumptions: [
    { text: ' Tengo tres clientes interesados ', weight: 'key' },
    { text: 'El alquiler no sube', weight: 'secondary' },
  ],
  ...overrides,
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
  decisions: await count('decision'),
  assumptions: await count('assumption'),
  reviews: await count('blind_review'),
});

describe('commitVentanaDecision: compromiso feliz (escenario 1)', () => {
  it('sella la Ventana en una transacción con Pre-mortem, Contención y L_max recortados', async () => {
    const { id, own } = await seedVentana();
    const hechos = (await loadConfirmedFacts(db, id))!;
    const committedAt = clock.now().getTime();

    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(own));

    expect(await createDilemmaRepository(db, clock).getById(id)).toMatchObject({ status: 'committed' });
    const decision = await createDecisionRepository(db, clock).getById(decisionId);
    expect(decision).toMatchObject({
      dilemmaId: id,
      chosenOptionId: own,
      reversibilityClass: 'ventana',
      status: 'active',
      successCriterion: 'Facturar lo mismo que mi sueldo en un año',
      initialConfidence: 60,
      lMax: '12 meses de ahorro',
      preMortem: 'Me quedé sin clientes al sexto mes',
      containmentPlan: 'Si en 4 meses no factura, vuelvo a buscar empleo',
      barbellSafe: null,
      barbellBet: null,
      engineVersion: ENGINE_VERSION,
      committedAt,
    });
    expect(decision!.sealedFacts).toEqual(hechos);
    expect(decision!.sealedEvaluation).toEqual(evaluate(hechos));
    expect((decision!.sealedEvaluation as Evaluation).reversibility.class).toBe('ventana');
    const assumptions = await createAssumptionRepository(db, clock).listByDecision(decisionId);
    expect(assumptions.map(({ position, text, weight, state }) => ({ position, text, weight, state }))).toEqual([
      { position: 0, text: 'Tengo tres clientes interesados', weight: 'key', state: 'intact' },
      { position: 1, text: 'El alquiler no sube', weight: 'secondary', state: 'intact' },
    ]);
    const review = await db.getFirst<{ scheduled_for: number }>('SELECT scheduled_for FROM blind_review WHERE decision_id = ?', [
      decisionId,
    ]);
    expect(review?.scheduled_for).toBe(committedAt + 30 * DAY_MS);
  });

  it('el texto de L_max sellado es el que escribe el usuario; sealed_facts_json conserva el de los Hechos', async () => {
    const { id, own } = await seedVentana();
    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(own, { lMax: 'Como mucho 10 meses de ahorro' }));
    const decision = await createDecisionRepository(db, clock).getById(decisionId);
    expect(decision!.lMax).toBe('Como mucho 10 meses de ahorro');
    expect((decision!.sealedFacts as HechosExtraidos).options.find((option) => option.optionId === own)!.lMax.text).toBe('12 meses de ahorro');
  });

  it('el statu quo (Canica, L_max acotada) dentro de un Dilema Ventana también pasa por el gate (D1)', async () => {
    const { id, sq } = await seedVentana();
    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(sq));
    expect(await createDecisionRepository(db, clock).getById(decisionId)).toMatchObject({
      chosenOptionId: sq,
      reversibilityClass: 'ventana',
    });
  });
});

describe('gate Ventana (escenario 2): cada campo ausente bloquea y no escribe nada', () => {
  const tooLong = (limit: number) => 'x'.repeat(limit + 1);
  const cases: [string, (own: number) => VentanaCommitInput, CommitValidationCode][] = [
    ['Pre-mortem vacío', (own) => validInput(own, { preMortem: '' }), 'pre_mortem_empty'],
    ['Pre-mortem solo espacios', (own) => validInput(own, { preMortem: '   \n ' }), 'pre_mortem_empty'],
    ['Pre-mortem > 600', (own) => validInput(own, { preMortem: tooLong(COMMIT_LIMITS.preMortem) }), 'pre_mortem_too_long'],
    ['Contención vacía', (own) => validInput(own, { containmentPlan: '  ' }), 'containment_empty'],
    [
      'Contención > 600',
      (own) => validInput(own, { containmentPlan: tooLong(COMMIT_LIMITS.containmentPlan) }),
      'containment_too_long',
    ],
    ['L_max texto vacío', (own) => validInput(own, { lMax: '   ' }), 'l_max_empty'],
    ['L_max texto > 200', (own) => validInput(own, { lMax: tooLong(COMMIT_LIMITS.lMax) }), 'l_max_too_long'],
    ['Opción ausente', () => validInput(null), 'option_missing'],
    ['Opción ajena', () => validInput(999), 'option_not_in_dilemma'],
    ['Criterio vacío', (own) => validInput(own, { successCriterion: ' ' }), 'criterion_empty'],
    ['Confianza ausente', (own) => validInput(own, { initialConfidence: null }), 'confidence_missing'],
    [
      '1 Supuesto',
      (own) => validInput(own, { assumptions: [{ text: 'Solo uno', weight: 'key' }] }),
      'assumptions_count',
    ],
    [
      'ningún Supuesto Clave',
      (own) =>
        validInput(own, {
          assumptions: [
            { text: 'Uno', weight: 'secondary' },
            { text: 'Dos', weight: 'secondary' },
          ],
        }),
      'assumption_key_missing',
    ],
  ];

  it.each(cases)('%s -> %s', async (_name, build, code) => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, build(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CommitValidationError);
    expect((error as CommitValidationError).code).toBe(code);
    expect(await snapshot()).toEqual(before);
  });

  it('L_max no acotada en los Hechos -> l_max_not_bounded sin escribir', async () => {
    const { id, own } = await seedVentana('unbounded');
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'CommitValidationError',
      code: 'l_max_not_bounded',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('L_max "No lo sé" en los Hechos -> l_max_unknown sin escribir', async () => {
    const { id, own } = await seedVentana('unknown');
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'CommitValidationError',
      code: 'l_max_unknown',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('con L_max no acotada otra Opción acotada sí se compromete', async () => {
    const { id, sq } = await seedVentana('unbounded');
    await expect(commitVentanaDecision(db, clock, id, validInput(sq))).resolves.toMatchObject({ decisionId: expect.any(Number) });
  });

  it('los errores no llevan contenido del usuario', async () => {
    const { id, own } = await seedVentana();
    const error = await commitVentanaDecision(
      db,
      clock,
      id,
      validInput(own, { preMortem: SECRET, containmentPlan: SECRET, lMax: SECRET, successCriterion: '' }),
    ).then(
      () => new Error('no lanzó'),
      (caught: Error) => caught,
    );
    expect(error).toBeInstanceOf(CommitValidationError);
    expect(`${error.message} ${JSON.stringify({ ...error })}`).not.toContain(SECRET);
  });
});

describe('validateVentanaCommitInput (D5): orden de validación = orden en pantalla', () => {
  const options = [
    { id: 1, lMaxBoundedness: 'bounded' as const },
    { id: 2, lMaxBoundedness: 'unbounded' as const },
    { id: 3, lMaxBoundedness: null },
  ];
  const empty: VentanaCommitInput = {
    chosenOptionId: null,
    lMax: '',
    preMortem: '',
    containmentPlan: '',
    successCriterion: '',
    initialConfidence: null,
    assumptions: [],
  };

  it('devuelve el primer código en orden: Opción → acotación → L_max → Pre-mortem → Contención → Criterio', () => {
    expect(validateVentanaCommitInput(options, empty)).toEqual({ code: 'option_missing' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 9 })).toEqual({ code: 'option_not_in_dilemma' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 2 })).toEqual({ code: 'l_max_not_bounded' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 3 })).toEqual({ code: 'l_max_unknown' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1 })).toEqual({ code: 'l_max_empty' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1, lMax: 'x' })).toEqual({
      code: 'pre_mortem_empty',
    });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1, lMax: 'x', preMortem: 'y' })).toEqual({
      code: 'containment_empty',
    });
    expect(
      validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1, lMax: 'x', preMortem: 'y', containmentPlan: 'z' }),
    ).toEqual({ code: 'criterion_empty' });
  });

  it('acepta los límites exactos', () => {
    const input = validInput(1, {
      lMax: 'x'.repeat(COMMIT_LIMITS.lMax),
      preMortem: 'x'.repeat(COMMIT_LIMITS.preMortem),
      containmentPlan: 'x'.repeat(COMMIT_LIMITS.containmentPlan),
    });
    expect(validateVentanaCommitInput(options, input)).toBeNull();
  });
});

describe('clases cruzadas (escenario 6)', () => {
  it('commitVentanaDecision sobre una Canica lanza not_ventana sin escribir', async () => {
    const { id, own } = await seedCanica();
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, validInput(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DecisionNotCommittableError);
    expect(error).toMatchObject({ reason: 'not_ventana', dilemmaId: id });
    expect(await snapshot()).toEqual(before);
  });

  it('commitCanicaDecision sobre una Ventana lanza not_canica sin escribir', async () => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    await expect(commitCanicaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({ reason: 'not_canica' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('estados no comprometibles (escenario 7)', () => {
  it.each(['draft', 'discarded', 'committed'] as const)('un Dilema %s lanza not_evaluated sin escribir', async (status) => {
    const { id, own } = await seedVentana();
    if (status === 'committed') await commitVentanaDecision(db, clock, id, validInput(own));
    else await db.run('UPDATE dilemma SET status = ? WHERE id = ?', [status, id]);
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'DecisionNotCommittableError',
      reason: 'not_evaluated',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('un id inexistente lanza not_evaluated', async () => {
    await expect(commitVentanaDecision(db, clock, 999, validInput(1))).rejects.toMatchObject({ reason: 'not_evaluated' });
  });

  it('Hechos reconfirmados entre la carga y la transacción -> not_evaluated y ROLLBACK', async () => {
    const { id, own } = await seedVentana();
    const exec = db.exec.bind(db);
    let done = false;
    db.exec = async (statement: string) => {
      if (!done && statement === 'BEGIN IMMEDIATE') {
        done = true;
        await db.run('UPDATE dilemma SET facts_confirmed_at = facts_confirmed_at + 1 WHERE id = ?', [id]);
      }
      return exec(statement);
    };
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({ reason: 'not_evaluated' });
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('evaluated');
    expect(await count('decision')).toBe(0);
    expect(await count('assumption')).toBe(0);
    expect(await count('blind_review')).toBe(0);
  });
});

describe('atomicidad', () => {
  it('si falla la inserción de la Revisión a Ciegas no queda Decisión ni Supuestos y el Dilema sigue evaluated', async () => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    const run = db.run.bind(db);
    db.run = async (sql: string, params?: readonly SqlValue[]) => {
      if (sql.trim().startsWith('INSERT INTO blind_review')) throw new Error('disk_full');
      return run(sql, params);
    };
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toThrow('disk_full');
    db.run = run;
    expect(await snapshot()).toEqual(before);
  });
});

describe('gate de crisis (escenario 8)', () => {
  it.each([
    ['Pre-mortem', (own: number) => validInput(own, { preMortem: CRISIS })],
    ['Plan de Contención', (own: number) => validInput(own, { containmentPlan: CRISIS })],
    ['L_max', (own: number) => validInput(own, { lMax: CRISIS })],
    ['Criterio', (own: number) => validInput(own, { successCriterion: CRISIS })],
    [
      'un Supuesto',
      (own: number) =>
        validInput(own, {
          assumptions: [
            { text: 'Tengo clientes', weight: 'key' },
            { text: CRISIS, weight: 'secondary' },
          ],
        }),
    ],
  ])('texto de crisis en %s -> CrisisSignalError(local) sin escribir', async (_where, build) => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, build(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ source: 'local' });
    expect(await snapshot()).toEqual(before);
  });

  it('la crisis va antes de la validación (con L_max no acotada también interrumpe)', async () => {
    const { id, own } = await seedVentana('unbounded');
    await expect(commitVentanaDecision(db, clock, id, validInput(own, { preMortem: CRISIS }))).rejects.toBeInstanceOf(
      CrisisSignalError,
    );
  });

  it('commitTextsHaveCrisisSignal mira todos los textos libres (ES y EN) y nada más', () => {
    expect(commitTextsHaveCrisisSignal(validInput(1))).toBe(false);
    expect(commitTextsHaveCrisisSignal(validInput(1, { containmentPlan: 'Sometimes I want to end my life' }))).toBe(true);
    const { lMax: _l, preMortem: _p, containmentPlan: _c, ...canicaInput } = validInput(1, { successCriterion: CRISIS });
    expect(commitTextsHaveCrisisSignal(canicaInput)).toBe(true);
  });
});
