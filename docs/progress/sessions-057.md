# Archived session 057

Verbatim text moved from `PROGRESS.md` on 2026-12-21 (session 062).

### Session 057

- Date: 2026-12-20
- Goal: `canica-experiment-framing` (implementer; spec `docs/specs/canica-experiment-framing.md`, D1–D11 recommended defaults; D1/D5/D6/D7 [human review]; branch `feature/canica-experiment-framing`, `feature-flow`).
- Done: docs first (`CONTEXT.md`, `docs/domain-model.md`, `CONSTRAINTS.md`), then migration v10 (three nullable `decision.experiment_*` columns, triggers `decision_experiment_shape`/`decision_experiment_sealed`), repository/record, service (`validateExperimentInput`, `experimentToSeal`, crisis scan, Ventana rejection), `ExperimentFields` + screen wiring + template note, reveal DTO and block, ES/EN copy; new tests `src/decision/__tests__/commit-experiment.test.ts` and `src/__tests__/commit-experiment.test.tsx`; schema pins 9 -> 10 and the Barbell `OPCIONAL` count scoped (list in `feature_list.json`); `ARCHITECTURE.md`, `docs/architecture/modules.md`, `docs/risks-and-open-questions.md`. Session 052 archived in `docs/progress/sessions-052.md`.
- Verification run: negatives N1–N8 failed as expected and were reverted (md5 identical); `./init.sh` exit 0 (126 suites / 2588 tests); Android emulator (Expo Go) ES/EN walkthrough with the real on-device v6 -> v10 migration and a real reveal (emulator clock +31 d, restored), 13 screenshots. Details in `docs/evidence/canica-experiment-framing/evidence.md`.
- Skipped: iOS (no macOS).
- Unresolved risks: D7 (the stop rule is hidden until the reveal, so it cannot remind the user during Check-ins; candidate follow-up). EN UI mixes "Canica" (onboarding) and "Marble" (chips, new Experiment copy); not changed beyond this feature.
- Validation: 2026-12-20 validator (independiente): accept — `./init.sh` exit 0 (126 suites / 2588 tests); negatives N1/N3/N4/N5 re-applied and reverted; no leak before the reveal; edited pre-existing tests not weakened. Evidence archived in `docs/evidence/canica-experiment-framing/evidence.md`.
- Next step: `feature-flow` on `review-exposure-outcome`.
