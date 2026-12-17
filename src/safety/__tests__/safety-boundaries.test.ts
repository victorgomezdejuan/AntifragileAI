/// <reference types="node" />
// crisis-signal-interruption: `src/safety` boundaries (text-based, like `llm-boundaries.test.ts`).
// No network or logs (D8) and no dependency on `@/llm`, `@/db` or `@/intake` (it is `src/intake`
// that depends on `src/safety`). `CrisisSignalError` carries no content. No module-level session
// store (`persist-llm-crisis-flag`, D6): the LLM crisis flag lives in `antifragile.db`.
import fs from 'fs';
import path from 'path';

import { CrisisSignalError } from '..';

const SAFETY_DIR = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'fetch(', pattern: /\bfetch\s*\(/ },
  { name: 'console.', pattern: /\bconsole\./ },
  { name: 'AsyncStorage', pattern: /async-storage|AsyncStorage/ },
  { name: 'import @/llm', pattern: /from\s+['"]@\/llm/ },
  { name: 'import @/db', pattern: /from\s+['"]@\/db/ },
  { name: 'import @/intake', pattern: /from\s+['"]@\/intake/ },
  { name: 'import outside src', pattern: /from\s+['"]\.\.\/\.\.\// },
  { name: 'new Map(', pattern: /\bnew\s+Map\s*[<(]/ },
  { name: 'new Set(', pattern: /\bnew\s+Set\s*[<(]/ },
];

describe('src/safety boundaries', () => {
  const files = sourceFiles(SAFETY_DIR);

  it('there are files to watch (detection, fingerprint and screen)', () => {
    expect(files.map((file) => path.basename(file))).toEqual(
      expect.arrayContaining(['detection.ts', 'crisisPatterns.ts', 'fingerprint.ts', 'CrisisResourcesScreen.tsx']),
    );
  });

  it('no fetch(, console., AsyncStorage, imports of @/llm, @/db or @/intake, nor new Map(/new Set( session stores', () => {
    const violations = files.flatMap((file) =>
      fs
        .readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .flatMap((line, i) =>
          FORBIDDEN.filter(({ pattern }) => pattern.test(line)).map(
            ({ name }) => `${path.relative(SAFETY_DIR, file)}:${i + 1}: ${name}`,
          ),
        ),
    );
    expect(violations).toEqual([]);
  });

  it('CrisisSignalError only carries the code and the origin', () => {
    const error = new CrisisSignalError('llm');
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code: 'crisis_signal', source: 'llm', name: 'CrisisSignalError' });
    expect(error.message).toBe('crisis_signal (llm)');
    expect(Object.keys(error).sort()).toEqual(['code', 'name', 'source']);
  });
});
