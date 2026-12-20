// decision-history (D2/D7/D8): closed DTOs of the history list and detail. Lifecycle derived from the
// Review first, exact keys for every lifecycle, no sealed field before the reveal (JSON scan of every
// unrevealed DTO), `reveal` only when revealed, reads never write.
import type { SqlDatabase } from '@/db';
import { migratedDatabase } from '@/db/testing/fixtures';
import { DAY_MS } from '@/lib/clock';
import { loadRevealedReview } from '@/review';

import { listDecisionHistory, loadDecisionHistory, type DecisionHistorySummary } from '../history';
import {
  NEVER_SHOWN_SENTINELS,
  SEALED_SENTINELS,
  SEEDED_CONFIDENCE,
  seedHistoryDecision,
  type HistorySeedState,
} from '../testing/seedHistory';

let db: SqlDatabase;
let T: number;

beforeEach(async () => {
  let clock;
  ({ db, clock } = await migratedDatabase());
  T = clock.now().getTime();
});

afterEach(async () => {
  await db.close();
});

const SUMMARY_KEYS = [
  'chosenOption',
  'decisionId',
  'dilemmaText',
  'isArchived',
  'isReverted',
  'lifecycle',
  'reversibilityClass',
].sort();

/** One Decision per state, committed one day apart (the first is the oldest). */
async function seedAll() {
  const states: HistorySeedState[] = [
    'active',
    'pending_review',
    'reverted',
    'reviewed',
    'revealed',
    'reverted_revealed',
    'archived',
  ];
  const ids: Record<string, number> = {};
  for (const [i, state] of states.entries()) {
    ids[state] = await seedHistoryDecision(db, {
      state,
      committedAt: T + i * DAY_MS,
      dilemma: `Dilemma ${state}`,
      option: `Option ${state}`,
    });
  }
  return ids;
}

describe('listDecisionHistory (D7)', () => {
  it('lists every Decision: current newest first and archived apart, with lifecycle and booleans (D2)', async () => {
    const ids = await seedAll();
    const list = await listDecisionHistory(db);
    expect(Object.keys(list).sort()).toEqual(['archived', 'current']);
    const brief = (item: DecisionHistorySummary) => [item.decisionId, item.lifecycle, item.isReverted, item.isArchived];
    expect(list.current.map(brief)).toEqual([
      [ids.reverted_revealed, 'revealed', true, false],
      [ids.revealed, 'revealed', false, false],
      [ids.reviewed, 'reviewed', false, false],
      [ids.reverted, 'reverted', true, false],
      [ids.pending_review, 'in_progress', false, false],
      [ids.active, 'in_progress', false, false],
    ]);
    expect(list.archived.map(brief)).toEqual([[ids.archived, 'revealed', false, true]]);
    for (const item of [...list.current, ...list.archived]) {
      expect(Object.keys(item).sort()).toEqual(SUMMARY_KEYS);
      expect(Object.keys(item.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    }
    expect(list.current[5]).toEqual({
      decisionId: ids.active,
      dilemmaText: 'Dilemma active',
      chosenOption: { description: 'Option active', isStatusQuo: false },
      reversibilityClass: 'canica',
      lifecycle: 'in_progress',
      isReverted: false,
      isArchived: false,
    });
    const serialized = JSON.stringify(list);
    [...SEALED_SENTINELS, ...NEVER_SHOWN_SENTINELS].forEach((sentinel) => expect(serialized).not.toContain(sentinel));
    expect(serialized).not.toContain(String(SEEDED_CONFIDENCE));
  });

  it('empty database → both sections empty', async () => {
    expect(await listDecisionHistory(db)).toEqual({ current: [], archived: [] });
  });

  it('an archived reverted Decision keeps isReverted (D4)', async () => {
    const id = await seedHistoryDecision(db, { state: 'reverted_revealed', committedAt: T });
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [id]);
    const list = await listDecisionHistory(db);
    expect(list.archived).toEqual([expect.objectContaining({ decisionId: id, isReverted: true, isArchived: true, lifecycle: 'revealed' })]);
  });

  it('a Decision without a Review row counts as unrecorded', async () => {
    const id = await seedHistoryDecision(db, { state: 'active', committedAt: T });
    await db.run('DELETE FROM blind_review WHERE decision_id = ?', [id]);
    const [item] = (await listDecisionHistory(db)).current;
    expect(item.lifecycle).toBe('in_progress');
  });
});

describe('loadDecisionHistory (D8)', () => {
  it.each(['active', 'pending_review', 'reverted', 'reviewed'] as const)(
    'unrevealed %s: exact keys, reveal null, canArchive false and no sealed field',
    async (state) => {
      const id = await seedHistoryDecision(db, { state, committedAt: T });
      const result = await loadDecisionHistory(db, id);
      if (result.status !== 'ready') throw new Error('expected ready');
      expect(Object.keys(result).sort()).toEqual(['reveal', 'status', 'view']);
      expect(Object.keys(result.view).sort()).toEqual([...SUMMARY_KEYS, 'canArchive'].sort());
      expect(result.reveal).toBeNull();
      expect(result.view.canArchive).toBe(false);
      const serialized = JSON.stringify(result);
      [...SEALED_SENTINELS, ...NEVER_SHOWN_SENTINELS].forEach((sentinel) => expect(serialized).not.toContain(sentinel));
      expect(serialized).not.toContain(String(SEEDED_CONFIDENCE));
    },
  );

  it.each([
    ['revealed', true, false],
    ['reverted_revealed', true, true],
    ['archived', false, false],
  ] as const)('%s: reveal is exactly loadRevealedReview; canArchive %s; isReverted %s', async (state, canArchive, isReverted) => {
    const id = await seedHistoryDecision(db, { state, committedAt: T });
    const result = await loadDecisionHistory(db, id);
    if (result.status !== 'ready') throw new Error('expected ready');
    expect(Object.keys(result.view).sort()).toEqual([...SUMMARY_KEYS, 'canArchive'].sort());
    expect(result.view).toMatchObject({ lifecycle: 'revealed', canArchive, isReverted, isArchived: state === 'archived' });
    const revealed = await loadRevealedReview(db, id);
    expect(revealed.status).toBe('ready');
    expect(result.reveal).toEqual(revealed.status === 'ready' ? revealed.view : null);
    expect(result.reveal?.original.successCriterion).toBe('SENTINEL-CRITERION');
    // `review-exposure-outcome` (D6): the sealed L_max text is shown only after the reveal.
    expect(result.reveal?.original.lMax.text).toBe('SENTINEL-LMAX');
    const serialized = JSON.stringify(result);
    NEVER_SHOWN_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
  });

  it('missing, non-integer or NaN id → not_found without content', async () => {
    expect(await loadDecisionHistory(db, 999)).toEqual({ status: 'not_found' });
    expect(await loadDecisionHistory(db, 1.5)).toEqual({ status: 'not_found' });
    expect(await loadDecisionHistory(db, Number.NaN)).toEqual({ status: 'not_found' });
  });

  it('reads do not write', async () => {
    const ids = await seedAll();
    const run = jest.spyOn(db, 'run');
    await listDecisionHistory(db);
    for (const id of Object.values(ids)) await loadDecisionHistory(db, id);
    expect(run).not.toHaveBeenCalled();
    run.mockRestore();
  });
});
