/// <reference types="node" />
// Test suite stability guard (`jest-stability`): flow suites load the routes before their first test,
// and the Jest limits are not relaxed to hide flakiness.
//
// The scans walk the TypeScript AST, so names in comments and strings do not count.
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

import { PRELOADED_ROUTES } from '@/navigation/testing/preloadRoutes';

const ROOT = path.resolve(__dirname, '../..');
const PRELOAD_MODULE = '@/navigation/testing/preloadRoutes';
const SCANNED_DIRS = ['src', 'scripts', 'proxy'];
const SETUP_FILE = path.join(ROOT, 'jest.setup.ts');

function filesUnder(dir: string, pattern: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesUnder(full, pattern);
    return pattern.test(entry.name) ? [full] : [];
  });
}

const relative = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

function parse(file: string, source = fs.readFileSync(file, 'utf8')): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
}

/** Whether the code uses `name` as an identifier (aliased imports included) or as `object['name']`. */
function usesName(sourceFile: ts.SourceFile, name: string): boolean {
  const visit = (node: ts.Node): boolean => {
    if (ts.isIdentifier(node) && node.text === name) return true;
    if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === name
    ) {
      return true;
    }
    return ts.forEachChild(node, visit) ?? false;
  };
  return visit(sourceFile);
}

/** Only the bare `import '...'` counts: Babel drops type-only and unused named imports. */
function importsPreload(sourceFile: ts.SourceFile): boolean {
  return sourceFile.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      !statement.importClause &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === PRELOAD_MODULE,
  );
}

const sources = SCANNED_DIRS.flatMap((dir) => filesUnder(path.join(ROOT, dir), /\.[jt]sx?$/)).map((file) => parse(file));

describe('Jest stability', () => {
  it('every file that uses renderRouter preloads the routes', () => {
    const flowFiles = sources.filter((source) => usesName(source, 'renderRouter'));
    expect(flowFiles.length).toBeGreaterThan(0);
    expect(flowFiles.filter((source) => !importsPreload(source)).map((source) => relative(source.fileName))).toEqual([]);
  });

  it('the preload covers every route under app/', () => {
    const appDir = path.join(ROOT, 'app');
    const routes = filesUnder(appDir, /\.tsx$/).map((file) => `./${path.relative(appDir, file).split(path.sep).join('/')}`);
    expect(routes.length).toBeGreaterThan(0);
    expect([...PRELOADED_ROUTES].sort()).toEqual(routes.sort());
  });

  it('package.json keeps the Jest limits', () => {
    const { jest: config, scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(config.testTimeout).toBe(20000);
    expect(config.maxWorkers).toBe('50%');
    expect(config.forceExit).toBeUndefined();
    expect(scripts.test).toBe('jest --ci');
  });

  it('no test or setup file retries failed tests', () => {
    const retrying = [...sources, parse(SETUP_FILE)].filter((source) => usesName(source, 'retryTimes'));
    expect(retrying.map((source) => relative(source.fileName))).toEqual([]);
  });

  it.each([
    [`import { renderRouter } from 'x';\nrenderRouter('./app');`, true, false],
    [`import * as t from 'x';\nt.renderRouter('./app');`, true, false],
    [`import '${PRELOAD_MODULE}';\nimport { renderRouter as r } from 'x';\nr('./app');`, true, true],
    [`import type { A } from '${PRELOAD_MODULE}';\nrenderRouter('./app');`, true, false],
    [`import { PRELOADED_ROUTES } from '${PRELOAD_MODULE}';\nrenderRouter('./app');`, true, false],
    [`// renderRouter('./app')\n// import '${PRELOAD_MODULE}';\nconst s = "renderRouter('./app')";`, false, false],
  ])('detector: %j', (code, usesRouter, preloads) => {
    const source = parse('snippet.tsx', code);
    expect(usesName(source, 'renderRouter')).toBe(usesRouter);
    expect(importsPreload(source)).toBe(preloads);
  });
});
