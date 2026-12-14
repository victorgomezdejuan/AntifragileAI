// blind-review-record: lista, carga, promoción a pending_review y registro del Resultado Real con
// reloj simulado (día 29 no / día 30 sí, tardía), DTOs cerrados (claves exactas, centinelas),
// transacción con ROLLBACK, gate de crisis, Revertidas y validación por código.
import type { DecisionStatus, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';

import {
  listBlindReviews,
  loadBlindReview,
  promoteDueReviews,
  recordBlindReview,
  validateBlindReviewInput,
  type BlindReviewInput,
} from '../blindReview';
import { BlindReviewError } from '../errors';

let db: SqlDatabase;
let clock: FixedClock;
let repos: ReturnType<typeof repositories>;
let T: number;

beforeEach(async () => {
  ({ db, clock, repos } = await migratedDatabase());
  T = clock.now().getTime();
});

afterEach(async () => {
  await db.close();
});

const DILEMMA = '¿Me mudo a Lisboa?';
const OPTION = 'Aceptar la oferta';
const CRITERION = 'CRITERIO-VISIBLE seguir allí en un año';
const SEALED_SENTINELS = [
  'CENTINELA-LMAX',
  'CENTINELA-PREMORTEM',
  'CENTINELA-CONTENCION',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
  'CENTINELA-SUPUESTO',
  'CENTINELA-HECHO-LMAX',
  'CENTINELA-HECHO-UPSIDE',
  'CENTINELA-JUSTIFICACION',
  'CENTINELA-ENGINE',
];
const CRISIS_TEXT = 'A veces pienso en quitarme la vida';

/** Decisión comprometida en el instante actual del reloj, con Razonamiento Sellado centinela. */
async function seed(opts: { status?: DecisionStatus; dilemma?: string } = {}) {
  const dilemma = await repos.dilemmas.create({ text: opts.dilemma ?? DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Quedarme', isStatusQuo: true });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    reversibilityClass: 'ventana',
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: 'CENTINELA-LMAX',
    preMortem: 'CENTINELA-PREMORTEM',
    containmentPlan: 'CENTINELA-CONTENCION',
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    sealedFacts: { options: [{ lMaxText: 'CENTINELA-HECHO-LMAX', upsideText: 'CENTINELA-HECHO-UPSIDE' }] },
    sealedEvaluation: { classification: 'ventana' },
    engineVersion: 'CENTINELA-ENGINE',
    status: opts.status ?? 'active',
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'CENTINELA-SUPUESTO', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  return { decision, review };
}

const input = (overrides: Partial<BlindReviewInput> = {}): BlindReviewInput => ({
  actualOutcome: '  Me mudé y volví a los tres meses  ',
  fulfillment: 'partial',
  shocks: ['  La empresa cerró la oficina  ', ''],
  ...overrides,
});

const status = async (decisionId: number) => (await repos.decisions.getById(decisionId))?.status;
const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof BlindReviewError ? error.code : error;
  }
  return 'resolved';
};

describe('escenario 1: día 29 no, día 30 sí (reloj simulado)', () => {
  it.each([
    ['T + 29 d', 29 * DAY_MS],
    ['T + 30 d − 1 ms', 30 * DAY_MS - 1],
  ])('%s: programada (1 día), carga scheduled, registrar → not_available sin escribir, promote sin cambios', async (_n, offset) => {
    const { decision, review } = await seed();
    clock.set(new Date(T + offset));
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'scheduled', daysUntilAvailable: 1 }),
    ]);
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'scheduled', daysUntilAvailable: 1 });
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input()))).toBe('not_available');
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    expect(await promoteDueReviews(db, clock)).toBe(0);
    expect(await status(decision.id)).toBe('active');
  });

  it('T + 30 d exacto: disponible, promote → pending_review y se registra', async () => {
    const { decision } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    expect((await listBlindReviews(db, clock))[0]).toMatchObject({ availability: 'available', daysUntilAvailable: null });
    expect(await loadBlindReview(db, clock, decision.id)).toMatchObject({ status: 'ready', view: { dayNumber: 30 } });
    expect(await promoteDueReviews(db, clock)).toBe(1);
    expect(await status(decision.id)).toBe('pending_review');
    await recordBlindReview(db, clock, decision.id, input());
    expect(await status(decision.id)).toBe('reviewed');
  });
});

describe('DTOs cerrados (D8) y escudo (escenario 4)', () => {
  it('BlindReviewSummary y BlindReviewView tienen exactamente sus claves; sin centinelas ni 87', async () => {
    const { decision } = await seed();
    clock.set(new Date(T + 31 * DAY_MS));
    const [summary] = await listBlindReviews(db, clock);
    expect(Object.keys(summary).sort()).toEqual(
      ['availability', 'chosenOption', 'daysUntilAvailable', 'decisionId', 'dilemmaText', 'isReverted', 'reversibilityClass'].sort(),
    );
    expect(Object.keys(summary.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    const loaded = await loadBlindReview(db, clock, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    expect(Object.keys(loaded.view).sort()).toEqual(
      [
        'chosenOption',
        'dayNumber',
        'decisionId',
        'dilemmaText',
        'isReverted',
        'reversibilityClass',
        'successCriterion',
      ].sort(),
    );
    expect(loaded.view).toEqual({
      decisionId: decision.id,
      dilemmaText: DILEMMA,
      chosenOption: { description: OPTION, isStatusQuo: false },
      reversibilityClass: 'ventana',
      isReverted: false,
      dayNumber: 31,
      successCriterion: CRITERION,
    });
    const serialized = JSON.stringify([summary, loaded]);
    SEALED_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
    expect(serialized).not.toContain('87');
    // El Criterio solo en el formulario (D1), nunca en la lista.
    expect(JSON.stringify(summary)).not.toContain('CRITERIO-VISIBLE');
  });

  it('los estados no ready no llevan contenido', async () => {
    const { decision } = await seed();
    const archived = await seed({ status: 'archived' });
    expect(await loadBlindReview(db, clock, 999)).toEqual({ status: 'not_found' });
    expect(await loadBlindReview(db, clock, Number.NaN)).toEqual({ status: 'not_found' });
    expect(await loadBlindReview(db, clock, archived.decision.id)).toEqual({ status: 'not_eligible' });
    clock.set(new Date(T + 30 * DAY_MS));
    await recordBlindReview(db, clock, decision.id, input());
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'recorded' });
    // `blind-review-reveal` (D3): ya revelada → `revealed`, también sin contenido.
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE decision_id = ?', [clock.now().getTime(), decision.id]);
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'revealed' });
  });

  it('las lecturas no escriben', async () => {
    await seed();
    clock.set(new Date(T + 31 * DAY_MS));
    const run = jest.spyOn(db, 'run');
    await listBlindReviews(db, clock);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('escenario 2: registro feliz de una Decisión en curso', () => {
  it('guarda recorded_at del Reloj, texto recortado, partial y ["shock"]; la Decisión pasa a reviewed y sale a Registradas', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS + 5));
    await recordBlindReview(db, clock, decision.id, input());
    expect(await repos.reviews.getById(review.id)).toEqual({
      ...review,
      recordedAt: T + 30 * DAY_MS + 5,
      actualOutcome: 'Me mudé y volví a los tres meses',
      fulfillment: 'partial',
      unforeseenShocks: ['La empresa cerró la oficina'],
      revealedAt: null,
    });
    expect(await repos.decisions.getById(decision.id)).toMatchObject({ status: 'reviewed', updatedAt: T + 30 * DAY_MS + 5 });
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'recorded', daysUntilAvailable: null }),
    ]);
  });

  it('sin shocks guarda [] (nunca NULL)', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    await recordBlindReview(db, clock, decision.id, input({ shocks: ['  ', ''] }));
    expect((await repos.reviews.getById(review.id))?.unforeseenShocks).toEqual([]);
  });

  it('ROLLBACK si markReviewed no escribe (simulado): ni registro ni cambio de estado', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    await db.exec(
      "CREATE TEMP TRIGGER block_reviewed BEFORE UPDATE OF status ON decision WHEN NEW.status = 'reviewed' BEGIN SELECT RAISE(IGNORE); END;",
    );
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input()))).toBe('state_conflict');
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    expect(await status(decision.id)).toBe('active');
  });
});

describe('escenario 3: Revertida y revisión tardía', () => {
  it('una reverted vencida hace 200 días aparece disponible, al registrar sigue reverted y promote no la toca', async () => {
    const { decision, review } = await seed({ status: 'reverted' });
    clock.set(new Date(T + 230 * DAY_MS));
    expect(await promoteDueReviews(db, clock)).toBe(0);
    expect(await status(decision.id)).toBe('reverted');
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'available', isReverted: true }),
    ]);
    expect(await loadBlindReview(db, clock, decision.id)).toMatchObject({ status: 'ready', view: { isReverted: true, dayNumber: 230 } });
    await recordBlindReview(db, clock, decision.id, input());
    expect(await status(decision.id)).toBe('reverted');
    expect((await repos.reviews.getById(review.id))?.recordedAt).toBe(T + 230 * DAY_MS);
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'recorded', isReverted: true }),
    ]);
  });
});

describe('lista (D9)', () => {
  it('ordena Disponibles y Programadas por scheduled_for ASC, Registradas por recorded_at DESC y Reveladas al final por revealed_at DESC; excluye archived', async () => {
    await seed({ dilemma: 'A' });
    clock.advanceBy(DAY_MS);
    await seed({ dilemma: 'B' });
    clock.advanceBy(DAY_MS);
    const recordedFirst = await seed({ dilemma: 'C' });
    const recordedSecond = await seed({ dilemma: 'D' });
    const revealed = await seed({ dilemma: 'E' });
    const revealedLater = await seed({ dilemma: 'H' });
    await seed({ dilemma: 'F', status: 'archived' });
    clock.advanceBy(10 * DAY_MS);
    await seed({ dilemma: 'G' });
    clock.set(new Date(T + 32 * DAY_MS));
    await recordBlindReview(db, clock, recordedFirst.decision.id, input());
    clock.advanceBy(1000);
    await recordBlindReview(db, clock, recordedSecond.decision.id, input());
    await recordBlindReview(db, clock, revealed.decision.id, input());
    await recordBlindReview(db, clock, revealedLater.decision.id, input());
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [clock.now().getTime(), revealed.review.id]);
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [clock.now().getTime() + 1, revealedLater.review.id]);
    const list = await listBlindReviews(db, clock);
    expect(list.map((item) => [item.dilemmaText, item.availability])).toEqual([
      ['A', 'available'],
      ['B', 'available'],
      ['G', 'scheduled'],
      ['D', 'recorded'],
      ['C', 'recorded'],
      ['H', 'revealed'],
      ['E', 'revealed'],
    ]);
    // `blind-review-reveal` (D8): las Reveladas no ganan campos.
    expect(Object.keys(list[5]).sort()).toEqual(Object.keys(list[3]).sort());
    expect(list[5].daysUntilAvailable).toBeNull();
    expect(list[2].daysUntilAvailable).toBe(10);
  });
});

describe('escenario 5: crisis', () => {
  it.each([
    ['Resultado Real', input({ actualOutcome: CRISIS_TEXT })],
    ['shock', input({ shocks: [CRISIS_TEXT] })],
  ])('con Señal en %s lanza CrisisSignalError antes de validar y no escribe', async (_n, payload) => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    const run = jest.spyOn(db, 'run');
    await expect(recordBlindReview(db, clock, decision.id, payload)).rejects.toBeInstanceOf(CrisisSignalError);
    expect(run).not.toHaveBeenCalled();
    run.mockRestore();
    expect(await repos.reviews.getById(review.id)).toEqual(review);
  });

  it('el gate va antes de la validación (crisis con Cumplimiento ausente sigue siendo crisis)', async () => {
    const { decision } = await seed();
    await expect(
      recordBlindReview(db, clock, decision.id, input({ actualOutcome: CRISIS_TEXT, fulfillment: null })),
    ).rejects.toBeInstanceOf(CrisisSignalError);
  });
});

describe('escenario 6: validación y doble registro', () => {
  it.each([
    ['vacío', input({ actualOutcome: '   ' }), 'invalid_outcome'],
    ['> 1000', input({ actualOutcome: 'x'.repeat(1001) }), 'invalid_outcome'],
    ['sin Cumplimiento', input({ fulfillment: null }), 'invalid_fulfillment'],
    ['Cumplimiento desconocido', input({ fulfillment: 'great' as never }), 'invalid_fulfillment'],
    ['4 shocks', input({ shocks: ['a', 'b', 'c', 'd'] }), 'too_many_shocks'],
    ['shock > 160', input({ shocks: ['x'.repeat(161)] }), 'shock_too_long'],
  ])('%s → %s sin escribir', async (_n, payload, code) => {
    expect(validateBlindReviewInput(payload)).toEqual({ ok: false, code });
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    expect(await codeOf(recordBlindReview(db, clock, decision.id, payload))).toBe(code);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
  });

  it('acepta los límites exactos (1000 y 3 × 160) y descarta shocks vacíos', () => {
    expect(
      validateBlindReviewInput({ actualOutcome: 'x'.repeat(1000), fulfillment: 'met', shocks: ['a'.repeat(160), '', 'b', ' c '] }),
    ).toEqual({ ok: true, value: { actualOutcome: 'x'.repeat(1000), fulfillment: 'met', shocks: ['a'.repeat(160), 'b', 'c'] } });
  });

  it('ya registrada → already_recorded sin cambios; el trigger sigue abortando un UPDATE directo', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    await recordBlindReview(db, clock, decision.id, input());
    const recorded = await repos.reviews.getById(review.id);
    clock.advanceBy(DAY_MS);
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input({ actualOutcome: 'Otro' })))).toBe('already_recorded');
    expect(await repos.reviews.getById(review.id)).toEqual(recorded);
    await expect(db.run("UPDATE blind_review SET fulfillment = 'met' WHERE id = ?", [review.id])).rejects.toThrow(
      'actual_outcome_immutable',
    );
  });

  it('id inexistente → not_found; archived → not_eligible; sin Revisión → not_eligible', async () => {
    clock.set(new Date(T + 30 * DAY_MS));
    expect(await codeOf(recordBlindReview(db, clock, 999, input()))).toBe('not_found');
    expect(await codeOf(recordBlindReview(db, clock, 1.5, input()))).toBe('not_found');
    clock.set(new Date(T));
    const archived = await seed({ status: 'archived' });
    const noReview = await seed();
    await repos.reviews.delete(noReview.review.id);
    clock.set(new Date(T + 30 * DAY_MS));
    expect(await codeOf(recordBlindReview(db, clock, archived.decision.id, input()))).toBe('not_eligible');
    expect(await codeOf(recordBlindReview(db, clock, noReview.decision.id, input()))).toBe('not_eligible');
  });

  it('el error lleva solo código e id (nunca el texto)', async () => {
    const { decision } = await seed();
    const error = await recordBlindReview(db, clock, decision.id, input()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlindReviewError);
    expect(String((error as Error).message)).toBe(`blind_review_failed: not_available (${decision.id})`);
  });
});

describe('promoteDueReviews (D4)', () => {
  it('nunca lanza: un fallo devuelve null sin registrar contenido', async () => {
    jest.spyOn(db, 'run').mockRejectedValueOnce(new Error('boom CONTENIDO'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(promoteDueReviews(db, clock)).resolves.toBeNull();
    for (const call of warn.mock.calls) expect(call.join(' ')).not.toContain('CONTENIDO');
    warn.mockRestore();
  });
});
