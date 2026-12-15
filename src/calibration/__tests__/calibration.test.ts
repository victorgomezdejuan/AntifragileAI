// overconfidence-index: `loadCalibration` sobre `node:sqlite` — solo cuentan las Revisiones
// reveladas (Revertidas incluidas), borrar una Decisión la excluye, nada se cachea y el DTO es
// cerrado (claves exactas, sin ids ni textos).
import type { DecisionStatus, Fulfillment, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';

import { loadCalibration } from '../calibration';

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

const DILEMMA = 'CENTINELA-DILEMA ¿Me mudo?';

type Seed = {
  confidence: number;
  status?: DecisionStatus;
  scheduledInDays?: number;
  recorded?: Fulfillment;
  revealed?: boolean;
};

async function seed({ confidence, status = 'reviewed', scheduledInDays = -1, recorded, revealed = false }: Seed) {
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'CENTINELA-OPCION', isStatusQuo: false });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    successCriterion: 'CENTINELA-CRITERIO',
    initialConfidence: confidence,
    status,
  });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: T + scheduledInDays * DAY_MS });
  if (recorded) {
    await db.run(
      "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'CENTINELA-RESULTADO', fulfillment = ?, unforeseen_shocks_json = '[]' WHERE id = ?",
      [T, recorded, review.id],
    );
    if (revealed) await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [T + 1, review.id]);
  }
  return decision.id;
}

describe('loadCalibration', () => {
  it('sin Revisiones reveladas -> empty', async () => {
    await expect(loadCalibration(db)).resolves.toEqual({ status: 'empty' });
  });

  it('escenario 3: solo cuentan las reveladas; la Revertida cuenta', async () => {
    await seed({ confidence: 99, status: 'active', scheduledInDays: 10 }); // programada
    await seed({ confidence: 99, status: 'pending_review' }); // disponible
    await seed({ confidence: 99, recorded: 'not_met' }); // registrada sin revelar
    await seed({ confidence: 80, recorded: 'met', revealed: true });
    await seed({ confidence: 60, status: 'reverted', recorded: 'partial', revealed: true });

    const view = await loadCalibration(db);
    expect(view).toEqual({
      status: 'ready',
      reviewCount: 2,
      provisional: true,
      confidencePoints: 70,
      fulfillmentPoints: 75,
      indexPoints: -5,
      direction: 'under',
    });
  });

  it('escenario 4: borrar una Decisión revelada la excluye del cálculo (nada se cachea)', async () => {
    const first = await seed({ confidence: 80, recorded: 'met', revealed: true });
    const second = await seed({ confidence: 40, recorded: 'not_met', revealed: true });
    await expect(loadCalibration(db)).resolves.toMatchObject({ reviewCount: 2, confidencePoints: 60, fulfillmentPoints: 50 });

    await expect(repos.decisions.delete(first)).resolves.toBe(true);
    await expect(loadCalibration(db)).resolves.toEqual({
      status: 'ready',
      reviewCount: 1,
      provisional: true,
      confidencePoints: 40,
      fulfillmentPoints: 0,
      indexPoints: 40,
      direction: 'over',
    });

    await repos.decisions.delete(second);
    await expect(loadCalibration(db)).resolves.toEqual({ status: 'empty' });
  });

  it('5 reveladas -> no provisional', async () => {
    for (let i = 0; i < 5; i += 1) await seed({ confidence: 50, recorded: 'partial', revealed: true });
    await expect(loadCalibration(db)).resolves.toMatchObject({ reviewCount: 5, provisional: false, indexPoints: 0, direction: 'none' });
  });

  it('DTO cerrado: claves exactas, sin ids, textos ni fechas; no escribe', async () => {
    await seed({ confidence: 80, recorded: 'met', revealed: true });
    const before = await db.getAll('SELECT * FROM blind_review');
    const decisionsBefore = await db.getAll('SELECT * FROM decision');
    const view = await loadCalibration(db);
    expect(Object.keys(view).sort()).toEqual([
      'confidencePoints',
      'direction',
      'fulfillmentPoints',
      'indexPoints',
      'provisional',
      'reviewCount',
      'status',
    ]);
    expect(JSON.stringify(view)).not.toMatch(/CENTINELA|decisionId|\d{6,}/);
    expect(Object.keys(await loadCalibration(await emptyDb())).sort()).toEqual(['status']);
    expect(await db.getAll('SELECT * FROM blind_review')).toEqual(before);
    expect(await db.getAll('SELECT * FROM decision')).toEqual(decisionsBefore);
  });
});

async function emptyDb() {
  const other = await migratedDatabase();
  extraDbs.push(other.db);
  return other.db;
}
const extraDbs: SqlDatabase[] = [];
afterEach(async () => {
  await Promise.all(extraDbs.splice(0).map((other) => other.close()));
});
