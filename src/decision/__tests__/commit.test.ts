// commit-canica-decision: servicio de compromiso de una Canica (node:sqlite + migraciones reales +
// reloj fijo). Gate, sellado, Revisión a Ciegas a 30 días, atomicidad e inmutabilidad.
import {
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  runMigrations,
  type SqlDatabase,
  type SqlValue,
} from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { ENGINE_VERSION, evaluate } from '@/engine';
import {
  confirmFacts,
  createDraft,
  DilemmaNotDiscardableError,
  discardDilemma,
  DraftNotEditableError,
  emptyAnswers,
  loadConfirmedFacts,
  loadDraft,
  saveDraft,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock, DAY_MS, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';

import {
  commitCanicaDecision,
  CommitValidationError,
  DecisionNotCommittableError,
  loadCommitForm,
  parseConfidence,
  REVIEW_HORIZON_DAYS,
  validateCommitInput,
  type CommitInput,
} from '..';

const NOW = new Date('2026-12-09T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const SECRET = 'CONTENIDO-PRIVADO-COMPROMISO';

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

const canica = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxText: '  Unos 200 € y algunas tardes  ',
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  ...overrides,
});
const ventana = (): OptionFactsAnswers => canica({ reversibility: 'no', lMaxBoundedness: 'unbounded' });

/** Dilema `evaluated` con una Opción propia y el statu quo. */
async function seedEvaluated(kind: 'canica' | 'ventana' = 'canica', text = '¿Pruebo un curso de cerámica?') {
  const id = await createDraft(db, clock, {
    text,
    archetype: null,
    options: ['Apuntarme'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, {
    [own]: kind === 'canica' ? canica() : ventana(),
    [sq]: canica({ lMaxText: '' }),
  });
  clock.advanceBy(1000);
  return { id, own, sq };
}

const validInput = (chosenOptionId: number, overrides: Partial<CommitInput> = {}): CommitInput => ({
  chosenOptionId,
  successCriterion: '  Haber ido a 6 de las 8 clases  ',
  initialConfidence: 70,
  assumptions: [
    { text: '  Tengo las tardes del martes libres ', weight: 'key' },
    { text: 'El taller no cierra este mes', weight: 'secondary' },
  ],
  ...overrides,
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
  decisions: await count('decision'),
  assumptions: await count('assumption'),
  reviews: await count('blind_review'),
});

describe('commitCanicaDecision: compromiso feliz (escenario 1)', () => {
  it('compromete en una transacción: Dilema committed, Decisión sellada, Supuestos intact y Revisión al día 30', async () => {
    const { id, own } = await seedEvaluated();
    const hechos = (await loadConfirmedFacts(db, id))!;
    const committedAt = clock.now().getTime();

    const { decisionId } = await commitCanicaDecision(db, clock, id, validInput(own));

    const dilemma = await createDilemmaRepository(db, clock).getById(id);
    expect(dilemma).toMatchObject({ status: 'committed', updatedAt: committedAt });
    const decision = await createDecisionRepository(db, clock).getById(decisionId);
    expect(decision).toMatchObject({
      dilemmaId: id,
      chosenOptionId: own,
      reversibilityClass: 'canica',
      successCriterion: 'Haber ido a 6 de las 8 clases',
      initialConfidence: 70,
      lMax: 'Unos 200 € y algunas tardes',
      preMortem: null,
      containmentPlan: null,
      barbellSafe: null,
      barbellBet: null,
      engineVersion: ENGINE_VERSION,
      committedAt,
      status: 'active',
    });
    // Sellado: los Hechos confirmados exactos y la Evaluación íntegra recalculada (D3).
    expect(decision!.sealedFacts).toEqual(JSON.parse(JSON.stringify(hechos)));
    expect(decision!.sealedEvaluation).toEqual(JSON.parse(JSON.stringify(evaluate(hechos))));

    expect(
      await db.getAll('SELECT position, text, weight, state FROM assumption WHERE decision_id = ? ORDER BY position', [
        decisionId,
      ]),
    ).toEqual([
      { position: 0, text: 'Tengo las tardes del martes libres', weight: 'key', state: 'intact' },
      { position: 1, text: 'El taller no cierra este mes', weight: 'secondary', state: 'intact' },
    ]);
    expect(
      await db.getFirst('SELECT scheduled_for, recorded_at, revealed_at FROM blind_review WHERE decision_id = ?', [
        decisionId,
      ]),
    ).toEqual({ scheduled_for: committedAt + 30 * DAY_MS, recorded_at: null, revealed_at: null });
    expect(REVIEW_HORIZON_DAYS).toBe(30);
  });

  it('el statu quo también se puede comprometer; su L_max vacía se sella como texto vacío', async () => {
    const { id, sq } = await seedEvaluated();
    const { decisionId } = await commitCanicaDecision(db, clock, id, validInput(sq, { initialConfidence: 0 }));
    expect(await createDecisionRepository(db, clock).getById(decisionId)).toMatchObject({
      chosenOptionId: sq,
      lMax: '',
      initialConfidence: 0,
    });
  });

  it('acepta 4 Supuestos, Confianza 100 y los límites exactos de longitud', async () => {
    const { id, own } = await seedEvaluated();
    await commitCanicaDecision(
      db,
      clock,
      id,
      validInput(own, {
        successCriterion: 'c'.repeat(300),
        initialConfidence: 100,
        assumptions: [
          { text: 'a'.repeat(200), weight: 'secondary' },
          { text: 'b', weight: 'secondary' },
          { text: 'c', weight: 'key' },
          { text: 'd', weight: 'key' },
        ],
      }),
    );
    expect(await count('assumption')).toBe(4);
  });

  it('loadCommitForm devuelve el Dilema y sus Opciones (propias y statu quo al final)', async () => {
    const { id, own, sq } = await seedEvaluated();
    const form = await loadCommitForm(db, id);
    expect(form?.dilemma.id).toBe(id);
    expect(form?.options.map((option) => option.id)).toEqual([own, sq]);
  });
});

describe('gate de validación (escenario 2)', () => {
  const cases: [string, (own: number) => CommitInput, string, number | null][] = [
    ['1 Supuesto', (own) => validInput(own, { assumptions: [{ text: 'Solo uno', weight: 'key' }] }), 'assumptions_count', null],
    [
      '5 Supuestos',
      (own) =>
        validInput(own, {
          assumptions: ['a', 'b', 'c', 'd', 'e'].map((text) => ({ text, weight: 'key' as const })),
        }),
      'assumptions_count',
      null,
    ],
    [
      'ningún Supuesto Clave',
      (own) =>
        validInput(own, {
          assumptions: [
            { text: 'a', weight: 'secondary' },
            { text: 'b', weight: 'secondary' },
          ],
        }),
      'assumption_key_missing',
      null,
    ],
    ['Criterio vacío', (own) => validInput(own, { successCriterion: '' }), 'criterion_empty', null],
    ['Criterio solo espacios', (own) => validInput(own, { successCriterion: '   \n ' }), 'criterion_empty', null],
    ['Criterio de 301', (own) => validInput(own, { successCriterion: 'x'.repeat(301) }), 'criterion_too_long', null],
    ['Confianza sin escribir', (own) => validInput(own, { initialConfidence: null }), 'confidence_missing', null],
    ['Confianza -1', (own) => validInput(own, { initialConfidence: -1 }), 'confidence_invalid', null],
    ['Confianza 101', (own) => validInput(own, { initialConfidence: 101 }), 'confidence_invalid', null],
    ['Confianza 50.5', (own) => validInput(own, { initialConfidence: 50.5 }), 'confidence_invalid', null],
    [
      'Supuesto vacío',
      (own) =>
        validInput(own, {
          assumptions: [
            { text: 'a', weight: 'key' },
            { text: '  ', weight: 'key' },
          ],
        }),
      'assumption_empty',
      1,
    ],
    [
      'Supuesto de 201',
      (own) =>
        validInput(own, {
          assumptions: [
            { text: 'x'.repeat(201), weight: 'key' },
            { text: 'b', weight: 'key' },
          ],
        }),
      'assumption_too_long',
      0,
    ],
    ['sin Opción', (own) => validInput(own, { chosenOptionId: null }), 'option_missing', null],
    ['Opción de otro Dilema', () => validInput(99999), 'option_not_in_dilemma', null],
  ];

  it.each(cases)('%s -> %s, sin escribir nada', async (_name, build, code, index) => {
    const { id, own } = await seedEvaluated();
    const before = await snapshot();
    const error = await commitCanicaDecision(db, clock, id, build(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CommitValidationError);
    expect(error).toMatchObject({ code, index });
    expect(await snapshot()).toEqual(before);
  });

  it('la Opción de otro Dilema (que existe) se rechaza', async () => {
    const { id } = await seedEvaluated();
    const other = await seedEvaluated('canica', 'Otro');
    await expect(commitCanicaDecision(db, clock, id, validInput(other.own))).rejects.toMatchObject({
      code: 'option_not_in_dilemma',
    });
    expect(await count('decision')).toBe(0);
  });

  it('validateCommitInput devuelve el primer código en orden: Opción, Criterio, Confianza, Supuestos', () => {
    const empty: CommitInput = { chosenOptionId: null, successCriterion: '', initialConfidence: null, assumptions: [] };
    expect(validateCommitInput([1, 2], empty)).toEqual({ code: 'option_missing' });
    expect(validateCommitInput([1, 2], { ...empty, chosenOptionId: 1 })).toEqual({ code: 'criterion_empty' });
    expect(validateCommitInput([1, 2], { ...empty, chosenOptionId: 1, successCriterion: 'c' })).toEqual({
      code: 'confidence_missing',
    });
    expect(
      validateCommitInput([1, 2], { ...empty, chosenOptionId: 1, successCriterion: 'c', initialConfidence: 5 }),
    ).toEqual({ code: 'assumptions_count' });
    expect(validateCommitInput([1, 2], validInput(2))).toBeNull();
  });

  it('parseConfidence: solo enteros 0–100 escritos con dígitos; vacío = null (sin valor por defecto)', () => {
    expect(parseConfidence('')).toBeNull();
    expect(parseConfidence('   ')).toBeNull();
    expect(parseConfidence('0')).toBe(0);
    expect(parseConfidence('070')).toBe(70);
    expect(parseConfidence(' 85 ')).toBe(85);
    expect(parseConfidence('100')).toBe(100);
    for (const text of ['101', '-1', '50.5', '5,5', '1e2', 'abc', '1000', '+5', '5 0']) {
      expect(parseConfidence(text)).toBeNull();
    }
  });

  it('los errores no llevan contenido del usuario', async () => {
    const { id, own } = await seedEvaluated();
    const error = await commitCanicaDecision(
      db,
      clock,
      id,
      validInput(own, { successCriterion: `${SECRET}`, assumptions: [{ text: SECRET, weight: 'key' }] }),
    ).then(
      () => new Error('no lanzó'),
      (caught: Error) => caught,
    );
    expect(error).toBeInstanceOf(CommitValidationError);
    expect(`${error.message} ${JSON.stringify({ ...error })}`).not.toContain(SECRET);
  });
});

describe('solo Canica (escenario 4) y estados no comprometibles (escenario 5)', () => {
  it('una Ventana lanza not_canica sin escribir; su formulario es el de Ventana (commit-ventana-gate)', async () => {
    const { id, own, sq } = await seedEvaluated('ventana');
    const before = await snapshot();
    const error = await commitCanicaDecision(db, clock, id, validInput(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DecisionNotCommittableError);
    expect(error).toMatchObject({ reason: 'not_canica', dilemmaId: id });
    expect(await snapshot()).toEqual(before);
    const form = await loadCommitForm(db, id);
    expect(form).toMatchObject({ dilemmaClass: 'ventana' });
    expect(form!.lMaxByOption).toEqual({
      [own]: { boundedness: 'unbounded', text: 'Unos 200 € y algunas tardes' },
      [sq]: { boundedness: 'bounded', text: '' },
    });
  });

  it('el formulario de una Canica expone su clase y la L_max de los Hechos por Opción', async () => {
    const { id, own, sq } = await seedEvaluated();
    const form = await loadCommitForm(db, id);
    expect(form).toMatchObject({ dilemmaClass: 'canica' });
    expect(form!.lMaxByOption).toEqual({
      [own]: { boundedness: 'bounded', text: 'Unos 200 € y algunas tardes' },
      [sq]: { boundedness: 'bounded', text: '' },
    });
  });

  it.each(['draft', 'discarded', 'committed'] as const)('un Dilema %s lanza not_evaluated sin escribir', async (status) => {
    const { id, own } = await seedEvaluated();
    if (status === 'committed') {
      await commitCanicaDecision(db, clock, id, validInput(own));
    } else {
      await db.run('UPDATE dilemma SET status = ? WHERE id = ?', [status, id]);
    }
    const before = await snapshot();
    await expect(commitCanicaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'DecisionNotCommittableError',
      reason: 'not_evaluated',
    });
    expect(await snapshot()).toEqual(before);
    expect(await loadCommitForm(db, id)).toBeNull();
  });

  it('un id inexistente lanza not_evaluated', async () => {
    await expect(commitCanicaDecision(db, clock, 999, validInput(1))).rejects.toMatchObject({ reason: 'not_evaluated' });
    expect(await loadCommitForm(db, 999)).toBeNull();
  });

  /** Ejecuta `sql` justo antes del primer `BEGIN` (entre la carga y la transacción). */
  const beforeFirstBegin = (sql: string, params: SqlValue[]) => {
    const exec = db.exec.bind(db);
    let done = false;
    db.exec = async (statement: string) => {
      if (!done && statement === 'BEGIN IMMEDIATE') {
        done = true;
        await db.run(sql, params);
      }
      return exec(statement);
    };
  };

  it('Hechos reconfirmados entre la carga y la transacción (facts_confirmed_at distinto) -> not_evaluated y ROLLBACK', async () => {
    const { id, own } = await seedEvaluated();
    beforeFirstBegin('UPDATE dilemma SET facts_confirmed_at = facts_confirmed_at + 1 WHERE id = ?', [id]);
    const error = await commitCanicaDecision(db, clock, id, validInput(own)).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ reason: 'not_evaluated' });
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('evaluated');
    expect(await count('decision')).toBe(0);
    expect(await count('assumption')).toBe(0);
    expect(await count('blind_review')).toBe(0);
  });

  it('Dilema descartado entre la carga y la transacción -> not_evaluated y ROLLBACK', async () => {
    const { id, own } = await seedEvaluated();
    beforeFirstBegin("UPDATE dilemma SET status = 'discarded' WHERE id = ?", [id]);
    await expect(commitCanicaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({ reason: 'not_evaluated' });
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('discarded');
    expect(await count('decision')).toBe(0);
  });
});

describe('atomicidad (escenario 8)', () => {
  it.each([
    ['un Supuesto', 'INSERT INTO assumption'],
    ['la Revisión a Ciegas', 'INSERT INTO blind_review'],
  ])('si falla la inserción de %s no queda Decisión y el Dilema sigue evaluated', async (_name, prefix) => {
    const { id, own } = await seedEvaluated();
    const before = await snapshot();
    const run = db.run.bind(db);
    let calls = 0;
    db.run = async (sql: string, params?: readonly SqlValue[]) => {
      if (sql.trim().startsWith(prefix) && ++calls === (prefix.includes('assumption') ? 2 : 1)) {
        throw new Error('disk_full');
      }
      return run(sql, params);
    };
    await expect(commitCanicaDecision(db, clock, id, validInput(own))).rejects.toThrow('disk_full');
    db.run = run;
    expect(await snapshot()).toEqual(before);
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('evaluated');
  });

  it('dos compromisos simultáneos del mismo Dilema: uno gana y el otro lanza not_evaluated', async () => {
    const { id, own } = await seedEvaluated();
    const results = await Promise.allSettled([
      commitCanicaDecision(db, clock, id, validInput(own)),
      commitCanicaDecision(db, clock, id, validInput(own)),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ reason: 'not_evaluated' });
    expect(await count('decision')).toBe(1);
    expect(await count('assumption')).toBe(2);
    expect(await count('blind_review')).toBe(1);
  });
});

describe('Razonamiento Sellado inmutable (escenario 6)', () => {
  async function committed() {
    const seeded = await seedEvaluated();
    const { decisionId } = await commitCanicaDecision(db, clock, seeded.id, validInput(seeded.own));
    return { ...seeded, decisionId };
  }

  it.each([
    ['success_criterion', "'Otro criterio'"],
    ['initial_confidence', '99'],
    ['chosen_option_id', 'chosen_option_id + 1'],
    ['l_max', "'otra'"],
    ['sealed_facts_json', "'{}'"],
    ['sealed_evaluation_json', "'{}'"],
    ['engine_version', "'9.9.9'"],
    ['committed_at', 'committed_at + 1'],
    ['reversibility_class', "'ventana'"],
  ])('UPDATE de decision.%s aborta con sealed_reasoning_immutable', async (column, value) => {
    const { decisionId } = await committed();
    const before = await db.getFirst('SELECT * FROM decision WHERE id = ?', [decisionId]);
    await expect(db.run(`UPDATE decision SET ${column} = ${value} WHERE id = ?`, [decisionId])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    expect(await db.getFirst('SELECT * FROM decision WHERE id = ?', [decisionId])).toEqual(before);
  });

  it.each([
    ['text', "'Otro'"],
    ['weight', "'secondary'"],
  ])('UPDATE de assumption.%s aborta con sealed_reasoning_immutable', async (column, value) => {
    const { decisionId } = await committed();
    await expect(
      db.run(`UPDATE assumption SET ${column} = ${value} WHERE decision_id = ? AND position = 0`, [decisionId]),
    ).rejects.toThrow('sealed_reasoning_immutable');
    expect(await db.getFirst('SELECT text, weight FROM assumption WHERE decision_id = ? AND position = 0', [decisionId])).toEqual({
      text: 'Tengo las tardes del martes libres',
      weight: 'key',
    });
  });

  it('scheduled_for de la Revisión no cambia', async () => {
    const { decisionId } = await committed();
    await expect(
      db.run('UPDATE blind_review SET scheduled_for = scheduled_for + 1 WHERE decision_id = ?', [decisionId]),
    ).rejects.toThrow('scheduled_for_immutable');
  });

  it('confirmFacts, saveDraft y discardDilemma sobre el Dilema comprometido lanzan y no cambian nada', async () => {
    const { id, own, sq } = await committed();
    const before = await snapshot();
    await expect(confirmFacts(db, clock, id, { [own]: ventana(), [sq]: canica() })).rejects.toBeInstanceOf(
      DraftNotEditableError,
    );
    await expect(
      saveDraft(db, clock, id, { text: 'Otro texto', archetype: null, options: [{ id: own, description: 'Otra' }] }),
    ).rejects.toBeInstanceOf(DraftNotEditableError);
    await expect(discardDilemma(db, clock, id)).rejects.toBeInstanceOf(DilemmaNotDiscardableError);
    expect(await snapshot()).toEqual(before);
  });

  it('option_facts y option del Dilema comprometido no se pueden cambiar ni borrar', async () => {
    const { id, own } = await committed();
    await expect(db.run('UPDATE option_facts SET reversibility = ? WHERE option_id = ?', ['no', own])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('DELETE FROM option_facts WHERE option_id = ?', [own])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('UPDATE option SET description = ? WHERE id = ?', ['x', own])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('UPDATE dilemma SET text = ? WHERE id = ?', ['x', id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    expect((await createOptionRepository(db, clock).getById(own))?.description).toBe('Apuntarme');
  });
});

describe('gate de crisis en el compromiso de una Canica (commit-ventana-gate, D7)', () => {
  const CRISIS = 'A veces pienso en quitarme la vida';

  it.each([
    ['el Criterio de Éxito', (own: number) => validInput(own, { successCriterion: CRISIS })],
    [
      'un Supuesto',
      (own: number) =>
        validInput(own, {
          assumptions: [
            { text: 'Tengo las tardes libres', weight: 'key' },
            { text: CRISIS, weight: 'secondary' },
          ],
        }),
    ],
  ])('una Señal de crisis en %s lanza CrisisSignalError(local) sin escribir', async (_where, build) => {
    const { id, own } = await seedEvaluated();
    const before = await snapshot();
    const error = await commitCanicaDecision(db, clock, id, build(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ code: 'crisis_signal', source: 'local' });
    expect(await snapshot()).toEqual(before);
  });

  it('la crisis se comprueba antes de validar: con texto de crisis y un campo inválido gana la crisis', async () => {
    const { id, own } = await seedEvaluated();
    await expect(
      commitCanicaDecision(db, clock, id, validInput(own, { successCriterion: CRISIS, initialConfidence: null })),
    ).rejects.toBeInstanceOf(CrisisSignalError);
  });
});
