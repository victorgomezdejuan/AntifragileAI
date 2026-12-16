# Archived session log (020)

Verbatim copy of session 020 from `PROGRESS.md` (2026-12-02), archived on 2026-12-09 when the log exceeded 5 sessions. Risks that remain open are consolidated in `PROGRESS.md`, section "Open items and risks".

### Session 020

- Date: 2026-12-02
- Goal: `facts-manual-form` (implementer; spec `docs/specs/facts-manual-form.md`, D1–D10, Q8 decided).
- Done: migration v2 (`option_facts` with CHECK and cascade, `dilemma.facts_confirmed_at`, triggers `option_facts_sealed_update`/`_delete`); `saveDraft` updates Options in place by id (Q8) and voids the confirmation; service `src/intake/facts.ts` (conditional applicability, required questions with "No lo sé" -> `null`, `confirmFacts` in a transaction only in `draft`, `loadConfirmedFacts` for `evaluation-screen`); UI `FactsForm`/`FactQuestion`, protected route `/facts/[id]`, "Hechos" section in the editor and `HECHOS CONFIRMADOS` chip in Intake; i18n ES/EN. Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md` (3 rules), `docs/domain-model.md`. Sessions 014–015 archived in `docs/progress/sessions-014-015.md`.
- Verification run: `./init.sh` exit 0 (32 suites / 692 tests); 8 negative checks from the spec run and reverted (all fail where they should; identical tree); walkthrough on the Android emulator in airplane mode (screenshots in `docs/evidence/facts-manual-form/`). Details in `feature_list.json`.
- Unresolved risks: long form (up to 6 Options x 12 questions) pending validation with users; renaming an Option until its meaning changes keeps its Facts (mitigated: they must be reconfirmed); offline cold start unverified (Expo Go).
- Validation: independent validator ACCEPT (2026-12-02): `./init.sh` 32 suites / 692 tests, negative checks N1, N2, N4, N5 re-run; evidence in `docs/evidence/facts-manual-form/evidence.md`.
- Next step: `evaluation-screen`.
