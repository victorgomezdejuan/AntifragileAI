import { createFixedClock } from '@/lib/clock';

import { DatabaseVersionError, MigrationListError } from '../errors';
import { MIGRATIONS, runMigrations, type Migration } from '../migrations';
import { createOptionFactsRepository } from '../optionFactsRepository';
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
// v2 (`facts-manual-form`): Facts per Option and their sealing.
const V2_TABLES = [...V1_TABLES, 'option_facts'].sort();
const V2_TRIGGERS = [...V1_TRIGGERS, 'option_facts_sealed_delete', 'option_facts_sealed_update'].sort();
// v3 (`llm-explanations`): cache of LLM explanations per Dilemma.
const V3_TABLES = [...V2_TABLES, 'evaluation_explanation'].sort();
// v4 (`checkin-reminders`): append-only log of Check-ins.
const V4_TABLES = [...V3_TABLES, 'checkin'].sort();
const V4_INDEXES = [...V1_INDEXES, 'checkin_decision_completed_at'].sort();
const V4_TRIGGERS = [...V2_TRIGGERS, 'checkin_append_only'].sort();
// v5 (`stale-reevaluation`): append-only log of Reevaluations and one non-discarded linked Dilemma.
const V5_TABLES = [...V4_TABLES, 'reevaluation'].sort();
const V5_INDEXES = [...V4_INDEXES, 'dilemma_one_active_replacement', 'reevaluation_decision_created_at'].sort();
const V5_TRIGGERS = [...V4_TRIGGERS, 'reevaluation_append_only'].sort();
// v6 (`persist-llm-crisis-flag`): LLM crisis flag per Dilemma content (no index or trigger).
const V6_TABLES = [...V5_TABLES, 'llm_crisis_flag'].sort();
// v10 (`canica-experiment-framing`): Experiment shape and immutability triggers on `decision`.
const V10_TRIGGERS = [...V5_TRIGGERS, 'decision_experiment_sealed', 'decision_experiment_shape'].sort();
const V11_TRIGGERS = [
  ...V10_TRIGGERS,
  'blind_review_exposure_immutable',
  'blind_review_exposure_shape_insert',
  'blind_review_exposure_shape_update',
].sort();
// v12 (`review-process-reflection`): Process Reflection table and its two triggers.
const V12_TABLES = [...V6_TABLES, 'process_reflection'].sort();
const V12_TRIGGERS = [...V11_TRIGGERS, 'process_reflection_after_reveal', 'process_reflection_immutable'].sort();
const LATEST = MIGRATIONS.length;

let db: SqlDatabase;

beforeEach(async () => {
  db = await createNodeSqliteDatabase();
});

afterEach(async () => {
  await db.close();
});

describe('runMigrations', () => {
  it('migrates an empty database to v1 with all tables, indexes and triggers (scenario 1)', async () => {
    expect(await userVersion(db)).toBe(0);

    await expect(runMigrations(db, MIGRATIONS.slice(0, 1))).resolves.toEqual({ from: 0, to: 1 });

    expect(await userVersion(db)).toBe(1);
    expect(await schemaObjects(db, 'table')).toEqual(V1_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V1_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V1_TRIGGERS);
  });

  it('migrates an empty database to v2 with option_facts, facts_confirmed_at and the sealing triggers', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 2))).resolves.toEqual({ from: 0, to: 2 });

    expect(await userVersion(db)).toBe(2);
    expect(await schemaObjects(db, 'table')).toEqual(V2_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V1_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V2_TRIGGERS);
    const dilemmaColumns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['dilemma']);
    expect(dilemmaColumns.map((c) => c.name)).toContain('facts_confirmed_at');
  });

  it('migrates v1 -> v2 on a v1 database with data: existing rows end up with facts_confirmed_at NULL', async () => {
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

  it('v2: option_facts rejects values outside the CHECKs and cascade-deletes with its Option', async () => {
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

  it('foreign keys are enabled on the connection', async () => {
    expect(await db.getFirst('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
  });

  it('is idempotent: with an up-to-date database it runs nothing and keeps the data (scenario 2)', async () => {
    await runMigrations(db);
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");

    await expect(runMigrations(db)).resolves.toEqual({ from: LATEST, to: LATEST });

    expect(await db.getAll('SELECT text FROM dilemma')).toEqual([{ text: 'd' }]);
    expect(await schemaObjects(db, 'table')).toEqual(V12_TABLES);
  });

  it('throws DatabaseVersionError on a database from a future version without touching it', async () => {
    await db.exec('PRAGMA user_version = 99');

    await expect(runMigrations(db)).rejects.toBeInstanceOf(DatabaseVersionError);

    expect(await userVersion(db)).toBe(99);
    expect(await schemaObjects(db, 'table')).toEqual([]);
  });

  it('rolls back a failing migration: user_version stays at the last applied one and no partial objects remain', async () => {
    const broken: Migration[] = [
      ...MIGRATIONS,
      { version: LATEST + 1, sql: 'CREATE TABLE v3_partial (id INTEGER); CREATE TABLE v3_broken (id INTEGER' },
    ];

    await expect(runMigrations(db, broken)).rejects.toThrow();

    expect(await userVersion(db)).toBe(LATEST);
    expect(await schemaObjects(db, 'table')).toEqual(V12_TABLES);
  });

  it('applies a valid next version on top of the latest one in its own transaction', async () => {
    await runMigrations(db);
    const next: Migration[] = [
      ...MIGRATIONS,
      { version: LATEST + 1, sql: 'CREATE TABLE next_table (id INTEGER PRIMARY KEY);' },
    ];

    await expect(runMigrations(db, next)).resolves.toEqual({ from: LATEST, to: LATEST + 1 });

    expect(await userVersion(db)).toBe(LATEST + 1);
    expect(await schemaObjects(db, 'table')).toContain('next_table');
  });

  it('migrates an empty database to v3 with evaluation_explanation', async () => {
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

  it('migrates v2 -> v3 on a v2 database with data without touching it', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 2));
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");

    await expect(runMigrations(db, MIGRATIONS.slice(0, 3))).resolves.toEqual({ from: 2, to: 3 });

    expect(await db.getAll('SELECT id, text FROM dilemma')).toEqual([{ id: 1, text: 'd' }]);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM evaluation_explanation')).toEqual({ n: 0 });
  });

  it('v3: evaluation_explanation validates state, language and explanations_json, and cascade-deletes with its Dilemma', async () => {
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
    // explanations_json only (and always) in 'ready'.
    await expect(insert('es', 'ready', null)).rejects.toThrow();
    await expect(insert('es', 'requested', '{}')).rejects.toThrow();
    await expect(insert('es', 'failed', '{}')).rejects.toThrow();
    // No Dilemma, no row (foreign key).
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

  it('migrates an empty database to v4 with checkin, its index and its append-only trigger', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 4))).resolves.toEqual({ from: 0, to: 4 });

    expect(await userVersion(db)).toBe(4);
    expect(await schemaObjects(db, 'table')).toEqual(V4_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V4_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V4_TRIGGERS);
    const columns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['checkin']);
    expect(columns.map((c) => c.name)).toEqual(['id', 'decision_id', 'completed_at', 'changed_count']);
  });

  it('migrates v3 -> v4 backfilling checkin from assumption_change (source checkin), one per Decision and instant', async () => {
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
    // A Check-in with two changes (same instant), another with one later, one from another Decision and a manual one.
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

  it('v4: checkin is append-only, validates changed_count and its Decision, and cascade-deletes', async () => {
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

  it('migrates an empty database to v5 with reevaluation, its indexes and its append-only trigger', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 5))).resolves.toEqual({ from: 0, to: 5 });

    expect(await userVersion(db)).toBe(5);
    expect(await schemaObjects(db, 'table')).toEqual(V5_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V5_TRIGGERS);
    const columns = await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?)', ['reevaluation']);
    expect(columns.map((c) => c.name)).toEqual(['id', 'decision_id', 'action', 'justification', 'dilemma_id', 'created_at']);
  });

  it('migrates v4 -> v5 on a v4 database with data without touching it', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 4));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma } = await committedDecision(repos);
    await db.run('INSERT INTO checkin (decision_id, completed_at, changed_count) VALUES (?, 10, 0)', [decision.id]);

    await expect(runMigrations(db, MIGRATIONS.slice(0, 5))).resolves.toEqual({ from: 4, to: 5 });

    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM checkin')).toEqual({ n: 1 });
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 0 });
  });

  it('migrates an empty database to v6 with llm_crisis_flag and no new index or trigger', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 6))).resolves.toEqual({ from: 0, to: 6 });

    expect(await userVersion(db)).toBe(6);
    expect(await schemaObjects(db, 'table')).toEqual(V6_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V5_TRIGGERS);
    const columns = await db.getAll<{ name: string; pk: number; notnull: number }>(
      'SELECT name, pk, "notnull" FROM pragma_table_info(?)',
      ['llm_crisis_flag'],
    );
    expect(columns).toEqual([
      { name: 'dilemma_id', pk: 1, notnull: 1 },
      { name: 'fingerprint', pk: 2, notnull: 1 },
    ]);
  });

  it('migrates v5 -> v6 on a v5 database with data without touching it', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 5));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma } = await committedDecision(repos);
    const draft = await repos.dilemmas.create({ text: 'v5 draft', language: 'es' });
    await db.run("INSERT INTO reevaluation (decision_id, action, justification, created_at) VALUES (?, 'maintain', 'x', 10)", [
      decision.id,
    ]);
    const before = await db.getAll('SELECT * FROM dilemma ORDER BY id');

    await expect(runMigrations(db, MIGRATIONS.slice(0, 6))).resolves.toEqual({ from: 5, to: 6 });

    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    expect(await repos.dilemmas.getById(draft.id)).toEqual(draft);
    expect(await db.getAll('SELECT * FROM dilemma ORDER BY id')).toEqual(before);
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 1 });
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM llm_crisis_flag')).toEqual({ n: 0 });
  });

  it('migrates an empty database to v7 with option_facts.upside_magnitude and no new table, index or trigger', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 7))).resolves.toEqual({ from: 0, to: 7 });

    expect(await userVersion(db)).toBe(7);
    expect(await schemaObjects(db, 'table')).toEqual(V6_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V5_TRIGGERS);
    const columns = await db.getAll<{ name: string; notnull: number; dflt_value: unknown }>(
      'SELECT name, "notnull", dflt_value FROM pragma_table_info(?) WHERE name = ?',
      ['option_facts', 'upside_magnitude'],
    );
    expect(columns).toEqual([{ name: 'upside_magnitude', notnull: 0, dflt_value: null }]);
  });

  it('v7: upside_magnitude accepts much_larger, not_much_larger and NULL, and rejects any other value', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 7));
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");
    for (const position of [1, 2, 3, 4]) {
      await db.run(
        `INSERT INTO option (dilemma_id, position, description, is_status_quo, hidden, created_at)
         VALUES (1, ?, 'o', 0, 0, 1)`,
        [position],
      );
    }
    const insert = (optionId: number, magnitude: string | null) =>
      db.run(
        `INSERT INTO option_facts (option_id, ruin_domains_json, l_max_text, upside_text, upside_magnitude, updated_at)
         VALUES (?, '[]', '', '', ?, 1)`,
        [optionId, magnitude],
      );
    await expect(insert(1, 'huge')).rejects.toThrow();
    await expect(insert(1, 'low')).rejects.toThrow();
    await insert(1, 'much_larger');
    await insert(2, 'not_much_larger');
    await insert(3, null);
    expect(await db.getAll('SELECT option_id, upside_magnitude FROM option_facts ORDER BY option_id')).toEqual([
      { option_id: 1, upside_magnitude: 'much_larger' },
      { option_id: 2, upside_magnitude: 'not_much_larger' },
      { option_id: 3, upside_magnitude: null },
    ]);
  });

  it('migrates v6 -> v7 on a v6 database with data: rows kept, upside_magnitude NULL, committed Facts still immutable', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 6));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma, change } = await committedDecision(repos);
    const evaluated = await repos.dilemmas.create({ text: 'v6 evaluated', language: 'es', status: 'evaluated' });
    const evaluatedOption = await repos.options.create({
      dilemmaId: evaluated.id,
      position: 0,
      description: 'Probar',
      isStatusQuo: false,
    });
    const insertV6Facts = (optionId: number) =>
      db.run(
        `INSERT INTO option_facts (option_id, reversibility, reversal_cost, ruin_risk, ruin_domains_json, l_max_text,
           l_max_boundedness, l_max_magnitude, upside_text, upside_shape, updated_at)
         VALUES (?, 'yes', 'low', 0, '[]', 'Perder dos tardes', 'bounded', 'low', 'Un cliente', 'bounded', 5)`,
        [optionId],
      );
    await insertV6Facts(change.id);
    await insertV6Facts(evaluatedOption.id);
    const before = await db.getAll('SELECT * FROM option_facts ORDER BY option_id');
    const dilemmasBefore = await db.getAll('SELECT * FROM dilemma ORDER BY id');

    await expect(runMigrations(db, MIGRATIONS.slice(0, 7))).resolves.toEqual({ from: 6, to: 7 });

    const after = await db.getAll<Record<string, unknown>>('SELECT * FROM option_facts ORDER BY option_id');
    expect(after).toEqual(before.map((row) => ({ ...(row as object), upside_magnitude: null })));
    expect(await db.getAll('SELECT * FROM dilemma ORDER BY id')).toEqual(dilemmasBefore);
    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    expect((await createOptionFactsRepository(db, createFixedClock(FIXED_NOW)).getByOption(evaluatedOption.id))?.upsideMagnitude).toBeNull();
    // The sealing trigger is unchanged: the committed row cannot be completed with the new column.
    await expect(
      db.run("UPDATE option_facts SET upside_magnitude = 'much_larger' WHERE option_id = ?", [change.id]),
    ).rejects.toThrow('sealed_reasoning_immutable');
    await expect(db.run('DELETE FROM option_facts WHERE option_id = ?', [change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    // The evaluated (not committed) row can be updated.
    await db.run("UPDATE option_facts SET upside_magnitude = 'much_larger' WHERE option_id = ?", [evaluatedOption.id]);
    expect((await createOptionFactsRepository(db, createFixedClock(FIXED_NOW)).getByOption(evaluatedOption.id))?.upsideMagnitude).toBe('much_larger');
  });

  it('migrates an empty database to v9 with the v8 and v9 option_facts columns and no new table, index or trigger', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 9))).resolves.toEqual({ from: 0, to: 9 });

    expect(await userVersion(db)).toBe(9);
    expect(await schemaObjects(db, 'table')).toEqual(V6_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V5_TRIGGERS);
    const columns = await db.getAll<{ name: string; notnull: number; dflt_value: unknown }>(
      `SELECT name, "notnull", dflt_value FROM pragma_table_info(?)
       WHERE name IN ('harm_accelerates', 'gains_from_variability', 'locks_in', 'opens_options')
       ORDER BY cid`,
      ['option_facts'],
    );
    expect(columns).toEqual([
      { name: 'harm_accelerates', notnull: 0, dflt_value: null },
      { name: 'gains_from_variability', notnull: 0, dflt_value: null },
      { name: 'locks_in', notnull: 0, dflt_value: null },
      { name: 'opens_options', notnull: 0, dflt_value: null },
    ]);
  });

  it('v8: harm_accelerates and gains_from_variability accept 0, 1 and NULL, and reject any other value', async () => {
    await runMigrations(db);
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");
    for (const position of [1, 2, 3]) {
      await db.run(
        `INSERT INTO option (dilemma_id, position, description, is_status_quo, hidden, created_at)
         VALUES (1, ?, 'o', 0, 0, 1)`,
        [position],
      );
    }
    const insert = (optionId: number, harm: number | string | null, gains: number | string | null) =>
      db.run(
        `INSERT INTO option_facts (option_id, ruin_domains_json, l_max_text, upside_text, harm_accelerates,
           gains_from_variability, updated_at)
         VALUES (?, '[]', '', '', ?, ?, 1)`,
        [optionId, harm, gains],
      );
    await expect(insert(1, 2, 0)).rejects.toThrow();
    await expect(insert(1, 0, 2)).rejects.toThrow();
    await expect(insert(1, 'yes', null)).rejects.toThrow();
    await expect(insert(1, null, -1)).rejects.toThrow();
    await insert(1, 1, 0);
    await insert(2, 0, 1);
    await insert(3, null, null);
    expect(
      await db.getAll('SELECT option_id, harm_accelerates, gains_from_variability FROM option_facts ORDER BY option_id'),
    ).toEqual([
      { option_id: 1, harm_accelerates: 1, gains_from_variability: 0 },
      { option_id: 2, harm_accelerates: 0, gains_from_variability: 1 },
      { option_id: 3, harm_accelerates: null, gains_from_variability: null },
    ]);
  });

  it('migrates v7 -> v8 on a v7 database with data: rows kept, both columns NULL, committed Facts still immutable', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 7));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma, change } = await committedDecision(repos);
    const evaluated = await repos.dilemmas.create({ text: 'v7 evaluated', language: 'es', status: 'evaluated' });
    const evaluatedOption = await repos.options.create({
      dilemmaId: evaluated.id,
      position: 0,
      description: 'Probar',
      isStatusQuo: false,
    });
    const insertV7Facts = (optionId: number) =>
      db.run(
        `INSERT INTO option_facts (option_id, reversibility, reversal_cost, ruin_risk, ruin_domains_json, l_max_text,
           l_max_boundedness, l_max_magnitude, upside_text, upside_shape, upside_magnitude, updated_at)
         VALUES (?, 'yes', 'low', 0, '[]', 'Perder dos tardes', 'bounded', 'low', 'Un cliente', 'bounded', 'much_larger', 5)`,
        [optionId],
      );
    await insertV7Facts(change.id);
    await insertV7Facts(evaluatedOption.id);
    const before = await db.getAll('SELECT * FROM option_facts ORDER BY option_id');
    const dilemmasBefore = await db.getAll('SELECT * FROM dilemma ORDER BY id');

    await expect(runMigrations(db, MIGRATIONS.slice(0, 8))).resolves.toEqual({ from: 7, to: 8 });

    const after = await db.getAll<Record<string, unknown>>('SELECT * FROM option_facts ORDER BY option_id');
    expect(after).toEqual(
      before.map((row) => ({ ...(row as object), harm_accelerates: null, gains_from_variability: null })),
    );
    expect(await db.getAll('SELECT * FROM dilemma ORDER BY id')).toEqual(dilemmasBefore);
    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    const factsRepo = createOptionFactsRepository(db, createFixedClock(FIXED_NOW));
    const migrated = await factsRepo.getByOption(evaluatedOption.id);
    expect(migrated?.harmAccelerates).toBeNull();
    expect(migrated?.gainsFromVariability).toBeNull();
    expect(migrated?.upsideMagnitude).toBe('much_larger');
    // The sealing trigger is unchanged: the committed row cannot be completed with the new columns.
    await expect(db.run('UPDATE option_facts SET harm_accelerates = 0 WHERE option_id = ?', [change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(
      db.run('UPDATE option_facts SET gains_from_variability = 1 WHERE option_id = ?', [change.id]),
    ).rejects.toThrow('sealed_reasoning_immutable');
    await expect(db.run('DELETE FROM option_facts WHERE option_id = ?', [change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    // The evaluated (not committed) row can be updated.
    await db.run('UPDATE option_facts SET harm_accelerates = 0, gains_from_variability = 1 WHERE option_id = ?', [
      evaluatedOption.id,
    ]);
    const updated = await factsRepo.getByOption(evaluatedOption.id);
    expect(updated?.harmAccelerates).toBe(false);
    expect(updated?.gainsFromVariability).toBe(true);
  });

  it('v9: locks_in and opens_options accept 0, 1 and NULL, and reject any other value', async () => {
    await runMigrations(db);
    await db.run("INSERT INTO dilemma (text, language, status, created_at, updated_at) VALUES ('d', 'es', 'draft', 1, 1)");
    for (const position of [1, 2, 3]) {
      await db.run(
        `INSERT INTO option (dilemma_id, position, description, is_status_quo, hidden, created_at)
         VALUES (1, ?, 'o', 0, 0, 1)`,
        [position],
      );
    }
    const insert = (optionId: number, locksIn: number | string | null, opensOptions: number | string | null) =>
      db.run(
        `INSERT INTO option_facts (option_id, ruin_domains_json, l_max_text, upside_text, locks_in, opens_options, updated_at)
         VALUES (?, '[]', '', '', ?, ?, 1)`,
        [optionId, locksIn, opensOptions],
      );
    await expect(insert(1, 2, 0)).rejects.toThrow();
    await expect(insert(1, 0, 2)).rejects.toThrow();
    await expect(insert(1, 'yes', null)).rejects.toThrow();
    await expect(insert(1, null, -1)).rejects.toThrow();
    await insert(1, 1, 0);
    await insert(2, 0, 1);
    await insert(3, null, null);
    expect(await db.getAll('SELECT option_id, locks_in, opens_options FROM option_facts ORDER BY option_id')).toEqual([
      { option_id: 1, locks_in: 1, opens_options: 0 },
      { option_id: 2, locks_in: 0, opens_options: 1 },
      { option_id: 3, locks_in: null, opens_options: null },
    ]);
  });

  it('migrates v8 -> v9 on a v8 database with data: rows kept, both columns NULL, committed Facts still immutable', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 8));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma, change } = await committedDecision(repos);
    const evaluated = await repos.dilemmas.create({ text: 'v8 evaluated', language: 'es', status: 'evaluated' });
    const evaluatedOption = await repos.options.create({
      dilemmaId: evaluated.id,
      position: 0,
      description: 'Probar',
      isStatusQuo: false,
    });
    const insertV8Facts = (optionId: number) =>
      db.run(
        `INSERT INTO option_facts (option_id, reversibility, reversal_cost, ruin_risk, ruin_domains_json, l_max_text,
           l_max_boundedness, l_max_magnitude, upside_text, upside_shape, upside_magnitude, harm_accelerates,
           gains_from_variability, updated_at)
         VALUES (?, 'yes', 'low', 0, '[]', 'Perder dos tardes', 'bounded', 'low', 'Un cliente', 'bounded', 'much_larger', 0, 1, 5)`,
        [optionId],
      );
    await insertV8Facts(change.id);
    await insertV8Facts(evaluatedOption.id);
    const before = await db.getAll('SELECT * FROM option_facts ORDER BY option_id');
    const dilemmasBefore = await db.getAll('SELECT * FROM dilemma ORDER BY id');

    await expect(runMigrations(db, MIGRATIONS.slice(0, 9))).resolves.toEqual({ from: 8, to: 9 });

    const after = await db.getAll<Record<string, unknown>>('SELECT * FROM option_facts ORDER BY option_id');
    expect(after).toEqual(before.map((row) => ({ ...(row as object), locks_in: null, opens_options: null })));
    expect(await db.getAll('SELECT * FROM dilemma ORDER BY id')).toEqual(dilemmasBefore);
    expect(await repos.decisions.getById(decision.id)).toEqual(decision);
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    const factsRepo = createOptionFactsRepository(db, createFixedClock(FIXED_NOW));
    const migrated = await factsRepo.getByOption(evaluatedOption.id);
    expect(migrated?.locksIn).toBeNull();
    expect(migrated?.opensOptions).toBeNull();
    expect(migrated?.harmAccelerates).toBe(false);
    expect(migrated?.gainsFromVariability).toBe(true);
    // The sealing trigger is unchanged: the committed row cannot be completed with the new columns.
    await expect(db.run('UPDATE option_facts SET locks_in = 0 WHERE option_id = ?', [change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('UPDATE option_facts SET opens_options = 1 WHERE option_id = ?', [change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    await expect(db.run('DELETE FROM option_facts WHERE option_id = ?', [change.id])).rejects.toThrow(
      'sealed_reasoning_immutable',
    );
    // The evaluated (not committed) row can be updated.
    await db.run('UPDATE option_facts SET locks_in = 1, opens_options = 0 WHERE option_id = ?', [evaluatedOption.id]);
    const updated = await factsRepo.getByOption(evaluatedOption.id);
    expect(updated?.locksIn).toBe(true);
    expect(updated?.opensOptions).toBe(false);
  });

  it('migrates an empty database to v10 with the three nullable experiment columns and the two Experiment triggers', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 10))).resolves.toEqual({ from: 0, to: 10 });

    expect(await userVersion(db)).toBe(10);
    expect(await schemaObjects(db, 'table')).toEqual(V6_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V10_TRIGGERS);
    const columns = await db.getAll<{ name: string; notnull: number; dflt_value: unknown }>(
      `SELECT name, "notnull", dflt_value FROM pragma_table_info(?)
       WHERE name LIKE 'experiment_%' ORDER BY cid`,
      ['decision'],
    );
    expect(columns).toEqual([
      { name: 'experiment_learning', notnull: 0, dflt_value: null },
      { name: 'experiment_cost_cap', notnull: 0, dflt_value: null },
      { name: 'experiment_stop_rule', notnull: 0, dflt_value: null },
    ]);
  });

  it('migrates v9 -> v10 on a v9 database with data: rows kept, experiment columns NULL, Decision still immutable', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 9));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision, dilemma } = await committedDecision(repos);
    const decisionsBefore = await db.getAll('SELECT * FROM decision ORDER BY id');
    const dilemmasBefore = await db.getAll('SELECT * FROM dilemma ORDER BY id');

    await expect(runMigrations(db, MIGRATIONS.slice(0, 10))).resolves.toEqual({ from: 9, to: 10 });

    const after = await db.getAll<Record<string, unknown>>('SELECT * FROM decision ORDER BY id');
    expect(after).toEqual(
      decisionsBefore.map((row) => ({
        ...(row as object),
        experiment_learning: null,
        experiment_cost_cap: null,
        experiment_stop_rule: null,
      })),
    );
    expect(await db.getAll('SELECT * FROM dilemma ORDER BY id')).toEqual(dilemmasBefore);
    expect(await repos.decisions.getById(decision.id)).toEqual({ ...decision, experiment: null });
    expect(await repos.dilemmas.getById(dilemma.id)).toEqual(dilemma);
    // A pre-v10 Decision cannot gain an Experiment afterwards.
    await expect(
      db.run("UPDATE decision SET experiment_learning = 'x', experiment_cost_cap = 'y', experiment_stop_rule = 'z' WHERE id = ?", [
        decision.id,
      ]),
    ).rejects.toThrow('sealed_reasoning_immutable');
  });

  it('migrates an empty database to v11 with the two nullable exposure columns and the three exposure triggers', async () => {
    await expect(runMigrations(db, MIGRATIONS.slice(0, 11))).resolves.toEqual({ from: 0, to: 11 });

    expect(await userVersion(db)).toBe(11);
    expect(await schemaObjects(db, 'table')).toEqual(V6_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V11_TRIGGERS);
    const columns = await db.getAll<{ name: string; notnull: number; dflt_value: unknown }>(
      `SELECT name, "notnull", dflt_value FROM pragma_table_info(?)
       WHERE name IN ('actual_loss', 'unexpected_gain') ORDER BY cid`,
      ['blind_review'],
    );
    expect(columns).toEqual([
      { name: 'actual_loss', notnull: 0, dflt_value: null },
      { name: 'unexpected_gain', notnull: 0, dflt_value: null },
    ]);
  });

  it('migrates v10 -> v11 on a v10 database with a recorded Review: rows kept, exposure NULL, still revealable and never back-filled', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 10));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision } = await committedDecision(repos);
    const scheduled = await committedDecision(repos);
    await db.run('INSERT INTO blind_review (decision_id, scheduled_for) VALUES (?, ?)', [decision.id, 1000]);
    await db.run('INSERT INTO blind_review (decision_id, scheduled_for) VALUES (?, ?)', [scheduled.decision.id, 2000]);
    await db.run(
      "UPDATE blind_review SET recorded_at = 1500, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE decision_id = ?",
      [decision.id],
    );
    const before = await db.getAll('SELECT * FROM blind_review ORDER BY id');

    await expect(runMigrations(db, MIGRATIONS.slice(0, 11))).resolves.toEqual({ from: 10, to: 11 });

    expect(await db.getAll('SELECT * FROM blind_review ORDER BY id')).toEqual(
      before.map((row) => ({ ...(row as object), actual_loss: null, unexpected_gain: null })),
    );
    // A legacy recorded Review cannot be back-filled, but it can still be revealed.
    await expect(
      db.run("UPDATE blind_review SET actual_loss = 'small', unexpected_gain = 0 WHERE decision_id = ?", [decision.id]),
    ).rejects.toThrow('actual_outcome_immutable');
    await db.run('UPDATE blind_review SET revealed_at = 1600 WHERE decision_id = ?', [decision.id]);
    expect(await db.getFirst('SELECT revealed_at, actual_loss FROM blind_review WHERE decision_id = ?', [decision.id])).toEqual({
      revealed_at: 1600,
      actual_loss: null,
    });
    // The unrecorded one now needs both answers to be recorded.
    await expect(
      db.run(
        "UPDATE blind_review SET recorded_at = 2500, actual_outcome = 'y', fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE decision_id = ?",
        [scheduled.decision.id],
      ),
    ).rejects.toThrow('blind_review_exposure_invalid');
  });

  it('migrates an empty database to the latest version (v12) with the process_reflection table and its two triggers', async () => {
    expect(LATEST).toBe(12);
    await expect(runMigrations(db)).resolves.toEqual({ from: 0, to: 12 });

    expect(await userVersion(db)).toBe(12);
    expect(await schemaObjects(db, 'table')).toEqual(V12_TABLES);
    expect(await schemaObjects(db, 'index')).toEqual(V5_INDEXES);
    expect(await schemaObjects(db, 'trigger')).toEqual(V12_TRIGGERS);
    const columns = await db.getAll<{ name: string; notnull: number; dflt_value: unknown; pk: number }>(
      'SELECT name, "notnull", dflt_value, pk FROM pragma_table_info(?) ORDER BY cid',
      ['process_reflection'],
    );
    expect(columns).toEqual([
      { name: 'decision_id', notnull: 0, dflt_value: null, pk: 1 },
      { name: 'alternatives', notnull: 0, dflt_value: null, pk: 0 },
      { name: 'attribution', notnull: 0, dflt_value: null, pk: 0 },
      { name: 'next_time', notnull: 0, dflt_value: null, pk: 0 },
      { name: 'created_at', notnull: 1, dflt_value: null, pk: 0 },
    ]);
  });

  it('migrates v11 -> v12 on a v11 database with a revealed Review: rows kept, no reflection, one can be written afterwards', async () => {
    await runMigrations(db, MIGRATIONS.slice(0, 11));
    const repos = repositories(db, createFixedClock(FIXED_NOW));
    const { decision } = await committedDecision(repos);
    await db.run('INSERT INTO blind_review (decision_id, scheduled_for) VALUES (?, ?)', [decision.id, 1000]);
    await db.run(
      `UPDATE blind_review SET recorded_at = 1500, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]',
         actual_loss = 'small', unexpected_gain = 0 WHERE decision_id = ?`,
      [decision.id],
    );
    await db.run('UPDATE blind_review SET revealed_at = 1600 WHERE decision_id = ?', [decision.id]);
    await db.run("UPDATE decision SET status = 'reviewed' WHERE id = ?", [decision.id]);
    const reviewsBefore = await db.getAll('SELECT * FROM blind_review ORDER BY id');
    const decisionsBefore = await db.getAll('SELECT * FROM decision ORDER BY id');

    await expect(runMigrations(db)).resolves.toEqual({ from: 11, to: 12 });

    expect(await db.getAll('SELECT * FROM blind_review ORDER BY id')).toEqual(reviewsBefore);
    expect(await db.getAll('SELECT * FROM decision ORDER BY id')).toEqual(decisionsBefore);
    expect(await db.getAll('SELECT * FROM process_reflection')).toEqual([]);
    await expect(
      repos.reflections.insert(decision.id, { alternatives: null, attribution: 'unclear', nextTime: null }, 1700),
    ).resolves.toBe(true);
  });

  describe('v6: llm_crisis_flag', () => {
    const insert = (dilemmaId: number, fingerprint: string) =>
      db.run('INSERT INTO llm_crisis_flag (dilemma_id, fingerprint) VALUES (?, ?)', [dilemmaId, fingerprint]);
    const count = async () => (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM llm_crisis_flag'))?.n;

    beforeEach(async () => {
      await runMigrations(db);
    });

    it('CHECK on the fingerprint length, FK to dilemma and PK (dilemma_id, fingerprint)', async () => {
      const repos = repositories(db, createFixedClock(FIXED_NOW));
      const dilemma = await repos.dilemmas.create({ text: 'd', language: 'es' });
      await expect(insert(dilemma.id, '')).rejects.toThrow(/CHECK/);
      await expect(insert(dilemma.id, 'x'.repeat(33))).rejects.toThrow(/CHECK/);
      await expect(insert(999, 'abc')).rejects.toThrow(/FOREIGN KEY/);
      await insert(dilemma.id, 'x'.repeat(32));
      await insert(dilemma.id, 'abc');
      await expect(insert(dilemma.id, 'abc')).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
      expect(await count()).toBe(2);
    });

    it('cascade-deletes with its Dilemma and keeps the flags of other Dilemmas', async () => {
      const repos = repositories(db, createFixedClock(FIXED_NOW));
      const flagged = await repos.dilemmas.create({ text: 'a', language: 'es' });
      const other = await repos.dilemmas.create({ text: 'b', language: 'es' });
      await insert(flagged.id, 'fp1');
      await insert(flagged.id, 'fp2');
      await insert(other.id, 'fp1');
      expect(await repos.dilemmas.discard(flagged.id)).toBe(true);
      await expect(repos.dilemmas.deleteDiscarded(flagged.id)).resolves.toBe(true);
      expect(await db.getAll('SELECT dilemma_id, fingerprint FROM llm_crisis_flag')).toEqual([
        { dilemma_id: other.id, fingerprint: 'fp1' },
      ]);
    });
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

    it('CHECK: known action, non-empty justification only in maintain and dilemma_id only in reopen', async () => {
      await expect(insert({ decisionId, action: 'archive' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'maintain' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'maintain', justification: '   ' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'revert', justification: 'x' })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'reopen', justification: 'x' })).rejects.toThrow(/CHECK/);
      const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decisionId });
      await expect(insert({ decisionId, action: 'maintain', justification: 'x', dilemmaId: linked.id })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId, action: 'revert', dilemmaId: linked.id })).rejects.toThrow(/CHECK/);
      await expect(insert({ decisionId: 999, action: 'revert' })).rejects.toThrow(/FOREIGN KEY/);

      await insert({ decisionId, action: 'maintain', justification: 'Keeping it because X' });
      await insert({ decisionId, action: 'revert' });
      await insert({ decisionId, action: 'reopen', dilemmaId: linked.id });
      expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 3 });
    });

    it('is append-only: aborts every UPDATE except nulling dilemma_id', async () => {
      const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decisionId });
      await insert({ decisionId, action: 'maintain', justification: 'Keeping it because X' });
      await insert({ decisionId, action: 'reopen', dilemmaId: linked.id });
      await expect(db.run("UPDATE reevaluation SET justification = 'other' WHERE action = 'maintain'")).rejects.toThrow(
        'reevaluation_append_only',
      );
      await expect(db.run('UPDATE reevaluation SET created_at = 20')).rejects.toThrow('reevaluation_append_only');
      await expect(db.run("UPDATE reevaluation SET action = 'revert', dilemma_id = NULL WHERE action = 'reopen'")).rejects.toThrow(
        'reevaluation_append_only',
      );
      // Nulling only dilemma_id (what ON DELETE SET NULL does) is allowed.
      await db.run("UPDATE reevaluation SET dilemma_id = NULL WHERE action = 'reopen'");
      expect(await db.getFirst("SELECT dilemma_id FROM reevaluation WHERE action = 'reopen'")).toEqual({ dilemma_id: null });
    });

    it('deleting a discarded linked Dilemma (deleteDiscarded) nulls dilemma_id without failing; deleting the Decision cascades', async () => {
      const linked = await repos.dilemmas.create({ text: 'n', language: 'es', replacesDecisionId: decisionId });
      await insert({ decisionId, action: 'reopen', dilemmaId: linked.id });
      expect(await repos.dilemmas.discard(linked.id)).toBe(true);
      await expect(repos.dilemmas.deleteDiscarded(linked.id)).resolves.toBe(true);
      expect(await db.getAll('SELECT action, dilemma_id FROM reevaluation')).toEqual([{ action: 'reopen', dilemma_id: null }]);

      await db.run('DELETE FROM decision WHERE id = ?', [decisionId]);
      expect(await db.getFirst('SELECT COUNT(*) AS n FROM reevaluation')).toEqual({ n: 0 });
    });

    it('partial unique index: at most one non-discarded linked Dilemma per Decision', async () => {
      const first = await repos.dilemmas.create({ text: 'a', language: 'es', replacesDecisionId: decisionId });
      await expect(repos.dilemmas.create({ text: 'b', language: 'es', replacesDecisionId: decisionId })).rejects.toThrow(/UNIQUE/);
      expect(await repos.dilemmas.discard(first.id)).toBe(true);
      const second = await repos.dilemmas.create({ text: 'b', language: 'es', replacesDecisionId: decisionId });
      expect(second.replacesDecisionId).toBe(decisionId);
      // Dilemmas without a link do not count.
      await repos.dilemmas.create({ text: 'c', language: 'es' });
      await repos.dilemmas.create({ text: 'd', language: 'es' });
    });
  });

  it.each([
    ['non-contiguous (1, 3)', [MIGRATIONS[0], { version: 3, sql: 'SELECT 1;' }]],
    ['not starting at 1', [{ version: 2, sql: 'SELECT 1;' }]],
  ])('rejects %s versions before applying anything', async (_name, migrations) => {
    await expect(runMigrations(db, migrations as Migration[])).rejects.toBeInstanceOf(MigrationListError);

    expect(await userVersion(db)).toBe(0);
    expect(await schemaObjects(db, 'table')).toEqual([]);
  });
});
