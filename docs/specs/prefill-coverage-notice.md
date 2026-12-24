# Feature Implementation Spec: The Facts form says how much the AI answered

## Source Feature

- `id`: prefill-coverage-notice
- `area`: intake
- `depends_on`: `llm-facts-prefill` (accepted)
- `source`: user report, 2026-12-24: "when I ask the app to fill the facts with AI, they are not prefilled"

## Goal

After "Pedir análisis" (Request analysis), the form says how many questions the AI answered and, when they are few, what to add to the Dilemma's text.

The analysis was working: the LLM leaves a fact `null` unless the text clearly supports it, and short texts support none. The form still said "Respuestas propuestas por la IA a partir de tu texto" with 0 of 18 answers. Fictitious Dilemmas sent to the deployed proxy on 2026-12-24 (own Option / status quo): one sentence 0 / 0 answers, three sentences 0 / 0, a detailed text 11 / 5.

## Decisions

- **D1 — What is counted**: `prefillCoverage` counts the applicable questions of the Options that were blank, matched or not. Options the user had answered are never counted, so their answers are not attributed to the AI. In the usual case (everything blank) it equals the progress in the footer.
- **D2 — Three notices**, replacing the D12 notice of `llm-facts-prefill`: `applied` ("N de M preguntas"), `textsOnly` (only the optional L_max or Upside texts) and `none`. All three speak of "this analysis", and `textsOnly` and `none` of the Options that were blank: when the request is repeated with some Options already answered, the notice reports only the ones still blank and must not say that the text answers nothing.
- **D3 — Suggestion** below half of the questions (`isLowCoverage`): what to add to the text. Half is a presentation choice, not a domain rule.
- **D4 — Fixed at the time of the analysis**: later answers from the user do not change the notice. A new request clears it. If the user answered every Option while it was running, there is no notice.
- **D5 — The prompt does not change**: `null` is still better than a guess, because the Facts feed the Heuristic Engine. No proxy change and no deployment.
- The count is a number of answers, not a confidence or a probability.

## Out of scope

Marking each prefilled question; changing the extraction prompt; keeping the prefilled answers when going back to the draft.

## Verification

- Unit: counts with blank, unmatched and user-answered Options; texts reported apart; the half limit.
- Flow, ES and EN: the three notices, the suggestion shown or hidden, cleared on a retry, a repeated request, every Option answered during the analysis, unchanged when the user answers afterwards; nothing written or evaluated.
- Emulator with the deployed proxy: a short and a detailed Dilemma.
- `./init.sh`.
