/// <reference types="node" />
// crisis-signal-interruption: fronteras de `src/safety` (por texto, como `llm-boundaries.test.ts`).
// Sin red ni logs (D8) y sin depender de `@/llm`, `@/db` ni `@/intake` (es `src/intake` quien
// depende de `src/safety`). `CrisisSignalError` no lleva contenido.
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
  { name: 'import fuera de src', pattern: /from\s+['"]\.\.\/\.\.\// },
];

describe('fronteras de src/safety', () => {
  const files = sourceFiles(SAFETY_DIR);

  it('hay ficheros que vigilar (detección y pantalla)', () => {
    expect(files.map((file) => path.basename(file))).toEqual(
      expect.arrayContaining(['detection.ts', 'crisisPatterns.ts', 'CrisisResourcesScreen.tsx']),
    );
  });

  it('sin fetch(, console., AsyncStorage ni imports de @/llm, @/db o @/intake', () => {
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

  it('CrisisSignalError solo lleva el código y el origen', () => {
    const error = new CrisisSignalError('llm');
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code: 'crisis_signal', source: 'llm', name: 'CrisisSignalError' });
    expect(error.message).toBe('crisis_signal (llm)');
    expect(Object.keys(error).sort()).toEqual(['code', 'name', 'source']);
  });
});
