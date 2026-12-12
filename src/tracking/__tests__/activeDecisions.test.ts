import type { AssumptionState, AssumptionWeight, DecisionStatus, ReversibilityClass, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { createCheckinRepository } from '@/db';

import { ACTIVE_DECISION_STATUSES, countByValidity, listActiveDecisions } from '../activeDecisions';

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
  assumption: 'CENTINELA-SUPUESTO',
};

async function seed(
  opts: {
    status?: DecisionStatus;
    klass?: ReversibilityClass;
    assumptions?: [AssumptionWeight, AssumptionState][];
    barbell?: boolean;
    statusQuo?: boolean;
    text?: string;
  } = {},
) {
  const dilemma = await repos.dilemmas.create({ text: opts.text ?? 'Mi Dilema', language: 'es', status: 'committed' });
  const sq = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'Seguir igual', isStatusQuo: true });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Cambiar', isStatusQuo: false });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, opts.statusQuo ? sq.id : own.id),
    reversibilityClass: opts.klass ?? 'canica',
    successCriterion: SENTINELS.criterion,
    lMax: SENTINELS.lMax,
    preMortem: opts.klass === 'ventana' ? SENTINELS.preMortem : null,
    containmentPlan: opts.klass === 'ventana' ? SENTINELS.containment : null,
    barbellSafe: opts.barbell ? SENTINELS.safe : null,
    barbellBet: opts.barbell ? SENTINELS.bet : null,
    status: opts.status ?? 'active',
  });
  const assumptions = opts.assumptions ?? [
    ['key', 'intact'],
    ['secondary', 'intact'],
  ];
  for (const [i, [weight, state]] of assumptions.entries()) {
    await repos.assumptions.create({ decisionId: decision.id, position: i, text: SENTINELS.assumption, weight, state });
  }
  return decision;
}

describe('listActiveDecisions (active-decisions-list)', () => {
  it('lista solo active y pending_review (D1)', () => {
    expect(ACTIVE_DECISION_STATUSES).toEqual(['active', 'pending_review']);
  });

  it('incluye active y pending_review, excluye reviewed/archived/reverted y ordena por committed_at desc', async () => {
    const first = await seed({ status: 'active', text: 'Primero' });
    clock.advanceBy(DAY_MS);
    const pending = await seed({ status: 'pending_review', text: 'Pendiente' });
    for (const status of ['reviewed', 'archived', 'reverted'] as const) await seed({ status });
    clock.advanceBy(DAY_MS);
    const last = await seed({ status: 'active', text: 'Último' });

    const items = await listActiveDecisions(db, clock);
    expect(items.map((item) => item.id)).toEqual([last.id, pending.id, first.id]);
    expect(items.map((item) => item.dilemmaText)).toEqual(['Último', 'Pendiente', 'Primero']);
  });

  it('devuelve exactamente las claves del DTO cerrado (D3) y ningún texto sellado', async () => {
    await seed({ klass: 'ventana', barbell: true, assumptions: [['key', 'broken'], ['secondary', 'intact']] });
    const [item] = await listActiveDecisions(db, clock);
    expect(Object.keys(item).sort()).toEqual(
      ['checkinDue', 'chosenOption', 'dilemmaText', 'hasBarbell', 'id', 'reversibilityClass', 'validity'].sort(),
    );
    expect(Object.keys(item.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    expect(item).toMatchObject({
      dilemmaText: 'Mi Dilema',
      chosenOption: { description: 'Cambiar', isStatusQuo: false },
      reversibilityClass: 'ventana',
      validity: 'stale',
      hasBarbell: true,
    });
    const json = JSON.stringify(item);
    Object.values(SENTINELS).forEach((sentinel) => expect(json).not.toContain(sentinel));
  });

  it('deriva la Validez de los Supuestos, marca statu quo y hasBarbell=false sin Barbell', async () => {
    const fresh = await seed();
    const aging = await seed({ assumptions: [['key', 'intact'], ['secondary', 'broken']], statusQuo: true });
    const items = await listActiveDecisions(db, clock);
    const byId = new Map(items.map((item) => [item.id, item]));
    expect(byId.get(fresh.id)).toMatchObject({ validity: 'fresh', hasBarbell: false });
    expect(byId.get(aging.id)).toMatchObject({
      validity: 'aging',
      chosenOption: { description: 'Seguir igual', isStatusQuo: true },
    });
  });

  it('sin Decisiones devuelve []', async () => {
    await repos.dilemmas.create({ text: 'Sin comprometer', language: 'es' });
    await expect(listActiveDecisions(db, clock)).resolves.toEqual([]);
  });

  it('no escribe en la base', async () => {
    await seed();
    const run = jest.spyOn(db, 'run');
    const exec = jest.spyOn(db, 'exec');
    await listActiveDecisions(db, clock);
    expect(run).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });
});

describe('checkinDue (checkin-reminders, D2/D3/D9)', () => {
  it('false antes de 14 días, true justo a los 14 días desde el compromiso', async () => {
    const decision = await seed();
    clock.advanceBy(14 * DAY_MS - 1);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
    clock.advanceBy(1);
    expect((await listActiveDecisions(db, clock))[0]).toMatchObject({ id: decision.id, checkinDue: true });
  });

  it('el último Check-in (también sin cambios) es el ancla', async () => {
    const decision = await seed();
    clock.advanceBy(10 * DAY_MS);
    await createCheckinRepository(db, clock).insert({
      decisionId: decision.id,
      completedAt: clock.now().getTime(),
      changedCount: 0,
    });
    clock.advanceBy(5 * DAY_MS);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
    clock.advanceBy(9 * DAY_MS);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(true);
  });

  it('pending_review nunca tiene Check-in pendiente (D3)', async () => {
    await seed({ status: 'pending_review' });
    clock.advanceBy(40 * DAY_MS);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
  });

  it('una Decisión active con Resultado Real registrado no tiene Check-in pendiente (D3)', async () => {
    const decision = await seed();
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      clock.now().getTime(),
      review.id,
    ]);
    clock.advanceBy(20 * DAY_MS);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
  });
});

describe('countByValidity', () => {
  it('cuenta enteros por Validez, con ceros', () => {
    expect(countByValidity([])).toEqual({ fresh: 0, aging: 0, stale: 0 });
    expect(countByValidity([{ validity: 'stale' }, { validity: 'fresh' }, { validity: 'stale' }])).toEqual({
      fresh: 1,
      aging: 0,
      stale: 2,
    });
  });
});
