/// <reference types="node" />
// Heuristic Engine purity guard: production code in `src/engine/` only imports relative
// modules from `src/engine/` and uses no clock, randomness, network, console, timers or globals.
//
// It walks the TypeScript AST of each file (syntax only, no types), so comments and strings do not
// count. Forbidden names are rejected in any position, aliases included (`const f = fetch`), and
// dynamic `import()` and `require` are rejected whatever their argument: the Engine is synchronous.
// Known limit: string-keyed access such as `global['Date']` is not seen.
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../../..');
const ENGINE_DIR = path.join(ROOT, 'src', 'engine');

const FORBIDDEN_IDENTIFIERS = new Set([
  'Date',
  'fetch',
  'console',
  'setTimeout',
  'setInterval',
  'globalThis',
  'require',
]);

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

/** Module named by a static `import`, `export ... from`, `import x = require()` or `import('...')` type. */
function moduleSpecifier(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node)) return ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument;
  return undefined;
}

/** `Math` is only allowed as the object of `Math.<member>`, except `Math.random`. */
function isAllowedMath(node: ts.Identifier): boolean {
  const { parent } = node;
  return ts.isPropertyAccessExpression(parent) && parent.expression === node && parent.name.text !== 'random';
}

function findImpurities(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  const report = (node: ts.Node, detail: string) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    violations.push(`${path.relative(ROOT, file)}:${line + 1}: ${detail}`);
  };

  const visit = (node: ts.Node) => {
    const specifier = moduleSpecifier(node);
    if (specifier && !(ts.isStringLiteralLike(specifier) && isInsideEngine(file, specifier.text))) {
      report(specifier, `import from ${specifier.getText()}`);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      report(node, `dynamic ${node.getText()}`);
    }
    if (ts.isIdentifier(node)) {
      if (FORBIDDEN_IDENTIFIERS.has(node.text)) report(node, node.text);
      if (node.text === 'Math' && !isAllowedMath(node)) report(node, node.parent.getText());
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
}

describe('Heuristic Engine purity', () => {
  const files = engineSourceFiles(ENGINE_DIR);

  it('there are production files to watch', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('only imports from src/engine/ and uses no clock, randomness, network, console, timers or globalThis', () => {
    expect(files.flatMap((file) => findImpurities(file, fs.readFileSync(file, 'utf8')))).toEqual([]);
  });

  it.each([
    // imports
    ["import { Platform } from 'react-native';", true],
    ["import 'react-native';", true],
    ["import type { Db } from '@/db';", true],
    ["import { db } from '../db';", true],
    ["import x from '../engineering';", true],
    ["export * from 'react-native';", true],
    ["import fs = require('fs');", true],
    ["type P = import('react-native').Platform;", true],
    ["import { rule } from './facts';", false],
    ["import {\n  rule,\n} from '../engine/facts';", false],
    ["export * from './facts';", false],
    ["import facts = require('./facts');", false],
    ["type F = import('./facts').DilemmaFacts;", false],
    // dynamic import and require
    ["const load = () => import('react-native');", true],
    ['const load = () => import(`react-native`);', true],
    ["const load = () => import(/* x */ 'react-native');", true],
    ['const load = (name: string) => import(name);', true],
    ["const load = () => import('./facts');", true],
    ["const facts = require('./facts');", true],
    ['const load = require;', true],
    // forbidden identifiers
    ['const now = Date.now();', true],
    ['const f = fetch;', true],
    ["const { log } = console;", true],
    ['setTimeout(run, 0);', true],
    ['setInterval(run, 0);', true],
    ["globalThis['Date'].now();", true],
    // Math
    ['const r = Math.random();', true],
    ["const r = Math['random']();", true],
    ['const { random } = Math;', true],
    ['const m = Math;', true],
    ['const n = Math.max(1, 2);', false],
    // comments and strings
    ['// Date.now() and fetch()', false],
    ["/** Math.random, import('react-native') */\nconst x = 1;", false],
    ["const text = 'Date console require';", false],
  ])('self-check: %s -> %s', (source, flagged) => {
    expect(findImpurities(path.join(ENGINE_DIR, 'sample.ts'), source).length > 0).toBe(flagged);
  });

  it('reports the file and line of each violation', () => {
    const sample = "import { Platform } from 'react-native';\nexport * from './facts';\nconst t = Date.now();";
    const file = path.join(ENGINE_DIR, 'sample.ts');
    expect(findImpurities(file, sample)).toEqual([
      `${path.relative(ROOT, file)}:1: import from 'react-native'`,
      `${path.relative(ROOT, file)}:3: Date`,
    ]);
  });
});
