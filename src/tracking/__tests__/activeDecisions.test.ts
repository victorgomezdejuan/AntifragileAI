import type { AssumptionState, AssumptionWeight, DecisionStatus, ReversibilityClass, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { createCheckinRepository, createReevaluationRepository } from '@/db';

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
  criterion: 'SENTINEL-CRITERION',
  lMax: 'SENTINEL-LMAX',
  preMortem: 'SENTINEL-PREMORTEM',
  containment: 'SENTINEL-CONTAINMENT',
  safe: 'SENTINEL-SAFE',
  bet: 'SENTINEL-BET',
  assumption: 'SENTINEL-ASSUMPTION',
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
  it('lists only active and pending_review (D1)', () => {
    expect(ACTIVE_DECISION_STATUSES).toEqual(['active', 'pending_review']);
  });

  it('includes active and pending_review, excludes reviewed/archived/reverted and sorts by committed_at desc', async () => {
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

  it('returns exactly the closed DTO keys (D3) and no sealed text', async () => {
    await seed({ klass: 'ventana', barbell: true, assumptions: [['key', 'broken'], ['secondary', 'intact']] });
    const [item] = await listActiveDecisions(db, clock);
    expect(Object.keys(item).sort()).toEqual(
      ['checkinDue', 'chosenOption', 'dilemmaText', 'hasBarbell', 'id', 'reevaluation', 'reversibilityClass', 'validity'].sort(),
    );
    expect(Object.keys(item.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    expect(item).toMatchObject({
      dilemmaText: 'Mi Dilema',
      chosenOption: { description: 'Cambiar', isStatusQuo: false },
      reversibilityClass: 'ventana',
      validity: 'stale',
      hasBarbell: true,
      reevaluation: 'pending',
    });
    const json = JSON.stringify(item);
    Object.values(SENTINELS).forEach((sentinel) => expect(json).not.toContain(sentinel));
  });

  it('derives Validity from the Assumptions, marks status quo and hasBarbell=false without Barbell', async () => {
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

  it('without Decisions returns []', async () => {
    await repos.dilemmas.create({ text: 'Sin comprometer', language: 'es' });
    await expect(listActiveDecisions(db, clock)).resolves.toEqual([]);
  });

  it('does not write to the database', async () => {
    await seed();
    const run = jest.spyOn(db, 'run');
    const exec = jest.spyOn(db, 'exec');
    await listActiveDecisions(db, clock);
    expect(run).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });
});

describe('checkinDue (checkin-reminders, D2/D3/D9)', () => {
  it('false before 14 days, true exactly 14 days after the commitment', async () => {
    const decision = await seed();
    clock.advanceBy(14 * DAY_MS - 1);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
    clock.advanceBy(1);
    expect((await listActiveDecisions(db, clock))[0]).toMatchObject({ id: decision.id, checkinDue: true });
  });

  it('the last Check-in (unchanged ones too) is the anchor', async () => {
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

  it('pending_review never has a due Check-in (D3)', async () => {
    await seed({ status: 'pending_review' });
    clock.advanceBy(40 * DAY_MS);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
  });

  it('an active Decision with a recorded Actual Outcome has no due Check-in (D3)', async () => {
    const decision = await seed();
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      clock.now().getTime(),
      review.id,
    ]);
    clock.advanceBy(20 * DAY_MS);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(false);
  });
});

describe('checkinDue with the Review due (blind-review-record, D7)', () => {
  it('an active Decision with the Review due has no due Check-in even though its status is still active', async () => {
    const decision = await seed();
    await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
    clock.advanceBy(30 * DAY_MS - 1);
    expect((await listActiveDecisions(db, clock))[0].checkinDue).toBe(true);
    clock.advanceBy(1);
    expect((await listActiveDecisions(db, clock))[0]).toMatchObject({ id: decision.id, checkinDue: false });
  });
});

describe('reevaluation (stale-reevaluation, D8)', () => {
  const insert = (decisionId: number, action: 'maintain' | 'reopen', dilemmaId: number | null, at: number) =>
    createReevaluationRepository(db, clock).insert({
      decisionId,
      action,
      justification: action === 'maintain' ? 'SENTINEL-JUSTIFICATION' : null,
      dilemmaId,
      createdAt: at,
    });

  it('none if not Stale; pending if Stale without answers', async () => {
    const fresh = await seed();
    const aging = await seed({ assumptions: [['key', 'weakened'], ['secondary', 'broken']] });
    const stale = await seed({ assumptions: [['key', 'broken']] });
    const pendingReview = await seed({ status: 'pending_review', assumptions: [['key', 'broken']] });
    const byId = new Map((await listActiveDecisions(db, clock)).map((item) => [item.id, item.reevaluation]));
    expect(byId.get(fresh.id)).toBe('none');
    expect(byId.get(aging.id)).toBe('none');
    expect(byId.get(stale.id)).toBe('pending');
    expect(byId.get(pendingReview.id)).toBe('pending');
  });

  it('the last recorded answer: maintained or reopened (without the justification in the DTO)', async () => {
    const decision = await seed({ assumptions: [['key', 'broken']] });
    await insert(decision.id, 'maintain', null, 10);
    let [item] = await listActiveDecisions(db, clock);
    expect(item.reevaluation).toBe('maintained');
    expect(JSON.stringify(item)).not.toContain('SENTINEL-JUSTIFICATION');
    const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decision.id });
    await insert(decision.id, 'reopen', linked.id, 20);
    [item] = await listActiveDecisions(db, clock);
    expect(item.reevaluation).toBe('reopened');
    await insert(decision.id, 'maintain', null, 30);
    [item] = await listActiveDecisions(db, clock);
    expect(item.reevaluation).toBe('maintained');
  });

  it('none if the Stale Decision already has a recorded Actual Outcome', async () => {
    const decision = await seed({ assumptions: [['key', 'broken']] });
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      clock.now().getTime(),
      review.id,
    ]);
    expect((await listActiveDecisions(db, clock))[0].reevaluation).toBe('none');
  });
});

describe('countByValidity', () => {
  it('counts integers per Validity, with zeros', () => {
    expect(countByValidity([])).toEqual({ fresh: 0, aging: 0, stale: 0 });
    expect(countByValidity([{ validity: 'stale' }, { validity: 'fresh' }, { validity: 'stale' }])).toEqual({
      fresh: 1,
      aging: 0,
      stale: 2,
    });
  });
});
