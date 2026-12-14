# Evidencia: review-reminder

La app avisa al día 30 de la Revisión a Ciegas. Estado: `accepted`. Spec: `docs/specs/review-reminder.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-14 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Capturas del emulador en esta misma carpeta.

## Verificación pedida

- Test con reloj simulado de la programación de la notificación

## Evidencia registrada

- 2026-12-14 implementer: ./init.sh exit 0 — feature_list OK, typecheck, lint (--max-warnings=0) y 97 suites / 1852 tests en verde.
- Focalizados: npx jest src/review/__tests__/reminders.test.ts src/__tests__/review-reminder.test.tsx src/__tests__/checkin-reminders.test.tsx src/privacy src/notifications -> 7 suites / 66 tests en verde.
- Reloj simulado (verificación exigida): src/review/__tests__/reminders.test.ts (24 tests) con createFixedClock + set/advanceBy en T, T+29 d, T+30 d - 1 ms (fireAt = scheduled_for = T+30 d exacto, data { kind: review, decisionId }, canal review), T+30 d y T+31 d (no programa; conserva el review-<id> ya programado), Revertidas, registro, huérfanos, permiso (sin elegibles futuras no pide; undetermined una vez; denied cancela solo review-*), idempotencia, serialización con fallo -> null sin contenido en console.warn, privacidad ES/EN y parseReviewReminderData.
- Flujo renderRouter src/__tests__/review-reminder.test.tsx (6): (a) Canica comprometida por la UI -> checkin-<id> y review-<id> con fireAt = scheduled_for leído de la base y un solo permiso; (d) EN con plantilla inglesa; (b) emitResponse y setLastResponse -> /revisar/<id>, inválidos (texto, 1.5, 0, -2, kind desconocido, string, null) no navegan; kind checkin sigue abriendo /checkin/<id>; (c) registrar desde /revisar/[id] (Decisión a -31 d con review-<id> aún programado) lo cancela y deja checkin/review de la otra Decisión. deleteAllData.test.ts: caso nuevo con syncReviewReminders -> cancelAll deja 0 ids y blind_review vacía.
- Negativas (árbol idéntico antes/después, sha1 de git diff + no rastreados a0404f29): 1 fireAt = scheduledFor - 1 -> 8 fallos; 2 programar vencidas -> 2; 3 keep solo futuras -> 4; 4 excluir reverted -> 2; 5 cancelar ids sin prefijo -> 3; 6 Dilema en el cuerpo -> 6; 7 parser acepta no enteros -> 2 (unidad + flujo b); 8 no despachar review en useReminderNavigation -> 2 (caliente y frío); 9 quitar la llamada de CommitCanicaScreen -> 2 (flujo a y d).
- Greps: expo-notifications solo en src/notifications (adaptador, comentario de scheduler.ts y sus tests); sin Date.now/new Date() en src/review/reminders.ts ni src/navigation.
- Emulador Android (Medium_Phone_API_36.1, Expo Go SDK 58, Metro 8085), ES y EN: Canica comprometida por la UI -> permiso del sistema una vez -> dumpsys alarm con alarmas RTC_WAKEUP a committed+14 d y committed+30 d exactos; reloj del sistema a scheduled_for + 1 min -> notificación tag review-1 "Revisión a Ciegas" / "Han pasado 30 días: registra qué ocurrió antes de ver lo que pensabas." sin contenido (es-01-notificacion.png); EN con segunda Decisión -> review-2 "Blind Review" / "30 days have passed: record what happened…" (en-01-notificacion.png); la review-1 vencida no se reprogramó. Salida de dumpsys en docs/evidence/review-reminder/evidence.md. Tocar la notificación no verificable en Expo Go (cierra la app): cubierto por renderRouter. iOS sin verificar. auto_time restaurado, Metro y emulador detenidos.
- 2026-12-14 validator (independiente): accept — ./init.sh exit 0 (97 suites / 1852 tests); negativas N1, N2, N3, N7, N8 re-ejecutadas (10/2/5/2/2 fallos) y revertidas con sha1 idéntico; greps de frontera (expo-notifications solo en src/notifications; sin Date.now/new Date() en src/review/reminders.ts ni src/navigation); guardas no tocadas; renombrado de fixtures review-* → other-* / kind otro conserva la intención (desviación justificada); capturas ES/EN y dumpsys coherentes, emulador no re-ejecutado; tocar la notificación solo por renderRouter; iOS sin verificar; expectNothingDeleted de delete-all-data.test.tsx falla con fecha ≥ 2026-12-20 (preexistente, mismo umbral que checkin-<id>): arreglo aparte urgente; D2, D3, D5 y D7 para revisión humana en la PR.

## Recorrido en emulador

Recorrido en emulador Android (Medium_Phone_API_36.1, Expo Go SDK 58, Metro en el puerto 8085) del 2026-12-14, implementer. La evidencia completa de la feature está en la sección anterior.

## ES (Decisión 1, "Cambiar de gimnasio")

Expo Go con los datos borrados (`pm clear`, base v0 -> v5), aviso aceptado en español, Canica comprometida por la UI (Dilema -> Hechos -> Evaluación -> Compromiso). Al sellar se mostró una sola vez el diálogo del sistema "Allow Expo Go to send you notifications?" -> Allow.

`adb shell dumpsys alarm` (alarmas de `host.exp.exponent`): Check-in a +14 d y Revisión a +30 d exactos desde el compromiso (1799874751572 - 1798492351572 = 1 382 400 000 ms = 16 d):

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

Reloj del sistema adelantado a `scheduled_for + 1 min` (`settings put global auto_time 0`, `cmd alarm set-time 1799874811572`). `adb shell dumpsys notification --noredact`:

```
    NotificationRecord(0x0a89222f: pkg=host.exp.exponent user=UserHandle{0} id=-752744486 tag=review-1 importance=4 key=0|host.exp.exponent|-752744486|review-1|10229: Notification(channel=expo_notifications_fallback_notification_channel shortcut=null contentView=null vibrate=null sound=null defaults=0 flags=AUTO_CANCEL color=0xff06003b vis=PRIVATE))
                android.title=String (Revisión a Ciegas)
                android.text=String (Han pasado 30 días: registra qué ocurrió antes de ver lo que pensabas.)
```

Captura: `es-01-notificacion.png` (bandeja con "Revisión a Ciegas" y "Check-in de Supuestos"; sin texto del Dilema, Opción, Criterio ni Supuestos).

## EN (Decisión 2, "Join a running club")

Idioma cambiado a English en Ajustes, segunda Canica comprometida por la UI con el reloj en el día 30 de la primera (sin volver a pedir el permiso). `dumpsys alarm` tras comprometer: solo las dos alarmas de la Decisión 2 (+14 d y +30 d); la `review-1` vencida no se reprogramó (D3) y la `checkin-1` ya no era elegible.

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

Reloj adelantado a `scheduled_for + 1 min` (`cmd alarm set-time 1802467376099`). `dumpsys notification --noredact`:

```
    NotificationRecord(0x0bf68c22: pkg=host.exp.exponent user=UserHandle{0} id=-752744486 tag=review-2 importance=4 key=0|host.exp.exponent|-752744486|review-2|10229: Notification(channel=expo_notifications_fallback_notification_channel shortcut=null contentView=null vibrate=null sound=null defaults=0 flags=AUTO_CANCEL|SILENT color=0xff06003b vis=PRIVATE))
                android.title=String (Blind Review)
```

El filtro de `dumpsys` solo recogió el título; el cuerpo se ve en la captura. Captura: `en-01-notificacion.png` (bandeja con "Blind Review · 30 days have passed: record wha…" y "Assumption Check-in", junto a las ES anteriores).

## Límites

- Tocar la notificación no se verificó en dispositivo: en Expo Go cierra la app (límite conocido desde `checkin-reminders`); la navegación en caliente y en frío a `/revisar/[id]` está cubierta por `src/__tests__/review-reminder.test.tsx`. Pendiente de development build.
- El canal propio `review` no se crea en Expo Go (se usa `expo_notifications_fallback_notification_channel`, igual que en `checkin-reminders`).
- iOS sin verificar (sin macOS).
- Restaurado: `auto_time 1`; Metro y emulador detenidos.
