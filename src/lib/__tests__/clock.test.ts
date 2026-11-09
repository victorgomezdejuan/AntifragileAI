import { createFixedClock, DAY_MS, systemClock } from '../clock';

describe('createFixedClock', () => {
  const start = new Date('2026-01-01T09:00:00.000Z');

  it('devuelve la fecha inicial', () => {
    const clock = createFixedClock(start);
    expect(clock.now().toISOString()).toBe('2026-01-01T09:00:00.000Z');
  });

  it('avanza exactamente el tiempo indicado', () => {
    const clock = createFixedClock(start);
    clock.advanceBy(14 * DAY_MS);
    expect(clock.now().toISOString()).toBe('2026-01-15T09:00:00.000Z');
    clock.advanceBy(500);
    expect(clock.now().toISOString()).toBe('2026-01-15T09:00:00.500Z');
  });

  it('permite fijar una fecha nueva', () => {
    const clock = createFixedClock(start);
    clock.set(new Date('2026-03-31T00:00:00.000Z'));
    expect(clock.now().toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('no se ve afectado por mutaciones de la fecha devuelta ni de la inicial', () => {
    const initial = new Date(start.getTime());
    const clock = createFixedClock(initial);
    initial.setFullYear(2000);
    clock.now().setFullYear(1999);
    expect(clock.now().toISOString()).toBe('2026-01-01T09:00:00.000Z');
  });
});

describe('systemClock', () => {
  it('devuelve una fecha próxima a Date.now()', () => {
    const diff = Math.abs(systemClock.now().getTime() - Date.now());
    expect(diff).toBeLessThan(1000);
  });
});
