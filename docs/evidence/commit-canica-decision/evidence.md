# Evidence: commit-canica-decision

The user commits a Canica as a Decision. Status: `accepted`. Spec: `docs/specs/commit-canica-decision.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-09 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. Emulator screenshots are in this same folder.

## Requested verification

- Gate tests: rejects 1 or 5 Assumptions, none Key or without Criterion
- Test: the Sealed Reasoning cannot be edited after the commit

## Recorded evidence

- 2026-12-09 implementer: ./init.sh exit 0 — feature_list.json check, typecheck, lint and 58 suites / 1084 tests green (base 55 / 1020).
- Focused (spec): npx jest src/decision src/db src/__tests__/commit-canica.test.tsx src/__tests__/evaluation-screen.test.tsx -> 10 suites / 169 tests green.
- Service gate (src/decision/__tests__/commit.test.ts, 46 tests): 1 and 5 Assumptions -> assumptions_count; none Key -> assumption_key_missing; empty/whitespace Criterion -> criterion_empty; criterion_too_long, confidence_missing, confidence_invalid (-1, 101, 50.5), assumption_empty, assumption_too_long, option_missing, option_not_in_dilemma; in all of them nothing is written (identical table snapshot). Ventana -> DecisionNotCommittableError(not_canica); draft/discarded/committed/nonexistent id -> not_evaluated; Facts reconfirmed or Dilemma discarded between the load and the transaction -> not_evaluated and ROLLBACK; atomicity (failure inserting an Assumption or Review) -> no Decision and Dilemma evaluated; two simultaneous commits -> one wins.
- Immutable Sealed Reasoning (commit.test.ts): UPDATE of 9 sealed columns of decision and of text/weight of assumption abort with sealed_reasoning_immutable; scheduled_for immutable; confirmFacts/saveDraft/discardDilemma throw and change nothing; option_facts/option/dilemma.text do not change. Sealing = loadConfirmedFacts + full evaluate() + ENGINE_VERSION; Review scheduled_for = committed_at + 30*DAY_MS.
- renderRouter flow (src/__tests__/commit-canica.test.tsx, 14 tests): happy commit from the Evaluation with a database check; committed state without Criterion/Confidence/Assumptions; Back to Intake and Back -> /; first-code errors in the UI, Remove disabled with 2 and Add hidden with 4; Ventana without button and with note, /commit/<id> unavailable; abc/0/999, draft/discarded/committed unavailable; Evaluation and Facts of a committed one unavailable; disclaimer gate; full EN; no fetch and no content in console/AsyncStorage. evaluation-screen.test.tsx: button only with Canica. transaction.test.ts (3) and repositories.test.ts (markCommitted).
- Negatives (run and reverted with an identical file by hash; same git diff --stat): N1 without canica check -> 2 fail; N2a minimum 1 -> 2; N2b maximum 5 -> 1; N3 without Key check -> 2; N4 without status=evaluated in markCommitted -> 3; N5 without facts_confirmed_at -> 2; N6 markCommitted outside the transaction -> 4; N7 without queue in withTransaction -> 3; N8 Criterion visible after committing -> 1; N9 button also with Ventana -> 3.
- Typed routes regenerated with Metro (npx expo start --port 8082; .expo/types/router.d.ts includes /commit/[id]) and tsc green; Metro and emulator stopped when finished.
- Android emulator (Medium_Phone_API_36.1 + Expo Go, Expo Go data cleared with pm clear because the emulator database was v3 from another branch): ES and EN — Canica Evaluation with Commit Decision, form with error (no Key / empty Assumption), successful commit, Decision committed state, hardware Back and Back to Intake lead to Intake without the Dilemma; Ventana with the note and no button. Screenshots in docs/evidence/commit-canica-decision/ (es-01..04, es-03b, en-01..04). iOS unverified.
- No migration (D4): schema stays at v2; no new store (D10), deleteAllData unchanged.
- 2026-12-09 validator (independent): accept — ./init.sh exit 0 (58 suites / 1084 tests); negatives N1, N3, N4, N7 and N8 re-run (2/2/3/3/1 failures, matching what was recorded) and reverted with identical hash and same git diff --stat; product rules gate and security checklist clean; schema v2, no new store; emulator reviewed through screenshots, not re-run.
