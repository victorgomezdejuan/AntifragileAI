/// <reference types="node" />
// Guard: no color literal outside `src/theme/`. Colors always come from `@/theme`.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const SCANNED_DIRS = ['app', 'src'];
const EXCLUDED = [path.join(ROOT, 'src', 'theme')];
const COLOR_LITERAL = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|rgba?\(/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || EXCLUDED.includes(full)) return [];
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function findColorLiterals(files: string[]): string[] {
  return files.flatMap((file) =>
    fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .flatMap((line, i) =>
        COLOR_LITERAL.test(line) ? [`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`] : [],
      ),
  );
}

describe('color literals', () => {
  it('there are no #rgb/#rrggbb or rgba( literals in app/ and src/ outside src/theme/', () => {
    const files = SCANNED_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(0);
    expect(findColorLiterals(files)).toEqual([]);
  });
});
