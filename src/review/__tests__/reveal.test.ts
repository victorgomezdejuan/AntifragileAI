// blind-review-reveal: Recorded → Revealed state machine with a fixed clock (idempotent, without
// changing decision.status), no reveal without recording, no edits after revealing, closed DTO
// (exact keys, sentinels) and content-free reads in every non-`ready` state.
import type { DecisionStatus, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { MIGRATIONS, runMigrations } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { evaluate, type OptionFacts } from '@/engine';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { revertDecision } from '@/tracking';

import {
  isRevertedDecision,
  listBlindReviews,
  loadBlindReview,
  recordBlindReview,
  type BlindReviewInput,
} from '../blindReview';
import { BlindReviewError } from '../errors';
import { loadRevealedReview, REVEAL_VIEW_STATUSES, revealBlindReview } from '../reveal';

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
const CRITERION = 'Seguir allí en un año';
const PREMORTEM = 'PREMORTEM-VISIBLE no encuentro piso';
const CONTAINMENT = 'CONTAINMENT-VISIBLE mantener el piso de Madrid';
// `canica-experiment-framing`: sealed Experiment of a Canica (only with `canica: true`).
const EXPERIMENT = {
  learning: 'EXPERIMENT-LEARNING si alguien pagaría',
  costCap: 'EXPERIMENT-COSTCAP 20 € y dos tardes',
  stopRule: 'EXPERIMENT-STOPRULE paro tras dos sesiones',
};
/** Hidden before the reveal (the sealed L_max text is shown after it: `review-exposure-outcome` D6). */
const HIDDEN_SENTINELS = [
  'SENTINEL-LMAX',
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-ASSUMPTION',
  'SENTINEL-FACT-LMAX',
  'SENTINEL-FACT-UPSIDE',
  'SENTINEL-JUSTIFICATION',
  'SENTINEL-ENGINE',
];

/** Hidden even after the reveal. */
const NEVER_SHOWN_SENTINELS = HIDDEN_SENTINELS.filter((sentinel) => sentinel !== 'SENTINEL-LMAX');

type Magnitude = OptionFacts['lMax']['magnitude'];

const facts = (optionId: number, magnitude: Magnitude = 'low'): OptionFacts => ({
  optionId,
  isStatusQuo: false,
  reversibility: 'no',
  reversalCost: 'high',
  ruinRisk: false,
  ruinDomains: [],
  lMax: { text: 'SENTINEL-FACT-LMAX', boundedness: null, magnitude },
  upside: { text: 'SENTINEL-FACT-UPSIDE', shape: 'bounded', magnitude: null },
  harmAccelerates: false,
  gainsFromVariability: true,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  reliesOnUntestedNovelty: true,
  longStandingAlternativeExists: true,
  addsComplexity: false,
  subtractiveAlternativeExists: false,
  locksIn: false,
  opensOptions: null,
});

/** Ventana Decision committed at T with a real sealed Evaluation and sentinel Sealed Reasoning. */
type SeedOptions = {
  status?: DecisionStatus;
  canica?: boolean;
  experiment?: boolean;
  /** Sealed L_max size of the chosen Option (`review-exposure-outcome`); default `low`. */
  magnitude?: Magnitude;
  /** Decision L_max text; default the sentinel. */
  lMax?: string;
};

async function seed(opts: SeedOptions = {}) {
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  const sealedFacts = {
    options: [facts(option.id, opts.magnitude === undefined ? 'low' : opts.magnitude)],
    candidateAssumptions: [],
    confirmedByUser: true,
  };
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    ...(opts.canica
      ? {}
      : {
          reversibilityClass: 'ventana' as const,
          preMortem: PREMORTEM,
          containmentPlan: CONTAINMENT,
          sealedFacts,
          sealedEvaluation: { ...evaluate(sealedFacts), engineVersion: 'SENTINEL-ENGINE' },
        }),
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: opts.lMax ?? 'SENTINEL-LMAX',
    barbellSafe: 'SENTINEL-SAFE',
    barbellBet: 'SENTINEL-BET',
    engineVersion: 'SENTINEL-ENGINE',
    status: opts.status ?? 'active',
    experiment: opts.experiment ? EXPERIMENT : null,
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'SENTINEL-ASSUMPTION', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: T + 30 * DAY_MS });
  return { decision, review };
}

const input = (overrides: Partial<BlindReviewInput> = {}): BlindReviewInput => ({
  actualOutcome: 'Me mudé y volví a los tres meses',
  fulfillment: 'partial',
  actualLoss: 'small',
  unexpectedGain: false,
  shocks: ['La empresa cerró la oficina'],
  ...overrides,
});

/** Records at T + 31 d (the Decision moves to reviewed, or stays reverted). */
async function seedRecorded(opts: SeedOptions = {}, overrides: Partial<BlindReviewInput> = {}) {
  const seeded = await seed(opts);
  clock.set(new Date(T + 31 * DAY_MS));
  await recordBlindReview(db, clock, seeded.decision.id, input(overrides));
  return seeded;
}

const status = async (decisionId: number) => (await repos.decisions.getById(decisionId))?.status;
const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof BlindReviewError ? error.code : error;
  }
  return 'resolved';
};

describe('scenario 1: Recorded → Revealed (fixed clock)', () => {
  it('writes revealed_at = Clock without changing decision.status; moves from Recorded to Revealed; idempotent', async () => {
    const { decision, review } = await seedRecorded();
    const recorded = await repos.reviews.getById(review.id);
    const decisionBefore = await repos.decisions.getById(decision.id);
    expect(decisionBefore?.status).toBe('reviewed');
    expect((await listBlindReviews(db, clock)).map((i) => i.availability)).toEqual(['recorded']);
    expect(await loadRevealedReview(db, decision.id)).toEqual({ status: 'not_revealed' });

    clock.set(new Date(T + 40 * DAY_MS));
    const revealedAt = clock.now().getTime();
    // D8 of `beta-anonymous-events`: `revealed: true` only when this call writes.
    await expect(revealBlindReview(db, clock, decision.id)).resolves.toEqual({ revealed: true });
    expect(await repos.reviews.getById(review.id)).toEqual({ ...recorded, revealedAt });
    expect(await repos.decisions.getById(decision.id)).toEqual(decisionBefore);
    expect(await loadBlindReview(db, clock, decision.id)).toEqual({ status: 'revealed' });
    expect((await loadRevealedReview(db, decision.id)).status).toBe('ready');
    expect((await listBlindReviews(db, clock)).map((i) => i.availability)).toEqual(['revealed']);

    // Second call (T + 1): success without writing.
    clock.advanceBy(1);
    const run = jest.spyOn(db, 'run');
    await expect(revealBlindReview(db, clock, decision.id)).resolves.toEqual({ revealed: false });
    expect(run.mock.calls.filter(([sql]) => /^\s*UPDATE/i.test(sql))).toHaveLength(1);
    run.mockRestore();
    expect((await repos.reviews.getById(review.id))?.revealedAt).toBe(revealedAt);
    expect(await status(decision.id)).toBe('reviewed');
  });

  it('scenario 5: a recorded reverted Decision is revealed and stays reverted', async () => {
    const { decision, review } = await seedRecorded({ status: 'reverted' });
    await expect(revealBlindReview(db, clock, decision.id)).resolves.toEqual({ revealed: true });
    expect((await repos.reviews.getById(review.id))?.revealedAt).toBe(clock.now().getTime());
    expect(await status(decision.id)).toBe('reverted');
    const loaded = await loadRevealedReview(db, decision.id);
    expect(loaded.status === 'ready' && loaded.view.isReverted).toBe(true);
  });
});

describe('scenario 2: no reveal without recording', () => {
  it.each(['active', 'pending_review', 'reverted'] as const)(
    'Scheduled or Available without recording (%s) → not_recorded; revealed_at stays NULL; no content',
    async (decisionStatus) => {
      const { decision, review } = await seed({ status: decisionStatus });
      for (const at of [T + DAY_MS, T + 31 * DAY_MS]) {
        clock.set(new Date(at));
        expect(await codeOf(revealBlindReview(db, clock, decision.id))).toBe('not_recorded');
        expect(await repos.reviews.getById(review.id)).toEqual(review);
        expect(await status(decision.id)).toBe(decisionStatus);
        expect(await loadRevealedReview(db, decision.id)).toEqual({ status: 'not_recorded' });
      }
    },
  );

  it('missing or non-integer id → not_found; no Review → not_eligible; recorded archived → state_conflict', async () => {
    expect(await codeOf(revealBlindReview(db, clock, 999))).toBe('not_found');
    expect(await codeOf(revealBlindReview(db, clock, 1.5))).toBe('not_found');
    expect(await codeOf(revealBlindReview(db, clock, Number.NaN))).toBe('not_found');
    expect(await loadRevealedReview(db, 999)).toEqual({ status: 'not_found' });
    expect(await loadRevealedReview(db, 1.5)).toEqual({ status: 'not_found' });

    const noReview = await seed();
    await repos.reviews.delete(noReview.review.id);
    expect(await codeOf(revealBlindReview(db, clock, noReview.decision.id))).toBe('not_eligible');
    expect(await loadRevealedReview(db, noReview.decision.id)).toEqual({ status: 'not_eligible' });

    const archived = await seedRecorded();
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [archived.decision.id]);
    expect(await codeOf(revealBlindReview(db, clock, archived.decision.id))).toBe('state_conflict');
    expect((await repos.reviews.getById(archived.review.id))?.revealedAt).toBeNull();
  });

  it('the error carries only code and id', async () => {
    const { decision } = await seed();
    const error = await revealBlindReview(db, clock, decision.id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlindReviewError);
    expect((error as Error).message).toBe(`blind_review_failed: not_recorded (${decision.id})`);
  });
});

describe('scenario 3: no edits after revealing', () => {
  it('recordBlindReview → already_recorded; a direct UPDATE is aborted by the triggers', async () => {
    const { decision, review } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const revealed = await repos.reviews.getById(review.id);
    expect(await codeOf(recordBlindReview(db, clock, decision.id, input({ actualOutcome: 'Otro' })))).toBe('already_recorded');
    for (const sql of [
      "UPDATE blind_review SET actual_outcome = 'otro' WHERE id = ?",
      "UPDATE blind_review SET fulfillment = 'met' WHERE id = ?",
      "UPDATE blind_review SET unforeseen_shocks_json = '[]' WHERE id = ?",
      'UPDATE blind_review SET recorded_at = recorded_at + 1 WHERE id = ?',
    ]) {
      await expect(db.run(sql, [review.id])).rejects.toThrow('actual_outcome_immutable');
    }
    await expect(db.run('UPDATE blind_review SET revealed_at = NULL WHERE id = ?', [review.id])).rejects.toThrow(
      'revealed_at_immutable',
    );
    await expect(db.run('UPDATE blind_review SET revealed_at = 1 WHERE id = ?', [review.id])).rejects.toThrow(
      'revealed_at_immutable',
    );
    expect(await repos.reviews.getById(review.id)).toEqual(revealed);
  });
});

describe('scenario 4: closed DTO (D4) only after revealing', () => {
  it('BlindReviewRevealView has exactly its keys (nested ones too) and only the allowed content', async () => {
    const { decision } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const loaded = await loadRevealedReview(db, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    const { view } = loaded;
    expect(Object.keys(view).sort()).toEqual(
      [
        'chosenOption',
        'decisionId',
        'dilemmaText',
        'isReverted',
        'original',
        'outcome',
        'recordedDayNumber',
        'reversibilityClass',
      ].sort(),
    );
    expect(Object.keys(view.chosenOption).sort()).toEqual(['description', 'isStatusQuo']);
    expect(Object.keys(view.original).sort()).toEqual(
      ['containmentPlan', 'evaluation', 'experiment', 'initialConfidence', 'lMax', 'preMortem', 'successCriterion'].sort(),
    );
    expect(Object.keys(view.original.lMax).sort()).toEqual(['magnitude', 'text']);
    expect(Object.keys(view.outcome).sort()).toEqual(
      ['actualOutcome', 'exposure', 'fulfillment', 'unforeseenShocks'].sort(),
    );
    expect(Object.keys(view.outcome.exposure ?? {}).sort()).toEqual(['actualLoss', 'downside', 'unexpectedGain']);
    expect(view).toEqual({
      decisionId: decision.id,
      dilemmaText: DILEMMA,
      chosenOption: { description: OPTION, isStatusQuo: false },
      reversibilityClass: 'ventana',
      isReverted: false,
      recordedDayNumber: 31,
      original: {
        successCriterion: CRITERION,
        initialConfidence: 87,
        preMortem: PREMORTEM,
        containmentPlan: CONTAINMENT,
        experiment: null,
        lMax: { text: 'SENTINEL-LMAX', magnitude: 'low' },
        evaluation: {
          optionClass: 'ventana',
          classByDoubt: false,
          profile: 'concave',
          profileByDoubt: true,
          concaveWarning: true,
          warningByDoubt: true,
          signals: [{ code: 'lindy', byDoubt: false }],
        },
      },
      outcome: {
        actualOutcome: 'Me mudé y volví a los tres meses',
        fulfillment: 'partial',
        unforeseenShocks: ['La empresa cerró la oficina'],
        exposure: { actualLoss: 'small', unexpectedGain: false, downside: 'held' },
      },
    });
    const serialized = JSON.stringify(view);
    NEVER_SHOWN_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
    expect(serialized).not.toContain('%');
  });

  it.each([
    ['medium', 'small', 'held'],
    ['low', 'medium', 'exceeded'],
    ['high', 'large', 'held'],
    ['low', 'unrecoverable', 'exceeded'],
    [null, 'unrecoverable', 'exceeded'],
    [null, 'small', 'not_comparable'],
    [null, 'none', 'held'],
  ] as const)(
    'review-exposure-outcome D4/D6: sealed size %s and loss %s → %s (derived on read, never stored)',
    async (magnitude, actualLoss, downside) => {
      const { decision } = await seedRecorded({ magnitude, lMax: 'Perder 3.000 € de ahorro' }, { actualLoss, unexpectedGain: true });
      await revealBlindReview(db, clock, decision.id);
      const loaded = await loadRevealedReview(db, decision.id);
      if (loaded.status !== 'ready') throw new Error('expected ready');
      expect(loaded.view.original.lMax).toEqual({ text: 'Perder 3.000 € de ahorro', magnitude });
      expect(loaded.view.outcome.exposure).toEqual({ actualLoss, unexpectedGain: true, downside });
      const row = await db.getFirst<Record<string, unknown>>('SELECT * FROM blind_review WHERE decision_id = ?', [decision.id]);
      expect(Object.keys(row ?? {})).not.toContain('downside');
      expect(JSON.stringify(row)).not.toContain(downside);
    },
  );

  it('review-exposure-outcome D6: an empty or blank sealed L_max text → null; a Canica with unreadable Facts → size null', async () => {
    const blank = await seedRecorded({ lMax: '   ' });
    await revealBlindReview(db, clock, blank.decision.id);
    const loadedBlank = await loadRevealedReview(db, blank.decision.id);
    if (loadedBlank.status !== 'ready') throw new Error('expected ready');
    expect(loadedBlank.view.original.lMax).toEqual({ text: null, magnitude: 'low' });

    const canica = await seedRecorded({ canica: true, lMax: '' }, { actualLoss: 'small' });
    await revealBlindReview(db, clock, canica.decision.id);
    const loadedCanica = await loadRevealedReview(db, canica.decision.id);
    if (loadedCanica.status !== 'ready') throw new Error('expected ready');
    expect(loadedCanica.view.original.lMax).toEqual({ text: null, magnitude: null });
    expect(loadedCanica.view.outcome.exposure).toEqual({ actualLoss: 'small', unexpectedGain: false, downside: 'not_comparable' });
  });

  it('before revealing no read carries Confidence, Pre-mortem or Containment', async () => {
    const { decision } = await seedRecorded();
    const results = [
      await loadRevealedReview(db, decision.id),
      await loadBlindReview(db, clock, decision.id),
      await listBlindReviews(db, clock),
    ];
    const serialized = JSON.stringify(results);
    expect(serialized).not.toContain('87');
    expect(serialized).not.toContain('PREMORTEM-VISIBLE');
    expect(serialized).not.toContain('CONTAINMENT-VISIBLE');
    expect(serialized).not.toContain(CRITERION);
    HIDDEN_SENTINELS.forEach((sentinel) => expect(serialized).not.toContain(sentinel));
  });

  it('scenario 5/6: Canica without Pre-mortem or Containment and with the fixture sealed Evaluation (invalid) → null', async () => {
    const { decision } = await seedRecorded({ canica: true });
    await revealBlindReview(db, clock, decision.id);
    const loaded = await loadRevealedReview(db, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    expect(loaded.view.reversibilityClass).toBe('canica');
    expect(loaded.view.original).toMatchObject({ preMortem: null, containmentPlan: null, evaluation: null });
  });

  it('canica-experiment-framing D9: a sealed Experiment is in original.experiment only once revealed', async () => {
    const { decision } = await seedRecorded({ canica: true, experiment: true });
    const before = JSON.stringify([
      await loadRevealedReview(db, decision.id),
      await loadBlindReview(db, clock, decision.id),
      await listBlindReviews(db, clock),
    ]);
    expect(before).not.toContain('EXPERIMENT-');
    await revealBlindReview(db, clock, decision.id);
    const loaded = await loadRevealedReview(db, decision.id);
    if (loaded.status !== 'ready') throw new Error('expected ready');
    expect(loaded.view.original.experiment).toEqual(EXPERIMENT);
    expect(Object.keys(loaded.view.original.experiment ?? {}).sort()).toEqual(['costCap', 'learning', 'stopRule']);
  });

  it('reads do not write', async () => {
    const { decision } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const run = jest.spyOn(db, 'run');
    await loadRevealedReview(db, decision.id);
    await loadBlindReview(db, clock, decision.id);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('review-exposure-outcome D6: Review recorded before v11', () => {
  it('migrated from v10 the reveal works, shows the L_max and exposure is null; the columns cannot be back-filled', async () => {
    const legacyDb = await createNodeSqliteDatabase(':memory:');
    try {
      await runMigrations(legacyDb, MIGRATIONS.slice(0, 10));
      const legacyRepos = repositories(legacyDb, clock);
      const dilemma = await legacyRepos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
      const option = await legacyRepos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
      const sealedFacts = { options: [facts(option.id, 'medium')], candidateAssumptions: [], confirmedByUser: true };
      const decision = await legacyRepos.decisions.create({
        ...canicaDecision(dilemma.id, option.id),
        lMax: 'Perder 3.000 € de ahorro',
        sealedFacts,
        status: 'reviewed',
      });
      await legacyDb.run('INSERT INTO blind_review (decision_id, scheduled_for) VALUES (?, ?)', [decision.id, T + 30 * DAY_MS]);
      await legacyDb.run(
        "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE decision_id = ?",
        [T + 31 * DAY_MS, decision.id],
      );
      await expect(runMigrations(legacyDb)).resolves.toEqual({ from: 10, to: MIGRATIONS.length });

      expect(await loadRevealedReview(legacyDb, decision.id)).toEqual({ status: 'not_revealed' });
      clock.set(new Date(T + 32 * DAY_MS));
      await expect(revealBlindReview(legacyDb, clock, decision.id)).resolves.toEqual({ revealed: true });
      const loaded = await loadRevealedReview(legacyDb, decision.id);
      if (loaded.status !== 'ready') throw new Error('expected ready');
      expect(loaded.view.original.lMax).toEqual({ text: 'Perder 3.000 € de ahorro', magnitude: 'medium' });
      expect(loaded.view.outcome.exposure).toBeNull();
      await expect(
        legacyDb.run("UPDATE blind_review SET actual_loss = 'small', unexpected_gain = 0 WHERE decision_id = ?", [decision.id]),
      ).rejects.toThrow('actual_outcome_immutable');
    } finally {
      await legacyDb.close();
    }
  });
});

describe('decision-history D4/D5: archived Decisions', () => {
  /** Revealed reverted Decision whose revert went through `revertDecision` (log row `revert`). */
  async function seedRevealedReverted() {
    const seeded = await seed();
    await db.run("UPDATE assumption SET state = 'broken' WHERE decision_id = ?", [seeded.decision.id]);
    await revertDecision(db, clock, seeded.decision.id);
    clock.set(new Date(T + 31 * DAY_MS));
    await recordBlindReview(db, clock, seeded.decision.id, input());
    await revealBlindReview(db, clock, seeded.decision.id);
    return seeded;
  }

  it('REVEAL_VIEW_STATUSES adds archived to the recorded statuses', () => {
    expect([...REVEAL_VIEW_STATUSES]).toEqual(['reviewed', 'reverted', 'archived']);
  });

  it('the revealed comparison stays readable after archiving; the Review tab excludes it; markRevealed still refuses archived', async () => {
    const { decision } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    const before = await loadRevealedReview(db, decision.id);
    await expect(repos.decisions.markArchived(decision.id)).resolves.toBe(true);
    expect(await loadRevealedReview(db, decision.id)).toEqual(before);
    expect(await listBlindReviews(db, clock)).toEqual([]);

    // A recorded but unrevealed archived Decision (only possible by direct SQL) is never revealed.
    const other = await seedRecorded();
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [other.decision.id]);
    expect(await codeOf(revealBlindReview(db, clock, other.decision.id))).toBe('state_conflict');
    expect(await loadRevealedReview(db, other.decision.id)).toEqual({ status: 'not_revealed' });
  });

  it('an archived reverted Decision keeps isReverted (derived from the revert log row)', async () => {
    const { decision } = await seedRevealedReverted();
    expect(await status(decision.id)).toBe('reverted');
    await expect(repos.decisions.markArchived(decision.id)).resolves.toBe(true);
    const archived = (await repos.decisions.getById(decision.id))!;
    expect(archived.status).toBe('archived');
    expect(await isRevertedDecision(db, archived)).toBe(true);
    const loaded = await loadRevealedReview(db, decision.id);
    expect(loaded.status === 'ready' && loaded.view.isReverted).toBe(true);
  });

  it('an archived reviewed Decision (no revert row) is not reverted', async () => {
    const { decision } = await seedRecorded();
    await revealBlindReview(db, clock, decision.id);
    await repos.decisions.markArchived(decision.id);
    const archived = (await repos.decisions.getById(decision.id))!;
    expect(await isRevertedDecision(db, archived)).toBe(false);
    const loaded = await loadRevealedReview(db, decision.id);
    expect(loaded.status === 'ready' && loaded.view.isReverted).toBe(false);
  });
});
