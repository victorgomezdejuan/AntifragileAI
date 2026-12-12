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
    /** Todos los Dilemas, del más reciente al más antiguo. */
    async list(): Promise<DilemmaRecord[]> {
      const rows = await db.getAll<DilemmaRow>('SELECT * FROM dilemma ORDER BY created_at DESC, id DESC');
      return rows.map(toRecord);
    },
    /** Dilemas en un estado, del modificado más recientemente al más antiguo. */
    async listByStatus(status: DilemmaStatus): Promise<DilemmaRecord[]> {
      const rows = await db.getAll<DilemmaRow>(
        'SELECT * FROM dilemma WHERE status = ? ORDER BY updated_at DESC, id DESC',
        [status],
      );
      return rows.map(toRecord);
    },
    /**
     * Dilema vinculado ("reemplaza a") no descartado de una Decisión, o `null` (`stale-reevaluation`,
     * D3). Como mucho hay uno: lo garantiza el índice único parcial `dilemma_one_active_replacement`.
     */
    async getActiveReplacement(decisionId: number): Promise<DilemmaRecord | null> {
      const row = await db.getFirst<DilemmaRow>(
        "SELECT * FROM dilemma WHERE replaces_decision_id = ? AND status <> 'discarded' ORDER BY id DESC LIMIT 1",
        [decisionId],
      );
      return row ? toRecord(row) : null;
    },
    /**
     * Actualiza texto y arquetipo de un Borrador (`updated_at` del Clock) y anula la confirmación de
     * sus Hechos (`facts_confirmed_at = NULL`: editar obliga a reconfirmar). Solo edita Dilemas en
     * `draft` (la cláusula `WHERE` lo impone): devuelve `false` si no existe o no es `draft`.
     */
    async updateDraftContent(id: number, input: { text: string; archetype: string | null }): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET text = ?, archetype = ?, updated_at = ?, facts_confirmed_at = NULL WHERE id = ? AND status = 'draft'",
        [input.text, input.archetype, clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /**
     * Confirma los Hechos y pasa el Dilema a `evaluated` (`facts_confirmed_at` y `updated_at` del
     * Clock) en un único `UPDATE`. Solo desde `draft` o `evaluated` (cláusula `WHERE`): devuelve
     * `false` si no existe o está `committed`/`discarded`. Se usa dentro de la transacción de
     * `confirmFacts`, antes de escribir `option_facts`.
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
     * Compromete un Dilema (`status = 'committed'`, `updated_at` del Clock). Solo si está
     * `evaluated` **y** sus Hechos siguen confirmados en `factsConfirmedAt` (cláusula `WHERE`):
     * devuelve `false` si no existe, está en otro estado o los Hechos se reconfirmaron después de
     * leerlos (no se sella una Evaluación obsoleta). Es el primer paso de la transacción de
     * `commitCanicaDecision`; desde aquí los triggers de sellado protegen texto, Opciones y Hechos.
     */
    async markCommitted(id: number, factsConfirmedAt: number): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET status = 'committed', updated_at = ? WHERE id = ? AND status = 'evaluated' AND facts_confirmed_at = ?",
        [clock.now().getTime(), id, factsConfirmedAt],
      );
      return changes > 0;
    },
    /**
     * Descarta un Dilema (`status = 'discarded'`, `updated_at` del Clock). Solo desde `draft` o
     * `evaluated` (cláusula `WHERE`): devuelve `false` si no existe o está `committed`/`discarded`.
     * No toca el texto, las Opciones, los Hechos ni `facts_confirmed_at`.
     */
    async discard(id: number): Promise<boolean> {
      const { changes } = await db.run(
        "UPDATE dilemma SET status = 'discarded', updated_at = ? WHERE id = ? AND status IN ('draft', 'evaluated')",
        [clock.now().getTime(), id],
      );
      return changes > 0;
    },
    /**
     * Borra un Dilema descartado y, en cascada, sus Opciones y Hechos. Solo `discarded` (cláusula
     * `WHERE`): devuelve `false` si no existe o está en otro estado.
     */
    async deleteDiscarded(id: number): Promise<boolean> {
      const { changes } = await db.run("DELETE FROM dilemma WHERE id = ? AND status = 'discarded'", [id]);
      return changes > 0;
    },
    /** Borra el Dilema y, en cascada, sus Opciones, Decisión, Supuestos y Revisión. */
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM dilemma WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type DilemmaRepository = ReturnType<typeof createDilemmaRepository>;
