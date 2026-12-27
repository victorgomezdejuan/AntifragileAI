# Archived session 071

Verbatim text moved from `PROGRESS.md` on 2026-12-27 (session 076).

### Session 071

- Date: 2026-12-23
- Goal: compare crisis signal detectors (local patterns, LLM flag, `jev`) before proposing any change (tooling), then plan `crisis-second-detector` (spec only).
- Done: `scripts/crisis-eval.mjs`, `scripts/crisis-eval/` (synthetic ES/EN set, metrics, guide) and its tests. No app or proxy change. Session 066 archived in `docs/progress/sessions-066.md`.
- Verification run: `--only local` on the 100 cases; `llm` and `jev` only against a simulated provider; `./init.sh` exit 0 (155 suites / 3182 tests).
- Live run by the owner, same day: both providers' responses are read correctly; figures in the open items.
- Next step: review `docs/specs/crisis-second-detector.md` (Q1–Q3) and the labels; then implement it with `feature-flow`.
