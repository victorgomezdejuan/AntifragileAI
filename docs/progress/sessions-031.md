# Archived session 031

Verbatim text moved from `PROGRESS.md` on 2026-12-14 (session 036).

### Session 031

- Date: 2026-12-11
- Goal: `active-decisions-list` (implementer; spec `docs/specs/active-decisions-list.md`, D1–D11; branch `feature/active-decisions-list`, in parallel with `blind-review-record`).
- Done: module `src/tracking/` (`deriveValidity`, `listActiveDecisions` with the closed DTO `ActiveDecisionSummary`, `countByValidity`; `ActiveDecisionsScreen`, `ActiveDecisionCard`, `ValidityFilter`); `decisionRepository.listByStatus` (read-only); `app/(tabs)/active.tsx` replaces the placeholder; i18n `activeDecisions.*` ES/EN; `navigation.test.tsx` uses `/calibration` as the placeholder (D11). Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (1 rule extended, 1 new), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D11 in Decided).
- Verification run: `./init.sh` exit 0 (80 suites / 1535 tests, +31); negative checks N1–N6 run and reverted (identical tree hash); walkthrough on the Android emulator ES/EN (screenshots in `docs/evidence/active-decisions-list/`). Details in `feature_list.json`.
- Unresolved risks: D3 (chosen Option and Dilemma text visible) and D4 (Barbell bar in Active) pending human review in the PR; Ventana, Aging/Stale and Barbell in Active only by tests (on a device only Fresh occurs until `assumption-checkin`); N+1 queries per Decision (accepted for the MVP); iOS unverified. Possible conflict with `blind-review-record` in `PROGRESS.md`, `feature_list.json`, i18n and docs. The emulator's Expo Go keeps a fictitious committed Dilemma ("Pruebo un curso de ceramica?") and the app language set to English. Log with 8 sessions (024–031): archiving postponed until the merge, as in previous sessions, to avoid clashing with parallel branches.
- Validation: 2026-12-11 validator (independent) accept — ./init.sh exit 0 (80 suites / 1535 tests), negative checks N1–N4 and N6 re-run; evidence in `docs/evidence/active-decisions-list/evidence.md`.
- Next step: review and merge the `active-decisions-list` PR; then `blind-review-record`.
