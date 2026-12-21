/// <reference types="node" />
// Boundary guard for the local export (`local-data-export`, D5/D8, text-based like
// `notifications-boundaries.test.ts`): `expo-file-system` and `expo-sharing` are only imported in the
// adapter `src/privacy/expoExportSink.ts`, and the production code of `src/privacy` has no network
// path (no fetch, XHR, download/upload APIs, LLM or telemetry imports).
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const ADAPTER = path.join(ROOT, 'src', 'privacy', 'expoExportSink.ts');
const NATIVE_MODULES = ['expo-file-system', 'expo-sharing'];

const IMPORT_SPECIFIER =
  /(?:\bimport\s[^'"]*?from\s*|\bimport\s*\(\s*|\bimport\s+|\bexport\s[^'"]*?from\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

function sourceFiles(dir: string, skipTesting = false): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || (skipTesting && entry.name === 'testing')) return [];
      return sourceFiles(full, skipTesting);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const importsOf = (file: string): string[] =>
  [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)].map((match) => match[1]);

const isModule = (specifier: string, name: string) => specifier === name || specifier.startsWith(`${name}/`);

describe('local export boundaries', () => {
  const files = [...sourceFiles(path.join(ROOT, 'app')), ...sourceFiles(path.join(ROOT, 'src'))];
  const privacyFiles = sourceFiles(path.join(ROOT, 'src', 'privacy'), true);

  it('scans app/, src/ and the production files of src/privacy', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain(ADAPTER);
    expect(privacyFiles.map((file) => path.relative(path.join(ROOT, 'src', 'privacy'), file).replace(/\\/g, '/'))).toEqual(
      expect.arrayContaining(['exportData.ts', 'exportSink.ts', 'expoExportSink.ts', 'components/ExportDataScreen.tsx']),
    );
  });

  it('expo-file-system and expo-sharing are only imported in the adapter', () => {
    const offenders = files
      .filter((file) => file !== ADAPTER)
      .filter((file) => importsOf(file).some((specifier) => NATIVE_MODULES.some((name) => isModule(specifier, name))))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
    expect(importsOf(ADAPTER)).toEqual(expect.arrayContaining(NATIVE_MODULES));
  });

  it('src/privacy production code has no network path and imports neither the LLM nor telemetry', () => {
    const offenders: string[] = [];
    for (const file of privacyFiles) {
      const source = fs.readFileSync(file, 'utf8');
      // `fetch(`, `fetch?.(` and `fetch (` alike.
      if (/\bfetch\s*(?:\?\.)?\s*\(/.test(source)) offenders.push(`${path.relative(ROOT, file)}: fetch`);
      for (const forbidden of ['XMLHttpRequest', 'WebSocket', 'downloadFileAsync', 'createUploadTask', 'uploadAsync']) {
        if (source.includes(forbidden)) offenders.push(`${path.relative(ROOT, file)}: ${forbidden}`);
      }
      for (const specifier of importsOf(file)) {
        if (isModule(specifier, '@/llm') || isModule(specifier, '@/telemetry')) {
          offenders.push(`${path.relative(ROOT, file)}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
