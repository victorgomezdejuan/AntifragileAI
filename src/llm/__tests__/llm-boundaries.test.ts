/// <reference types="node" />
// Guarda de fronteras de la extracción LLM (por texto, como `purity.test.ts`):
// - la app (`app/`, `src/`) no contiene la API key, el host de Anthropic ni `x-api-key`, ni importa
//   `proxy/`; `fetch(` solo puede aparecer en `src/llm/client.ts` (única salida de contenido);
// - el proxy (`proxy/`) solo usa `console` en `logger.ts`, no lee el reloj (`Date.now`/`new Date()`)
//   y solo importa de `proxy/` o de los contratos `src/llm/extraction/` y `src/llm/explanation/`;
// - el contrato de explicaciones (`src/llm/explanation/`, `llm-explanations`) solo importa de sí mismo.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const PROXY_DIR = path.join(ROOT, 'proxy');
const CONTRACT_DIR = path.join(ROOT, 'src', 'llm', 'extraction');
const EXPLANATION_CONTRACT_DIR = path.join(ROOT, 'src', 'llm', 'explanation');
const CLIENT_FILE = path.join(ROOT, 'src', 'llm', 'client.ts');
const PROXY_LOGGER = path.join(PROXY_DIR, 'logger.ts');
// Dobles de prueba del proxy (solo Jest): pueden leer fixtures con `fs`.
const PROXY_TESTING_DIR = path.join(PROXY_DIR, 'testing');

const IMPORT_SPECIFIER =
  /(?:\bimport\s[^'"]*?from\s*|\bimport\s*\(\s*|\bimport\s+|\bexport\s[^'"]*?from\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

function sourceFiles(dir: string, skip: readonly string[] = []): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules' || skip.includes(full)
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

describe('fronteras de la app con el LLM', () => {
  const appFiles = [...sourceFiles(path.join(ROOT, 'app')), ...sourceFiles(path.join(ROOT, 'src'))];

  it('hay ficheros que vigilar, incluido el cliente', () => {
    expect(appFiles).toContain(CLIENT_FILE);
  });

  it('sin API key, host de Anthropic, x-api-key ni fetch( fuera del cliente', () => {
    const violations = lineViolations(
      appFiles,
      [
        { name: 'api.anthropic.com', pattern: /api\.anthropic\.com/i },
        { name: 'x-api-key', pattern: /x-api-key/i },
        { name: 'ANTHROPIC_', pattern: /ANTHROPIC_/ },
        { name: 'fetch(', pattern: /\bfetch\s*\(/ },
      ],
      (file, name) => name === 'fetch(' && file === CLIENT_FILE,
    );
    expect(violations).toEqual([]);
  });

  it('no importa proxy/', () => {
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

  it('el contrato compartido solo importa de sí mismo y de los Hechos del Motor', () => {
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

  it('el contrato de explicaciones solo importa de sí mismo', () => {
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

describe('fronteras del proxy', () => {
  const proxyFiles = sourceFiles(PROXY_DIR, [PROXY_TESTING_DIR]);

  it('hay ficheros que vigilar, incluido el logger', () => {
    expect(proxyFiles).toContain(PROXY_LOGGER);
    expect(proxyFiles).toContain(path.join(PROXY_DIR, 'handler.ts'));
    expect(proxyFiles).toContain(path.join(PROXY_DIR, 'explanationHandler.ts'));
  });

  it('console solo en logger.ts; sin Date.now ni new Date()', () => {
    const violations = lineViolations(
      proxyFiles,
      [
        { name: 'console.', pattern: /\bconsole\./ },
        { name: 'Date.now', pattern: /\bDate\.now\b/ },
        { name: 'new Date()', pattern: /\bnew\s+Date\s*\(\s*\)/ },
      ],
      (file, name) => name === 'console.' && file === PROXY_LOGGER,
    );
    expect(violations).toEqual([]);
  });

  it('solo importa de proxy/ y de los contratos src/llm/extraction/ y src/llm/explanation/ (sin persistencia ni red propia)', () => {
    const violations = proxyFiles.flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1])
        .filter((specifier) => {
          if (!specifier.startsWith('.')) return true;
          const resolved = path.resolve(path.dirname(file), specifier);
          return ![PROXY_DIR, CONTRACT_DIR, EXPLANATION_CONTRACT_DIR].some((dir) => resolved === dir || resolved.startsWith(dir + path.sep));
        })
        .map((specifier) => `${rel(file)}: ${specifier}`),
    );
    expect(violations).toEqual([]);
  });
});
