// review-reminder: sincronización idempotente de recordatorios `review-<id>` (D3/D4) con reloj
// simulado y planificador falso: disparo exacto en `scheduled_for` (escenario 1), frontera del día 30
// y conservación de las vencidas (2), cancelación al registrar (3), Revertidas (4), permiso (5),
// privacidad (6) y validación de los datos de una respuesta (D5).
import type { DecisionStatus, SqlDatabase } from '@/db';
import { canicaDecision, migratedDatabase, repositories } from '@/db/testing/fixtures';
import { i18n } from '@/i18n';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';

import { buildReviewReminder, parseReviewReminderData, reviewReminderId, syncReviewReminders } from '../reminders';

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
  await i18n.changeLanguage('es');
});

const DILEMMA = 'Mudarme a Lisboa con mi pareja';
const OPTION = 'Aceptar la oferta de Lisboa';
const CRITERION = 'Criterio centinela de Oporto';
const ASSUMPTION = 'Supuesto centinela del usuario';

async function seed(opts: { status?: DecisionStatus } = {}) {
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    successCriterion: CRITERION,
    status: opts.status ?? 'active',
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: ASSUMPTION, weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  return { decision, review };
}

async function recordOutcome(reviewId: number) {
  await db.run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
    clock.now().getTime(),
    reviewId,
  ]);
}

const requestOf = (decisionId: number) => fake.requests().find((r) => r.id === reviewReminderId(decisionId));

describe('syncReviewReminders (review-reminder, D3/D4)', () => {
  it.each([
    ['T0', 0],
    ['T0 + 29 d', 29 * DAY_MS],
    ['T0 + 30 d − 1 ms', 30 * DAY_MS - 1],
  ])('escenario 1 (reloj en %s): programa review-<id> en scheduled_for = T0 + 30 d exacto', async (_label, offset) => {
    const { decision, review } = await seed();
    expect(review.scheduledFor).toBe(T0 + 30 * DAY_MS);
    clock.set(new Date(T0 + offset));
    await expect(syncReviewReminders(db, clock, fake)).resolves.toBe('granted');
    expect(fake.requests()).toEqual([
      {
        id: `review-${decision.id}`,
        fireAt: T0 + 30 * DAY_MS,
        title: 'Revisión a Ciegas',
        body: 'Han pasado 30 días: registra qué ocurrió antes de ver lo que pensabas.',
        data: { kind: 'review', decisionId: decision.id },
        channel: { id: 'review', name: 'Recordatorios de Revisión' },
      },
    ]);
  });

  it('escenario 1: con advanceBy a lo largo del calendario el disparo no se mueve de scheduled_for', async () => {
    const { decision } = await seed();
    await syncReviewReminders(db, clock, fake);
    expect(requestOf(decision.id)?.fireAt).toBe(T0 + 30 * DAY_MS);
    clock.advanceBy(29 * DAY_MS);
    await syncReviewReminders(db, clock, fake);
    expect(requestOf(decision.id)?.fireAt).toBe(T0 + 30 * DAY_MS);
    clock.advanceBy(DAY_MS - 1);
    await syncReviewReminders(db, clock, fake);
    expect(requestOf(decision.id)?.fireAt).toBe(T0 + 30 * DAY_MS);
    expect(fake.scheduled()).toEqual([`review-${decision.id}`]);
  });

  it.each([
    ['T0 + 30 d', 30 * DAY_MS],
    ['T0 + 31 d', 31 * DAY_MS],
  ])('escenario 2 (reloj en %s): sin review-<id> programado no programa nada', async (_label, offset) => {
    fake.setPermission('undetermined');
    await seed();
    clock.set(new Date(T0 + offset));
    await expect(syncReviewReminders(db, clock, fake)).resolves.toBe('undetermined');
    expect(fake.scheduled()).toEqual([]);
    // Sin Revisiones futuras no se pide el permiso.
    expect(fake.permissionRequests()).toBe(0);
  });

  it.each([
    ['T0 + 30 d', 30 * DAY_MS],
    ['T0 + 31 d', 31 * DAY_MS],
  ])('escenario 2 (reloj en %s): un review-<id> ya programado de una elegible vencida se conserva', async (_label, offset) => {
    const { decision } = await seed();
    await syncReviewReminders(db, clock, fake);
    const before = requestOf(decision.id);
    expect(before?.fireAt).toBe(T0 + 30 * DAY_MS);
    clock.set(new Date(T0 + offset));
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled()).toEqual([`review-${decision.id}`]);
    expect(requestOf(decision.id)).toEqual(before);
  });

  it('escenario 2: conservación también con otra elegible futura (permiso concedido)', async () => {
    const due = await seed();
    clock.advanceBy(DAY_MS);
    const fresh = await seed();
    clock.set(new Date(T0));
    await syncReviewReminders(db, clock, fake);
    clock.set(new Date(T0 + 30 * DAY_MS));
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled().sort()).toEqual([`review-${due.decision.id}`, `review-${fresh.decision.id}`].sort());
    expect(requestOf(fresh.decision.id)?.fireAt).toBe(T0 + 31 * DAY_MS);
  });

  it('escenario 3: registrar el Resultado Real cancela su review-<id>; los checkin-* y otros ids siguen', async () => {
    const first = await seed();
    const second = await seed();
    fake.schedule('checkin-1');
    fake.schedule('other-9');
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled().sort()).toEqual(
      [`review-${first.decision.id}`, `review-${second.decision.id}`, 'checkin-1', 'other-9'].sort(),
    );

    clock.advanceBy(30 * DAY_MS);
    await recordOutcome(first.review.id);
    await db.run("UPDATE decision SET status = 'reviewed' WHERE id = ?", [first.decision.id]);
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled().sort()).toEqual([`review-${second.decision.id}`, 'checkin-1', 'other-9'].sort());
  });

  it('escenario 3: una Revertida con el Resultado Real registrado tampoco conserva su review-<id>', async () => {
    const { decision, review } = await seed({ status: 'reverted' });
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled()).toEqual([`review-${decision.id}`]);
    await recordOutcome(review.id);
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled()).toEqual([]);
  });

  it('escenario 3: review-* huérfanos (Decisión inexistente o archivada) se cancelan', async () => {
    const archived = await seed({ status: 'archived' });
    fake.schedule('review-999');
    fake.schedule(`review-${archived.decision.id}`);
    fake.schedule('checkin-999');
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled()).toEqual(['checkin-999']);
  });

  it('escenario 4: una Decisión reverted sin Resultado Real y scheduled_for futuro tiene review-<id>', async () => {
    const { decision } = await seed({ status: 'reverted' });
    await syncReviewReminders(db, clock, fake);
    expect(requestOf(decision.id)?.fireAt).toBe(T0 + 30 * DAY_MS);
  });

  it('D3: pending_review sin registrar es elegible; reviewed y archived no', async () => {
    const pending = await seed({ status: 'pending_review' });
    await seed({ status: 'reviewed' });
    await seed({ status: 'archived' });
    await syncReviewReminders(db, clock, fake);
    expect(fake.scheduled()).toEqual([`review-${pending.decision.id}`]);
  });

  it('escenario 5: sin elegibles futuras no pide el permiso y devuelve el actual', async () => {
    fake.setPermission('undetermined');
    await expect(syncReviewReminders(db, clock, fake)).resolves.toBe('undetermined');
    expect(fake.permissionRequests()).toBe(0);
  });

  it('escenario 5: undetermined con una elegible futura lo pide una vez y, concedido, programa', async () => {
    fake.setPermission('undetermined');
    const { decision } = await seed();
    await expect(syncReviewReminders(db, clock, fake)).resolves.toBe('granted');
    expect(fake.permissionRequests()).toBe(1);
    expect(requestOf(decision.id)).toBeDefined();
    await syncReviewReminders(db, clock, fake);
    expect(fake.permissionRequests()).toBe(1);
  });

  it('escenario 5: undetermined denegado al pedirlo no programa nada', async () => {
    fake.setPermission('undetermined');
    fake.setRequestOutcome('denied');
    await seed();
    await expect(syncReviewReminders(db, clock, fake)).resolves.toBe('denied');
    expect(fake.permissionRequests()).toBe(1);
    expect(fake.scheduled()).toEqual([]);
  });

  it('escenario 5: permiso denied cancela los review-* previos y no toca otros ids', async () => {
    const { decision } = await seed();
    await syncReviewReminders(db, clock, fake);
    fake.schedule('checkin-7');
    fake.setPermission('denied');
    await expect(syncReviewReminders(db, clock, fake)).resolves.toBe('denied');
    expect(fake.scheduled()).toEqual(['checkin-7']);
    expect(fake.permissionRequests()).toBe(0);
    expect(requestOf(decision.id)).toBeUndefined();
  });

  it('es idempotente: sincronizar dos veces deja lo mismo', async () => {
    await seed();
    await seed();
    await syncReviewReminders(db, clock, fake);
    const once = fake.requests();
    await syncReviewReminders(db, clock, fake);
    expect(fake.requests()).toEqual(once);
  });

  it('serializa sincronizaciones concurrentes y nunca lanza: un fallo devuelve null sin registrar contenido', async () => {
    await seed();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const order: string[] = [];
    const failing = {
      ...fake,
      scheduleAt: jest.fn(async () => {
        order.push('failing');
        throw new Error(DILEMMA);
      }),
    };
    const tracked = {
      ...fake,
      scheduleAt: async (request: Parameters<typeof fake.scheduleAt>[0]) => {
        order.push('ok');
        await fake.scheduleAt(request);
      },
    };
    const [a, b] = await Promise.all([syncReviewReminders(db, clock, failing), syncReviewReminders(db, clock, tracked)]);
    expect(a).toBeNull();
    expect(b).toBe('granted');
    expect(order).toEqual(['failing', 'ok']);
    for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toContain('Lisboa');
    warn.mockRestore();
  });

  it.each(['es', 'en'] as const)(
    'escenario 6 (%s): título, cuerpo, canal y data no contienen texto del Dilema, Opción, Criterio ni Supuestos',
    async (language) => {
      await i18n.changeLanguage(language);
      const { decision } = await seed();
      await syncReviewReminders(db, clock, fake);
      const [request] = fake.requests();
      const visible = JSON.stringify(request);
      for (const fragment of ['Lisboa', 'Mudarme', 'oferta', 'Oporto', 'centinela', 'canica']) {
        expect(visible).not.toContain(fragment);
      }
      expect(Object.keys(request.data).sort()).toEqual(['decisionId', 'kind']);
      expect(request.data).toEqual({ kind: 'review', decisionId: decision.id });
      expect(request.title).toBe(i18n.t('reminders.review.title'));
      expect(`${request.title} ${request.body}`).not.toMatch(/%/);
    },
  );

  it('buildReviewReminder usa el idioma activo (EN)', async () => {
    await i18n.changeLanguage('en');
    expect(buildReviewReminder(4, 10)).toEqual({
      id: 'review-4',
      fireAt: 10,
      title: 'Blind Review',
      body: '30 days have passed: record what happened before you see what you thought.',
      data: { kind: 'review', decisionId: 4 },
      channel: { id: 'review', name: 'Blind Review reminders' },
    });
  });
});

describe('parseReviewReminderData (D5)', () => {
  it('acepta solo { kind: "review", decisionId } con id entero seguro > 0', () => {
    expect(parseReviewReminderData({ kind: 'review', decisionId: 7 })).toBe(7);
    for (const invalid of [
      null,
      undefined,
      'review-7',
      7,
      {},
      { kind: 'checkin', decisionId: 7 },
      { kind: 'review' },
      { kind: 'review', decisionId: '7' },
      { kind: 'review', decisionId: 1.5 },
      { kind: 'review', decisionId: 0 },
      { kind: 'review', decisionId: -3 },
      { kind: 'review', decisionId: Number.MAX_SAFE_INTEGER + 1 },
      { kind: 'review', decisionId: Number.NaN },
    ]) {
      expect(parseReviewReminderData(invalid)).toBeNull();
    }
  });
});
