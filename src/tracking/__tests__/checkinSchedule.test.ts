// checkin-reminders D2: pure Check-in reminder schedule (fixed 14-day ms).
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
  it('the interval is 14 days in fixed ms', () => {
    expect(CHECKIN_INTERVAL_DAYS).toBe(14);
    expect(CHECKIN_INTERVAL_MS).toBe(14 * DAY_MS);
  });

  it('the anchor is the last Check-in or, if none, the commitment', () => {
    expect(checkinAnchor(T0, null)).toBe(T0);
    expect(checkinAnchor(T0, T0 + 10 * DAY_MS)).toBe(T0 + 10 * DAY_MS);
  });

  it('due from exactly 14 days (not before)', () => {
    expect(isCheckinDue(T0, T0)).toBe(false);
    expect(isCheckinDue(T0, T0 + 14 * DAY_MS - 1)).toBe(false);
    expect(isCheckinDue(T0, T0 + 14 * DAY_MS)).toBe(true);
    expect(isCheckinDue(T0, T0 + 15 * DAY_MS)).toBe(true);
  });

  it('before 14 days the next trigger is anchor + 14 d', () => {
    expect(nextCheckinReminderAt(T0, T0)).toBe(T0 + 14 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 10 * DAY_MS)).toBe(T0 + 14 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 14 * DAY_MS - 1)).toBe(T0 + 14 * DAY_MS);
  });

  it('at exactly 14 days the trigger moves to anchor + 28 d (always strictly in the future)', () => {
    expect(nextCheckinReminderAt(T0, T0 + 14 * DAY_MS)).toBe(T0 + 28 * DAY_MS);
  });

  it('scenario 3: ignored, at T0 + 15 d the next one is T0 + 28 d; at T0 + 28 d, T0 + 42 d', () => {
    expect(nextCheckinReminderAt(T0, T0 + 15 * DAY_MS)).toBe(T0 + 28 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 28 * DAY_MS)).toBe(T0 + 42 * DAY_MS);
    expect(nextCheckinReminderAt(T0, T0 + 100 * DAY_MS)).toBe(T0 + 112 * DAY_MS);
  });

  it('a future anchor (clock behind) schedules anchor + 14 d', () => {
    expect(nextCheckinReminderAt(T0 + 5 * DAY_MS, T0)).toBe(T0 + 19 * DAY_MS);
    expect(isCheckinDue(T0 + 5 * DAY_MS, T0)).toBe(false);
  });
});
