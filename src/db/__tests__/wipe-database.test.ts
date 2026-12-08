/// <reference types="node" />
// delete-all-data (D1): `wipeDatabase` borra el fichero `antifragile.db` y lo recrea vacío y migrado.
// Usa un fichero real (adaptador `node:sqlite`) y un `deleteExpoSqliteDatabase` que borra el fichero
// y sus auxiliares, como hace `deleteDatabaseAsync` en el dispositivo.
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

/** Abre el fichero real y anota cuándo se cierra cada conexión. */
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

/** Tablas de usuario (sin las internas de SQLite) con alguna fila. */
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
  // Restaura los mocks globales de `jest.setup.ts` (memoria y borrado sin efecto).
  jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(':memory:'));
  jest.mocked(deleteExpoSqliteDatabase).mockImplementation(async () => undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('wipeDatabase', () => {
  it('borra el fichero y deja una base nueva vacía en la última versión, como conexión activa', async () => {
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
    // El fichero recreado no contiene el texto borrado.
    await after.close();
    expect(fs.readFileSync(file).includes(Buffer.from('Secreto del usuario'))).toBe(false);
  });

  it('espera a una inicialización en curso antes de cerrar', async () => {
    void initDatabase();
    await wipeDatabase();
    expect(events).toEqual(['open', 'close', 'delete', 'open']);
    expect(await nonEmptyTables(getDatabase())).toEqual([]);
  });

  it('si el borrado falla, relanza y la base sigue usable con sus datos', async () => {
    const before = await initDatabase();
    await createDilemmaRepository(before, createFixedClock(FIXED_NOW)).create({ text: 'Borrador', language: 'es' });
    jest.mocked(deleteExpoSqliteDatabase).mockRejectedValueOnce(new Error('delete failed'));

    await expect(wipeDatabase()).rejects.toThrow('delete failed');

    const reopened = getDatabase();
    expect(reopened).not.toBe(before);
    expect(await reopened.getFirst('SELECT COUNT(*) AS n FROM dilemma')).toEqual({ n: 1 });

    // Reintentar con éxito completa el borrado.
    const after = await wipeDatabase();
    expect(await nonEmptyTables(after)).toEqual([]);
  });
});
