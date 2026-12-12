/// <reference types="node" />
// assumption-checkin: transiciones del Supuesto (D1), Decisiones que admiten Check-in (D2), DTO
// cerrado (D3), escritura guardada en una transacción con historial (D4), errores con código (D5) y
// Validez siempre derivada, nunca persistida ni editable (escenario 8).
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
  criterion: 'CENTINELA-CRITERIO',
  lMax: 'CENTINELA-LMAX',
  preMortem: 'CENTINELA-PREMORTEM',
  containment: 'CENTINELA-CONTENCION',
  safe: 'CENTINELA-SEGURA',
  bet: 'CENTINELA-APUESTA',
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
  // Insertados en orden inverso de `position` para comprobar el orden de lectura.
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
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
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

  it('los estados del selector son los tres del dominio, en orden', () => {
    expect(ASSUMPTION_STATES).toEqual(['intact', 'weakened', 'broken']);
  });
});

describe('loadCheckin (D2, D3)', () => {
  it('devuelve exactamente las claves del DTO cerrado, Supuestos por position y ningún texto sellado', async () => {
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

  it('admite pending_review sin Resultado Real', async () => {
    const { decisionId } = await seed({ status: 'pending_review' });
    expect((await loadCheckin(db, decisionId)).status).toBe('ready');
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('una Decisión %s no está disponible y no trae datos', async (status) => {
    const { decisionId } = await seed({ status });
    expect(await loadCheckin(db, decisionId)).toEqual({ status: 'unavailable' });
  });

  it('una Decisión pending_review con Resultado Real registrado no está disponible', async () => {
    const { decisionId } = await seed({ status: 'pending_review', recorded: true });
    expect(await loadCheckin(db, decisionId)).toEqual({ status: 'unavailable' });
  });

  it('un id inexistente es not_found', async () => {
    expect(await loadCheckin(db, 999)).toEqual({ status: 'not_found' });
  });

  it('no escribe en la base', async () => {
    const { decisionId } = await seed();
    const run = jest.spyOn(db, 'run');
    const exec = jest.spyOn(db, 'exec');
    await loadCheckin(db, decisionId);
    expect(run).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });
});

describe('saveCheckin (D4, D5)', () => {
  it('escenario 1: la Validez derivada de lo guardado sigue la tabla', async () => {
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

  it('escenario 2: Clave Roto deja el Supuesto broken, una fila de historial checkin y Validez STALE', async () => {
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
    // No toca la Decisión.
    expect((await repos.decisions.getById(decisionId))?.updatedAt).toBe(FIXED_NOW.getTime());
  });

  it('escenario 3: varios cambios en una transacción con el mismo changed_at; sin fila para lo no cambiado', async () => {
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

  it.each(['intact', 'weakened'] as const)('escenario 4: broken -> %s es invalid_transition y no escribe nada', async (to) => {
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

  it('escenario 5: lista vacía o solo cambios a mismo estado es empty', async () => {
    const { decisionId, ids } = await seed();
    await expectCode(saveCheckin(db, clock, decisionId, []), 'empty');
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'intact' }]), 'empty');
    expect(await history()).toEqual([]);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('escenario 6: una Decisión %s es not_in_progress', async (status) => {
    const { decisionId, ids } = await seed({ status });
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'weakened' }]), 'not_in_progress');
    expect(await states(decisionId)).toEqual(['intact', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('escenario 6: pending_review con Resultado Real es not_in_progress; id inexistente es not_found', async () => {
    const { decisionId, ids } = await seed({ status: 'pending_review', recorded: true });
    await expectCode(saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'weakened' }]), 'not_in_progress');
    await expectCode(saveCheckin(db, clock, 999, [{ assumptionId: ids[0], state: 'weakened' }]), 'not_found');
    expect(await history()).toEqual([]);
  });

  it('escenario 7: un Supuesto de otra Decisión es invalid_input y nada cambia', async () => {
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

  it('escenario 7: un conflicto de estado en el segundo cambio es state_conflict con ROLLBACK de todo', async () => {
    const { decisionId, ids } = await seed();
    // Simula que el segundo Supuesto cambió entre la lectura y el UPDATE: la lectura lo ve `intact`
    // pero en la base ya está `weakened`.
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

  it('valida la entrada antes de abrir la transacción: ids repetidos o estados desconocidos son invalid_input', async () => {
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

  it('los errores llevan solo código e id numérico, nunca texto del usuario', async () => {
    const { decisionId, ids } = await seed({ assumptions: [['key', 'broken'], ['secondary', 'intact']] });
    const error = await expectCode(
      saveCheckin(db, clock, decisionId, [{ assumptionId: ids[0], state: 'intact' }]),
      'invalid_transition',
    );
    expect(error.message).toBe(`checkin_failed: invalid_transition (${decisionId})`);
    expect(error.message).not.toContain('Supuesto');
  });

  it('acepta solo { assumptionId, state }: un campo validity extra se ignora y no se persiste en ningún sitio', async () => {
    const { decisionId, ids } = await seed();
    await saveCheckin(db, clock, decisionId, [
      { assumptionId: ids[1], state: 'weakened', validity: 'fresh' } as unknown as { assumptionId: number; state: AssumptionState },
    ]);
    expect(await validityOf(decisionId)).toBe('aging');
  });
});

describe('registro de Check-in (checkin-reminders, D1/D8)', () => {
  const checkinRows = () =>
    db.getAll<{ decision_id: number; completed_at: number; changed_count: number }>(
      'SELECT decision_id, completed_at, changed_count FROM checkin ORDER BY id',
    );

  it('saveCheckin inserta una fila checkin con el número de cambios y el mismo instante que el historial', async () => {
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

  it('saveCheckin sin cambios (empty) o con error no deja fila checkin', async () => {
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

  it('si la fila checkin no se escribe, saveCheckin es state_conflict con ROLLBACK de los cambios de estado', async () => {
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

  it('recordUnchangedCheckin inserta changed_count 0 en una transacción sin tocar los Supuestos', async () => {
    const { decisionId } = await seed();
    clock.advanceBy(5 * DAY_MS);
    const exec = jest.spyOn(db, 'exec');
    await expect(recordUnchangedCheckin(db, clock, decisionId)).resolves.toEqual({ completedAt: clock.now().getTime() });
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
    expect(await checkinRows()).toEqual([{ decision_id: decisionId, completed_at: clock.now().getTime(), changed_count: 0 }]);
    expect(await states(decisionId)).toEqual(['intact', 'intact']);
    expect(await history()).toEqual([]);
  });

  it('recordUnchangedCheckin admite pending_review sin Resultado Real', async () => {
    const { decisionId } = await seed({ status: 'pending_review' });
    await recordUnchangedCheckin(db, clock, decisionId);
    expect(await checkinRows()).toHaveLength(1);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('recordUnchangedCheckin con una Decisión %s es not_in_progress', async (status) => {
    const { decisionId } = await seed({ status });
    await expectCode(recordUnchangedCheckin(db, clock, decisionId), 'not_in_progress');
    expect(await checkinRows()).toEqual([]);
  });

  it('recordUnchangedCheckin con Resultado Real es not_in_progress; id inexistente es not_found', async () => {
    const { decisionId } = await seed({ status: 'pending_review', recorded: true });
    await expectCode(recordUnchangedCheckin(db, clock, decisionId), 'not_in_progress');
    await expectCode(recordUnchangedCheckin(db, clock, 999), 'not_found');
    expect(await checkinRows()).toEqual([]);
  });
});

describe('Validez nunca persistida ni editable (escenario 8)', () => {
  it('ninguna tabla tiene una columna de Validez', async () => {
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

  // Solo el identificador inglés: el comentario de `records.ts` explica en español que la Validez es derivada.
  it('el código de producción de src/db/ no contiene "validity"', () => {
    const dbDir = path.resolve(__dirname, '../../db');
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(full);
        return /\.tsx?$/.test(entry.name) ? [full] : [];
      });
    const files = walk(dbDir);
    expect(files.length).toBeGreaterThan(5);
    const hits = files.filter((file) => /validity/i.test(fs.readFileSync(file, 'utf8')));
    expect(hits.map((file) => path.relative(dbDir, file))).toEqual([]);
  });
});
