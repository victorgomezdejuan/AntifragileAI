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
    /** Borra el Dilema y, en cascada, sus Opciones, Decisión, Supuestos y Revisión. */
    async delete(id: number): Promise<boolean> {
      const { changes } = await db.run('DELETE FROM dilemma WHERE id = ?', [id]);
      return changes > 0;
    },
  };
}

export type DilemmaRepository = ReturnType<typeof createDilemmaRepository>;
