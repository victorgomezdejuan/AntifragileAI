import type { Clock } from '@/lib/clock';

import type { NewOption, OptionRecord } from './records';
import type { SqlDatabase } from './types';

interface OptionRow {
  id: number;
  dilemma_id: number;
  position: number;
  description: string;
  is_status_quo: number;
  hidden: number;
  created_at: number;
}

const toRecord = (row: OptionRow): OptionRecord => ({
  id: row.id,
  dilemmaId: row.dilemma_id,
  position: row.position,
  description: row.description,
  isStatusQuo: row.is_status_quo === 1,
  hidden: row.hidden === 1,
  createdAt: row.created_at,
});

export function createOptionRepository(db: SqlDatabase, clock: Clock) {
  const getById = async (id: number): Promise<OptionRecord | null> => {
    const row = await db.getFirst<OptionRow>('SELECT * FROM option WHERE id = ?', [id]);
    return row ? toRecord(row) : null;
  };

  return {
    async create(input: NewOption): Promise<OptionRecord> {
      const { lastInsertRowId } = await db.run(
        `INSERT INTO option (dilemma_id, position, description, is_status_quo, hidden, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          input.dilemmaId,
          input.position,
          input.description,
          input.isStatusQuo ? 1 : 0,
          input.hidden ? 1 : 0,
          clock.now().getTime(),
        ],
      );
      return (await getById(lastInsertRowId))!;
    },
    getById,
    async listByDilemma(dilemmaId: number): Promise<OptionRecord[]> {
      const rows = await db.getAll<OptionRow>('SELECT * FROM option WHERE dilemma_id = ? ORDER BY position', [
        dilemmaId,
      ]);
      return rows.map(toRecord);
    },
    /** Deletes a Dilemma's user Options (not the status quo); returns how many it deleted. */
    async deleteUserOptionsByDilemma(dilemmaId: number): Promise<number> {
      const { changes } = await db.run('DELETE FROM option WHERE dilemma_id = ? AND is_status_quo = 0', [dilemmaId]);
      return changes;
    },
    /**
     * Changes the description and position of a user Option (never the status quo), keeping its id
     * and its Facts. The `option_sealed` trigger prevents it on a `committed` Dilemma.
     */
    async updateUserOption(id: number, input: { description: string; position: number }): Promise<boolean> {
      const { changes } = await db.run(
        'UPDATE option SET description = ?, position = ? WHERE id = ? AND is_status_quo = 0',
        [input.description, input.position, id],
      );
      return changes > 0;
    },
    /** Deletes a Dilemma's user Options except those in `keepIds` (their Facts cascade). */
    async deleteUserOptionsExcept(dilemmaId: number, keepIds: readonly number[]): Promise<number> {
      // Only `?` placeholders are generated: values always go as parameters.
      const placeholders = keepIds.map(() => '?').join(', ');
      const keep = keepIds.length > 0 ? ` AND id NOT IN (${placeholders})` : '';
      const { changes } = await db.run(`DELETE FROM option WHERE dilemma_id = ? AND is_status_quo = 0${keep}`, [
        dilemmaId,
        ...keepIds,
      ]);
      return changes;
    },
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM option WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type OptionRepository = ReturnType<typeof createOptionRepository>;
