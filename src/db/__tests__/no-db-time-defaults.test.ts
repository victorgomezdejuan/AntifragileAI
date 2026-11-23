/// <reference types="node" />
// Guarda: las fechas las escribe la app con `Clock` (epoch ms). Ningún default ni función de
// tiempo de SQLite en las migraciones ni en el SQL de `src/db/`.
import fs from 'fs';
import path from 'path';

import { MIGRATIONS } from '../migrations';

const FORBIDDEN = /CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|\bdatetime\s*\(|\bstrftime\s*\(|\bjulianday\s*\(|\bunixepoch\s*\(|\bdate\s*\(|\btime\s*\(|'now'/i;

const DB_DIR = path.resolve(__dirname, '..');

function findTimeDefaults(source: string): string[] {
  return source
    .split(/\r?\n/)
    .flatMap((line, i) => (FORBIDDEN.test(line) ? [`${i + 1}: ${line.trim()}`] : []));
}

describe('sin defaults de tiempo de SQLite', () => {
  it.each(MIGRATIONS.map((m) => [m.version, m.sql] as const))(
    'la migración v%s no usa defaults ni funciones de tiempo',
    (_version, sql) => {
      expect(findTimeDefaults(sql)).toEqual([]);
    },
  );

  it('el SQL de los repositorios y adaptadores de src/db/ no usa funciones de tiempo', () => {
    const files = fs
      .readdirSync(DB_DIR)
      .filter((name) => /\.ts$/.test(name) && name !== 'migrations.ts')
      .map((name) => path.join(DB_DIR, name));
    expect(files.length).toBeGreaterThan(0);
    const hits = files.flatMap((file) =>
      findTimeDefaults(fs.readFileSync(file, 'utf8')).map((hit) => `${path.basename(file)}:${hit}`),
    );
    expect(hits).toEqual([]);
  });

  it.each([
    ['created_at INTEGER NOT NULL DEFAULT CURRENT_TIMESTAMP', true],
    ["updated_at INTEGER DEFAULT (strftime('%s', 'now'))", true],
    ["SELECT unixepoch()", true],
    ['created_at INTEGER NOT NULL', false],
    ['scheduled_for INTEGER NOT NULL', false],
    ['  const now = clock.now().getTime();', false],
  ])('heurística: %s -> %s', (line, flagged) => {
    expect(findTimeDefaults(line).length > 0).toBe(flagged);
  });
});
