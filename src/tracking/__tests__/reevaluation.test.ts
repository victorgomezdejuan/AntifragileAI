/// <reference types="node" />
// stale-reevaluation: elegibilidad (D2), las tres respuestas a la Alerta de Reevaluación (D3–D6) en
// una transacción con la guarda en el `WHERE`, el vínculo "reemplaza a" (D4), el gate de crisis de la
// justificación (D5), los efectos colaterales (D7) y la vista cerrada (D8). Sin red ni consola.
import {
  createReevaluationRepository,
  type AssumptionState,
  type AssumptionWeight,
  type DecisionStatus,
  type SqlDatabase,
} from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';

import { ReevaluationError } from '../errors';
import {
  loadReevaluation,
  maintainDecision,
  REEVALUATION_LIMITS,
  reopenDecision,
  revertDecision,
  type ReevaluationView,
} from '../reevaluation';

let db: SqlDatabase;
let clock: FixedClock;
let repos: ReturnType<typeof repositories>;

beforeEach(async () => {
  ({ db, clock, repos } = await migratedDatabase());
});

afterEach(async () => {
  await db.close();
});

const SENTINELS = {
  criterion: 'CENTINELA-CRITERIO',
  lMax: 'CENTINELA-LMAX',
  preMortem: 'CENTINELA-PREMORTEM',
  containment: 'CENTINELA-CONTENCION',
  safe: 'CENTINELA-SEGURA',
  bet: 'CENTINELA-APUESTA',
  intact: 'CENTINELA-SUPUESTO-INTACTO',
};
const CRISIS_TEXT = 'Sigo porque a veces pienso en quitarme la vida';

type SeedOptions = {
  status?: DecisionStatus;
  assumptions?: [AssumptionWeight, AssumptionState][];
  recorded?: boolean;
  archetype?: string | null;
  language?: 'es' | 'en';
};

/** Decisión Ventana con Razonamiento Sellado centinela, Opciones O1, O2 + statu quo y Revisión. */
async function seed(opts: SeedOptions = {}) {
  const dilemma = await repos.dilemmas.create({
    text: 'Texto T del Dilema',
    archetype: opts.archetype === undefined ? 'career' : opts.archetype,
    language: opts.language ?? 'es',
    status: 'committed',
  });
  const o1 = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'O1', isStatusQuo: false });
  await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'O2', isStatusQuo: false, hidden: true });
  await repos.options.create({ dilemmaId: dilemma.id, position: 2, description: 'Statu quo', isStatusQuo: true });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, o1.id),
    reversibilityClass: 'ventana',
    successCriterion: SENTINELS.criterion,
    initialConfidence: 73,
    lMax: SENTINELS.lMax,
    preMortem: SENTINELS.preMortem,
    containmentPlan: SENTINELS.containment,
    barbellSafe: SENTINELS.safe,
    barbellBet: SENTINELS.bet,
    status: opts.status ?? 'active',
  });
  const specs = opts.assumptions ?? [
    ['key', 'broken'],
    ['key', 'intact'],
    ['secondary', 'broken'],
  ];
  const ids: number[] = [];
  for (const [position, [weight, state]] of specs.entries()) {
    const text = weight === 'key' && state === 'broken' ? `Clave Roto ${position + 1}` : SENTINELS.intact;
    ids.push((await repos.assumptions.create({ decisionId: decision.id, position, text, weight, state })).id);
  }
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  if (opts.recorded) {
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      clock.now().getTime() + DAY_MS,
      review.id,
    ]);
  }
  return { decision, dilemma, ids, review };
}

const rows = (decisionId: number) => createReevaluationRepository(db, clock).listByDecision(decisionId);
const counts = async () => ({
  dilemmas: (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM dilemma'))?.n,
  options: (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM option'))?.n,
  reevaluations: (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM reevaluation'))?.n,
});
const expectCode = async (promise: Promise<unknown>, code: string) => {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ReevaluationError);
  expect((error as ReevaluationError).code).toBe(code);
  return error as ReevaluationError;
};

describe('loadReevaluation (D2, D8)', () => {
  it('devuelve exactamente las claves de la vista cerrada y solo los Supuestos Clave Rotos', async () => {
    const { decision, ids } = await seed();
    const result = await loadReevaluation(db, decision.id);
    expect(result.status).toBe('ready');
    const view = (result as { view: ReevaluationView }).view;
    expect(Object.keys(view).sort()).toEqual(
      [
        'brokenKeyAssumptions',
        'chosenOption',
        'decisionId',
        'dilemmaText',
        'lastAction',
        'linkedDilemma',
        'reversibilityClass',
      ].sort(),
    );
    expect(Object.keys(view.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    expect(view).toEqual({
      decisionId: decision.id,
      dilemmaText: 'Texto T del Dilema',
      chosenOption: { description: 'O1', isStatusQuo: false },
      reversibilityClass: 'ventana',
      brokenKeyAssumptions: [{ id: ids[0], text: 'Clave Roto 1' }],
      lastAction: null,
      linkedDilemma: null,
    });
    const json = JSON.stringify(view);
    Object.values(SENTINELS).forEach((sentinel) => expect(json).not.toContain(sentinel));
    expect(json).not.toContain('73');
  });

  it('not_found para un id inexistente', async () => {
    await expect(loadReevaluation(db, 999)).resolves.toEqual({ status: 'not_found' });
  });

  it.each<[string, SeedOptions]>([
    ['Fresh', { assumptions: [['key', 'intact']] }],
    ['Aging (Clave Debilitado, Secundario Roto)', { assumptions: [['key', 'weakened'], ['secondary', 'broken']] }],
    ['reverted', { status: 'reverted' }],
    ['reviewed', { status: 'reviewed' }],
    ['archived', { status: 'archived' }],
    ['con Resultado Real', { recorded: true }],
  ])('unavailable (sin datos) si no es Stale en curso: %s', async (_name, opts) => {
    const { decision } = await seed(opts);
    await expect(loadReevaluation(db, decision.id)).resolves.toEqual({ status: 'unavailable' });
  });

  it('pending_review Stale admite Reevaluación', async () => {
    const { decision } = await seed({ status: 'pending_review' });
    expect((await loadReevaluation(db, decision.id)).status).toBe('ready');
  });
});

describe('maintainDecision (escenarios 2 y 3, D5)', () => {
  it('inserta una fila maintain con la justificación recortada; la Decisión sigue active y Stale', async () => {
    const { decision } = await seed();
    await maintainDecision(db, clock, decision.id, '  Sigo porque X  ');
    expect(await rows(decision.id)).toEqual([
      expect.objectContaining({ action: 'maintain', justification: 'Sigo porque X', dilemmaId: null, createdAt: clock.now().getTime() }),
    ]);
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
    const result = await loadReevaluation(db, decision.id);
    expect(result).toMatchObject({ status: 'ready', view: { lastAction: 'maintain' } });
    // La justificación no está en la vista.
    expect(JSON.stringify(result)).not.toContain('Sigo porque X');
  });

  it('se puede mantener varias veces mientras siga Stale (D3)', async () => {
    const { decision } = await seed();
    await maintainDecision(db, clock, decision.id, 'Primera');
    clock.advanceBy(DAY_MS);
    await maintainDecision(db, clock, decision.id, 'Segunda');
    expect((await rows(decision.id)).map((r) => r.justification)).toEqual(['Primera', 'Segunda']);
  });

  it.each([
    ['vacía', ''],
    ['solo espacios', '   \n '],
    ['de más de 500 caracteres', 'x'.repeat(REEVALUATION_LIMITS.justificationMax + 1)],
  ])('invalid_justification sin escribir: %s', async (_name, justification) => {
    const { decision } = await seed();
    await expectCode(maintainDecision(db, clock, decision.id, justification), 'invalid_justification');
    expect(await rows(decision.id)).toEqual([]);
  });

  it('acepta exactamente 500 caracteres tras trim', async () => {
    const { decision } = await seed();
    await maintainDecision(db, clock, decision.id, ` ${'x'.repeat(REEVALUATION_LIMITS.justificationMax)} `);
    expect((await rows(decision.id))[0].justification).toHaveLength(REEVALUATION_LIMITS.justificationMax);
  });

  it('con Señal de crisis lanza CrisisSignalError(local) antes de validar y no escribe ni abre transacción', async () => {
    const { decision } = await seed();
    const exec = jest.spyOn(db, 'exec');
    const error = await maintainDecision(db, clock, decision.id, CRISIS_TEXT).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect((error as CrisisSignalError).source).toBe('local');
    expect((error as Error).message).not.toContain('vida');
    expect(exec).not.toHaveBeenCalled();
    expect(await rows(decision.id)).toEqual([]);
    // El gate va antes de validar: una justificación larga con señal también interrumpe.
    await expect(maintainDecision(db, clock, decision.id, `${CRISIS_TEXT} ${'x'.repeat(600)}`)).rejects.toBeInstanceOf(
      CrisisSignalError,
    );
  });

  it('el error no contiene la justificación ni texto del Dilema', async () => {
    const { decision } = await seed({ assumptions: [['key', 'intact']] });
    const error = await expectCode(maintainDecision(db, clock, decision.id, 'Justificación privada'), 'not_eligible');
    expect(error.message).not.toContain('privada');
    expect(error.message).not.toContain('Texto T');
    expect(error.decisionId).toBe(decision.id);
  });
});

describe('revertDecision (escenario 4, D7)', () => {
  it('pasa la Decisión a reverted con fila revert; conserva la Revisión a Ciegas, el Dilema committed y el sellado', async () => {
    const { decision, dilemma, review } = await seed();
    clock.advanceBy(DAY_MS);
    await revertDecision(db, clock, decision.id);
    expect(await repos.decisions.getById(decision.id)).toEqual({
      ...decision,
      status: 'reverted',
      updatedAt: clock.now().getTime(),
    });
    expect(await rows(decision.id)).toEqual([
      expect.objectContaining({ action: 'revert', justification: null, dilemmaId: null, createdAt: clock.now().getTime() }),
    ]);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    expect((await repos.dilemmas.getById(dilemma.id))?.status).toBe('committed');
    // Revertir es terminal: ya no admite Reevaluación.
    await expect(loadReevaluation(db, decision.id)).resolves.toEqual({ status: 'unavailable' });
    await expectCode(revertDecision(db, clock, decision.id), 'not_eligible');
    await expectCode(maintainDecision(db, clock, decision.id, 'x'), 'not_eligible');
    await expectCode(reopenDecision(db, clock, decision.id), 'not_eligible');
  });

  it('revierte una pending_review Stale', async () => {
    const { decision } = await seed({ status: 'pending_review' });
    await revertDecision(db, clock, decision.id);
    expect((await repos.decisions.getById(decision.id))?.status).toBe('reverted');
  });

  it('state_conflict y ROLLBACK de la fila si markReverted no escribe', async () => {
    const { decision } = await seed();
    const realRun = db.run.bind(db);
    jest.spyOn(db, 'run').mockImplementation((sql, params) =>
      sql.includes("SET status = 'reverted'") ? Promise.resolve({ changes: 0, lastInsertRowId: 0 }) : realRun(sql, params),
    );
    await expectCode(revertDecision(db, clock, decision.id), 'state_conflict');
    jest.restoreAllMocks();
    expect(await rows(decision.id)).toEqual([]);
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
  });
});

describe('reopenDecision (escenarios 5 y 6, D4)', () => {
  it('crea un Dilema draft vinculado con el texto, arquetipo, idioma y Opciones del original, sin Hechos', async () => {
    const { decision, dilemma } = await seed({ language: 'en', archetype: 'money' });
    const { dilemmaId } = await reopenDecision(db, clock, decision.id);

    const created = await repos.dilemmas.getById(dilemmaId);
    expect(created).toMatchObject({
      text: 'Texto T del Dilema',
      archetype: 'money',
      language: 'en',
      status: 'draft',
      replacesDecisionId: decision.id,
      factsConfirmedAt: null,
    });
    const strip = (o: { position: number; description: string; isStatusQuo: boolean; hidden: boolean }) => ({
      position: o.position,
      description: o.description,
      isStatusQuo: o.isStatusQuo,
      hidden: o.hidden,
    });
    const originalOptions = (await repos.options.listByDilemma(dilemma.id)).map(strip);
    expect((await repos.options.listByDilemma(dilemmaId)).map(strip)).toEqual(originalOptions);
    expect(originalOptions.map((o) => o.description)).toEqual(['O1', 'O2', 'Statu quo']);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });

    expect(await rows(decision.id)).toEqual([
      expect.objectContaining({ action: 'reopen', justification: null, dilemmaId, createdAt: clock.now().getTime() }),
    ]);
    // La Decisión original sigue active y Stale, con el vinculado en la vista.
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
    expect(await loadReevaluation(db, decision.id)).toMatchObject({
      status: 'ready',
      view: { lastAction: 'reopen', linkedDilemma: { id: dilemmaId, status: 'draft' } },
    });
    expect((await repos.dilemmas.getById(dilemma.id))?.status).toBe('committed');
  });

  it('already_reopened con un vinculado draft o evaluated; con el vinculado descartado se puede reabrir otro', async () => {
    const { decision } = await seed();
    const { dilemmaId } = await reopenDecision(db, clock, decision.id);
    await expectCode(reopenDecision(db, clock, decision.id), 'already_reopened');
    await db.run("UPDATE dilemma SET status = 'evaluated' WHERE id = ?", [dilemmaId]);
    await expectCode(reopenDecision(db, clock, decision.id), 'already_reopened');
    expect(await loadReevaluation(db, decision.id)).toMatchObject({
      view: { linkedDilemma: { id: dilemmaId, status: 'evaluated' } },
    });
    expect((await counts()).reevaluations).toBe(1);

    expect(await repos.dilemmas.discard(dilemmaId)).toBe(true);
    expect(await loadReevaluation(db, decision.id)).toMatchObject({ view: { linkedDilemma: null } });
    const second = await reopenDecision(db, clock, decision.id);
    expect(second.dilemmaId).not.toBe(dilemmaId);
    expect((await rows(decision.id)).map((r) => r.dilemmaId)).toEqual([dilemmaId, second.dilemmaId]);
  });

  it('el índice único rechaza un segundo vinculado no descartado aunque se salte el servicio', async () => {
    const { decision } = await seed();
    await reopenDecision(db, clock, decision.id);
    await expect(
      repos.dilemmas.create({ text: 'otro', language: 'es', replacesDecisionId: decision.id }),
    ).rejects.toThrow(/UNIQUE/);
  });

  it('rollback: un fallo tras crear el Dilema no deja ni Dilema ni Opciones ni fila', async () => {
    const { decision } = await seed();
    const before = await counts();
    const realRun = db.run.bind(db);
    jest.spyOn(db, 'run').mockImplementation((sql, params) =>
      sql.includes('INSERT INTO reevaluation') ? Promise.reject(new Error('injected')) : realRun(sql, params),
    );
    await expect(reopenDecision(db, clock, decision.id)).rejects.toThrow('injected');
    jest.restoreAllMocks();
    expect(await counts()).toEqual(before);
  });

  it('not_eligible y ROLLBACK del Dilema si la guarda del INSERT no escribe (carrera)', async () => {
    const { decision } = await seed();
    const before = await counts();
    const realRun = db.run.bind(db);
    jest.spyOn(db, 'run').mockImplementation((sql, params) =>
      sql.includes('INSERT INTO reevaluation') ? Promise.resolve({ changes: 0, lastInsertRowId: 0 }) : realRun(sql, params),
    );
    await expectCode(reopenDecision(db, clock, decision.id), 'not_eligible');
    jest.restoreAllMocks();
    expect(await counts()).toEqual(before);
  });
});

describe('no elegible / carreras (escenario 7)', () => {
  it.each<[string, SeedOptions]>([
    ['Fresh', { assumptions: [['key', 'intact'], ['secondary', 'broken']] }],
    ['reverted', { status: 'reverted' }],
    ['reviewed', { status: 'reviewed' }],
    ['con Resultado Real', { recorded: true }],
  ])('los tres servicios lanzan not_eligible sin escribir: %s', async (_name, opts) => {
    const { decision } = await seed(opts);
    const before = await counts();
    await expectCode(maintainDecision(db, clock, decision.id, 'Sigo porque X'), 'not_eligible');
    await expectCode(revertDecision(db, clock, decision.id), 'not_eligible');
    await expectCode(reopenDecision(db, clock, decision.id), 'not_eligible');
    expect(await counts()).toEqual(before);
    expect((await repos.decisions.getById(decision.id))?.status).toBe(opts.status ?? 'active');
  });

  it('los tres servicios lanzan not_found con un id inexistente o no entero', async () => {
    await expectCode(maintainDecision(db, clock, 999, 'Sigo porque X'), 'not_found');
    await expectCode(revertDecision(db, clock, 999), 'not_found');
    await expectCode(reopenDecision(db, clock, 999), 'not_found');
    await expectCode(revertDecision(db, clock, Number.NaN), 'not_found');
  });

  it('si la Decisión deja de ser Stale entre la carga y la escritura, la guarda del WHERE no escribe', async () => {
    const { decision } = await seed();
    expect((await loadReevaluation(db, decision.id)).status).toBe('ready');
    // Otra pantalla registra el Resultado Real entre medias.
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE decision_id = ?", [
      clock.now().getTime(),
      decision.id,
    ]);
    await expectCode(maintainDecision(db, clock, decision.id, 'Sigo porque X'), 'not_eligible');
    await expectCode(revertDecision(db, clock, decision.id), 'not_eligible');
    expect(await rows(decision.id)).toEqual([]);
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
  });
});
