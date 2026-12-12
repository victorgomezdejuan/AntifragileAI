/// <reference types="node" />
// Escenario 6: los datos sobreviven a cerrar y reabrir el fichero (mismo SQL que en dispositivo).
import fs from 'fs';
import os from 'os';
import path from 'path';

import { createFixedClock } from '@/lib/clock';

import { createDilemmaRepository } from '../dilemmaRepository';
import { runMigrations } from '../migrations';
import { createNodeSqliteDatabase } from '../testing/nodeSqliteDatabase';
import { FIXED_NOW } from '../testing/fixtures';

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-db-'));
  file = path.join(dir, 'antifragile.db');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('persistencia entre aperturas', () => {
  it('un Dilema creado se lee igual tras cerrar, reabrir y migrar', async () => {
    const clock = createFixedClock(FIXED_NOW);
    const first = await createNodeSqliteDatabase(file);
    await expect(runMigrations(first)).resolves.toEqual({ from: 0, to: 4 });
    const created = await createDilemmaRepository(first, clock).create({ text: '¿Me mudo?', language: 'es' });
    await first.close();

    const reopened = await createNodeSqliteDatabase(file);
    try {
      await expect(runMigrations(reopened)).resolves.toEqual({ from: 4, to: 4 });
      expect(await createDilemmaRepository(reopened, clock).getById(created.id)).toEqual(created);
      expect(await reopened.getFirst('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    } finally {
      await reopened.close();
    }
  });
});
