// local-data-export (D3/D4): every table and column of the schema is classified for the export, and
// the snapshot reads them with explicit column lists inside one transaction.
import { countWithheldDecisions, EXCLUDED_TABLES, EXPORT_TABLES, MIGRATIONS, readExportSnapshot } from '..';
import { committedDecision, migratedDatabase } from '../testing/fixtures';

async function schema(db: Awaited<ReturnType<typeof migratedDatabase>>['db']) {
  const tables = await db.getAll<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const result = new Map<string, string[]>();
  for (const { name } of tables) {
    const columns = await db.getAll<{ name: string }>(`PRAGMA table_info("${name}")`);
    result.set(
      name,
      columns.map((column) => column.name),
    );
  }
  return result;
}

describe('export repository', () => {
  it('every table in sqlite_master is exported or explicitly excluded, never both', async () => {
    const { db } = await migratedDatabase();
    const tables = [...(await schema(db)).keys()].sort();
    const exported = EXPORT_TABLES.map((spec) => spec.table);

    expect([...exported, ...EXCLUDED_TABLES].sort()).toEqual(tables);
    expect(exported.filter((table) => EXCLUDED_TABLES.includes(table))).toEqual([]);
    expect(new Set(exported).size).toBe(exported.length);
    expect(EXCLUDED_TABLES).toEqual(['evaluation_explanation', 'llm_crisis_flag']);
  });

  it('for every exported table, exported ∪ sealed ∪ excluded equals PRAGMA table_info exactly, with no overlap', async () => {
    const { db } = await migratedDatabase();
    const columnsOf = await schema(db);

    for (const spec of EXPORT_TABLES) {
      const classified = [...spec.exported, ...spec.sealed, ...spec.excluded];
      expect({ table: spec.table, columns: [...classified].sort() }).toEqual({
        table: spec.table,
        columns: [...columnsOf.get(spec.table)!].sort(),
      });
      expect({ table: spec.table, duplicates: classified.length - new Set(classified).size }).toEqual({
        table: spec.table,
        duplicates: 0,
      });
      expect(spec.exported).toContain(spec.orderBy);
    }
  });

  it('the Sealed Reasoning columns are classified as sealed (D1)', () => {
    const decision = EXPORT_TABLES.find((spec) => spec.table === 'decision')!;
    expect([...decision.sealed].sort()).toEqual(
      [
        'success_criterion',
        'initial_confidence',
        'l_max',
        'pre_mortem',
        'containment_plan',
        'barbell_safe',
        'barbell_bet',
        'experiment_learning',
        'experiment_cost_cap',
        'experiment_stop_rule',
        'sealed_facts_json',
        'sealed_evaluation_json',
        'engine_version',
      ].sort(),
    );
    expect(EXPORT_TABLES.find((spec) => spec.table === 'reevaluation')!.sealed).toEqual(['justification']);
  });

  it('reads every table (empty database: every key with an empty array) and the schema version', async () => {
    const { db } = await migratedDatabase();

    const snapshot = await readExportSnapshot(db);

    expect(snapshot.dbSchemaVersion).toBe(MIGRATIONS.length);
    expect(Object.keys(snapshot.rows).sort()).toEqual(EXPORT_TABLES.map((spec) => spec.table).sort());
    expect(Object.values(snapshot.rows).every((rows) => rows.length === 0)).toBe(true);
    expect(snapshot.revealedDecisionIds).toEqual([]);
    await expect(countWithheldDecisions(db)).resolves.toBe(0);
  });

  it('reads the rows with exported and sealed columns, the revealed Decisions and the withheld count', async () => {
    const { db, repos } = await migratedDatabase();
    const first = await committedDecision(repos);
    const second = await committedDecision(repos);
    await repos.reviews.create({ decisionId: first.decision.id, scheduledFor: 0 });
    await repos.reviews.create({ decisionId: second.decision.id, scheduledFor: 0 });
    await db.run(
      `UPDATE blind_review SET recorded_at = 1, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]',
         actual_loss = 'none', unexpected_gain = 0 WHERE decision_id = ?`,
      [first.decision.id],
    );
    await db.run("UPDATE decision SET status = 'reviewed' WHERE id = ?", [first.decision.id]);
    await repos.reviews.markRevealed(first.decision.id, 2);

    const snapshot = await readExportSnapshot(db);

    expect(snapshot.revealedDecisionIds).toEqual([first.decision.id]);
    expect(snapshot.rows.decision.map((row) => row.id)).toEqual([first.decision.id, second.decision.id]);
    expect(Object.keys(snapshot.rows.decision[0]).sort()).toEqual(
      [
        ...EXPORT_TABLES.find((spec) => spec.table === 'decision')!.exported,
        ...EXPORT_TABLES.find((spec) => spec.table === 'decision')!.sealed,
      ].sort(),
    );
    expect(snapshot.rows.option).toHaveLength(4);
    await expect(countWithheldDecisions(db)).resolves.toBe(1);
  });
});
