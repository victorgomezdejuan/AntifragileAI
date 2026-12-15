// beta-anonymous-events (escenario 3): payload cerrado y validador.
import {
  BETA_EVENT_NAMES,
  buildBetaEventPayload,
  parseBetaEventPayload,
  type BetaEvent,
} from '..';

const BETA_ID = '3b241101-e2bb-4255-8caf-4136c566a962';

const EVENTS: BetaEvent[] = [
  { name: 'dilema_evaluado' },
  { name: 'decision_comprometida', decisionClass: 'canica' },
  { name: 'decision_comprometida', decisionClass: 'ventana' },
  { name: 'checkin_completado' },
  { name: 'revision_revelada' },
];

const CLOSED_VALUES = new Set<unknown>([1, BETA_ID, ...BETA_EVENT_NAMES, 'canica', 'ventana']);

describe('buildBetaEventPayload', () => {
  it('lista cerrada de cuatro eventos', () => {
    expect(BETA_EVENT_NAMES).toEqual(['dilema_evaluado', 'decision_comprometida', 'checkin_completado', 'revision_revelada']);
  });

  it.each(EVENTS)('claves exactas de D2 y valores cerrados (%o)', (event) => {
    const payload = buildBetaEventPayload(event, BETA_ID);
    const expectedKeys =
      event.name === 'decision_comprometida' ? ['betaId', 'decisionClass', 'event', 'schema'] : ['betaId', 'event', 'schema'];
    expect(Object.keys(payload).sort()).toEqual(expectedKeys);
    expect(payload).toMatchObject({ schema: 1, event: event.name, betaId: BETA_ID });
    Object.values(payload).forEach((value) => expect(CLOSED_VALUES.has(value)).toBe(true));
    // Sin texto libre: los únicos dígitos posibles son los del esquema y del UUID.
    const serialized = JSON.stringify({ ...payload, betaId: undefined, schema: undefined });
    expect(serialized).not.toMatch(/\d/);
    expect(parseBetaEventPayload(payload)).toEqual({ ok: true, value: payload });
  });

  it('descarta propiedades extra que lleguen en la entrada', () => {
    const event = { name: 'dilema_evaluado', dilemmaText: 'texto secreto', decisionId: 7 } as unknown as BetaEvent;
    expect(buildBetaEventPayload(event, BETA_ID)).toEqual({ schema: 1, event: 'dilema_evaluado', betaId: BETA_ID });
  });
});

describe('parseBetaEventPayload', () => {
  const valid = { schema: 1, event: 'decision_comprometida', betaId: BETA_ID, decisionClass: 'ventana' };

  it.each([
    ['null', null],
    ['array', []],
    ['string', 'dilema_evaluado'],
    ['clave extra (texto)', { schema: 1, event: 'dilema_evaluado', betaId: BETA_ID, dilemmaText: 'x' }],
    ['clave extra (id de entidad)', { schema: 1, event: 'dilema_evaluado', betaId: BETA_ID, decisionId: 3 }],
    ['clave extra (fecha)', { ...valid, at: 1700000000000 }],
    ['nombre desconocido', { schema: 1, event: 'dilema_creado', betaId: BETA_ID }],
    ['esquema distinto', { schema: 2, event: 'dilema_evaluado', betaId: BETA_ID }],
    ['sin esquema', { event: 'dilema_evaluado', betaId: BETA_ID }],
    ['betaId no UUID', { schema: 1, event: 'dilema_evaluado', betaId: 'install_token_SEEDED_0000000000_0001' }],
    ['betaId UUID no v4', { schema: 1, event: 'dilema_evaluado', betaId: '3b241101-e2bb-1255-8caf-4136c566a962' }],
    ['decisionClass fuera de lista', { ...valid, decisionClass: 'otra' }],
    ['decision_comprometida sin decisionClass', { schema: 1, event: 'decision_comprometida', betaId: BETA_ID }],
    ['decisionClass en otro evento', { schema: 1, event: 'checkin_completado', betaId: BETA_ID, decisionClass: 'canica' }],
  ])('rechaza: %s', (_label, input) => {
    expect(parseBetaEventPayload(input)).toEqual({ ok: false });
  });

  it('acepta el payload válido', () => {
    expect(parseBetaEventPayload(valid)).toEqual({ ok: true, value: valid });
  });
});
