/**
 * Reloj inyectable: única fuente de tiempo para el código de dominio.
 * TypeScript puro, sin dependencias de React ni de Expo.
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

/** Reloj controlable para tests: devuelve siempre la fecha fijada hasta que se mueve. */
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
