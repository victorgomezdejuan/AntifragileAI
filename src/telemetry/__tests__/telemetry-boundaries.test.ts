/// <reference types="node" />
// Boundary guard for the beta anonymous events (`beta-anonymous-events`, text-based):
// - `src/telemetry` does not use `console`, contains no `fetch(` (the network goes through
//   `platformFetch` from `@/llm/client`) and does not import domain layers or the database
//   (`@/db`, `@/engine`, `@/intake`, `@/decision`, `@/tracking`, `@/review`, `@/safety`,
//   `@/calibration`) nor any `@/llm` module other than `@/llm/client`;
// - no domain service (`src/{intake,decision,tracking,review}` outside `components/`) imports
//   `@/telemetry`: events are emitted only from the UI layer (D6).
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const TELEMETRY_DIR = path.join(ROOT, 'src', 'telemetry');
const DOMAIN_DIRS = ['intake', 'decision', 'tracking', 'review'].map((dir) => path.join(ROOT, 'src', dir));

const IMPORT_SPECIFIER =
  /(?:\bimport\s[^'"]*?from\s*|\bimport\s*\(\s*|\bimport\s+|\bexport\s[^'"]*?from\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

function sourceFiles(dir: string, skipDirs: readonly string[] = []): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'testing' || skipDirs.includes(entry.name) ? [] : sourceFiles(full, skipDirs);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const rel = (file: string) => path.relative(ROOT, file);
const importsOf = (file: string) => [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)].map((match) => match[1]);

const FORBIDDEN_IN_TELEMETRY = /^@\/(db|engine|intake|decision|tracking|review|safety|calibration)(\/|$)/;

describe('src/telemetry boundaries', () => {
  const files = sourceFiles(TELEMETRY_DIR);

  it('there are files to watch', () => {
    expect(files).toEqual(
      expect.arrayContaining(['events.ts', 'consent.ts', 'config.ts', 'client.ts', 'gateway.ts', 'track.ts'].map((f) => path.join(TELEMETRY_DIR, f))),
    );
  });

  it('no console or fetch(', () => {
    const violations = files.flatMap((file) =>
      fs
        .readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .flatMap((line, i) =>
          [
            { name: 'console', pattern: /\bconsole\./ },
            { name: 'fetch(', pattern: /\bfetch\s*\(/ },
          ]
            .filter(({ pattern }) => pattern.test(line))
            .map(({ name }) => `${rel(file)}:${i + 1}: ${name}`),
        ),
    );
    expect(violations).toEqual([]);
  });

  it('does not import domain layers, the database or @/llm except @/llm/client', () => {
    const violations = files.flatMap((file) =>
      importsOf(file)
        .filter(
          (specifier) =>
            FORBIDDEN_IN_TELEMETRY.test(specifier) ||
            (/^@\/llm(\/|$)/.test(specifier) && specifier !== '@/llm/client') ||
            specifier.startsWith('../../'),
        )
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });
});

describe('domain services do not emit events', () => {
  it('src/{intake,decision,tracking,review} outside components/ do not import @/telemetry', () => {
    const files = DOMAIN_DIRS.flatMap((dir) => sourceFiles(dir, ['components']));
    expect(files).toContain(path.join(ROOT, 'src', 'intake', 'facts.ts'));
    const violations = files.flatMap((file) =>
      importsOf(file)
        .filter((specifier) => /^@\/telemetry(\/|$)/.test(specifier) || /(^|\/)telemetry(\/|$)/.test(specifier))
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });
});
