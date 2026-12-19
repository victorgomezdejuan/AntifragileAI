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
  harmAccelerates: null,
  upsideShape: 'open',
  upsideMagnitude: null,
  gainsFromVariability: null,
  addsComplexity: null,
  subtractiveAlternativeExists: null,
  reliesOnUntestedNovelty: false,
  longStandingAlternativeExists: null,
  affectsOthers: null,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  opensOptions: null,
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

describe('extraction contract', () => {
  it('the fact fields and values are those of the form', () => {
    expect([...EXTRACTED_FACT_FIELDS]).toEqual([...FACT_FIELDS]);
    for (const field of FACT_FIELDS) {
      expect([...EXTRACTED_FACT_VALUES[field]]).toEqual([...FACT_FIELD_VALUES[field]]);
    }
  });

  it('the limits mirror DRAFT_LIMITS and FACTS_LIMITS', () => {
    expect(EXTRACTION_LIMITS.textMax).toBe(DRAFT_LIMITS.textMax);
    expect(EXTRACTION_LIMITS.optionMax).toBe(DRAFT_LIMITS.optionMax);
    expect(EXTRACTION_LIMITS.userOptionsMax).toBe(DRAFT_LIMITS.userOptionsMax);
    expect(EXTRACTION_LIMITS.factTextMax).toBe(FACTS_LIMITS.textMax);
    expect(EXTRACTION_LIMITS.resultOptionsMax).toBe(DRAFT_LIMITS.userOptionsMax + 1);
  });
});

describe('parseExtractionRequest', () => {
  it('accepts and normalizes a valid request', () => {
    expect(parseExtractionRequest({ language: 'es', text: '  Mi dilema  ', options: [' A ', 'B'] })).toEqual({
      ok: true,
      value: { language: 'es', text: 'Mi dilema', options: ['A', 'B'] },
    });
    expect(parseExtractionRequest({ language: 'en', text: 'x'.repeat(2000) }).ok).toBe(true);
    expect(parseExtractionRequest({ language: 'en', text: 'x', options: [] }).ok).toBe(true);
  });

  it.each([
    ['not an object', 'texto', 'not_object'],
    ['array', [], 'not_object'],
    ['extra key', { language: 'es', text: 'x', extra: true }, 'unknown_key'],
    ['language fr', { language: 'fr', text: 'x' }, 'invalid_language'],
    ['empty text', { language: 'es', text: '   ' }, 'invalid_text'],
    ['non-string text', { language: 'es', text: 3 }, 'invalid_text'],
    ['text of 2001', { language: 'es', text: 'x'.repeat(2001) }, 'text_too_long'],
    ['options not an array', { language: 'es', text: 'x', options: 'A' }, 'invalid_options'],
    ['empty option', { language: 'es', text: 'x', options: [' '] }, 'invalid_options'],
    ['6 options', { language: 'es', text: 'x', options: ['a', 'b', 'c', 'd', 'e', 'f'] }, 'too_many_options'],
    ['option of 201', { language: 'es', text: 'x', options: ['x'.repeat(201)] }, 'option_too_long'],
  ])('rejects %s', (_name, input, code) => {
    expect(parseExtractionRequest(input)).toEqual({ ok: false, code });
  });
});

describe('parseExtractionResult', () => {
  it('accepts a valid result, with null facts and trimmed texts', () => {
    const parsed = parseExtractionResult(result());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.options).toHaveLength(2);
    expect(parsed.value.options[0].facts.lMaxText).toBe('Perder un mes');
    expect(parsed.value.options[0].facts.affectsOthers).toBeNull();
    expect(Object.keys(parsed.value).sort()).toEqual(['candidateAssumptions', 'crisisSignal', 'options']);
  });

  it.each(['much_larger', 'not_much_larger', null])('accepts upsideMagnitude %p', (upsideMagnitude) => {
    const parsed = parseExtractionResult(result({ options: [option('a', false, { upsideShape: 'bounded', upsideMagnitude })] }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.options[0].facts.upsideMagnitude).toBe(upsideMagnitude);
  });

  it.each([
    [true, false],
    [false, true],
    [null, null],
  ])('accepts harmAccelerates %p and gainsFromVariability %p', (harmAccelerates, gainsFromVariability) => {
    const parsed = parseExtractionResult(result({ options: [option('a', false, { harmAccelerates, gainsFromVariability })] }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.options[0].facts.harmAccelerates).toBe(harmAccelerates);
    expect(parsed.value.options[0].facts.gainsFromVariability).toBe(gainsFromVariability);
  });

  it('accepts 5 user Options + status quo and no Assumption', () => {
    const options = ['a', 'b', 'c', 'd', 'e'].map((d) => option(d, false)).concat([option('sq', true)]);
    expect(parseExtractionResult(result({ options, candidateAssumptions: [] })).ok).toBe(true);
  });

  it.each([
    ['not an object', null, 'not_object'],
    ['extra field confidence: 0.8', result({ confidence: 0.8 }), 'unknown_key'],
    ['probability on the Option', result({ options: [{ ...option('a', false), probability: 0.3 }] }), 'unknown_key'],
    ['extra field in facts', result({ options: [option('a', false, { ruinProbability: 0.1 })] }), 'unknown_key'],
    ['missing crisisSignal', (() => { const r = result(); delete r.crisisSignal; return r; })(), 'missing_key'],
    ['missing a fact', (() => { const f = facts(); delete f.affectsOthers; return result({ options: [{ description: 'a', isStatusQuo: false, facts: f }] }); })(), 'missing_key'],
    ['missing upsideMagnitude', (() => { const f = facts(); delete f.upsideMagnitude; return result({ options: [{ description: 'a', isStatusQuo: false, facts: f }] }); })(), 'missing_key'],
    ['upsideMagnitude outside the enum', result({ options: [option('a', false, { upsideMagnitude: 'huge' })] }), 'invalid_fact'],
    ['numeric upsideMagnitude', result({ options: [option('a', false, { upsideMagnitude: 10 })] }), 'invalid_fact'],
    ['missing harmAccelerates', (() => { const f = facts(); delete f.harmAccelerates; return result({ options: [{ description: 'a', isStatusQuo: false, facts: f }] }); })(), 'missing_key'],
    ['missing gainsFromVariability', (() => { const f = facts(); delete f.gainsFromVariability; return result({ options: [{ description: 'a', isStatusQuo: false, facts: f }] }); })(), 'missing_key'],
    ['string harmAccelerates', result({ options: [option('a', false, { harmAccelerates: 'yes' })] }), 'invalid_fact'],
    ['numeric gainsFromVariability', result({ options: [option('a', false, { gainsFromVariability: 1 })] }), 'invalid_fact'],
    ['no Options', result({ options: [] }), 'invalid_options'],
    ['7 Opciones', result({ options: [1, 2, 3, 4, 5, 6, 7].map((i) => option(`o${i}`, i === 7)) }), 'too_many_options'],
    ['2 status quo', result({ options: [option('a', true), option('b', true)] }), 'too_many_status_quo'],
    ['6 user Options', result({ options: [1, 2, 3, 4, 5, 6].map((i) => option(`o${i}`, false)) }), 'too_many_user_options'],
    ['description of 201', result({ options: [option('x'.repeat(201), false)] }), 'invalid_description'],
    ['empty description', result({ options: [option('  ', false)] }), 'invalid_description'],
    ['non-boolean isStatusQuo', result({ options: [{ ...option('a', false), isStatusQuo: 'no' }] }), 'invalid_options'],
    ['value outside the enum', result({ options: [option('a', false, { reversibility: 'maybe' })] }), 'invalid_fact'],
    ['number in a fact', result({ options: [option('a', false, { lMaxMagnitude: 0.7 })] }), 'invalid_fact'],
    ['boolean as text', result({ options: [option('a', false, { ruinRisk: 'true' })] }), 'invalid_fact'],
    ['unknown domain', result({ options: [option('a', false, { ruinDomains: ['career'] })] }), 'invalid_ruin_domains'],
    ['repeated domain', result({ options: [option('a', false, { ruinDomains: ['health', 'health'] })] }), 'invalid_ruin_domains'],
    ['lMaxText of 201', result({ options: [option('a', false, { lMaxText: 'x'.repeat(201) })] }), 'invalid_fact_text'],
    ['upsideText null', result({ options: [option('a', false, { upsideText: null })] }), 'invalid_fact_text'],
    ['6 Assumptions', result({ candidateAssumptions: ['a', 'b', 'c', 'd', 'e', 'f'] }), 'invalid_assumptions'],
    ['empty Assumption', result({ candidateAssumptions: [' '] }), 'invalid_assumptions'],
    ['Assumption of 201', result({ candidateAssumptions: ['x'.repeat(201)] }), 'invalid_assumptions'],
    ['non-boolean crisisSignal', result({ crisisSignal: 'yes' }), 'invalid_crisis_signal'],
  ])('rejects %s', (_name, input, code) => {
    expect(parseExtractionResult(input)).toEqual({ ok: false, code });
  });
});
