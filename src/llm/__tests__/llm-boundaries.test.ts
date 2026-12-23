/// <reference types="node" />
// LLM extraction boundary guard (text-based):
// - the app (`app/`, `src/`) contains neither the API key, the provider hosts nor `x-api-key`, and
//   does not import `proxy/`; `fetch(` can only appear in `src/llm/client.ts` (the only content exit);
// - the proxy (`proxy/`) only uses `console` in `logger.ts`, does not read the clock
//   (`Date.now`/`new Date()`) and only imports from `proxy/` or the contracts `src/llm/extraction/`
//   and `src/llm/explanation/`; the only exceptions are `Date.now` in `worker/index.ts` (production
//   entry) and `node:crypto` in `worker/keyHash.ts` and `worker/tokenAuthority.ts`;
// - the explanations contract (`src/llm/explanation/`, `llm-explanations`) only imports from itself.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const PROXY_DIR = path.join(ROOT, 'proxy');
const CONTRACT_DIR = path.join(ROOT, 'src', 'llm', 'extraction');
const EXPLANATION_CONTRACT_DIR = path.join(ROOT, 'src', 'llm', 'explanation');
const CLIENT_FILE = path.join(ROOT, 'src', 'llm', 'client.ts');
const EXPLANATION_CLIENT_FILE = path.join(ROOT, 'src', 'llm', 'explanationClient.ts');
const PROXY_CLIENT_MODULE = path.join(ROOT, 'src', 'llm', 'proxyClient');
const PROXY_LOGGER = path.join(PROXY_DIR, 'logger.ts');
const PROXY_ENTRY = path.join(PROXY_DIR, 'worker', 'index.ts');
const PROXY_CRYPTO_FILES = ['keyHash.ts', 'tokenAuthority.ts'].map((file) => path.join(PROXY_DIR, 'worker', file));
// Proxy test doubles (Jest) and local smoke entry: never deployed; they may read fixtures with `fs`.
const PROXY_TESTING_DIR = path.join(PROXY_DIR, 'testing');

const IMPORT_SPECIFIER =
  /(?:\bimport\s[^'"]*?from\s*|\bimport\s*\(\s*|\bimport\s+|\bexport\s[^'"]*?from\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

// `.wrangler` is Wrangler's generated output (gitignored), left behind by `wrangler dev`.
const GENERATED_OR_TEST_DIRS = ['__tests__', 'node_modules', '.wrangler'];

function sourceFiles(dir: string, skip: readonly string[] = []): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return GENERATED_OR_TEST_DIRS.includes(entry.name) || skip.includes(full)
        ? []
        : sourceFiles(full, skip);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const rel = (file: string) => path.relative(ROOT, file);

function lineViolations(files: string[], patterns: { name: string; pattern: RegExp }[], allowed: (file: string, name: string) => boolean) {
  return files.flatMap((file) =>
    fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .flatMap((line, i) =>
        patterns
          .filter(({ name, pattern }) => pattern.test(line) && !allowed(file, name))
          .map(({ name }) => `${rel(file)}:${i + 1}: ${name}`),
      ),
  );
}

describe('app boundaries with the LLM', () => {
  const appFiles = [...sourceFiles(path.join(ROOT, 'app')), ...sourceFiles(path.join(ROOT, 'src'))];

  it('there are files to watch, including the client', () => {
    expect(appFiles).toContain(CLIENT_FILE);
  });

  it('no API key, provider host, x-api-key or fetch( outside the client', () => {
    const violations = lineViolations(
      appFiles,
      [
        { name: 'api.anthropic.com', pattern: /api\.anthropic\.com/i },
        { name: 'inference.devexpert.io', pattern: /inference\.devexpert\.io/i },
        { name: 'x-api-key', pattern: /x-api-key/i },
        { name: 'ANTHROPIC_', pattern: /ANTHROPIC_/ },
        { name: 'fetch(', pattern: /\bfetch\s*\(/ },
      ],
      (file, name) => name === 'fetch(' && file === CLIENT_FILE,
    );
    expect(violations).toEqual([]);
  });

  it('the app does not generate installation tokens: src/llm uses no source of randomness', () => {
    const violations = lineViolations(
      appFiles.filter((file) => file.startsWith(path.join(ROOT, 'src', 'llm') + path.sep)),
      [{ name: 'randomness', pattern: /expo-crypto|randomUUID|getRandomValues|Math\.random/ }],
      () => false,
    );
    expect(violations).toEqual([]);
  });

  it('only client.ts and explanationClient.ts import the shared proxyClient (the two content exits)', () => {
    const importers = appFiles.filter((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)].some(([, specifier]) => {
        const resolved = specifier.startsWith('@/')
          ? path.join(ROOT, 'src', specifier.slice(2))
          : path.resolve(path.dirname(file), specifier);
        return resolved === PROXY_CLIENT_MODULE;
      }),
    );
    expect(importers.map(rel).sort()).toEqual([CLIENT_FILE, EXPLANATION_CLIENT_FILE].map(rel).sort());
  });

  it('does not import proxy/', () => {
    const violations = appFiles.flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1])
        .filter((specifier) => {
          if (/(^|\/)proxy(\/|$)/.test(specifier) && !specifier.startsWith('.')) return true;
          if (!specifier.startsWith('.')) return false;
          const resolved = path.resolve(path.dirname(file), specifier);
          return resolved === PROXY_DIR || resolved.startsWith(PROXY_DIR + path.sep);
        })
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });

  it('the shared contract only imports from itself and the Engine Facts', () => {
    const allowed = [CONTRACT_DIR, path.join(ROOT, 'src', 'engine', 'facts')];
    const violations = sourceFiles(CONTRACT_DIR).flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1])
        .filter((specifier) => {
          if (!specifier.startsWith('.')) return true;
          const resolved = path.resolve(path.dirname(file), specifier);
          return !allowed.some((dir) => resolved === dir || resolved.startsWith(dir + path.sep));
        })
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });

  it('the explanations contract only imports from itself', () => {
    const files = sourceFiles(EXPLANATION_CONTRACT_DIR);
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1])
        .filter((specifier) => {
          if (!specifier.startsWith('.')) return true;
          const resolved = path.resolve(path.dirname(file), specifier);
          return !(resolved === EXPLANATION_CONTRACT_DIR || resolved.startsWith(EXPLANATION_CONTRACT_DIR + path.sep));
        })
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });
});

describe('proxy boundaries', () => {
  const proxyFiles = sourceFiles(PROXY_DIR, [PROXY_TESTING_DIR]);

  it('there are files to watch, including the logger', () => {
    expect(proxyFiles).toContain(PROXY_LOGGER);
    expect(proxyFiles).toContain(path.join(PROXY_DIR, 'handler.ts'));
    expect(proxyFiles).toContain(path.join(PROXY_DIR, 'explanationHandler.ts'));
    expect(proxyFiles).toContain(PROXY_ENTRY);
    expect(proxyFiles).toEqual(expect.arrayContaining(PROXY_CRYPTO_FILES));
  });

  it('console only in logger.ts; Date.now only in worker/index.ts; no new Date()', () => {
    const violations = lineViolations(
      proxyFiles,
      [
        { name: 'console.', pattern: /\bconsole\./ },
        { name: 'Date.now', pattern: /\bDate\.now\b/ },
        { name: 'new Date()', pattern: /\bnew\s+Date\s*\(\s*\)/ },
      ],
      (file, name) => (name === 'console.' && file === PROXY_LOGGER) || (name === 'Date.now' && file === PROXY_ENTRY),
    );
    expect(violations).toEqual([]);
  });

  it('only imports from proxy/ and the contracts src/llm/extraction/ and src/llm/explanation/; node:crypto only in worker/keyHash.ts and worker/tokenAuthority.ts', () => {
    const violations = proxyFiles.flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1])
        .filter((specifier) => {
          if (specifier === 'node:crypto' && PROXY_CRYPTO_FILES.includes(file)) return false;
          if (!specifier.startsWith('.')) return true;
          const resolved = path.resolve(path.dirname(file), specifier);
          return ![PROXY_DIR, CONTRACT_DIR, EXPLANATION_CONTRACT_DIR].some((dir) => resolved === dir || resolved.startsWith(dir + path.sep));
        })
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });
});
