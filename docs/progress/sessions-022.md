# Archived session log (022)

Verbatim copy of session 022 from `PROGRESS.md` (2026-12-08), archived on 2026-12-09 when the log exceeded 5 sessions (integration of `llm-explanations` with `main` after PR #24). Risks that remain open are consolidated in `PROGRESS.md`, section "Open items and risks".

### Session 022

- Date: 2026-12-08
- Goal: `llm-proxy-extraction` (implementer; spec `docs/specs/llm-proxy-extraction.md`, D1–D14; `github-flow` worktree, issue #12).
- Done: strict shared contract and validator in `src/llm/extraction/` (no numeric fields or extra keys), HTTPS client `requestExtraction` and mapping `toOptionFactsAnswers` (LLM `null` = unanswered) in `src/llm/`; platform-independent proxy in `proxy/` (forced tool use `record_extraction`, ES/EN prompt with the twelve facts, in-memory rate limiting, logs only `ProxyLogEvent`, errors with a code). Messages API fixtures written by hand. Docs: `ARCHITECTURE.md`, `modules.md`, `CONSTRAINTS.md` (client exception + 3 rules), `technical-discovery.md`, `proxy/README.md`. Closes the obligations for the prompt and the encryption/no-logging notice.
- Verification run: `./init.sh` exit 0 (41 suites / 870 tests); `npx jest src/llm proxy/__tests__` 9 suites / 178 tests; 9 negative checks from the spec run and reverted (all fail where they should; identical tree); greps for `console.` and for the key. No network or real key. Details in `feature_list.json`.
- Unresolved risks: deployment and adapter pending; rate limiting per instance; real extraction quality unmeasured (no key: the fixtures are handwritten). Session log with 6 entries: 016 is not archived on this branch to avoid clashing with the parallel worktrees (pending for the next session on `main`).
- Validation: independent validator ACCEPT (2026-12-08): `./init.sh` 41 suites / 870 tests, negative checks N1, N2, N4, N5, N6, N7, N9 re-run; evidence in `docs/evidence/llm-proxy-extraction/evidence.md`.
- Next step: `evaluation-screen` (or `llm-facts-prefill` once its dependencies are `accepted`).
