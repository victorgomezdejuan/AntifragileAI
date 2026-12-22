/// <reference types="node" />
// Guard: no literal UI text in `app/` and `src/` outside `src/i18n/`.
// All visible or accessible text comes from `t('key')` with the key in `es.ts` and `en.ts`.
//
// It walks the TypeScript AST of each file (syntax only, no types). A "text value" is an expression
// that can evaluate to a literal with at least one letter (see `findText`). It reports:
//   (a) JSX text, on one line or several: `<Text>Hello</Text>`;
//   (b) a text value as a JSX child: `<Text>{ok ? 'Yes' : name}</Text>`;
//   (c) a text value in any JSX attribute outside `TECHNICAL_PROPS`: `<Card caption="Hello" />`;
//   (d) a text value given to a `UI_NAMES` name outside JSX attributes: `title: 'Active'`,
//       `const label = 'Hello'`, `{ placeholder = 'Name' }`, `screen.title = 'Active'`, `#title = 'Active'`;
//   (e) a text value as the fallback of a `UI_NAMES` name: `ok ? props.label : 'Unknown'`.
// Known limits: there is no data-flow analysis, so it does not see a literal stored under an unrelated
// name and rendered later, positional arguments (`Alert.alert('Hi')`) or functions returning literals. Neither does it see
// `$`-prefixed names (`$title = 'Hello'`), markup inside strings (`'<p>Hello</p>'`) or a plain property
// of a literal (`'Hello'.length`).
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../../..');
const SCANNED_DIRS = ['app', 'src'];
const EXCLUDED = [path.join(ROOT, 'src', 'i18n')];

// JSX props that may hold literals. Any other prop fails by default. Only add a prop here if it never
// shows or announces text to the user (ids, roles, enums, routes, styles).
const TECHNICAL_PROPS = new Set([
  'testID',
  'accessibilityRole',
  'edges',
  'style',
  'redirectTo',
  'name',
  'tone',
  'textAlignVertical',
  'keyboardShouldPersistTaps',
  'keyboardType',
  'accessibilityLiveRegion',
  'part',
  'idPrefix',
  'key',
  'nativeID',
  'behavior',
  'importantForAccessibility',
]);

// Names that hold UI text outside JSX attributes (navigation options, component props, constants).
const UI_NAMES = new Set([
  'title',
  'label',
  'headerTitle',
  'headerBackTitle',
  'tabBarLabel',
  'accessibilityLabel',
  'accessibilityHint',
  'tabBarAccessibilityLabel',
  'placeholder',
]);
// `text` (Alert buttons) only in `.tsx`: in `.ts` it is also a data field with literals in the fixtures.
const TSX_UI_NAMES = new Set([...UI_NAMES, 'text']);

const LETTER = /\p{L}/u;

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

/** The literal at the start of a chain of calls and accesses: `'Hello'.trim()[0]`. Arguments are not entered. */
function literalReceiver(chain: ts.Expression): ts.Expression | undefined {
  let node = chain;
  while (
    ts.isCallExpression(node) ||
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) ? node : undefined;
}

/** First literal with a letter that the expression can evaluate to, or undefined. */
function findText(node: ts.Expression | undefined): ts.Node | undefined {
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return LETTER.test(node.text) ? node : undefined;
  if (ts.isTemplateExpression(node)) {
    if (LETTER.test(node.head.text)) return node;
    for (const { expression, literal } of node.templateSpans) {
      const text = LETTER.test(literal.text) ? node : findText(expression);
      if (text) return text;
    }
    return undefined;
  }
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    return findText(node.expression);
  }
  if (ts.isConditionalExpression(node)) return findText(node.whenTrue) ?? findText(node.whenFalse);
  if (ts.isBinaryExpression(node)) {
    switch (node.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken:
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        return findText(node.left) ?? findText(node.right);
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return findText(node.right);
      default:
        return undefined;
    }
  }
  if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements) {
      const text = findText(element);
      if (text) return text;
    }
    return undefined;
  }
  // Calls are not entered (`t('key')`), except the literal a chain starts from: `'Hello'.trim()`.
  if (
    ts.isElementAccessExpression(node) ||
    (ts.isCallExpression(node) &&
      (ts.isPropertyAccessExpression(node.expression) || ts.isElementAccessExpression(node.expression)))
  ) {
    return findText(literalReceiver(node));
  }
  return undefined;
}

/** The names a value is given to outside JSX attributes, with that value; undefined for any other node. */
function namedValue(node: ts.Node): { names: (ts.Node | undefined)[]; value?: ts.Expression } | undefined {
  if (
    ts.isPropertyAssignment(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isEnumMember(node)
  ) {
    return { names: [node.name], value: node.initializer };
  }
  if (ts.isBindingElement(node)) return { names: [node.propertyName, node.name], value: node.initializer };
  // `({ title = 'Active' } = props)`
  if (ts.isShorthandPropertyAssignment(node)) return { names: [node.name], value: node.objectAssignmentInitializer };
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  ) {
    const target = ts.isPropertyAccessExpression(node.left) ? node.left.name : node.left;
    return { names: [target], value: node.right };
  }
  return undefined;
}

/** The name an expression ends in: `label`, `props.label`, `name ?? props.label`. */
function trailingName(expression: ts.Expression): ts.Node {
  if (ts.isBinaryExpression(expression)) return trailingName(expression.right);
  return ts.isPropertyAccessExpression(expression) ? expression.name : expression;
}

function findHardcodedUiStrings(fileName: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const uiNames = fileName.endsWith('.tsx') ? TSX_UI_NAMES : UI_NAMES;
  const isUiName = (name: ts.Node | undefined) => {
    if (!name) return false;
    if (ts.isPrivateIdentifier(name)) return uiNames.has(name.text.replace(/^#/, ''));
    return (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) && uiNames.has(name.text);
  };
  const violations: string[] = [];
  // Literals already reported: a ternary can match both its own rule and the one of its container.
  const reported = new Set<ts.Node>();

  const report = (position: number, text: string) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(position);
    violations.push(`${fileName}:${line + 1}: ${text.trim().replace(/\s+/g, ' ')}`);
  };
  const reportText = (expression: ts.Expression | undefined, prefix = '') => {
    const text = findText(expression);
    if (!text || reported.has(text)) return;
    reported.add(text);
    report(text.getStart(), prefix + text.getText());
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const firstLetter = node.getFullText().search(LETTER);
      if (firstLetter >= 0) report(node.getFullStart() + firstLetter, node.getFullText());
    } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
      reportText(node.expression);
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText();
      const value = node.initializer;
      if (!TECHNICAL_PROPS.has(name) && value) {
        reportText(ts.isJsxExpression(value) ? value.expression : value, `${name}=`);
      }
    } else if (ts.isConditionalExpression(node)) {
      if (isUiName(trailingName(node.whenTrue))) reportText(node.whenFalse);
    } else {
      const named = namedValue(node);
      const uiName = named?.names.find(isUiName);
      if (uiName) reportText(named?.value, `${uiName.getText()}: `);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
}

describe('literal UI text', () => {
  it('there is no literal UI text in app/ and src/ outside src/i18n/', () => {
    const files = SCANNED_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(0);
    expect(
      files.flatMap((file) => findHardcodedUiStrings(path.relative(ROOT, file), fs.readFileSync(file, 'utf8'))),
    ).toEqual([]);
  });

  it.each([
    ['<Text>Hello</Text>', true],
    ["({ title: 'Active' })", true],
    ['<PrimaryButton label="Pose" />', true],
    ["<X accessibilityLabel={'Close'} />", true],
    ["({ tabBarAccessibilityLabel: 'Calibration, tab' })", true],
    ["({ tabBarAccessibilityLabel: t('tabs.a11yLabel', { title, position: i + 1, total }) })", false],
    ["<Text>{t('placeholder.body')}</Text>", false],
    ["<X options={{ title: t('settings.title') }} />", false],
    ['const noIcon = () => <View />;', false],
    ['// <Text>Comment</Text>', false],
    // (a) JSX text
    ['<Text>\n  {count} days\n</Text>', true],
    ['<><Text>·</Text> 100 %</>', false],
    ['<View>{/* Comment */}</View>', false],
    // (b) JSX children
    ["<Text>{'Hello'}</Text>", true],
    ["<Text>{ok ? t('yes') : 'No'}</Text>", true],
    ["<Text>{ok ? 'Yes' : t('no')}</Text>", true],
    ["<Text>{ok && 'Hello'}</Text>", true],
    ["<Text>{name || 'Nobody'}</Text>", true],
    ["<Text>{name ?? 'Nobody'}</Text>", true],
    ["<Text>{count + ' days'}</Text>", true],
    ['<Text>{`${count} days`}</Text>', true],
    ["<Text>{`${ok ? 'Yes' : ''}`}</Text>", true],
    ["<Text>{('Hello' as string)!}</Text>", true],
    ["<Text>{'Hello' satisfies string}</Text>", true],
    ["<Text>{[count, 'days']}</Text>", true],
    ["<Text>{'Hello'.toUpperCase()}</Text>", true],
    ['<Text>{`${count} / ${total}`}</Text>', false],
    ["<Text>{kind === 'canica' ? a : b}</Text>", false],
    ["<Text>{kind === 'canica' && a}</Text>", false],
    ["<Text>{'· '}{name}</Text>", false],
    // (c) JSX attributes
    ['<Card caption="Hello" />', true],
    ["<Card caption={ok ? 'Hello' : undefined} />", true],
    ['<Card aria-label="Hello" />', true],
    ['<Card testID="intake-card" />', false],
    ['<Card testID={`intake-${id}`} />', false],
    ["<Card caption={t('card.caption')} />", false],
    ['<Card caption="—" selected />', false],
    // (d) UI names outside JSX attributes
    ["({ 'title': 'Active' })", true],
    ["({ headerBackTitle: 'Back' })", true],
    ["Alert.alert(title, body, [{ text: 'OK' }])", true],
    ["const label = 'Hello';", true],
    ["function f(placeholder = 'Name') {}", true],
    ["const f = ({ title = 'Active' }) => title;", true],
    ["const { title: heading = 'Active' } = props;", true],
    ["({ title = 'Active' } = props);", true],
    ["class X { label = 'Hello'; }", true],
    ["enum X { title = 'Active' }", true],
    ["title = 'Active';", true],
    ["screen.title = 'Active';", true],
    ["screen.title ??= 'Active';", true],
    ["class X { #title = 'Hello'; }", true],
    ["class X { set() { this.#title = 'Hello'; } }", true],
    ["class X { #status = 'active'; }", false],
    // chains starting from a literal
    ["({ title: 'Hello'.trim().toUpperCase() })", true],
    ['({ title: `Hi ${n}`.trim().toUpperCase() })', true],
    ["<X label={'Hello world'.replace('a', b).trim()} />", true],
    ["({ title: 'A,B'.split(',')[0] })", true],
    ["({ title: 'Hello'[0] })", true],
    ["({ title: 'Hello'!.trim() })", true],
    ["({ title: t('key') })", false],
    ["({ title: t('key').trim() })", false],
    ["({ title: items.join('a') })", false],
    // (e) fallback of a UI name
    ["const heading = title ? title : 'Untitled';", true],
    ["const s = ok ? props.label : 'Unknown';", true],
    ["f(ok ? label : 'Unknown')", true],
    ["f(ok ? name ?? label : 'Unknown')", true],
    ["f(ok ? label : t('unknown'))", false],
    ["f(ok ? status : 'unknown')", false],
    ["type X = { title: 'Active' };", false],
    ["({ title: titles['active'] })", false],
    ["({ status: 'active' })", false],
    ["if (title === 'Active') run();", false],
  ])('self-check: %s -> %s', (source, flagged) => {
    expect(findHardcodedUiStrings('sample.tsx', source).length > 0).toBe(flagged);
  });

  it('reports the file and line of the literal', () => {
    expect(findHardcodedUiStrings('sample.tsx', '<Text>\n  Hello\n</Text>')).toEqual(['sample.tsx:2: Hello']);
    expect(findHardcodedUiStrings('sample.tsx', '<Card\n  caption={\n    "Hello"\n  }\n/>')).toEqual([
      'sample.tsx:3: caption="Hello"',
    ]);
  });

  it('reports a ternary fallback once', () => {
    expect(findHardcodedUiStrings('sample.tsx', "<Text>{ok ? label : 'Unknown'}</Text>")).toEqual([
      "sample.tsx:1: 'Unknown'",
    ]);
    expect(findHardcodedUiStrings('sample.tsx', "const title = ok ? label : 'Unknown';")).toHaveLength(1);
  });

  it('checks the `text` name only in .tsx files', () => {
    expect(findHardcodedUiStrings('sample.ts', "({ text: 'Hello' })")).toEqual([]);
    expect(findHardcodedUiStrings('sample.ts', "({ title: 'Hello' })")).toEqual(["sample.ts:1: title: 'Hello'"]);
  });
});
