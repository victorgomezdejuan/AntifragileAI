/// <reference types="node" />
// Scenario 6: data survives closing and reopening the file (same SQL as on the device).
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

describe('persistence across opens', () => {
  it('a created Dilemma reads the same after closing, reopening and migrating', async () => {
    const clock = createFixedClock(FIXED_NOW);
    const first = await createNodeSqliteDatabase(file);
    await expect(runMigrations(first)).resolves.toEqual({ from: 0, to: 10 });
    const created = await createDilemmaRepository(first, clock).create({ text: '¿Me mudo?', language: 'es' });
    await first.close();

    const reopened = await createNodeSqliteDatabase(file);
    try {
      await expect(runMigrations(reopened)).resolves.toEqual({ from: 10, to: 10 });
      expect(await createDilemmaRepository(reopened, clock).getById(created.id)).toEqual(created);
      expect(await reopened.getFirst('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    } finally {
      await reopened.close();
    }
  });
});
