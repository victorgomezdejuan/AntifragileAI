// blind-review-reveal: máquina de estados Registrada → Revelada con reloj fijo (idempotente, sin
// cambiar decision.status), no se revela sin registrar, no se edita tras revelar, DTO cerrado
// (claves exactas, centinelas) y lectura sin contenido en todo estado no `ready`.
import type { DecisionStatus, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import { DAY_MS, type FixedClock } from '@/lib/clock';

import { listBlindReviews, loadBlindReview, recordBlindReview, type BlindReviewInput } from '../blindReview';
import { BlindReviewError } from '../errors';
import { loadRevealedReview, revealBlindReview } from '../reveal';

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
const CRITERION = 'Seguir allí en un año';
const PREMORTEM = 'PREMORTEM-VISIBLE no encuentro piso';
const CONTAINMENT = 'CONTENCION-VISIBLE mantener el piso de Madrid';
const HIDDEN_SENTINELS = [
  'CENTINELA-LMAX',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
  'CENTINELA-SUPUESTO',
  'CENTINELA-HECHO-LMAX',
  'CENTINELA-HECHO-UPSIDE',
  'CENTINELA-JUSTIFICACION',
  'CENTINELA-ENGINE',
];

const facts = (optionId: number): OptionFacts => ({
  optionId,
  isStatusQuo: false,
  reversibility: 'no',
  reversalCost: 'high',
  ruinRisk: false,
  ruinDomains: [],
  lMax: { text: 'CENTINELA-HECHO-LMAX', boundedness: null, magnitude: 'low' },
  upside: { text: 'CENTINELA-HECHO-UPSIDE', shape: 'bounded' },
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  reliesOnUntestedNovelty: true,
  longStandingAlternativeExists: true,
  addsComplexity: false,
  subtractiveAlternativeExists: false,
});

/** Decisión Ventana comprometida en T con Evaluación sellada real y Razonamiento Sellado centinela. */
async function seed(opts: { status?: DecisionStatus; canica?: boolean } = {}) {
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  const sealedFacts = { options: [facts(option.id)], candidateAssumptions: [], confirmedByUser: true };
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    ...(opts.canica
      ? {}
      : {
          reversibilityClass: 'ventana' as const,
          preMortem: PREMORTEM,
          containmentPlan: CONTAINMENT,
          sealedFacts,
          sealedEvaluation: { ...evaluate(sealedFacts), engineVersion: 'CENTINELA-ENGINE' },
        }),
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: 'CENTINELA-LMAX',
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    engineVersion: 'CENTINELA-ENGINE',
    status: opts.status ?? 'active',
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'CENTINELA-SUPUESTO', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: T + 30 * DAY_MS });
  return { decision, review };
}

const input = (overrides: Partial<BlindReviewInput> = {}): BlindReviewInput => ({
  actualOutcome: 'Me mudé y volví a los tres meses',
  fulfillment: 'partial',
  shocks: ['La empresa cerró la oficina'],
  ...overrides,
});

/** Registra en T + 31 d (la Decisión pasa a reviewed, o sigue reverted). */
async function seedRecorded(opts: { status?: DecisionStatus; canica?: boolean } = {}) {
  const seeded = await seed(opts);
  clock.set(new Date(T + 31 * DAY_MS));
  await recordBlindReview(db, clock, seeded.decision.id, input());
  return seeded;
}

const status = async (decisionId: number) => (await repos.decisions.getById(decisionId))?.status;
const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof BlindReviewError ? error.code : error;
  }
  return 'resolved';
};

describe('escenario 1: Registrada → Revelada (reloj fijo)', () => {
  it('escribe revealed_at = Reloj sin cambiar decision.status; pasa de Registradas a Reveladas; idempotente', async () => {
    const { decision, review } = await seedRecorded();
    const recorded = await repos.reviews.getById(review.id);
    const decisionBefore = await repos.decisions.getById(decision.id);
    expect(decisionBefore?.status).toBe('reviewed');
    expect((await listBlindReviews(db, clock)).map((i) => i.availability)).toEqual(['recorded']);
    expect(await loadRevealedReview(db, decision.id)).toEqual({ status: 'not_revealed' });

    clock.set(new Date(T + 40 * DAY_MS));
    const revealedAt = clock.now().getTime();
    // D8 de `beta-anonymous-events`: `revealed: true` solo cuando esta llamada escribe.
    await expect(revealBlindReview(db, clock, decision.id)).resolves.toEqual({ revealed: true });
    expect(await repos.reviews.getById(review.id)).toEqual({ ...recorded, revealedAt });
    expect(await repos.decisions.getById(decision.id)).toEqual(decisionBefore);
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'revealed' });
    expect((await loadRevealedReview(db, decision.id)).status).toBe('ready');
    expect((await listBlindReviews(db, clock)).map((i) => i.availability)).toEqual(['revealed']);

    // Segunda llamada (T + 1): éxito sin escribir.
    clock.advanceBy(1);
    const run = jest.spyOn(db, 'run');
    await expect(revealBlindReview(db, clock, decision.id)).resolves.toEqual({ revealed: false });
    expect(run.mock.calls.filter(([sql]) => /^\s*UPDATE/i.test(sql))).toHaveLength(1);
    run.mockRestore();
    expect((await repos.reviews.getById(review.id))?.revealedAt).toBe(revealedAt);
    expect(await status(decision.id)).toBe('reviewed');
  });

  it('escenario 5: una Revertida registrada se revela y sigue reverted', async () => {
    const { decision, review } = await seedRecorded({ status: 'reverted' });
    await expect(revealBlindReview(db, clock, decision.id)).resolves.toEqual({ revealed: true });
    expect((await repos.reviews.getById(review.id))?.revealedAt).toBe(clock.now().getTime());
    expect(await status(decision.id)).toBe('reverted');
    const loaded = await loadRevealedReview(db, decision.id);
    expect(loaded.status === 'ready' && loaded.view.isReverted).toBe(true);
  });
});

describe('escenario 2: no se revela sin registrar', () => {
  it.each(['active', 'pending_review', 'reverted'] as const)(
    'Programada o Disponible sin registrar (%s) → not_recorded; revealed_at sigue NULL; sin contenido',
    async (decisionStatus) => {
      const { decision, review } = await seed({ status: decisionStatus });
      for (const at of [T + DAY_MS, T + 31 * DAY_MS]) {
        clock.set(new Date(at));
        expect(await codeOf(revealBlindReview(db, clock, decision.id))).toBe('not_recorded');
        expect(await repos.reviews.getById(review.id)).toEqual(review);
        expect(await status(decision.id)).toBe(decisionStatus);
        expect(await loadRevealedReview(db, decision.id)).toEqual({ status: 'not_recorded' });
      }
    },
  );

  it('id inexistente o no entero → not_found; sin Revisión → not_eligible; archived registrada → state_conflict', async () => {
    expect(await codeOf(revealBlindReview(db, clock, 999))).toBe('not_found');
    expect(await codeOf(revealBlindReview(db, clock, 1.5))).toBe('not_found');
    expect(await codeOf(revealBlindReview(db, clock, Number.NaN))).toBe('not_found');
    expect(await loadRevealedReview(db, 999)).toEqual({ status: 'not_found' });
    expect(await loadRevealedReview(db, 1.5)).toEqual({ status: 'not_found' });

    const noReview = await seed();
    await repos.reviews.delete(noReview.review.id);
    expect(await codeOf(revealBlindReview(db, clock, noReview.decision.id))).toBe('not_eligible');
    expect(await loadRevealedReview(db, noReview.decision.id)).toEqual({ status: 'not_eligible' });

    const archived = await seedRecorded();
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [archived.decision.id]);
    expect(await codeOf(revealBlindReview(db, clock, archived.decision.id))).toBe('state_conflict');
    expect((await repos.reviews.getById(archived.review.id))?.revealedAt).toBeNull();
  });

  it('el error lleva solo código e id', async () => {
    const { decision } = await seed();
    const error = await revealBlindReview(db, clock, decision.id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlindReviewError);
    expect((error as Error).message).toBe(`blind_review_failed: not_recorded (${decision.id})`);
  });
});

describe('escenario 3: no se edita tras revelar', () => {
  it('recordBlindReview → already_recorded; UPDATE directo aborta por los triggers', async () => {
    const { decision, review } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const revealed = await repos.reviews.getById(review.id);
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input({ actualOutcome: 'Otro' })))).toBe('already_recorded');
    for (const sql of [
      "UPDATE blind_review SET actual_outcome = 'otro' WHERE id = ?",
      "UPDATE blind_review SET fulfillment = 'met' WHERE id = ?",
      "UPDATE blind_review SET unforeseen_shocks_json = '[]' WHERE id = ?",
      'UPDATE blind_review SET recorded_at = recorded_at + 1 WHERE id = ?',
    ]) {
      await expect(db.run(sql, [review.id])).rejects.toThrow('actual_outcome_immutable');
    }
    await expect(db.run('UPDATE blind_review SET revealed_at = NULL WHERE id = ?', [review.id])).rejects.toThrow(
      'revealed_at_immutable',
    );
    await expect(db.run('UPDATE blind_review SET revealed_at = 1 WHERE id = ?', [review.id])).rejects.toThrow(
      'revealed_at_immutable',
    );
    expect(await repos.reviews.getById(review.id)).toEqual(revealed);
  });
});

describe('escenario 4: DTO cerrado (D4) solo tras revelar', () => {
  it('BlindReviewRevealView tiene exactamente sus claves (también anidadas) y solo el contenido permitido', async () => {
    const { decision } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const loaded = await loadRevealedReview(db, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    const { view } = loaded;
    expect(Object.keys(view).sort()).toEqual(
      [
        'chosenOption',
        'decisionId',
        'dilemmaText',
        'isReverted',
        'original',
        'outcome',
        'recordedDayNumber',
        'reversibilityClass',
      ].sort(),
    );
    expect(Object.keys(view.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    expect(Object.keys(view.original).sort()).toEqual(
      ['containmentPlan', 'evaluation', 'initialConfidence', 'preMortem', 'successCriterion'].sort(),
    );
    expect(Object.keys(view.outcome).sort()).toEqual(['actualOutcome', 'fulfillment', 'unforeseenShocks'].sort());
    expect(view).toEqual({
      decisionId: decision.id,
      dilemmaText: DILEMMA,
      chosenOption: { description: OPTION, isStatusQuo: false },
      reversibilityClass: 'ventana',
      isReverted: false,
      recordedDayNumber: 31,
      original: {
        successCriterion: CRITERION,
        initialConfidence: 87,
        preMortem: PREMORTEM,
        containmentPlan: CONTAINMENT,
        evaluation: {
          optionClass: 'ventana',
          classByDoubt: false,
          profile: 'concave',
          profileByDoubt: true,
          concaveWarning: true,
          warningByDoubt: true,
          signals: [{ code: 'lindy', byDoubt: false }],
        },
      },
      outcome: {
        actualOutcome: 'Me mudé y volví a los tres meses',
        fulfillment: 'partial',
        unforeseenShocks: ['La empresa cerró la oficina'],
      },
    });
    const serialized = JSON.stringify(view);
    HIDDEN_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
    expect(serialized).not.toContain('%');
  });

  it('antes de revelar ninguna lectura lleva Confianza, Pre-mortem ni Contención', async () => {
    const { decision } = await seedRecorded();
    const results = [
      await loadRevealedReview(db, decision.id),
      await loadBlindReview(db, clock, decision.id),
      await listBlindReviews(db, clock),
    ];
    const serialized = JSON.stringify(results);
    expect(serialized).not.toContain('87');
    expect(serialized).not.toContain('PREMORTEM-VISIBLE');
    expect(serialized).not.toContain('CONTENCION-VISIBLE');
    expect(serialized).not.toContain(CRITERION);
    HIDDEN_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
  });

  it('escenario 5/6: Canica sin Pre-mortem ni Contención y con la Evaluación sellada del fixture (no válida) → null', async () => {
    const { decision } = await seedRecorded({ canica: true });
    await revealBlindReview(db, clock, decision.id);
    const loaded = await loadRevealedReview(db, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    expect(loaded.view.reversibilityClass).toBe('canica');
    expect(loaded.view.original).toMatchObject({ preMortem: null, containmentPlan: null, evaluation: null });
  });

  it('las lecturas no escriben', async () => {
    const { decision } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const run = jest.spyOn(db, 'run');
    await loadRevealedReview(db, decision.id);
    await loadBlindReview(db, clock, decision.id);
    expect(run).not.toHaveBeenCalled();
  });
});
