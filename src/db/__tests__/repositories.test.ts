import { DAY_MS, type FixedClock } from '@/lib/clock';

import { createCheckinRepository } from '../checkinRepository';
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

/** Dilema con dos Opciones, Decisión, tres Supuestos (uno con historial) y Revisión a Ciegas. */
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
  // El historial lo escribirá `assumption-checkin`; aquí se inserta con SQL para probar la lectura.
  await db.run(
    "INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at) VALUES (?, 'intact', 'weakened', 'checkin', ?)",
    [assumptions[2].id, NOW + 14 * DAY_MS],
  );
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
  return { dilemma, statusQuo, move, decision, assumptions, review };
}

describe('repositorios (escenario 3)', () => {
  it('crean y leen Dilema, Opciones, Decisión, Supuestos y Revisión con los mismos valores', async () => {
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
      revealedAt: null,
    };
    expect(await repos.reviews.getById(seeded.review.id)).toEqual(review);
    expect(await repos.reviews.getByDecision(seeded.decision.id)).toEqual(review);
  });

  it('getById devuelve null para ids inexistentes y delete devuelve false', async () => {
    expect(await repos.dilemmas.getById(999)).toBeNull();
    expect(await repos.options.getById(999)).toBeNull();
    expect(await repos.decisions.getById(999)).toBeNull();
    expect(await repos.decisions.getByDilemma(999)).toBeNull();
    expect(await repos.assumptions.getById(999)).toBeNull();
    expect(await repos.reviews.getByDecision(999)).toBeNull();
    expect(await repos.dilemmas.delete(999)).toBe(false);
  });

  it('borrar un Dilema borra en cascada Opciones, Decisión, Supuestos, cambios y Revisión', async () => {
    const seeded = await seedFullDilemma();
    const other = await repos.dilemmas.create({ text: 'Otro', language: 'en' });

    expect(await repos.dilemmas.delete(seeded.dilemma.id)).toBe(true);

    expect(await repos.dilemmas.list()).toEqual([other]);
    for (const table of ['option', 'decision', 'assumption', 'assumption_change', 'blind_review']) {
      expect([table, await count(table)]).toEqual([table, 0]);
    }
  });

  it('borrar una Decisión borra sus Supuestos (con historial) y su Revisión, no el Dilema ni las Opciones', async () => {
    const seeded = await seedFullDilemma();

    expect(await repos.decisions.delete(seeded.decision.id)).toBe(true);

    expect(await repos.decisions.getById(seeded.decision.id)).toBeNull();
    expect(await repos.assumptions.listByDecision(seeded.decision.id)).toEqual([]);
    expect(await count('assumption_change')).toBe(0);
    expect(await repos.reviews.getByDecision(seeded.decision.id)).toBeNull();
    expect(await repos.dilemmas.getById(seeded.dilemma.id)).not.toBeNull();
    expect(await repos.options.listByDilemma(seeded.dilemma.id)).toHaveLength(2);
  });

  it('borra Opciones, Supuestos y Revisiones sueltos', async () => {
    const seeded = await seedFullDilemma();

    expect(await repos.reviews.delete(seeded.review.id)).toBe(true);
    expect(await repos.assumptions.delete(seeded.assumptions[2].id)).toBe(true);
    expect(await repos.options.delete(seeded.statusQuo.id)).toBe(true);

    expect(await repos.reviews.getById(seeded.review.id)).toBeNull();
    expect(await repos.assumptions.listByDecision(seeded.decision.id)).toHaveLength(2);
    expect(await repos.options.listByDilemma(seeded.dilemma.id)).toEqual([seeded.move]);
  });

  it('los ids no se reutilizan tras borrar (AUTOINCREMENT)', async () => {
    const first = await repos.dilemmas.create({ text: 'a', language: 'es' });
    await repos.dilemmas.delete(first.id);
    const second = await repos.dilemmas.create({ text: 'b', language: 'es' });
    expect(second.id).toBeGreaterThan(first.id);
  });

  // `dilemma-draft-capture` añade la única edición permitida: contenido de Borradores (`draft`);
  // `facts-manual-form` añade la confirmación de Hechos y la edición en sitio de Opciones propias
  // (ambas protegidas por `status = 'draft'` / triggers de sellado); `evaluation-screen` convierte la
  // confirmación en `markEvaluated` (`draft`/`evaluated` -> `evaluated`); `dilemma-discard` añade descartar
  // (solo `draft`/`evaluated`) y borrar descartados (solo `discarded`), con el estado en el `WHERE`;
  // `commit-canica-decision` añade `markCommitted` (solo `evaluated` con la misma confirmación);
  // `assumption-checkin` añade `changeState` (solo el estado del Supuesto, guardado, con historial);
  // `stale-reevaluation` añade `markReverted` (solo `status`/`updated_at`, guardado en el `WHERE`) y la
  // lectura `getActiveReplacement`.
  it('los repositorios no exponen funciones de edición salvo la del contenido y los Hechos de Borradores', () => {
    expect(Object.keys(repos.dilemmas).sort()).toEqual([
      'create',
      'delete',
      'deleteDiscarded',
      'discard',
      'getActiveReplacement',
      'getById',
      'list',
      'listByStatus',
      'markCommitted',
      'markEvaluated',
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
      // `blind-review-record` (D4/D6): solo `status`/`updated_at`, guardados en el `WHERE`.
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
    // `blind-review-record` (D6): `record` registra una sola vez (guardado; el trigger impide editarlo).
    // `blind-review-reveal` (D1): `markRevealed` revela una sola vez (guardado; trigger `revealed_at_immutable`).
    // `overconfidence-index` (D2): `listRevealedCalibrationSamples` es de solo lectura.
    expect(Object.keys(repos.reviews).sort()).toEqual([
      'create',
      'delete',
      'getByDecision',
      'getById',
      'listRevealedCalibrationSamples',
      'markRevealed',
      'record',
    ]);
    // `checkin-reminders`: registro append-only, sin edición ni borrado.
    expect(Object.keys(createCheckinRepository(db, clock)).sort()).toEqual(['insert', 'lastCompletedAt', 'listByDecision']);
    // `stale-reevaluation`: registro append-only, sin edición ni borrado.
    expect(Object.keys(createReevaluationRepository(db, clock)).sort()).toEqual(['insert', 'lastAction', 'listByDecision']);
  });
});

describe('integridad (escenario 4)', () => {
  it('rechaza una Opción con dilemma_id inexistente (claves foráneas activas)', async () => {
    await expect(
      repos.options.create({ dilemmaId: 999, position: 0, description: 'x', isStatusQuo: false }),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('rechaza una segunda Opción statu quo en el mismo Dilema', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'd', language: 'es' });
    await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'a', isStatusQuo: true });

    await expect(
      repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'b', isStatusQuo: true }),
    ).rejects.toThrow(/UNIQUE/);
  });

  it('rechaza dos Opciones en la misma posición', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'd', language: 'es' });
    await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'a', isStatusQuo: false });

    await expect(
      repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'b', isStatusQuo: false }),
    ).rejects.toThrow(/UNIQUE/);
  });

  describe('Decisión', () => {
    let dilemmaId: number;
    let optionId: number;

    beforeEach(async () => {
      dilemmaId = (await repos.dilemmas.create({ text: 'd', language: 'es' })).id;
      optionId = (
        await repos.options.create({ dilemmaId, position: 0, description: 'a', isStatusQuo: false })
      ).id;
    });

    it.each([
      ['Ventana sin Pre-mortem', { reversibilityClass: 'ventana', containmentPlan: 'plan' }],
      ['Ventana con Pre-mortem vacío', { reversibilityClass: 'ventana', preMortem: '  ', containmentPlan: 'plan' }],
      ['Ventana sin Plan de Contención', { reversibilityClass: 'ventana', preMortem: 'pm' }],
      ['Confianza Inicial 101', { initialConfidence: 101 }],
      ['Confianza Inicial -1', { initialConfidence: -1 }],
      ['Confianza Inicial no entera', { initialConfidence: 50.5 }],
      ['Barbell con solo la parte segura', { barbellSafe: 'seguro' }],
    ] as const)('rechaza %s', async (_name, override) => {
      await expect(repos.decisions.create({ ...canicaDecision(dilemmaId, optionId), ...override })).rejects.toThrow(
        /CHECK/,
      );
      expect(await count('decision')).toBe(0);
    });

    it('acepta una Ventana con Pre-mortem y Plan de Contención', async () => {
      await expect(
        repos.decisions.create({
          ...canicaDecision(dilemmaId, optionId),
          reversibilityClass: 'ventana',
          preMortem: 'pm',
          containmentPlan: 'plan',
        }),
      ).resolves.toMatchObject({ reversibilityClass: 'ventana' });
    });

    it('rechaza una segunda Decisión para el mismo Dilema', async () => {
      await repos.decisions.create(canicaDecision(dilemmaId, optionId));
      await expect(repos.decisions.create(canicaDecision(dilemmaId, optionId))).rejects.toThrow(/UNIQUE/);
    });

    it('impide borrar la Opción elegida de una Decisión', async () => {
      await repos.decisions.create(canicaDecision(dilemmaId, optionId));
      await expect(repos.options.delete(optionId)).rejects.toThrow(/FOREIGN KEY/);
    });
  });
});

describe('Borradores (dilemma-draft-capture)', () => {
  async function draftWithOptions(text = 'Borrador') {
    const dilemma = await repos.dilemmas.create({ text, language: 'es', archetype: 'career' });
    const statusQuo = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
    await repos.options.create({ dilemmaId: dilemma.id, position: 2, description: 'B', isStatusQuo: false });
    return { dilemma, statusQuo };
  }

  it('updateDraftContent cambia texto, arquetipo y updated_at (Clock) de un draft, no created_at ni idioma', async () => {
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
    'updateDraftContent devuelve false y no cambia nada en un Dilema %s',
    async (status) => {
      const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
      clock.advanceBy(5000);
      await expect(repos.dilemmas.updateDraftContent(dilemma.id, { text: 'Otro', archetype: 'money' })).resolves.toBe(
        false,
      );
      expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    },
  );

  it('updateDraftContent devuelve false si el id no existe', async () => {
    await expect(repos.dilemmas.updateDraftContent(999, { text: 'x', archetype: null })).resolves.toBe(false);
  });

  it('listByStatus filtra por estado y ordena por updated_at desc, luego id desc', async () => {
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

  it('deleteUserOptionsByDilemma borra solo las Opciones propias de ese Dilema', async () => {
    const { dilemma, statusQuo } = await draftWithOptions();
    const other = await draftWithOptions('Otro');
    await expect(repos.options.deleteUserOptionsByDilemma(dilemma.id)).resolves.toBe(2);
    expect(await repos.options.listByDilemma(dilemma.id)).toEqual([statusQuo]);
    expect(await repos.options.listByDilemma(other.dilemma.id)).toHaveLength(3);
    await expect(repos.options.deleteUserOptionsByDilemma(dilemma.id)).resolves.toBe(0);
  });
});

describe('Descarte y borrado (dilemma-discard)', () => {
  it.each(['draft', 'evaluated'] as const)(
    'discard pasa un Dilema %s a discarded con updated_at del Clock y nada más',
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

  it.each(['committed', 'discarded'] as const)('discard devuelve false y no cambia nada en un Dilema %s', async (status) => {
    const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
    clock.advanceBy(5000);
    await expect(repos.dilemmas.discard(dilemma.id)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
  });

  it('discard y deleteDiscarded devuelven false si el id no existe', async () => {
    await expect(repos.dilemmas.discard(999)).resolves.toBe(false);
    await expect(repos.dilemmas.deleteDiscarded(999)).resolves.toBe(false);
  });

  it('deleteDiscarded borra un descartado con sus Opciones en cascada', async () => {
    const dilemma = await repos.dilemmas.create({ text: 'D', language: 'es', status: 'discarded' });
    await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    const keep = await repos.dilemmas.create({ text: 'K', language: 'es' });
    await expect(repos.dilemmas.deleteDiscarded(dilemma.id)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toBeNull();
    expect(await repos.options.listByDilemma(dilemma.id)).toEqual([]);
    expect(await repos.dilemmas.getById(keep.id)).toEqual(keep);
  });

  it.each(['draft', 'evaluated', 'committed'] as const)('deleteDiscarded devuelve false y no borra un Dilema %s', async (status) => {
    const dilemma = await repos.dilemmas.create({ text: 'Original', language: 'es', status });
    await expect(repos.dilemmas.deleteDiscarded(dilemma.id)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
  });
});

describe('Hechos por Opción (facts-manual-form)', () => {
  const facts = (optionId: number, overrides: Partial<NewOptionFacts> = {}): NewOptionFacts => ({
    optionId,
    reversibility: 'partial',
    reversalCost: 'medium',
    ruinRisk: true,
    ruinDomains: ['finances', 'health'],
    lMaxText: 'Perder 3.000 €',
    lMaxBoundedness: 'bounded',
    lMaxMagnitude: null,
    upsideText: "Aprender con 'comillas'",
    upsideShape: 'open',
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    reliesOnUntestedNovelty: true,
    longStandingAlternativeExists: null,
    addsComplexity: false,
    subtractiveAlternativeExists: null,
    ...overrides,
  });

  async function draft() {
    const dilemma = await repos.dilemmas.create({ text: 'Borrador', language: 'es' });
    const statusQuo = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SQ', isStatusQuo: true });
    const a = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
    const b = await repos.options.create({ dilemmaId: dilemma.id, position: 2, description: 'B', isStatusQuo: false });
    return { dilemma, statusQuo, a, b };
  }

  it('upsert inserta y reemplaza una fila por Opción (updated_at del Clock); listByDilemma ordena por position', async () => {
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

  it('markEvaluated pasa draft/evaluated a evaluated con facts_confirmed_at y updated_at (Clock); updateDraftContent la anula', async () => {
    const { dilemma } = await draft();
    clock.advanceBy(1000);
    await expect(repos.dilemmas.markEvaluated(dilemma.id)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toMatchObject({
      status: 'evaluated',
      factsConfirmedAt: NOW + 1000,
      updatedAt: NOW + 1000,
    });

    // evaluated -> evaluated (reconfirmar) renueva las fechas.
    clock.advanceBy(1000);
    await expect(repos.dilemmas.markEvaluated(dilemma.id)).resolves.toBe(true);
    expect(await repos.dilemmas.getById(dilemma.id)).toMatchObject({
      status: 'evaluated',
      factsConfirmedAt: NOW + 2000,
      updatedAt: NOW + 2000,
    });

    // updateDraftContent solo edita Borradores (y anula la confirmación).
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

  it('markCommitted pasa evaluated a committed solo con la misma confirmación (commit-canica-decision, D2)', async () => {
    const { dilemma } = await draft();
    clock.advanceBy(1000);
    await repos.dilemmas.markEvaluated(dilemma.id);
    const confirmedAt = NOW + 1000;

    // Confirmación distinta (Hechos reconfirmados después de leerlos): no cambia nada.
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
    // Segundo compromiso: ya no está `evaluated`.
    const committed = await repos.dilemmas.getById(dilemma.id);
    await expect(repos.dilemmas.markCommitted(dilemma.id, confirmedAt)).resolves.toBe(false);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(committed);

    // draft (con confirmación heredada) y discarded no se comprometen.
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

  it('updateUserOption cambia descripción y posición conservando id y Hechos; nunca toca el statu quo', async () => {
    const { statusQuo, a } = await draft();
    const repo = createOptionFactsRepository(db, clock);
    await repo.upsert(facts(a.id));

    await expect(repos.options.updateUserOption(a.id, { description: 'A renombrada', position: 7 })).resolves.toBe(true);
    expect(await repos.options.getById(a.id)).toEqual({ ...a, description: 'A renombrada', position: 7 });
    expect(await repo.getByOption(a.id)).not.toBeNull();

    await expect(repos.options.updateUserOption(statusQuo.id, { description: 'x', position: 9 })).resolves.toBe(false);
    expect(await repos.options.getById(statusQuo.id)).toEqual(statusQuo);
  });

  it('deleteUserOptionsExcept borra las propias no conservadas (y sus Hechos en cascada), nunca el statu quo', async () => {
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

describe('Decisiones por estado (active-decisions-list, D9)', () => {
  async function decisionWith(status: 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted') {
    const dilemma = await repos.dilemmas.create({ text: `Dilema ${status}`, language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'Opción', isStatusQuo: false });
    return repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
  }

  it('filtra por los estados dados y ordena por committed_at desc, luego id desc', async () => {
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

  it('sin estados devuelve [] sin consultar', async () => {
    await decisionWith('active');
    const getAll = jest.spyOn(db, 'getAll');
    await expect(repos.decisions.listByStatus([])).resolves.toEqual([]);
    expect(getAll).not.toHaveBeenCalled();
    getAll.mockRestore();
  });

  it('pasa los estados como parámetros, nunca interpolados en el SQL', async () => {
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
    const dilemma = await repos.dilemmas.create({ text: 'Dilema', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
    const assumption = await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'S', weight: 'key' });
    return { decision, assumption };
  }

  it('cambia el estado y updated_at, y añade una fila de historial con source y changed_at', async () => {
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

  it('admite pending_review', async () => {
    const { decision, assumption } = await seedActive('pending_review');
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'intact', to: 'broken', source: 'checkin', changedAt }),
    ).resolves.toBe(true);
  });

  it('no escribe nada si el estado anterior no coincide (state_conflict)', async () => {
    const { decision, assumption } = await seedActive();
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'weakened', to: 'broken', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect((await repos.assumptions.getById(assumption.id))?.state).toBe('intact');
    expect(await history()).toEqual([]);
  });

  it('no escribe nada si el Supuesto no es de esa Decisión', async () => {
    const { assumption } = await seedActive();
    const other = await seedActive();
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: other.decision.id, from: 'intact', to: 'broken', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect(await history()).toEqual([]);
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('no escribe nada si la Decisión está %s (not_in_progress)', async (status) => {
    const { decision, assumption } = await seedActive(status);
    await expect(
      repos.assumptions.changeState({ assumptionId: assumption.id, decisionId: decision.id, from: 'intact', to: 'weakened', source: 'checkin', changedAt }),
    ).resolves.toBe(false);
    expect((await repos.assumptions.getById(assumption.id))?.state).toBe('intact');
    expect(await history()).toEqual([]);
  });

  it('no escribe nada si la Decisión ya tiene Resultado Real registrado', async () => {
    const { decision, assumption } = await seedActive('pending_review');
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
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
    const dilemma = await repos.dilemmas.create({ text: 'Dilema', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    return repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status });
  }

  it('inserta Check-ins (también sin cambios) y devuelve el último instante; null sin ninguno', async () => {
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

  it.each(['reviewed', 'archived', 'reverted'] as const)('no inserta si la Decisión está %s', async (status) => {
    const checkins = createCheckinRepository(db, clock);
    const decision = await seedDecision(status);
    await expect(checkins.insert({ decisionId: decision.id, completedAt: NOW, changedCount: 0 })).resolves.toBe(false);
    expect(await checkins.listByDecision(decision.id)).toEqual([]);
  });

  it('no inserta si la Decisión no existe o ya tiene Resultado Real registrado', async () => {
    const checkins = createCheckinRepository(db, clock);
    await expect(checkins.insert({ decisionId: 999, completedAt: NOW, changedCount: 0 })).resolves.toBe(false);
    const decision = await seedDecision();
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      NOW + DAY_MS,
      review.id,
    ]);
    await expect(checkins.insert({ decisionId: decision.id, completedAt: NOW, changedCount: 0 })).resolves.toBe(false);
    expect(await checkins.listByDecision(decision.id)).toEqual([]);
  });
});

describe('Reevaluación (stale-reevaluation, D1/D2/D6)', () => {
  type Status = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
  async function seedDecision(opts: { status?: Status; keyState?: 'intact' | 'weakened' | 'broken'; recorded?: boolean } = {}) {
    const dilemma = await repos.dilemmas.create({ text: 'Dilema', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status: opts.status ?? 'active' });
    await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'k', weight: 'key', state: opts.keyState ?? 'broken' });
    await repos.assumptions.create({ decisionId: decision.id, position: 1, text: 's', weight: 'secondary', state: 'broken' });
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: NOW + 30 * DAY_MS });
    if (opts.recorded) {
      await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
        NOW + DAY_MS,
        review.id,
      ]);
    }
    return decision;
  }
  const maintain = (decisionId: number, createdAt = NOW) =>
    ({ decisionId, action: 'maintain', justification: 'Sigo porque X', dilemmaId: null, createdAt }) as const;

  it('inserta con la Decisión Stale en curso (active y pending_review); lastAction y listByDecision', async () => {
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
    // `revert` no cuenta como última acción no terminal.
    expect(await reevaluations.lastAction(decision.id)).toBe('reopen');
    expect((await reevaluations.listByDecision(decision.id)).map((r) => r.action)).toEqual(['maintain', 'reopen', 'revert']);
  });

  it('un reopen sin dilemmaId lanza sin escribir', async () => {
    const reevaluations = createReevaluationRepository(db, clock);
    const decision = await seedDecision();
    await expect(
      reevaluations.insert({ decisionId: decision.id, action: 'reopen', justification: null, dilemmaId: null, createdAt: NOW }),
    ).rejects.toThrow('reevaluation_reopen_requires_dilemma');
    expect(await reevaluations.listByDecision(decision.id)).toEqual([]);
  });

  it.each([
    ['sin Supuesto Clave Roto (Clave Debilitado + Secundario Roto)', { keyState: 'weakened' as const }],
    ['sin Supuesto Clave Roto (Clave Intacto)', { keyState: 'intact' as const }],
    ['reviewed', { status: 'reviewed' as const }],
    ['archived', { status: 'archived' as const }],
    ['reverted', { status: 'reverted' as const }],
    ['con Resultado Real registrado', { recorded: true }],
  ])('no inserta si la Decisión no es Stale en curso: %s', async (_name, opts) => {
    const reevaluations = createReevaluationRepository(db, clock);
    const decision = await seedDecision(opts);
    await expect(reevaluations.insert(maintain(decision.id))).resolves.toBe(false);
    expect(await reevaluations.listByDecision(decision.id)).toEqual([]);
  });

  it('no inserta para una Decisión inexistente', async () => {
    await expect(createReevaluationRepository(db, clock).insert(maintain(999))).resolves.toBe(false);
  });

  it('markReverted pasa active/pending_review a reverted (updated_at del Clock) sin tocar el sellado', async () => {
    const decision = await seedDecision();
    const pending = await seedDecision({ status: 'pending_review' });
    clock.advanceBy(DAY_MS);
    await expect(repos.decisions.markReverted(decision.id)).resolves.toBe(true);
    await expect(repos.decisions.markReverted(pending.id)).resolves.toBe(true);
    const reverted = await repos.decisions.getById(decision.id);
    expect(reverted).toEqual({ ...decision, status: 'reverted', updatedAt: clock.now().getTime() });
    expect((await repos.decisions.getById(pending.id))?.status).toBe('reverted');
  });

  it.each(['reviewed', 'archived', 'reverted'] as const)('markReverted no cambia una Decisión %s', async (status) => {
    const decision = await seedDecision({ status });
    await expect(repos.decisions.markReverted(decision.id)).resolves.toBe(false);
    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
  });

  it('markReverted no cambia una Decisión con Resultado Real ni un id inexistente', async () => {
    const decision = await seedDecision({ recorded: true });
    await expect(repos.decisions.markReverted(decision.id)).resolves.toBe(false);
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
    await expect(repos.decisions.markReverted(999)).resolves.toBe(false);
  });

  it('getActiveReplacement devuelve el vinculado no descartado o null', async () => {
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

describe('Revisión a Ciegas: registro y estados (blind-review-record, D4/D6)', () => {
  type Status = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
  const DUE = NOW + 30 * DAY_MS;
  async function seedReview(status: Status = 'active', initialConfidence = 70) {
    const dilemma = await repos.dilemmas.create({ text: 'Dilema', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status, initialConfidence });
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: DUE });
    return { decision, review };
  }
  async function createFutureReview() {
    const dilemma = await repos.dilemmas.create({ text: 'Dilema', language: 'es', status: 'committed' });
    const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'X', isStatusQuo: false });
    const decision = await repos.decisions.create(canicaDecision(dilemma.id, option.id));
    const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: DUE + DAY_MS });
    return { decision, review };
  }
  const recording = (recordedAt: number) => ({
    recordedAt,
    actualOutcome: 'Lo que pasó',
    fulfillment: 'partial' as const,
    unforeseenShocks: ['shock'],
  });

  it('record escribe desde el día 30 exacto (no el día 29 ni scheduled_for − 1 ms) y guarda los shocks como JSON', async () => {
    const { decision, review } = await seedReview();
    await expect(repos.reviews.record(decision.id, recording(NOW + 29 * DAY_MS), NOW + 29 * DAY_MS)).resolves.toBe(false);
    await expect(repos.reviews.record(decision.id, recording(DUE - 1), DUE - 1)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    await expect(repos.reviews.record(decision.id, recording(DUE), DUE)).resolves.toBe(true);
    expect(await repos.reviews.getById(review.id)).toEqual({
      ...review,
      recordedAt: DUE,
      actualOutcome: 'Lo que pasó',
      fulfillment: 'partial',
      unforeseenShocks: ['shock'],
    });
    const raw = await db.getFirst<{ s: string }>('SELECT unforeseen_shocks_json AS s FROM blind_review WHERE id = ?', [review.id]);
    expect(raw?.s).toBe('["shock"]');
  });

  it('record admite pending_review y reverted (también tardía) y guarda [] sin shocks', async () => {
    const pending = await seedReview('pending_review');
    const reverted = await seedReview('reverted');
    const late = DUE + 400 * DAY_MS;
    await expect(repos.reviews.record(pending.decision.id, recording(late), late)).resolves.toBe(true);
    await expect(
      repos.reviews.record(reverted.decision.id, { ...recording(late), unforeseenShocks: [] }, late),
    ).resolves.toBe(true);
    expect((await repos.reviews.getById(reverted.review.id))?.unforeseenShocks).toEqual([]);
  });

  it.each(['reviewed', 'archived'] as const)('record no escribe con la Decisión %s', async (status) => {
    const { decision, review } = await seedReview(status);
    await expect(repos.reviews.record(decision.id, recording(DUE), DUE)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
  });

  it('record no reescribe una Revisión ya registrada y el trigger aborta un UPDATE directo', async () => {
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

  it('markPendingReviewDue solo pasa active con Revisión vencida y sin registrar; nunca reverted/reviewed ni futuras', async () => {
    const due = await seedReview();
    const future = await createFutureReview();
    const reverted = await seedReview('reverted');
    const reviewed = await seedReview('reviewed');
    const recordedActive = await seedReview();
    await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      DUE,
      recordedActive.review.id,
    ]);
    // Día 29: nada vence.
    await expect(repos.decisions.markPendingReviewDue(DUE - 1)).resolves.toBe(0);
    expect((await repos.decisions.getById(due.decision.id))?.status).toBe('active');
    // Día 30 exacto: solo la active sin registrar y vencida.
    await expect(repos.decisions.markPendingReviewDue(DUE)).resolves.toBe(1);
    expect((await repos.decisions.getById(future.decision.id))?.status).toBe('active');
    expect(await repos.decisions.getById(due.decision.id)).toEqual({ ...due.decision, status: 'pending_review', updatedAt: DUE });
    expect((await repos.decisions.getById(reverted.decision.id))?.status).toBe('reverted');
    expect((await repos.decisions.getById(reviewed.decision.id))?.status).toBe('reviewed');
    expect((await repos.decisions.getById(recordedActive.decision.id))?.status).toBe('active');
    // Un día después vence la otra; la ya promovida no se vuelve a tocar.
    await expect(repos.decisions.markPendingReviewDue(DUE + DAY_MS)).resolves.toBe(1);
    await expect(repos.decisions.markPendingReviewDue(DUE + DAY_MS)).resolves.toBe(0);
  });

  it('markReviewed exige estado en curso y Revisión registrada', async () => {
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
  // `blind-review-reveal` (D1): `markRevealed` solo revela una Revisión registrada, una vez, con la
  // Decisión `reviewed`/`reverted`, y no toca nada más.
  it('markRevealed no revela sin registrar (ni con la Decisión en curso)', async () => {
    const { decision, review } = await seedReview('reviewed');
    await expect(repos.reviews.markRevealed(decision.id, DUE)).resolves.toBe(false);
    expect(await repos.reviews.getById(review.id)).toEqual(review);
    const active = await seedReview();
    await repos.reviews.record(active.decision.id, recording(DUE), DUE);
    // Registrada pero la Decisión sigue `active` (estado no elegible): no revela.
    await expect(repos.reviews.markRevealed(active.decision.id, DUE)).resolves.toBe(false);
    expect((await repos.reviews.getById(active.review.id))?.revealedAt).toBeNull();
    await expect(repos.reviews.markRevealed(999, DUE)).resolves.toBe(false);
  });

  it.each(['reviewed', 'reverted'] as const)(
    'markRevealed revela una registrada (%s) una sola vez, sin cambiar la Decisión; los triggers abortan después',
    async (status) => {
      const { decision, review } = await seedReview(status === 'reviewed' ? 'active' : 'reverted');
      await repos.reviews.record(decision.id, recording(DUE), DUE);
      if (status === 'reviewed') await repos.decisions.markReviewed(decision.id);
      const before = await repos.decisions.getById(decision.id);
      const recorded = await repos.reviews.getById(review.id);
      await expect(repos.reviews.markRevealed(decision.id, DUE + DAY_MS)).resolves.toBe(true);
      expect(await repos.reviews.getById(review.id)).toEqual({ ...recorded, revealedAt: DUE + DAY_MS });
      expect(await repos.decisions.getById(decision.id)).toEqual(before);
      // Ya revelada: no reescribe.
      await expect(repos.reviews.markRevealed(decision.id, DUE + 2 * DAY_MS)).resolves.toBe(false);
      expect((await repos.reviews.getById(review.id))?.revealedAt).toBe(DUE + DAY_MS);
      // Nada editable tras revelar.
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

  it('markRevealed no revela con la Decisión archived', async () => {
    const { decision, review } = await seedReview('reverted');
    await repos.reviews.record(decision.id, recording(DUE), DUE);
    await db.run("UPDATE decision SET status = 'archived' WHERE id = ?", [decision.id]);
    await expect(repos.reviews.markRevealed(decision.id, DUE)).resolves.toBe(false);
    expect((await repos.reviews.getById(review.id))?.revealedAt).toBeNull();
  });

  // `overconfidence-index` (D2): solo Revisiones reveladas, solo Confianza y Cumplimiento.
  it('listRevealedCalibrationSamples devuelve solo las reveladas (Revertidas incluidas) y excluye una Decisión borrada', async () => {
    const reveal = async (status: 'reviewed' | 'reverted', confidence: number, fulfillment: 'met' | 'partial' | 'not_met') => {
      const { decision } = await seedReview(status === 'reviewed' ? 'active' : 'reverted', confidence);
      await repos.reviews.record(decision.id, { ...recording(DUE), fulfillment }, DUE);
      if (status === 'reviewed') await repos.decisions.markReviewed(decision.id);
      await repos.reviews.markRevealed(decision.id, DUE + DAY_MS);
      return decision;
    };
    // Programada, vencida sin registrar y registrada sin revelar: no cuentan.
    await createFutureReview();
    await seedReview();
    const recordedOnly = await seedReview('active', 99);
    await repos.reviews.record(recordedOnly.decision.id, { ...recording(DUE), fulfillment: 'not_met' }, DUE);
    await expect(repos.reviews.listRevealedCalibrationSamples()).resolves.toEqual([]);

    const reviewed = await reveal('reviewed', 80, 'met');
    const reverted = await reveal('reverted', 40, 'partial');
    const samples = await repos.reviews.listRevealedCalibrationSamples();
    expect(samples).toEqual([
      { initialConfidence: 80, fulfillment: 'met' },
      { initialConfidence: 40, fulfillment: 'partial' },
    ]);
    samples.forEach((sample) => expect(Object.keys(sample).sort()).toEqual(['fulfillment', 'initialConfidence']));

    await repos.decisions.delete(reviewed.id);
    await expect(repos.reviews.listRevealedCalibrationSamples()).resolves.toEqual([
      { initialConfidence: 40, fulfillment: 'partial' },
    ]);
    await repos.decisions.delete(reverted.id);
    await expect(repos.reviews.listRevealedCalibrationSamples()).resolves.toEqual([]);
  });
});
