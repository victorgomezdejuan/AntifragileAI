# Archived session 040

Verbatim text moved from `PROGRESS.md` on 2026-12-17 (session 045).

### Session 040

- Date: 2026-12-15
- Goal: `full-cycle-integration-test` (implementer; spec `docs/specs/full-cycle-integration-test.md`, D1–D6; branch `feature/full-cycle-integration-test`, `feature-flow`).
- Done: new test `src/__tests__/full-cycle.test.tsx` (full cycle through the UI, `describe.each` ES/EN with hand-written literals, spy on `systemClock.now` over a `FixedClock`, day 14 and day 30 at their exact boundaries, notifications and database read only); emulator walkthrough ES/EN with 22 screenshots and an index in `docs/evidence/full-cycle-integration-test/`; docs `ARCHITECTURE.md` (Time), `docs/risks-and-open-questions.md` (E2E tool deferred, D4) and `docs/technical-discovery.md`. No product changes. Session 035 archived in `docs/progress/sessions-035.md`.
- Verification run: the test 3 times in a row (2/2); `./init.sh` exit 0 (106 suites / 1945 tests); the spec's negatives N1–N5 run and reverted (2/2/2/2/1 failures). Details in `feature_list.json`.
- Deviations: D6 not applied (`delete-all-data.test.tsx` passes today). The first tap after the notifications permission dialog did not reach the app on the emulator (repeated; only affects the manual walkthrough).
- Unresolved risks: D4 pending human review; iOS unverified; `delete-all-data.test.tsx` keeps breaking from 2026-12-20 (out of scope, see Open items).
- Validation: 2026-12-15 validator (independent) accept — test 2/2, `./init.sh` exit 0 (106 suites / 1945 tests), negatives N3, N4 and N5 re-run; D4 pending human review. Evidence in `docs/evidence/full-cycle-integration-test/evidence.md`.
- Next step: review and merge the PR; fix `delete-all-data.test.tsx` before 2026-12-20.
