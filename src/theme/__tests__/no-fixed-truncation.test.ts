/// <reference types="node" />
// Guard (accessibility-pass D3): UI copy is never truncated or kept from growing with the system font.
// Only user-content previews (Dilemma excerpts clamped to two lines) and the auto-fitting `TabLabel`
// may use these props; any other use in `app/` or `src/` fails.
// Per-line heuristic, like `no-hardcoded-colors`: `//` and ` * ` comments are ignored.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const SCANNED_DIRS = ['app', 'src'];

const TRUNCATION = /\b(numberOfLines|ellipsizeMode|adjustsFontSizeToFit|maxFontSizeMultiplier)\b|\ballowFontScaling\s*=\s*\{\s*false\s*\}|\ballowFontScaling\s*:\s*false\b/;
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

const PREVIEW = 'numberOfLines={2}';
/** Allowed uses: file (posix, relative to the root) -> exact matched snippets, in order. */
const ALLOWLIST: Record<string, string[]> = {
  'src/history/components/HistoryCard.tsx': [PREVIEW],
  'src/history/components/HistoryDetailScreen.tsx': [PREVIEW],
  'src/intake/components/DiscardedList.tsx': [PREVIEW],
  'src/intake/components/DraftList.tsx': [PREVIEW],
  'src/intake/components/EvaluatedList.tsx': [PREVIEW],
  'src/intake/components/EvaluationScreen.tsx': [PREVIEW],
  'src/review/components/BlindReviewCard.tsx': [PREVIEW],
  'src/review/components/BlindReviewReveal.tsx': [PREVIEW],
  'src/review/components/BlindReviewScreen.tsx': [PREVIEW],
  'src/tracking/components/ActiveDecisionCard.tsx': [PREVIEW],
  'src/tracking/components/CheckinScreen.tsx': [PREVIEW],
  'src/tracking/components/ReevaluationScreen.tsx': [PREVIEW],
  'src/navigation/TabLabel.tsx': ['numberOfLines={1}', 'adjustsFontSizeToFit'],
};

const SNIPPET = /\b(?:numberOfLines|ellipsizeMode|maxFontSizeMultiplier)\s*[=:]\s*\{?[^\s}>,]*\}?|\badjustsFontSizeToFit\b(?:\s*=\s*\{[^}]*\})?|\ballowFontScaling\s*[=:]\s*\{?\s*false\s*\}?/g;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') return [];
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Truncation snippets found per line in `lines` (comments ignored). */
function findTruncation(lines: string[]): string[] {
  return lines.flatMap((line) =>
    !COMMENT_LINE.test(line) && TRUNCATION.test(line) ? (line.match(SNIPPET) ?? [line.trim()]).map((m) => m.trim()) : [],
  );
}

describe('fixed truncation and font-scaling limits', () => {
  it('only the D3 allowlist truncates text or limits font scaling in app/ and src/', () => {
    const files = SCANNED_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(0);

    const found = Object.fromEntries(
      files
        .map((file) => [
          path.relative(ROOT, file).split(path.sep).join('/'),
          findTruncation(fs.readFileSync(file, 'utf8').split(/\r?\n/)),
        ] as const)
        .filter(([, snippets]) => snippets.length > 0),
    );
    expect(found).toEqual(ALLOWLIST);
  });

  it.each([
    ['<Text numberOfLines={1}>', ['numberOfLines={1}']],
    ['<Text style={styles.x} ellipsizeMode="tail">', ['ellipsizeMode="tail"']],
    ['<Text maxFontSizeMultiplier={1}>', ['maxFontSizeMultiplier={1}']],
    ['<Text allowFontScaling={false}>', ['allowFontScaling={false}']],
    ['tabBarAllowFontScaling: false, allowFontScaling: false,', ['allowFontScaling: false']],
    ['      adjustsFontSizeToFit', ['adjustsFontSizeToFit']],
    ['<Text allowFontScaling>', []],
    ['// numberOfLines={1} in a comment', []],
    ['<Text style={styles.label}>{label}</Text>', []],
  ])('heuristic: %s -> %j', (line, expected) => {
    expect(findTruncation([line])).toEqual(expected);
  });
});
