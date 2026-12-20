/// <reference types="node" />
// assumption-checkin: Assumption transitions (D1), Decisions that admit a Check-in (D2), closed DTO
// (D3), guarded write in one transaction with history (D4), errors with a code (D5) and Validity
// always derived, never persisted or editable (scenario 8).
import fs from 'fs';
import path from 'path';

import type { AssumptionState, AssumptionWeight, DecisionStatus, ReversibilityClass, SqlDatabase } from '@/db';
import { canicaDecision, FIXED_NOW, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';

import {
  ASSUMPTION_STATES,
  isAllowedTransition,
  loadCheckin,
  recordUnchangedCheckin,
  saveCheckin,
  type CheckinView,
} from '../checkin';
import { CheckinError } from '../errors';
import { deriveValidity } from '../validity';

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
};

async function seed(
  opts: {
    status?: DecisionStatus;
    klass?: ReversibilityClass;
    assumptions?: [AssumptionWeight, AssumptionState][];
    recorded?: boolean;
  } = {},
) {
  const dilemma = await repos.dilemmas.create({ text: 'Mi Dilema', language: 'es', status: 'committed' });
  await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'Seguir igual', isStatusQuo: true });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Cambiar', isStatusQuo: false });
  const ventana = opts.klass === 'ventana';
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    reversibilityClass: opts.klass ?? 'canica',
    successCriterion: SENTINELS.criterion,
    initialConfidence: 73,
    lMax: SENTINELS.lMax,
    preMortem: ventana ? SENTINELS.preMortem : null,
    containmentPlan: ventana ? SENTINELS.containment : null,
    barbellSafe: SENTINELS.safe,
    barbellBet: SENTINELS.bet,
    status: opts.status ?? 'active',
  });
  const specs = opts.assumptions ?? [
    ['key', 'intact'],
    ['secondary', 'intact'],
  ];
  // Inserted in reverse `position` order to check the read order.
  const ids: number[] = new Array(specs.length);
  for (let position = specs.length - 1; position >= 0; position -= 1) {
    const [weight, state] = specs[position];
    const created = await repos.assumptions.create({
      decisionId: decision.id,
      position,
      text: `Supuesto ${position + 1}`,
      weight,
      state,
    });
    ids[position] = created.id;
  }
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: FIXED_NOW.getTime() + 30 * DAY_MS });
  if (opts.recorded) {
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      FIXED_NOW.getTime() + 31 * DAY_MS,
      review.id,
    ]);
  }
  return { decisionId: decision.id, ids };
}

const states = async (decisionId: number) =>
  (await repos.assumptions.listByDecision(decisionId)).map((a) => a.state);
const history = () =>
  db.getAll<{ assumption_id: number; from_state: string; to_state: string; source: string; changed_at: number }>(
    'SELECT assumption_id, from_state, to_state, source, changed_at FROM assumption_change ORDER BY id',
  );
const validityOf = async (decisionId: number) =>
  deriveValidity((await repos.assumptions.listByDecision(decisionId)).map(({ weight, state }) => ({ weight, state })));

async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CheckinError);
  expect((error as CheckinError).code).toBe(code);
  return error as CheckinError;
}

describe('isAllowedTransition (D1)', () => {
  it.each([
    ['intact', 'intact', false],
    ['intact', 'weakened', true],
    ['intact', 'broken', true],
    ['weakened', 'intact', true],
    ['weakened', 'weakened', false],
    ['weakened', 'broken', true],
    ['broken', 'intact', false],
    ['broken', 'weakened', false],
    ['broken', 'broken', false],
  ] as const)('%s -> %s = %s', (from, to, allowed) => {
    expect(isAllowedTransition(from, to)).toBe(allowed);
  });

  it('the selector states are the three domain ones, in order', () => {
    expect(ASSUMPTION_STATES).toEqual(['intact', 'weakened', 'broken']);
  });
});

describe('loadCheckin (D2, D3)', () => {
  it('returns exactly the closed DTO keys, Assumptions by position and no sealed text', async () => {
    const { decisionId, ids } = await seed({
      klass: 'ventana',
      assumptions: [
        ['key', 'intact'],
        ['secondary', 'weakened'],
        ['secondary', 'broken'],
      ],
    });
    const result = await loadCheckin(db, decisionId);
    expect(result.status).toBe('ready');
    const view = (result as { view: CheckinView }).view;
    expect(Object.keys(view).sort()).toEqual(
      ['assumptions', 'chosenOption', 'decisionId', 'dilemmaText', 'reversibilityClass'].sort(),
    );
    expect(Object.keys(view.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    view.assumptions.forEach((a) => expect(Object.keys(a).sort()).toEqual(['id', 'position', 'state', 'text', 'weight']));
    expect(view).toEqual({
      decisionId,
      dilemmaText: 'Mi Dilema',
      chosenOption: { description: 'Cambiar', isStatusQuo: false },
      reversibilityClass: 'ventana',
      assumptions: [
        { id: ids[0], position: 0, text: 'Supuesto 1', weight: 'key', state: 'intact' },
        { id: ids[1], position: 1, text: 'Supuesto 2', weight: 'secondary', state: 'weakened' },
        { id: ids[2], position: 2, text: 'Supuesto 3', weight: 'secondary', state: 'broken' },
      ],
    });
    const json = JSON.stringify(result);
    Object.values(SENTINELS).forEach((sentinel) => expect(json).not.toContain(sentinel));
    expect(json).not.toContain('73');
    expect(json).not.toContain('%');
  });

  it('admits pending_review without an Actual Outcome', async () => {
    const { decisionId } = await seed({ status: 'pending_review' });
    expect((await loadCheckin(db, decisionId)).status).toBe('ready');
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('a %s Decision is not available and carries no data', async (status) => {
    const { decisionId } = await seed({ status });
    expect(await loadCheckin(db, decisionId)).toEqual({ status: 'unavailable' });
  });

  it('a pending_review Decision with a recorded Actual Outcome is not available', async () => {
    const { decisionId } = await seed({ status: 'pending_review', recorded: true });
    expect(await loadCheckin(db, decisionId)).toEqual({ status: 'unavailable' });
  });

  it('a missing id is not_found', async () => {
    expect(await loadCheckin(db, 999)).toEqual({ status: 'not_found' });
  });

  it('does not write to the database', async () => {
    const { decisionId } = await seed();
    const run = jest.spyOn(db, 'run');
    const exec = jest.spyOn(db, 'exec');
    await loadCheckin(db, decisionId);
    expect(run).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });
});

describe('saveCheckin (D4, D5)', () => {
  it('scenario 1: the Validity derived from what was saved follows the table', async () => {
    const cases: [[AssumptionState, AssumptionState], string][] = [
      [['intact', 'intact'], 'fresh'],
      [['intact', 'weakened'], 'aging'],
      [['weakened', 'intact'], 'aging'],
      [['intact', 'broken'], 'aging'],
      [['broken', 'intact'], 'stale'],
      [['broken', 'weakened'], 'stale'],
    ];
    for (const [[key, secondary], expected] of cases) {
      const { decisionId, ids } = await seed();
      const changes = [
        { assumptionId: ids[0], state: key },
        { assumptionId: ids[1], state: secondary },
      ].filter((change) => change.state !== 'intact');
      if (changes.length > 0) await saveCheckin(db, clock, decisionId, changes);
      expect(await validityOf(decisionId)).toBe(expected);
    }
  });

  it('scenario 2: Key Broken leaves the Assumption broken, one checkin history row and Validity STALE', async () => {
    const { decisionId, ids } = await seed();
    clock.advanceBy(14 * DAY_MS);
    const now = clock.now().getTime();
    await expect(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'broken' }])).resolves.toEqual({
      changed: 1,
    });
    expect(await states(decisionId)).toEqual(['broken', 'intact']);
    expect((await repos.assumptions.getById(ids[0]))?.updatedAt).toBe(now);
    expect(await history()).toEqual([
      { assumption_id: ids[0], from_state: 'intact', to_state: 'broken', source: 'checkin', changed_at: now },
    ]);
    expect(await validityOf(decisionId)).toBe('stale');
    // Does not touch the Decision.
    expect((await repos.decisions.getById(decisionId))?.updatedAt).toBe(FIXED_NOW.getTime());
  });

  it('scenario 3: several changes in one transaction with the same changed_at; no row for unchanged ones', async () => {
    const { decisionId, ids } = await seed({
      assumptions: [
        ['key', 'intact'],
        ['secondary', 'intact'],
        ['secondary', 'weakened'],
      ],
    });
    const exec = jest.spyOn(db, 'exec');
    await saveCheckin(db, clock, decisionId, [
      { assumptionId: ids[0], state: 'weakened' },
      { assumptionId: ids[1], state: 'intact' },
      { assumptionId: ids[2], state: 'intact' },
    ]);
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
    const rows = await history();
    expect(rows.map((r) => [r.assumption_id, r.from_state, r.to_state])).toEqual([
      [ids[0], 'intact', 'weakened'],
      [ids[2], 'weakened', 'intact'],
    ]);
    expect(new Set(rows.map((r) => r.changed_at)).size).toBe(1);
    expect(await validityOf(decisionId)).toBe('aging');
  });

  it.each(['intact', 'weakened'] as const)('scenario 4: broken -> %s is invalid_transition and writes nothing', async (to) => {
    const { decisionId, ids } = await seed({ assumptions: [['key', 'broken'], ['secondary', 'intact']] });
    await expectCode(
      saveCheckin(db, clock, decisionId, [
        { assumptionId: ids[1], state: 'weakened' },
        { assumptionId: ids[0], state: to },
      ]),
      'invalid_transition',
    );
    expect(await states(decisionId)).toEqual(['broken', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('scenario 5: empty list or only same-state changes is empty', async () => {
    const { decisionId, ids } = await seed();
    await expectCode(saveCheckin(db, clock, decisionId, []), 'empty');
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'intact' }]), 'empty');
    expect(await history()).toEqual([]);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('scenario 6: a %s Decision is not_in_progress', async (status) => {
    const { decisionId, ids } = await seed({ status });
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'weakened' }]), 'not_in_progress');
    expect(await states(decisionId)).toEqual(['intact', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('scenario 6: pending_review with an Actual Outcome is not_in_progress; missing id is not_found', async () => {
    const { decisionId, ids } = await seed({ status: 'pending_review', recorded: true });
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'weakened' }]), 'not_in_progress');
    await expectCode(saveCheckin(db, clock, 999, [{ assumptionId: ids[0], state: 'weakened' }]), 'not_found');
    expect(await history()).toEqual([]);
  });

  it('scenario 7: an Assumption of another Decision is invalid_input and nothing changes', async () => {
    const { decisionId, ids } = await seed();
    const other = await seed();
    await expectCode(
      saveCheckin(db, clock, decisionId, [
        { assumptionId: ids[0], state: 'weakened' },
        { assumptionId: other.ids[0], state: 'weakened' },
      ]),
      'invalid_input',
    );
    expect(await states(decisionId)).toEqual(['intact', 'intact']);
    expect(await states(other.decisionId)).toEqual(['intact', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('scenario 7: a state conflict on the second change is state_conflict with ROLLBACK of everything', async () => {
    const { decisionId, ids } = await seed();
    // Simulates that the second Assumption changed between the read and the UPDATE: the read sees it
    // `intact` but in the database it is already `weakened`.
    await db.run("UPDATE assumption SET state = 'weakened' WHERE id = ?", [ids[1]]);
    const realGetAll = db.getAll.bind(db);
    jest.spyOn(db, 'getAll').mockImplementationOnce(async (sql, params) => {
      const rows = (await realGetAll(sql, params)) as { id: number; state: AssumptionState }[];
      return rows.map((row) => (row.id === ids[1] ? { ...row, state: 'intact' } : row)) as never;
    });
    const exec = jest.spyOn(db, 'exec');
    await expectCode(
      saveCheckin(db, clock, decisionId, [
        { assumptionId: ids[0], state: 'weakened' },
        { assumptionId: ids[1], state: 'broken' },
      ]),
      'state_conflict',
    );
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN IMMEDIATE', 'ROLLBACK']);
    expect(await states(decisionId)).toEqual(['intact', 'weakened']);
    expect(await history()).toEqual([]);
  });

  it('validates the input before opening the transaction: repeated ids or unknown states are invalid_input', async () => {
    const { decisionId, ids } = await seed();
    const exec = jest.spyOn(db, 'exec');
    await expectCode(
      saveCheckin(db, clock, decisionId, [
        { assumptionId: ids[0], state: 'weakened' },
        { assumptionId: ids[0], state: 'broken' },
      ]),
      'invalid_input',
    );
    await expectCode(
      saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'stale' as AssumptionState }]),
      'invalid_input',
    );
    expect(exec).not.toHaveBeenCalled();
  });

  it('errors carry only a code and numeric id, never user text', async () => {
    const { decisionId, ids } = await seed({ assumptions: [['key', 'broken'], ['secondary', 'intact']] });
    const error = await expectCode(
      saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'intact' }]),
      'invalid_transition',
    );
    expect(error.message).toBe(`checkin_failed: invalid_transition (${decisionId})`);
    expect(error.message).not.toContain('Supuesto');
  });

  it('accepts only { assumptionId, state }: an extra validity field is ignored and persisted nowhere', async () => {
    const { decisionId, ids } = await seed();
    await saveCheckin(db, clock, decisionId, [
      { assumptionId: ids[1], state: 'weakened', validity: 'fresh' } as unknown as { assumptionId: number; state: AssumptionState },
    ]);
    expect(await validityOf(decisionId)).toBe('aging');
  });
});

describe('Check-in log (checkin-reminders, D1/D8)', () => {
  const checkinRows = () =>
    db.getAll<{ decision_id: number; completed_at: number; changed_count: number }>(
      'SELECT decision_id, completed_at, changed_count FROM checkin ORDER BY id',
    );

  it('saveCheckin inserts a checkin row with the number of changes and the same instant as the history', async () => {
    const { decisionId, ids } = await seed();
    clock.advanceBy(3 * DAY_MS);
    await saveCheckin(db, clock, decisionId, [
      { assumptionId: ids[0], state: 'weakened' },
      { assumptionId: ids[1], state: 'broken' },
    ]);
    const at = clock.now().getTime();
    expect(await checkinRows()).toEqual([{ decision_id: decisionId, completed_at: at, changed_count: 2 }]);
    expect((await history()).map((r) => r.changed_at)).toEqual([at, at]);
  });

  it('saveCheckin without changes (empty) or with an error leaves no checkin row', async () => {
    const { decisionId, ids } = await seed({ assumptions: [['key', 'broken'], ['secondary', 'intact']] });
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[1], state: 'intact' }]), 'empty');
    await expectCode(
      saveCheckin(db, clock, decisionId, [
        { assumptionId: ids[1], state: 'weakened' },
        { assumptionId: ids[0], state: 'intact' },
      ]),
      'invalid_transition',
    );
    expect(await checkinRows()).toEqual([]);
  });

  it('if the checkin row is not written, saveCheckin is state_conflict with ROLLBACK of the state changes', async () => {
    const { decisionId, ids } = await seed();
    const realRun = db.run.bind(db);
    jest.spyOn(db, 'run').mockImplementation(async (sql, params) =>
      sql.includes('INSERT INTO checkin') ? { changes: 0, lastInsertRowId: 0 } : realRun(sql, params),
    );
    const exec = jest.spyOn(db, 'exec');
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'weakened' }]), 'state_conflict');
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN IMMEDIATE', 'ROLLBACK']);
    expect(await states(decisionId)).toEqual(['intact', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('recordUnchangedCheckin inserts changed_count 0 in one transaction without touching the Assumptions', async () => {
    const { decisionId } = await seed();
    clock.advanceBy(5 * DAY_MS);
    const exec = jest.spyOn(db, 'exec');
    await expect(recordUnchangedCheckin(db, clock, decisionId)).resolves.toEqual({ completedAt: clock.now().getTime() });
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
    expect(await checkinRows()).toEqual([{ decision_id: decisionId, completed_at: clock.now().getTime(), changed_count: 0 }]);
    expect(await states(decisionId)).toEqual(['intact', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('recordUnchangedCheckin admits pending_review without an Actual Outcome', async () => {
    const { decisionId } = await seed({ status: 'pending_review' });
    await recordUnchangedCheckin(db, clock, decisionId);
    expect(await checkinRows()).toHaveLength(1);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('recordUnchangedCheckin with a %s Decision is not_in_progress', async (status) => {
    const { decisionId } = await seed({ status });
    await expectCode(recordUnchangedCheckin(db, clock, decisionId), 'not_in_progress');
    expect(await checkinRows()).toEqual([]);
  });

  it('recordUnchangedCheckin with an Actual Outcome is not_in_progress; missing id is not_found', async () => {
    const { decisionId } = await seed({ status: 'pending_review', recorded: true });
    await expectCode(recordUnchangedCheckin(db, clock, decisionId), 'not_in_progress');
    await expectCode(recordUnchangedCheckin(db, clock, 999), 'not_found');
    expect(await checkinRows()).toEqual([]);
  });
});

describe('Validity never persisted or editable (scenario 8)', () => {
  it('no table has a Validity column', async () => {
    const tables = await db.getAll<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    expect(tables.length).toBeGreaterThan(5);
    for (const { name } of tables) {
      const columns = await db.getAll<{ name: string }>(`PRAGMA table_info("${name}")`);
      expect(columns.length).toBeGreaterThan(0);
      columns.forEach((column) => expect(column.name.toLowerCase()).not.toContain('validity'));
    }
  });

  // Identifiers only: comments are stripped because `records.ts` documents that Validity is derived.
  it('the production code of src/db/ does not contain "validity"', () => {
    const dbDir = path.resolve(__dirname, '../../db');
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(full);
        return /\.tsx?$/.test(entry.name) ? [full] : [];
      });
    const files = walk(dbDir);
    expect(files.length).toBeGreaterThan(5);
    const stripComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const hits = files.filter((file) => /validity/i.test(stripComments(fs.readFileSync(file, 'utf8'))));
    expect(hits.map((file) => path.relative(dbDir, file))).toEqual([]);
  });
});
