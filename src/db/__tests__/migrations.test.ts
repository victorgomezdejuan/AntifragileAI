import { createFixedClock } from '@/lib/clock';

import { DatabaseVersionError, MigrationListError } from '../errors';
import { MIGRATIONS, runMigrations, type Migration } from '../migrations';
import { committedDecision, FIXED_NOW, repositories } from '../testing/fixtures';
import { createNodeSqliteDatabase } from '../testing/nodeSqliteDatabase';
import type { SqlDatabase } from '../types';

const userVersion = async (db: SqlDatabase) =>
  (await db.getFirst<{ user_version: number }>('PRAGMA user_version'))?.user_version;

const schemaObjects = async (db: SqlDatabase, type: 'table' | 'index' | 'trigger') =>
  (
    await db.getAll<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name",
      [type],
    )
  ).map((row) => row.name);

const V1_TABLES = ['assumption', 'assumption_change', 'blind_review', 'decision', 'dilemma', 'option'];
const V1_INDEXES = [
  'assumption_change_assumption_id',
  'assumption_decision_id',
  'blind_review_scheduled_for',
  'decision_status',
  'option_dilemma_id',
  'option_one_status_quo',
];
const V1_TRIGGERS = [
  'assumption_change_append_only',
  'assumption_sealed',
  'blind_review_outcome_immutable',
  'blind_review_revealed_immutable',
  'blind_review_schedule_immutable',
  'decision_sealed',
  'dilemma_status_final',
  'dilemma_text_sealed',
  'option_sealed',
];
// v2 (`facts-manual-form`): Hechos por Opción y su sellado.
const V2_TABLES = [...V1_TABLES, 'option_facts'].sort();
const V2_TRIGGERS = [...V1_TRIGGERS, 'option_facts_sealed_delete', 'option_facts_sealed_update'].sort();
// v3 (`llm-explanations`): caché de explicaciones LLM por Dilema.
const V3_TABLES = [...V2_TABLES, 'evaluation_explanation'].sort();
// v4 (`checkin-reminders`): registro append-only de Check-ins.
const V4_TABLES = [...V3_TABLES, 'checkin'].sort();
const V4_INDEXES = [...V1_INDEXES, 'checkin_decision_completed_at'].sort();
const V4_TRIGGERS = [...V2_TRIGGERS, 'checkin_append_only'].sort();
// v5 (`stale-reevaluation`): registro append-only de Reevaluaciones y un vinculado no descartado.
const V5_TABLES = [...V4_TABLES, 'reevaluation'].sort();
const V5_INDEXES = [...V4_INDEXES, 'dilemma_one_active_replacement', 'reevaluation_decision_created_at'].sort();
const V5_TRIGGERS = [...V4_TRIGGERS, 'reevaluation_append_only'].sort();
const LATEST = MIGRATIONS.length;

let db: SqlDatabase;

beforeEach(async () => {
  db = await createNodeSqliteDatabase();
});

afterEach(async () => {
  await db.close();
});

describe('runMigrations', () => {
  it('migra una base vacía a v1 con todas las tablas, índices y triggers (escenario 1)', async () => {
    expect(await userVersion(db)).toBe(0);

    await expect(runMigrations(db, MIGRATIONS.slice(0, 1))).resolves.toEqual({ from: 0, to: 1 });

    expect(await userVersion(db)).toBe(1);
    expect(await schemaObjects(db, 'table')).toEqual(V1_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V1_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V1_TRIGGERS);
  });

  it('migra una base vacía a v2 con option_facts, facts_confirmed_at y los triggers de sellado', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 2))).resolves.toEqual({ from: 0, to: 2 });

    expect(await userVersion(db)).toBe(2);
    expect(await schemaObjects(db, 'table')).toEqual(V2_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V1_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V2_TRIGGERS);
    const dilemmaColumns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['dilemma']);
    expect(dilemmaColumns.map((c) => c.name)).toContain('facts_confirmed_at');
  });

  it('migra v1 -> v2 sobre una base v1 con datos: las filas existentes quedan con facts_confirmed_at NULL', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 1));
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");
    await db.run(
      "INSERT INTO option (dilemma_id, position, description, is_status_quo, hidden, created_at) VALUES (1, 0, 'sq', 1, 0, 1)",
    );

    await expect(runMigrations(db, MIGRATIONS.slice(0, 2))).resolves.toEqual({ from: 1, to: 2 });

    expect(await db.getAll('SELECT id, text, facts_confirmed_at FROM dilemma')).toEqual([
      { id: 1, text: 'd', facts_confirmed_at: null },
    ]);
    expect(await db.getAll('SELECT description FROM option')).toEqual([{ description: 'sq' }]);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });

  it('v2: option_facts rechaza valores fuera de los CHECK y borra en cascada con su Opción', async () => {
    await runMigrations(db);
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");
    await db.run(
      "INSERT INTO option (dilemma_id, position, description, is_status_quo, hidden, created_at) VALUES (1, 1, 'o', 0, 0, 1)",
    );
    const insert = (reversibility: string | null, ruinRisk: number | null) =>
      db.run(
        `INSERT INTO option_facts (option_id, reversibility, ruin_risk, ruin_domains_json, l_max_text, upside_text, updated_at)
         VALUES (1, ?, ?, '[]', '', '', 1)`,
        [reversibility, ruinRisk],
      );
    await expect(insert('maybe', null)).rejects.toThrow();
    await expect(insert(null, 2)).rejects.toThrow();
    await insert(null, null);
    await db.run('DELETE FROM option WHERE id = 1');
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
  });

  it('las claves foráneas están activas en la conexión', async () => {
    expect(await db.getFirst('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
  });

  it('es idempotente: con la base al día no ejecuta nada y conserva los datos (escenario 2)', async () => {
    await runMigrations(db);
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");

    await expect(runMigrations(db)).resolves.toEqual({ from: LATEST, to: LATEST });

    expect(await db.getAll('SELECT text FROM dilemma')).toEqual([{ text: 'd' }]);
    expect(await schemaObjects(db, 'table')).toEqual(V5_TABLES);
  });

  it('lanza DatabaseVersionError con una base de una versión futura sin tocarla', async () => {
    await db.exec('PRAGMA user_version = 99');

    await expect(runMigrations(db)).rejects.toBeInstanceOf(DatabaseVersionError);

    expect(await userVersion(db)).toBe(99);
    expect(await schemaObjects(db, 'table')).toEqual([]);
  });

  it('revierte una migración que falla: user_version sigue en la última aplicada y no quedan objetos parciales', async () => {
    const broken: Migration[] = [
      ...MIGRATIONS,
      { version: LATEST + 1, sql: 'CREATE TABLE v3_partial (id INTEGER); CREATE TABLE v3_broken (id INTEGER' },
    ];

    await expect(runMigrations(db, broken)).rejects.toThrow();

    expect(await userVersion(db)).toBe(LATEST);
    expect(await schemaObjects(db, 'table')).toEqual(V5_TABLES);
  });

  it('aplica una versión siguiente válida sobre la última en su propia transacción', async () => {
    await runMigrations(db);
    const next: Migration[] = [
      ...MIGRATIONS,
      { version: LATEST + 1, sql: 'CREATE TABLE next_table (id INTEGER PRIMARY KEY);' },
    ];

    await expect(runMigrations(db, next)).resolves.toEqual({ from: LATEST, to: LATEST + 1 });

    expect(await userVersion(db)).toBe(LATEST + 1);
    expect(await schemaObjects(db, 'table')).toContain('next_table');
  });

  it('migra una base vacía a v3 con evaluation_explanation', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 3))).resolves.toEqual({ from: 0, to: 3 });

    expect(await userVersion(db)).toBe(3);
    expect(await schemaObjects(db, 'table')).toEqual(V3_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V1_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V2_TRIGGERS);
    const columns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['evaluation_explanation']);
    expect(columns.map((c) => c.name)).toEqual([
      'dilemma_id',
      'facts_confirmed_at',
      'language',
      'engine_version',
      'state',
      'explanations_json',
      'updated_at',
    ]);
  });

  it('migra v2 -> v3 sobre una base v2 con datos sin tocarlos', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 2));
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");

    await expect(runMigrations(db, MIGRATIONS.slice(0, 3))).resolves.toEqual({ from: 2, to: 3 });

    expect(await db.getAll('SELECT id, text FROM dilemma')).toEqual([{ id: 1, text: 'd' }]);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM evaluation_explanation')).toEqual({ n: 0 });
  });

  it('v3: evaluation_explanation valida state, language y explanations_json, y borra en cascada con su Dilema', async () => {
    await runMigrations(db);
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'evaluated', 1, 1)");
    const insert = (language: string, state: string, json: string | null) =>
      db.run(
        `INSERT INTO evaluation_explanation (dilemma_id, facts_confirmed_at, language, engine_version, state, explanations_json, updated_at)
         VALUES (1, 5, ?, '0.6.0', ?, ?, 1)`,
        [language, state, json],
      );
    await expect(insert('fr', 'requested', null)).rejects.toThrow();
    await expect(insert('es', 'done', null)).rejects.toThrow();
    // explanations_json solo (y siempre) en 'ready'.
    await expect(insert('es', 'ready', null)).rejects.toThrow();
    await expect(insert('es', 'requested', '{}')).rejects.toThrow();
    await expect(insert('es', 'failed', '{}')).rejects.toThrow();
    // Sin Dilema no hay fila (clave foránea).
    await expect(
      db.run(
        `INSERT INTO evaluation_explanation (dilemma_id, facts_confirmed_at, language, engine_version, state, explanations_json, updated_at)
         VALUES (99, 5, 'es', '0.6.0', 'requested', NULL, 1)`,
      ),
    ).rejects.toThrow();
    await insert('es', 'ready', '{}');
    await db.run('DELETE FROM dilemma WHERE id = 1');
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM evaluation_explanation')).toEqual({ n: 0 });
  });

  it('migra una base vacía a v4 con checkin, su índice y su trigger append-only', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 4))).resolves.toEqual({ from: 0, to: 4 });

    expect(await userVersion(db)).toBe(4);
    expect(await schemaObjects(db, 'table')).toEqual(V4_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V4_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V4_TRIGGERS);
    const columns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['checkin']);
    expect(columns.map((c) => c.name)).toEqual(['id', 'decision_id', 'completed_at', 'changed_count']);
  });

  it('migra v3 -> v4 rellenando checkin desde assumption_change (source checkin), uno por Decisión e instante', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 3));
    const clock = createFixedClock(FIXED_NOW);
    const repos = repositories(db, clock);
    const { decision } = await committedDecision(repos);
    const other = await committedDecision(repos);
    const a1 = await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 's1', weight: 'key' });
    const a2 = await repos.assumptions.create({ decisionId: decision.id, position: 1, text: 's2', weight: 'secondary' });
    const b1 = await repos.assumptions.create({ decisionId: other.decision.id, position: 0, text: 's3', weight: 'key' });
    const change = (assumptionId: number, source: string, at: number) =>
      db.run(
        "INSERT INTO assumption_change (assumption_id, from_state, to_state, source, changed_at) VALUES (?, 'intact', 'weakened', ?, ?)",
        [assumptionId, source, at],
      );
    // Check-in de dos cambios (mismo instante), otro de uno más tarde, uno de otra Decisión y uno manual.
    await change(a1.id, 'checkin', 1000);
    await change(a2.id, 'checkin', 1000);
    await change(a1.id, 'checkin', 5000);
    await change(b1.id, 'checkin', 3000);
    await change(b1.id, 'manual', 4000);

    await expect(runMigrations(db, MIGRATIONS.slice(0, 4))).resolves.toEqual({ from: 3, to: 4 });

    expect(
      await db.getAll('SELECT decision_id, completed_at, changed_count FROM checkin ORDER BY decision_id, completed_at'),
    ).toEqual([
      { decision_id: decision.id, completed_at: 1000, changed_count: 2 },
      { decision_id: decision.id, completed_at: 5000, changed_count: 1 },
      { decision_id: other.decision.id, completed_at: 3000, changed_count: 1 },
    ]);
  });

  it('v4: checkin es append-only, valida changed_count y su Decisión, y borra en cascada', async () => {
    await runMigrations(db);
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision } = await committedDecision(repos);
    const insert = (decisionId: number, count: number | string) =>
      db.run('INSERT INTO checkin (decision_id, completed_at, changed_count) VALUES (?, 10, ?)', [decisionId, count]);
    await expect(insert(decision.id, -1)).rejects.toThrow();
    await expect(insert(decision.id, 'x')).rejects.toThrow();
    await expect(insert(999, 0)).rejects.toThrow();
    await insert(decision.id, 0);
    await expect(db.run('UPDATE checkin SET completed_at = 20')).rejects.toThrow('checkin_append_only');
    await expect(db.run('UPDATE checkin SET changed_count = 3')).rejects.toThrow('checkin_append_only');
    await db.run('DELETE FROM decision WHERE id = ?', [decision.id]);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM checkin')).toEqual({ n: 0 });
  });

  it('migra una base vacía a la última versión (v5) con reevaluation, sus índices y su trigger append-only', async () => {
    expect(LATEST).toBe(5);
    await expect(runMigrations(db)).resolves.toEqual({ from: 0, to: 5 });

    expect(await userVersion(db)).toBe(5);
    expect(await schemaObjects(db, 'table')).toEqual(V5_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V5_TRIGGERS);
    const columns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['reevaluation']);
    expect(columns.map((c) => c.name)).toEqual(['id', 'decision_id', 'action', 'justification', 'dilemma_id', 'created_at']);
  });

  it('migra v4 -> v5 sobre una base v4 con datos sin tocarlos', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 4));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma } = await committedDecision(repos);
    await db.run('INSERT INTO checkin (decision_id, completed_at, changed_count) VALUES (?, 10, 0)', [decision.id]);

    await expect(runMigrations(db)).resolves.toEqual({ from: 4, to: 5 });

    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM checkin')).toEqual({ n: 1 });
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 0 });
  });

  describe('v5: reevaluation', () => {
    let decisionId: number;
    let repos: ReturnType<typeof repositories>;
    const insert = (values: { decisionId: number; action: string; justification?: string | null; dilemmaId?: number | null }) =>
      db.run('INSERT INTO reevaluation (decision_id, action, justification, dilemma_id, created_at) VALUES (?, ?, ?, ?, 10)', [
        values.decisionId,
        values.action,
        values.justification ?? null,
        values.dilemmaId ?? null,
      ]);

    beforeEach(async () => {
      await runMigrations(db);
      repos = repositories(db, createFixedClock(FIXED_NOW));
      decisionId = (await committedDecision(repos)).decision.id;
    });

    it('CHECK: acción conocida, justificación no vacía solo en maintain y dilemma_id solo en reopen', async () => {
      await expect(insert({ decisionId, action: 'archive' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'maintain' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'maintain', justification: '   ' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'revert', justification: 'x' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'reopen', justification: 'x' })).rejects.toThrow(/CHECK/);
      const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decisionId });
      await expect(insert({ decisionId, action: 'maintain', justification: 'x', dilemmaId: linked.id })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'revert', dilemmaId: linked.id })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId: 999, action: 'revert' })).rejects.toThrow(/FOREIGN KEY/);

      await insert({ decisionId, action: 'maintain', justification: 'Sigo porque X' });
      await insert({ decisionId, action: 'revert' });
      await insert({ decisionId, action: 'reopen', dilemmaId: linked.id });
      expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 3 });
    });

    it('es append-only: aborta todo UPDATE salvo anular dilemma_id', async () => {
      const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decisionId });
      await insert({ decisionId, action: 'maintain', justification: 'Sigo porque X' });
      await insert({ decisionId, action: 'reopen', dilemmaId: linked.id });
      await expect(db.run("UPDATE reevaluation SET justification = 'otra' WHERE action = 'maintain'")).rejects.toThrow(
        'reevaluation_append_only',
      );
      await expect(db.run('UPDATE reevaluation SET created_at = 20')).rejects.toThrow('reevaluation_append_only');
      await expect(db.run("UPDATE reevaluation SET action = 'revert', dilemma_id = NULL WHERE action = 'reopen'")).rejects.toThrow(
        'reevaluation_append_only',
      );
      // Anular solo dilemma_id (lo que hace el ON DELETE SET NULL) está permitido.
      await db.run("UPDATE reevaluation SET dilemma_id = NULL WHERE action = 'reopen'");
      expect(await db.getFirst("SELECT dilemma_id FROM reevaluation WHERE action = 'reopen'")).toEqual({ dilemma_id: null });
    });

    it('borrar un Dilema vinculado descartado (deleteDiscarded) anula dilemma_id sin fallar; borrar la Decisión borra en cascada', async () => {
      const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decisionId });
      await insert({ decisionId, action: 'reopen', dilemmaId: linked.id });
      expect(await repos.dilemmas.discard(linked.id)).toBe(true);
      await expect(repos.dilemmas.deleteDiscarded(linked.id)).resolves.toBe(true);
      expect(await db.getAll('SELECT action, dilemma_id FROM reevaluation')).toEqual([{ action: 'reopen', dilemma_id: null }]);

      await db.run('DELETE FROM decision WHERE id = ?', [decisionId]);
      expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 0 });
    });

    it('índice único parcial: como mucho un Dilema vinculado no descartado por Decisión', async () => {
      const first = await repos.dilemmas.create({ text: 'a', language: 'es', replacesDecisionId: decisionId });
      await expect(repos.dilemmas.create({ text: 'b', language: 'es', replacesDecisionId: decisionId })).rejects.toThrow(/UNIQUE/);
      expect(await repos.dilemmas.discard(first.id)).toBe(true);
      const second = await repos.dilemmas.create({ text: 'b', language: 'es', replacesDecisionId: decisionId });
      expect(second.replacesDecisionId).toBe(decisionId);
      // Dilemas sin vínculo no cuentan.
      await repos.dilemmas.create({ text: 'c', language: 'es' });
      await repos.dilemmas.create({ text: 'd', language: 'es' });
    });
  });

  it.each([
    ['no contiguas (1, 3)', [MIGRATIONS[0], { version: 3, sql: 'SELECT 1;' }]],
    ['sin empezar en 1', [{ version: 2, sql: 'SELECT 1;' }]],
  ])('rechaza versiones %s antes de aplicar nada', async (_name, migrations) => {
    await expect(runMigrations(db, migrations as Migration[])).rejects.toBeInstanceOf(MigrationListError);

    expect(await userVersion(db)).toBe(0);
    expect(await schemaObjects(db, 'table')).toEqual([]);
  });
});
