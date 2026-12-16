/**
 * Injectable clock: the only source of time for domain code.
 * Pure TypeScript, with no React or Expo dependencies.
 */
export interface Clock {
  now(): Date;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export const systemClock: Clock = {
  now: () => new Date(),
};

export interface FixedClock extends Clock {
  set(date: Date): void;
  advanceBy(ms: number): void;
}

/** Controllable clock for tests: always returns the set date until it is moved. */
export function createFixedClock(initial: Date): FixedClock {
  let current = initial.getTime();
  return {
    now: () => new Date(current),
    set: (date: Date) => {
      current = date.getTime();
    },
    advanceBy: (ms: number) => {
      current += ms;
    },
  };
}
