# Evidence: review-reminder

The app notifies on day 30 of the Blind Review. Status: `accepted`. Spec: `docs/specs/review-reminder.md`.

Verbatim copy of the `evidence` array from `feature_list.json`, moved here on 2026-12-14 when the feature was accepted to reduce the size of the list. The independent validation line stays in `feature_list.json` and `evidence_file` points to this file. Emulator screenshots are in this same folder.

## Requested verification

- Test with a simulated clock of the notification scheduling

## Recorded evidence

- 2026-12-14 implementer: ./init.sh exit 0 — feature_list OK, typecheck, lint (--max-warnings=0) and 97 suites / 1852 tests green.
- Focused: npx jest src/review/__tests__/reminders.test.ts src/__tests__/review-reminder.test.tsx src/__tests__/checkin-reminders.test.tsx src/privacy src/notifications -> 7 suites / 66 tests green.
- Simulated clock (required verification): src/review/__tests__/reminders.test.ts (24 tests) with createFixedClock + set/advanceBy at T, T+29 d, T+30 d - 1 ms (fireAt = scheduled_for = exactly T+30 d, data { kind: review, decisionId }, channel review), T+30 d and T+31 d (does not schedule; keeps the already scheduled review-<id>), Reverted, recording, orphans, permission (with no future eligible ones it does not ask; undetermined once; denied cancels only review-*), idempotence, serialization with failure -> null with no content in console.warn, ES/EN privacy and parseReviewReminderData.
- renderRouter flow src/__tests__/review-reminder.test.tsx (6): (a) Canica committed through the UI -> checkin-<id> and review-<id> with fireAt = scheduled_for read from the database and a single permission; (d) EN with the English template; (b) emitResponse and setLastResponse -> /blind-review/<id>, invalid ones (text, 1.5, 0, -2, unknown kind, string, null) do not navigate; kind checkin still opens /checkin/<id>; (c) recording from /blind-review/[id] (Decision at -31 d with review-<id> still scheduled) cancels it and leaves checkin/review of the other Decision. deleteAllData.test.ts: new case with syncReviewReminders -> cancelAll leaves 0 ids and blind_review empty.
- Negatives (identical tree before/after, sha1 of git diff + untracked a0404f29): 1 fireAt = scheduledFor - 1 -> 8 failures; 2 schedule overdue ones -> 2; 3 keep only future ones -> 4; 4 exclude reverted -> 2; 5 cancel ids without prefix -> 3; 6 Dilemma in the body -> 6; 7 parser accepts non-integers -> 2 (unit + flow b); 8 do not dispatch review in useReminderNavigation -> 2 (warm and cold); 9 remove the call from CommitCanicaScreen -> 2 (flow a and d).
- Greps: expo-notifications only in src/notifications (adapter, comment in scheduler.ts and its tests); no Date.now/new Date() in src/review/reminders.ts or src/navigation.
- Android emulator (Medium_Phone_API_36.1, Expo Go SDK 58, Metro 8085), ES and EN: Canica committed through the UI -> system permission once -> dumpsys alarm with RTC_WAKEUP alarms at exactly committed+14 d and committed+30 d; system clock to scheduled_for + 1 min -> notification tag review-1 "Revisión a Ciegas" / "Han pasado 30 días: registra qué ocurrió antes de ver lo que pensabas." with no content (es-01-notificacion.png); EN with a second Decision -> review-2 "Blind Review" / "30 days have passed: record what happened…" (en-01-notificacion.png); the overdue review-1 was not rescheduled. dumpsys output in docs/evidence/review-reminder/evidence.md. Tapping the notification not verifiable in Expo Go (closes the app): covered by renderRouter. iOS not verified. auto_time restored, Metro and emulator stopped.
- 2026-12-14 validator (independent): accept — ./init.sh exit 0 (97 suites / 1852 tests); negatives N1, N2, N3, N7, N8 re-run (10/2/5/2/2 failures) and reverted with identical sha1; boundary greps (expo-notifications only in src/notifications; no Date.now/new Date() in src/review/reminders.ts or src/navigation); guards not touched; renaming of fixtures review-* → other-* / other kind keeps the intent (justified deviation); ES/EN screenshots and dumpsys consistent, emulator not re-run; tapping the notification only through renderRouter; iOS not verified; expectNothingDeleted of delete-all-data.test.tsx fails with date ≥ 2026-12-20 (pre-existing, same threshold as checkin-<id>): urgent separate fix; D2, D3, D5 and D7 for human review in the PR.

## Emulator walkthrough

Walkthrough on the Android emulator (Medium_Phone_API_36.1, Expo Go SDK 58, Metro on port 8085) on 2026-12-14, implementer. The full evidence of the feature is in the previous section.

## ES (Decision 1, "Cambiar de gimnasio")

Expo Go with data cleared (`pm clear`, database v0 -> v5), disclaimer accepted in Spanish, Canica committed through the UI (Dilemma -> Facts -> Evaluation -> Commit). On sealing, the system dialog "Allow Expo Go to send you notifications?" was shown only once -> Allow.

`adb shell dumpsys alarm` (alarms of `host.exp.exponent`): Check-in at exactly +14 d and Review at exactly +30 d from the commit (1799874751572 - 1798492351572 = 1 382 400 000 ms = 16 d):

```
    RTC_WAKEUP #36: Alarm{3ff4d70 type 0 origWhen 1798492351572 whenElapsed 1210981952 host.exp.exponent}
      tag=*walarm*:expo.modules.notifications.NOTIFICATION_EVENT
      type=RTC_WAKEUP origWhen=2026-12-28 22:12:31.572 window=+1h0m0s0ms repeatInterval=0 count=0 flags=0x20
      policyWhenElapsed: requester=+13d23h59m34s108ms app_standby=-12s666ms device_idle=-- battery_saver=-12s666ms
--
    RTC_WAKEUP #37: Alarm{714280f type 0 origWhen 1799874751572 whenElapsed 2593381953 host.exp.exponent}
      tag=*walarm*:expo.modules.notifications.NOTIFICATION_EVENT
      type=RTC_WAKEUP origWhen=2027-01-13 22:12:31.572 window=+1h0m0s0ms repeatInterval=0 count=0 flags=0x20
      policyWhenElapsed: requester=+29d23h59m34s109ms app_standby=-12s645ms device_idle=-- battery_saver=-12s645ms
```

System clock moved forward to `scheduled_for + 1 min` (`settings put global auto_time 0`, `cmd alarm set-time 1799874811572`). `adb shell dumpsys notification --noredact`:

```
    NotificationRecord(0x0a89222f: pkg=host.exp.exponent user=UserHandle{0} id=-752744486 tag=review-1 importance=4 key=0|host.exp.exponent|-752744486|review-1|10229: Notification(channel=expo_notifications_fallback_notification_channel shortcut=null contentView=null vibrate=null sound=null defaults=0 flags=AUTO_CANCEL color=0xff06003b vis=PRIVATE))
                android.title=String (Revisión a Ciegas)
                android.text=String (Han pasado 30 días: registra qué ocurrió antes de ver lo que pensabas.)
```

Screenshot: `es-01-notificacion.png` (tray with "Revisión a Ciegas" and "Check-in de Supuestos"; no text of the Dilemma, Option, Criterion or Assumptions).

## EN (Decision 2, "Join a running club")

Language switched to English in Settings, second Canica committed through the UI with the clock on day 30 of the first one (without asking for the permission again). `dumpsys alarm` after committing: only the two alarms of Decision 2 (+14 d and +30 d); the overdue `review-1` was not rescheduled (D3) and `checkin-1` was no longer eligible.

```
    RTC_WAKEUP #38: Alarm{d86e0e9 type 0 origWhen 1801084916099 whenElapsed 1211513826 host.exp.exponent}
      tag=*walarm*:expo.modules.notifications.NOTIFICATION_EVENT
      type=RTC_WAKEUP origWhen=2027-01-27 22:21:56.099 window=+1h0m0s0ms repeatInterval=0 count=0 flags=0x20
      policyWhenElapsed: requester=+13d23h59m48s334ms app_standby=-11s576ms device_idle=-- battery_saver=-11s576ms
--
    RTC_WAKEUP #39: Alarm{651489c type 0 origWhen 1802467316099 whenElapsed 2593913826 host.exp.exponent}
      tag=*walarm*:expo.modules.notifications.NOTIFICATION_EVENT
      type=RTC_WAKEUP origWhen=2027-02-12 22:21:56.099 window=+1h0m0s0ms repeatInterval=0 count=0 flags=0x20
      policyWhenElapsed: requester=+29d23h59m48s334ms app_standby=-11s560ms device_idle=-- battery_saver=-11s560ms
```

Clock moved forward to `scheduled_for + 1 min` (`cmd alarm set-time 1802467376099`). `dumpsys notification --noredact`:

```
    NotificationRecord(0x0bf68c22: pkg=host.exp.exponent user=UserHandle{0} id=-752744486 tag=review-2 importance=4 key=0|host.exp.exponent|-752744486|review-2|10229: Notification(channel=expo_notifications_fallback_notification_channel shortcut=null contentView=null vibrate=null sound=null defaults=0 flags=AUTO_CANCEL|SILENT color=0xff06003b vis=PRIVATE))
                android.title=String (Blind Review)
```

The `dumpsys` filter only captured the title; the body is visible in the screenshot. Screenshot: `en-01-notificacion.png` (tray with "Blind Review · 30 days have passed: record wha…" and "Assumption Check-in", next to the previous ES ones).

## Limits

- Tapping the notification was not verified on device: in Expo Go it closes the app (known limit since `checkin-reminders`); warm and cold navigation to `/blind-review/[id]` is covered by `src/__tests__/review-reminder.test.tsx`. Pending a development build.
- The custom `review` channel is not created in Expo Go (`expo_notifications_fallback_notification_channel` is used, same as in `checkin-reminders`).
- iOS not verified (no macOS).
- Restored: `auto_time 1`; Metro and emulator stopped.
