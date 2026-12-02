import { DatabaseVersionError, MigrationListError } from '../errors';
import { MIGRATIONS, runMigrations, type Migration } from '../migrations';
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

  it('migra una base vacía a la última versión (v2) con option_facts, facts_confirmed_at y los triggers de sellado', async () => {
    expect(LATEST).toBe(2);
    await expect(runMigrations(db)).resolves.toEqual({ from: 0, to: 2 });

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

    await expect(runMigrations(db)).resolves.toEqual({ from: 1, to: 2 });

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

    await expect(runMigrations(db)).resolves.toEqual({ from: 2, to: 2 });

    expect(await db.getAll('SELECT text FROM dilemma')).toEqual([{ text: 'd' }]);
    expect(await schemaObjects(db, 'table')).toEqual(V2_TABLES);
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
    expect(await schemaObjects(db, 'table')).toEqual(V2_TABLES);
  });

  it('aplica una v3 válida sobre v2 en su propia transacción', async () => {
    await runMigrations(db);
    const next: Migration[] = [...MIGRATIONS, { version: 3, sql: 'CREATE TABLE v3_table (id INTEGER PRIMARY KEY);' }];

    await expect(runMigrations(db, next)).resolves.toEqual({ from: 2, to: 3 });

    expect(await userVersion(db)).toBe(3);
    expect(await schemaObjects(db, 'table')).toContain('v3_table');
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
