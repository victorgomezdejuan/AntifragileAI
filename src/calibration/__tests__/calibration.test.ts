// overconfidence-index: `loadCalibration` over `node:sqlite` — only revealed Reviews count
// (Reverted included), deleting a Decision excludes it, nothing is cached and the DTO is
// closed (exact keys, no ids or texts).
// calibration-by-exposure: the index per class (Canica, Ventana) and the exposure counts, with the
// Downside Check derived from the sealed L_max size; legacy (pre-v11) and malformed sealed Facts.
import { MIGRATIONS, runMigrations, type ActualLoss, type DecisionStatus, type Fulfillment, type SqlDatabase } from '@/db';
import { migratedDatabase, repositories } from '@/db/testing/fixtures';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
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

const DILEMMA = 'SENTINEL-DILEMMA Should I move?';

type Size = 'low' | 'medium' | 'high' | null | 'malformed' | 'other-option';

type Seed = {
  confidence: number;
  status?: DecisionStatus;
  scheduledInDays?: number;
  recorded?: Fulfillment;
  revealed?: boolean;
  reversibilityClass?: 'canica' | 'ventana';
  /** Sealed L_max size of the chosen Option (`malformed` = invalid JSON, `other-option` = no matching Option). */
  size?: Size;
  loss?: ActualLoss;
  gain?: boolean;
};

function sealedFactsJson(size: Size, optionId: number): string {
  if (size === 'malformed') return '{';
  const id = size === 'other-option' ? optionId + 1000 : optionId;
  const magnitude = size === 'other-option' ? 'low' : size;
  return JSON.stringify({ options: [{ optionId: id, lMax: { boundedness: 'bounded', magnitude } }] });
}

async function seedIn(
  target: SqlDatabase,
  {
    confidence,
    status = 'reviewed',
    scheduledInDays = -1,
    recorded,
    revealed = false,
    reversibilityClass = 'canica',
    size = null,
    loss = 'none',
    gain = false,
  }: Seed,
  { withExposure = true }: { withExposure?: boolean } = {},
) {
  const targetRepos = repositories(target, clock);
  const dilemma = await targetRepos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await targetRepos.options.create({
    dilemmaId: dilemma.id,
    position: 0,
    description: 'SENTINEL-OPTION',
    isStatusQuo: false,
  });
  const ventana = reversibilityClass === 'ventana';
  const { lastInsertRowId: decisionId } = await target.run(
    `INSERT INTO decision (dilemma_id, chosen_option_id, reversibility_class, success_criterion, initial_confidence,
       l_max, pre_mortem, containment_plan, sealed_facts_json, sealed_evaluation_json, engine_version, status,
       committed_at, updated_at)
     VALUES (?, ?, ?, 'SENTINEL-CRITERION', ?, 'SENTINEL-LMAX', ?, ?, ?, '{}', '0.0.0-test', ?, ?, ?)`,
    [
      dilemma.id,
      option.id,
      reversibilityClass,
      confidence,
      ventana ? 'SENTINEL-PREMORTEM' : null,
      ventana ? 'SENTINEL-CONTAINMENT' : null,
      sealedFactsJson(size, option.id),
      status,
      T,
      T,
    ],
  );
  const { lastInsertRowId: reviewId } = await target.run(
    'INSERT INTO blind_review (decision_id, scheduled_for) VALUES (?, ?)',
    [decisionId, T + scheduledInDays * DAY_MS],
  );
  if (recorded) {
    if (withExposure) {
      await target.run(
        "UPDATE blind_review SET recorded_at = ?, actual_loss = ?, unexpected_gain = ?, actual_outcome = 'SENTINEL-OUTCOME', fulfillment = ?, unforeseen_shocks_json = '[]' WHERE id = ?",
        [T, loss, gain ? 1 : 0, recorded, reviewId],
      );
    } else {
      // Schema v10: the exposure columns do not exist yet.
      await target.run(
        "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'SENTINEL-OUTCOME', fulfillment = ?, unforeseen_shocks_json = '[]' WHERE id = ?",
        [T, recorded, reviewId],
      );
    }
    if (revealed) await target.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [T + 1, reviewId]);
  }
  return decisionId;
}

const seed = (input: Seed) => seedIn(db, input);

const EMPTY_EXPOSURE = {
  recordedCount: 0,
  notRecordedCount: 0,
  held: 0,
  exceeded: 0,
  notComparable: 0,
  unexpectedGain: 0,
  provisional: true,
};

/** Scenario 1/2 data: two Canicas, two Ventanas, plus a recorded-but-unrevealed Review. */
async function seedScenario1() {
  const ids = {
    ventanaExceeded: await seed({ confidence: 70, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'low', loss: 'medium', gain: true }),
    ventanaHeld: await seed({ confidence: 50, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'medium', loss: 'small' }),
    canicaNotComparable: await seed({ confidence: 80, recorded: 'not_met', revealed: true, size: null, loss: 'small', gain: true }),
    canicaHeld: await seed({ confidence: 60, recorded: 'partial', revealed: true, loss: 'none' }),
  };
  await seed({ confidence: 99, recorded: 'not_met', reversibilityClass: 'ventana', size: 'low', loss: 'unrecoverable', gain: true });
  return ids;
}

describe('loadCalibration', () => {
  it('no revealed Reviews -> empty', async () => {
    await expect(loadCalibration(db)).resolves.toEqual({ status: 'empty' });
  });

  it('scenario 3: only revealed ones count; the Reverted one counts', async () => {
    await seed({ confidence: 99, status: 'active', scheduledInDays: 10 }); // scheduled
    await seed({ confidence: 99, status: 'pending_review' }); // available
    await seed({ confidence: 99, recorded: 'not_met' }); // recorded, not revealed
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
      byClass: {
        canica: {
          status: 'ready',
          reviewCount: 2,
          provisional: true,
          confidencePoints: 70,
          fulfillmentPoints: 75,
          indexPoints: -5,
          direction: 'under',
        },
        ventana: { status: 'empty' },
      },
      exposure: { ...EMPTY_EXPOSURE, recordedCount: 2, held: 2 },
    });
  });

  it('scenario 4: deleting a revealed Decision excludes it from the computation (nothing is cached)', async () => {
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
      byClass: {
        canica: {
          status: 'ready',
          reviewCount: 1,
          provisional: true,
          confidencePoints: 40,
          fulfillmentPoints: 0,
          indexPoints: 40,
          direction: 'over',
        },
        ventana: { status: 'empty' },
      },
      exposure: { ...EMPTY_EXPOSURE, recordedCount: 1, held: 1 },
    });

    await repos.decisions.delete(second);
    await expect(loadCalibration(db)).resolves.toEqual({ status: 'empty' });
  });

  it('5 revealed -> not provisional', async () => {
    for (let i = 0; i < 5; i += 1) await seed({ confidence: 50, recorded: 'partial', revealed: true });
    await expect(loadCalibration(db)).resolves.toMatchObject({ reviewCount: 5, provisional: false, indexPoints: 0, direction: 'none' });
  });

  it('closed DTO: exact keys, no ids, texts or dates; does not write', async () => {
    await seedScenario1();
    const before = await db.getAll('SELECT * FROM blind_review');
    const decisionsBefore = await db.getAll('SELECT * FROM decision');
    const view = await loadCalibration(db);
    expect(Object.keys(view).sort()).toEqual([
      'byClass',
      'confidencePoints',
      'direction',
      'exposure',
      'fulfillmentPoints',
      'indexPoints',
      'provisional',
      'reviewCount',
      'status',
    ]);
    if (view.status !== 'ready') throw new Error('expected ready');
    expect(Object.keys(view.byClass).sort()).toEqual(['canica', 'ventana']);
    for (const classView of [view.byClass.canica, view.byClass.ventana]) {
      expect(Object.keys(classView).sort()).toEqual([
        'confidencePoints',
        'direction',
        'fulfillmentPoints',
        'indexPoints',
        'provisional',
        'reviewCount',
        'status',
      ]);
    }
    expect(Object.keys(view.exposure).sort()).toEqual([
      'exceeded',
      'held',
      'notComparable',
      'notRecordedCount',
      'provisional',
      'recordedCount',
      'unexpectedGain',
    ]);
    expect(JSON.stringify(view)).not.toMatch(/SENTINEL|decisionId|optionId|lMax|magnitude|actualLoss|\d{6,}/);
    expect(Object.keys(await loadCalibration(await emptyDb())).sort()).toEqual(['status']);
    expect(await db.getAll('SELECT * FROM blind_review')).toEqual(before);
    expect(await db.getAll('SELECT * FROM decision')).toEqual(decisionsBefore);
  });
});

describe('calibration-by-exposure', () => {
  it('scenario 1: exposure counts only the revealed Reviews, with the Downside Check from the sealed size', async () => {
    await seedScenario1();
    const view = await loadCalibration(db);
    expect(view).toMatchObject({
      status: 'ready',
      exposure: {
        recordedCount: 4,
        notRecordedCount: 0,
        held: 2,
        exceeded: 1,
        notComparable: 1,
        unexpectedGain: 2,
        provisional: true,
      },
    });
  });

  it('scenario 2: index per class with its own n; the overall index is unchanged', async () => {
    await seedScenario1();
    const view = await loadCalibration(db);
    if (view.status !== 'ready') throw new Error('expected ready');
    expect(view.byClass).toEqual({
      canica: {
        status: 'ready',
        reviewCount: 2,
        provisional: true,
        confidencePoints: 70,
        fulfillmentPoints: 25,
        indexPoints: 45,
        direction: 'over',
      },
      ventana: {
        status: 'ready',
        reviewCount: 2,
        provisional: true,
        confidencePoints: 60,
        fulfillmentPoints: 100,
        indexPoints: -40,
        direction: 'under',
      },
    });
    // Overall = the pre-feature computation over all four: (70+50+80+60)/4 = 65, (100+100+0+50)/4 = 62.5 -> 63.
    expect(view).toMatchObject({ reviewCount: 4, provisional: true, confidencePoints: 65, fulfillmentPoints: 63, indexPoints: 2, direction: 'over' });
    // Invariants.
    const classCount = (c: typeof view.byClass.canica) => (c.status === 'ready' ? c.reviewCount : 0);
    expect(classCount(view.byClass.canica) + classCount(view.byClass.ventana)).toBe(view.reviewCount);
    expect(view.exposure.recordedCount + view.exposure.notRecordedCount).toBe(view.reviewCount);
  });

  it('scenario 3: only Ventanas revealed -> Canica group empty', async () => {
    await seed({ confidence: 70, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'high', loss: 'large' });
    const view = await loadCalibration(db);
    expect(view).toMatchObject({
      byClass: { canica: { status: 'empty' }, ventana: { status: 'ready', reviewCount: 1 } },
      exposure: { recordedCount: 1, held: 1 },
    });
    if (view.status !== 'ready') throw new Error('expected ready');
    expect(view.byClass.canica).toEqual({ status: 'empty' });
  });

  it('scenario 5: provisional per group, independently of the other group and of the overall index', async () => {
    for (let i = 0; i < 5; i += 1) await seed({ confidence: 50, recorded: 'met', revealed: true });
    for (let i = 0; i < 4; i += 1) {
      await seed({ confidence: 50, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'low' });
    }
    const view = await loadCalibration(db);
    expect(view).toMatchObject({
      reviewCount: 9,
      provisional: false,
      byClass: { canica: { reviewCount: 5, provisional: false }, ventana: { reviewCount: 4, provisional: true } },
      exposure: { recordedCount: 9, provisional: false },
    });
  });

  it('scenario 7: malformed sealed Facts or no matching Option -> size unknown, never throws', async () => {
    await seed({ confidence: 50, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'malformed', loss: 'small' });
    await seed({ confidence: 50, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'other-option', loss: 'small' });
    await seed({ confidence: 50, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'malformed', loss: 'none' });
    await seed({ confidence: 50, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'malformed', loss: 'unrecoverable' });
    await expect(loadCalibration(db)).resolves.toMatchObject({
      exposure: { recordedCount: 4, notComparable: 2, held: 1, exceeded: 1 },
    });
  });

  it('scenario 6: deleting a revealed Decision removes it from every count', async () => {
    const ids = await seedScenario1();
    await repos.decisions.delete(ids.ventanaExceeded);
    await repos.decisions.delete(ids.canicaNotComparable);
    await expect(loadCalibration(db)).resolves.toMatchObject({
      reviewCount: 2,
      byClass: { canica: { reviewCount: 1 }, ventana: { reviewCount: 1 } },
      exposure: { recordedCount: 2, held: 2, exceeded: 0, notComparable: 0, unexpectedGain: 0 },
    });
  });

  it('scenario 4: a Review recorded at v10 counts in I_s and its class but as "not recorded" in exposure', async () => {
    const legacyDb = await createNodeSqliteDatabase(':memory:');
    try {
      await runMigrations(legacyDb, MIGRATIONS.slice(0, 10));
      await seedIn(legacyDb, { confidence: 80, recorded: 'met', revealed: true, reversibilityClass: 'ventana', size: 'low' }, { withExposure: false });
      await expect(runMigrations(legacyDb)).resolves.toEqual({ from: 10, to: MIGRATIONS.length });

      // All legacy: no recorded exposure.
      await expect(loadCalibration(legacyDb)).resolves.toMatchObject({
        reviewCount: 1,
        byClass: { canica: { status: 'empty' }, ventana: { status: 'ready', reviewCount: 1, confidencePoints: 80 } },
        exposure: { ...EMPTY_EXPOSURE, notRecordedCount: 1 },
      });

      await seedIn(legacyDb, { confidence: 40, recorded: 'not_met', revealed: true, loss: 'large', size: 'low', gain: true });
      const view = await loadCalibration(legacyDb);
      expect(view).toMatchObject({
        reviewCount: 2,
        confidencePoints: 60,
        fulfillmentPoints: 50,
        byClass: { canica: { reviewCount: 1 }, ventana: { reviewCount: 1 } },
        exposure: { recordedCount: 1, notRecordedCount: 1, held: 0, exceeded: 1, notComparable: 0, unexpectedGain: 1 },
      });
    } finally {
      await legacyDb.close();
    }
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

// review-process-reflection (D9): Process Reflections never feed any metric.
describe('review-process-reflection: not a metric', () => {
  it('the Calibration view is identical with and without reflections on the revealed Reviews', async () => {
    const ids = await seedScenario1();
    const without = await loadCalibration(db);
    const answers = [
      { alternatives: 'Pudo salir peor', attribution: 'mostly_chance' as const, nextTime: null },
      { alternatives: null, attribution: 'mostly_decision' as const, nextTime: 'Menos prisa' },
      { alternatives: null, attribution: 'unclear' as const, nextTime: null },
      { alternatives: 'Otra historia', attribution: 'mixed' as const, nextTime: 'Preguntar antes' },
    ];
    const decisionIds = Object.values(ids);
    for (const [i, id] of decisionIds.entries()) {
      await expect(repos.reflections.insert(id, answers[i], T + 2)).resolves.toBe(true);
    }
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM process_reflection')).toEqual({ n: 4 });
    expect(await loadCalibration(db)).toEqual(without);
  });
});
