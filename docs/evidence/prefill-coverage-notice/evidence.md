# Evidence: prefill-coverage-notice

The Facts form says how much the AI answered. Status: `accepted`. Spec: `docs/specs/prefill-coverage-notice.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-24 when the feature was accepted. The independent validation line stays in `feature_list.json`.

## Requested verification

- Unit tests: only the Options that were blank are counted; optional texts are not answers
- Flow tests in ES and EN: some, only texts and no answers; the suggestion appears below half; nothing is written or evaluated
- Emulator check with the deployed proxy: a short and a detailed Dilemma
- ./init.sh passes

## Recorded evidence

- 2026-12-24 implementer: ./init.sh exit 0 (156 suites / 3277 tests). Three negative checks failed as expected and were reverted: texts not detected (4 failures), the user's Options counted (2), suggestion always hidden (4).
- 2026-12-24 Emulator (Medium_Phone_API_36.1, Expo Go, ES, deployed proxy, fictitious Dilemma): a one-sentence text shows the texts-only notice and the suggestion with 0/18; the same Dilemma with details shows "15 de 22 preguntas", no suggestion and 15/22 in the progress. Screenshots in docs/evidence/prefill-coverage-notice/. EN only in the flow tests.
- 2026-12-24 validator (independent): revise. F1 a repeated request could say the text answers nothing with AI answers on screen; F2 the D4 branch had no test; F3 D12 of llm-facts-prefill not marked as superseded.
- 2026-12-24 implementer, repair: the none and textsOnly notices speak only of the Options that were blank in this analysis (ES and EN); flow tests for a repeated request and for D4 (it fails if the branch is removed); D2 and the old spec updated. ./init.sh exit 0 (156 suites / 3279 tests). es-short-text.png predates this wording: the layout is the same, the first sentence of the notice is not.

## Screenshots

- `es-short-text.png`: one-sentence Dilemma. Taken before the repair: the first sentence of the notice has changed since.
- `es-detailed-text.png`: the same Dilemma with details.
