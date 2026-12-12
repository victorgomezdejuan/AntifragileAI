// blind-review-record (D3): disponibilidad derivada de `scheduled_for` y del Reloj; sin límite posterior.
import { DAY_MS } from '@/lib/clock';

import { dayNumber, daysUntilAvailable, isReviewAvailable } from '../schedule';

const T = Date.UTC(2026, 10, 20, 10);
const DUE = T + 30 * DAY_MS;

describe('isReviewAvailable (D3)', () => {
  it('día 29 y scheduled_for − 1 ms: no disponible', () => {
    expect(isReviewAvailable(DUE, null, T + 29 * DAY_MS)).toBe(false);
    expect(isReviewAvailable(DUE, null, DUE - 1)).toBe(false);
  });

  it('día 30 exacto: disponible', () => {
    expect(isReviewAvailable(DUE, null, DUE)).toBe(true);
  });

  it('revisión tardía (día 430): sigue disponible', () => {
    expect(isReviewAvailable(DUE, null, T + 430 * DAY_MS)).toBe(true);
  });

  it('ya registrada: nunca disponible', () => {
    expect(isReviewAvailable(DUE, DUE, DUE + DAY_MS)).toBe(false);
  });
});

describe('daysUntilAvailable / dayNumber', () => {
  it('cuenta días enteros hacia arriba hasta el día 30', () => {
    expect(daysUntilAvailable(DUE, T)).toBe(30);
    expect(daysUntilAvailable(DUE, T + 29 * DAY_MS)).toBe(1);
    expect(daysUntilAvailable(DUE, DUE - 1)).toBe(1);
    expect(daysUntilAvailable(DUE, DUE)).toBe(0);
  });

  it('el día desde el compromiso es entero (floor)', () => {
    expect(dayNumber(T, DUE)).toBe(30);
    expect(dayNumber(T, DUE - 1)).toBe(29);
    expect(dayNumber(T, T + 230 * DAY_MS + 5)).toBe(230);
  });
});
