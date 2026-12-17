import type { Clock } from '@/lib/clock';

import type { DilemmaRecord, DilemmaStatus, Language, NewDilemma } from './records';
import type { SqlDatabase } from './types';

interface DilemmaRow {
  id: number;
  text: string;
  archetype: string | null;
  language: Language;
  status: DilemmaStatus;
  replaces_decision_id: number | null;
  created_at: number;
  updated_at: number;
  facts_confirmed_at: number | null;
}

const toRecord = (row: DilemmaRow): DilemmaRecord => ({
  id: row.id,
  text: row.text,
  archetype: row.archetype,
  language: row.language,
  status: row.status,
  replacesDecisionId: row.replaces_decision_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  factsConfirmedAt: row.facts_confirmed_at,
});

export function createDilemmaRepository(db: SqlDatabase, clock: Clock) {
  const getById = async (id: number): Promise<DilemmaRecord | null> => {
    const row = await db.getFirst<DilemmaRow>('SELECT * FROM dilemma WHERE id = ?', [id]);
    return row ? toRecord(row) : null;
  };

  return {
    async create(input: NewDilemma): Promise<DilemmaRecord> {
      const now = clock.now().getTime();
      const { lastInsertRowId } = await db.run(
        `INSERT INTO dilemma (text, archetype, language, status, replaces_decision_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          input.text,
          input.archetype ?? null,
          input.language,
          input.status ?? 'draft',
          input.replacesDecisionId ?? null,
          now,
          now,
        ],
      );
      return (await getById(lastInsertRowId))!;
    },
    getById,
    /** All Dilemmas, from most recent to oldest. */
    async list(): Promise<DilemmaRecord[]> {
      const rows = await db.getAll<DilemmaRow>('SELECT * FROM dilemma ORDER BY created_at DESC, id DESC');
      return rows.map(toRecord);
    },
    /** Dilemmas in a status, from most recently modified to oldest. */
    async listByStatus(status: DilemmaStatus): Promise<DilemmaRecord[]> {
      const rows = await db.getAll<DilemmaRow>(
        'SELECT * FROM dilemma WHERE status = ? ORDER BY updated_at DESC, id DESC',
        [status],
      );
      return rows.map(toRecord);
    },
    /**
     * Non-discarded linked Dilemma ("replaces") of a Decision, or `null` (`stale-reevaluation`,
     * D3). There is at most one: guaranteed by the partial unique index `dilemma_one_active_replacement`.
     */
    async getActiveReplacement(decisionId: number): Promise<DilemmaRecord | null> {
      const row = await db.getFirst<DilemmaRow>(
        "SELECT * FROM dilemma WHERE replaces_decision_id = ? AND status <> 'discarded' ORDER BY id DESC LIMIT 1",
        [decisionId],
      );
      return row ? toRecord(row) : null;
    },
    /**
     * Updates a Draft's text and archetype (`updated_at` from the Clock) and voids the confirmation of
     * its Facts (`facts_confirmed_at = NULL`: editing forces reconfirmation). Only edits Dilemmas in
     * `draft` (enforced by the `WHERE` clause): returns `false` if it does not exist or is not `draft`.
     */
    async updateDraftContent(id: number, input: { text: string; archetype: string | null }): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET text = ?, archetype = ?, updated_at = ?, facts_confirmed_at = NULL WHERE id = ? AND status = 'draft'",
        [input.text, input.archetype, clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /**
     * Returns an Evaluated Dilemma to Draft with new text and archetype (`evaluated-dilemma-edit`, D2):
     * `status = 'draft'`, `facts_confirmed_at = NULL` (the Facts must be confirmed again) and
     * `updated_at` from the Clock, in a single `UPDATE`. Only from `evaluated` (`WHERE` clause):
     * returns `false` if it does not exist or is `draft`/`committed`/`discarded`. First statement of the
     * `editEvaluatedDilemma` transaction, before the Option writes.
     */
    async returnEvaluatedToDraft(id: number, input: { text: string; archetype: string | null }): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET text = ?, archetype = ?, status = 'draft', facts_confirmed_at = NULL, updated_at = ? WHERE id = ? AND status = 'evaluated'",
        [input.text, input.archetype, clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /**
     * Confirms the Facts and moves the Dilemma to `evaluated` (`facts_confirmed_at` and `updated_at` from
     * the Clock) in a single `UPDATE`. Only from `draft` or `evaluated` (`WHERE` clause): returns
     * `false` if it does not exist or is `committed`/`discarded`. Used inside the `confirmFacts`
     * transaction, before writing `option_facts`.
     */
    async markEvaluated(id: number): Promise<boolean> {
      const now = clock.now().getTime();
      const { changes } = await db.run(
        "UPDATE dilemma SET status = 'evaluated', facts_confirmed_at = ?, updated_at = ? WHERE id = ? AND status IN ('draft', 'evaluated')",
        [now, now, id],
      );
      return changes > 0;
    },
    /**
     * Commits a Dilemma (`status = 'committed'`, `updated_at` from the Clock). Only if it is
     * `evaluated` **and** its Facts are still confirmed at `factsConfirmedAt` (`WHERE` clause):
     * returns `false` if it does not exist, is in another status or the Facts were reconfirmed after
     * reading them (a stale Evaluation is never sealed). It is the first step of the
     * `commitCanicaDecision` transaction; from here on the sealing triggers protect text, Options and Facts.
     */
    async markCommitted(id: number, factsConfirmedAt: number): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET status = 'committed', updated_at = ? WHERE id = ? AND status = 'evaluated' AND facts_confirmed_at = ?",
        [clock.now().getTime(), id, factsConfirmedAt],
      );
      return changes > 0;
    },
    /**
     * Discards a Dilemma (`status = 'discarded'`, `updated_at` from the Clock). Only from `draft` or
     * `evaluated` (`WHERE` clause): returns `false` if it does not exist or is `committed`/`discarded`.
     * It does not touch the text, Options, Facts or `facts_confirmed_at`.
     */
    async discard(id: number): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET status = 'discarded', updated_at = ? WHERE id = ? AND status IN ('draft', 'evaluated')",
        [clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /**
     * Deletes a discarded Dilemma and, by cascade, its Options and Facts. Only `discarded` (`WHERE`
     * clause): returns `false` if it does not exist or is in another status.
     */
    async deleteDiscarded(id: number): Promise<boolean> {
      const { changes } = await db.run("DELETE FROM dilemma WHERE id = ? AND status = 'discarded'", [id]);
      return changes > 0;
    },
    /**
     * Deletes the `committed` Dilemma of a Decision together with that Decision (`decision-delete`,
     * D1/D2), in one guarded statement (status in the `WHERE`). FK cascades remove its Options and
     * Facts, the Decision, Assumptions and their changes, Check-ins, Blind Review, the Decision's
     * `reevaluation` rows and the `evaluation_explanation` cache; `ON DELETE SET NULL` detaches a
     * replacement Dilemma (`replaces_decision_id`) and a reopen row pointing at this Dilemma
     * (`reevaluation.dilemma_id`). Returns `false` if the Decision does not exist or its Dilemma is
     * not `committed`. The only app caller is `deleteDecision` (`src/history`).
     */
    async deleteCommittedByDecision(decisionId: number): Promise<boolean> {
      const { changes } = await db.run(
        "DELETE FROM dilemma WHERE status = 'committed' AND id = (SELECT dilemma_id FROM decision WHERE id = ?)",
        [decisionId],
      );
      return changes > 0;
    },
    /** Deletes the Dilemma and, by cascade, its Options, Decision, Assumptions and Review. */
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM dilemma WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type DilemmaRepository = ReturnType<typeof createDilemmaRepository>;
