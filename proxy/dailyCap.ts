/**
 * Contract of the global daily cap on provider calls: what bounds the cost, whatever the number of
 * tokens or IPs. Each handler requires one (no permissive default) and reserves a call immediately
 * before calling the provider. There is no refund: a failed or timed-out call may have been charged.
 * The deployment uses `worker/sqlDailyCap.ts`.
 */
import type { RateLimitDecision } from './rateLimiter';

export interface DailyCap {
  /** Counts one provider call of the current UTC day, or denies it until the next 00:00 UTC. */
  reserve(): RateLimitDecision;
}
