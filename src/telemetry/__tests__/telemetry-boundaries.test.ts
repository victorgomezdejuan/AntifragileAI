/// <reference types="node" />
// Guarda de fronteras de los eventos anónimos de la beta (`beta-anonymous-events`, por texto):
// - `src/telemetry` no usa `console`, no contiene `fetch(` (la red pasa por `platformFetch` de
//   `@/llm/client`) y no importa capas de dominio ni la base (`@/db`, `@/engine`, `@/intake`,
//   `@/decision`, `@/tracking`, `@/review`, `@/safety`, `@/calibration`) ni otro módulo de `@/llm`
//   que no sea `@/llm/client`;
// - ningún servicio de dominio (`src/{intake,decision,tracking,review}` fuera de `components/`)
//   importa `@/telemetry`: los eventos se emiten solo desde la capa de UI (D6).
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

describe('fronteras de src/telemetry', () => {
  const files = sourceFiles(TELEMETRY_DIR);

  it('hay ficheros que vigilar', () => {
    expect(files).toEqual(
      expect.arrayContaining(['events.ts', 'consent.ts', 'config.ts', 'client.ts', 'gateway.ts', 'track.ts'].map((f) => path.join(TELEMETRY_DIR, f))),
    );
  });

  it('sin console ni fetch(', () => {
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

  it('no importa capas de dominio, la base ni @/llm salvo @/llm/client', () => {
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

describe('los servicios de dominio no emiten eventos', () => {
  it('src/{intake,decision,tracking,review} fuera de components/ no importan @/telemetry', () => {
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
