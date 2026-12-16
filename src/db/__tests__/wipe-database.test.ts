/// <reference types="node" />
// delete-all-data (D1): `wipeDatabase` deletes the `antifragile.db` file and recreates it empty and migrated.
// It uses a real file (`node:sqlite` adapter) and a `deleteExpoSqliteDatabase` that deletes the file
// and its auxiliary files, as `deleteDatabaseAsync` does on the device.
import fs from 'fs';
import os from 'os';
import path from 'path';

import { createFixedClock } from '@/lib/clock';

import { deleteExpoSqliteDatabase, openExpoSqliteDatabase } from '../expoSqliteDatabase';
import { createDilemmaRepository, getDatabase, initDatabase, MIGRATIONS, resetDatabaseForTests, wipeDatabase } from '../index';
import type { SqlDatabase } from '../types';
import { createNodeSqliteDatabase } from '../testing/nodeSqliteDatabase';
import { FIXED_NOW } from '../testing/fixtures';

const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

let dir: string;
let file: string;
let events: string[];
const openConnections: SqlDatabase[] = [];
let info: jest.SpyInstance;

/** Opens the real file and records when each connection is closed. */
async function openTracked(): Promise<SqlDatabase> {
  const db = await createNodeSqliteDatabase(file);
  const close = db.close.bind(db);
  let closed = false;
  const tracked: SqlDatabase = {
    ...db,
    close: async () => {
      events.push('close');
      if (!closed) {
        closed = true;
        await close();
      }
    },
  };
  openConnections.push(tracked);
  events.push('open');
  return tracked;
}

function removeDatabaseFiles() {
  events.push('delete');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    fs.rmSync(file + suffix, { force: true });
  }
}

/** User tables (excluding SQLite's internal ones) with any row. */
async function nonEmptyTables(db: SqlDatabase): Promise<string[]> {
  const tables = await db.getAll<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  const result: string[] = [];
  for (const { name } of tables) {
    const row = await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM "${name}"`);
    if ((row?.n ?? 0) > 0) result.push(name);
  }
  return result;
}

beforeEach(() => {
  resetDatabaseForTests();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-wipe-'));
  file = path.join(dir, 'antifragile.db');
  events = [];
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.mocked(openExpoSqliteDatabase).mockImplementation(openTracked);
  jest.mocked(deleteExpoSqliteDatabase).mockImplementation(async () => removeDatabaseFiles());
});

afterEach(async () => {
  for (const db of openConnections.splice(0)) {
    await db.close();
  }
  resetDatabaseForTests();
  info.mockRestore();
  // Restores the global mocks from `jest.setup.ts` (in-memory and no-op deletion).
  jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(':memory:'));
  jest.mocked(deleteExpoSqliteDatabase).mockImplementation(async () => undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('wipeDatabase', () => {
  it('deletes the file and leaves a new empty database at the latest version as the active connection', async () => {
    const before = await initDatabase();
    await createDilemmaRepository(before, createFixedClock(FIXED_NOW)).create({ text: 'Secreto del usuario', language: 'es' });
    expect(await nonEmptyTables(before)).toEqual(['dilemma']);
    events = [];

    const after = await wipeDatabase();

    expect(events).toEqual(['close', 'delete', 'open']);
    expect(after).not.toBe(before);
    expect(getDatabase()).toBe(after);
    expect(await nonEmptyTables(after)).toEqual([]);
    expect(await after.getFirst('PRAGMA user_version')).toEqual({ user_version: LATEST_VERSION });
    // The recreated file does not contain the deleted text.
    await after.close();
    expect(fs.readFileSync(file).includes(Buffer.from('Secreto del usuario'))).toBe(false);
  });

  it('waits for an in-progress initialisation before closing', async () => {
    void initDatabase();
    await wipeDatabase();
    expect(events).toEqual(['open', 'close', 'delete', 'open']);
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
  });

  it('if the deletion fails, it rethrows and the database stays usable with its data', async () => {
    const before = await initDatabase();
    await createDilemmaRepository(before, createFixedClock(FIXED_NOW)).create({ text: 'Borrador', language: 'es' });
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error('delete failed'));

    await expect(wipeDatabase()).rejects.toThrow('delete failed');

    const reopened = getDatabase();
    expect(reopened).not.toBe(before);
    expect(await reopened.getFirst('SELECT COUNT(*) AS n FROM dilemma')).toEqual({ n: 1 });

    // A successful retry completes the deletion.
    const after = await wipeDatabase();
    expect(await nonEmptyTables(after)).toEqual([]);
  });
});
