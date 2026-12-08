import { DRAFT_LIMITS } from '@/intake/drafts';
import { FACT_FIELD_VALUES, FACT_FIELDS, FACTS_LIMITS } from '@/intake/facts';
import {
  EXTRACTED_FACT_FIELDS,
  EXTRACTED_FACT_VALUES,
  EXTRACTION_LIMITS,
  parseExtractionRequest,
  parseExtractionResult,
} from '@/llm';

type Json = Record<string, unknown>;

const facts = (overrides: Json = {}): Json => ({
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: null,
  subtractiveAlternativeExists: null,
  reliesOnUntestedNovelty: false,
  longStandingAlternativeExists: null,
  affectsOthers: null,
  reliesOnAdviceWithoutSkin: false,
  ruinDomains: [],
  lMaxText: '  Perder un mes  ',
  upsideText: '',
  ...overrides,
});

const option = (description: string, isStatusQuo: boolean, overrides: Json = {}): Json => ({
  description,
  isStatusQuo,
  facts: facts(overrides),
});

const result = (overrides: Json = {}): Json => ({
  options: [option('Abrir la tienda', false), option('Seguir como ahora', true)],
  candidateAssumptions: ['Hay demanda en el barrio'],
  crisisSignal: false,
  ...overrides,
});

describe('contrato de extracción', () => {
  it('los campos y valores de los hechos son los del formulario', () => {
    expect([...EXTRACTED_FACT_FIELDS]).toEqual([...FACT_FIELDS]);
    for (const field of FACT_FIELDS) {
      expect([...EXTRACTED_FACT_VALUES[field]]).toEqual([...FACT_FIELD_VALUES[field]]);
    }
  });

  it('los límites son espejo de DRAFT_LIMITS y FACTS_LIMITS', () => {
    expect(EXTRACTION_LIMITS.textMax).toBe(DRAFT_LIMITS.textMax);
    expect(EXTRACTION_LIMITS.optionMax).toBe(DRAFT_LIMITS.optionMax);
    expect(EXTRACTION_LIMITS.userOptionsMax).toBe(DRAFT_LIMITS.userOptionsMax);
    expect(EXTRACTION_LIMITS.factTextMax).toBe(FACTS_LIMITS.textMax);
    expect(EXTRACTION_LIMITS.resultOptionsMax).toBe(DRAFT_LIMITS.userOptionsMax + 1);
  });
});

describe('parseExtractionRequest', () => {
  it('acepta y normaliza una petición válida', () => {
    expect(parseExtractionRequest({ language: 'es', text: '  Mi dilema  ', options: [' A ', 'B'] })).toEqual({
      ok: true,
      value: { language: 'es', text: 'Mi dilema', options: ['A', 'B'] },
    });
    expect(parseExtractionRequest({ language: 'en', text: 'x'.repeat(2000) }).ok).toBe(true);
    expect(parseExtractionRequest({ language: 'en', text: 'x', options: [] }).ok).toBe(true);
  });

  it.each([
    ['no objeto', 'texto', 'not_object'],
    ['array', [], 'not_object'],
    ['clave extra', { language: 'es', text: 'x', extra: true }, 'unknown_key'],
    ['idioma fr', { language: 'fr', text: 'x' }, 'invalid_language'],
    ['texto vacío', { language: 'es', text: '   ' }, 'invalid_text'],
    ['texto no string', { language: 'es', text: 3 }, 'invalid_text'],
    ['texto de 2001', { language: 'es', text: 'x'.repeat(2001) }, 'text_too_long'],
    ['opciones no array', { language: 'es', text: 'x', options: 'A' }, 'invalid_options'],
    ['opción vacía', { language: 'es', text: 'x', options: [' '] }, 'invalid_options'],
    ['6 opciones', { language: 'es', text: 'x', options: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'too_many_options'],
    ['opción de 201', { language: 'es', text: 'x', options: ['x'.repeat(201)] }, 'option_too_long'],
  ])('rechaza %s', (_name, input, code) => {
    expect(parseExtractionRequest(input)).toEqual({ ok: false, code });
  });
});

describe('parseExtractionResult', () => {
  it('acepta un resultado válido, con null en hechos y textos recortados', () => {
    const parsed = parseExtractionResult(result());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.options).toHaveLength(2);
    expect(parsed.value.options[0].facts.lMaxText).toBe('Perder un mes');
    expect(parsed.value.options[0].facts.affectsOthers).toBeNull();
    expect(Object.keys(parsed.value).sort()).toEqual(['candidateAssumptions', 'crisisSignal', 'options']);
  });

  it('acepta 5 propias + statu quo y ningún Supuesto', () => {
    const options = ['a', 'b', 'c', 'd', 'e'].map((d) => option(d, false)).concat([option('sq', true)]);
    expect(parseExtractionResult(result({ options, candidateAssumptions: [] })).ok).toBe(true);
  });

  it.each([
    ['no objeto', null, 'not_object'],
    ['campo extra confidence: 0.8', result({ confidence: 0.8 }), 'unknown_key'],
    ['probabilidad en la Opción', result({ options: [{ ...option('a', false), probability: 0.3 }] }), 'unknown_key'],
    ['campo extra en hechos', result({ options: [option('a', false, { ruinProbability: 0.1 })] }), 'unknown_key'],
    ['falta crisisSignal', (() => { const r = result(); delete r.crisisSignal; return r; })(), 'missing_key'],
    ['falta un hecho', (() => { const f = facts(); delete f.affectsOthers; return result({ options: [{ description: 'a', isStatusQuo: false, facts: f }] }); })(), 'missing_key'],
    ['sin Opciones', result({ options: [] }), 'invalid_options'],
    ['7 Opciones', result({ options: [1, 2, 3, 4, 5, 6, 7].map((i) => option(`o${i}`, i === 7)) }), 'too_many_options'],
    ['2 statu quo', result({ options: [option('a', true), option('b', true)] }), 'too_many_status_quo'],
    ['6 propias', result({ options: [1, 2, 3, 4, 5, 6].map((i) => option(`o${i}`, false)) }), 'too_many_user_options'],
    ['descripción de 201', result({ options: [option('x'.repeat(201), false)] }), 'invalid_description'],
    ['descripción vacía', result({ options: [option('  ', false)] }), 'invalid_description'],
    ['isStatusQuo no booleano', result({ options: [{ ...option('a', false), isStatusQuo: 'no' }] }), 'invalid_options'],
    ['valor fuera de enum', result({ options: [option('a', false, { reversibility: 'maybe' })] }), 'invalid_fact'],
    ['número en un hecho', result({ options: [option('a', false, { lMaxMagnitude: 0.7 })] }), 'invalid_fact'],
    ['booleano como texto', result({ options: [option('a', false, { ruinRisk: 'true' })] }), 'invalid_fact'],
    ['ámbito desconocido', result({ options: [option('a', false, { ruinDomains: ['career'] })] }), 'invalid_ruin_domains'],
    ['ámbito repetido', result({ options: [option('a', false, { ruinDomains: ['health', 'health'] })] }), 'invalid_ruin_domains'],
    ['lMaxText de 201', result({ options: [option('a', false, { lMaxText: 'x'.repeat(201) })] }), 'invalid_fact_text'],
    ['upsideText null', result({ options: [option('a', false, { upsideText: null })] }), 'invalid_fact_text'],
    ['6 Supuestos', result({ candidateAssumptions: ['a', 'b', 'c', 'd', 'e', 'f'] }), 'invalid_assumptions'],
    ['Supuesto vacío', result({ candidateAssumptions: [' '] }), 'invalid_assumptions'],
    ['Supuesto de 201', result({ candidateAssumptions: ['x'.repeat(201)] }), 'invalid_assumptions'],
    ['crisisSignal no booleano', result({ crisisSignal: 'yes' }), 'invalid_crisis_signal'],
  ])('rechaza %s', (_name, input, code) => {
    expect(parseExtractionResult(input)).toEqual({ ok: false, code });
  });
});
