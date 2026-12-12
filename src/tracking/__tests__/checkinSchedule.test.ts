// checkin-reminders D2: calendario puro del recordatorio de Check-in (ms fijos de 14 días).
import { DAY_MS } from '@/lib/clock';

import {
  CHECKIN_INTERVAL_DAYS,
  CHECKIN_INTERVAL_MS,
  checkinAnchor,
  isCheckinDue,
  nextCheckinReminderAt,
} from '../checkinSchedule';

const T0 = Date.UTC(2026, 2, 1, 9, 0, 0);

describe('checkinSchedule (checkin-reminders, D2)', () => {
  it('el intervalo son 14 días en ms fijos', () => {
    expect(CHECKIN_INTERVAL_DAYS).toBe(14);
    expect(CHECKIN_INTERVAL_MS).toBe(14 * DAY_MS);
  });

  it('el ancla es el último Check-in o, sin ninguno, el compromiso', () => {
    expect(checkinAnchor(T0, null)).toBe(T0);
    expect(checkinAnchor(T0, T0 + 10 * DAY_MS)).toBe(T0 + 10 * DAY_MS);
  });

  it('pendiente desde exactamente 14 días (no antes)', () => {
    expect(isCheckinDue(T0, T0)).toBe(false);
    expect(isCheckinDue(T0, T0 + 14 * DAY_MS - 1)).toBe(false);
    expect(isCheckinDue(T0, T0 + 14 * DAY_MS)).toBe(true);
    expect(isCheckinDue(T0, T0 + 15 * DAY_MS)).toBe(true);
  });

  it('antes de 14 días el próximo disparo es ancla + 14 d', () => {
    expect(nextCheckinReminderAt(T0, T0)).toBe(T0 + 14 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 10 * DAY_MS)).toBe(T0 + 14 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 14 * DAY_MS - 1)).toBe(T0 + 14 * DAY_MS);
  });

  it('exactamente a los 14 días el disparo pasa a ancla + 28 d (siempre estrictamente futuro)', () => {
    expect(nextCheckinReminderAt(T0, T0 + 14 * DAY_MS)).toBe(T0 + 28 * DAY_MS);
  });

  it('escenario 3: ignorado, en T0 + 15 d el próximo es T0 + 28 d; en T0 + 28 d, T0 + 42 d', () => {
    expect(nextCheckinReminderAt(T0, T0 + 15 * DAY_MS)).toBe(T0 + 28 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 28 * DAY_MS)).toBe(T0 + 42 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 100 * DAY_MS)).toBe(T0 + 112 * DAY_MS);
  });

  it('un ancla futura (reloj atrasado) programa ancla + 14 d', () => {
    expect(nextCheckinReminderAt(T0 + 5 * DAY_MS, T0)).toBe(T0 + 19 * DAY_MS);
    expect(isCheckinDue(T0 + 5 * DAY_MS, T0)).toBe(false);
  });
});
