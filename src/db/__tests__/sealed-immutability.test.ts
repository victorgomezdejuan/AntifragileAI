// Scenario 5: the Sealed Reasoning and the recorded Actual Outcome are immutable in the database
// itself. Tested with raw SQL, bypassing the repositories (which expose no editing).
import { createFixedClock, DAY_MS } from '@/lib/clock';

import { createOptionFactsRepository } from '../optionFactsRepository';

import { canicaDecision, committedDecision, FIXED_NOW, migratedDatabase, repositories } from '../testing/fixtures';
import type { SqlDatabase, SqlValue } from '../types';

const NOW = FIXED_NOW.getTime();

let db: SqlDatabase;
let repos: ReturnType<typeof repositories>;
let seeded: Awaited<ReturnType<typeof committedDecision>>;

beforeEach(async () => {
  ({ db, repos } = await migratedDatabase());
  seeded = await committedDecision(repos);
});

afterEach(async () => {
  await db.close();
});

const decisionColumn = async (column: string) =>
  (await db.getFirst<Record<string, SqlValue>>(`SELECT ${column} AS value FROM decision WHERE id = ?`, [
    seeded.decision.id,
  ]))?.value;

describe('Decision: Sealed Reasoning', () => {
  it.each<[string, SqlValue]>([
    ['pre_mortem', 'x'],
    ['containment_plan', 'x'],
    ['initial_confidence', 99],
    ['success_criterion', 'other'],
    ['sealed_evaluation_json', '{}'],
    ['sealed_facts_json', '{}'],
    ['chosen_option_id', 1],
    ['reversibility_class', 'ventana'],
    ['l_max', 'other'],
    ['barbell_safe', 's'],
    ['barbell_bet', 'b'],
    ['engine_version', '9.9.9'],
    ['committed_at', 0],
    ['dilemma_id', 1],
  ])('UPDATE decision SET %s fails with sealed_reasoning_immutable', async (column, value) => {
    const before = await decisionColumn(column);

    await expect(db.run(`UPDATE decision SET ${column} = ? WHERE id = ?`, [value, seeded.decision.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );

    expect(await decisionColumn(column)).toBe(before);
  });

  // canica-experiment-framing (D1): `decision_experiment_sealed` (v10), also NULL -> text.
  it.each(['experiment_learning', 'experiment_cost_cap', 'experiment_stop_rule'])(
    'UPDATE decision SET %s (NULL -> text) fails with sealed_reasoning_immutable',
    async (column) => {
      await expect(db.run(`UPDATE decision SET ${column} = 'x' WHERE id = ?`, [seeded.decision.id])).rejects.toThrow(
        'sealed_reasoning_immutable',
      );
      expect(await decisionColumn(column)).toBeNull();
    },
  );

  it.each(['experiment_learning', 'experiment_cost_cap', 'experiment_stop_rule'])(
    'UPDATE decision SET %s (text -> text) fails with sealed_reasoning_immutable',
    async (column) => {
      const dilemma = await repos.dilemmas.create({ text: 'e', language: 'es', status: 'committed' });
      const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'o', isStatusQuo: false });
      const withExperiment = await repos.decisions.create({
        ...canicaDecision(dilemma.id, option.id),
        experiment: { learning: 'l', costCap: 'c', stopRule: 's' },
      });
      await expect(db.run(`UPDATE decision SET ${column} = 'other' WHERE id = ?`, [withExperiment.id])).rejects.toThrow(
        'sealed_reasoning_immutable',
      );
      await expect(db.run(`UPDATE decision SET ${column} = NULL WHERE id = ?`, [withExperiment.id])).rejects.toThrow(
        'sealed_reasoning_immutable',
      );
      expect((await repos.decisions.getById(withExperiment.id))?.experiment).toEqual({
        learning: 'l',
        costCap: 'c',
        stopRule: 's',
      });
    },
  );

  it('UPDATE decision SET status, updated_at works', async () => {
    await db.run("UPDATE decision SET status = 'reverted', updated_at = ? WHERE id = ?", [NOW + 1, seeded.decision.id]);

    expect(await repos.decisions.getById(seeded.decision.id)).toMatchObject({ status: 'reverted', updatedAt: NOW + 1 });
  });
});

describe('Committed Dilemma and Options', () => {
  it('the text of a committed Dilemma does not change and its status does not leave committed', async () => {
    await expect(db.run("UPDATE dilemma SET text = 'otro' WHERE id = ?", [seeded.dilemma.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [seeded.dilemma.id])).rejects.toThrow(
      'dilemma_status_final',
    );
    expect(await repos.dilemmas.getById(seeded.dilemma.id)).toMatchObject({ text: '¿Cambio de equipo?', status: 'committed' });
  });

  it('a discarded Dilemma does not change status; a draft one can be edited', async () => {
    const discarded = await repos.dilemmas.create({ text: 'd', language: 'es', status: 'discarded' });
    await expect(db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [discarded.id])).rejects.toThrow(
      'dilemma_status_final',
    );

    const draft = await repos.dilemmas.create({ text: 'd', language: 'es' });
    await db.run("UPDATE dilemma SET text = 'e', status = 'evaluated' WHERE id = ?", [draft.id]);
    expect(await repos.dilemmas.getById(draft.id)).toMatchObject({ text: 'e', status: 'evaluated' });
  });

  it('the Options of a committed Dilemma cannot be edited', async () => {
    await expect(db.run("UPDATE option SET description = 'x' WHERE id = ?", [seeded.change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('UPDATE option SET hidden = 1 WHERE id = ?', [seeded.statusQuo.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
  });

  it('deleting the Decision a Dilemma replaces sets replaces_decision_id to NULL', async () => {
    const next = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: seeded.decision.id });

    await repos.decisions.delete(seeded.decision.id);

    expect(await repos.dilemmas.getById(next.id)).toMatchObject({ replacesDecisionId: null });
  });
});

describe('Assumptions', () => {
  it('text, weight and position are sealed; the state can change; the history is insert-only', async () => {
    const assumption = await repos.assumptions.create({
      decisionId: seeded.decision.id,
      position: 0,
      text: 'Mi equipo me acoge',
      weight: 'key',
    });

    for (const [column, value] of [
      ['text', 'other'],
      ['weight', 'secondary'],
      ['position', 5],
    ] as const) {
      await expect(db.run(`UPDATE assumption SET ${column} = ? WHERE id = ?`, [value, assumption.id])).rejects.toThrow(
        'sealed_reasoning_immutable',
      );
    }

    await db.run("UPDATE assumption SET state = 'broken', updated_at = ? WHERE id = ?", [NOW + 1, assumption.id]);
    expect(await repos.assumptions.getById(assumption.id)).toMatchObject({
      text: 'Mi equipo me acoge',
      state: 'broken',
      updatedAt: NOW + 1,
    });

    await db.run(
      "INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at) VALUES (?, 'intact', 'broken', 'manual', ?)",
      [assumption.id, NOW + 1],
    );
    await expect(db.run("UPDATE assumption_change SET to_state = 'weakened'")).rejects.toThrow(
      'assumption_change_append_only',
    );
  });
});

describe('Blind Review: Actual Outcome', () => {
  let reviewId: number;

  beforeEach(async () => {
    reviewId = (await repos.reviews.create({ decisionId: seeded.decision.id, scheduledFor: NOW + 30 * DAY_MS })).id;
  });

  const record = () =>
    db.run(
      "UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'Me quedé', fulfillment = 'partial', unforeseen_shocks_json = '[]' WHERE id = ?",
      [NOW + 31 * DAY_MS, reviewId],
    );

  it('scheduled_for is immutable', async () => {
    await expect(db.run('UPDATE blind_review SET scheduled_for = 0 WHERE id = ?', [reviewId])).rejects.toThrow(
      'scheduled_for_immutable',
    );
  });

  it('it is not revealed before recording nor recorded partially', async () => {
    await expect(db.run('UPDATE blind_review SET revealed_at = 1 WHERE id = ?', [reviewId])).rejects.toThrow(/CHECK/);
    await expect(db.run("UPDATE blind_review SET actual_outcome = 'x' WHERE id = ?", [reviewId])).rejects.toThrow(
      /CHECK/,
    );
  });

  it('recording with all three fields works and afterwards the Actual Outcome does not change', async () => {
    await record();
    expect(await repos.reviews.getById(reviewId)).toMatchObject({
      recordedAt: NOW + 31 * DAY_MS,
      actualOutcome: 'Me quedé',
      fulfillment: 'partial',
      unforeseenShocks: [],
      revealedAt: null,
    });

    for (const assignment of [
      "actual_outcome = 'otro'",
      "fulfillment = 'met'",
      'recorded_at = 1',
      "unforeseen_shocks_json = '[\"x\"]'",
    ]) {
      await expect(db.run(`UPDATE blind_review SET ${assignment} WHERE id = ?`, [reviewId])).rejects.toThrow(
        'actual_outcome_immutable',
      );
    }
    expect(await repos.reviews.getById(reviewId)).toMatchObject({ actualOutcome: 'Me quedé', fulfillment: 'partial' });
  });

  it('revealed_at is set only once after recording', async () => {
    await record();
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [NOW + 32 * DAY_MS, reviewId]);

    await expect(db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [NOW, reviewId])).rejects.toThrow(
      'revealed_at_immutable',
    );
    expect(await repos.reviews.getById(reviewId)).toMatchObject({ revealedAt: NOW + 32 * DAY_MS });
  });
});

// review-exposure-outcome (v11, D1): Actual Loss and unexpected benefit, mandatory with the
// recording and immutable afterwards (own triggers: `blind_review_outcome_immutable` lists columns).
describe('Blind Review: Actual Loss and unexpected benefit (v11)', () => {
  let reviewId: number;
  const RECORDED_AT = NOW + 31 * DAY_MS;

  beforeEach(async () => {
    reviewId = (await repos.reviews.create({ decisionId: seeded.decision.id, scheduledFor: NOW + 30 * DAY_MS })).id;
  });

  const recordWith = (exposure: string) =>
    db.run(
      `UPDATE blind_review SET recorded_at = ?, ${exposure}actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE id = ?`,
      [RECORDED_AT, reviewId],
    );

  it('recording without both answers, or with only one, aborts with blind_review_exposure_invalid and writes nothing', async () => {
    const before = await repos.reviews.getById(reviewId);
    for (const exposure of ['', "actual_loss = 'small', ", 'unexpected_gain = 1, ']) {
      await expect(recordWith(exposure)).rejects.toThrow('blind_review_exposure_invalid');
    }
    expect(await repos.reviews.getById(reviewId)).toEqual(before);
  });

  it('the answers cannot be set before recording, and an INSERT must respect the shape', async () => {
    for (const assignment of ["actual_loss = 'none'", 'unexpected_gain = 0']) {
      await expect(db.run(`UPDATE blind_review SET ${assignment} WHERE id = ?`, [reviewId])).rejects.toThrow(
        'blind_review_exposure_invalid',
      );
    }
    const other = await committedDecision(repos);
    await expect(
      db.run("INSERT INTO blind_review (decision_id, scheduled_for, actual_loss) VALUES (?, 1, 'small')", [other.decision.id]),
    ).rejects.toThrow('blind_review_exposure_invalid');
    await expect(
      db.run(
        `INSERT INTO blind_review (decision_id, scheduled_for, recorded_at, actual_outcome, fulfillment, unforeseen_shocks_json)
         VALUES (?, 1, 2, 'x', 'met', '[]')`,
        [other.decision.id],
      ),
    ).rejects.toThrow('blind_review_exposure_invalid');
  });

  it('unknown values are rejected by the column CHECKs', async () => {
    await expect(recordWith("actual_loss = 'huge', unexpected_gain = 0, ")).rejects.toThrow(/CHECK/);
    await expect(recordWith("actual_loss = 'small', unexpected_gain = 2, ")).rejects.toThrow(/CHECK/);
  });

  it('recorded together, the answers are immutable (edit or null), a same-value write is a no-op and the reveal still works', async () => {
    await recordWith("actual_loss = 'medium', unexpected_gain = 0, ");
    expect(await repos.reviews.getById(reviewId)).toMatchObject({ actualLoss: 'medium', unexpectedGain: false });
    for (const assignment of [
      "actual_loss = 'none'",
      'actual_loss = NULL',
      'unexpected_gain = 1',
      'unexpected_gain = NULL',
    ]) {
      await expect(db.run(`UPDATE blind_review SET ${assignment} WHERE id = ?`, [reviewId])).rejects.toThrow(
        'actual_outcome_immutable',
      );
    }
    await db.run("UPDATE blind_review SET actual_loss = 'medium', unexpected_gain = 0 WHERE id = ?", [reviewId]);
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [RECORDED_AT + 1, reviewId]);
    expect(await repos.reviews.getById(reviewId)).toMatchObject({
      actualLoss: 'medium',
      unexpectedGain: false,
      revealedAt: RECORDED_AT + 1,
    });
  });
});

// review-process-reflection (D1, v12): the Process Reflection is written only after the reveal and
// never updated; tested with raw SQL, bypassing the repository guard.
describe('Process Reflection (v12)', () => {
  const RECORDED_AT = NOW + 31 * DAY_MS;
  const insertRaw = (decisionId: number, columns = "'otra historia', 'mixed', NULL") =>
    db.run(
      `INSERT INTO process_reflection (decision_id, alternatives, attribution, next_time, created_at) VALUES (?, ${columns}, ?)`,
      [decisionId, RECORDED_AT + 2],
    );
  const count = async () => (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM process_reflection'))?.n;

  /** Review recorded (and optionally revealed) with the Decision in `status`. */
  async function reviewIn(decisionId: number, { revealed, status }: { revealed: boolean; status: string }) {
    await repos.reviews.create({ decisionId, scheduledFor: NOW + 30 * DAY_MS });
    await db.run(
      `UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]',
         actual_loss = 'small', unexpected_gain = 0 WHERE decision_id = ?`,
      [RECORDED_AT, decisionId],
    );
    await db.run('UPDATE decision SET status = ? WHERE id = ?', [status === 'archived' ? 'reviewed' : status, decisionId]);
    if (revealed) await db.run('UPDATE blind_review SET revealed_at = ? WHERE decision_id = ?', [RECORDED_AT + 1, decisionId]);
    if (status === 'archived') await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [decisionId]);
  }

  it('an insert before the reveal, without a Review, or on an active/archived Decision aborts with process_reflection_not_revealed', async () => {
    await expect(insertRaw(seeded.decision.id)).rejects.toThrow('process_reflection_not_revealed');
    await reviewIn(seeded.decision.id, { revealed: false, status: 'reviewed' });
    await expect(insertRaw(seeded.decision.id)).rejects.toThrow('process_reflection_not_revealed');
    const active = await committedDecision(repos);
    await repos.reviews.create({ decisionId: active.decision.id, scheduledFor: NOW + 30 * DAY_MS });
    await expect(insertRaw(active.decision.id)).rejects.toThrow('process_reflection_not_revealed');
    const archived = await committedDecision(repos);
    await reviewIn(archived.decision.id, { revealed: true, status: 'archived' });
    await expect(insertRaw(archived.decision.id)).rejects.toThrow('process_reflection_not_revealed');
    expect(await count()).toBe(0);
  });

  it('after the reveal one row is written (reviewed and reverted); a duplicate violates the primary key', async () => {
    await reviewIn(seeded.decision.id, { revealed: true, status: 'reviewed' });
    await insertRaw(seeded.decision.id);
    await expect(insertRaw(seeded.decision.id)).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
    const reverted = await committedDecision(repos);
    await reviewIn(reverted.decision.id, { revealed: true, status: 'reverted' });
    await insertRaw(reverted.decision.id, "NULL, NULL, 'menos prisa'");
    expect(await count()).toBe(2);
  });

  it('any UPDATE aborts with process_reflection_immutable, even a no-op', async () => {
    await reviewIn(seeded.decision.id, { revealed: true, status: 'reviewed' });
    await insertRaw(seeded.decision.id);
    const before = await db.getAll('SELECT * FROM process_reflection');
    for (const assignment of [
      "alternatives = 'reescrita'",
      'alternatives = NULL',
      "attribution = 'mostly_decision'",
      "next_time = 'algo'",
      'created_at = 0',
      "attribution = 'mixed'",
    ]) {
      await expect(db.run(`UPDATE process_reflection SET ${assignment} WHERE decision_id = ?`, [seeded.decision.id])).rejects.toThrow(
        'process_reflection_immutable',
      );
    }
    expect(await db.getAll('SELECT * FROM process_reflection')).toEqual(before);
  });

  it('CHECKs: all-NULL, blank text and an unknown attribution are rejected', async () => {
    await reviewIn(seeded.decision.id, { revealed: true, status: 'reviewed' });
    for (const columns of ['NULL, NULL, NULL', "'   ', NULL, NULL", "NULL, NULL, ''", "NULL, 'luck', NULL", "NULL, '50%', NULL"]) {
      await expect(insertRaw(seeded.decision.id, columns)).rejects.toThrow(/CHECK/);
    }
    expect(await count()).toBe(0);
  });

  it('deleting the Decision cascades to its reflection', async () => {
    await reviewIn(seeded.decision.id, { revealed: true, status: 'reviewed' });
    await insertRaw(seeded.decision.id);
    await db.run('DELETE FROM decision WHERE id = ?', [seeded.decision.id]);
    expect(await count()).toBe(0);
  });
});

// facts-manual-form (v2): the per-Option Facts of a committed Dilemma are Sealed Reasoning.
describe('Facts of committed Options (option_facts)', () => {
  const insertFacts = (optionId: number) =>
    db.run(
      `INSERT INTO option_facts (option_id, reversibility, ruin_risk, ruin_domains_json, l_max_text, upside_text, updated_at)
       VALUES (?, 'yes', 0, '[]', 'Perder dos meses', '', ?)`,
      [optionId, NOW],
    );
  const factsOf = (optionId: number) =>
    db.getFirst<Record<string, SqlValue>>('SELECT reversibility, l_max_text FROM option_facts WHERE option_id = ?', [
      optionId,
    ]);

  it('UPDATE and DELETE on option_facts fail with sealed_reasoning_immutable if the Dilemma is committed', async () => {
    await insertFacts(seeded.change.id);

    await expect(
      db.run("UPDATE option_facts SET reversibility = 'no' WHERE option_id = ?", [seeded.change.id]),
    ).rejects.toThrow('sealed_reasoning_immutable');
    await expect(db.run('DELETE FROM option_facts WHERE option_id = ?', [seeded.change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    expect(await factsOf(seeded.change.id)).toEqual({ reversibility: 'yes', l_max_text: 'Perder dos meses' });
  });

  it('the repository upsert also fails on a committed Option', async () => {
    await insertFacts(seeded.change.id);
    const repo = createOptionFactsRepository(db, createFixedClock(new Date(NOW + 1)));
    await expect(
      repo.upsert({
        optionId: seeded.change.id,
        reversibility: 'no',
        reversalCost: null,
        ruinRisk: true,
        ruinDomains: [],
        lMaxText: '',
        lMaxBoundedness: null,
        lMaxMagnitude: null,
        upsideText: '',
        upsideShape: null,
        upsideMagnitude: null,
        harmAccelerates: null,
        gainsFromVariability: null,
        affectsOthers: null,
        reliesOnAdviceWithoutSkin: null,
        reliesOnUntestedNovelty: null,
        longStandingAlternativeExists: null,
        addsComplexity: null,
        subtractiveAlternativeExists: null,
        locksIn: false,
        opensOptions: null,
      }),
    ).rejects.toThrow('sealed_reasoning_immutable');
    expect(await factsOf(seeded.change.id)).toEqual({ reversibility: 'yes', l_max_text: 'Perder dos meses' });
  });

  it('in a draft Dilemma the Facts can be changed and deleted', async () => {
    const draft = await repos.dilemmas.create({ text: 'd', language: 'es' });
    const option = await repos.options.create({ dilemmaId: draft.id, position: 1, description: 'o', isStatusQuo: false });
    await insertFacts(option.id);

    await db.run("UPDATE option_facts SET reversibility = 'no' WHERE option_id = ?", [option.id]);
    expect(await factsOf(option.id)).toEqual({ reversibility: 'no', l_max_text: 'Perder dos meses' });
    await db.run('DELETE FROM option_facts WHERE option_id = ?', [option.id]);
    expect(await factsOf(option.id)).toBeNull();
  });

  it('deleting the whole committed Dilemma (e.g. delete all data) still cascades', async () => {
    await insertFacts(seeded.change.id);

    expect(await repos.dilemmas.delete(seeded.dilemma.id)).toBe(true);

    expect(await db.getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });
});
