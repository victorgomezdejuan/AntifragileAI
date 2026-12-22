/// <reference types="node" />
// Guard: no literal UI text in `app/` and `src/` outside `src/i18n/`.
// All visible or accessible text comes from `t('key')` with the key in `es.ts` and `en.ts`.
//
// It is a per-line heuristic. It detects:
//   (a) JSX text between tags on the same line with at least one letter: `<Text>Hello</Text>`;
//   (b) string literals with letters assigned to known UI props/options
//       (`title`, `label`, `headerTitle`, `tabBarLabel`, `accessibilityLabel`,
//       `accessibilityHint`, `tabBarAccessibilityLabel`, `placeholder`): `title: 'Active'`, `label="Hello"`.
// Known limits: it does not see JSX text split across several lines, strings passed to props with
// other names, or templates built in variables. `//` and ` * ` comments are ignored.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const SCANNED_DIRS = ['app', 'src'];
const EXCLUDED = [path.join(ROOT, 'src', 'i18n')];

// (a) `>` closing a tag (not `=>`), text without braces or tags containing a letter, and `<`.
const JSX_TEXT = /(?<![=-])>[^<>{}]*\p{L}[^<>{}]*</u;
// (b) UI prop/option with a string literal that contains letters.
const UI_PROP_LITERAL =
  /\b(title|label|headerTitle|tabBarLabel|accessibilityLabel|accessibilityHint|tabBarAccessibilityLabel|placeholder)\s*[:=]\s*\{?\s*['"`][^'"`]*\p{L}/u;
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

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

function findHardcodedUiStrings(files: string[]): string[] {
  return files.flatMap((file) =>
    fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .flatMap((line, i) =>
        !COMMENT_LINE.test(line) && (JSX_TEXT.test(line) || UI_PROP_LITERAL.test(line))
          ? [`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`]
          : [],
      ),
  );
}

describe('literal UI text', () => {
  it('there is no literal UI text in app/ and src/ outside src/i18n/', () => {
    const files = SCANNED_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(0);
    expect(findHardcodedUiStrings(files)).toEqual([]);
  });

  it.each([
    ['<Text>Hello</Text>', true],
    ["title: 'Active',", true],
    ['<PrimaryButton label="Pose" />', true],
    ["accessibilityLabel={'Close'}", true],
    ["tabBarAccessibilityLabel: 'Calibration, tab',", true],
    ["tabBarAccessibilityLabel: t('tabs.a11yLabel', { title, position: i + 1, total }),", false],
    ["<Text>{t('placeholder.body')}</Text>", false],
    ["options={{ title: t('settings.title') }}", false],
    ['const noIcon = () => <View />;', false],
    ["// <Text>Comment</Text>", false],
  ])('heuristic: %s -> %s', (line, flagged) => {
    expect(!COMMENT_LINE.test(line) && (JSX_TEXT.test(line) || UI_PROP_LITERAL.test(line))).toBe(flagged);
  });
});
