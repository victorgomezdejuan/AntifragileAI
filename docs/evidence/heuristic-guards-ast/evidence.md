# heuristic-guards-ast — evidence

Session 066 (2026-12-22). Spec: `docs/specs/heuristic-guards-ast.md`.

## Verification

- Both guards use the TypeScript AST
- Negative checks: a multi-line JSX literal, a literal in a non-standard prop and a dynamic import in src/engine each fail the gate
- ./init.sh passes

## Evidence

- 2026-12-22 implementer: focused jest of both guards exit 0 (2 suites / 94 tests); npm run typecheck and lint clean. The ten original UI self-check cases keep their expected results (five fragments wrapped in valid code, per spec).
- Old guards (before the change), one probe at a time in real production files: 1 multi-line <Text> Hello in app/settings.tsx, 2 caption="Hello" in app/settings.tsx, 3 import(`react-native`) in src/engine/lindy.ts, 4 import('./facts') in src/engine/lindy.ts -> all undetected (exit 0, 15 tests); 5a Date.now() in lindy.ts and 5b title: 'Active' in app/_layout.tsx -> detected (exit 1).
- New guards, same probes, all exit 1 with only the named guard failing: 1 app/settings.tsx:16: Hello; 2 app/settings.tsx:14: caption="Hello"; 3 src/engine/lindy.ts:107: dynamic import(`react-native`); 4 src/engine/lindy.ts:107: dynamic import('./facts'); 5a src/engine/lindy.ts:107: Date; 5b app/_layout.tsx:104: title: 'Active'.
- npm test with probe 1 and with probe 3: exit 1 each (1 failed / 139 passed suites, 1 failed / 2860 passed tests). Every probe reverted; git status shows no production file.
- git diff --stat origin/main -- app src: only purity.test.ts, no-hardcoded-ui-strings.test.ts and llm-boundaries.test.ts (header comment).
- ./init.sh exit 0 before the repair: 140 suites / 2861 tests. Device smoke and flow coverage not needed (no app code changes).
- Repair after validator REVISE (2026-12-22): the UI guard now follows call/access chains that start from a literal, checks the fallback of ternaries whose true branch ends in a UI name, and accepts #private names; remaining differences with the old guard listed in spec D4. Focused jest exit 0 (2 suites / 113 tests).
- Repair probes, each alone, exit 1 with only the UI guard failing, then reverted (git status shows no production file): R1 title: 'Hello'.trim().toUpperCase() -> app/_layout.tsx:104: title: 'Hello'; R2 title ? title : 'Untitled' -> app/settings.tsx:13: 'Untitled'.
- ./init.sh exit 0 on the final code after the repair: 140 suites / 2880 tests.
- 2026-12-22 validator (independiente): accept after one revise round (chained calls on a literal, ternary fallbacks of UI names and private names restored). Re-ran ./init.sh exit 0 (140 suites / 2880 tests); R1, R2, R3 and negatives 1-5 each exit 1 with the right file and line, all reverted; old vs new guards compared on about 95 snippets; the old UI regexes have 0 matches in the 201 production files, so no detection is lost in current code; no production file changed. One Low finding (D4 wording) fixed on acceptance.
