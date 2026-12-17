# Archived session 043

Verbatim text moved from `PROGRESS.md` on 2026-12-17 (session 048).

### Session 043

- Date: 2026-12-17
- Goal: `ci-gate` (implementer; spec `docs/specs/ci-gate.md`, D1–D5; branch `feature/ci-gate`, `feature-flow`).
- Done: `.github/workflows/ci.yml` (workflow `CI`, job `gate`, PR + push on `main`, `contents: read`, Node from `engines.node`, typed routes regenerated with `npx expo customize tsconfig.json` and checked before typecheck); `init.sh` runs the same typegen step; guard `scripts/__tests__/ci-workflow.test.ts`; docs `ARCHITECTURE.md`, `CONSTRAINTS.md` (parity rule), `AGENTS.md`. "Typed routes" open item closed. Session 038 archived in `docs/progress/sessions-038.md`.
- Verification run: `./init.sh` exit 0 twice (107 suites / 1955 tests, the first from deleted `.expo/types`); clean-clone run of the workflow steps with `CI=1` green (npm test with `--maxWorkers=3`); actionlint 0 errors; negatives N1–N7 run and reverted. Details in `feature_list.json`.
- Unresolved risks: Jest first-test timeouts under full local parallelism (5 of 7 runs, see Open items) may make CI flaky; required check is a human step.
- Remote CI (orchestrator, 2026-12-17, draft PR #45): run 50015296032 green (Node v26.13.1 from `engines.node`, 107 suites / 1955 tests); R1 wrong route (`app/settings.tsx:18`) -> run 50016076044 failed at Typecheck (TS2345), `git revert` -> run 50016392916 green.
- Validation: 2026-12-17 validator (independent): accept — remote runs re-checked with `gh run view` (green, Typecheck failure on the wrong route, green after revert, green on HEAD), `./init.sh` from a missing `.expo/types` exit 0, guard mutations N2–N4 + secrets fail as expected; evidence archived in `docs/evidence/ci-gate/evidence.md`. Follow-ups suggested: upper bound for `engines.node` (or `.nvmrc`); Jest first-test timeout fix.
- Next step: merge PR #45 (and #44, renumbering one of the two session-043 entries on merge); then the next ready phase 1 feature.
