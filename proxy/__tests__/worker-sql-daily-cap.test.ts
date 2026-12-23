// proxy-abuse-hardening, D6: the daily total over the object's SQL.
import { createFakeObjectStorage, type FakeObjectStorage } from '../testing/fakeObjectStorage';
import { createDailyUsageTable, createSqlDailyCap, DAY_MS } from '../worker/sqlDailyCap';

const DAY = 20_000;

describe('SQL daily cap', () => {
  let storage: FakeObjectStorage;
  let clock: number;
  const capOf = (cap: number) => createSqlDailyCap({ sql: storage.sql, cap, now: () => clock });

  beforeEach(() => {
    storage = createFakeObjectStorage();
    createDailyUsageTable(storage.sql);
    clock = DAY * DAY_MS;
  });

  it('two instances over one store allow exactly `cap` calls', () => {
    const caps = [capOf(3), capOf(3)];
    const allowed = [0, 1, 2, 3, 4].map((i) => caps[i % 2].reserve().allowed);
    expect(allowed).toEqual([true, true, true, false, false]);
    // A denied call is not counted, and the only thing stored is the total.
    expect(storage.dump()).toBe(`[["daily_usage",[{"day":${DAY},"count":3}]]]`);
  });

  it('resets at 00:00 UTC, with the seconds left in retryAfterSeconds, and keeps only the current day', () => {
    const cap = capOf(1);
    cap.reserve();
    expect(cap.reserve()).toEqual({ allowed: false, retryAfterSeconds: 86_400 });
    clock += DAY_MS - 1;
    expect(cap.reserve()).toEqual({ allowed: false, retryAfterSeconds: 1 });
    clock += 1;
    expect(cap.reserve()).toEqual({ allowed: true });
    expect(storage.dump()).toBe(`[["daily_usage",[{"day":${DAY + 1},"count":1}]]]`);
  });

  it('a cap lowered below what is already used denies; 0 denies without a row', () => {
    capOf(5).reserve();
    capOf(5).reserve();
    expect(capOf(1).reserve().allowed).toBe(false);
    clock += DAY_MS;
    expect(capOf(0).reserve().allowed).toBe(false);
    expect(storage.rowCount()).toBe(0);
  });

  it('a store failure throws instead of allowing', () => {
    storage.sql.exec = () => {
      throw new Error('disk');
    };
    expect(() => capOf(5).reserve()).toThrow();
  });
});
