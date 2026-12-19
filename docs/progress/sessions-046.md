# Archived session 046

Verbatim text moved from `PROGRESS.md` on 2026-12-19 (session 051).

### Session 046

- Date: 2026-12-17
- Goal: `release-build-config` (implementer; spec `docs/specs/release-build-config.md`, D1–D9; branch `feature/release-build-config`, `feature-flow`).
- Done: `npx expo install expo-dev-client`; `app.json` identity `com.antifragileai.app`, `ios.privacyManifests`, `ios.config.usesNonExemptEncryption: false`, adaptive icon background `#10141a` (template background PNG removed), splash `imageWidth: 200`; `eas.json` (remote versioning, 4 profiles, iOS `image: latest`); deterministic `scripts/generate-app-assets.mjs` and regenerated PNGs; guard `scripts/__tests__/release-config.test.ts` (19 tests); docs `docs/release-builds.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md` (4 rules), `AGENTS.md`, `DESIGN.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md` (SR-10/25/26/30), feature-spec skill Expo Go command (`--go`). Session 041 archived in `docs/progress/sessions-041.md`.
- Verification run: guard 19/19; negatives N1–N8 failed as expected and were reverted (hashes checked); `expo config` public/introspect, `expo install --check` up to date, `expo-doctor` 20/20, `expo export` android+ios exit 0; generator SHA-256 identical across two runs and the committed files; `./init.sh` exit 0 (108 suites / 1974 tests). Details in `feature_list.json`.
- Deviation: the generator check compares decoded pixels, not compressed bytes (Chromium zlib may differ across Node versions/CPUs); recorded in the spec.
- Status: first set to `blocked` (item 3, device builds + ES/EN walkthrough, needs human steps H1–H4); then, by user decision (2026-12-17), item 3 was moved to `device-verification-pass` (notes in both entries; H1–H4 stay in `docs/release-builds.md`) and the feature set to `passing` on items 1, 2 and `./init.sh`. `node scripts/check-feature-list.mjs` OK and `./init.sh` re-run after the move.
- Validation: 2026-12-17 validator (independent): accept — `./init.sh` (108 suites / 1974 tests), guard 19/19, negatives N1/N3/N4/N5a/N5b/N7a, generator byte-identical re-runs, `expo config --type introspect`, lockfile and the item-3 move checked. Evidence archived in `docs/evidence/release-build-config/evidence.md`.
- Next step: review and merge the PR; next feature in order `device-verification-pass` (needs EAS account and device builds, human steps H1–H4 in `docs/release-builds.md`).
