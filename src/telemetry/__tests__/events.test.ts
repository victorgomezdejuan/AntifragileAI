// beta-anonymous-events (scenario 3): closed payload and validator.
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
  it('closed list of four events', () => {
    expect(BETA_EVENT_NAMES).toEqual(['dilema_evaluado', 'decision_comprometida', 'checkin_completado', 'revision_revelada']);
  });

  it.each(EVENTS)('exact D2 keys and closed values (%o)', (event) => {
    const payload = buildBetaEventPayload(event, BETA_ID);
    const expectedKeys =
      event.name === 'decision_comprometida' ? ['betaId', 'decisionClass', 'event', 'schema'] : ['betaId', 'event', 'schema'];
    expect(Object.keys(payload).sort()).toEqual(expectedKeys);
    expect(payload).toMatchObject({ schema: 1, event: event.name, betaId: BETA_ID });
    Object.values(payload).forEach((value) => expect(CLOSED_VALUES.has(value)).toBe(true));
    // No free text: the only possible digits are those of the schema and the UUID.
    const serialized = JSON.stringify({ ...payload, betaId: undefined, schema: undefined });
    expect(serialized).not.toMatch(/\d/);
    expect(parseBetaEventPayload(payload)).toEqual({ ok: true, value: payload });
  });

  it('drops extra properties that arrive in the input', () => {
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
    ['extra key (text)', { schema: 1, event: 'dilema_evaluado', betaId: BETA_ID, dilemmaText: 'x' }],
    ['extra key (entity id)', { schema: 1, event: 'dilema_evaluado', betaId: BETA_ID, decisionId: 3 }],
    ['extra key (date)', { ...valid, at: 1700000000000 }],
    ['unknown name', { schema: 1, event: 'dilema_creado', betaId: BETA_ID }],
    ['different schema', { schema: 2, event: 'dilema_evaluado', betaId: BETA_ID }],
    ['no schema', { event: 'dilema_evaluado', betaId: BETA_ID }],
    ['betaId not a UUID', { schema: 1, event: 'dilema_evaluado', betaId: 'install_token_SEEDED_0000000000_0001' }],
    ['betaId UUID not v4', { schema: 1, event: 'dilema_evaluado', betaId: '3b241101-e2bb-1255-8caf-4136c566a962' }],
    ['decisionClass outside the list', { ...valid, decisionClass: 'otra' }],
    ['decision_comprometida without decisionClass', { schema: 1, event: 'decision_comprometida', betaId: BETA_ID }],
    ['decisionClass in another event', { schema: 1, event: 'checkin_completado', betaId: BETA_ID, decisionClass: 'canica' }],
  ])('rejects: %s', (_label, input) => {
    expect(parseBetaEventPayload(input)).toEqual({ ok: false });
  });

  it('accepts the valid payload', () => {
    expect(parseBetaEventPayload(valid)).toEqual({ ok: true, value: valid });
  });
});
