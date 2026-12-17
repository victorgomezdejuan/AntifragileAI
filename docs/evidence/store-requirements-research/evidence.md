# Evidence: store-requirements-research

App Store and Google Play requirements are known and recorded. Status: `accepted`. Spec: `docs/specs/store-requirements-research.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-17 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file.

## Requested verification

- docs/risks-and-open-questions.md records the App Store and Google Play rules that apply (age rating, health/wellbeing disclaimers, data safety forms, AI content policies) with sources and date
- Every requirement that needs a change in the app is turned into a feature in feature_list.json or marked as not applicable with a reason

## Recorded evidence

- 2026-12-17 implementer: new section "Store Requirements (App Store and Google Play)" in docs/risks-and-open-questions.md (placed before Research Tasks) with 32 SR rows (SR-01..SR-32), D1 columns, access date 2026-12-17 below the table; sources fetched with curl from official Apple/Google pages only (no WebSearch/WebFetch tool in the session); App Review Guidelines show Last Updated October 16, 2026.
- Table check (spec Verification Plan command): "32 rows, 0 bad", exit 0.
- Rows per store: Apple 16, Google 13, Both 3 (each Both row cites one Apple and one Google URL). Per topic (Apple/Google, Both counted in each): T1 1/1, T2 2/2, T3 1/1, T4 2/1 + SR-16 (T4/T6) 1/1, T5 1/1, T6 1/1, T7 1/1, T8 3/3, T9 1/1, T10 3/3, extra 2/0 (SR-28 Apple 5.1.1(ix) developer entity, SR-29 Apple EU DSA trader). Outcomes: change 24, met 5, n/a 3.
- New not_started features (inserted before closed-beta, notes cite SR ids): ai-sharing-consent (SR-14, SR-15), ai-content-reporting (SR-17, SR-18), store-submission-declarations (SR-01, SR-02, SR-04..SR-06, SR-09..SR-11, SR-23..SR-25, SR-27..SR-29, SR-31, SR-32; depends_on privacy-policy-disclaimer, release-build-config). Existing not_started ids mapped in change: outcomes: privacy-policy-disclaimer, release-build-config, closed-beta, llm-proxy-deployment. met: outcomes cite accepted onboarding-disclaimer, crisis-signal-interruption, beta-anonymous-events, delete-all-data.
- D4 exceptions [human review]: Exception 1 applied: ai-sharing-consent, ai-content-reporting and store-submission-declarations appended to closed-beta.depends_on. Exception 2 NOT applied by orchestrator decision (no notes of existing entries edited); the SR table Outcome column is the mapping record for privacy-policy-disclaimer, release-build-config, closed-beta and llm-proxy-deployment.
- node scripts/check-feature-list.mjs: OK (74 features). Every id in a change: outcome is not_started (checked with a script over the table).
- Negative checks (all reverted, cmp identical to the pre-check copies): N1 SR-03 source replaced by https://docs.expo.dev/x/ -> "BAD SR-03", "32 rows, 1 bad", exit 1; N2 SR-02 outcome -> nonexistent-feature -> "BAD SR-02", exit 1; N3 ai-content-reporting depends_on nonexistent-feature -> check-feature-list exit 1 ("depends on nonexistent-feature, which does not exist").
- D5 housekeeping: Research Tasks line now points to the new section (done 2026-12-17); the disclaimer risk row now cites SR-12, SR-13 (also SR-06, SR-14) instead of "may require a linked privacy policy". docs/technical-discovery.md unchanged: the Internal Testing plan stays possible (SR-24).
- ./init.sh exit 0 (107 suites / 1955 tests, same as baseline); no product code, config or dependency changes.
- Conditional rows (depend on store classification or human decisions, all with a source): SR-03, SR-04, SR-06, SR-18, SR-28, SR-29. Not researched: the Google Play equivalent of the EU DSA trader status (noted in SR-29).
- 2026-12-17 validator (independent): accept — table check "32 rows, 0 bad" exit 0; all SR sources on developer.apple.com / support.google.com / developer.android.com; every change: id not_started and met: ids accepted (script); check-feature-list OK (74 features); N1/N2 re-run on scratch copies (BAD SR-03 / BAD SR-02, exit 1); ./init.sh exit 0 (107 suites / 1955 tests); scope docs + feature_list.json only; curl spot-check matched Apple 5.1.2(i), 1.2, 5.1.1(ii), 5.1.1(ix), age ratings, upcoming requirements, TestFlight and Google 13985936, 14151465, 11926878, 14738291, 10787469; privacy rows checked against proxy/logger.ts and the https:// guards in the LLM/telemetry clients. Exception 1 (closed-beta.depends_on) [human review].
