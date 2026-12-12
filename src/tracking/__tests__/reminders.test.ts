// checkin-reminders: sincronización idempotente de recordatorios `checkin-<id>` (D6) con reloj
// simulado y planificador falso; elegibles (D3), privacidad del texto y `data` (D4, escenario 8) y
// validación de los datos de una respuesta (D7).
import type { DecisionStatus, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { i18n } from '@/i18n';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';

import { recordUnchangedCheckin, saveCheckin } from '../checkin';
import {
  buildCheckinReminder,
  checkinReminderId,
  parseCheckinReminderData,
  syncCheckinReminders,
} from '../reminders';

let db: SqlDatabase;
let clock: FixedClock;
let repos: ReturnType<typeof repositories>;
let fake: FakeNotificationScheduler;
let T0: number;

beforeEach(async () => {
  ({ db, clock, repos } = await migratedDatabase());
  T0 = clock.now().getTime();
  fake = createFakeNotificationScheduler('granted');
  await i18n.changeLanguage('es');
});

afterEach(async () => {
  await db.close();
});

const DILEMMA = 'Mudarme a Lisboa con mi pareja';
const OPTION = 'Aceptar la oferta de Lisboa';

async function seed(opts: { status?: DecisionStatus; recorded?: boolean } = {}) {
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  const decision = await repos.decisions.create({ ...canicaDecision(dilemma.id, option.id), status: opts.status ?? 'active' });
  const assumption = await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'Supuesto', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  return { decision, assumption, review };
}

async function recordOutcome(reviewId: number) {
  await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
    clock.now().getTime(),
    reviewId,
  ]);
}

const fireAtOf = (decisionId: number) => fake.requests().find((r) => r.id === checkinReminderId(decisionId))?.fireAt;

describe('syncCheckinReminders (checkin-reminders, D6)', () => {
  it('escenario 1: con permiso undetermined lo pide una vez y, concedido, programa checkin-<id> a T0 + 14 d', async () => {
    fake.setPermission('undetermined');
    const { decision } = await seed();
    await expect(syncCheckinReminders(db, clock, fake)).resolves.toBe('granted');
    expect(fake.permissionRequests()).toBe(1);
    expect(fake.requests()).toEqual([
      {
        id: `checkin-${decision.id}`,
        fireAt: T0 + 14 * DAY_MS,
        title: 'Check-in de Supuestos',
        body: 'Han pasado 14 días: revisa si tus Supuestos siguen en pie.',
        data: { kind: 'checkin', decisionId: decision.id },
        channel: { id: 'checkin', name: 'Recordatorios de Check-in' },
      },
    ]);
    // Ya concedido: no se vuelve a pedir.
    await syncCheckinReminders(db, clock, fake);
    expect(fake.permissionRequests()).toBe(1);
  });

  it('escenario 2: un Check-in en T0 + 10 d (sin cambios) reprograma a T0 + 24 d', async () => {
    const { decision } = await seed();
    await syncCheckinReminders(db, clock, fake);
    expect(fireAtOf(decision.id)).toBe(T0 + 14 * DAY_MS);
    clock.advanceBy(10 * DAY_MS);
    await recordUnchangedCheckin(db, clock, decision.id);
    await syncCheckinReminders(db, clock, fake);
    expect(fireAtOf(decision.id)).toBe(T0 + 24 * DAY_MS);
    expect(fake.scheduled()).toEqual([`checkin-${decision.id}`]);
  });

  it('escenario 2: un Check-in con cambios en T0 + 10 d también reprograma a T0 + 24 d', async () => {
    const { decision, assumption } = await seed();
    await syncCheckinReminders(db, clock, fake);
    clock.advanceBy(10 * DAY_MS);
    await saveCheckin(db, clock, decision.id, [{ assumptionId: assumption.id, state: 'weakened' }]);
    await syncCheckinReminders(db, clock, fake);
    expect(fireAtOf(decision.id)).toBe(T0 + 24 * DAY_MS);
  });

  it('escenario 3: ignorado, al sincronizar en T0 + 15 d el próximo disparo es T0 + 28 d', async () => {
    const { decision } = await seed();
    clock.advanceBy(15 * DAY_MS);
    await syncCheckinReminders(db, clock, fake);
    expect(fireAtOf(decision.id)).toBe(T0 + 28 * DAY_MS);
  });

  it('permiso denied: no programa nada, cancela los checkin-* previos y no toca otros ids', async () => {
    const { decision } = await seed();
    await syncCheckinReminders(db, clock, fake);
    fake.schedule('review-7');
    fake.setPermission('denied');
    await expect(syncCheckinReminders(db, clock, fake)).resolves.toBe('denied');
    expect(fake.scheduled()).toEqual(['review-7']);
    expect(fake.permissionRequests()).toBe(0);
    expect(fireAtOf(decision.id)).toBeUndefined();
  });

  it('permiso undetermined denegado al pedirlo: no programa nada', async () => {
    fake.setPermission('undetermined');
    fake.setRequestOutcome('denied');
    await seed();
    await expect(syncCheckinReminders(db, clock, fake)).resolves.toBe('denied');
    expect(fake.permissionRequests()).toBe(1);
    expect(fake.scheduled()).toEqual([]);
  });

  it('sin Decisiones elegibles no pide el permiso y cancela los checkin-* (no los demás)', async () => {
    fake.setPermission('undetermined');
    fake.schedule('checkin-99');
    fake.schedule('review-3');
    await seed({ status: 'pending_review' });
    await expect(syncCheckinReminders(db, clock, fake)).resolves.toBe('undetermined');
    expect(fake.permissionRequests()).toBe(0);
    expect(fake.scheduled()).toEqual(['review-3']);
  });

  it('escenario 6: al registrar el Resultado Real o dejar de estar active se cancela su checkin-<id>; los no checkin-* siguen', async () => {
    const first = await seed();
    const second = await seed();
    const third = await seed();
    fake.schedule('review-1');
    await syncCheckinReminders(db, clock, fake);
    expect(fake.scheduled().sort()).toEqual(
      [`checkin-${first.decision.id}`, `checkin-${second.decision.id}`, `checkin-${third.decision.id}`, 'review-1'].sort(),
    );

    await recordOutcome(first.review.id);
    await db.run("UPDATE decision SET status = 'pending_review' WHERE id = ?", [second.decision.id]);
    await syncCheckinReminders(db, clock, fake);
    expect(fake.scheduled().sort()).toEqual([`checkin-${third.decision.id}`, 'review-1'].sort());
  });

  it('D3: pending_review y Decisiones terminadas nunca reciben recordatorio', async () => {
    for (const status of ['pending_review', 'reviewed', 'archived', 'reverted'] as const) await seed({ status });
    await syncCheckinReminders(db, clock, fake);
    expect(fake.scheduled()).toEqual([]);
  });

  it('D7 (blind-review-record): una active con la Revisión vencida (día 30) deja de tener recordatorio; el día 29 aún lo tiene', async () => {
    const { decision } = await seed();
    const other = await seed();
    fake.schedule('review-7');
    clock.set(new Date(T0 + 30 * DAY_MS - 1));
    await syncCheckinReminders(db, clock, fake);
    expect(fake.scheduled().sort()).toEqual([`checkin-${decision.id}`, `checkin-${other.decision.id}`, 'review-7'].sort());
    clock.set(new Date(T0 + 30 * DAY_MS));
    await syncCheckinReminders(db, clock, fake);
    // Sin depender de `pending_review` (D4): el status sigue active. Otros prefijos intactos.
    expect((await repos.decisions.getById(decision.id))?.status).toBe('active');
    expect(fake.scheduled()).toEqual(['review-7']);
  });

  it('es idempotente: sincronizar dos veces deja lo mismo', async () => {
    await seed();
    await seed();
    await syncCheckinReminders(db, clock, fake);
    const once = fake.requests();
    await syncCheckinReminders(db, clock, fake);
    expect(fake.requests()).toEqual(once);
  });

  it('serializa sincronizaciones concurrentes y nunca lanza: un fallo devuelve null sin registrar contenido', async () => {
    await seed();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing = { ...fake, scheduleAt: jest.fn(async () => Promise.reject(new Error(DILEMMA))) };
    const [a, b] = await Promise.all([syncCheckinReminders(db, clock, failing), syncCheckinReminders(db, clock, fake)]);
    expect(a).toBeNull();
    expect(b).toBe('granted');
    for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toContain('Lisboa');
    warn.mockRestore();
  });

  it.each(['es', 'en'] as const)('escenario 8 (%s): título, cuerpo, canal y data no contienen texto del Dilema ni de la Opción', async (language) => {
    await i18n.changeLanguage(language);
    const { decision } = await seed();
    await syncCheckinReminders(db, clock, fake);
    const [request] = fake.requests();
    const visible = JSON.stringify(request);
    for (const fragment of ['Lisboa', 'Mudarme', 'oferta', 'Supuesto del usuario']) expect(visible).not.toContain(fragment);
    expect(Object.keys(request.data).sort()).toEqual(['decisionId', 'kind']);
    expect(request.data).toEqual({ kind: 'checkin', decisionId: decision.id });
    expect(request.title).toBe(i18n.t('reminders.checkin.title'));
    expect(`${request.title} ${request.body}`).not.toMatch(/%/);
  });

  it('buildCheckinReminder usa el idioma activo (EN)', async () => {
    await i18n.changeLanguage('en');
    expect(buildCheckinReminder(4, 10)).toMatchObject({
      id: 'checkin-4',
      title: 'Assumption Check-in',
      body: '14 days have passed: check whether your Assumptions still hold.',
      channel: { id: 'checkin', name: 'Check-in reminders' },
    });
  });
});

describe('parseCheckinReminderData (D7)', () => {
  it('acepta solo { kind: "checkin", decisionId } con id entero seguro > 0', () => {
    expect(parseCheckinReminderData({ kind: 'checkin', decisionId: 7 })).toBe(7);
    for (const invalid of [
      null,
      undefined,
      'checkin-7',
      7,
      {},
      { kind: 'review', decisionId: 7 },
      { kind: 'checkin' },
      { kind: 'checkin', decisionId: '7' },
      { kind: 'checkin', decisionId: 1.5 },
      { kind: 'checkin', decisionId: 0 },
      { kind: 'checkin', decisionId: -3 },
      { kind: 'checkin', decisionId: Number.MAX_SAFE_INTEGER + 1 },
      { kind: 'checkin', decisionId: Number.NaN },
    ]) {
      expect(parseCheckinReminderData(invalid)).toBeNull();
    }
  });
});
