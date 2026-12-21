// Read-only snapshot of the database for the local export (`local-data-export`, D3). No React.
//
// Every table and column is classified explicitly: `exported` columns go to the file as stored,
// `sealed` columns are Sealed Reasoning (withheld for Decisions not yet revealed, D1) and `excluded`
// columns never leave the database. `src/db/__tests__/export-repository.test.ts` compares this
// classification with `sqlite_master` + `PRAGMA table_info`: a migration that adds a table or a
// column fails the gate until it is classified here and `EXPORT_FORMAT_VERSION` is reviewed.
import { withTransaction } from './transaction';
import type { SqlDatabase, SqlValue } from './types';

export interface ExportTableSpec {
  readonly table: ExportTableName;
  /** Deterministic order of the rows (column list, no user input). */
  readonly orderBy: string;
  readonly exported: readonly string[];
  /** Sealed Reasoning: only exported for revealed Decisions (D1). */
  readonly sealed: readonly string[];
  /** Never exported. */
  readonly excluded: readonly string[];
}

export type ExportTableName =
  | 'dilemma'
  | 'option'
  | 'option_facts'
  | 'decision'
  | 'assumption'
  | 'assumption_change'
  | 'blind_review'
  | 'checkin'
  | 'reevaluation'
  | 'process_reflection';

/** The ten exported tables, in document order. */
export const EXPORT_TABLES: readonly ExportTableSpec[] = [
  {
    table: 'dilemma',
    orderBy: 'id',
    exported: ['id', 'text', 'archetype', 'language', 'status', 'replaces_decision_id', 'created_at', 'updated_at', 'facts_confirmed_at'],
    sealed: [],
    excluded: [],
  },
  {
    table: 'option',
    orderBy: 'id',
    exported: ['id', 'dilemma_id', 'position', 'description', 'is_status_quo', 'hidden', 'created_at'],
    sealed: [],
    excluded: [],
  },
  {
    // The whole row is withheld when its Dilemma has a Decision not yet revealed (sealed Facts, D1).
    table: 'option_facts',
    orderBy: 'option_id',
    exported: [
      'option_id',
      'reversibility',
      'reversal_cost',
      'ruin_risk',
      'ruin_domains_json',
      'l_max_text',
      'l_max_boundedness',
      'l_max_magnitude',
      'upside_text',
      'upside_shape',
      'affects_others',
      'relies_on_advice_without_skin',
      'relies_on_untested_novelty',
      'long_standing_alternative_exists',
      'adds_complexity',
      'subtractive_alternative_exists',
      'updated_at',
      'upside_magnitude',
      'harm_accelerates',
      'gains_from_variability',
      'locks_in',
      'opens_options',
    ],
    sealed: [],
    excluded: [],
  },
  {
    table: 'decision',
    orderBy: 'id',
    exported: ['id', 'dilemma_id', 'chosen_option_id', 'reversibility_class', 'committed_at', 'status', 'updated_at'],
    sealed: [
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
    ],
    excluded: [],
  },
  {
    table: 'assumption',
    orderBy: 'id',
    exported: ['id', 'decision_id', 'position', 'text', 'weight', 'state', 'created_at', 'updated_at'],
    sealed: [],
    excluded: [],
  },
  {
    table: 'assumption_change',
    orderBy: 'id',
    exported: ['id', 'assumption_id', 'from_state', 'to_state', 'source', 'changed_at'],
    sealed: [],
    excluded: [],
  },
  {
    table: 'blind_review',
    orderBy: 'id',
    exported: [
      'id',
      'decision_id',
      'scheduled_for',
      'recorded_at',
      'actual_outcome',
      'fulfillment',
      'unforeseen_shocks_json',
      'revealed_at',
      'actual_loss',
      'unexpected_gain',
    ],
    sealed: [],
    excluded: [],
  },
  {
    table: 'checkin',
    orderBy: 'id',
    exported: ['id', 'decision_id', 'completed_at', 'changed_count'],
    sealed: [],
    excluded: [],
  },
  {
    // The justification for keeping is never shown before the reveal (`CONSTRAINTS.md`).
    table: 'reevaluation',
    orderBy: 'id',
    exported: ['id', 'decision_id', 'action', 'dilemma_id', 'created_at'],
    sealed: ['justification'],
    excluded: [],
  },
  {
    table: 'process_reflection',
    orderBy: 'decision_id',
    exported: ['decision_id', 'alternatives', 'attribution', 'next_time', 'created_at'],
    sealed: [],
    excluded: [],
  },
];

/**
 * Tables that are not exported (D4): `evaluation_explanation` is a derived cache of LLM text (it may
 * paraphrase the unrevealed Evaluation) and `llm_crisis_flag` holds content hashes for the safety gate.
 */
export const EXCLUDED_TABLES: readonly string[] = ['evaluation_explanation', 'llm_crisis_flag'];

export type ExportRow = Record<string, SqlValue>;

export interface ExportSnapshot {
  /** `PRAGMA user_version` at the moment of the snapshot. */
  dbSchemaVersion: number;
  /** Exported and sealed columns of every row (the builder applies D1). */
  rows: Record<ExportTableName, ExportRow[]>;
  /** Decisions whose Blind Review has `revealed_at` set. */
  revealedDecisionIds: number[];
}

const quote = (identifier: string) => `"${identifier}"`;

/**
 * Reads every exported table with explicit column lists (never `SELECT *`) inside one transaction,
 * for a consistent snapshot. Read only.
 */
export async function readExportSnapshot(db: SqlDatabase): Promise<ExportSnapshot> {
  return withTransaction(db, async () => {
    const version = await db.getFirst<{ user_version: number }>('PRAGMA user_version');
    const rows = {} as Record<ExportTableName, ExportRow[]>;
    for (const spec of EXPORT_TABLES) {
      const columns = [...spec.exported, ...spec.sealed].map(quote).join(', ');
      rows[spec.table] = await db.getAll<ExportRow>(
        `SELECT ${columns} FROM ${quote(spec.table)} ORDER BY ${quote(spec.orderBy)}`,
      );
    }
    const revealed = await db.getAll<{ decision_id: number }>(
      'SELECT decision_id FROM blind_review WHERE revealed_at IS NOT NULL ORDER BY decision_id',
    );
    return {
      dbSchemaVersion: version?.user_version ?? 0,
      rows,
      revealedDecisionIds: revealed.map((row) => row.decision_id),
    };
  });
}

/** Number of Decisions whose Blind Review is not revealed (or that have none): their sealed reasoning is withheld. */
export async function countWithheldDecisions(db: SqlDatabase): Promise<number> {
  const row = await db.getFirst<{ n: number }>(
    `SELECT COUNT(*) AS n FROM decision d
     LEFT JOIN blind_review b ON b.decision_id = d.id
     WHERE b.revealed_at IS NULL`,
  );
  return row?.n ?? 0;
}
