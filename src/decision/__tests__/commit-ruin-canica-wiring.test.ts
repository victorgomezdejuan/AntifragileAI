// commit-ruin-block (D4, scenario 7): the Ruin gate is wired into the Canica path too (defense in
// depth). Under R1 a Dilemma with Ruin is always Ventana, so this file mocks `evaluate` (and only
// here) to force the Canica class and reach the Ruin check of `commitCanicaDecision`.
import { runMigrations, type SqlDatabase } from '@/db';
import {
  confirmFacts,
  createDraft,
  emptyAnswers,
  loadDraft,
  UNKNOWN,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';

import { commitCanicaDecision, CommitValidationError, type CommitInput } from '..';

jest.mock('@/engine', () => {
  const actual = jest.requireActual('@/engine');
  return {
    ...actual,
    evaluate: (...args: unknown[]) => {
      const evaluation = actual.evaluate(...args);
      return { ...evaluation, reversibility: { ...evaluation.reversibility, class: 'canica' } };
    },
  };
});

const SQ_ES = 'No actuar / mantener la situación actual';

let db: SqlDatabase;
let clock: FixedClock;

beforeEach(async () => {
  db = await createNodeSqliteDatabase(':memory:');
  await runMigrations(db);
  clock = createFixedClock(new Date('2026-12-19T09:00:00.000Z'));
});

afterEach(async () => {
  await db.close();
});

const answers = (ruinRisk: OptionFactsAnswers['ruinRisk']): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  harmAccelerates: false,
  upsideShape: 'open',
  gainsFromVariability: true,
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
});

async function seed(ruinRisk: OptionFactsAnswers['ruinRisk']) {
  const id = await createDraft(db, clock, {
    text: '¿Pruebo un curso de cerámica?',
    archetype: null,
    options: ['Apuntarme'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [own]: answers(ruinRisk), [sq]: answers(false) });
  clock.advanceBy(1000);
  return { id, own, sq };
}

const input = (chosenOptionId: number): CommitInput => ({
  chosenOptionId,
  successCriterion: 'Terminar el curso',
  initialConfidence: 70,
  assumptions: [
    { text: 'Tengo las tardes libres', weight: 'key' },
    { text: 'El taller sigue abierto', weight: 'secondary' },
  ],
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

describe('commitCanicaDecision: Ruin gate wiring (evaluate mocked to Canica)', () => {
  it.each([
    [true, 'ruin_risk'],
    [UNKNOWN, 'ruin_risk_unknown'],
  ] as const)('ruinRisk %s -> %s and nothing is written', async (ruinRisk, code) => {
    const { id, own } = await seed(ruinRisk);
    const error = await commitCanicaDecision(db, clock, id, input(own)).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(CommitValidationError);
    expect(error).toMatchObject({ code });
    expect(await count('decision')).toBe(0);
    expect(await count('assumption')).toBe(0);
    expect(await count('blind_review')).toBe(0);
    expect(await db.getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
  });

  it('a non-ruinous Option still commits as a Canica', async () => {
    const { id, sq } = await seed(true);
    await expect(commitCanicaDecision(db, clock, id, input(sq))).resolves.toMatchObject({ decisionId: expect.any(Number) });
    expect(await db.getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'committed' });
  });
});
