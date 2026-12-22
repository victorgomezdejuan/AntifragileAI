# Archived session 059

Verbatim text moved from `PROGRESS.md` on 2026-12-21 (session 064).

### Session 059

- Date: 2026-12-20
- Goal: `calibration-by-exposure` (implementer; spec `docs/specs/calibration-by-exposure.md`, D1–D8; D2/D5/D6/D7 [human review]; branch `feature/calibration-by-exposure`, `feature-flow`).
- Done: docs first (`CONTEXT.md` Exposure summary, `docs/domain-model.md`, `CONSTRAINTS.md` shield/reader/Downside Check/presentation rules, `ARCHITECTURE.md` boundary), then the widened reader `listRevealedCalibrationSamples` (class, chosen Option, safely parsed sealed Facts, loss, benefit), pure `src/calibration/exposure.ts`, `loadCalibration` per-class index and exposure (Downside Check via `@/review`), closed `CalibrationView` with `byClass`/`exposure`, `ExposureCard` and `ClassBreakdownCard`, ES/EN copy; new tests `src/calibration/__tests__/exposure.test.ts` and `src/__tests__/calibration-by-exposure.test.tsx`; `docs/architecture/modules.md`, `DESIGN.md`, `docs/risks-and-open-questions.md`. No migration (v11), no Engine change. Session 054 archived in `docs/progress/sessions-054.md`.
- Verification run: focused spec command (22 suites / 406 tests) green; negatives N1–N8 failed as expected and were reverted (git diff --stat and status identical); `./init.sh` exit 0 (130 suites / 2684 tests); Android emulator (Expo Go) ES/EN walkthrough with one real record + reveal (device date +31 d, `auto_time` restored, font scale restored to 1.0), 5 screenshots. Details in `feature_list.json` and `docs/evidence/calibration-by-exposure/evidence.md`.
- Skipped: iOS (no macOS); EN exposure card at font scale 1.0 (covered at 1.3 and by the EN flow test); legacy and Canica rows on device (no such data; covered by tests).
- Unresolved risks: see open items (D2/D5/D6/D7 for human review).
- Validation: validator (independent) accept: `./init.sh` 130 suites / 2684 tests; negatives N1/N2/N3/N7 re-applied and reverted; DTO exact keys, no %, ES/EN, sealed Facts not exposed. Non-blocking: `calibration.ts` imports from the `@/review` index; Actual Loss relies on the DB CHECK.
- Next step: `review-process-reflection` (planner).
