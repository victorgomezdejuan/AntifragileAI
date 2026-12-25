# Feature Implementation Spec: Guided Dilemma flow

## Source Feature

- `id`: guided-dilemma-flow
- `area`: intake
- `source`: owner request, 2026-12-24 (six UX points)

## Goal

Writing a Dilemma, answering its Facts and reading its Evaluation take less effort: one alternative by default, guidance on what to write, no detour through Intake, a few questions per screen, the AI analysis without a button, and steps instead of long scrolling screens.

## Decisions

- **D1 — One alternative**: a new Dilemma starts with one empty Option row; "Add Option" still allows up to 5.
- **D2 — Guided text**: the editor has four steps (situation, alternative, what is at stake, ties and people). The optional boxes ask for what the Facts need. They are stored as one text with headings in the Dilemma's language, so there is no migration and the LLM, the crisis gate and the 2000 limit work as before. Any text the headings do not reproduce exactly stays whole in the first box.
- **D3 — Straight to the Facts**: "Complete Facts" is available on every step; it saves what is pending and opens the Facts over the Draft, so back returns to the Draft.
- **D4 — Automatic analysis**: requested once each time the Facts form of a Draft with blank Options is opened. The progress is shown alone, with "Answer without waiting"; a button appears only to retry after an error. It reverses D1 of `llm-facts-prefill`. The editor says before leaving it that the text is sent. An Evaluated Dilemma is not analyzed again.
- **D5 — The status quo's Facts are optional**: they are not needed to classify an alternative. Left out of the Engine input, never passed as unknown (that would make every Dilemma a Ventana by doubt). What is lost without them: Iatrogenics (R8), the status quo in Optionality (R7), the Ruin of doing nothing, and committing to it. The summary, the Evaluation and the commitment say so and offer adding them.
- **D6 — Steps**: `StepPager`, by swiping or with Previous/Next. Vertical scrolling stays only as a fallback (large font, keyboard).
- **D7 — Suggestions are not unsaved work**: leaving the Facts form only asks if the user changed something.
- **D8 — Crisis**: a Dilemma with a crisis signal shows the help resources on opening its Facts, because the analysis is requested there. No gate is removed.

## Out of scope

- The commitment form is not split into steps.
- The consent before sending content (`ai-sharing-consent`).
- Engine rules, prompts, proxy and schema.
