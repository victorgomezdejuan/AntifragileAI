# Archived session 044

Verbatim text moved from `PROGRESS.md` on 2026-12-17 (session 049).

### Session 044

- Date: 2026-12-16
- Goal: `dependency-maintenance` (implementer; spec `docs/specs/dependency-maintenance.md`; branch `feature/dependency-maintenance`, `feature-flow`).
- Done: `npx expo install --fix` aligned the 10 drifted packages with SDK 58 (expo ~58.1.4, expo-router ~58.1.1, react-native 0.88.2, react-native-screens ~4.31.0, jest-expo ~58.0.17 and 5 expo-* patches); the `expo-status-bar` config plugin it auto-added to `app.json` was reverted (no-op without props, outside the spec's scope). `npm audit fix` (no `--force`) fixed the critical `cross-spawn` and high `ws` findings in the lockfile only; no `overrides`. The 22 residual moderate findings (`minimatch`, `glob`; dev/build-time) are triaged in `feature_list.json` and listed in Open items.
- Verification run: before/after `expo install --check` (outdated → up to date), `expo-doctor` 19/20 → 20/20, `npm audit` 31 (1 critical, 1 high) → 22 (moderate only); `./init.sh` exit 0 (106 suites / 1945 tests); `npx expo export --platform android` exit 0; negatives N1–N3 (N1/N2 as written are no-ops because the checks read installed versions; variant with the baseline lockfile + `npm ci` fails 19/20 as expected, restored with identical md5); Android emulator full cycle ES/EN, 30 screenshots in `docs/evidence/dependency-maintenance/`.
- Unresolved risks: residual moderate audit findings (Open items); expo-router 58.1 deprecation warning for `Protected redirectTo` links; iOS unverified. The emulator's Expo Go is left with a revealed EN Decision and the language set to English.
- Validation: 2026-12-16 validator (independent): accept — `./init.sh`, `expo install --check`, `expo-doctor` 20/20, `npm audit --audit-level=high` exit 0 and Android export re-run; N1/N2 deviation accepted; evidence archived in `docs/evidence/dependency-maintenance/evidence.md`.
- Merge: renumbered from 043 to 044 when merging `main` (PR #45, `ci-gate`, took 043 and archived session 038); session 039 archived in `docs/progress/sessions-039.md`.
- Next step: merge PR #44; then the next ready phase 1 feature.
