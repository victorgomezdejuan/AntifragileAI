/// <reference types="node" />
// Guard: dates are written by the app with `Clock` (epoch ms). No SQLite time default or time
// function in the migrations or in the SQL of `src/db/`.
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

describe('no SQLite time defaults', () => {
  it.each(MIGRATIONS.map((m) => [m.version, m.sql] as const))(
    'migration v%s uses no time defaults or time functions',
    (_version, sql) => {
      expect(findTimeDefaults(sql)).toEqual([]);
    },
  );

  it('the SQL of the repositories and adapters in src/db/ uses no time functions', () => {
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
  ])('heuristic: %s -> %s', (line, flagged) => {
    expect(findTimeDefaults(line).length > 0).toBe(flagged);
  });
});
