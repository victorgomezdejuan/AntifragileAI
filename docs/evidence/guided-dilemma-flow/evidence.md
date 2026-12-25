# Evidence: guided-dilemma-flow

Writing a Dilemma, its Facts and its Evaluation are guided in steps. Status: `accepted`. Spec: `docs/specs/guided-dilemma-flow.md`.

The independent validation line stays in `feature_list.json`.

## Requested verification

- Unit tests: guided text composed and split back without loss; every question in exactly one step; Facts without the status quo
- Flow tests in ES and EN: one alternative by default, save and go to the Facts, automatic analysis and retry after an error, status quo added and removed, Evaluation steps, commit of a status quo without Facts blocked
- Emulator check with the deployed proxy: the whole flow without vertical scrolling, swiping and the on-screen keyboard
- ./init.sh passes

## Recorded evidence

- 2026-12-24 implementer: ./init.sh exit 0 (159 suites / 3301 tests), after the repair.
- 2026-12-24 emulator (Medium_Phone_API_36.1, Expo Go, deployed proxy, fictitious Dilemmas): ES and EN, editor, automatic analysis, Facts and Evaluation at the default font size without vertical scrolling; in EN also swiping, the on-screen keyboard and a status quo without Facts blocked in the commitment. Screenshots in docs/evidence/guided-dilemma-flow/.
- 2026-12-24 validator (independent): revise. F1 going back from the Facts and saving deleted the Options added from the AI; F2 two quick taps opened the Facts twice; F3 the note on I don't know was lost; F4 inaccurate copy and docs. Repaired: the editor reloads on focus unless it has unsaved changes, one save or navigation at a time, five new flow tests.
- Not verified: TalkBack, large font sizes, small screens, iOS.
- 2026-12-24 implementer, after the accept: the notice shown when editing an Evaluated Dilemma also covers saving without Options (validator L1); a test for "unsaved changes are never overwritten" (L3), which fails when the load always overwrites. ./init.sh exit 0 (159 suites / 3302 tests).
- 2026-12-24 emulator, after the repair (EN, deployed proxy, fictitious Dilemma): Option proposed by the AI added to the Draft, back to the editor, and it is there. The other emulator checks and the ES screenshots predate the repair, which changes no layout except the note about "I don't know".
- Known limit (validator L2): typing in the editor before its reload finishes, just after going back from the Facts, keeps the old Options. Reproduced only by holding the database read open.

## Screenshots

- `es-editor.png`: the four steps of a new Dilemma.
- `es-facts.png`: the Facts steps.
- `es-evaluation.png`: the summary of the Facts and the six Evaluation steps.
- `en-back-from-facts.png`: the Option added from the AI, back in the editor.
