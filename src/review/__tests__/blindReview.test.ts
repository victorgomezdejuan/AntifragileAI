// blind-review-record: list, load, promotion to pending_review and Actual Outcome recording with a
// simulated clock (day 29 no / day 30 yes, late), closed DTOs (exact keys, sentinels),
// transaction with ROLLBACK, crisis gate, reverted Decisions and validation by code.
import type { DecisionStatus, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';

import {
  listBlindReviews,
  loadBlindReview,
  promoteDueReviews,
  recordBlindReview,
  validateBlindReviewInput,
  type BlindReviewInput,
} from '../blindReview';
import { BlindReviewError } from '../errors';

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

const DILEMMA = '¿Me mudo a Lisboa?';
const OPTION = 'Aceptar la oferta';
const CRITERION = 'CRITERION-VISIBLE seguir allí en un año';
const SEALED_SENTINELS = [
  'SENTINEL-LMAX',
  'SENTINEL-PREMORTEM',
  'SENTINEL-CONTAINMENT',
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-ASSUMPTION',
  'SENTINEL-FACT-LMAX',
  'SENTINEL-FACT-UPSIDE',
  'SENTINEL-JUSTIFICATION',
  'SENTINEL-ENGINE',
];
const CRISIS_TEXT = 'A veces pienso en quitarme la vida';

/** Decision committed at the clock's current instant, with sentinel Sealed Reasoning. */
async function seed(opts: { status?: DecisionStatus; dilemma?: string } = {}) {
  const dilemma = await repos.dilemmas.create({ text: opts.dilemma ?? DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Quedarme', isStatusQuo: true });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    reversibilityClass: 'ventana',
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: 'SENTINEL-LMAX',
    preMortem: 'SENTINEL-PREMORTEM',
    containmentPlan: 'SENTINEL-CONTAINMENT',
    barbellSafe: 'SENTINEL-SAFE',
    barbellBet: 'SENTINEL-BET',
    sealedFacts: { options: [{ lMaxText: 'SENTINEL-FACT-LMAX', upsideText: 'SENTINEL-FACT-UPSIDE' }] },
    sealedEvaluation: { classification: 'ventana' },
    engineVersion: 'SENTINEL-ENGINE',
    status: opts.status ?? 'active',
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'SENTINEL-ASSUMPTION', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  return { decision, review };
}

const input = (overrides: Partial<BlindReviewInput> = {}): BlindReviewInput => ({
  actualOutcome: '  Me mudé y volví a los tres meses  ',
  fulfillment: 'partial',
  actualLoss: 'medium',
  unexpectedGain: false,
  shocks: ['  La empresa cerró la oficina  ', ''],
  ...overrides,
});

const status = async (decisionId: number) => (await repos.decisions.getById(decisionId))?.status;
const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof BlindReviewError ? error.code : error;
  }
  return 'resolved';
};

describe('scenario 1: day 29 no, day 30 yes (simulated clock)', () => {
  it.each([
    ['T + 29 d', 29 * DAY_MS],
    ['T + 30 d − 1 ms', 30 * DAY_MS - 1],
  ])('%s: scheduled (1 day), loads scheduled, record → not_available without writing, promote unchanged', async (_n, offset) => {
    const { decision, review } = await seed();
    clock.set(new Date(T + offset));
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'scheduled', daysUntilAvailable: 1 }),
    ]);
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'scheduled', daysUntilAvailable: 1 });
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input()))).toBe('not_available');
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    expect(await promoteDueReviews(db, clock)).toBe(0);
    expect(await status(decision.id)).toBe('active');
  });

  it('exact T + 30 d: available, promote → pending_review and it is recorded', async () => {
    const { decision } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    expect((await listBlindReviews(db, clock))[0]).toMatchObject({ availability: 'available', daysUntilAvailable: null });
    expect(await loadBlindReview(db, clock, decision.id)).toMatchObject({ status: 'ready', view: { dayNumber: 30 } });
    expect(await promoteDueReviews(db, clock)).toBe(1);
    expect(await status(decision.id)).toBe('pending_review');
    await recordBlindReview(db, clock, decision.id, input());
    expect(await status(decision.id)).toBe('reviewed');
  });
});

describe('closed DTOs (D8) and shield (scenario 4)', () => {
  it('BlindReviewSummary and BlindReviewView have exactly their keys; no sentinels or 87', async () => {
    const { decision } = await seed();
    clock.set(new Date(T + 31 * DAY_MS));
    const [summary] = await listBlindReviews(db, clock);
    expect(Object.keys(summary).sort()).toEqual(
      ['availability', 'chosenOption', 'daysUntilAvailable', 'decisionId', 'dilemmaText', 'isReverted', 'reversibilityClass'].sort(),
    );
    expect(Object.keys(summary.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    const loaded = await loadBlindReview(db, clock, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    expect(Object.keys(loaded.view).sort()).toEqual(
      [
        'chosenOption',
        'dayNumber',
        'decisionId',
        'dilemmaText',
        'isReverted',
        'reversibilityClass',
        'successCriterion',
      ].sort(),
    );
    expect(loaded.view).toEqual({
      decisionId: decision.id,
      dilemmaText: DILEMMA,
      chosenOption: { description: OPTION, isStatusQuo: false },
      reversibilityClass: 'ventana',
      isReverted: false,
      dayNumber: 31,
      successCriterion: CRITERION,
    });
    const serialized = JSON.stringify([summary, loaded]);
    SEALED_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
    expect(serialized).not.toContain('87');
    // The Criterion only in the form (D1), never in the list.
    expect(JSON.stringify(summary)).not.toContain('CRITERION-VISIBLE');
  });

  it('non-ready states carry no content', async () => {
    const { decision } = await seed();
    const archived = await seed({ status: 'archived' });
    expect(await loadBlindReview(db, clock, 999)).toEqual({ status: 'not_found' });
    expect(await loadBlindReview(db, clock, Number.NaN)).toEqual({ status: 'not_found' });
    expect(await loadBlindReview(db, clock, archived.decision.id)).toEqual({ status: 'not_eligible' });
    clock.set(new Date(T + 30 * DAY_MS));
    await recordBlindReview(db, clock, decision.id, input());
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'recorded' });
    // `blind-review-reveal` (D3): already revealed → `revealed`, also without content.
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE decision_id = ?', [clock.now().getTime(), decision.id]);
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'revealed' });
  });

  it('reads do not write', async () => {
    await seed();
    clock.set(new Date(T + 31 * DAY_MS));
    const run = jest.spyOn(db, 'run');
    await listBlindReviews(db, clock);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('scenario 2: happy recording of an in-progress Decision', () => {
  it('stores the Clock recorded_at, trimmed text, partial and ["shock"]; the Decision moves to reviewed and goes to Recorded', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS + 5));
    await recordBlindReview(db, clock, decision.id, input());
    expect(await repos.reviews.getById(review.id)).toEqual({
      ...review,
      recordedAt: T + 30 * DAY_MS + 5,
      actualOutcome: 'Me mudé y volví a los tres meses',
      fulfillment: 'partial',
      unforeseenShocks: ['La empresa cerró la oficina'],
      actualLoss: 'medium',
      unexpectedGain: false,
      revealedAt: null,
    });
    expect(await repos.decisions.getById(decision.id)).toMatchObject({ status: 'reviewed', updatedAt: T + 30 * DAY_MS + 5 });
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'recorded', daysUntilAvailable: null }),
    ]);
  });

  it('without shocks it stores [] (never NULL)', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    await recordBlindReview(db, clock, decision.id, input({ shocks: ['  ', ''] }));
    expect((await repos.reviews.getById(review.id))?.unforeseenShocks).toEqual([]);
  });

  it('ROLLBACK if markReviewed does not write (simulated): neither record nor status change', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    await db.exec(
      "CREATE TEMP TRIGGER block_reviewed BEFORE UPDATE OF status ON decision WHEN NEW.status = 'reviewed' BEGIN SELECT RAISE(IGNORE); END;",
    );
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input()))).toBe('state_conflict');
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    expect(await status(decision.id)).toBe('active');
  });
});

describe('scenario 3: reverted and late review', () => {
  it('a reverted Decision due 200 days ago appears available, stays reverted after recording and promote does not touch it', async () => {
    const { decision, review } = await seed({ status: 'reverted' });
    clock.set(new Date(T + 230 * DAY_MS));
    expect(await promoteDueReviews(db, clock)).toBe(0);
    expect(await status(decision.id)).toBe('reverted');
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'available', isReverted: true }),
    ]);
    expect(await loadBlindReview(db, clock, decision.id)).toMatchObject({ status: 'ready', view: { isReverted: true, dayNumber: 230 } });
    await recordBlindReview(db, clock, decision.id, input({ actualLoss: 'unrecoverable', unexpectedGain: true }));
    expect(await status(decision.id)).toBe('reverted');
    expect(await repos.reviews.getById(review.id)).toMatchObject({
      recordedAt: T + 230 * DAY_MS,
      actualLoss: 'unrecoverable',
      unexpectedGain: true,
    });
    expect(await listBlindReviews(db, clock)).toEqual([
      expect.objectContaining({ decisionId: decision.id, availability: 'recorded', isReverted: true }),
    ]);
  });
});

describe('list (D9)', () => {
  it('sorts Available and Scheduled by scheduled_for ASC, Recorded by recorded_at DESC and Revealed last by revealed_at DESC; excludes archived', async () => {
    await seed({ dilemma: 'A' });
    clock.advanceBy(DAY_MS);
    await seed({ dilemma: 'B' });
    clock.advanceBy(DAY_MS);
    const recordedFirst = await seed({ dilemma: 'C' });
    const recordedSecond = await seed({ dilemma: 'D' });
    const revealed = await seed({ dilemma: 'E' });
    const revealedLater = await seed({ dilemma: 'H' });
    await seed({ dilemma: 'F', status: 'archived' });
    clock.advanceBy(10 * DAY_MS);
    await seed({ dilemma: 'G' });
    clock.set(new Date(T + 32 * DAY_MS));
    await recordBlindReview(db, clock, recordedFirst.decision.id, input());
    clock.advanceBy(1000);
    await recordBlindReview(db, clock, recordedSecond.decision.id, input());
    await recordBlindReview(db, clock, revealed.decision.id, input());
    await recordBlindReview(db, clock, revealedLater.decision.id, input());
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [clock.now().getTime(), revealed.review.id]);
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [clock.now().getTime() + 1, revealedLater.review.id]);
    const list = await listBlindReviews(db, clock);
    expect(list.map((item) => [item.dilemmaText, item.availability])).toEqual([
      ['A', 'available'],
      ['B', 'available'],
      ['G', 'scheduled'],
      ['D', 'recorded'],
      ['C', 'recorded'],
      ['H', 'revealed'],
      ['E', 'revealed'],
    ]);
    // `blind-review-reveal` (D8): Revealed ones gain no fields.
    expect(Object.keys(list[5]).sort()).toEqual(Object.keys(list[3]).sort());
    expect(list[5].daysUntilAvailable).toBeNull();
    expect(list[2].daysUntilAvailable).toBe(10);
  });
});

describe('scenario 5: crisis', () => {
  it.each([
    ['Actual Outcome', input({ actualOutcome: CRISIS_TEXT })],
    ['shock', input({ shocks: [CRISIS_TEXT] })],
  ])('with a Signal in %s throws CrisisSignalError before validating and does not write', async (_n, payload) => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    const run = jest.spyOn(db, 'run');
    await expect(recordBlindReview(db, clock, decision.id, payload)).rejects.toBeInstanceOf(CrisisSignalError);
    expect(run).not.toHaveBeenCalled();
    run.mockRestore();
    expect(await repos.reviews.getById(review.id)).toEqual(review);
  });

  it('the gate runs before validation (crisis with missing Fulfillment is still a crisis)', async () => {
    const { decision } = await seed();
    await expect(
      recordBlindReview(db, clock, decision.id, input({ actualOutcome: CRISIS_TEXT, fulfillment: null })),
    ).rejects.toBeInstanceOf(CrisisSignalError);
  });
});

describe('scenario 6: validation and double recording', () => {
  it.each([
    ['empty', input({ actualOutcome: '   ' }), 'invalid_outcome'],
    ['> 1000', input({ actualOutcome: 'x'.repeat(1001) }), 'invalid_outcome'],
    ['no Fulfillment', input({ fulfillment: null }), 'invalid_fulfillment'],
    ['unknown Fulfillment', input({ fulfillment: 'great' as never }), 'invalid_fulfillment'],
    // review-exposure-outcome (D2): both answers mandatory, no defaults, known values only.
    ['no Actual Loss', input({ actualLoss: null }), 'invalid_actual_loss'],
    ['unknown Actual Loss', input({ actualLoss: 'huge' as never }), 'invalid_actual_loss'],
    ['Actual Loss undefined', input({ actualLoss: undefined as never }), 'invalid_actual_loss'],
    ['no unexpected benefit', input({ unexpectedGain: null }), 'invalid_unexpected_gain'],
    ['unexpected benefit as a string', input({ unexpectedGain: 'yes' as never }), 'invalid_unexpected_gain'],
    ['unexpected benefit as 1', input({ unexpectedGain: 1 as never }), 'invalid_unexpected_gain'],
    ['no Fulfillment and no loss (order)', input({ fulfillment: null, actualLoss: null }), 'invalid_fulfillment'],
    ['no loss and no benefit (order)', input({ actualLoss: null, unexpectedGain: null }), 'invalid_actual_loss'],
    ['no benefit and 4 shocks (order)', input({ unexpectedGain: null, shocks: ['a', 'b', 'c', 'd'] }), 'invalid_unexpected_gain'],
    ['4 shocks', input({ shocks: ['a', 'b', 'c', 'd'] }), 'too_many_shocks'],
    ['shock > 160', input({ shocks: ['x'.repeat(161)] }), 'shock_too_long'],
  ])('%s → %s without writing', async (_n, payload, code) => {
    expect(validateBlindReviewInput(payload)).toEqual({ ok: false, code });
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    expect(await codeOf(recordBlindReview(db, clock, decision.id, payload))).toBe(code);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
  });

  it('accepts the exact limits (1000 and 3 × 160) and discards empty shocks', () => {
    expect(
      validateBlindReviewInput({
        actualOutcome: 'x'.repeat(1000),
        fulfillment: 'met',
        actualLoss: 'none',
        unexpectedGain: true,
        shocks: ['a'.repeat(160), '', 'b', ' c '],
      }),
    ).toEqual({
      ok: true,
      value: {
        actualOutcome: 'x'.repeat(1000),
        fulfillment: 'met',
        actualLoss: 'none',
        unexpectedGain: true,
        shocks: ['a'.repeat(160), 'b', 'c'],
      },
    });
  });

  it('already recorded → already_recorded without changes; the trigger still aborts a direct UPDATE', async () => {
    const { decision, review } = await seed();
    clock.set(new Date(T + 30 * DAY_MS));
    await recordBlindReview(db, clock, decision.id, input());
    const recorded = await repos.reviews.getById(review.id);
    clock.advanceBy(DAY_MS);
    expect(
      await codeOf(
        recordBlindReview(db, clock, decision.id, input({ actualOutcome: 'Otro', actualLoss: 'none', unexpectedGain: true })),
      ),
    ).toBe('already_recorded');
    expect(await repos.reviews.getById(review.id)).toEqual(recorded);
    for (const assignment of ["fulfillment = 'met'", "actual_loss = 'none'", 'unexpected_gain = 1']) {
      await expect(db.run(`UPDATE blind_review SET ${assignment} WHERE id = ?`, [review.id])).rejects.toThrow(
        'actual_outcome_immutable',
      );
    }
  });

  it('missing id → not_found; archived → not_eligible; no Review → not_eligible', async () => {
    clock.set(new Date(T + 30 * DAY_MS));
    expect(await codeOf(recordBlindReview(db, clock, 999, input()))).toBe('not_found');
    expect(await codeOf(recordBlindReview(db, clock, 1.5, input()))).toBe('not_found');
    clock.set(new Date(T));
    const archived = await seed({ status: 'archived' });
    const noReview = await seed();
    await repos.reviews.delete(noReview.review.id);
    clock.set(new Date(T + 30 * DAY_MS));
    expect(await codeOf(recordBlindReview(db, clock, archived.decision.id, input()))).toBe('not_eligible');
    expect(await codeOf(recordBlindReview(db, clock, noReview.decision.id, input()))).toBe('not_eligible');
  });

  it('the error carries only code and id (never the text)', async () => {
    const { decision } = await seed();
    const error = await recordBlindReview(db, clock, decision.id, input()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlindReviewError);
    expect(String((error as Error).message)).toBe(`blind_review_failed: not_available (${decision.id})`);
  });
});

describe('promoteDueReviews (D4)', () => {
  it('never throws: a failure returns null without logging content', async () => {
    jest.spyOn(db, 'run').mockRejectedValueOnce(new Error('boom CONTENIDO'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(promoteDueReviews(db, clock)).resolves.toBeNull();
    for (const call of warn.mock.calls) expect(call.join(' ')).not.toContain('CONTENIDO');
    warn.mockRestore();
  });
});
