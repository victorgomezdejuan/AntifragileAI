import { DAY_MS, type FixedClock } from '@/lib/clock';

import { createCheckinRepository } from '../checkinRepository';
import { createLlmCrisisFlagRepository } from '../llmCrisisFlagRepository';
import { createOptionFactsRepository } from '../optionFactsRepository';
import { createReevaluationRepository } from '../reevaluationRepository';
import type { NewOptionFacts } from '../records';
import { canicaDecision, FIXED_NOW, migratedDatabase, repositories } from '../testing/fixtures';
import type { SqlDatabase } from '../types';

const NOW = FIXED_NOW.getTime();

let db: SqlDatabase;
let clock: FixedClock;
let repos: ReturnType<typeof repositories>;

beforeEach(async () => {
  ({ db, clock, repos } = await migratedDatabase());
});

afterEach(async () => {
  await db.close();
});

const count = async (table: string) =>
  (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

/** Spanish-language Dilemma with two Options, a Decision, three Assumptions (one with history) and a Blind Review. */
async function seedFullDilemma() {
  const dilemma = await repos.dilemmas.create({ text: '¿Acepto la oferta de Lisboa?', language: 'es' });
  const statusQuo = await repos.options.create({
    dilemmaId: dilemma.id,
    position: 0,
    description: 'Quedarme en Madrid',
    isStatusQuo: true,
  });
  clock.advanceBy(1000);
  const move = await repos.options.create({
    dilemmaId: dilemma.id,
    position: 1,
    description: 'Mudarme a Lisboa',
    isStatusQuo: false,
    hidden: true,
  });
  clock.advanceBy(1000);
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, move.id),
    reversibilityClass: 'ventana',
    preMortem: 'No encuentro piso y vuelvo en 3 meses',
    containmentPlan: 'Mantener el piso de Madrid alquilado 6 meses',
    barbellSafe: 'Excedencia de un año',
    barbellBet: 'Proyecto propio en Lisboa',
  });
  const assumptions = [
    await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'Mi pareja apoya', weight: 'key' }),
    await repos.assumptions.create({ decisionId: decision.id, position: 1, text: 'El sueldo cubre', weight: 'key' }),
    await repos.assumptions.create({
      decisionId: decision.id,
      position: 2,
      text: 'Aprendo portugués',
      weight: 'secondary',
      state: 'weakened',
    }),
  ];
  // The history will be written by `assumption-checkin`; here it is inserted with SQL to test the read.
  await db.run(
    "INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at) VALUES (?, 'intact', 'weakened', 'checkin', ?)",
    [assumptions[2].id, NOW + 14 * DAY_MS],
  );
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
  return { dilemma, statusQuo, move, decision, assumptions, review };
}

describe('repositories (scenario 3)', () => {
  it('create and read Dilemma, Options, Decision, Assumptions and Review with the same values', async () => {
    const seeded = await seedFullDilemma();

    expect(await repos.dilemmas.getById(seeded.dilemma.id)).toEqual({
      id: seeded.dilemma.id,
      text: '¿Acepto la oferta de Lisboa?',
      archetype: null,
      language: 'es',
      status: 'draft',
      replacesDecisionId: null,
      createdAt: NOW,
      updatedAt: NOW,
      factsConfirmedAt: null,
    });
    expect(await repos.dilemmas.list()).toEqual([seeded.dilemma]);

    expect(await repos.options.listByDilemma(seeded.dilemma.id)).toEqual([
      {
        id: seeded.statusQuo.id,
        dilemmaId: seeded.dilemma.id,
        position: 0,
        description: 'Quedarme en Madrid',
        isStatusQuo: true,
        hidden: false,
        createdAt: NOW,
      },
      {
        id: seeded.move.id,
        dilemmaId: seeded.dilemma.id,
        position: 1,
        description: 'Mudarme a Lisboa',
        isStatusQuo: false,
        hidden: true,
        createdAt: NOW + 1000,
      },
    ]);
    expect(await repos.options.getById(seeded.move.id)).toEqual(seeded.move);

    const decision = await repos.decisions.getById(seeded.decision.id);
    expect(decision).toEqual({
      id: seeded.decision.id,
      dilemmaId: seeded.dilemma.id,
      chosenOptionId: seeded.move.id,
      reversibilityClass: 'ventana',
      successCriterion: 'Seguir en el equipo nuevo dentro de 6 meses',
      initialConfidence: 70,
      lMax: 'Dos meses de adaptación',
      preMortem: 'No encuentro piso y vuelvo en 3 meses',
      containmentPlan: 'Mantener el piso de Madrid alquilado 6 meses',
      barbellSafe: 'Excedencia de un año',
      barbellBet: 'Proyecto propio en Lisboa',
      experiment: null,
      sealedFacts: { options: [{ reversibility: 'yes' }] },
      sealedEvaluation: { classification: 'canica', signals: ['lindy'] },
      engineVersion: '0.0.0-test',
      committedAt: NOW + 2000,
      status: 'active',
      updatedAt: NOW + 2000,
    });
    expect(await repos.decisions.getByDilemma(seeded.dilemma.id)).toEqual(decision);

    const assumptions = await repos.assumptions.listByDecision(seeded.decision.id);
    expect(assumptions.map((a) => [a.position, a.text, a.weight, a.state, a.createdAt])).toEqual([
      [0, 'Mi pareja apoya', 'key', 'intact', NOW + 2000],
      [1, 'El sueldo cubre', 'key', 'intact', NOW + 2000],
      [2, 'Aprendo portugués', 'secondary', 'weakened', NOW + 2000],
    ]);
    expect(await repos.assumptions.getById(seeded.assumptions[0].id)).toEqual(seeded.assumptions[0]);
    expect(await repos.assumptions.listChangesByAssumption(seeded.assumptions[2].id)).toEqual([
      {
        id: expect.any(Number),
        assumptionId: seeded.assumptions[2].id,
        fromState: 'intact',
        toState: 'weakened',
        source: 'checkin',
        changedAt: NOW + 14 * DAY_MS,
      },
    ]);
    expect(await repos.assumptions.listChangesByAssumption(seeded.assumptions[0].id)).toEqual([]);

    const review = {
      id: seeded.review.id,
      decisionId: seeded.decision.id,
      scheduledFor: NOW + 30 * DAY_MS,
      recordedAt: null,
      actualOutcome: null,
      fulfillment: null,
      unforeseenShocks: null,
      actualLoss: null,
      unexpectedGain: null,
      revealedAt: null,
    };
    expect(await repos.reviews.getById(seeded.review.id)).toEqual(review);
    expect(await repos.reviews.getByDecision(seeded.decision.id)).toEqual(review);
  });

  it('getById returns null for non-existent ids and delete returns false', async () => {
    expect(await repos.dilemmas.getById(999)).toBeNull();
    expect(await repos.options.getById(999)).toBeNull();
    expect(await repos.decisions.getById(999)).toBeNull();
    expect(await repos.decisions.getByDilemma(999)).toBeNull();
    expect(await repos.assumptions.getById(999)).toBeNull();
    expect(await repos.reviews.getByDecision(999)).toBeNull();
    expect(await repos.dilemmas.delete(999)).toBe(false);
  });

  it('deleting a Dilemma cascades to Options, Decision, Assumptions, changes and Review', async () => {
    const seeded = await seedFullDilemma();
    const other = await repos.dilemmas.create({ text: 'Otro', language: 'en' });

    expect(await repos.dilemmas.delete(seeded.dilemma.id)).toBe(true);

    expect(await repos.dilemmas.list()).toEqual([other]);
    for (const table of ['option', 'decision', 'assumption', 'assumption_change', 'blind_review']) {
      expect([table, await count(table)]).toEqual([table, 0]);
    }
  });

  it('deleting a Decision deletes its Assumptions (with history) and its Review, not the Dilemma or the Options', async () => {
    const seeded = await seedFullDilemma();

    expect(await repos.decisions.delete(seeded.decision.id)).toBe(true);

    expect(await repos.decisions.getById(seeded.decision.id)).toBeNull();
    expect(await repos.assumptions.listByDecision(seeded.decision.id)).toEqual([]);
    expect(await count('assumption_change')).toBe(0);
    expect(await repos.reviews.getByDecision(seeded.decision.id)).toBeNull();
    expect(await repos.dilemmas.getById(seeded.dilemma.id)).not.toBeNull();
    expect(await repos.options.listByDilemma(seeded.dilemma.id)).toHaveLength(2);
  });

  it('deletes standalone Options, Assumptions and Reviews', async () => {
    const seeded = await seedFullDilemma();

    expect(await repos.reviews.delete(seeded.review.id)).toBe(true);
    expect(await repos.assumptions.delete(seeded.assumptions[2].id)).toBe(true);
    expect(await repos.options.delete(seeded.statusQuo.id)).toBe(true);

    expect(await repos.reviews.getById(seeded.review.id)).toBeNull();
    expect(await repos.assumptions.listByDecision(seeded.decision.id)).toHaveLength(2);
    expect(await repos.options.listByDilemma(seeded.dilemma.id)).toEqual([seeded.move]);
  });

  it('ids are not reused after deleting (AUTOINCREMENT)', async () => {
    const first = await repos.dilemmas.create({ text: 'a', language: 'es' });
    await repos.dilemmas.delete(first.id);
    const second = await repos.dilemmas.create({ text: 'b', language: 'es' });
    expect(second.id).toBeGreaterThan(first.id);
  });

  // `dilemma-draft-capture` adds the only allowed edit: Draft content (`draft`);
  // `facts-manual-form` adds Facts confirmation and in-place editing of user Options
  // (both protected by `status = 'draft'` / sealing triggers); `evaluation-screen` turns the
  // confirmation into `markEvaluated` (`draft`/`evaluated` -> `evaluated`); `dilemma-discard` adds discarding
  // (only `draft`/`evaluated`) and deleting discarded ones (only `discarded`), with the status in the `WHERE`;
  // `commit-canica-decision` adds `markCommitted` (only `evaluated` with the same confirmation);
  // `assumption-checkin` adds `changeState` (only the Assumption's state, guarded, with history);
  // `stale-reevaluation` adds `markReverted` (only `status`/`updated_at`, guarded in the `WHERE`) and the
  // `getActiveReplacement` read; `decision-delete` adds `deleteCommittedByDecision` (only a `committed`
  // Dilemma together with its Decision, status in the `WHERE`); `evaluated-dilemma-edit` adds
  // `returnEvaluatedToDraft` (only an `evaluated` Dilemma back to `draft`, status in the `WHERE`).
  it('repositories expose no edit functions except for Draft content and Facts', () => {
    expect(Object.keys(repos.dilemmas).sort()).toEqual([
      'create',
      'delete',
      'deleteCommittedByDecision',
      'deleteDiscarded',
      'discard',
      'getActiveReplacement',
      'getById',
      'list',
      'listByStatus',
      'markCommitted',
      'markEvaluated',
      'returnEvaluatedToDraft',
      'updateDraftContent',
    ]);
    expect(Object.keys(repos.options).sort()).toEqual([
      'create',
      'delete',
      'deleteUserOptionsByDilemma',
      'deleteUserOptionsExcept',
      'getById',
      'listByDilemma',
      'updateUserOption',
    ]);
    expect(Object.keys(repos.decisions).sort()).toEqual([
      'create',
      'delete',
      'getByDilemma',
      'getById',
      'listByStatus',
      // `decision-history` (D3): only `status`/`updated_at` → `archived`, guarded in the `WHERE`.
      'markArchived',
      // `blind-review-record` (D4/D6): only `status`/`updated_at`, guarded in the `WHERE`.
      'markPendingReviewDue',
      'markReverted',
      'markReviewed',
    ]);
    expect(Object.keys(repos.assumptions).sort()).toEqual([
      'changeState',
      'create',
      'delete',
      'getById',
      'listByDecision',
      'listChangesByAssumption',
    ]);
    // `blind-review-record` (D6): `record` records only once (guarded; the trigger prevents editing it).
    // `blind-review-reveal` (D1): `markRevealed` reveals only once (guarded; trigger `revealed_at_immutable`).
    // `overconfidence-index` (D2): `listRevealedCalibrationSamples` is read-only.
    expect(Object.keys(repos.reviews).sort()).toEqual([
      'create',
      'delete',
      'getByDecision',
      'getById',
      'listRevealedCalibrationSamples',
      'markRevealed',
      'record',
    ]);
    // `checkin-reminders`: append-only log, no editing or deleting.
    expect(Object.keys(createCheckinRepository(db, clock)).sort()).toEqual(['insert', 'lastCompletedAt', 'listByDecision']);
    // `stale-reevaluation`: append-only log, no editing or deleting (`hasRevert`, `decision-history` D4, is read-only).
    expect(Object.keys(createReevaluationRepository(db, clock)).sort()).toEqual([
      'hasRevert',
      'insert',
      'lastAction',
      'listByDecision',
    ]);
  });
});

describe('integrity (scenario 4)', () => {
  it('rejects an Option with a non-existent dilemma_id (foreign keys enabled)', async () => {
    await expect(
      repos.options.create({ dilemmaId: 999, position: 0, description: 'x', isStatusQuo: false }),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('rejects a second status quo Option in the same Dilemma', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'd', language: 'es' });
    await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'a', isStatusQuo: true });

    await expect(
      repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'b', isStatusQuo: true }),
    ).rejects.toThrow(/UNIQUE/);
  });

  it('rejects two Options in the same position', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'd', language: 'es' });
    await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'a', isStatusQuo: false });

    await expect(
      repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'b', isStatusQuo: false }),
    ).rejects.toThrow(/UNIQUE/);
  });

  describe('Decision', () => {
    let dilemmaId: number;
    let optionId: number;

    beforeEach(async () => {
      dilemmaId = (await repos.dilemmas.create({ text: 'd', language: 'es' })).id;
      optionId = (
        await repos.options.create({ dilemmaId, position: 0, description: 'a', isStatusQuo: false })
      ).id;
    });

    it.each([
      ['Ventana without Pre-mortem', { reversibilityClass: 'ventana', containmentPlan: 'plan' }],
      ['Ventana with empty Pre-mortem', { reversibilityClass: 'ventana', preMortem: '  ', containmentPlan: 'plan' }],
      ['Ventana without Containment Plan', { reversibilityClass: 'ventana', preMortem: 'pm' }],
      ['Initial Confidence 101', { initialConfidence: 101 }],
      ['Initial Confidence -1', { initialConfidence: -1 }],
      ['non-integer Initial Confidence', { initialConfidence: 50.5 }],
      ['Barbell with only the safe part', { barbellSafe: 'safe' }],
    ] as const)('rejects %s', async (_name, override) => {
      await expect(repos.decisions.create({ ...canicaDecision(dilemmaId, optionId), ...override })).rejects.toThrow(
        /CHECK/,
      );
      expect(await count('decision')).toBe(0);
    });

    it('accepts a Ventana with Pre-mortem and Containment Plan', async () => {
      await expect(
        repos.decisions.create({
          ...canicaDecision(dilemmaId, optionId),
          reversibilityClass: 'ventana',
          preMortem: 'pm',
          containmentPlan: 'plan',
        }),
      ).resolves.toMatchObject({ reversibilityClass: 'ventana' });
    });

    // canica-experiment-framing (D1): shape and Canica-only enforced by `decision_experiment_shape`.
    const EXPERIMENT = { learning: 'Si alguien pagaría', costCap: '20 €', stopRule: 'Tras dos sesiones' };

    it('accepts a Canica with a full Experiment and reads it back; without one, experiment is null', async () => {
      const created = await repos.decisions.create({ ...canicaDecision(dilemmaId, optionId), experiment: EXPERIMENT });
      expect(created.experiment).toEqual(EXPERIMENT);
      expect(await db.getFirst('SELECT experiment_learning, experiment_cost_cap, experiment_stop_rule FROM decision')).toEqual({
        experiment_learning: 'Si alguien pagaría',
        experiment_cost_cap: '20 €',
        experiment_stop_rule: 'Tras dos sesiones',
      });
      const other = await repos.dilemmas.create({ text: 'e', language: 'es' });
      const otherOption = await repos.options.create({ dilemmaId: other.id, position: 0, description: 'b', isStatusQuo: false });
      expect((await repos.decisions.create(canicaDecision(other.id, otherOption.id))).experiment).toBeNull();
    });

    it('rejects a Ventana with an Experiment (decision_experiment_invalid)', async () => {
      await expect(
        repos.decisions.create({
          ...canicaDecision(dilemmaId, optionId),
          reversibilityClass: 'ventana',
          preMortem: 'pm',
          containmentPlan: 'plan',
          experiment: EXPERIMENT,
        }),
      ).rejects.toThrow('decision_experiment_invalid');
      expect(await count('decision')).toBe(0);
    });

    const rawInsert = (learning: string | null, costCap: string | null, stopRule: string | null) =>
      db.run(
        `INSERT INTO decision (dilemma_id, chosen_option_id, reversibility_class, success_criterion, initial_confidence,
           l_max, sealed_facts_json, sealed_evaluation_json, engine_version, committed_at, status, updated_at,
           experiment_learning, experiment_cost_cap, experiment_stop_rule)
         VALUES (?, ?, 'canica', 'c', 50, '', '{}', '{}', '0', 1, 'active', 1, ?, ?, ?)`,
        [dilemmaId, optionId, learning, costCap, stopRule],
      );

    it.each([
      ['only the learning', ['x', null, null]],
      ['learning and cost cap', ['x', 'y', null]],
      ['only the stop rule', [null, null, 'z']],
    ] as const)('rejects a partial Experiment (%s) with decision_experiment_invalid', async (_name, parts) => {
      await expect(rawInsert(parts[0], parts[1], parts[2])).rejects.toThrow('decision_experiment_invalid');
      expect(await count('decision')).toBe(0);
    });

    it('rejects a blank Experiment part with the column CHECK', async () => {
      await expect(rawInsert('x', '  ', 'z')).rejects.toThrow(/CHECK/);
      await expect(rawInsert('', 'y', 'z')).rejects.toThrow(/CHECK/);
      expect(await count('decision')).toBe(0);
    });

    it('rejects a second Decision for the same Dilemma', async () => {
      await repos.decisions.create(canicaDecision(dilemmaId, optionId));
      await expect(repos.decisions.create(canicaDecision(dilemmaId, optionId))).rejects.toThrow(/UNIQUE/);
    });

    it('prevents deleting the chosen Option of a Decision', async () => {
      await repos.decisions.create(canicaDecision(dilemmaId, optionId));
      await expect(repos.options.delete(optionId)).rejects.toThrow(/FOREIGN KEY/);
    });
  });
});

describe('Drafts (dilemma-draft-capture)', () => {
  async function draftWithOptions(text = 'Borrador') {
    const dilemma = await repos.dilemmas.create({ text, language: 'es', archetype: 'career' });
    const statusQuo = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
    await repos.options.create({ dilemmaId: dilemma.id, position: 2, description: 'B', isStatusQuo: false });
    return { dilemma, statusQuo };
  }

  it('updateDraftContent changes a draft\'s text, archetype and updated_at (Clock), not created_at or language', async () => {
    const { dilemma } = await draftWithOptions();
    clock.advanceBy(5000);
    await expect(repos.dilemmas.updateDraftContent(dilemma.id, { text: 'Nuevo', archetype: null })).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual({
      ...dilemma,
      text: 'Nuevo',
      archetype: null,
      updatedAt: NOW + 5000,
    });
  });

  it.each(['evaluated', 'committed', 'discarded'] as const)(
    'updateDraftContent returns false and changes nothing on a %s Dilemma',
    async (status) => {
      const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
      clock.advanceBy(5000);
      await expect(repos.dilemmas.updateDraftContent(dilemma.id, { text: 'Otro', archetype: 'money' })).resolves.toBe(
        false,
      );
      expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    },
  );

  it('updateDraftContent returns false if the id does not exist', async () => {
    await expect(repos.dilemmas.updateDraftContent(999, { text: 'x', archetype: null })).resolves.toBe(false);
  });

  it('returnEvaluatedToDraft moves an evaluated Dilemma to draft, clears facts_confirmed_at and sets updated_at (Clock)', async () => {
    const { dilemma } = await draftWithOptions();
    await expect(repos.dilemmas.markEvaluated(dilemma.id)).resolves.toBe(true);
    const evaluated = await repos.dilemmas.getById(dilemma.id);
    expect(evaluated?.factsConfirmedAt).toBe(NOW);
    clock.advanceBy(5000);
    await expect(
      repos.dilemmas.returnEvaluatedToDraft(dilemma.id, { text: 'Editado', archetype: 'money' }),
    ).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual({
      ...dilemma,
      text: 'Editado',
      archetype: 'money',
      status: 'draft',
      factsConfirmedAt: null,
      updatedAt: NOW + 5000,
    });
  });

  it.each(['draft', 'committed', 'discarded'] as const)(
    'returnEvaluatedToDraft returns false and changes nothing on a %s Dilemma',
    async (status) => {
      const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
      clock.advanceBy(5000);
      await expect(
        repos.dilemmas.returnEvaluatedToDraft(dilemma.id, { text: 'Otro', archetype: 'money' }),
      ).resolves.toBe(false);
      expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    },
  );

  it('returnEvaluatedToDraft returns false if the id does not exist', async () => {
    await expect(repos.dilemmas.returnEvaluatedToDraft(999, { text: 'x', archetype: null })).resolves.toBe(false);
  });

  it('listByStatus filters by status and orders by updated_at desc, then id desc', async () => {
    const a = await repos.dilemmas.create({ text: 'a', language: 'es' });
    const b = await repos.dilemmas.create({ text: 'b', language: 'es' });
    clock.advanceBy(1000);
    const c = await repos.dilemmas.create({ text: 'c', language: 'es' });
    await repos.dilemmas.create({ text: 'd', language: 'es', status: 'discarded' });
    expect((await repos.dilemmas.listByStatus('draft')).map((d) => d.id)).toEqual([c.id, b.id, a.id]);
    clock.advanceBy(1000);
    await repos.dilemmas.updateDraftContent(a.id, { text: 'a2', archetype: null });
    expect((await repos.dilemmas.listByStatus('draft')).map((d) => d.id)).toEqual([a.id, c.id, b.id]);
    expect((await repos.dilemmas.listByStatus('discarded')).map((d) => d.text)).toEqual(['d']);
  });

  it('deleteUserOptionsByDilemma deletes only that Dilemma\'s user Options', async () => {
    const { dilemma, statusQuo } = await draftWithOptions();
    const other = await draftWithOptions('Otro');
    await expect(repos.options.deleteUserOptionsByDilemma(dilemma.id)).resolves.toBe(2);
    expect(await repos.options.listByDilemma(dilemma.id)).toEqual([statusQuo]);
    expect(await repos.options.listByDilemma(other.dilemma.id)).toHaveLength(3);
    await expect(repos.options.deleteUserOptionsByDilemma(dilemma.id)).resolves.toBe(0);
  });
});

describe('Discard and delete (dilemma-discard)', () => {
  it.each(['draft', 'evaluated'] as const)(
    'discard moves a %s Dilemma to discarded with updated_at from the Clock and nothing else',
    async (status) => {
      const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
      clock.advanceBy(5000);
      await expect(repos.dilemmas.discard(dilemma.id)).resolves.toBe(true);
      expect(await repos.dilemmas.getById(dilemma.id)).toEqual({
        ...dilemma,
        status: 'discarded',
        updatedAt: NOW + 5000,
      });
    },
  );

  it.each(['committed', 'discarded'] as const)('discard returns false and changes nothing on a %s Dilemma', async (status) => {
    const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
    clock.advanceBy(5000);
    await expect(repos.dilemmas.discard(dilemma.id)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
  });

  it('discard and deleteDiscarded return false if the id does not exist', async () => {
    await expect(repos.dilemmas.discard(999)).resolves.toBe(false);
    await expect(repos.dilemmas.deleteDiscarded(999)).resolves.toBe(false);
  });

  it('deleteDiscarded deletes a discarded Dilemma with its Options by cascade', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'D', language: 'es', status: 'discarded' });
    await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    const keep = await repos.dilemmas.create({ text: 'K', language: 'es' });
    await expect(repos.dilemmas.deleteDiscarded(dilemma.id)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toBeNull();
    expect(await repos.options.listByDilemma(dilemma.id)).toEqual([]);
    expect(await repos.dilemmas.getById(keep.id)).toEqual(keep);
  });

  it.each(['draft', 'evaluated', 'committed'] as const)('deleteDiscarded returns false and does not delete a %s Dilemma', async (status) => {
    const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
    await expect(repos.dilemmas.deleteDiscarded(dilemma.id)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
  });
});

describe('Facts per Option (facts-manual-form)', () => {
  const facts = (optionId: number, overrides: Partial<NewOptionFacts> = {}): NewOptionFacts => ({
    optionId,
    reversibility: 'partial',
    reversalCost: 'medium',
    ruinRisk: true,
    ruinDomains: ['finances', 'health'],
    lMaxText: 'Perder 3.000 €',
    lMaxBoundedness: 'bounded',
    lMaxMagnitude: null,
    upsideText: "Learn with 'quotes'",
    upsideShape: 'open',
    upsideMagnitude: null,
    harmAccelerates: null,
    gainsFromVariability: null,
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    reliesOnUntestedNovelty: true,
    longStandingAlternativeExists: null,
    addsComplexity: false,
    subtractiveAlternativeExists: null,
    locksIn: false,
    opensOptions: null,
    ...overrides,
  });

  async function draft() {
    const dilemma = await repos.dilemmas.create({ text: 'Borrador', language: 'es' });
    const statusQuo = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    const a = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
    const b = await repos.options.create({ dilemmaId: dilemma.id, position: 2, description: 'B', isStatusQuo: false });
    return { dilemma, statusQuo, a, b };
  }

  it('upsert inserts and replaces one row per Option (updated_at from the Clock); listByDilemma orders by position', async () => {
    const { dilemma, statusQuo, a } = await draft();
    const repo = createOptionFactsRepository(db, clock);
    await repo.upsert(facts(a.id));
    await repo.upsert(facts(statusQuo.id, { ruinRisk: null, ruinDomains: [] }));
    expect(await repo.getByOption(a.id)).toEqual({ ...facts(a.id), updatedAt: NOW });

    clock.advanceBy(1000);
    await repo.upsert(facts(a.id, { reversibility: 'no', reversalCost: null }));
    expect(await count('option_facts')).toBe(2);
    expect(await repo.listByDilemma(dilemma.id)).toEqual([
      { ...facts(statusQuo.id, { ruinRisk: null, ruinDomains: [] }), updatedAt: NOW },
      { ...facts(a.id, { reversibility: 'no', reversalCost: null }), updatedAt: NOW + 1000 },
    ]);
    expect(await repo.getByOption(999)).toBeNull();
  });

  it('round-trips upsideMagnitude (v7): much_larger, not_much_larger and NULL, also through ON CONFLICT', async () => {
    const { a, b, statusQuo } = await draft();
    const repo = createOptionFactsRepository(db, clock);
    const bounded: Partial<NewOptionFacts> = { ruinRisk: false, ruinDomains: [], lMaxMagnitude: 'low', upsideShape: 'bounded' };
    await repo.upsert(facts(a.id, { ...bounded, upsideMagnitude: 'much_larger' }));
    await repo.upsert(facts(b.id, { ...bounded, upsideMagnitude: 'not_much_larger' }));
    await repo.upsert(facts(statusQuo.id, { ...bounded, upsideMagnitude: null }));
    expect((await repo.getByOption(a.id))?.upsideMagnitude).toBe('much_larger');
    expect((await repo.getByOption(b.id))?.upsideMagnitude).toBe('not_much_larger');
    expect((await repo.getByOption(statusQuo.id))?.upsideMagnitude).toBeNull();

    await repo.upsert(facts(a.id, { ...bounded, upsideMagnitude: null }));
    await repo.upsert(facts(statusQuo.id, { ...bounded, upsideMagnitude: 'much_larger' }));
    expect((await repo.getByOption(a.id))?.upsideMagnitude).toBeNull();
    expect((await repo.getByOption(statusQuo.id))?.upsideMagnitude).toBe('much_larger');
  });

  it('round-trips harmAccelerates and gainsFromVariability (v8): true, false and NULL, also through ON CONFLICT', async () => {
    const { a, b, statusQuo } = await draft();
    const repo = createOptionFactsRepository(db, clock);
    const bounded: Partial<NewOptionFacts> = { ruinRisk: false, ruinDomains: [], upsideShape: 'open' };
    await repo.upsert(facts(a.id, { ...bounded, harmAccelerates: true, gainsFromVariability: false }));
    await repo.upsert(facts(b.id, { ...bounded, harmAccelerates: false, gainsFromVariability: true }));
    await repo.upsert(facts(statusQuo.id, { ...bounded, harmAccelerates: null, gainsFromVariability: null }));
    expect(await db.getAll('SELECT option_id, harm_accelerates, gains_from_variability FROM option_facts ORDER BY option_id')).toEqual([
      { option_id: statusQuo.id, harm_accelerates: null, gains_from_variability: null },
      { option_id: a.id, harm_accelerates: 1, gains_from_variability: 0 },
      { option_id: b.id, harm_accelerates: 0, gains_from_variability: 1 },
    ]);
    expect(await repo.getByOption(a.id)).toMatchObject({ harmAccelerates: true, gainsFromVariability: false });
    expect(await repo.getByOption(b.id)).toMatchObject({ harmAccelerates: false, gainsFromVariability: true });
    expect(await repo.getByOption(statusQuo.id)).toMatchObject({ harmAccelerates: null, gainsFromVariability: null });

    await repo.upsert(facts(a.id, { ...bounded, harmAccelerates: null, gainsFromVariability: null }));
    await repo.upsert(facts(statusQuo.id, { ...bounded, harmAccelerates: false, gainsFromVariability: false }));
    expect(await repo.getByOption(a.id)).toMatchObject({ harmAccelerates: null, gainsFromVariability: null });
    expect(await repo.getByOption(statusQuo.id)).toMatchObject({ harmAccelerates: false, gainsFromVariability: false });
  });

  it('markEvaluated moves draft/evaluated to evaluated with facts_confirmed_at and updated_at (Clock); updateDraftContent voids it', async () => {
    const { dilemma } = await draft();
    clock.advanceBy(1000);
    await expect(repos.dilemmas.markEvaluated(dilemma.id)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toMatchObject({
      status: 'evaluated',
      factsConfirmedAt: NOW + 1000,
      updatedAt: NOW + 1000,
    });

    // evaluated -> evaluated (reconfirming) renews the dates.
    clock.advanceBy(1000);
    await expect(repos.dilemmas.markEvaluated(dilemma.id)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toMatchObject({
      status: 'evaluated',
      factsConfirmedAt: NOW + 2000,
      updatedAt: NOW + 2000,
    });

    // updateDraftContent only edits Drafts (and voids the confirmation).
    const other = (await draft()).dilemma;
    clock.advanceBy(1000);
    await repos.dilemmas.markEvaluated(other.id);
    await db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [other.id]);
    clock.advanceBy(1000);
    await repos.dilemmas.updateDraftContent(other.id, { text: 'Otro', archetype: null });
    expect(await repos.dilemmas.getById(other.id)).toMatchObject({ factsConfirmedAt: null, updatedAt: NOW + 4000 });

    for (const status of ['committed', 'discarded'] as const) {
      const closed = await repos.dilemmas.create({ text: 'x', language: 'es', status });
      await expect(repos.dilemmas.markEvaluated(closed.id)).resolves.toBe(false);
      expect(await repos.dilemmas.getById(closed.id)).toEqual(closed);
    }
    await expect(repos.dilemmas.markEvaluated(999)).resolves.toBe(false);
  });

  it('markCommitted moves evaluated to committed only with the same confirmation (commit-canica-decision, D2)', async () => {
    const { dilemma } = await draft();
    clock.advanceBy(1000);
    await repos.dilemmas.markEvaluated(dilemma.id);
    const confirmedAt = NOW + 1000;

    // Different confirmation (Facts reconfirmed after reading them): nothing changes.
    const before = await repos.dilemmas.getById(dilemma.id);
    await expect(repos.dilemmas.markCommitted(dilemma.id, confirmedAt - 1)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(before);

    clock.advanceBy(1000);
    await expect(repos.dilemmas.markCommitted(dilemma.id, confirmedAt)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toMatchObject({
      status: 'committed',
      factsConfirmedAt: confirmedAt,
      updatedAt: NOW + 2000,
    });
    // Second commit: it is no longer `evaluated`.
    const committed = await repos.dilemmas.getById(dilemma.id);
    await expect(repos.dilemmas.markCommitted(dilemma.id, confirmedAt)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(committed);

    // draft (with an inherited confirmation) and discarded are not committed.
    for (const status of ['draft', 'discarded'] as const) {
      const other = (await draft()).dilemma;
      await repos.dilemmas.markEvaluated(other.id);
      const otherConfirmedAt = (await repos.dilemmas.getById(other.id))!.factsConfirmedAt!;
      await db.run('UPDATE dilemma SET status = ? WHERE id = ?', [status, other.id]);
      const stored = await repos.dilemmas.getById(other.id);
      await expect(repos.dilemmas.markCommitted(other.id, otherConfirmedAt)).resolves.toBe(false);
      expect(await repos.dilemmas.getById(other.id)).toEqual(stored);
    }
    await expect(repos.dilemmas.markCommitted(999, confirmedAt)).resolves.toBe(false);
  });

  it('updateUserOption changes description and position keeping id and Facts; never touches the status quo', async () => {
    const { statusQuo, a } = await draft();
    const repo = createOptionFactsRepository(db, clock);
    await repo.upsert(facts(a.id));

    await expect(repos.options.updateUserOption(a.id, { description: 'A renamed', position: 7 })).resolves.toBe(true);
    expect(await repos.options.getById(a.id)).toEqual({ ...a, description: 'A renamed', position: 7 });
    expect(await repo.getByOption(a.id)).not.toBeNull();

    await expect(repos.options.updateUserOption(statusQuo.id, { description: 'x', position: 9 })).resolves.toBe(false);
    expect(await repos.options.getById(statusQuo.id)).toEqual(statusQuo);
  });

  it('deleteUserOptionsExcept deletes the user Options not kept (and their Facts by cascade), never the status quo', async () => {
    const { dilemma, statusQuo, a, b } = await draft();
    const other = await draft();
    const repo = createOptionFactsRepository(db, clock);
    await repo.upsert(facts(a.id));
    await repo.upsert(facts(b.id));

    await expect(repos.options.deleteUserOptionsExcept(dilemma.id, [b.id])).resolves.toBe(1);
    expect((await repos.options.listByDilemma(dilemma.id)).map((o) => o.id)).toEqual([statusQuo.id, b.id]);
    expect(await repo.getByOption(a.id)).toBeNull();
    expect(await repo.getByOption(b.id)).not.toBeNull();

    await expect(repos.options.deleteUserOptionsExcept(dilemma.id, [])).resolves.toBe(1);
    expect(await repos.options.listByDilemma(dilemma.id)).toEqual([statusQuo]);
    expect(await repos.options.listByDilemma(other.dilemma.id)).toHaveLength(3);
  });
});

describe('Decisions by status (active-decisions-list, D9)', () => {
  async function decisionWith(status: 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted') {
    const dilemma = await repos.dilemmas.create({ text: `Dilema ${status}`, language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'Option', isStatusQuo: false });
    return repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
  }

  it('filters by the given statuses and orders by committed_at desc, then id desc', async () => {
    const older = await decisionWith('active');
    clock.advanceBy(DAY_MS);
    const pending = await decisionWith('pending_review');
    const sameTime = await decisionWith('active');
    await decisionWith('reviewed');
    await decisionWith('archived');
    await decisionWith('reverted');

    const listed = await repos.decisions.listByStatus(['active', 'pending_review']);
    expect(listed.map((d) => d.id)).toEqual([sameTime.id, pending.id, older.id]);
    expect(listed[0]).toEqual(sameTime);
    expect((await repos.decisions.listByStatus(['reverted'])).map((d) => d.status)).toEqual(['reverted']);
  });

  it('with no statuses returns [] without querying', async () => {
    await decisionWith('active');
    const getAll = jest.spyOn(db, 'getAll');
    await expect(repos.decisions.listByStatus([])).resolves.toEqual([]);
    expect(getAll).not.toHaveBeenCalled();
    getAll.mockRestore();
  });

  it('passes the statuses as parameters, never interpolated into the SQL', async () => {
    const getAll = jest.spyOn(db, 'getAll');
    await repos.decisions.listByStatus(['active', 'pending_review']);
    const [sql, params] = getAll.mock.calls[0];
    expect(sql).toContain('IN (?, ?)');
    expect(sql).not.toContain('active');
    expect(params).toEqual(['active', 'pending_review']);
    getAll.mockRestore();
  });
});

describe('assumptionRepository.changeState (assumption-checkin, D4)', () => {
  const changedAt = NOW + 14 * DAY_MS;
  const history = async () =>
    db.getAll<{ assumption_id: number; from_state: string; to_state: string; source: string; changed_at: number }>(
      'SELECT assumption_id, from_state, to_state, source, changed_at FROM assumption_change ORDER BY id',
    );

  async function seedActive(status: 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted' = 'active') {
    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
    const assumption = await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'S', weight: 'key' });
    return { decision, assumption };
  }

  it('changes the state and updated_at, and adds a history row with source and changed_at', async () => {
    const { decision, assumption } = await seedActive();
    const ok = await repos.assumptions.changeState({
      assumptionId: assumption.id,
      decisionId: decision.id,
      from: 'intact',
      to: 'weakened',
      source: 'checkin',
      changedAt,
    });
    expect(ok).toBe(true);
    const after = await repos.assumptions.getById(assumption.id);
    expect(after).toEqual({ ...assumption, state: 'weakened', updatedAt: changedAt });
    expect(await history()).toEqual([
      { assumption_id: assumption.id, from_state: 'intact', to_state: 'weakened', source: 'checkin', changed_at: changedAt },
    ]);
  });

  it('accepts pending_review', async () => {
    const { decision, assumption } = await seedActive('pending_review');
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'intact', to: 'broken', source: 'checkin', changedAt }),
    ).resolves.toBe(true);
  });

  it('writes nothing if the previous state does not match (state_conflict)', async () => {
    const { decision, assumption } = await seedActive();
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'weakened', to: 'broken', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect((await repos.assumptions.getById(assumption.id))?.state).toBe('intact');
    expect(await history()).toEqual([]);
  });

  it('writes nothing if the Assumption does not belong to that Decision', async () => {
    const { assumption } = await seedActive();
    const other = await seedActive();
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: other.decision.id, from: 'intact', to: 'broken', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect(await history()).toEqual([]);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('writes nothing if the Decision is %s (not_in_progress)', async (status) => {
    const { decision, assumption } = await seedActive(status);
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'intact', to: 'weakened', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect((await repos.assumptions.getById(assumption.id))?.state).toBe('intact');
    expect(await history()).toEqual([]);
  });

  it('writes nothing if the Decision already has an Actual Outcome recorded', async () => {
    const { decision, assumption } = await seedActive('pending_review');
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      NOW + 31 * DAY_MS,
      review.id,
    ]);
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'intact', to: 'weakened', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect(await history()).toEqual([]);
  });
});

describe('checkinRepository (checkin-reminders, D1)', () => {
  async function seedDecision(status: 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted' = 'active') {
    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    return repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
  }

  it('inserts Check-ins (including with no changes) and returns the last instant; null with none', async () => {
    const checkins = createCheckinRepository(db, clock);
    const decision = await seedDecision();
    const other = await seedDecision('pending_review');
    expect(await checkins.lastCompletedAt(decision.id)).toBeNull();
    await expect(checkins.insert({ decisionId: decision.id, completedAt: NOW + 5, changedCount: 0 })).resolves.toBe(true);
    await expect(checkins.insert({ decisionId: decision.id, completedAt: NOW + 9, changedCount: 2 })).resolves.toBe(true);
    await expect(checkins.insert({ decisionId: other.id, completedAt: NOW + 20, changedCount: 1 })).resolves.toBe(true);
    expect(await checkins.lastCompletedAt(decision.id)).toBe(NOW + 9);
    expect((await checkins.listByDecision(decision.id)).map(({ completedAt, changedCount }) => ({ completedAt, changedCount }))).toEqual([
      { completedAt: NOW + 5, changedCount: 0 },
      { completedAt: NOW + 9, changedCount: 2 },
    ]);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('does not insert if the Decision is %s', async (status) => {
    const checkins = createCheckinRepository(db, clock);
    const decision = await seedDecision(status);
    await expect(checkins.insert({ decisionId: decision.id, completedAt: NOW, changedCount: 0 })).resolves.toBe(false);
    expect(await checkins.listByDecision(decision.id)).toEqual([]);
  });

  it('does not insert if the Decision does not exist or already has an Actual Outcome recorded', async () => {
    const checkins = createCheckinRepository(db, clock);
    await expect(checkins.insert({ decisionId: 999, completedAt: NOW, changedCount: 0 })).resolves.toBe(false);
    const decision = await seedDecision();
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      NOW + DAY_MS,
      review.id,
    ]);
    await expect(checkins.insert({ decisionId: decision.id, completedAt: NOW, changedCount: 0 })).resolves.toBe(false);
    expect(await checkins.listByDecision(decision.id)).toEqual([]);
  });
});

describe('Reevaluation (stale-reevaluation, D1/D2/D6)', () => {
  type Status = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
  async function seedDecision(opts: { status?: Status; keyState?: 'intact' | 'weakened' | 'broken'; recorded?: boolean } = {}) {
    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status: opts.status ?? 'active' });
    await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'k', weight: 'key', state: opts.keyState ?? 'broken' });
    await repos.assumptions.create({ decisionId: decision.id, position: 1, text: 's', weight: 'secondary', state: 'broken' });
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    if (opts.recorded) {
      await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
        NOW + DAY_MS,
        review.id,
      ]);
    }
    return decision;
  }
  const maintain = (decisionId: number, createdAt = NOW) =>
    ({ decisionId, action: 'maintain', justification: 'Keeping it because X', dilemmaId: null, createdAt }) as const;

  it('inserts with the Stale Decision in progress (active and pending_review); lastAction and listByDecision', async () => {
    const reevaluations = createReevaluationRepository(db, clock);
    const decision = await seedDecision();
    const pending = await seedDecision({ status: 'pending_review' });
    expect(await reevaluations.lastAction(decision.id)).toBeNull();
    await expect(reevaluations.insert(maintain(decision.id, NOW + 1))).resolves.toBe(true);
    await expect(reevaluations.insert(maintain(pending.id))).resolves.toBe(true);
    const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decision.id });
    await expect(
      reevaluations.insert({ decisionId: decision.id, action: 'reopen', justification: null, dilemmaId: linked.id, createdAt: NOW + 2 }),
    ).resolves.toBe(true);
    expect(await reevaluations.lastAction(decision.id)).toBe('reopen');
    await expect(
      reevaluations.insert({ decisionId: decision.id, action: 'revert', justification: null, dilemmaId: null, createdAt: NOW + 3 }),
    ).resolves.toBe(true);
    // `revert` does not count as the last non-terminal action.
    expect(await reevaluations.lastAction(decision.id)).toBe('reopen');
    expect((await reevaluations.listByDecision(decision.id)).map((r) => r.action)).toEqual(['maintain', 'reopen', 'revert']);
  });

  it('a reopen without dilemmaId throws without writing', async () => {
    const reevaluations = createReevaluationRepository(db, clock);
    const decision = await seedDecision();
    await expect(
      reevaluations.insert({ decisionId: decision.id, action: 'reopen', justification: null, dilemmaId: null, createdAt: NOW }),
    ).rejects.toThrow('reevaluation_reopen_requires_dilemma');
    expect(await reevaluations.listByDecision(decision.id)).toEqual([]);
  });

  it.each([
    ['no Broken Key Assumption (Key Weakened + Secondary Broken)', { keyState: 'weakened' as const }],
    ['no Broken Key Assumption (Key Intact)', { keyState: 'intact' as const }],
    ['reviewed', { status: 'reviewed' as const }],
    ['archived', { status: 'archived' as const }],
    ['reverted', { status: 'reverted' as const }],
    ['with an Actual Outcome recorded', { recorded: true }],
  ])('does not insert if the Decision is not Stale and in progress: %s', async (_name, opts) => {
    const reevaluations = createReevaluationRepository(db, clock);
    const decision = await seedDecision(opts);
    await expect(reevaluations.insert(maintain(decision.id))).resolves.toBe(false);
    expect(await reevaluations.listByDecision(decision.id)).toEqual([]);
  });

  it('does not insert for a non-existent Decision', async () => {
    await expect(createReevaluationRepository(db, clock).insert(maintain(999))).resolves.toBe(false);
  });

  it('markReverted moves active/pending_review to reverted (updated_at from the Clock) without touching the seal', async () => {
    const decision = await seedDecision();
    const pending = await seedDecision({ status: 'pending_review' });
    clock.advanceBy(DAY_MS);
    await expect(repos.decisions.markReverted(decision.id)).resolves.toBe(true);
    await expect(repos.decisions.markReverted(pending.id)).resolves.toBe(true);
    const reverted = await repos.decisions.getById(decision.id);
    expect(reverted).toEqual({ ...decision, status: 'reverted', updatedAt: clock.now().getTime() });
    expect((await repos.decisions.getById(pending.id))?.status).toBe('reverted');
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('markReverted does not change a %s Decision', async (status) => {
    const decision = await seedDecision({ status });
    await expect(repos.decisions.markReverted(decision.id)).resolves.toBe(false);
    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
  });

  it('markReverted does not change a Decision with an Actual Outcome or a non-existent id', async () => {
    const decision = await seedDecision({ recorded: true });
    await expect(repos.decisions.markReverted(decision.id)).resolves.toBe(false);
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
    await expect(repos.decisions.markReverted(999)).resolves.toBe(false);
  });

  it('getActiveReplacement returns the non-discarded linked Dilemma or null', async () => {
    const decision = await seedDecision();
    expect(await repos.dilemmas.getActiveReplacement(decision.id)).toBeNull();
    const first = await repos.dilemmas.create({ text: 'a', language: 'es', replacesDecisionId: decision.id });
    expect((await repos.dilemmas.getActiveReplacement(decision.id))?.id).toBe(first.id);
    await repos.dilemmas.discard(first.id);
    expect(await repos.dilemmas.getActiveReplacement(decision.id)).toBeNull();
    const second = await repos.dilemmas.create({ text: 'b', language: 'es', replacesDecisionId: decision.id });
    expect((await repos.dilemmas.getActiveReplacement(decision.id))?.id).toBe(second.id);
  });
});

describe('Blind Review: recording and statuses (blind-review-record, D4/D6)', () => {
  type Status = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
  const DUE = NOW + 30 * DAY_MS;
  async function seedReview(status: Status = 'active', initialConfidence = 70) {
    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status, initialConfidence });
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: DUE });
    return { decision, review };
  }
  async function createFutureReview() {
    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create(canicaDecision(dilemma.id, option.id));
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: DUE + DAY_MS });
    return { decision, review };
  }
  const recording = (recordedAt: number) => ({
    recordedAt,
    actualOutcome: 'What happened',
    fulfillment: 'partial' as const,
    unforeseenShocks: ['shock'],
    actualLoss: 'medium' as const,
    unexpectedGain: true,
  });

  it('record writes from exactly day 30 (not day 29 nor scheduled_for − 1 ms) and stores the shocks as JSON', async () => {
    const { decision, review } = await seedReview();
    await expect(repos.reviews.record(decision.id, recording(NOW + 29 * DAY_MS), NOW + 29 * DAY_MS)).resolves.toBe(false);
    await expect(repos.reviews.record(decision.id, recording(DUE - 1), DUE - 1)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    await expect(repos.reviews.record(decision.id, recording(DUE), DUE)).resolves.toBe(true);
    expect(await repos.reviews.getById(review.id)).toEqual({
      ...review,
      recordedAt: DUE,
      actualOutcome: 'What happened',
      fulfillment: 'partial',
      unforeseenShocks: ['shock'],
      actualLoss: 'medium',
      unexpectedGain: true,
    });
    const raw = await db.getFirst<{ s: string }>('SELECT unforeseen_shocks_json AS s FROM blind_review WHERE id = ?', [review.id]);
    expect(raw?.s).toBe('["shock"]');
    // `review-exposure-outcome` (D2): both answers in the same UPDATE, the benefit stored as 0/1.
    expect(
      await db.getFirst('SELECT actual_loss, unexpected_gain FROM blind_review WHERE id = ?', [review.id]),
    ).toEqual({ actual_loss: 'medium', unexpected_gain: 1 });
    await expect(
      repos.reviews.record(decision.id, { ...recording(DUE), actualLoss: 'none', unexpectedGain: false }, DUE),
    ).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toMatchObject({ actualLoss: 'medium', unexpectedGain: true });
  });

  it('record accepts pending_review and reverted (late too) and stores [] with no shocks', async () => {
    const pending = await seedReview('pending_review');
    const reverted = await seedReview('reverted');
    const late = DUE + 400 * DAY_MS;
    await expect(repos.reviews.record(pending.decision.id, recording(late), late)).resolves.toBe(true);
    await expect(
      repos.reviews.record(reverted.decision.id, { ...recording(late), unforeseenShocks: [] }, late),
    ).resolves.toBe(true);
    expect((await repos.reviews.getById(reverted.review.id))?.unforeseenShocks).toEqual([]);
  });

  it.each(['reviewed', 'archived'] as const)('record does not write with the Decision %s', async (status) => {
    const { decision, review } = await seedReview(status);
    await expect(repos.reviews.record(decision.id, recording(DUE), DUE)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
  });

  it('record does not rewrite an already recorded Review and the trigger aborts a direct UPDATE', async () => {
    const { decision, review } = await seedReview();
    await repos.reviews.record(decision.id, recording(DUE), DUE);
    const recorded = await repos.reviews.getById(review.id);
    await expect(repos.reviews.record(decision.id, { ...recording(DUE + 1), actualOutcome: 'otro' }, DUE + 1)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(recorded);
    await expect(db.run("UPDATE blind_review SET actual_outcome = 'otro' WHERE id = ?", [review.id])).rejects.toThrow(
      'actual_outcome_immutable',
    );
    await expect(repos.reviews.record(999, recording(DUE), DUE)).resolves.toBe(false);
  });

  it('markPendingReviewDue only moves active with a due, unrecorded Review; never reverted/reviewed or future ones', async () => {
    const due = await seedReview();
    const future = await createFutureReview();
    const reverted = await seedReview('reverted');
    const reviewed = await seedReview('reviewed');
    const recordedActive = await seedReview();
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      DUE,
      recordedActive.review.id,
    ]);
    // Day 29: nothing is due.
    await expect(repos.decisions.markPendingReviewDue(DUE - 1)).resolves.toBe(0);
    expect((await repos.decisions.getById(due.decision.id))?.status).toBe('active');
    // Exactly day 30: only the active, unrecorded and due one.
    await expect(repos.decisions.markPendingReviewDue(DUE)).resolves.toBe(1);
    expect((await repos.decisions.getById(future.decision.id))?.status).toBe('active');
    expect(await repos.decisions.getById(due.decision.id)).toEqual({ ...due.decision, status: 'pending_review', updatedAt: DUE });
    expect((await repos.decisions.getById(reverted.decision.id))?.status).toBe('reverted');
    expect((await repos.decisions.getById(reviewed.decision.id))?.status).toBe('reviewed');
    expect((await repos.decisions.getById(recordedActive.decision.id))?.status).toBe('active');
    // One day later the other one is due; the already promoted one is not touched again.
    await expect(repos.decisions.markPendingReviewDue(DUE + DAY_MS)).resolves.toBe(1);
    await expect(repos.decisions.markPendingReviewDue(DUE + DAY_MS)).resolves.toBe(0);
  });

  it('markReviewed requires an in-progress status and a recorded Review', async () => {
    const active = await seedReview();
    const pending = await seedReview('pending_review');
    const reverted = await seedReview('reverted');
    await expect(repos.decisions.markReviewed(active.decision.id)).resolves.toBe(false);
    for (const seeded of [active, pending, reverted]) await repos.reviews.record(seeded.decision.id, recording(DUE), DUE);
    clock.advanceBy(DAY_MS);
    await expect(repos.decisions.markReviewed(active.decision.id)).resolves.toBe(true);
    await expect(repos.decisions.markReviewed(pending.decision.id)).resolves.toBe(true);
    await expect(repos.decisions.markReviewed(reverted.decision.id)).resolves.toBe(false);
    expect(await repos.decisions.getById(active.decision.id)).toEqual({
      ...active.decision,
      status: 'reviewed',
      updatedAt: clock.now().getTime(),
    });
    expect((await repos.decisions.getById(reverted.decision.id))?.status).toBe('reverted');
    await expect(repos.decisions.markReviewed(active.decision.id)).resolves.toBe(false);
    await expect(repos.decisions.markReviewed(999)).resolves.toBe(false);
  });
  // `blind-review-reveal` (D1): `markRevealed` only reveals a recorded Review, once, with the
  // Decision `reviewed`/`reverted`, and touches nothing else.
  it('markRevealed does not reveal before recording (nor with the Decision in progress)', async () => {
    const { decision, review } = await seedReview('reviewed');
    await expect(repos.reviews.markRevealed(decision.id, DUE)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    const active = await seedReview();
    await repos.reviews.record(active.decision.id, recording(DUE), DUE);
    // Recorded but the Decision is still `active` (ineligible status): it does not reveal.
    await expect(repos.reviews.markRevealed(active.decision.id, DUE)).resolves.toBe(false);
    expect((await repos.reviews.getById(active.review.id))?.revealedAt).toBeNull();
    await expect(repos.reviews.markRevealed(999, DUE)).resolves.toBe(false);
  });

  it.each(['reviewed', 'reverted'] as const)(
    'markRevealed reveals a recorded one (%s) only once, without changing the Decision; the triggers abort afterwards',
    async (status) => {
      const { decision, review } = await seedReview(status === 'reviewed' ? 'active' : 'reverted');
      await repos.reviews.record(decision.id, recording(DUE), DUE);
      if (status === 'reviewed') await repos.decisions.markReviewed(decision.id);
      const before = await repos.decisions.getById(decision.id);
      const recorded = await repos.reviews.getById(review.id);
      await expect(repos.reviews.markRevealed(decision.id, DUE + DAY_MS)).resolves.toBe(true);
      expect(await repos.reviews.getById(review.id)).toEqual({ ...recorded, revealedAt: DUE + DAY_MS });
      expect(await repos.decisions.getById(decision.id)).toEqual(before);
      // Already revealed: it does not rewrite.
      await expect(repos.reviews.markRevealed(decision.id, DUE + 2 * DAY_MS)).resolves.toBe(false);
      expect((await repos.reviews.getById(review.id))?.revealedAt).toBe(DUE + DAY_MS);
      // Nothing is editable after revealing.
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
      await expect(db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [DUE, review.id])).rejects.toThrow(
        'revealed_at_immutable',
      );
      expect(await repos.reviews.getById(review.id)).toEqual({ ...recorded, revealedAt: DUE + DAY_MS });
    },
  );

  it('markRevealed does not reveal with the Decision archived', async () => {
    const { decision, review } = await seedReview('reverted');
    await repos.reviews.record(decision.id, recording(DUE), DUE);
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [decision.id]);
    await expect(repos.reviews.markRevealed(decision.id, DUE)).resolves.toBe(false);
    expect((await repos.reviews.getById(review.id))?.revealedAt).toBeNull();
  });

  // `overconfidence-index` (D2): only revealed Reviews, only Confidence and Fulfillment.
  it('listRevealedCalibrationSamples returns only revealed ones (Reverted included) and excludes a deleted Decision', async () => {
    const reveal = async (status: 'reviewed' | 'reverted', confidence: number, fulfillment: 'met' | 'partial' | 'not_met') => {
      const { decision } = await seedReview(status === 'reviewed' ? 'active' : 'reverted', confidence);
      await repos.reviews.record(decision.id, { ...recording(DUE), fulfillment }, DUE);
      if (status === 'reviewed') await repos.decisions.markReviewed(decision.id);
      await repos.reviews.markRevealed(decision.id, DUE + DAY_MS);
      return decision;
    };
    // Scheduled, due and unrecorded, and recorded but unrevealed: they do not count.
    await createFutureReview();
    await seedReview();
    const recordedOnly = await seedReview('active', 99);
    await repos.reviews.record(recordedOnly.decision.id, { ...recording(DUE), fulfillment: 'not_met' }, DUE);
    await expect(repos.reviews.listRevealedCalibrationSamples()).resolves.toEqual([]);

    const reviewed = await reveal('reviewed', 80, 'met');
    const reverted = await reveal('reverted', 40, 'partial');
    const samples = await repos.reviews.listRevealedCalibrationSamples();
    // `calibration-by-exposure` (D1): class, chosen Option, sealed Facts, Actual Loss and benefit too.
    const sampleOf = (decision: { chosenOptionId: number }, initialConfidence: number, fulfillment: string) => ({
      initialConfidence,
      fulfillment,
      reversibilityClass: 'canica',
      chosenOptionId: decision.chosenOptionId,
      sealedFacts: { options: [{ reversibility: 'yes' }] },
      actualLoss: 'medium',
      unexpectedGain: true,
    });
    expect(samples).toEqual([sampleOf(reviewed, 80, 'met'), sampleOf(reverted, 40, 'partial')]);
    samples.forEach((sample) =>
      expect(Object.keys(sample).sort()).toEqual([
        'actualLoss',
        'chosenOptionId',
        'fulfillment',
        'initialConfidence',
        'reversibilityClass',
        'sealedFacts',
        'unexpectedGain',
      ]),
    );

    await repos.decisions.delete(reviewed.id);
    await expect(repos.reviews.listRevealedCalibrationSamples()).resolves.toEqual([sampleOf(reverted, 40, 'partial')]);
    await repos.decisions.delete(reverted.id);
    await expect(repos.reviews.listRevealedCalibrationSamples()).resolves.toEqual([]);
  });

  // `calibration-by-exposure` (D1): benefit as a boolean, a Ventana class, and malformed sealed Facts
  // read as `null` without throwing (there is no `json_valid` CHECK on `sealed_facts_json`).
  it('listRevealedCalibrationSamples: class, benefit false and malformed sealed Facts -> null', async () => {
    const { decision } = await seedReview('active', 55);
    await repos.reviews.record(decision.id, { ...recording(DUE), actualLoss: 'none', unexpectedGain: false }, DUE);
    await repos.decisions.markReviewed(decision.id);
    await repos.reviews.markRevealed(decision.id, DUE + DAY_MS);
    const [sample] = await repos.reviews.listRevealedCalibrationSamples();
    expect(sample).toMatchObject({ initialConfidence: 55, reversibilityClass: 'canica', actualLoss: 'none', unexpectedGain: false });

    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const { lastInsertRowId: brokenId } = await db.run(
      `INSERT INTO decision (dilemma_id, chosen_option_id, reversibility_class, success_criterion, initial_confidence,
         l_max, pre_mortem, containment_plan, sealed_facts_json, sealed_evaluation_json, engine_version, status,
         committed_at, updated_at)
       VALUES (?, ?, 'ventana', 'c', 30, 'l', 'p', 'c', '{', '{}', 'x', 'active', ?, ?)`,
      [dilemma.id, option.id, NOW, NOW],
    );
    await repos.reviews.create({ decisionId: brokenId, scheduledFor: DUE });
    await repos.reviews.record(brokenId, { ...recording(DUE), actualLoss: 'small' }, DUE);
    await repos.decisions.markReviewed(brokenId);
    await repos.reviews.markRevealed(brokenId, DUE + DAY_MS);
    const samples = await repos.reviews.listRevealedCalibrationSamples();
    expect(samples[1]).toEqual({
      initialConfidence: 30,
      fulfillment: 'partial',
      reversibilityClass: 'ventana',
      chosenOptionId: option.id,
      sealedFacts: null,
      actualLoss: 'small',
      unexpectedGain: true,
    });
  });
});

describe('decision-history: markArchived (D3) and hasRevert (D4)', () => {
  type Status = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
  const DUE = NOW + 30 * DAY_MS;
  async function seed(status: Status, review: 'none' | 'unrecorded' | 'recorded' | 'revealed') {
    const dilemma = await repos.dilemmas.create({ text: 'Dilemma', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
    if (review !== 'none') {
      const created = await repos.reviews.create({ decisionId: decision.id, scheduledFor: DUE });
      if (review !== 'unrecorded') {
        await db.run("UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
          DUE,
          created.id,
        ]);
      }
      if (review === 'revealed') await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [DUE + 1, created.id]);
    }
    return decision;
  }

  it.each(['reviewed', 'reverted'] as const)(
    'archives a revealed %s Decision, touching only status/updated_at (Clock); a second call does not write',
    async (status) => {
      const decision = await seed(status, 'revealed');
      clock.advanceBy(DAY_MS);
      await expect(repos.decisions.markArchived(decision.id)).resolves.toBe(true);
      expect(await repos.decisions.getById(decision.id)).toEqual({
        ...decision,
        status: 'archived',
        updatedAt: clock.now().getTime(),
      });
      await expect(repos.decisions.markArchived(decision.id)).resolves.toBe(false);
    },
  );

  it.each([
    ['active', 'unrecorded'],
    ['active', 'revealed'],
    ['pending_review', 'unrecorded'],
    ['pending_review', 'revealed'],
    ['reviewed', 'recorded'],
    ['reverted', 'recorded'],
    ['reverted', 'unrecorded'],
    ['reviewed', 'none'],
    ['archived', 'revealed'],
  ] as const)('does not archive a %s Decision with its Review %s', async (status, review) => {
    const decision = await seed(status, review);
    await expect(repos.decisions.markArchived(decision.id)).resolves.toBe(false);
    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
  });

  it('does not archive a non-existent id', async () => {
    await expect(repos.decisions.markArchived(999)).resolves.toBe(false);
  });

  it('hasRevert is true only with a revert row and never reads the justification', async () => {
    const reevaluations = createReevaluationRepository(db, clock);
    const decision = await seed('active', 'unrecorded');
    await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'k', weight: 'key', state: 'broken' });
    const other = await seed('active', 'unrecorded');
    expect(await reevaluations.hasRevert(decision.id)).toBe(false);
    await reevaluations.insert({ decisionId: decision.id, action: 'maintain', justification: 'SECRET', dilemmaId: null, createdAt: NOW });
    expect(await reevaluations.hasRevert(decision.id)).toBe(false);
    const getFirst = jest.spyOn(db, 'getFirst');
    await reevaluations.insert({ decisionId: decision.id, action: 'revert', justification: null, dilemmaId: null, createdAt: NOW + 1 });
    expect(await reevaluations.hasRevert(decision.id)).toBe(true);
    expect(await reevaluations.hasRevert(other.id)).toBe(false);
    getFirst.mock.calls.forEach(([sql]) => expect(sql).not.toMatch(/justification|\*/));
    getFirst.mockRestore();
  });
});

describe('deleteCommittedByDecision (decision-delete, D1/D2/D4/D5)', () => {
  const TABLES = [
    'dilemma',
    'option',
    'option_facts',
    'evaluation_explanation',
    'decision',
    'assumption',
    'assumption_change',
    'checkin',
    'blind_review',
    'reevaluation',
  ] as const;

  const counts = async () => {
    const result: Record<string, number | undefined> = {};
    for (const table of TABLES) result[table] = await count(table);
    return result;
  };

  /** Committed Dilemma with Facts, explanation cache, Decision, Assumptions (+ change), Check-in, Review and a reevaluation row. */
  async function seedCommitted(text = 'Committed') {
    const dilemma = await repos.dilemmas.create({ text, language: 'es', status: 'committed' });
    const statusQuo = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    const move = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Move', isStatusQuo: false });
    for (const option of [statusQuo, move]) {
      await db.run(
        `INSERT INTO option_facts (option_id, reversibility, ruin_risk, ruin_domains_json, l_max_text, upside_text, updated_at)
         VALUES (?, 'yes', 0, '[]', 'L', '', ?)`,
        [option.id, NOW],
      );
    }
    await db.run(
      `INSERT INTO evaluation_explanation (dilemma_id, facts_confirmed_at, language, engine_version, state, updated_at)
       VALUES (?, ?, 'es', '0.0.0-test', 'requested', ?)`,
      [dilemma.id, NOW, NOW],
    );
    const decision = await repos.decisions.create(canicaDecision(dilemma.id, move.id));
    const key = await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'K', weight: 'key' });
    await repos.assumptions.create({ decisionId: decision.id, position: 1, text: 'S', weight: 'secondary' });
    await repos.assumptions.changeState({
      assumptionId: key.id,
      decisionId: decision.id,
      from: 'intact',
      to: 'broken',
      source: 'checkin',
      changedAt: NOW + DAY_MS,
    });
    await createCheckinRepository(db, clock).insert({ decisionId: decision.id, completedAt: NOW + DAY_MS, changedCount: 1 });
    await createReevaluationRepository(db, clock).insert({
      decisionId: decision.id,
      action: 'maintain',
      justification: 'J',
      dilemmaId: null,
      createdAt: NOW + 2 * DAY_MS,
    });
    await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    return { dilemma, decision };
  }

  it('deletes the committed Dilemma and, by cascade, every dependent row; other Dilemmas are untouched', async () => {
    const empty = await counts();
    const keep = await seedCommitted('Keep');
    const afterKeep = await counts();
    const target = await seedCommitted('Target');
    for (const table of TABLES) expect([table, await count(table)]).not.toEqual([table, afterKeep[table]]);

    await expect(repos.dilemmas.deleteCommittedByDecision(target.decision.id)).resolves.toBe(true);

    expect(await counts()).toEqual(afterKeep);
    expect(await repos.dilemmas.getById(target.dilemma.id)).toBeNull();
    expect(await repos.decisions.getById(target.decision.id)).toBeNull();
    expect(await repos.dilemmas.getById(keep.dilemma.id)).toEqual(keep.dilemma);
    expect(await repos.decisions.getById(keep.decision.id)).toEqual(keep.decision);
    // No committed Dilemma is left without a Decision.
    expect(
      await count("dilemma d WHERE d.status = 'committed' AND NOT EXISTS (SELECT 1 FROM decision x WHERE x.dilemma_id = d.id)"),
    ).toBe(0);

    await expect(repos.dilemmas.deleteCommittedByDecision(keep.decision.id)).resolves.toBe(true);
    expect(await counts()).toEqual(empty);
  });

  it('returns false for an unknown Decision id and deletes nothing', async () => {
    await seedCommitted();
    const before = await counts();
    await expect(repos.dilemmas.deleteCommittedByDecision(999)).resolves.toBe(false);
    expect(await counts()).toEqual(before);
  });

  it.each(['draft', 'evaluated', 'discarded'] as const)(
    'never deletes a %s Dilemma (status guard in the WHERE), even if a Decision points at it',
    async (status) => {
      const dilemma = await repos.dilemmas.create({ text: 'Not committed', language: 'es', status });
      const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
      const decision = await repos.decisions.create(canicaDecision(dilemma.id, option.id));
      const before = await counts();
      await expect(repos.dilemmas.deleteCommittedByDecision(decision.id)).resolves.toBe(false);
      expect(await counts()).toEqual(before);
      expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    },
  );

  it('D4: deleting X keeps its replacement Dilemma R and nulls R.replaces_decision_id', async () => {
    const x = await seedCommitted('X');
    const r = await repos.dilemmas.create({ text: 'R', language: 'es', replacesDecisionId: x.decision.id });

    await expect(repos.dilemmas.deleteCommittedByDecision(x.decision.id)).resolves.toBe(true);

    expect(await repos.dilemmas.getById(r.id)).toEqual({ ...r, replacesDecisionId: null });
    expect(await count('reevaluation')).toBe(0);
  });

  it('D5: deleting the Decision of a committed replacement R nulls the reopen row of X (trigger not widened)', async () => {
    const x = await seedCommitted('X');
    const r = await repos.dilemmas.create({ text: 'R', language: 'es', replacesDecisionId: x.decision.id });
    await createReevaluationRepository(db, clock).insert({
      decisionId: x.decision.id,
      action: 'reopen',
      justification: null,
      dilemmaId: r.id,
      createdAt: NOW + 3 * DAY_MS,
    });
    await db.run("UPDATE dilemma SET status = 'committed' WHERE id = ?", [r.id]);
    const rOption = await repos.options.create({ dilemmaId: r.id, position: 0, description: 'SQ', isStatusQuo: true });
    const y = await repos.decisions.create(canicaDecision(r.id, rOption.id));
    expect((await repos.dilemmas.getActiveReplacement(x.decision.id))?.id).toBe(r.id);

    await expect(repos.dilemmas.deleteCommittedByDecision(y.id)).resolves.toBe(true);

    expect(await repos.dilemmas.getById(r.id)).toBeNull();
    expect(await repos.decisions.getById(x.decision.id)).toEqual(x.decision);
    expect(await repos.dilemmas.getActiveReplacement(x.decision.id)).toBeNull();
    const rows = await db.getAll<{ action: string; dilemma_id: number | null }>(
      'SELECT action, dilemma_id FROM reevaluation WHERE decision_id = ? ORDER BY id',
      [x.decision.id],
    );
    expect(rows).toEqual([
      { action: 'maintain', dilemma_id: null },
      { action: 'reopen', dilemma_id: null },
    ]);
  });
});

describe('llmCrisisFlagRepository (persist-llm-crisis-flag, D1/D2)', () => {
  it('flag is idempotent and isFlagged is per Dilemma and per fingerprint', async () => {
    const flags = createLlmCrisisFlagRepository(db);
    const a = await repos.dilemmas.create({ text: 'A', language: 'es' });
    const b = await repos.dilemmas.create({ text: 'B', language: 'es' });

    await expect(flags.flag(a.id, 'fp1')).resolves.toBe(true);
    await expect(flags.flag(a.id, 'fp1')).resolves.toBe(false);
    expect(await count('llm_crisis_flag')).toBe(1);

    await expect(flags.isFlagged(a.id, 'fp1')).resolves.toBe(true);
    await expect(flags.isFlagged(a.id, 'fp2')).resolves.toBe(false);
    await expect(flags.isFlagged(b.id, 'fp1')).resolves.toBe(false);
  });

  it('keeps every flagged fingerprint of a Dilemma (a new flag does not replace the previous one)', async () => {
    const flags = createLlmCrisisFlagRepository(db);
    const a = await repos.dilemmas.create({ text: 'A', language: 'es' });
    await flags.flag(a.id, 'fpA');
    await flags.flag(a.id, 'fpB');
    await expect(flags.isFlagged(a.id, 'fpA')).resolves.toBe(true);
    await expect(flags.isFlagged(a.id, 'fpB')).resolves.toBe(true);
    expect(await count('llm_crisis_flag')).toBe(2);
  });

  it('flagging a missing Dilemma writes nothing and does not throw', async () => {
    const flags = createLlmCrisisFlagRepository(db);
    await expect(flags.flag(999, 'fp1')).resolves.toBe(false);
    expect(await count('llm_crisis_flag')).toBe(0);
  });

  it('flags a Dilemma in any status (evaluated race of D2)', async () => {
    const flags = createLlmCrisisFlagRepository(db);
    const a = await repos.dilemmas.create({ text: 'A', language: 'es' });
    await db.run("UPDATE dilemma SET status = 'evaluated', facts_confirmed_at = 1 WHERE id = ?", [a.id]);
    await expect(flags.flag(a.id, 'fp1')).resolves.toBe(true);
    await expect(flags.isFlagged(a.id, 'fp1')).resolves.toBe(true);
  });
});

describe('processReflectionRepository (review-process-reflection, D1/D4)', () => {
  const RECORDED_AT = NOW + 31 * DAY_MS;
  const ANSWERS = { alternatives: 'Pudo salir peor', attribution: 'mostly_chance' as const, nextTime: null };

  async function decisionWithReview({ revealed, status }: { revealed: boolean; status: 'reviewed' | 'reverted' | 'archived' | 'active' }) {
    const dilemma = await repos.dilemmas.create({ text: '¿Mudanza?', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'Mudarme', isStatusQuo: false });
    const decision = await repos.decisions.create(canicaDecision(dilemma.id, option.id));
    await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    if (status !== 'active') {
      await db.run(
        `UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]',
           actual_loss = 'none', unexpected_gain = 0 WHERE decision_id = ?`,
        [RECORDED_AT, decision.id],
      );
      await db.run('UPDATE decision SET status = ? WHERE id = ?', [status === 'reverted' ? 'reverted' : 'reviewed', decision.id]);
      if (revealed) await repos.reviews.markRevealed(decision.id, RECORDED_AT + 1);
      if (status === 'archived') await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [decision.id]);
    }
    return decision.id;
  }

  it('writes once on a revealed reviewed/reverted Decision and reads back the same answers', async () => {
    for (const status of ['reviewed', 'reverted'] as const) {
      const id = await decisionWithReview({ revealed: true, status });
      await expect(repos.reflections.insert(id, ANSWERS, RECORDED_AT + 5)).resolves.toBe(true);
      expect(await repos.reflections.getByDecision(id)).toEqual({ decisionId: id, ...ANSWERS, createdAt: RECORDED_AT + 5 });
      await expect(repos.reflections.insert(id, { ...ANSWERS, attribution: 'unclear' }, RECORDED_AT + 6)).resolves.toBe(false);
      expect((await repos.reflections.getByDecision(id))?.attribution).toBe('mostly_chance');
    }
  });

  it('returns false and writes nothing when not revealed, active, archived or missing', async () => {
    const ids = [
      await decisionWithReview({ revealed: false, status: 'reviewed' }),
      await decisionWithReview({ revealed: false, status: 'active' }),
      await decisionWithReview({ revealed: true, status: 'archived' }),
      9999,
    ];
    for (const id of ids) {
      await expect(repos.reflections.insert(id, ANSWERS, RECORDED_AT + 5)).resolves.toBe(false);
      expect(await repos.reflections.getByDecision(id)).toBeNull();
    }
    expect(await count('process_reflection')).toBe(0);
  });

  it('exposes no update or delete function', () => {
    expect(Object.keys(repos.reflections).sort()).toEqual(['getByDecision', 'insert']);
  });
});
