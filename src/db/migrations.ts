import { DatabaseVersionError, MigrationListError } from './errors';
import { withTransaction } from './transaction';
import type { SqlDatabase } from './types';

export interface Migration {
  version: number;
  sql: string;
}

/**
 * Schema v1: Dilemma, Option, Decision, Assumption (+ history) and Blind Review.
 * Dates as INTEGER (epoch ms) written from `Clock`: no SQLite time defaults.
 * The Sealed Reasoning and the recorded Actual Outcome are protected by triggers.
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

/**
 * Schema v2 (`facts-manual-form`): Extracted Facts per Option and Dilemma confirmation.
 * One `option_facts` row per Option (only written on confirmation, always complete); `NULL` =
 * "I don't know" or a question that does not apply. `facts_confirmed_at` is voided when the Draft is edited.
 * The Facts of a `committed` Dilemma are Sealed Reasoning (trigger `option_facts_sealed`).
 */
const V2 = `
ALTER TABLE dilemma ADD COLUMN facts_confirmed_at INTEGER;

CREATE TABLE option_facts (
  option_id INTEGER PRIMARY KEY REFERENCES option (id) ON DELETE CASCADE,
  reversibility TEXT CHECK (reversibility IN ('yes', 'partial', 'no')),
  reversal_cost TEXT CHECK (reversal_cost IN ('low', 'medium', 'high')),
  ruin_risk INTEGER CHECK (ruin_risk IN (0, 1)),
  ruin_domains_json TEXT NOT NULL,
  l_max_text TEXT NOT NULL,
  l_max_boundedness TEXT CHECK (l_max_boundedness IN ('bounded', 'unbounded')),
  l_max_magnitude TEXT CHECK (l_max_magnitude IN ('low', 'medium', 'high')),
  upside_text TEXT NOT NULL,
  upside_shape TEXT CHECK (upside_shape IN ('open', 'bounded')),
  affects_others INTEGER CHECK (affects_others IN (0, 1)),
  relies_on_advice_without_skin INTEGER CHECK (relies_on_advice_without_skin IN (0, 1)),
  relies_on_untested_novelty INTEGER CHECK (relies_on_untested_novelty IN (0, 1)),
  long_standing_alternative_exists INTEGER CHECK (long_standing_alternative_exists IN (0, 1)),
  adds_complexity INTEGER CHECK (adds_complexity IN (0, 1)),
  subtractive_alternative_exists INTEGER CHECK (subtractive_alternative_exists IN (0, 1)),
  updated_at INTEGER NOT NULL
);

CREATE TRIGGER option_facts_sealed_update
BEFORE UPDATE ON option_facts
WHEN (
  SELECT d.status FROM option o JOIN dilemma d ON d.id = o.dilemma_id WHERE o.id = OLD.option_id
) = 'committed'
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;

CREATE TRIGGER option_facts_sealed_delete
BEFORE DELETE ON option_facts
WHEN (
  SELECT d.status FROM option o JOIN dilemma d ON d.id = o.dilemma_id WHERE o.id = OLD.option_id
) = 'committed'
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;
`;

/**
 * Schema v3 (`llm-explanations`): cache of the explanations written by the LLM, one row per
 * Dilemma and per Facts confirmation (`facts_confirmed_at`). It is derived text, not the Evaluation
 * (which is always recomputed). The row is written in `requested` **before** calling the LLM: at
 * most one call per confirmation. `explanations_json` only exists in `ready`.
 */
const V3 = `
CREATE TABLE evaluation_explanation (
  dilemma_id INTEGER PRIMARY KEY REFERENCES dilemma (id) ON DELETE CASCADE,
  facts_confirmed_at INTEGER NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('es', 'en')),
  engine_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('requested', 'ready', 'failed')),
  explanations_json TEXT,
  updated_at INTEGER NOT NULL,
  CHECK ((state = 'ready') = (explanations_json IS NOT NULL))
);
`;

/**
 * Schema v4 (`checkin-reminders`): log of completed Check-ins, **including those with no changes**, to
 * know when the last one was (anchor for the 14-day reminder). Append-only (trigger
 * `checkin_append_only`); cascade-deleted with its Decision. It backfills history from
 * `assumption_change` (`source = 'checkin'`), one Check-in per Decision and `changed_at` (a Check-in
 * with changes writes all its rows with the same instant).
 */
const V4 = `
CREATE TABLE checkin (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  decision_id INTEGER NOT NULL REFERENCES decision (id) ON DELETE CASCADE,
  completed_at INTEGER NOT NULL,
  changed_count INTEGER NOT NULL CHECK (typeof(changed_count) = 'integer' AND changed_count >= 0)
);

CREATE INDEX checkin_decision_completed_at ON checkin (decision_id, completed_at);

CREATE TRIGGER checkin_append_only
BEFORE UPDATE ON checkin
BEGIN
  SELECT RAISE(ABORT, 'checkin_append_only');
END;

INSERT INTO checkin (decision_id, completed_at, changed_count)
SELECT a.decision_id, c.changed_at, COUNT(*)
FROM assumption_change c
JOIN assumption a ON a.id = c.assumption_id
WHERE c.source = 'checkin'
GROUP BY a.decision_id, c.changed_at
ORDER BY c.changed_at, a.decision_id;
`;

/**
 * Schema v5 (`stale-reevaluation`, D1): append-only log of the responses to the Reevaluation Alert
 * of a Stale Decision (maintain with a justification, revert, reopen with the linked Dilemma).
 * The `reevaluation_append_only` trigger aborts every `UPDATE` except the one that only nulls
 * `dilemma_id` (the `ON DELETE SET NULL` when a discarded linked Dilemma is deleted). At most one
 * non-discarded linked Dilemma ("replaces") per Decision (`dilemma_one_active_replacement`).
 */
const V5 = `
CREATE TABLE reevaluation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  decision_id INTEGER NOT NULL REFERENCES decision (id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('maintain', 'revert', 'reopen')),
  justification TEXT,
  dilemma_id INTEGER REFERENCES dilemma (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  CHECK (
    (action = 'maintain' AND justification IS NOT NULL AND trim(justification) <> '')
    OR (action <> 'maintain' AND justification IS NULL)
  ),
  CHECK (action = 'reopen' OR dilemma_id IS NULL)
);

CREATE INDEX reevaluation_decision_created_at ON reevaluation (decision_id, created_at);

CREATE TRIGGER reevaluation_append_only
BEFORE UPDATE ON reevaluation
WHEN NOT (
  OLD.dilemma_id IS NOT NULL AND NEW.dilemma_id IS NULL
  AND NEW.id IS OLD.id
  AND NEW.decision_id IS OLD.decision_id
  AND NEW.action IS OLD.action
  AND NEW.justification IS OLD.justification
  AND NEW.created_at IS OLD.created_at
)
BEGIN
  SELECT RAISE(ABORT, 'reevaluation_append_only');
END;

CREATE UNIQUE INDEX dilemma_one_active_replacement ON dilemma (replaces_decision_id)
WHERE replaces_decision_id IS NOT NULL AND status <> 'discarded';
`;

/**
 * v6 (`persist-llm-crisis-flag`, D1): the LLM crisis flag persisted per Dilemma content. Append-only
 * set of content fingerprints (53-bit hash, never text) per Dilemma; only `requestPrefill` writes it
 * on `crisisSignal: true`. Deleted by cascade with its Dilemma and with the file by `wipeDatabase`.
 */
const V6 = `
CREATE TABLE llm_crisis_flag (
  dilemma_id INTEGER NOT NULL REFERENCES dilemma (id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) BETWEEN 1 AND 32),
  PRIMARY KEY (dilemma_id, fingerprint)
) WITHOUT ROWID;
`;

/**
 * v7 (`engine-upside-magnitude`, D6): the Upside magnitude relative to the L_max (R2, U >> L). No
 * backfill: existing rows read `NULL` (= "I don't know"). `ADD COLUMN` does not fire the
 * `option_facts_sealed_update` trigger, which stays unchanged.
 */
const V7 = `
ALTER TABLE option_facts ADD COLUMN upside_magnitude TEXT
  CHECK (upside_magnitude IN ('much_larger', 'not_much_larger'));
`;

/**
 * v8 (`engine-fragility-test`, D7): the fragility test (harm accelerates with the size of the
 * setback) and gains from variability (R2, engine 0.8.0). No backfill: existing rows read `NULL`
 * (= "I don't know"). `ADD COLUMN` does not fire the `option_facts_sealed_update` trigger, which
 * stays unchanged.
 */
const V8 = `
ALTER TABLE option_facts ADD COLUMN harm_accelerates INTEGER CHECK (harm_accelerates IN (0, 1));
ALTER TABLE option_facts ADD COLUMN gains_from_variability INTEGER CHECK (gains_from_variability IN (0, 1));
`;

/**
 * v9 (`engine-optionality-signal`, D7): lock-in and new choices without obligation (R7, engine
 * 0.9.0). No backfill: existing rows read `NULL` (= "I don't know"). `ADD COLUMN` does not fire the
 * `option_facts_sealed_update` trigger, which stays unchanged.
 */
const V9 = `
ALTER TABLE option_facts ADD COLUMN locks_in INTEGER CHECK (locks_in IN (0, 1));
ALTER TABLE option_facts ADD COLUMN opens_options INTEGER CHECK (opens_options IN (0, 1));
`;

/**
 * v10 (`canica-experiment-framing`, D1): the optional Experiment of a Canica (what the user wants
 * to learn, cost cap and stop rule), free text, all three or none. No backfill: existing rows read
 * `NULL` (no Experiment). `decision_sealed` (v1) lists explicit columns and is not edited (published
 * migration), so the new columns get their own triggers: `decision_experiment_shape` (all three or
 * none, and only on a Canica) and `decision_experiment_sealed` (immutable after the INSERT).
 */
const V10 = `
ALTER TABLE decision ADD COLUMN experiment_learning TEXT
  CHECK (experiment_learning IS NULL OR trim(experiment_learning) <> '');
ALTER TABLE decision ADD COLUMN experiment_cost_cap TEXT
  CHECK (experiment_cost_cap IS NULL OR trim(experiment_cost_cap) <> '');
ALTER TABLE decision ADD COLUMN experiment_stop_rule TEXT
  CHECK (experiment_stop_rule IS NULL OR trim(experiment_stop_rule) <> '');

CREATE TRIGGER decision_experiment_shape
BEFORE INSERT ON decision
WHEN NOT (
  (NEW.experiment_learning IS NULL AND NEW.experiment_cost_cap IS NULL AND NEW.experiment_stop_rule IS NULL)
  OR (
    NEW.experiment_learning IS NOT NULL AND NEW.experiment_cost_cap IS NOT NULL
    AND NEW.experiment_stop_rule IS NOT NULL AND NEW.reversibility_class = 'canica'
  )
)
BEGIN
  SELECT RAISE(ABORT, 'decision_experiment_invalid');
END;

CREATE TRIGGER decision_experiment_sealed
BEFORE UPDATE OF experiment_learning, experiment_cost_cap, experiment_stop_rule ON decision
BEGIN
  SELECT RAISE(ABORT, 'sealed_reasoning_immutable');
END;
`;

/**
 * v11 (`review-exposure-outcome`, D1): the Actual Loss (`none`..`unrecoverable`) and whether an
 * unexpected benefit appeared, both mandatory and recorded once together with the Actual Outcome.
 * No backfill: Reviews recorded before v11 keep `NULL` and cannot be back-filled.
 * `blind_review_outcome_immutable` (v1) lists explicit columns and is not edited (published
 * migration), so the new columns get their own shape and immutability triggers.
 */
const V11 = `
ALTER TABLE blind_review ADD COLUMN actual_loss TEXT
  CHECK (actual_loss IN ('none', 'small', 'medium', 'large', 'unrecoverable'));
ALTER TABLE blind_review ADD COLUMN unexpected_gain INTEGER CHECK (unexpected_gain IN (0, 1));

CREATE TRIGGER blind_review_exposure_shape_insert
BEFORE INSERT ON blind_review
WHEN NOT (
  (NEW.recorded_at IS NULL AND NEW.actual_loss IS NULL AND NEW.unexpected_gain IS NULL)
  OR (NEW.recorded_at IS NOT NULL AND NEW.actual_loss IS NOT NULL AND NEW.unexpected_gain IS NOT NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'blind_review_exposure_invalid');
END;

CREATE TRIGGER blind_review_exposure_shape_update
BEFORE UPDATE OF recorded_at, actual_loss, unexpected_gain ON blind_review
WHEN (OLD.recorded_at IS NULL AND NEW.recorded_at IS NOT NULL
      AND (NEW.actual_loss IS NULL OR NEW.unexpected_gain IS NULL))
  OR (NEW.recorded_at IS NULL AND (NEW.actual_loss IS NOT NULL OR NEW.unexpected_gain IS NOT NULL))
BEGIN
  SELECT RAISE(ABORT, 'blind_review_exposure_invalid');
END;

CREATE TRIGGER blind_review_exposure_immutable
BEFORE UPDATE OF actual_loss, unexpected_gain ON blind_review
WHEN OLD.recorded_at IS NOT NULL
  AND (NEW.actual_loss IS NOT OLD.actual_loss OR NEW.unexpected_gain IS NOT OLD.unexpected_gain)
BEGIN
  SELECT RAISE(ABORT, 'actual_outcome_immutable');
END;
`;

/**
 * v12 (`review-process-reflection`, D1): optional Process Reflection written once after the Blind
 * Review reveal, in its own table (one row per Decision, cascade-deleted with it). Insert only with
 * a revealed Review and the Decision `reviewed`/`reverted` (`process_reflection_after_reveal`);
 * never updated (`process_reflection_immutable`). No DELETE trigger: it would block the
 * `decision-delete` cascade. Not read by any metric.
 */
const V12 = `
CREATE TABLE process_reflection (
  decision_id INTEGER PRIMARY KEY REFERENCES decision (id) ON DELETE CASCADE,
  alternatives TEXT CHECK (alternatives IS NULL OR trim(alternatives) <> ''),
  attribution TEXT CHECK (attribution IN ('mostly_decision', 'mixed', 'mostly_chance', 'unclear')),
  next_time TEXT CHECK (next_time IS NULL OR trim(next_time) <> ''),
  created_at INTEGER NOT NULL,
  CHECK (alternatives IS NOT NULL OR attribution IS NOT NULL OR next_time IS NOT NULL)
);

CREATE TRIGGER process_reflection_after_reveal
BEFORE INSERT ON process_reflection
WHEN NOT EXISTS (
  SELECT 1 FROM blind_review b JOIN decision d ON d.id = b.decision_id
  WHERE b.decision_id = NEW.decision_id AND b.revealed_at IS NOT NULL AND d.status IN ('reviewed', 'reverted')
)
BEGIN
  SELECT RAISE(ABORT, 'process_reflection_not_revealed');
END;

CREATE TRIGGER process_reflection_immutable
BEFORE UPDATE ON process_reflection
BEGIN
  SELECT RAISE(ABORT, 'process_reflection_immutable');
END;
`;

/** Published migrations: never edited; a schema change is a new version. */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, sql: V1 },
  { version: 2, sql: V2 },
  { version: 3, sql: V3 },
  { version: 4, sql: V4 },
  { version: 5, sql: V5 },
  { version: 6, sql: V6 },
  { version: 7, sql: V7 },
  { version: 8, sql: V8 },
  { version: 9, sql: V9 },
  { version: 10, sql: V10 },
  { version: 11, sql: V11 },
  { version: 12, sql: V12 },
];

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
 * Applies pending migrations, each in its own transaction together with
 * `PRAGMA user_version = N` (transactional in SQLite). Idempotent: with an up-to-date database it
 * runs nothing. Throws `DatabaseVersionError` without touching anything if the database is from a future version.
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
      // `version` is an integer validated by `assertContiguous`, never a user value.
      await db.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
  return { from, to: Math.max(from, latest) };
}
