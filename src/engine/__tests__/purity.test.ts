/// <reference types="node" />
// Heuristic Engine purity guard: production code in `src/engine/` only imports relative
// modules from `src/engine/` and uses no clock, randomness, network, console, timers or globals.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const ENGINE_DIR = path.join(ROOT, 'src', 'engine');

const IMPORT_SPECIFIER =
  /(?:\bimport\s[^'"]*?from\s*|\bimport\s*\(\s*|\bimport\s+|\bexport\s[^'"]*?from\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'Date', pattern: /\bDate\b/ },
  { name: 'Math.random', pattern: /\bMath\.random\b/ },
  { name: 'fetch(', pattern: /\bfetch\s*\(/ },
  { name: 'console.', pattern: /\bconsole\./ },
  { name: 'setTimeout', pattern: /\bsetTimeout\b/ },
  { name: 'setInterval', pattern: /\bsetInterval\b/ },
  { name: 'globalThis', pattern: /\bglobalThis\b/ },
];

function engineSourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : engineSourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function isInsideEngine(file: string, specifier: string): boolean {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return false;
  const resolved = path.resolve(path.dirname(file), specifier);
  return resolved === ENGINE_DIR || resolved.startsWith(ENGINE_DIR + path.sep);
}

describe('Heuristic Engine purity', () => {
  const files = engineSourceFiles(ENGINE_DIR);

  it('there are production files to watch', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('every import/require/export-from is relative and inside src/engine/', () => {
    const violations = files.flatMap((file) => {
      const source = fs.readFileSync(file, 'utf8');
      return [...source.matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1])
        .filter((specifier) => !isInsideEngine(file, specifier))
        .map((specifier) => `${path.relative(ROOT, file)}: ${specifier}`);
    });
    expect(violations).toEqual([]);
  });

  it('uses no clock, randomness, network, console, timers or globalThis', () => {
    const violations = files.flatMap((file) =>
      fs
        .readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .flatMap((line, i) =>
          FORBIDDEN.filter(({ pattern }) => pattern.test(line)).map(
            ({ name }) => `${path.relative(ROOT, file)}:${i + 1}: ${name}`,
          ),
        ),
    );
    expect(violations).toEqual([]);
  });

  it('the guard detects external imports and forbidden uses (self-check)', () => {
    const sample = "import { Platform } from 'react-native';\nexport * from './facts';\nconst t = Date.now();";
    const specifiers = [...sample.matchAll(IMPORT_SPECIFIER)].map((m) => m[1]);
    expect(specifiers).toEqual(['react-native', './facts']);
    expect(FORBIDDEN.some(({ pattern }) => pattern.test(sample))).toBe(true);
  });
});
