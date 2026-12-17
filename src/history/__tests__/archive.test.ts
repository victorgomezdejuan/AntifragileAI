// decision-history (D3/D6/D9): archiving is a guarded `reviewed | reverted` → `archived` transition
// with the Review revealed; only status/updated_at change; already archived is idempotent; any other
// state throws `not_archivable` without writing; archived Decisions keep counting in Calibration.
import type { SqlDatabase } from '@/db';
import { migratedDatabase, repositories } from '@/db/testing/fixtures';
import { loadCalibration } from '@/calibration';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { listBlindReviews, loadRevealedReview } from '@/review';

import { archiveDecision } from '../archive';
import { HistoryError } from '../errors';
import { seedHistoryDecision, type HistorySeedState } from '../testing/seedHistory';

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

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof HistoryError ? error.code : error;
  }
  return 'resolved';
};

const snapshot = async () => ({
  decisions: await db.getAll('SELECT * FROM decision ORDER BY id'),
  reviews: await db.getAll('SELECT * FROM blind_review ORDER BY id'),
  reevaluations: await db.getAll('SELECT * FROM reevaluation ORDER BY id'),
});

describe('archiveDecision (D9)', () => {
  it.each(['revealed', 'reverted_revealed'] as const)(
    'archives a revealed %s Decision: only status/updated_at change (Clock); leaves the Review tab; comparison still readable',
    async (state) => {
      const id = await seedHistoryDecision(db, { state, committedAt: T });
      const before = (await repos.decisions.getById(id))!;
      const reviewBefore = await repos.reviews.getByDecision(id);
      const comparison = await loadRevealedReview(db, id);
      clock.set(new Date(T + 40 * DAY_MS));
      expect((await listBlindReviews(db, clock)).map((i) => i.decisionId)).toEqual([id]);

      await expect(archiveDecision(db, clock, id)).resolves.toEqual({ archived: true });
      expect(await repos.decisions.getById(id)).toEqual({ ...before, status: 'archived', updatedAt: T + 40 * DAY_MS });
      expect(await repos.reviews.getByDecision(id)).toEqual(reviewBefore);
      expect(await listBlindReviews(db, clock)).toEqual([]);
      expect(await loadRevealedReview(db, id)).toEqual(comparison);
    },
  );

  it('already archived → { archived: false } without writing', async () => {
    const id = await seedHistoryDecision(db, { state: 'archived', committedAt: T });
    const before = await snapshot();
    const run = jest.spyOn(db, 'run');
    await expect(archiveDecision(db, clock, id)).resolves.toEqual({ archived: false });
    expect(run.mock.calls.filter(([sql]) => /^\s*UPDATE/i.test(sql))).toHaveLength(1);
    run.mockRestore();
    expect(await snapshot()).toEqual(before);
  });

  it.each(['active', 'pending_review', 'reverted', 'reviewed'] satisfies HistorySeedState[])(
    'a %s Decision (unrevealed) → not_archivable and nothing changes',
    async (state) => {
      const id = await seedHistoryDecision(db, { state, committedAt: T });
      const before = await snapshot();
      expect(await codeOf(archiveDecision(db, clock, id))).toBe('not_archivable');
      expect(await snapshot()).toEqual(before);
    },
  );

  it('missing, non-integer or NaN id → not_found; the error carries only code and id', async () => {
    expect(await codeOf(archiveDecision(db, clock, 999))).toBe('not_found');
    expect(await codeOf(archiveDecision(db, clock, 1.5))).toBe('not_found');
    expect(await codeOf(archiveDecision(db, clock, Number.NaN))).toBe('not_found');
    const id = await seedHistoryDecision(db, { state: 'active', committedAt: T, dilemma: 'SECRET', option: 'SECRET' });
    const error = await archiveDecision(db, clock, id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HistoryError);
    expect((error as Error).message).toBe(`history_failed: not_archivable (${id})`);
  });
});

describe('scenario 6 (D6): archived Decisions keep counting in Calibration', () => {
  it('n and the points are unchanged after archiving', async () => {
    const first = await seedHistoryDecision(db, { state: 'revealed', committedAt: T, fulfillment: 'met' });
    await seedHistoryDecision(db, { state: 'reverted_revealed', committedAt: T + DAY_MS, fulfillment: 'not_met' });
    const before = await loadCalibration(db);
    expect(before).toMatchObject({ status: 'ready', reviewCount: 2 });
    await archiveDecision(db, clock, first);
    expect(await loadCalibration(db)).toEqual(before);
  });
});
