// dilemma-discard: state machine for discarding and deleting Dilemmas (service, no React).
import {
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  runMigrations,
  type DilemmaStatus,
  type SqlDatabase,
} from '@/db';
import { canicaDecision } from '@/db/testing/fixtures';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { createFixedClock, type FixedClock } from '@/lib/clock';

import {
  confirmFacts,
  createDraft,
  deleteDiscardedDilemma,
  DilemmaNotDeletableError,
  DilemmaNotDiscardableError,
  discardDilemma,
  emptyAnswers,
  FACT_FIELDS,
  listDiscarded,
  listDrafts,
  listEvaluated,
  loadFactsForm,
  type AnswersByOptionId,
  type OptionFactsAnswers,
} from '..';

const NOW = new Date('2026-12-08T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const SECRET = 'PRIVATE-CONTENT-DISCARD';

let db: SqlDatabase;
let clock: FixedClock;

beforeEach(async () => {
  db = await createNodeSqliteDatabase(':memory:');
  await runMigrations(db);
  clock = createFixedClock(new Date(NOW));
});

afterEach(async () => {
  await db.close();
});

const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
  decisions: await db.getAll('SELECT * FROM decision ORDER BY id'),
});
const rowsOf = async (dilemmaId: number) => ({
  dilemma: (await db.getAll('SELECT id FROM dilemma WHERE id = ?', [dilemmaId])).length,
  option: (await db.getAll('SELECT id FROM option WHERE dilemma_id = ?', [dilemmaId])).length,
  facts: (
    await db.getAll('SELECT f.option_id FROM option_facts f JOIN option o ON o.id = f.option_id WHERE o.dilemma_id = ?', [
      dilemmaId,
    ])
  ).length,
});

const seedDraft = (text = '¿Acepto la oferta de Lisboa?') =>
  createDraft(db, clock, {
    text,
    archetype: null,
    options: ['Mudarme a Lisboa'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });

/** Dilemma seeded directly in a status (with a status quo and one user Option). */
async function seedWithStatus(status: DilemmaStatus, text = 'Seeded') {
  const dilemma = await createDilemmaRepository(db, clock).create({ text, language: 'es', status });
  const options = createOptionRepository(db, clock);
  await options.create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
  const own = await options.create({ dilemmaId: dilemma.id, position: 1, description: 'Option', isStatusQuo: false });
  return { id: dilemma.id, ownId: own.id };
}

/** Confirms complete Facts ("I don't know" everywhere) for every Option of the Draft. */
async function confirmAllUnknown(id: number) {
  const form = await loadFactsForm(db, id);
  const answers: Record<number, OptionFactsAnswers> = {};
  for (const { option } of form!.options) {
    answers[option.id] = {
      ...emptyAnswers(),
      ...Object.fromEntries(FACT_FIELDS.map((field) => [field, 'unknown'])),
    } as OptionFactsAnswers;
  }
  await confirmFacts(db, clock, id, answers as AnswersByOptionId);
}

describe('Dilemma state machine: discard', () => {
  it('Evaluated (after confirming Facts) -> Discarded: updated_at from the Clock; text, Options, Facts and facts_confirmed_at untouched', async () => {
    const id = await seedDraft();
    // Confirming Facts evaluates the Dilemma (`evaluation-screen`): it is no longer a Draft but Evaluated.
    await confirmAllUnknown(id);
    expect((await listEvaluated(db)).map((item) => item.id)).toEqual([id]);
    const before = await snapshot();
    clock.advanceBy(60_000);

    await discardDilemma(db, clock, id);

    const after = await snapshot();
    const [dilemmaBefore] = before.dilemmas as Record<string, unknown>[];
    expect(after.dilemmas).toEqual([{ ...dilemmaBefore, status: 'discarded', updated_at: NOW + 60_000 }]);
    expect((after.dilemmas[0] as { facts_confirmed_at: number | null }).facts_confirmed_at).not.toBeNull();
    expect(after.options).toEqual(before.options);
    expect(after.facts).toEqual(before.facts);
    expect(after.facts.length).toBeGreaterThan(0);
    // Leaves the Evaluated list and appears in Discarded.
    expect(await listEvaluated(db)).toEqual([]);
    expect(await listDiscarded(db)).toEqual([{ id, text: '¿Acepto la oferta de Lisboa?', updatedAt: NOW + 60_000 }]);
  });

  it('Draft (no Facts) -> Discarded: leaves Drafts', async () => {
    const id = await seedDraft();
    expect((await listDrafts(db)).map((item) => item.id)).toEqual([id]);
    await discardDilemma(db, clock, id);
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('discarded');
    expect(await listDrafts(db)).toEqual([]);
  });

  it('Evaluated -> Discarded', async () => {
    const { id } = await seedWithStatus('evaluated');
    await discardDilemma(db, clock, id);
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('discarded');
  });

  it('Committed cannot be discarded: DilemmaNotDiscardableError and nothing changes (with a seeded Decision)', async () => {
    const { id, ownId } = await seedWithStatus('committed', '¿Cambio de equipo?');
    await createDecisionRepository(db, clock).create(canicaDecision(id, ownId));
    const before = await snapshot();
    clock.advanceBy(1000);

    const error = await discardDilemma(db, clock, id).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DilemmaNotDiscardableError);
    expect(error).toMatchObject({ code: 'dilemma_not_discardable', dilemmaId: id });
    expect(await snapshot()).toEqual(before);
  });

  it('Committed without a Decision cannot be discarded either', async () => {
    const { id } = await seedWithStatus('committed');
    const before = await snapshot();
    await expect(discardDilemma(db, clock, id)).rejects.toBeInstanceOf(DilemmaNotDiscardableError);
    expect(await snapshot()).toEqual(before);
  });

  it('a Discarded one is not re-discarded (updated_at does not change) and a missing id throws the same error', async () => {
    const id = await seedDraft();
    await discardDilemma(db, clock, id);
    const before = await snapshot();
    clock.advanceBy(1000);

    await expect(discardDilemma(db, clock, id)).rejects.toMatchObject({ code: 'dilemma_not_discardable', dilemmaId: id });
    await expect(discardDilemma(db, clock, 999)).rejects.toBeInstanceOf(DilemmaNotDiscardableError);
    expect(await snapshot()).toEqual(before);
  });
});

describe('Dilemma state machine: delete', () => {
  it('deletes a Discarded one with its Options and Facts without touching other Dilemmas', async () => {
    const id = await seedDraft();
    await confirmAllUnknown(id);
    const other = await seedDraft('Another Dilemma');
    await confirmAllUnknown(other);
    const committed = await seedWithStatus('committed');
    await discardDilemma(db, clock, id);
    expect(await rowsOf(id)).toEqual({ dilemma: 1, option: 2, facts: 2 });
    const othersBefore = { other: await rowsOf(other), committed: await rowsOf(committed.id) };

    await deleteDiscardedDilemma(db, clock, id);

    expect(await rowsOf(id)).toEqual({ dilemma: 0, option: 0, facts: 0 });
    expect({ other: await rowsOf(other), committed: await rowsOf(committed.id) }).toEqual(othersBefore);
    expect(await listDiscarded(db)).toEqual([]);
    // Confirming the Facts evaluates the Dilemma (`evaluation-screen`): the other one stays in Evaluated.
    expect((await listEvaluated(db)).map((d) => d.id)).toEqual([other]);
  });

  it.each(['draft', 'evaluated', 'committed'] as const)(
    'only Discarded ones are deleted: %s throws DilemmaNotDeletableError without deleting anything',
    async (status) => {
      const { id } = await seedWithStatus(status);
      const before = await snapshot();
      const error = await deleteDiscardedDilemma(db, clock, id).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DilemmaNotDeletableError);
      expect(error).toMatchObject({ code: 'dilemma_not_deletable', dilemmaId: id });
      expect(await snapshot()).toEqual(before);
    },
  );

  it('deleting a missing (or already deleted) id throws DilemmaNotDeletableError', async () => {
    const id = await seedDraft();
    await discardDilemma(db, clock, id);
    await deleteDiscardedDilemma(db, clock, id);
    await expect(deleteDiscardedDilemma(db, clock, id)).rejects.toBeInstanceOf(DilemmaNotDeletableError);
    await expect(deleteDiscardedDilemma(db, clock, 999)).rejects.toBeInstanceOf(DilemmaNotDeletableError);
  });
});

describe('listDiscarded', () => {
  it('only Discarded ones, from most recently discarded to oldest', async () => {
    const a = await seedDraft('A');
    const b = await seedDraft('B');
    await seedDraft('Still a draft');
    clock.advanceBy(1000);
    await discardDilemma(db, clock, b);
    clock.advanceBy(1000);
    await discardDilemma(db, clock, a);
    expect(await listDiscarded(db)).toEqual([
      { id: a, text: 'A', updatedAt: NOW + 2000 },
      { id: b, text: 'B', updatedAt: NOW + 1000 },
    ]);
  });
});

describe('privacy', () => {
  it('discard, list, delete and the errors write no content to console.* or to the messages', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    const fetchMock = jest.fn();
    const originalFetch = global.fetch;
    global.fetch = fetchMock;
    try {
      const id = await seedDraft(SECRET);
      await discardDilemma(db, clock, id);
      await listDiscarded(db);
      const errors = [
        await discardDilemma(db, clock, id).catch((e: unknown) => e),
        await deleteDiscardedDilemma(db, clock, (await seedDraft(`${SECRET} 2`)) as number).catch((e: unknown) => e),
      ];
      await deleteDiscardedDilemma(db, clock, id);

      for (const error of errors) {
        expect(error).toBeInstanceOf(Error);
        expect(JSON.stringify({ message: (error as Error).message, ...(error as object) })).not.toContain(SECRET);
      }
      const logged = spies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
      expect(logged.filter((line) => line.includes(SECRET))).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      global.fetch = originalFetch;
      spies.forEach((s) => s.mockRestore());
    }
  });
});
