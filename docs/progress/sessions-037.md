# Archived session 037

Verbatim text moved from `PROGRESS.md` on 2026-12-16 (session 042).

### Session 037

- Date: 2026-12-14
- Goal: `review-reminder` (implementer; spec `docs/specs/review-reminder.md`, D1–D7; branch `feature/review-reminder`, `github-flow` worktree).
- Done: `CONSTRAINTS.md` before the code (rule for `syncReviewReminders` and the single navigation hook); `src/review/reminders.ts` (`syncReviewReminders`, `buildReviewReminder`, `parseReviewReminderData`, prefix `review-`, channel `review`) and export; `src/navigation/useReminderNavigation.ts` (dispatch by `kind`) in `_layout`, `useCheckinReminderNavigation` removed; calls on startup, `CommitCanicaScreen`, `BlindReviewScreen` and `BlindReviewListScreen`; ES/EN i18n keys; tests `src/review/__tests__/reminders.test.ts` (24, simulated clock) and `src/__tests__/review-reminder.test.tsx` (6, `renderRouter`), new case in `deleteAllData.test.ts`; docs (`ARCHITECTURE.md`, `modules.md`, `domain-model.md`, `risks-and-open-questions.md`).
- Verification run: `./init.sh` exit 0 (97 suites / 1852 tests); negatives 1–9 run and reverted (identical tree sha1); Android emulator walkthrough ES/EN (alarms at exactly +14 d and +30 d, notification `review-1`/`review-2` with the content-free template; screenshots in `docs/evidence/review-reminder/`). Details in `feature_list.json`.
- Deviation: three existing tests used `review-*` as a "foreign" id or `kind: 'review'` as "invalid" (`checkin-reminders.test.tsx`, `blind-review-record.test.tsx`, `delete-all-data.test.tsx`); they now belong to this feature, so they were changed to `other-*`/`kind: 'otro'` with the same intent (the spec asked for "no assertion changes" in `checkin-reminders`, which was not literally possible). In `delete-all-data.test.tsx` and `blind-review-record.test.tsx` the assertion for the feature's own `review-<id>` was also added.
- Unresolved risks: D2, D3, D5 and D7 pending human review in the PR; tapping the notification was not verified on device (Expo Go) and iOS is unverified; `expectNothingDeleted` in `delete-all-data.test.tsx` depends on the real date (the Decision seeded at `FIXED_NOW` stops being eligible after 2026-12-20, this already happened with `checkin-<id>`).
- Validation: 2026-12-14 validator (independent) **accept** — `./init.sh` exit 0, negatives N1/N2/N3/N7/N8 re-run and reverted, screenshots and dumpsys consistent; fixture renaming accepted as a justified deviation. Evidence archived in `docs/evidence/review-reminder/evidence.md`.
- Next step: publish the PR (`github-flow` orchestrator); next feature `overconfidence-index` (planner).
