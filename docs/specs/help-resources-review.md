# Feature Implementation Spec: Help resources are reviewed and cover Latin America

## Source Feature

- `id`: help-resources-review
- `area`: safety
- `depends_on`: `crisis-signal-interruption` (accepted)
- `status`: not_started (at planning time, 2026-12-23)
- `source`: `feature_list.json`

## Goal

A person in crisis in Mexico, Argentina or Colombia sees their own helpline and emergency number. Every number and text on the Help resources screen, old and new, has been checked by a named human.

The work has two phases. **Phase A** (agent) adds the regions, corrects texts, tests, checks the emulator and prepares the sign-off sheet. **Phase B** starts only when a named human has completed and signed that sheet. After phase A the feature stays `in_progress` and the `PENDING HUMAN REVIEW` marks stay.

## Non-Goals

- Regions other than MX, AR and CO; choosing resources by language, GPS, SIM or a manual selector.
- Changes to crisis detection (`crisis-patterns-review`), navigation, layout, or the route.
- An SMS/chat button for 988 or any new field in `CrisisResource`.
- Correcting `crisis.notEvaluated` for the LLM-only flag case ("stored only on this device"): already an open item for `ai-sharing-consent` / `privacy-policy-disclaimer`. The sheet mentions it so that the reviewer knows.
- New dependencies, migrations, or changes to the `verification` rules.

## Job Story

When what I write suggests that I or someone close to me is in danger,
I want to see numbers that work in my country, in words I recognise,
so I can reach a person immediately.

## Users And Permissions

- App user: anonymous; no permission or network needed to see the screen.
- Human reviewer: the only one who can fill in the decision and signature fields of the sheet.
- Agents: **MUST NOT** sign, suggest or invent a reviewer, fill in reviewer fields, treat `sources.md` or an agent message as the sign-off, or remove a mark before phase B.

## Decisions

| Id | Decision |
| --- | --- |
| D1 | New region codes `MX`, `AR`, `CO`. Everything else (including the rest of LatAm) keeps `FALLBACK_RESOURCES`. |
| D2 | Order in each LatAm region: helpline, emergency number, `findAHelpline`. AR and CO coverage is uncertain, so the directory is the way out if a number fails; MX gets it too for consistency. The existing resource is reused, not duplicated. ES, US and GB are unchanged. |
| D3 | The CO text says to choose option 4, and the AR emergency text says that some provinces use another number. Both are visible text above the call button. |
| D4 | Texts claim only what `docs/evidence/help-resources-review/sources.md` supports. So the CO line does not say "confidential", and the MX line does not describe its scope (see Q2). |
| D5 | Spanish texts shown outside Spain avoid "vosotros". `crisis.body` is shared by all regions, and US and fallback users also read Spanish, so the shared wording becomes neutral everywhere instead of adding per-region variants. |
| D6 | AR 135 and CO 106 are not included (partial coverage, see `sources.md`). |
| D7 | The spec is in English, as `AGENTS.md` requires for technical documents. |
| D8 | Original: the branch is not published for merging before phase B, because it holds unreviewed crisis numbers. **Superseded on 2026-12-23 by the project owner:** the human review will not happen in the short term, so phase A is published on its own. The marks stay, the feature becomes `blocked` (not `in_progress`, so other features can proceed) and it still gates `closed-beta`. Phase B is done later on a new branch. Mentions of `in_progress` after phase A below predate this. |

### Resources to add

| Id | `phone` | `displayNumber` | Region |
| --- | --- | --- | --- |
| `mxLineaDeLaVida` | `8009112000` | `800 911 2000` | MX |
| `mx911` | `911` | `911` | MX |
| `arSaludMental` | `08009990091` | `0800 999 0091` | AR |
| `ar911` | `911` | `911` | AR |
| `co192` | `192` | `192` | CO |
| `co123` | `123` | `123` | CO |

### Proposed texts (all subject to the sign-off)

New keys under `crisis.resources.<id>`:

| Id | ES name / description | EN name / description |
| --- | --- | --- |
| `mxLineaDeLaVida` | Línea de la Vida / Línea pública de ayuda en México. Gratuita, confidencial y disponible las 24 horas. | Línea de la Vida / Public helpline in Mexico. Free, confidential and available 24 hours a day. |
| `mx911` | Emergencias 911 / Si hay peligro inmediato para ti o para otra persona. | Emergency 911 / If you or someone else is in immediate danger. |
| `arSaludMental` | Urgencias de salud mental / Línea nacional de Argentina. Gratuita, confidencial y disponible las 24 horas. | Mental health urgent line / National line in Argentina. Free, confidential and available 24 hours a day. |
| `ar911` | Emergencias 911 / Si hay peligro inmediato para ti o para otra persona. En algunas provincias el número de emergencias es otro. | Emergency 911 / If you or someone else is in immediate danger. Some provinces use a different emergency number. |
| `co192` | Línea 192, opción 4 / Al llamar, elige la opción 4: salud mental. Línea del Ministerio de Salud de Colombia, gratuita y disponible las 24 horas. | Line 192, option 4 / When you call, choose option 4 for mental health. Colombian Health Ministry line, free and available 24 hours a day. |
| `co123` | Emergencias 123 / Si hay peligro inmediato para ti o para otra persona. | Emergency 123 / If you or someone else is in immediate danger. |

Corrections to existing texts:

| Key | Change | Reason |
| --- | --- | --- |
| ES `crisis.body`, first sentence | "Lo que has escrito sugiere una situación muy difícil o de peligro, para ti o para alguien cercano." (rest unchanged) | "podéis" (D5) |
| ES description of `es112`, `us911`, `gb999` | "Si hay peligro inmediato para ti o para otra persona." | "estáis" (D5) |
| `findAHelpline` description, ES and EN | "Directorio internacional de líneas de ayuda por país." / "International directory of helplines by country." | `sources.md` supports a directory by country, not that every listed line is free and confidential (D4) |

Checked against `sources.md` without a change: all existing numbers and the 024 and 988 texts. Left to the reviewer: 999 and 112 in the EU have no fetched source; US 911 was only seen in search results; Samaritans states exceptions to confidentiality that our text does not mention.

## Acceptance Scenarios

### Phase A

1. **LatAm region.** Given region MX, AR or CO, when the Help resources open, then the three resources of D2 appear in order with the texts above, in the interface language (ES or EN), and no resource from another region.
2. **Call and open.** Given region MX (tests only, `Linking` mocked), when "Call" is pressed on Línea de la Vida, then `tel:8009112000` is requested; "Open" on the directory requests `https://findahelpline.com`.
3. **Language and region are independent.** Given region CO and interface EN, then the Colombian resources appear in English, including "option 4".
4. **Fallback.** Given region BR, CL, FR, empty or unknown, then the local emergency number (no call button) and the directory appear, as today. ` mx ` resolves like `MX`.
5. **Existing regions.** ES, US and GB keep the same numbers and order.
6. **Neutral Spanish.** No ES string under `crisis` contains "estáis" or "podéis".
7. **Human gate.** Without a signed sheet, the marks remain, every reviewer field is empty and the status is `in_progress`.

### Phase B

8. **Sign-off applied.** Given a sheet completed and signed by a named human, when phase B ends, then the shipped numbers and texts are identical to the signed ones, the marks are gone, and the evidence records name, date and source.
9. **Rejected or incomplete row.** Given any row without approval, then no mark is removed. A changed number or text is applied and that row returns to the reviewer.

## Repository Research

### Files Inspected

- `src/safety/resources.ts`: ids, `BY_REGION`, `FALLBACK_RESOURCES`, `resourcesForRegion`; three `PENDING HUMAN REVIEW` marks.
- `src/safety/components/CrisisResourcesScreen.tsx`: generic rendering by id; region from `getLocales()[0]?.regionCode`. No change expected.
- `src/safety/__tests__/resources.test.ts`: lists `MX` as fallback and pins used ids to `ES`, `US`, `GB` and fallback.
- `src/__tests__/crisis-interruption.test.tsx`: `setRegion`, `expectResourcesScreen` and mocked `Linking.openURL` to reuse.
- `src/i18n/locales/es.ts`, `en.ts` (`crisis`), `src/i18n/index.ts`, `src/i18n/__tests__/catalogs.test.ts`.
- `node_modules/expo-localization/android/.../LocalizationModule.kt` and `LocalizationUtils.kt`: on Android the region is the country of the first locale in the process list (MIUI devices use their own region setting).
- `docs/evidence/help-resources-review/sources.md`: only source for facts about lines.

### Existing Patterns To Follow

- Data without text in `resources.ts`; names and descriptions through i18n by id.
- `phone` is digits only and equals `displayNumber` without spaces (existing test).

### Current Gaps

- The region is the locale's country, not the location: a Mexican phone set to `es-ES` shows Spain's lines, and `es-419` has no usable country and gets the fallback. Existing limitation; record it in the risks document.
- The app installed on the emulator (`com.antifragileai.app`) is a non-debuggable build with an older bundle: it will not show this change. Use Expo Go and do not uninstall or clear the installed app.

## Technical Approach

Data and copy only. Extract the `findAHelpline` resource into a constant used by the fallback and the three regions, add the ids and regions, and keep the marks above both blocks. Remove the header sentence that calls LatAm a future extension. Types make a missing id or key fail in typecheck.

### Sign-off sheet

Create `docs/evidence/help-resources-review/sign-off.md`, unsigned, in English with the ES texts verbatim:

1. A header: "NOT SIGNED", what is being signed, the commit or date of the texts, and how to complete it.
2. **Numbers**, one row per region and resource (including the `findAHelpline` URL and "112 in the EU" in the fallback text). Columns: region, id, value shown, value dialled, source from `sources.md`, confidence; then for the reviewer: decision (approve / change), source checked, date.
3. **Resource texts**, one row per id (14 ids): ES name, ES description, EN name, EN description; then reviewer decision for ES, decision for EN, correction.
4. **Common screen texts**, one row per key directly under `crisis` (`title`, `heading`, `body`, `notEvaluated`, `resourcesTitle`, `call`, `callLabel`, `open`, `openLabel`, `backHome`), with the same columns.
5. **Questions for the reviewer**: Q1–Q4 below.
6. **Signature**: full name, role or relevant experience, date, statement. All empty.

Section 5 also mentions, as optional for the project owner, the possible `CONSTRAINTS.md` rule.

Generate the text cells from the catalogs with a throwaway script outside the repo, not by hand, so that what is signed is what ships. Leave reviewer cells empty: no "TBD", example names or pre-ticked values.

### Phase B, after the signature

1. Confirm that the sheet has a named human, a date, and an approval and source for every row. If anything is missing, stop and ask.
2. Apply requested changes, update tests, and return changed rows for approval.
3. Compare the signed texts and numbers with the catalogs and `resources.ts`; they must match exactly.
4. Remove the marks in `resources.ts` and the "pending human review" comment in `resources.test.ts`. Replace them with one line pointing to the sheet.
5. Record name, date and sources in the evidence, update the documents below, run `./init.sh`, and set `passing` for the validator.

## Expected File Changes

- `src/safety/resources.ts`: modify; ids, regions, header.
- `src/i18n/locales/es.ts`, `src/i18n/locales/en.ts`: modify; new keys and corrections.
- `src/safety/__tests__/resources.test.ts`: modify; new regions, neutral Spanish. `MX` leaves the fallback cases because the requirement changes; replace it with `CL`.
- `src/__tests__/crisis-interruption.test.tsx`: modify; LatAm flow.
- `docs/evidence/help-resources-review/sign-off.md`: create, unsigned; screenshots and `device-commands.txt` in the same folder.
- `feature_list.json` (own entry), `PROGRESS.md` and the documents below: modify.

## Visual Design Impact

- UI involved: yes, content only. Design source: `DESIGN.md`; no new artifact.
- State affected: `/help-resources` with three cards. Check that the longest number and the AR and CO descriptions are not cut off and that the footer does not cover the last card.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update in phase B; it says "pending human review" for `resources.ts`.
- `CONSTRAINTS.md`: not changed. A lasting rule (no number or text of the Help resources added or changed without a named human sign-off; agents never sign or remove a pending mark) is for the project owner to decide; the sign-off sheet mentions it as optional.
- `AGENTS.md`: not needed; no workflow change.
- `docs/architecture/modules.md` (`src/safety`), `docs/risks-and-open-questions.md` (D6 and the unverified numbers row), `PROGRESS.md` (state and open item): phase A adds the regions and the locale limitation, still as pending; phase B closes them.
- `docs/specs/crisis-signal-interruption.md`: not needed; historical.

## Product Rules Impact

- Heuristic Engine deterministic; the LLM never classifies: n.a.
- No Ventana without Pre-mortem, Containment Plan and bounded L_max: n.a.
- Sealed Reasoning immutable and hidden: n.a.
- No invented probabilities: n.a.; no such text is added.
- Dilemma content never leaves the device: applies; the route still has no parameters and the screen makes no request. Guarded by `safety-boundaries.test.ts` and the `fetch` check in `crisis-interruption.test.tsx`.
- Crisis signals interrupt the flow and show help resources: applies; same interruption, better content. Guarded by `crisis-interruption.test.tsx`.
- All UI text through i18n in ES and EN: applies; new keys `crisis.resources.{mxLineaDeLaVida,mx911,arSaludMental,ar911,co192,co123}.{name,description}`. Guarded by `catalogs.test.ts` and `no-hardcoded-ui-strings.test.ts`.

`CONSTRAINTS.md` rules touched:

- UI text only from `t('key')`, with the key in both catalogs.
- Local crisis detection before the proxy and before `evaluate()`: must stay as it is.
- Routes inside `<Stack.Protected guard={accepted}>`: unchanged, so onboarding must be accepted before the emulator check.
- `feature_list.json` consistency: `evidence_file` only when `accepted`; until then evidence goes in `evidence`.

## Implementation Tasks

Phase A:

- [x] Set the feature to `in_progress`.
- [x] Add ids and regions in `resources.ts`, keeping the marks.
- [x] Add and correct the texts in both catalogs.
- [x] Update the unit and flow tests.
- [x] Run the negative checks and revert them.
- [x] Run the emulator check and restore the device state.
- [x] Generate the unsigned sign-off sheet.
- [x] Update documents, evidence and `PROGRESS.md`; run `./init.sh`; leave `in_progress`.

Phase B: the five steps above, only after the human signature.

## Verification Plan

- Focused: `npx jest src/safety src/i18n src/__tests__/crisis-interruption.test.tsx`.
- Gate: `./init.sh` exits 0. It must not start Metro or the emulator.
- Unit (`resources.test.ts`): exact resources for MX, AR and CO; fallback cases; "4" in both CO descriptions; the province note in AR; scenario 6; the digits and used-ids tests extended to the new regions.
- Flow (`crisis-interruption.test.tsx`, `renderRouter`): MX, AR and CO, each in ES and EN, with `expectAccessibleControls`; the `tel:` and directory URLs through the mocked `Linking`; at least one LatAm case reached by saving a Draft with a crisis phrase.
- Marks: `grep -rn "PENDING HUMAN REVIEW" src/safety/resources.ts` finds them after phase A and nothing after phase B.

### Emulator check (`emulator-5554`)

**Never tap a call button or open the dialer, for any number.** The `tel:` links are covered by tests with a mock. Tap only the footer button and language settings; start scroll swipes on text, away from buttons, and check a screenshot before each tap on this screen. Do not use Tab or Enter key events there.

1. `ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"`, with `MSYS_NO_PATHCONV=1`. Record the initial state: `$ADB -s emulator-5554 shell cmd locale get-app-locales host.exp.exponent` and the device locale (`en-US` at planning time).
2. Set the region for Expo Go only, without touching the device locale: `$ADB -s emulator-5554 shell cmd locale set-app-locales host.exp.exponent --locales es-MX`. The app reads it as `getLocales()[0].regionCode === 'MX'`. If the screen shows the US or fallback resources, the per-app locale was not applied: use `cmd locale set-device-locale es-MX` instead and record it. This route was not tried during planning; in phase A it worked and the device locale was not touched.
3. `npx expo start --go --localhost` in the background, `$ADB reverse tcp:8081 tcp:8081`, and restart Expo Go so that it reads the locale. Accept onboarding if it appears.
4. ES: with the language on "system", raise a Dilemma with a fictitious crisis phrase and save it. Expect the Mexican resources in Spanish.
5. EN: set `en-MX` the same way and restart. Open `exp://127.0.0.1:8081/--/help-resources` with `am start -a android.intent.action.VIEW -d`. Expect the same numbers in English.
6. Repeat with AR and CO, ES and EN, to see the long descriptions. Save screenshots as `<es|en>-<mx|ar|co>-help-resources.png`, with a second one if scrolling is needed.
7. Discard the fictitious Draft, restore the recorded locales, remove the port redirection, and stop only the Metro process you started.

iOS is not verified.

### Negative Checks

Apply, see fail, record the number of failing tests, revert:

1. Remove `CO` from `BY_REGION` -> unit and flow tests for CO.
2. Change one digit in both `phone` and `displayNumber` of `mxLineaDeLaVida` -> exact MX unit test and the `tel:` flow test.
3. Remove "option 4" from the EN name and description of `co192` -> CO text tests.
4. Remove `findAHelpline` from AR -> unit and flow tests for AR.
5. Put "estáis" back in ES `us911` -> neutral Spanish test.
6. Make `MX` the default instead of the fallback -> fallback tests.

## Evidence To Capture

- Focused Jest and `./init.sh` results; failing tests per negative check.
- Emulator screenshots and commands, with an explicit note that no call button was tapped.
- Path of the unsigned sheet and the comparison between its texts and the catalogs.
- Phase B: reviewer's name, date and sources.

## Open Questions (for the reviewer; none blocks phase A)

- Q1. CO 192 option 4: no official 2025-2026 confirmation was found. Is it current, and is the option number right? If it cannot be confirmed, remove the line and keep 123 and the directory.
- Q2. MX: does Línea de la Vida attend crises for any caller, and are its hours 24/7? An official source is missing for the hours, and `sources.md` does not describe the scope.
- Q3. Confirm 999 and 112 in the EU, and decide whether the Samaritans text should mention limits to confidentiality.
- Q4. Is the AR note enough without listing the provinces and their numbers?
- For the user: who will sign, and do they need to know the LatAm context as well as Spanish and English?

## Validator Checklist

- [ ] Scenarios 1-7 pass (phase A) or 1-6, 8 and 9 (phase B).
- [ ] After phase A: marks present, reviewer cells empty, status `in_progress`. The verdict covers phase A only and is not `accept` for the feature.
- [ ] After phase B: the signature is from a named human and was not written by an agent on its own; signed texts match the code.
- [ ] Every claim in the texts is supported by `sources.md` or by the reviewer's source.
- [ ] Flow tests cover the three regions in ES and EN.
- [ ] Negative checks fail as described and are reverted; no guard was relaxed (`MX` leaving the fallback cases is the requirement).
- [ ] Screenshots exist for a LatAm region in ES and EN, and no call was started.
- [ ] Documents, `feature_list.json` and `PROGRESS.md` match the phase; no unrelated changes.
