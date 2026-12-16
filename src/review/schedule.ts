/**
 * Blind Review schedule (`blind-review-record`, D3; pure functions, no React or database).
 * Availability is **derived** from `scheduled_for` (sealed at commit:
 * `committed_at + 30·DAY_MS`) and the Clock's "now", never from `decision.status`. No upper
 * bound: a late review is always available.
 */
import { DAY_MS } from '@/lib/clock';

/** Available ⇔ no Actual Outcome and `now >= scheduledFor` (exact day 30 included). */
export function isReviewAvailable(scheduledFor: number, recordedAt: number | null, now: number): boolean {
  return recordedAt === null && now >= scheduledFor;
}

/** Whole days remaining (`ceil`); 0 or less if already available. */
export function daysUntilAvailable(scheduledFor: number, now: number): number {
  return Math.ceil((scheduledFor - now) / DAY_MS);
}

/** Day since commitment (`floor`, integer): day 30 is the first available one. */
export function dayNumber(committedAt: number, now: number): number {
  return Math.floor((now - committedAt) / DAY_MS);
}
