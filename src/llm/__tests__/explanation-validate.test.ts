// llm-explanations (D2, D3, D7): contrato cerrado de explicaciones. El LLM no puede añadir, quitar
// ni cambiar conclusiones del Motor ni colar cifras: cualquier desvío invalida la respuesta entera.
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

describe('contrato de explicaciones', () => {
  it('los códigos de Señal del contrato son los de la Evaluación (sin importar @/intake desde el contrato)', () => {
    expect([...EXPLAINED_SIGNAL_CODES]).toEqual([...SIGNAL_CODES]);
  });

  it('id derivado: warning:o<n> y signal:o<n>:<código>', () => {
    expect(explanationItemId('warning', 'o1', 'concave_profile')).toBe('warning:o1');
    expect(explanationItemId('signal', 'o3', 'lindy')).toBe('signal:o3:lindy');
  });
});

describe('parseExplanationRequest', () => {
  it('acepta y normaliza (trim) una petición válida', () => {
    const parsed = request();
    expect(parsed.text).toBe('¿Dejo la consultora para abrir una cafetería?');
    expect(parsed.options[0].description).toBe('Abrir la cafetería');
    expect(parsed.items.map((item) => item.id)).toEqual(['warning:o1', 'signal:o1:via_negativa', 'signal:o2:lindy']);
  });

  const withItems = (items: unknown[]) => ({ ...REQUEST_JSON, items });
  const withOptions = (options: unknown[]) => ({ ...REQUEST_JSON, options, items: [REQUEST_JSON.items[0]] });

  it.each([
    ['no objeto', 'x', 'not_object'],
    ['clave extra', { ...REQUEST_JSON, confidence: 'alta' }, 'unknown_key'],
    ['falta items', { language: 'es', text: 'x', options: REQUEST_JSON.options }, 'missing_key'],
    ['idioma', { ...REQUEST_JSON, language: 'fr' }, 'invalid_language'],
    ['texto vacío', { ...REQUEST_JSON, text: '  ' }, 'invalid_text'],
    ['texto largo', { ...REQUEST_JSON, text: 'x'.repeat(EXPLANATION_LIMITS.textMax + 1) }, 'text_too_long'],
    ['sin Opciones', { ...REQUEST_JSON, options: [] }, 'invalid_options'],
    ['siete Opciones', withOptions(Array.from({ length: 7 }, (_, i) => ({ ...REQUEST_JSON.options[0], key: `o${i + 1}` }))), 'too_many_options'],
    ['clave de Opción fuera de orden', withOptions([{ ...REQUEST_JSON.options[0], key: 'o2' }]), 'invalid_options'],
    ['Opción con clave extra', withOptions([{ ...REQUEST_JSON.options[0], probability: 'x' }]), 'unknown_key'],
    ['Opción larga', withOptions([{ ...REQUEST_JSON.options[0], description: 'x'.repeat(201) }]), 'option_too_long'],
    ['clase desconocida', withOptions([{ ...REQUEST_JSON.options[0], class: 'mixta' }]), 'invalid_options'],
    ['dos statu quo', withOptions([{ ...REQUEST_JSON.options[1], key: 'o1' }, REQUEST_JSON.options[1]]), 'invalid_options'],
    ['sin huecos', withItems([]), 'invalid_items'],
    ['treinta y un huecos', withItems(Array.from({ length: 31 }, () => REQUEST_JSON.items[0])), 'too_many_items'],
    ['hueco con id que no casa', withItems([{ ...REQUEST_JSON.items[0], id: 'warning:o2' }]), 'invalid_item'],
    ['hueco de Opción inexistente', withItems([{ id: 'warning:o3', kind: 'warning', option: 'o3', code: 'concave_profile', byDoubt: false }]), 'invalid_item'],
    ['código de Señal desconocido', withItems([{ id: 'signal:o1:fragile', kind: 'signal', option: 'o1', code: 'fragile', byDoubt: false }]), 'invalid_item'],
    ['Aviso con código de Señal', withItems([{ id: 'warning:o1', kind: 'warning', option: 'o1', code: 'lindy', byDoubt: false }]), 'invalid_item'],
    ['byDoubt no booleano', withItems([{ ...REQUEST_JSON.items[0], byDoubt: 'no' }]), 'invalid_item'],
    ['hueco duplicado', withItems([REQUEST_JSON.items[0], REQUEST_JSON.items[0]]), 'duplicate_item'],
  ])('%s -> %s', (_name, input, code) => {
    expect(parseExplanationRequest(input)).toEqual({ ok: false, code });
  });

  it('parseExplanationItem valida la forma de un hueco guardado', () => {
    expect(parseExplanationItem(REQUEST_JSON.items[2]).ok).toBe(true);
    expect(parseExplanationItem({ ...REQUEST_JSON.items[2], extra: true }).ok).toBe(false);
  });
});

describe('parseExplanationResult: el LLM no puede alterar clase, perfil ni Avisos', () => {
  it('acepta textos para huecos pedidos y admite que falten huecos', () => {
    expect(parseExplanationResult({ explanations: [{ id: 'warning:o1', text: `  ${TEXT}  ` }] }, request())).toEqual({
      ok: true,
      value: { explanations: [{ id: 'warning:o1', text: TEXT }] },
    });
    expect(parseExplanationResult({ explanations: [] }, request())).toEqual({ ok: true, value: { explanations: [] } });
  });

  it.each([
    ['no objeto', null, 'not_object'],
    ['clave extra class', { explanations: [{ id: 'warning:o1', text: TEXT }], class: 'canica' }, 'unknown_key'],
    ['clave extra warnings', { explanations: [], warnings: [] }, 'unknown_key'],
    ['clave extra profile', { explanations: [], profile: 'convex' }, 'unknown_key'],
    ['confidence dentro de la explicación', { explanations: [{ id: 'warning:o1', text: TEXT, confidence: 'alta' }] }, 'unknown_key'],
    ['sin explanations', {}, 'missing_key'],
    ['explanations no es lista', { explanations: 'x' }, 'invalid_explanations'],
    ['id no pedido (Aviso que el Motor no emitió)', { explanations: [{ id: 'warning:o2', text: TEXT }] }, 'unknown_item'],
    ['id duplicado', { explanations: [{ id: 'warning:o1', text: TEXT }, { id: 'warning:o1', text: TEXT }] }, 'duplicate_item'],
    ['texto vacío', { explanations: [{ id: 'warning:o1', text: '  ' }] }, 'invalid_text'],
    ['texto largo', { explanations: [{ id: 'warning:o1', text: 'x'.repeat(601) }] }, 'invalid_text'],
    ['texto con 70%', { explanations: [{ id: 'warning:o1', text: 'Hay un 70% de que salga mal.' }] }, 'forbidden_number'],
    ['texto con un dígito', { explanations: [{ id: 'warning:o1', text: 'Piénsalo 2 veces.' }] }, 'forbidden_number'],
    ['texto con %', { explanations: [{ id: 'warning:o1', text: 'Casi un cien %.' }] }, 'forbidden_number'],
    ['texto con ‰', { explanations: [{ id: 'warning:o1', text: 'Unos pocos ‰.' }] }, 'forbidden_number'],
    ['texto con dígito de ancho completo', { explanations: [{ id: 'warning:o1', text: 'Un ９ de cada diez.' }] }, 'forbidden_number'],
    ['más explicaciones que huecos', { explanations: Array.from({ length: 4 }, () => ({ id: 'warning:o1', text: TEXT })) }, 'too_many_explanations'],
  ])('%s -> %s (respuesta descartada entera)', (_name, input, code) => {
    expect(parseExplanationResult(input, request())).toEqual({ ok: false, code });
  });

  it('un texto inválido descarta también los válidos de la misma respuesta (nunca se repara)', () => {
    const input = {
      explanations: [
        { id: 'warning:o1', text: TEXT },
        { id: 'signal:o1:via_negativa', text: 'Quita 3 gastos fijos.' },
      ],
    };
    expect(parseExplanationResult(input, request()).ok).toBe(false);
  });
});
