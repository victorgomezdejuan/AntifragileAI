import { DatabaseVersionError, MigrationListError } from './errors';
import { withTransaction } from './transaction';
import type { SqlDatabase } from './types';

export interface Migration {
  version: number;
  sql: string;
}

/**
 * Esquema v1: Dilema, Opción, Decisión, Supuesto (+ historial) y Revisión a Ciegas.
 * Fechas en INTEGER (epoch ms) escritas desde `Clock`: sin defaults de tiempo de SQLite.
 * El Razonamiento Sellado y el Resultado Real registrado se protegen con triggers.
 */
const V1 = `
CREATE TABLE dilemma (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  archetype TEXT,
  language TEXT NOT NULL CHECK (language IN ('es', 'en')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'evaluated', 'committed', 'discarded')),
  replaces_decision_id INTEGER REFERENCES decision (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TRIGGER dilemma_status_final
BEFORE UPDATE OF status ON dilemma
WHEN OLD.status IN ('committed', 'discarded') AND NEW.status IS NOT OLD.status
BEGIN
  SELECT RAISE(ABORT, 'dilemma_status_final');
END;

CREATE TRIGGER dilemma_text_sealed
BEFORE UPDATE OF text ON dilemma
WHEN OLD.status = 'committed' AND NEW.text IS NOT OLD.text
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;

CREATE TABLE option (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dilemma_id INTEGER NOT NULL REFERENCES dilemma (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  description TEXT NOT NULL,
  is_status_quo INTEGER NOT NULL CHECK (is_status_quo IN (0, 1)),
  hidden INTEGER NOT NULL CHECK (hidden IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE (dilemma_id, position)
);

CREATE INDEX option_dilemma_id ON option (dilemma_id);
CREATE UNIQUE INDEX option_one_status_quo ON option (dilemma_id) WHERE is_status_quo = 1;

CREATE TRIGGER option_sealed
BEFORE UPDATE ON option
WHEN (SELECT status FROM dilemma WHERE id = OLD.dilemma_id) = 'committed'
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;

CREATE TABLE decision (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dilemma_id INTEGER NOT NULL UNIQUE REFERENCES dilemma (id) ON DELETE CASCADE,
  chosen_option_id INTEGER NOT NULL REFERENCES option (id),
  reversibility_class TEXT NOT NULL CHECK (reversibility_class IN ('ventana', 'canica')),
  success_criterion TEXT NOT NULL,
  initial_confidence INTEGER NOT NULL
    CHECK (typeof(initial_confidence) = 'integer' AND initial_confidence BETWEEN 0 AND 100),
  l_max TEXT NOT NULL,
  pre_mortem TEXT,
  containment_plan TEXT,
  barbell_safe TEXT,
  barbell_bet TEXT,
  sealed_facts_json TEXT NOT NULL,
  sealed_evaluation_json TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  committed_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'pending_review', 'reviewed', 'archived', 'reverted')),
  updated_at INTEGER NOT NULL,
  CHECK (
    reversibility_class <> 'ventana'
    OR (
      pre_mortem IS NOT NULL AND trim(pre_mortem) <> ''
      AND containment_plan IS NOT NULL AND trim(containment_plan) <> ''
    )
  ),
  CHECK ((barbell_safe IS NULL) = (barbell_bet IS NULL))
);

CREATE INDEX decision_status ON decision (status);

CREATE TRIGGER decision_sealed
BEFORE UPDATE OF
  id, dilemma_id, chosen_option_id, reversibility_class, success_criterion, initial_confidence,
  l_max, pre_mortem, containment_plan, barbell_safe, barbell_bet, sealed_facts_json,
  sealed_evaluation_json, engine_version, committed_at
ON decision
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;

CREATE TABLE assumption (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  decision_id INTEGER NOT NULL REFERENCES decision (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  weight TEXT NOT NULL CHECK (weight IN ('key', 'secondary')),
  state TEXT NOT NULL CHECK (state IN ('intact', 'weakened', 'broken')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (decision_id, position)
);

CREATE INDEX assumption_decision_id ON assumption (decision_id);

CREATE TRIGGER assumption_sealed
BEFORE UPDATE OF id, decision_id, position, text, weight, created_at ON assumption
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;

CREATE TABLE assumption_change (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assumption_id INTEGER NOT NULL REFERENCES assumption (id) ON DELETE CASCADE,
  from_state TEXT NOT NULL CHECK (from_state IN ('intact', 'weakened', 'broken')),
  to_state TEXT NOT NULL CHECK (to_state IN ('intact', 'weakened', 'broken')),
  source TEXT NOT NULL CHECK (source IN ('checkin', 'manual')),
  changed_at INTEGER NOT NULL
);

CREATE INDEX assumption_change_assumption_id ON assumption_change (assumption_id);

CREATE TRIGGER assumption_change_append_only
BEFORE UPDATE ON assumption_change
BEGIN
  SELECT RAISE(ABORT, 'assumption_change_append_only');
END;

CREATE TABLE blind_review (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  decision_id INTEGER NOT NULL UNIQUE REFERENCES decision (id) ON DELETE CASCADE,
  scheduled_for INTEGER NOT NULL,
  recorded_at INTEGER,
  actual_outcome TEXT,
  fulfillment TEXT CHECK (fulfillment IN ('met', 'partial', 'not_met')),
  unforeseen_shocks_json TEXT,
  revealed_at INTEGER,
  CHECK (
    (recorded_at IS NULL AND actual_outcome IS NULL AND fulfillment IS NULL)
    OR (recorded_at IS NOT NULL AND actual_outcome IS NOT NULL AND fulfillment IS NOT NULL)
  ),
  CHECK (revealed_at IS NULL OR recorded_at IS NOT NULL)
);

CREATE INDEX blind_review_scheduled_for ON blind_review (scheduled_for);

CREATE TRIGGER blind_review_schedule_immutable
BEFORE UPDATE OF id, decision_id, scheduled_for ON blind_review
WHEN NEW.id IS NOT OLD.id OR NEW.decision_id IS NOT OLD.decision_id
  OR NEW.scheduled_for IS NOT OLD.scheduled_for
BEGIN
  SELECT RAISE(ABORT, 'scheduled_for_immutable');
END;

CREATE TRIGGER blind_review_outcome_immutable
BEFORE UPDATE OF recorded_at, actual_outcome, fulfillment, unforeseen_shocks_json ON blind_review
WHEN OLD.recorded_at IS NOT NULL AND (
  NEW.recorded_at IS NOT OLD.recorded_at
  OR NEW.actual_outcome IS NOT OLD.actual_outcome
  OR NEW.fulfillment IS NOT OLD.fulfillment
  OR NEW.unforeseen_shocks_json IS NOT OLD.unforeseen_shocks_json
)
BEGIN
  SELECT RAISE(ABORT, 'actual_outcome_immutable');
END;

CREATE TRIGGER blind_review_revealed_immutable
BEFORE UPDATE OF revealed_at ON blind_review
WHEN OLD.revealed_at IS NOT NULL AND NEW.revealed_at IS NOT OLD.revealed_at
BEGIN
  SELECT RAISE(ABORT, 'revealed_at_immutable');
END;
`;

/** Migraciones publicadas: nunca se editan; un cambio de esquema es una versión nueva. */
export const MIGRATIONS: readonly Migration[] = [{ version: 1, sql: V1 }];

function assertContiguous(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (!Number.isInteger(migration.version) || migration.version !== index + 1) {
      throw new MigrationListError(
        `migration versions must be contiguous from 1: position ${index} has version ${migration.version}`,
      );
    }
  });
}

async function readUserVersion(db: SqlDatabase): Promise<number> {
  const row = await db.getFirst<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/**
 * Aplica las migraciones pendientes, cada una en su propia transacción junto con
 * `PRAGMA user_version = N` (transaccional en SQLite). Idempotente: con la base al día no
 * ejecuta nada. Lanza `DatabaseVersionError` sin tocar nada si la base es de una versión futura.
 */
export async function runMigrations(
  db: SqlDatabase,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<{ from: number; to: number }> {
  assertContiguous(migrations);
  const latest = migrations.length;
  const from = await readUserVersion(db);
  if (from > latest) {
    throw new DatabaseVersionError(from, latest);
  }
  for (const migration of migrations.slice(from)) {
    await withTransaction(db, async () => {
      await db.exec(migration.sql);
      // `version` es un entero validado por `assertContiguous`, nunca un valor de usuario.
      await db.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
  return { from, to: Math.max(from, latest) };
}
