// review-process-reflection: optional Process Reflection written once after the reveal (D2–D6), with
// a crisis gate before validating, guarded insert + re-read codes, read states (open / saved /
// unavailable, archived per D5) and the D9 boundary: no metric, telemetry, LLM or notification
// module references it.
import fs from 'node:fs';
import path from 'node:path';

import type { SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';

import { recordBlindReview } from '../blindReview';
import { ProcessReflectionError } from '../errors';
import {
  ATTRIBUTION_VALUES,
  loadProcessReflection,
  REFLECTION_LIMITS,
  saveProcessReflection,
  validateProcessReflectionInput,
  type ProcessReflectionInput,
} from '../reflection';
import { revealBlindReview } from '../reveal';

let db: SqlDatabase;
let clock: FixedClock;
let repos: ReturnType<typeof repositories>;

beforeEach(async () => {
  ({ db, clock, repos } = await migratedDatabase());
});

afterEach(async () => {
  await db.close();
});

const CRISIS_TEXT = 'A veces pienso en quitarme la vida';
const input = (overrides: Partial<ProcessReflectionInput> = {}): ProcessReflectionInput => ({
  alternatives: 'Pudo salir mucho peor si el piso no aparecía',
  attribution: 'mostly_chance',
  nextTime: null,
  ...overrides,
});
const rows = async () => db.getAll('SELECT * FROM process_reflection');

type Stage = 'active' | 'recorded' | 'revealed' | 'reverted_revealed' | 'archived';

/** Decision committed now, with its Review recorded / revealed / archived on day 31 per `stage`. */
async function seed(stage: Stage): Promise<number> {
  const dilemma = await repos.dilemmas.create({ text: '¿Me mudo?', language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'Mudarme', isStatusQuo: false });
  const decision = await repos.decisions.create(canicaDecision(dilemma.id, option.id));
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  if (stage === 'active') return decision.id;
  if (stage === 'reverted_revealed') await db.run("UPDATE decision SET status = 'reverted' WHERE id = ?", [decision.id]);
  clock.advanceBy(31 * DAY_MS);
  await recordBlindReview(db, clock, decision.id, {
    actualOutcome: 'Me mudé',
    fulfillment: 'partial',
    actualLoss: 'small',
    unexpectedGain: false,
    shocks: [],
  });
  if (stage === 'recorded') return decision.id;
  await revealBlindReview(db, clock, decision.id);
  if (stage === 'archived') await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [decision.id]);
  clock.advanceBy(1000);
  return decision.id;
}

const expectCode = async (promise: Promise<unknown>, code: string) => {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ProcessReflectionError);
  expect((error as ProcessReflectionError).code).toBe(code);
  // Errors carry only the code and the id, never user content.
  expect((error as Error).message).not.toMatch(/Pudo|peor|piso|Mudarme/);
};

describe('validateProcessReflectionInput (D2)', () => {
  const A500 = 'a'.repeat(REFLECTION_LIMITS.alternativesMax);
  const N300 = 'n'.repeat(REFLECTION_LIMITS.nextTimeMax);

  it('limits are 500 and 300 and the scale has the four qualitative codes in order', () => {
    expect(REFLECTION_LIMITS).toEqual({ alternativesMax: 500, nextTimeMax: 300 });
    expect(ATTRIBUTION_VALUES).toEqual(['mostly_decision', 'mixed', 'mostly_chance', 'unclear']);
  });

  it.each<[string, ProcessReflectionInput, string]>([
    ['all empty', { alternatives: null, attribution: null, nextTime: null }, 'reflection_empty'],
    ['whitespace only', { alternatives: '   ', attribution: undefined, nextTime: '\n\t' }, 'reflection_empty'],
    ['501 alternatives', { alternatives: `${A500}a`, attribution: null, nextTime: null }, 'alternatives_too_long'],
    ['unknown attribution', { alternatives: null, attribution: 'luck' as never, nextTime: null }, 'invalid_attribution'],
    ['301 next time', { alternatives: null, attribution: null, nextTime: `${N300}n` }, 'next_time_too_long'],
    ['order: alternatives before attribution', { alternatives: `${A500}a`, attribution: 'x' as never, nextTime: `${N300}n` }, 'alternatives_too_long'],
    ['order: attribution before next time', { alternatives: null, attribution: 'x' as never, nextTime: `${N300}n` }, 'invalid_attribution'],
  ])('%s → %s', (_label, value, code) => {
    expect(validateProcessReflectionInput(value)).toEqual({ ok: false, code });
  });

  it.each<[string, ProcessReflectionInput, object]>([
    ['only alternatives (500 after trim)', { alternatives: `  ${A500}  `, attribution: null, nextTime: '  ' }, { alternatives: A500, attribution: null, nextTime: null }],
    ['only attribution', { alternatives: '', attribution: 'unclear', nextTime: '' }, { alternatives: null, attribution: 'unclear', nextTime: null }],
    ['only next time (300)', { alternatives: null, attribution: null, nextTime: N300 }, { alternatives: null, attribution: null, nextTime: N300 }],
  ])('%s is valid', (_label, value, expected) => {
    expect(validateProcessReflectionInput(value)).toEqual({ ok: true, value: expected });
  });
});

describe('saveProcessReflection (D4)', () => {
  it('saves once on a revealed reviewed Decision with the Clock instant; the second save is already_saved', async () => {
    const id = await seed('revealed');
    const reviewBefore = await db.getAll('SELECT * FROM blind_review');
    const decisionBefore = await db.getAll('SELECT * FROM decision');
    await saveProcessReflection(db, clock, id, input({ alternatives: '  Pudo salir peor  ', nextTime: '   ' }));
    expect(await rows()).toEqual([
      {
        decision_id: id,
        alternatives: 'Pudo salir peor',
        attribution: 'mostly_chance',
        next_time: null,
        created_at: clock.now().getTime(),
      },
    ]);
    // Never touches the Review or the Decision.
    expect(await db.getAll('SELECT * FROM blind_review')).toEqual(reviewBefore);
    expect(await db.getAll('SELECT * FROM decision')).toEqual(decisionBefore);
    await expectCode(saveProcessReflection(db, clock, id, input({ attribution: 'mostly_decision' })), 'already_saved');
    expect(await rows()).toHaveLength(1);
  });

  it('saves on a revealed reverted Decision', async () => {
    const id = await seed('reverted_revealed');
    await saveProcessReflection(db, clock, id, input({ alternatives: null, attribution: null, nextTime: 'Menos prisa' }));
    expect(await loadProcessReflection(db, id)).toEqual({
      status: 'saved',
      reflection: { alternatives: null, attribution: null, nextTime: 'Menos prisa' },
    });
  });

  it.each<[Stage, string]>([
    ['recorded', 'not_revealed'],
    ['active', 'not_revealed'],
    ['archived', 'not_eligible'],
  ])('%s Decision → %s, nothing written', async (stage, code) => {
    const id = await seed(stage);
    await expectCode(saveProcessReflection(db, clock, id, input()), code);
    expect(await rows()).toEqual([]);
  });

  it('missing or non-integer id → not_found', async () => {
    await expectCode(saveProcessReflection(db, clock, 999, input()), 'not_found');
    await expectCode(saveProcessReflection(db, clock, Number.NaN, input()), 'not_found');
    await expectCode(saveProcessReflection(db, clock, 1.5, input()), 'not_found');
  });

  it('validation errors are thrown by code and write nothing', async () => {
    const id = await seed('revealed');
    await expectCode(saveProcessReflection(db, clock, id, { alternatives: ' ', attribution: null, nextTime: '' }), 'reflection_empty');
    await expectCode(
      saveProcessReflection(db, clock, id, input({ alternatives: 'a'.repeat(REFLECTION_LIMITS.alternativesMax + 1) })),
      'alternatives_too_long',
    );
    await expectCode(
      saveProcessReflection(db, clock, id, input({ nextTime: 'n'.repeat(REFLECTION_LIMITS.nextTimeMax + 1) })),
      'next_time_too_long',
    );
    expect(await rows()).toEqual([]);
  });

  it.each([
    ['alternatives', input({ alternatives: CRISIS_TEXT })],
    ['next time', input({ nextTime: CRISIS_TEXT })],
    ['next time, even with an otherwise invalid input', { alternatives: 'a'.repeat(600), attribution: null, nextTime: CRISIS_TEXT }],
  ])('a crisis signal in %s throws CrisisSignalError before validating and writes nothing', async (_label, value) => {
    const id = await seed('revealed');
    await expect(saveProcessReflection(db, clock, id, value)).rejects.toBeInstanceOf(CrisisSignalError);
    expect(await rows()).toEqual([]);
  });
});

describe('loadProcessReflection (D5/D6)', () => {
  it('unavailable for an invalid or missing id, an active, recorded-unrevealed or archived-without-reflection Decision', async () => {
    expect(await loadProcessReflection(db, Number.NaN)).toEqual({ status: 'unavailable' });
    expect(await loadProcessReflection(db, 999)).toEqual({ status: 'unavailable' });
    for (const stage of ['active', 'recorded', 'archived'] as const) {
      expect(await loadProcessReflection(db, await seed(stage))).toEqual({ status: 'unavailable' });
    }
  });

  it('open when revealed and none saved; saved with exactly three keys; archived keeps the saved one read-only', async () => {
    const id = await seed('revealed');
    expect(await loadProcessReflection(db, id)).toEqual({ status: 'open' });
    await saveProcessReflection(db, clock, id, input());
    const loaded = await loadProcessReflection(db, id);
    expect(loaded.status).toBe('saved');
    if (loaded.status !== 'saved') throw new Error('unreachable');
    expect(Object.keys(loaded.reflection).sort()).toEqual(['alternatives', 'attribution', 'nextTime']);
    expect(loaded.reflection).toEqual({ alternatives: input().alternatives, attribution: 'mostly_chance', nextTime: null });

    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [id]);
    expect(await loadProcessReflection(db, id)).toEqual(loaded);
    await expectCode(saveProcessReflection(db, clock, id, input()), 'already_saved');
  });
});

describe('D9: the Process Reflection is not part of any metric, event, notification or LLM call', () => {
  const ROOT = path.resolve(__dirname, '../..');
  const sources = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'testing' ? [] : sources(full);
      return /\.tsx?$/.test(entry.name) ? [full] : [];
    });

  it.each(['calibration', 'telemetry', 'llm', 'notifications'])('src/%s does not reference process_reflection or its exports', (module) => {
    const files = sources(path.join(ROOT, module));
    expect(files.length).toBeGreaterThan(0);
    const hits = files.filter((file) =>
      /process_reflection|ProcessReflection|processReflection|reflections\b|loadProcessReflection|ATTRIBUTION_VALUES/.test(
        fs.readFileSync(file, 'utf8'),
      ),
    );
    expect(hits).toEqual([]);
  });
});
