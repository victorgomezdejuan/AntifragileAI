// decision-delete (D1–D8): deleting a Decision deletes its Dilemma and every dependent row in one
// transaction (no `committed` Dilemma left without a Decision); any status is deletable; reminders
// `checkin-<id>`/`review-<id>` are cancelled best effort after the commit; Calibration drops the
// deleted revealed Review; reopen interplay in both directions; errors carry only code and id.
import { loadCalibration } from '@/calibration';
import { createAssumptionRepository, type SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { listActiveDecisions, loadReevaluation, reopenDecision } from '@/tracking';

import { deleteDecision } from '../delete';
import { HistoryError } from '../errors';
import { listDecisionHistory } from '../history';
import { seedHistoryDecision, type HistorySeedState } from '../testing/seedHistory';

let db: SqlDatabase;
let clock: FixedClock;
let repos: ReturnType<typeof repositories>;
let scheduler: FakeNotificationScheduler;
let T: number;

const TABLES = [
  'dilemma',
  'option',
  'option_facts',
  'evaluation_explanation',
  'decision',
  'assumption',
  'assumption_change',
  'checkin',
  'blind_review',
  'reevaluation',
] as const;

beforeEach(async () => {
  ({ db, clock, repos } = await migratedDatabase());
  T = clock.now().getTime();
  scheduler = createFakeNotificationScheduler('granted');
});

afterEach(async () => {
  await db.close();
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

const counts = async () => {
  const result: Record<string, number | undefined> = {};
  for (const table of TABLES) result[table] = await count(table);
  return result;
};

const snapshot = async () => {
  const result: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    result[table] = await db.getAll(`SELECT * FROM ${table} ORDER BY rowid`);
  }
  return result;
};

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof HistoryError ? error.code : error;
  }
  return 'resolved';
};

/** Adds Facts, explanation cache, a Check-in (with an Assumption change) to a seeded in-progress Decision. */
async function enrich(decisionId: number) {
  const decision = (await repos.decisions.getById(decisionId))!;
  for (const option of await repos.options.listByDilemma(decision.dilemmaId)) {
    await db.run(
      `INSERT INTO option_facts (option_id, reversibility, ruin_risk, ruin_domains_json, l_max_text, upside_text, updated_at)
       VALUES (?, 'yes', 0, '[]', 'L', '', ?)`,
      [option.id, T],
    );
  }
  await db.run(
    `INSERT INTO evaluation_explanation (dilemma_id, facts_confirmed_at, language, engine_version, state, updated_at)
     VALUES (?, ?, 'es', '0.0.0-test', 'requested', ?)`,
    [decision.dilemmaId, T, T],
  );
  const [key] = await repos.assumptions.listByDecision(decisionId);
  await createAssumptionRepository(db, clock).changeState({
    assumptionId: key.id,
    decisionId,
    from: 'intact',
    to: 'weakened',
    source: 'checkin',
    changedAt: T + DAY_MS,
  });
  await db.run('INSERT INTO checkin (decision_id, completed_at, changed_count) VALUES (?, ?, 1)', [decisionId, T + DAY_MS]);
}

describe('deleteDecision (D1/D3/D6)', () => {
  it('scenario 1: deletes an active Decision and its Dilemma with every dependent row; reminders of only that Decision cancelled', async () => {
    const keep = await seedHistoryDecision(db, { state: 'active', committedAt: T, dilemma: 'Keep' });
    await enrich(keep);
    const afterKeep = await counts();
    const id = await seedHistoryDecision(db, { state: 'active', committedAt: T + DAY_MS, dilemma: 'Target' });
    await enrich(id);
    for (const table of TABLES.filter((t) => t !== 'reevaluation')) {
      expect([table, await count(table)]).not.toEqual([table, afterKeep[table]]);
    }
    const dilemmaId = (await repos.decisions.getById(id))!.dilemmaId;
    for (const reminder of [`checkin-${id}`, `review-${id}`, `checkin-${keep}`, `review-${keep}`, 'other-1']) {
      scheduler.schedule(reminder);
    }

    await expect(deleteDecision(db, clock, id, scheduler)).resolves.toBeUndefined();

    expect(await counts()).toEqual(afterKeep);
    expect(await repos.decisions.getById(id)).toBeNull();
    expect(await repos.dilemmas.getById(dilemmaId)).toBeNull();
    expect(await count("dilemma d WHERE d.status = 'committed' AND NOT EXISTS (SELECT 1 FROM decision x WHERE x.dilemma_id = d.id)")).toBe(0);
    expect(scheduler.scheduled().sort()).toEqual([`checkin-${keep}`, 'other-1', `review-${keep}`].sort());
    expect((await listDecisionHistory(db)).current.map((s) => s.decisionId)).toEqual([keep]);
    expect((await listActiveDecisions(db, clock)).map((s) => s.id)).toEqual([keep]);
  });

  it.each(['active', 'pending_review', 'reverted', 'reviewed', 'revealed', 'reverted_revealed', 'archived'] satisfies HistorySeedState[])(
    'D3: a %s Decision is deletable (Decision, Dilemma and Review gone)',
    async (state) => {
      const id = await seedHistoryDecision(db, { state, committedAt: T });
      await expect(deleteDecision(db, clock, id, scheduler)).resolves.toBeUndefined();
      expect(await counts()).toEqual(Object.fromEntries(TABLES.map((t) => [t, 0])));
    },
  );

  it('scenario 2: deleting a revealed Decision drops it from Calibration (n 2 → 1, remaining values)', async () => {
    const first = await seedHistoryDecision(db, { state: 'revealed', committedAt: T, fulfillment: 'met' });
    const second = await seedHistoryDecision(db, { state: 'revealed', committedAt: T + DAY_MS, fulfillment: 'not_met' });
    expect(await loadCalibration(db)).toMatchObject({ status: 'ready', reviewCount: 2 });

    await deleteDecision(db, clock, first, scheduler);
    const after = await loadCalibration(db);

    // Reference: a database holding only the remaining Review gives the same Calibration.
    const ref = await migratedDatabase();
    await seedHistoryDecision(ref.db, { state: 'revealed', committedAt: T + DAY_MS, fulfillment: 'not_met' });
    expect(after).toEqual(await loadCalibration(ref.db));
    expect(after).toMatchObject({ status: 'ready', reviewCount: 1 });
    await ref.db.close();
    expect((await listDecisionHistory(db)).current.map((s) => s.decisionId)).toEqual([second]);
  });

  it('review-process-reflection: deleting a revealed or archived Decision cascades to its Process Reflection (others kept)', async () => {
    const keep = await seedHistoryDecision(db, { state: 'revealed', committedAt: T, dilemma: 'Keep' });
    const revealed = await seedHistoryDecision(db, { state: 'revealed', committedAt: T + DAY_MS });
    const archived = await seedHistoryDecision(db, { state: 'reverted_revealed', committedAt: T + 2 * DAY_MS });
    for (const id of [keep, revealed, archived]) {
      await expect(
        repos.reflections.insert(id, { alternatives: 'Pudo salir peor', attribution: 'mixed', nextTime: null }, T + 40 * DAY_MS),
      ).resolves.toBe(true);
    }
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [archived]);

    await deleteDecision(db, clock, revealed, scheduler);
    await deleteDecision(db, clock, archived, scheduler);

    expect(await db.getAll('SELECT decision_id FROM process_reflection')).toEqual([{ decision_id: keep }]);
  });

  it('a reminder-cancel failure does not fail the deletion (D6)', async () => {
    const id = await seedHistoryDecision(db, { state: 'active', committedAt: T });
    const cancel = jest.spyOn(scheduler, 'cancel').mockRejectedValue(new Error('boom'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(deleteDecision(db, clock, id, scheduler)).resolves.toBeUndefined();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(await repos.decisions.getById(id)).toBeNull();
    for (const [message] of warn.mock.calls) expect(message).toBe('[history] reminder_cancel_failed');
    warn.mockRestore();
  });
});

describe('deleteDecision errors (D8)', () => {
  it('missing, non-integer or NaN id → not_found, nothing written, no reminder touched', async () => {
    await seedHistoryDecision(db, { state: 'active', committedAt: T });
    scheduler.schedule('checkin-999');
    const before = await snapshot();
    expect(await codeOf(deleteDecision(db, clock, 999, scheduler))).toBe('not_found');
    expect(await codeOf(deleteDecision(db, clock, 1.5, scheduler))).toBe('not_found');
    expect(await codeOf(deleteDecision(db, clock, Number.NaN, scheduler))).toBe('not_found');
    expect(await snapshot()).toEqual(before);
    expect(scheduler.scheduled()).toEqual(['checkin-999']);
  });

  it('a Decision whose Dilemma is not committed → state_conflict, nothing written; the error carries only code and id', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'SECRET', language: 'es', status: 'evaluated' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SECRET', isStatusQuo: true });
    const decision = await repos.decisions.create(canicaDecision(dilemma.id, option.id));
    scheduler.schedule(`checkin-${decision.id}`);
    const before = await snapshot();
    const error = await deleteDecision(db, clock, decision.id, scheduler).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HistoryError);
    expect((error as HistoryError).code).toBe('state_conflict');
    expect((error as Error).message).toBe(`history_failed: state_conflict (${decision.id})`);
    expect(await snapshot()).toEqual(before);
    expect(scheduler.scheduled()).toEqual([`checkin-${decision.id}`]);
  });

  it('a DB failure inside the transaction rolls back: Decision and Dilemma remain', async () => {
    const id = await seedHistoryDecision(db, { state: 'active', committedAt: T });
    scheduler.schedule(`checkin-${id}`);
    const before = await snapshot();
    const run = db.run.bind(db);
    const spy = jest.spyOn(db, 'run').mockImplementation(async (sql, params) => {
      if (/^\s*DELETE FROM dilemma/i.test(sql)) {
        await run('DELETE FROM decision WHERE id = ?', [id]);
        throw new Error('disk I/O error');
      }
      return run(sql, params);
    });
    await expect(deleteDecision(db, clock, id, scheduler)).rejects.toThrow('disk I/O error');
    spy.mockRestore();
    expect(await snapshot()).toEqual(before);
    expect(scheduler.scheduled()).toEqual([`checkin-${id}`]);
  });
});

describe('scenario 5: reopened Decisions (D4/D5)', () => {
  /** Stale active Decision X reopened into the Draft R. */
  async function reopened() {
    const x = await seedHistoryDecision(db, { state: 'active', committedAt: T, dilemma: 'X' });
    const [key] = await repos.assumptions.listByDecision(x);
    await createAssumptionRepository(db, clock).changeState({
      assumptionId: key.id,
      decisionId: x,
      from: 'intact',
      to: 'broken',
      source: 'checkin',
      changedAt: T + DAY_MS,
    });
    clock.set(new Date(T + 2 * DAY_MS));
    const { dilemmaId } = await reopenDecision(db, clock, x);
    return { x, r: dilemmaId };
  }

  it('D4: deleting X keeps R (now standalone, replacesDecisionId = null)', async () => {
    const { x, r } = await reopened();
    const before = (await repos.dilemmas.getById(r))!;
    expect(before.replacesDecisionId).toBe(x);

    await deleteDecision(db, clock, x, scheduler);

    expect(await repos.dilemmas.getById(r)).toEqual({ ...before, replacesDecisionId: null });
    expect(await repos.options.listByDilemma(r)).toHaveLength(1);
    expect(await count('reevaluation')).toBe(0);
  });

  it('D5: deleting Y (Decision of the committed R) keeps X, nulls its reopen row and lets X be reopened again', async () => {
    const { x, r } = await reopened();
    await db.run("UPDATE dilemma SET status = 'committed' WHERE id = ?", [r]);
    const [rOption] = await repos.options.listByDilemma(r);
    const y = await repos.decisions.create(canicaDecision(r, rOption.id));
    const xBefore = await repos.decisions.getById(x);

    await deleteDecision(db, clock, y.id, scheduler);

    expect(await repos.dilemmas.getById(r)).toBeNull();
    expect(await repos.decisions.getById(x)).toEqual(xBefore);
    expect(
      await db.getAll('SELECT action, dilemma_id FROM reevaluation WHERE decision_id = ?', [x]),
    ).toEqual([{ action: 'reopen', dilemma_id: null }]);
    expect(await repos.dilemmas.getActiveReplacement(x)).toBeNull();
    const view = await loadReevaluation(db, x);
    expect(view).toMatchObject({ status: 'ready', view: { lastAction: 'reopen', linkedDilemma: null } });
    clock.set(new Date(T + 3 * DAY_MS));
    await expect(reopenDecision(db, clock, x)).resolves.toEqual({ dilemmaId: expect.any(Number) });
  });
});
