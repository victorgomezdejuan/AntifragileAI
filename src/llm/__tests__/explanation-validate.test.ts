// llm-explanations (D2, D3, D7): closed explanations contract. The LLM cannot add, remove or change
// Engine conclusions or slip in numbers: any deviation invalidates the whole response.
import { SIGNAL_CODES } from '@/intake';
import {
  EXPLAINED_SIGNAL_CODES,
  EXPLANATION_LIMITS,
  explanationItemId,
  parseExplanationItem,
  parseExplanationRequest,
  parseExplanationResult,
  type ExplanationRequest,
} from '@/llm';

const REQUEST_JSON = {
  language: 'es',
  text: '  ¿Dejo la consultora para abrir una cafetería?  ',
  options: [
    { key: 'o1', description: ' Abrir la cafetería ', isStatusQuo: false, class: 'ventana', profile: 'concave' },
    { key: 'o2', description: 'Seguir como ahora', isStatusQuo: true, class: 'canica', profile: 'linear' },
  ],
  items: [
    { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
    { id: 'signal:o1:via_negativa', kind: 'signal', option: 'o1', code: 'via_negativa', byDoubt: false },
    { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: true },
  ],
};

const request = (): ExplanationRequest => {
  const parsed = parseExplanationRequest(REQUEST_JSON);
  if (!parsed.ok) throw new Error(parsed.code);
  return parsed.value;
};

const TEXT = 'Abrir la cafetería puede costarte más de lo que te devuelve: la pérdida no tiene techo claro.';

describe('explanations contract', () => {
  it('the contract Signal codes are those of the Evaluation (without importing @/intake from the contract)', () => {
    expect([...EXPLAINED_SIGNAL_CODES]).toEqual([...SIGNAL_CODES]);
  });

  it('derived id: warning:o<n> and signal:o<n>:<code>', () => {
    expect(explanationItemId('warning', 'o1', 'concave_profile')).toBe('warning:o1');
    expect(explanationItemId('signal', 'o3', 'lindy')).toBe('signal:o3:lindy');
  });
});

describe('parseExplanationRequest', () => {
  it('accepts and normalizes (trim) a valid request', () => {
    const parsed = request();
    expect(parsed.text).toBe('¿Dejo la consultora para abrir una cafetería?');
    expect(parsed.options[0].description).toBe('Abrir la cafetería');
    expect(parsed.items.map((item) => item.id)).toEqual(['warning:o1', 'signal:o1:via_negativa', 'signal:o2:lindy']);
  });

  const withItems = (items: unknown[]) => ({ ...REQUEST_JSON, items });
  const withOptions = (options: unknown[]) => ({ ...REQUEST_JSON, options, items: [REQUEST_JSON.items[0]] });

  it.each([
    ['not an object', 'x', 'not_object'],
    ['extra key', { ...REQUEST_JSON, confidence: 'alta' }, 'unknown_key'],
    ['missing items', { language: 'es', text: 'x', options: REQUEST_JSON.options }, 'missing_key'],
    ['language', { ...REQUEST_JSON, language: 'fr' }, 'invalid_language'],
    ['empty text', { ...REQUEST_JSON, text: '  ' }, 'invalid_text'],
    ['long text', { ...REQUEST_JSON, text: 'x'.repeat(EXPLANATION_LIMITS.textMax + 1) }, 'text_too_long'],
    ['no Options', { ...REQUEST_JSON, options: [] }, 'invalid_options'],
    ['seven Options', withOptions(Array.from({ length: 7 }, (_, i) => ({ ...REQUEST_JSON.options[0], key: `o${i + 1}` }))), 'too_many_options'],
    ['Option key out of order', withOptions([{ ...REQUEST_JSON.options[0], key: 'o2' }]), 'invalid_options'],
    ['Option with an extra key', withOptions([{ ...REQUEST_JSON.options[0], probability: 'x' }]), 'unknown_key'],
    ['long Option', withOptions([{ ...REQUEST_JSON.options[0], description: 'x'.repeat(201) }]), 'option_too_long'],
    ['unknown class', withOptions([{ ...REQUEST_JSON.options[0], class: 'mixta' }]), 'invalid_options'],
    ['two status quo', withOptions([{ ...REQUEST_JSON.options[1], key: 'o1' }, REQUEST_JSON.options[1]]), 'invalid_options'],
    ['no slots', withItems([]), 'invalid_items'],
    ['thirty-one slots', withItems(Array.from({ length: 31 }, () => REQUEST_JSON.items[0])), 'too_many_items'],
    ['slot with mismatching id', withItems([{ ...REQUEST_JSON.items[0], id: 'warning:o2' }]), 'invalid_item'],
    ['slot for a nonexistent Option', withItems([{ id: 'warning:o3', kind: 'warning', option: 'o3', code: 'concave_profile', byDoubt: false }]), 'invalid_item'],
    ['unknown Signal code', withItems([{ id: 'signal:o1:fragile', kind: 'signal', option: 'o1', code: 'fragile', byDoubt: false }]), 'invalid_item'],
    ['Warning with a Signal code', withItems([{ id: 'warning:o1', kind: 'warning', option: 'o1', code: 'lindy', byDoubt: false }]), 'invalid_item'],
    ['non-boolean byDoubt', withItems([{ ...REQUEST_JSON.items[0], byDoubt: 'no' }]), 'invalid_item'],
    ['duplicate slot', withItems([REQUEST_JSON.items[0], REQUEST_JSON.items[0]]), 'duplicate_item'],
  ])('%s -> %s', (_name, input, code) => {
    expect(parseExplanationRequest(input)).toEqual({ ok: false, code });
  });

  it('parseExplanationItem validates the shape of a stored slot', () => {
    expect(parseExplanationItem(REQUEST_JSON.items[2]).ok).toBe(true);
    expect(parseExplanationItem({ ...REQUEST_JSON.items[2], extra: true }).ok).toBe(false);
  });
});

describe('parseExplanationResult: the LLM cannot alter class, profile or Warnings', () => {
  it('accepts texts for requested slots and allows missing slots', () => {
    expect(parseExplanationResult({ explanations: [{ id: 'warning:o1', text: `  ${TEXT}  ` }] }, request())).toEqual({
      ok: true,
      value: { explanations: [{ id: 'warning:o1', text: TEXT }] },
    });
    expect(parseExplanationResult({ explanations: [] }, request())).toEqual({ ok: true, value: { explanations: [] } });
  });

  it.each([
    ['not an object', null, 'not_object'],
    ['extra key class', { explanations: [{ id: 'warning:o1', text: TEXT }], class: 'canica' }, 'unknown_key'],
    ['extra key warnings', { explanations: [], warnings: [] }, 'unknown_key'],
    ['extra key profile', { explanations: [], profile: 'convex' }, 'unknown_key'],
    ['confidence inside the explanation', { explanations: [{ id: 'warning:o1', text: TEXT, confidence: 'alta' }] }, 'unknown_key'],
    ['no explanations', {}, 'missing_key'],
    ['explanations is not a list', { explanations: 'x' }, 'invalid_explanations'],
    ['unrequested id (Warning the Engine did not emit)', { explanations: [{ id: 'warning:o2', text: TEXT }] }, 'unknown_item'],
    ['duplicate id', { explanations: [{ id: 'warning:o1', text: TEXT }, { id: 'warning:o1', text: TEXT }] }, 'duplicate_item'],
    ['empty text', { explanations: [{ id: 'warning:o1', text: '  ' }] }, 'invalid_text'],
    ['long text', { explanations: [{ id: 'warning:o1', text: 'x'.repeat(601) }] }, 'invalid_text'],
    ['text with 70%', { explanations: [{ id: 'warning:o1', text: 'Hay un 70% de que salga mal.' }] }, 'forbidden_number'],
    ['text with a digit', { explanations: [{ id: 'warning:o1', text: 'Piénsalo 2 veces.' }] }, 'forbidden_number'],
    ['text with %', { explanations: [{ id: 'warning:o1', text: 'Casi un cien %.' }] }, 'forbidden_number'],
    ['text with ‰', { explanations: [{ id: 'warning:o1', text: 'Unos pocos ‰.' }] }, 'forbidden_number'],
    ['text with a full-width digit', { explanations: [{ id: 'warning:o1', text: 'Un ９ de cada diez.' }] }, 'forbidden_number'],
    ['more explanations than slots', { explanations: Array.from({ length: 4 }, () => ({ id: 'warning:o1', text: TEXT })) }, 'too_many_explanations'],
  ])('%s -> %s (whole response discarded)', (_name, input, code) => {
    expect(parseExplanationResult(input, request())).toEqual({ ok: false, code });
  });

  it('an invalid text also discards the valid ones in the same response (never repaired)', () => {
    const input = {
      explanations: [
        { id: 'warning:o1', text: TEXT },
        { id: 'signal:o1:via_negativa', text: 'Quita 3 gastos fijos.' },
      ],
    };
    expect(parseExplanationResult(input, request()).ok).toBe(false);
  });
});
