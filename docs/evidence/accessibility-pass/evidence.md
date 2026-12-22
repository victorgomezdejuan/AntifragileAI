# accessibility-pass — evidence

Session 064 (2026-12-21/22, three device runs), implementer. Spec: `docs/specs/accessibility-pass.md`. Android only.

The code, guards and tests are green. The device walkthrough (V2) was run in three emulator sessions; the first froze (2 GB emulator), the second (4 GB, cold boot) covered the rest of ES and almost all of EN, and a short third session (2026-12-22) covered the EN Canica commitment and re-verified the F3 fix. Every walkthrough screen is at least **spoken** in ES and EN (D4 met).

## Automated verification

- Focused (spec command, plus the migrated suites): `npx jest src/navigation src/theme src/i18n src/__tests__/navigation.test.tsx src/__tests__/settings-language.test.tsx src/__tests__/onboarding.test.tsx src/__tests__/startup-database.test.tsx` → 12 suites / 114 tests green; `full-cycle` (2/2), `crisis-interruption` (11/11), `accessibilityAudit` self-tests (5/5) green.
- F3 fix: `npx jest src/__tests__/evaluation-screen.test.tsx` → 13/13 green (scenario 3 ES and scenario 7 EN assert the section headings).
- Full gate: `./init.sh` → exit 0 (see `feature_list.json` for the final counts).
- Negative checks (tree identical after every revert: `git diff | sha1sum` = `bb2a7cc…` before and after for N1–N8; N9 reverted from a backup copy and re-checked with `grep`):

| # | Breakage | Result |
| --- | --- | --- |
| N1 | delete `tabBarAccessibilityLabel` in `app/(tabs)/_layout.tsx` | navigation + settings-language + onboarding + active-decisions: 22 failed / 47 |
| N2 | EN `tabs.a11yLabel` = ES text (`de`) | navigation + settings-language + i18n: 3 failed / 64 (`catalogs` green) |
| N3a | drop `adjustsFontSizeToFit` in `TabLabel` | `TabLabel.test.tsx`: 1 failed / 2 |
| N3b | `TabLabel` uses `typography.labelLg` | `TabLabel.test.tsx`: 1 failed / 2 |
| N4 | `numberOfLines={1}` on `barLabel` (`OverconfidenceIndicator`) | `no-fixed-truncation`: 1 failed / 10 |
| N5 | `maxFontSizeMultiplier={1}` on `PrimaryButton` text | `no-fixed-truncation`: 1 failed / 10 |
| N6 | remove `accessibilityRole` from `GhostButton` | `full-cycle` audit: 2 failed / 2 (ES and EN) |
| N7 | append `%` to ES `calibration.a11y.index` | `full-cycle` audit: 1 failed / 2 (ES only, as expected) |
| N8 | `tabBarAccessibilityLabel: 'Calibration, tab'` | `no-hardcoded-ui-strings`: 1 failed / 11 |
| N9 | drop `accessibilityRole="header"` from the Asymmetry Profile label (`EvaluationScreen`) | `evaluation-screen`: 2 failed / 13 (ES scenario 3, EN scenario 7) |

## Device (Android emulator, development build through Metro)

Emulator `Medium_Phone_API_36.1` (1080×2400, 411 dp wide, system locale en-US), TalkBack 16. Method: TalkBack driven through its keyboard shortcuts and explore-by-touch sent by the emulator gRPC endpoint (`adb shell input` and `adb emu event send` do not reach TalkBack, see `device-commands.txt`); spoken text captured from TalkBack's verbose log (`Speaking fragment text="…"`), also visible in the "Display speech output" overlay of the screenshots. Long forms (Facts answers, commitment text fields) were filled with direct adb taps with TalkBack off; every screen was then walked and its key control activated with TalkBack on.

Speech logs: `talkback-es-speech.txt` (run 1, ES intake → commitment), `talkback-es-speech-2.txt` (run 2, ES commitment → Settings), `talkback-en-speech.txt` (run 2, EN), `talkback-en-speech-2.txt` (run 3, EN Evaluation headings + Canica). No announcement in any log contains `%`.

### Walkthrough table (D4)

Tags: **spoken** = TalkBack output observed; **focused** = TalkBack focus driven, announcement derived from the node; **tree only** = uiautomator dump without TalkBack; **not done**.

| Screen | ES | EN | Announcements observed | Findings |
| --- | --- | --- | --- | --- |
| Onboarding / disclaimer | spoken (`talkback-es-onboarding*.png`) | spoken (`talkback-en-onboarding.png`) | headings "Antes de empezar"/"Before you start", language radio buttons with checked state; "Entiendo y acepto, Button, Guarda tu aceptación…" / "I understand and accept, Button, Saves your acceptance…" | — |
| Intake + tab bar | spoken (`talkback-es-intake*.png`) | spoken (`talkback-en-intake.png`, `talkback-en-tabs.png`) | "selected, Intake, 1 de 4, Tab", "Activas, 2 de 4", "Revisión, 3 de 4", "Calibración, 4 de 4" / "Intake, 1 of 4", "Active, 2 of 4", "Review, 3 of 4", "Calibration, 4 of 4" | V1 confirmed on device; role word "Tab" and "selected" come from the system locale (D1 limitation) |
| New Dilemma | spoken (`talkback-es-dilemma-new.png`) | spoken (`talkback-en-dilemma-new.png`) | "Tu Dilema / Your Dilemma, Heading"; "0/2000"; "Archetype (optional), Radio Group"; "not checked, Career, Radio button"; "Remove Option 1, Button" | F1, F2 |
| Draft editor | spoken (`talkback-es-draft-editor.png`) | spoken (`talkback-en-draft-editor.png`) | "Hechos / Facts, Heading"; "Pending confirmation"; "Complete Facts, Button"; "Save draft, Button" | — |
| Facts form | spoken (`talkback-es-facts*.png`) | spoken (`talkback-en-facts.png`) | "Request analysis, Button"; option name as Heading; question + help text; "not checked, Yes, Radio button"; "Confirm Facts, Button" → "disabled, Confirming…" | — |
| Evaluation | spoken (`talkback-es-evaluation.png`) | spoken (`talkback-en-evaluation.png`, `talkback-en-evaluation-headings.png`) | class chip and reasons; "Commit Window, Button. Before sealing it will ask for a bounded maximum loss…"; "Correct Facts, Button. …"; after the F3 fix: "Type of decision, Heading", "Asymmetry Profile, Heading" | F3 (fixed; EN re-verified on device, ES by test) |
| Commitment — Ventana | spoken (`talkback-es-commit-seal-focus.png`, `-ventana-dialog.png`, `-done.png`) | spoken (`talkback-en-commit-seal-focus.png`, `-ventana-dialog.png`, `-done.png`) | "Hold to seal, Button. Press and hold to save the Decision…"; TalkBack activate (double-tap) **opens the dialog** "¿Sellar y comprometer esta Ventana?" / "Seal and commit this Window?" with "CANCEL" / "SEAL AND COMMIT"; then "Decision committed, Heading" | F5 |
| Commitment — Canica | spoken (`talkback-es-commit-canica.png`) | spoken (`talkback-en-commit-canica*.png`, run 3) | "Opción elegida / Chosen Option, Heading"; radio "Book one class" activated → "checked"; "Supuestos, Heading"; "Clave, Radio button"; "Sellar y comprometer / Seal and commit, Button, …" → "Decisión comprometida / Decision committed, Heading" | — |
| Active | spoken (`talkback-es-active.png`) | spoken (`talkback-en-active.png`) | "Filtrar por Validez"; "selected, Todas (1), Button"; "Fresh (1)", "Aging (0)", "Stale (0)"; "Abrir el Check-in de Supuestos de … / Open the Assumption Check-in for …" | the card speaks only its label (decision class/validity not in the name; acceptable, recorded); "Fresh/Aging/Stale" are untranslated domain terms by design |
| Assumption Check-in | spoken (`talkback-es-checkin*.png`) | spoken (`talkback-en-checkin*.png`) | "Estado del Supuesto 1, Radio Group"; "checked, Intacto, Radio button"; activate "Roto"/"Weakened" → "checked"; "Guardar Check-in / Save Check-in, Button" → "Check-in saved." | — |
| Review list | spoken (`talkback-es-review.png`) | spoken (`talkback-en-review.png`) | "Disponibles / Available, Heading"; "Revisar la Decisión … / Review the Decision …, Button"; "Revealed, Heading" | — |
| Blind Review (record) | spoken (`talkback-es-blind-review*.png`) | spoken (`talkback-en-blind-review*.png`) | shield text; only "YOUR SUCCESS CRITERION" shown before recording (no Sealed Reasoning); "01 · Actual Outcome", "Edit box"; "Record Actual Outcome, Button" → dialog "Recording is final … CANCEL / RECORD" → "Actual Outcome recorded…" | — |
| Reveal | spoken (`talkback-es-reveal.png`) | spoken (`talkback-en-reveal.png`) | "Lo que pensabas · Día 0 / What you thought · Day 0, Heading"; "Your Initial Confidence (you wrote it) 80 out of 100"; "What happened · Day 31, Heading"; "WITHIN YOUR L_MAX" | no `%` |
| Calibration | spoken (`talkback-es-calibration.png`) | spoken (`talkback-en-calibration.png`) | "Loss within your L_max: 2 of 2"; "PROVISIONAL"; "Overconfidence Index: +50 points, Overconfidence"; "Average confidence: 75 out of 100"; by class "WINDOW: Overconfidence Index +50 points"; "Decision history, Link" | no `%` |
| Decision history + detail | spoken (`talkback-es-history*.png`) | spoken (`talkback-en-history*.png`) | "Decisiones / Decisions, Heading"; "Open the Decision Accept the job abroad, Button"; detail headings "What you thought · Day 0" | F4 (one ANR in ES before the list opened; relaunch fixed it) |
| Settings / language | spoken (`talkback-es-settings.png`) | spoken (`talkback-en-settings.png`) | "Idioma, Heading"; "checked, Español, Radio button"; "OFF, Enviar eventos anónimos de la beta, Switch"; "Exportar mis datos, Link" | — |
| Crisis help resources | covered by the audit in `crisis-interruption.test.tsx` (not walked) | spoken (`talkback-en-crisis.png`) | "Help resources"; "You can talk to someone now, Heading"; "Call 988 Suicide & Crisis Lifeline, 988, Button"; "Back to home, Button" (activated) | the test crisis Draft was discarded and deleted afterwards |

### V3 — font scale 1.3

| Screenshot | Result |
| --- | --- |
| `es-tabs-font10.png` / `es-tabs-font13.png` | all four labels whole at 1.0 and at 1.3, but only ~15% larger at 1.3 ("Calibración" 184→211 px, "Intake" 96→111 px) while body text grows ~35% ("Plantear un Dilema" ~334→~450 px) |
| `en-tabs-font10.png` / `en-tabs-font13.png` | all four labels whole at 1.0 and 1.3, modestly larger at 1.3 (not measured in px; same visual pattern as ES) |
| `es-calibration-font13.png`, `es-calibration-bars-font13.png`, `es-calibration-byclass-font13.png` | exposure rows, index bars and by-class rows wrap; nothing clipped or ellipsized |
| `en-calibration-font13.png`, `en-calibration-bars-font13.png`, `en-calibration-byclass-font13.png` | same, with 2 revealed Reviews ("+50 points", "75 out of 100", "25 out of 100") |

Measured at 1.3 vs 1.0: the tab labels are whole and ~15% larger, while body text grows ~35%. The cause (the `adjustsFontSizeToFit` auto-fit, possibly bound by the tab height, or another cap) is not confirmed; this is input for the D2 human review (Inter tab label, auto-fit down to 0.85).

### Interrupted step (run 2)

When run 2 was stopped for a computer shutdown, the V3 EN screenshots had already been captured and `font_scale` set back to 1.0; the step in progress was restoring TalkBack's developer settings (log level, speech overlay) through the TalkBack settings UI. The orchestrator then restored the emulator (TalkBack off, `font_scale 1.0`, `auto_time 1`, `adb reverse` removed) and shut it down. Run 3 reset the TalkBack developer settings (see `device-commands.txt`).

### Findings

- **F1** (New Dilemma / Draft editor): each Option field announces only its placeholder ("Write an alternative, Edit box"); its `accessibilityLabel` "Option N" is spoken only when editing starts. The next control ("Remove Option N, Button") gives the number. Not fixed: on Android TalkBack prefers the hint over the content description of an EditText; a fix (visible label or `accessibilityLabelledBy`) changes the layout and needs device re-verification (beyond D5). Recorded in `PROGRESS.md`.
- **F2** (New Dilemma): after "Remove Option 2" the accessibility focus jumps to "Navigate up". Needs focus management (`AccessibilityInfo.setAccessibilityFocus`) verified on device; beyond D5. Recorded.
- **F3** (Evaluation): the section labels "Type of decision", "Asymmetry Profile", "Heuristic Signals" were plain text. **Fixed** (D5): `accessibilityRole="header"` on the four labels in `src/intake/components/EvaluationScreen.tsx` (text already i18n in ES and EN); regression assertions in `src/__tests__/evaluation-screen.test.tsx` (ES and EN); negative N9; re-verified on device in EN (run 3: "Type of decision, Heading", "Asymmetry Profile, Heading").
- **F4** (environment): ANRs under TalkBack + TTS + Metro after long sessions (2 GB emulator froze; one ANR on 4 GB when opening Decision history). Not reproduced as an app defect.
- **F5** (Commitment, Ventana): TalkBack activate on "Hold to seal" opens the confirmation dialog (correct, spec Scenario) but also shows the short-press hint text ("Mantén pulsado el botón para sellar, o confirma con un diálogo.") because the activate action also fires `onShortPress`. Harmless; recorded.

## Archived from feature_list.json

Moved verbatim on acceptance (2026-12-22).

### Requested verification

- Accessible tab labels localized in ES and EN (React Navigation generates them in English today); test
- Screen-reader walkthrough of the full cycle on a development build in ES and EN, findings fixed or recorded
- font_scale 1.3: Calibración/Calibration tab and Calibration bars not truncated (screenshots)
- ./init.sh passes

### Recorded evidence

- 2026-12-21/22 session 064 (implementer, three device runs): localized tab accessible names via tabs.a11yLabel ('<Title>, N de M' / '<Title>, N of M') in app/(tabs)/_layout.tsx; TabLabel (Inter typography.tabLabel 13/16, one line, adjustsFontSizeToFit, minimumFontScale 0.85, font scaling allowed); guards no-fixed-truncation.test.ts (D3 allowlist) and tabBarAccessibilityLabel in no-hardcoded-ui-strings; audit expectAccessibleControls (src/components/testing/accessibilityAudit.ts, 5 self-tests) in full-cycle (ES/EN), crisis-interruption, onboarding, settings-language, decision-history; 16 flow tests migrated to src/navigation/testing/tabs.ts; F3 fixed: Evaluation section labels are headings (EvaluationScreen, asserted ES/EN in evaluation-screen.test.tsx).
- Automated: ./init.sh exit 0 (139 suites / 2778 tests); evaluation-screen 13/13; negatives N1-N9 failed as expected (N1 22/47, N2 3/64, N3a 1/2, N3b 1/2, N4 1/10, N5 1/10, N6 2/2, N7 1/2 ES only, N8 1/11, N9 2/13) and were reverted.
- Device (Android emulator, development build via Metro, TalkBack 16 driven by emulator gRPC keyboard shortcuts + explore-by-touch, speech from TalkBack verbose log in docs/evidence/accessibility-pass/talkback-{es,en}-speech*.txt; 3 runs, run 1 froze on 2 GB): every walkthrough screen 'spoken' in ES and EN (onboarding, Intake + tabs, new Dilemma, Draft editor, Facts, Evaluation, Ventana and Canica commitment, Active, Check-in, Review list, Blind Review record, reveal, Calibration, Decision history + detail, Settings; EN crisis screen too); TalkBack activate on 'Hold to seal' opens the Ventana dialog; no Sealed Reasoning before recording; no '%' in any announcement. V3 font_scale 1.3: tabs whole and ~15% larger (body text ~35%; auto-fit suspected, for the D2 human review), Calibration rows/bars wrap (es|en-tabs-font10/13, es|en-calibration*-font13). Findings F1, F2, F4, F5 recorded (PROGRESS.md). Emulator restored (TalkBack off + dev log ERROR + speech overlay off, font_scale 1.0, auto_time 1, adb reverse removed, Metro stopped, emulator off). Detail: docs/evidence/accessibility-pass/evidence.md.
