# Evidence: llm-facts-prefill

The app prefills the Facts form with the LLM extraction. Status: `accepted`. Spec: `docs/specs/llm-facts-prefill.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-09 when the feature was accepted. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. The screenshots are in this same folder.

## Requested verification

- Test with a mocked proxy: success prefills, error opens an empty form
- Test: it never evaluates without user confirmation

## Recorded evidence

- 2026-12-09 implementer: ./init.sh exit 0 — feature_list OK, typecheck, lint (0 warnings) and 55 suites / 1020 tests green (baseline 50/955).
- Focused: npx jest src/llm src/intake/__tests__/prefill.test.ts src/__tests__/facts-prefill.test.tsx src/privacy proxy/__tests__ -> 15 suites / 249 tests green.
- renderRouter flow src/__tests__/facts-prefill.test.tsx (17 tests, mocked proxy with setExtractDilemma): sc. 1 success prefills (null = unanswered, never 'No lo sé'; base stays draft, facts_confirmed_at NULL, 0 option_facts); sc. 2 network/timeout/rate_limited/invalid_response/server_error leave the form empty with their warning and retry prefills, and an off-schema body through the real requestExtraction with a fetchFn double -> generic warning; sc. 3 does not navigate or write after the prefill, leaving asks '¿Salir sin guardar?' and does not write, only 'Confirmar Hechos' evaluates; sc. 4 does not overwrite (on screen and with saved answers); sc. 5 partial match with warning; sc. 6 proposals -> 'Añadir al Borrador' saves only the selected ones and prefills without a second call, and without proposals -> warning; sc. 8 no endpoint -> generic warning without fetch; evaluated without card; sc. 9 EN; privacy (console/AsyncStorage/route without content). global.fetch never called.
- Unit: src/intake/__tests__/prefill.test.ts (25: normalized matching, does not overwrite, partial, not by position, proposals, requestPrefill without writes, crisis exposed, draft only, addProposedOptions), src/llm/__tests__/{gateway,installationToken,config}.test.ts (sc. 7 token generated/stored/Bearer/reused/deleted by deleteAllData/regenerated; sc. 8 not_configured without fetch; http:// -> insecure_endpoint; AsyncStorage failure -> token_unavailable), deleteAllData.test.ts seeds and checks antifragile.installationToken.
- Negatives (apply, watch fail, revert; tree identical by sha256 of git diff+status): 1 navigate to /evaluation after the prefill -> 12 failures in facts-prefill; 2 null->'unknown' -> 2 failures; 3 without the blank-Option condition -> 3; 4 error without warning -> 8; 5 match by position -> 6; 6 token key without the antifragile. prefix -> 3 (token, gateway, deleteAllData); 7 fetch( in gateway.ts -> 1 (llm-boundaries); 8 console.log of the result in requestPrefill -> 1 (flow privacy).
- npx expo install expo-crypto -> ~58.0.9; npx expo-doctor 19/20 (same pre-existing patch drift; expo-crypto aligned). npm audit with no attributable changes (expo-crypto has no dependencies).
- Android device smoke (Medium_Phone_API_36.1 + Expo Go, Metro 8082, stopped afterwards): Draft with Option -> Facts -> card 'Análisis de tu texto' -> 'Pedir análisis' -> generic warning (no endpoint configured) and form 0/16; Draft without Options -> card visible and same warning; EN 'Request analysis' -> 'The analysis is not available right now…'. Screenshots in docs/evidence/llm-facts-prefill/. Not verified: real success (no proxy deployed), airplane mode (without an endpoint the result is identical: not_configured before the network), iOS, and an automated test of 'Confirmar Hechos' disabled during the analysis (I5 of the spec).
- 2026-12-09 validator (independent): ACCEPT. ./init.sh exit 0 (55 suites/1020 tests); negatives 1/2/3 re-run (12/2/3 failures) and reverted with identical tree; I5 checked by code review (disabled={saving || running} and guard in confirm()); Product Rules Gate and security checklist clean. Not verified: success with a real proxy, iOS.
