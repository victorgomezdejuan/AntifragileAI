/**
 * Check-in reminder schedule (`checkin-reminders`, D2). Pure functions over epoch ms: no `Date`,
 * no clock (the current instant arrives as data). Interval in fixed ms, like the 30-day
 * Review.
 */
import { DAY_MS } from '@/lib/clock';

/** Days between reminded Check-ins. */
export const CHECKIN_INTERVAL_DAYS = 14;
/** 14 days in fixed ms. */
export const CHECKIN_INTERVAL_MS = CHECKIN_INTERVAL_DAYS * DAY_MS;

/** Anchor: the last completed Check-in or, if there was none, the commitment. */
export function checkinAnchor(committedAt: number, lastCheckinAt: number | null): number {
  return lastCheckinAt ?? committedAt;
}

/** Due ⇔ at least 14 days have passed since the anchor. */
export function isCheckinDue(anchor: number, now: number): boolean {
  return now >= anchor + CHECKIN_INTERVAL_MS;
}

/**
 * Next trigger: `anchor + k·14 d` with the smallest `k ≥ 1` strictly after `now` (if the reminder
 * is ignored, it notifies again every 14 days).
 */
export function nextCheckinReminderAt(anchor: number, now: number): number {
  const elapsed = now - anchor;
  const k = elapsed < CHECKIN_INTERVAL_MS ? 1 : Math.floor(elapsed / CHECKIN_INTERVAL_MS) + 1;
  return anchor + k * CHECKIN_INTERVAL_MS;
}
