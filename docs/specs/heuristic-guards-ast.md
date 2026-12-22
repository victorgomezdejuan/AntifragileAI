# Feature Implementation Spec: The UI-literals and Engine purity guards parse code instead of text

## Source Feature

- `id`: heuristic-guards-ast
- `area`: verification
- `depends_on`: `bootstrap-expo-app` (accepted)
- `status`: not_started (at planning time, 2026-12-22)
- `source`: `feature_list.json`

## Goal

`no-hardcoded-ui-strings.test.ts` matches line by line, so it misses JSX text split across lines and literals in props outside a fixed list. `purity.test.ts` matches text, so it misses some dynamic imports. Both must walk the TypeScript AST and fail the gate in those cases, without losing anything they catch today.

## Non-Goals

- No change to production code: the current code has no violations (see Repository Research).
- No conversion of the other text-based guards (`llm-boundaries`, `no-hardcoded-colors` and the rest).
- No data-flow analysis: a literal stored in a variable with an unrelated name and rendered later stays a documented limit, as do positional arguments (`Alert.alert('Hi')`) and functions that return literals.
- No new forbidden globals beyond the list in `CONSTRAINTS.md`, no new dependency, no ESLint rule.

## Job Story

When I add a screen or an Engine rule,
I want the gate to understand the code's structure,
so formatting or an unusual prop name cannot hide untranslated text or an impure Engine.

## Users And Permissions

- End user: no visible change. Developers and agents: stricter `npm test`.

## Acceptance Scenarios

### Scenario 1: multi-line JSX text

Given a component with `<Text>`, `Hello` and `</Text>` on three lines
When the UI guard runs
Then it fails and reports the file and line of `Hello`.

### Scenario 2: non-standard prop

Given `<Card caption="Hello" />`, where no list mentions `caption`
When the UI guard runs
Then it fails. Technical props such as `testID="intake-card"` still pass.

### Scenario 3: dynamic import in the Engine

Given any `import(...)` call in `src/engine/`, whatever its argument, relative paths included
When the purity guard runs
Then it fails.

### Scenario 4: current code

Given the repository as it is
When both guards run
Then they pass with no production change.

## Repository Research

### Files Inspected

- `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts`, `src/engine/__tests__/purity.test.ts` — the guards to change.
- `src/llm/__tests__/llm-boundaries.test.ts`, `src/theme/__tests__/no-hardcoded-colors.test.ts` — related, out of scope.
- `package.json`, `tsconfig.json`, `eslint.config.js`, `CONSTRAINTS.md`, `PROGRESS.md`; matching lines of `ARCHITECTURE.md` and `docs/architecture/modules.md`.
- All 201 production `.ts`/`.tsx` files the UI guard scans, and all of `src/engine/`, through a throwaway AST scan.

### Findings

- `typescript` ~6.0.3 is already a direct devDependency. In a temporary test, `import ts from 'typescript'` ran under `jest-expo` and passed `tsc` and ESLint. Scanning the repo took about 0.6 s.
- There is no literal in JSX children. Every literal in a JSX attribute belongs to the 17 technical props in D2.
- `src/engine/` has only static relative imports and uses none of the forbidden globals.
- The open item in `PROGRESS.md` overstates one gap: today's regex does catch `import('react-native')`. It misses `` import(`react-native`) ``, `import(/* x */ 'react-native')` and `import(name)`, and it accepts `import('./facts')` as a valid relative import.
- Data fields named `text` and `description` hold literals in `src/**/testing/*.ts` fixtures, so those names cannot be checked in every file.

### Existing Patterns To Follow

- Guards are self-contained Jest files with their own `sourceFiles`, a "there are files to watch" assertion and self-check cases. Keep that: no shared helper, since each guard needs only `ts.createSourceFile` and a short recursive visit.

## Technical Approach

**D1 — Parsing.** In each guard, a function takes a file name and source text, calls `ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)`, visits every node and returns `file:line: detail` strings. The repo scan and the self-checks call the same function. Self-check samples use a `.tsx` name for the UI guard. No type checker or `ts.Program`.

**D2 — UI guard.** A *text value* is an expression that can evaluate to a literal containing a letter (`\p{L}`). Look through string and template literals (static parts and interpolated expressions), parentheses, `as`/`satisfies`/`!`, both branches of `?:`, the operands of `+`, `||` and `??`, the right side of `&&`, and array elements. Do not enter calls (`t('key')`), comparisons or conditions; the exception is the literal that a chain of calls and accesses starts from (`'Hello'.trim().toUpperCase()`, `'A,B'.split(',')[0]`), which today's regex catches and D4 therefore keeps. Arguments and index expressions are never entered. Report each literal once:

1. `JsxText` containing a letter.
2. A JSX child expression (`{...}`) with a text value.
3. **Any** JSX attribute with a text value, unless its name is in `TECHNICAL_PROPS`: `testID`, `accessibilityRole`, `edges`, `style`, `redirectTo`, `name`, `tone`, `textAlignVertical`, `keyboardShouldPersistTaps`, `keyboardType`, `accessibilityLiveRegion`, `part`, `idPrefix`, `key`, `nativeID`, `behavior`, `importantForAccessibility`. Unknown props therefore fail by default. A comment states that only props that never show or announce text may be added.
4. A text value given to a `UI_NAMES` name outside JSX attributes: object property (identifier or quoted key), variable, parameter or destructuring default, class property, enum member, or assignment (`x.title = ...`); private names count without the `#` (`this.#title = ...`). `UI_NAMES` is today's eight names plus `headerBackTitle`; `text` (Alert buttons) is added for `.tsx` files only, because of the fixtures above. Object keys cannot fail by default: most of them hold styles, codes and routes.
5. The text value in the false branch of a `?:` whose true branch ends in a `UI_NAMES` name (`ok ? props.label : 'Unknown'`, `ok ? name ?? label : 'Unknown'`), wherever the ternary is.

**D3 — Purity guard.** Report:

1. The specifier of any `import`, `export ... from`, `import x = require()` or `import('...')` type that is not relative and inside `src/engine/` (reuse `isInsideEngine`).
2. Every dynamic `import()` call and every `require` identifier, relative or not. The Engine is synchronous and has no use for either.
3. Every identifier named `Date`, `fetch`, `console`, `setTimeout`, `setInterval` or `globalThis`, in any position. This also catches aliases such as `const f = fetch`, which the text guard misses.
4. `Math`, unless it is the object of a `Math.<member>` access whose member is not `random`. This covers `Math['random']` and `const { random } = Math`.

**D4 — Intended differences.** Comments and plain strings no longer count as Engine violations, and literal types or letters inside `${}` no longer count as UI text. Neither do `$`-prefixed names (`$title = 'Hello'`), markup inside strings (`'<p>Hello</p>'`), a plain property of a literal (`'Hello'.length`), literals that are only compared or tested (`title: 'a' === x`), quoted object keys (`title: { 'a': 1 }`), escapes without letters (`'\n'`), and ternaries whose true branch puts an operator before the UI name (`ok ? !title : 'Hello'`). Most were false positives of text matching, not checks to preserve; `$`-prefixed names, markup inside strings, `'Hello'.length` and the operator ternaries are accepted limits. Other matches that depended only on a UI name or `>` appearing next to a literal in the text, such as a true branch that is an arrow function or a nested ternary, are also accepted limits. Everything else caught today must still be caught.

## Expected File Changes

- `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts` — modify; D1, D2, header comment with the remaining limits.
- `src/engine/__tests__/purity.test.ts` — modify; D1, D3, header comment.
- `src/llm/__tests__/llm-boundaries.test.ts` — modify; header comment only ("text-based, like `purity.test.ts`" stops being true).
- `CONSTRAINTS.md`, `PROGRESS.md`, `feature_list.json` — modify; see below.

## Visual Design Impact

- UI involved: no

## Durable Documentation Impact

- `CONSTRAINTS.md`: update — in the i18n rule, say that the guard parses the AST and rejects literals in any JSX prop outside its technical list, which **MUST NOT** gain props that show or announce text; in the Engine purity rule, add dynamic `import()` and `require` to what is forbidden.
- `ARCHITECTURE.md`, `docs/architecture/modules.md`: not needed — they name the purity guard without describing how it works.
- `AGENTS.md`: not needed — no workflow change.
- `PROGRESS.md`: remove the "Heuristic guards" open item, add the session entry, and archive the oldest session if the log exceeds five.

## Product Rules Impact

- Heuristic Engine deterministic and pure: applies — its guard gets stricter; no Engine code or `ENGINE_VERSION` change.
- All UI text through i18n in ES and EN: applies — its guard gets stricter. New keys: none.
- Ventana gate, Sealed Reasoning, no invented probabilities, on-device Dilemma content, Crisis signals: n.a. — no product code changes.

`CONSTRAINTS.md` rules touched: UI text from `t('key')` in both catalogs; no outside imports or impure globals in `src/engine/`; the full gate before `passing`.

## Implementation Tasks

- [x] Apply negative checks 1-4 to the current guards and record that they pass undetected.
- [x] Rewrite the UI guard. Keep the ten existing self-check cases with their expected results, and add cases for each D2 rule, flagged and not flagged.
- [x] Rewrite the purity guard, with self-check cases for each D3 rule and for comments and strings.
- [x] Run the negative checks against the new guards and revert each one.
- [x] Update the documentation, run `./init.sh`, record the evidence.

Several of the ten existing self-check cases are fragments that parse differently on their own (`title: 'Active',`, `accessibilityLabel={'Close'}`, `tabBarAccessibilityLabel: ...` twice, `options={{ ... }}`). Wrap them in valid code (`({ title: 'Active' })`, `<X accessibilityLabel={'Close'} />`) and keep the expected result.

## Verification Plan

- `npx jest src/i18n/__tests__/no-hardcoded-ui-strings.test.ts src/engine/__tests__/purity.test.ts` passes.
- `git diff --stat origin/main -- app src` lists only the three test files.
- `./init.sh` exits 0 (planning baseline: 140 suites, 2782 tests).
- Flow coverage and device smoke: not needed, because no code that runs in the app changes.

### Negative Checks

Apply each to a real production file, see the guard fail with the right file and line, then revert:

1. A `<Text>` whose literal sits on its own line, in a screen -> UI guard.
2. `caption="Hello"` on a JSX element (the guard does not type-check, so any element works) -> UI guard.
3. `` const load = () => import(`react-native`); `` in `src/engine/lindy.ts` -> purity guard.
4. `const load = () => import('./facts');` in `src/engine/lindy.ts` -> purity guard.
5. `const now = Date.now();` in `src/engine/lindy.ts` and `title: 'Active'` in a screen's options -> each guard still catches what it caught before.

For 1 and 3, also run `npm test` and record its non-zero exit code: it is the gate step that fails.

## Evidence To Capture

- Results of checks 1-4 with the old and the new guards, the exit codes, the diff stat, and the `./init.sh` exit code with suite and test totals.

## Validator Checklist

- [ ] Both guards use the TypeScript AST for every check; no regex over source lines remains.
- [ ] Unknown JSX props fail by default, and `TECHNICAL_PROPS` contains only the names in D2.
- [ ] The ten original UI self-checks keep their expected results; nothing was relaxed beyond D4.
- [ ] Negative checks fail as described and are reverted; no production file has a diff.
- [ ] `CONSTRAINTS.md`, `PROGRESS.md` and `feature_list.json` are correct; `./init.sh` passes.
