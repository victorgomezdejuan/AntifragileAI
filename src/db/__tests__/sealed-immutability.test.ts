// Escenario 5: el Razonamiento Sellado y el Resultado Real registrado son inmutables en la propia
// base. Se prueba con SQL crudo, saltándose los repositorios (que no exponen edición).
import { createFixedClock, DAY_MS } from '@/lib/clock';

import { createOptionFactsRepository } from '../optionFactsRepository';

import { committedDecision, FIXED_NOW, migratedDatabase, repositories } from '../testing/fixtures';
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

describe('Decisión: Razonamiento Sellado', () => {
  it.each<[string, SqlValue]>([
    ['pre_mortem', 'x'],
    ['containment_plan', 'x'],
    ['initial_confidence', 99],
    ['success_criterion', 'otro'],
    ['sealed_evaluation_json', '{}'],
    ['sealed_facts_json', '{}'],
    ['chosen_option_id', 1],
    ['reversibility_class', 'ventana'],
    ['l_max', 'otra'],
    ['barbell_safe', 's'],
    ['barbell_bet', 'b'],
    ['engine_version', '9.9.9'],
    ['committed_at', 0],
    ['dilemma_id', 1],
  ])('UPDATE decision SET %s falla con sealed_reasoning_immutable', async (column, value) => {
    const before = await decisionColumn(column);

    await expect(db.run(`UPDATE decision SET ${column} = ? WHERE id = ?`, [value, seeded.decision.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );

    expect(await decisionColumn(column)).toBe(before);
  });

  it('UPDATE decision SET status, updated_at funciona', async () => {
    await db.run("UPDATE decision SET status = 'reverted', updated_at = ? WHERE id = ?", [NOW + 1, seeded.decision.id]);

    expect(await repos.decisions.getById(seeded.decision.id)).toMatchObject({ status: 'reverted', updatedAt: NOW + 1 });
  });
});

describe('Dilema y Opciones comprometidos', () => {
  it('el texto de un Dilema comprometido no cambia y su estado no sale de committed', async () => {
    await expect(db.run("UPDATE dilemma SET text = 'otro' WHERE id = ?", [seeded.dilemma.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [seeded.dilemma.id])).rejects.toThrow(
      'dilemma_status_final',
    );
    expect(await repos.dilemmas.getById(seeded.dilemma.id)).toMatchObject({ text: '¿Cambio de equipo?', status: 'committed' });
  });

  it('un Dilema descartado no cambia de estado; uno en borrador sí puede editarse', async () => {
    const discarded = await repos.dilemmas.create({ text: 'd', language: 'es', status: 'discarded' });
    await expect(db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [discarded.id])).rejects.toThrow(
      'dilemma_status_final',
    );

    const draft = await repos.dilemmas.create({ text: 'd', language: 'es' });
    await db.run("UPDATE dilemma SET text = 'e', status = 'evaluated' WHERE id = ?", [draft.id]);
    expect(await repos.dilemmas.getById(draft.id)).toMatchObject({ text: 'e', status: 'evaluated' });
  });

  it('las Opciones de un Dilema comprometido no se editan', async () => {
    await expect(db.run("UPDATE option SET description = 'x' WHERE id = ?", [seeded.change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('UPDATE option SET hidden = 1 WHERE id = ?', [seeded.statusQuo.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
  });

  it('borrar la Decisión que un Dilema sustituye deja replaces_decision_id a NULL', async () => {
    const next = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: seeded.decision.id });

    await repos.decisions.delete(seeded.decision.id);

    expect(await repos.dilemmas.getById(next.id)).toMatchObject({ replacesDecisionId: null });
  });
});

describe('Supuestos', () => {
  it('texto, peso y posición son sellados; el estado puede cambiar; el historial es solo inserción', async () => {
    const assumption = await repos.assumptions.create({
      decisionId: seeded.decision.id,
      position: 0,
      text: 'Mi equipo me acoge',
      weight: 'key',
    });

    for (const [column, value] of [
      ['text', 'otro'],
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

describe('Revisión a Ciegas: Resultado Real', () => {
  let reviewId: number;

  beforeEach(async () => {
    reviewId = (await repos.reviews.create({ decisionId: seeded.decision.id, scheduledFor: NOW + 30 * DAY_MS })).id;
  });

  const record = () =>
    db.run(
      "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'Me quedé', fulfillment = 'partial', unforeseen_shocks_json = '[]' WHERE id = ?",
      [NOW + 31 * DAY_MS, reviewId],
    );

  it('scheduled_for es inmutable', async () => {
    await expect(db.run('UPDATE blind_review SET scheduled_for = 0 WHERE id = ?', [reviewId])).rejects.toThrow(
      'scheduled_for_immutable',
    );
  });

  it('no se revela sin registrar ni se registra a medias', async () => {
    await expect(db.run('UPDATE blind_review SET revealed_at = 1 WHERE id = ?', [reviewId])).rejects.toThrow(/CHECK/);
    await expect(db.run("UPDATE blind_review SET actual_outcome = 'x' WHERE id = ?", [reviewId])).rejects.toThrow(
      /CHECK/,
    );
  });

  it('registrar con los tres campos funciona y después el Resultado Real no cambia', async () => {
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

  it('revealed_at se fija una sola vez tras registrar', async () => {
    await record();
    await db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [NOW + 32 * DAY_MS, reviewId]);

    await expect(db.run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [NOW, reviewId])).rejects.toThrow(
      'revealed_at_immutable',
    );
    expect(await repos.reviews.getById(reviewId)).toMatchObject({ revealedAt: NOW + 32 * DAY_MS });
  });
});

// facts-manual-form (v2): los Hechos por Opción de un Dilema comprometido son Razonamiento Sellado.
describe('Hechos de Opciones comprometidas (option_facts)', () => {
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

  it('UPDATE y DELETE de option_facts fallan con sealed_reasoning_immutable si el Dilema está committed', async () => {
    await insertFacts(seeded.change.id);

    await expect(
      db.run("UPDATE option_facts SET reversibility = 'no' WHERE option_id = ?", [seeded.change.id]),
    ).rejects.toThrow('sealed_reasoning_immutable');
    await expect(db.run('DELETE FROM option_facts WHERE option_id = ?', [seeded.change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    expect(await factsOf(seeded.change.id)).toEqual({ reversibility: 'yes', l_max_text: 'Perder dos meses' });
  });

  it('el upsert del repositorio también falla sobre una Opción comprometida', async () => {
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
        affectsOthers: null,
        reliesOnAdviceWithoutSkin: null,
        reliesOnUntestedNovelty: null,
        longStandingAlternativeExists: null,
        addsComplexity: null,
        subtractiveAlternativeExists: null,
      }),
    ).rejects.toThrow('sealed_reasoning_immutable');
    expect(await factsOf(seeded.change.id)).toEqual({ reversibility: 'yes', l_max_text: 'Perder dos meses' });
  });

  it('en un Dilema draft los Hechos se pueden cambiar y borrar', async () => {
    const draft = await repos.dilemmas.create({ text: 'd', language: 'es' });
    const option = await repos.options.create({ dilemmaId: draft.id, position: 1, description: 'o', isStatusQuo: false });
    await insertFacts(option.id);

    await db.run("UPDATE option_facts SET reversibility = 'no' WHERE option_id = ?", [option.id]);
    expect(await factsOf(option.id)).toEqual({ reversibility: 'no', l_max_text: 'Perder dos meses' });
    await db.run('DELETE FROM option_facts WHERE option_id = ?', [option.id]);
    expect(await factsOf(option.id)).toBeNull();
  });

  it('borrar el Dilema comprometido entero (p. ej. borrar todos los datos) sigue funcionando en cascada', async () => {
    await insertFacts(seeded.change.id);

    expect(await repos.dilemmas.delete(seeded.dilemma.id)).toBe(true);

    expect(await db.getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });
});
