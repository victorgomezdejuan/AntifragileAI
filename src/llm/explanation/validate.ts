/**
 * Validador estricto (escrito a mano) del contrato de explicaciones. Lo usan el proxy y el
 * cliente. Devuelve códigos, nunca contenido. Rechaza claves extra en todos los niveles; una
 * respuesta con un `id` no pedido, duplicado, o con dígitos o `%` se descarta entera (nunca se
 * repara): el LLM no puede añadir conclusiones ni colar cifras.
 */
import {
  EXPLAINED_CLASSES,
  EXPLAINED_PROFILES,
  EXPLAINED_SIGNAL_CODES,
  EXPLAINED_WARNING_CODES,
  EXPLANATION_LANGUAGES,
  EXPLANATION_LIMITS,
  EXPLANATION_OPTION_KEYS,
  explanationItemId,
  FORBIDDEN_EXPLANATION_CHARS,
  type Explanation,
  type ExplanationItem,
  type ExplanationOption,
  type ExplanationParseResult,
  type ExplanationRequest,
  type ExplanationRequestErrorCode,
  type ExplanationResult,
  type ExplanationResultErrorCode,
} from './contract';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOnlyKeys = (value: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.keys(value).every((key) => allowed.includes(key));

const hasAllKeys = (value: Record<string, unknown>, required: readonly string[]): boolean =>
  required.every((key) => Object.prototype.hasOwnProperty.call(value, key));

const includes = (values: readonly unknown[], value: unknown): boolean => values.includes(value);

/** Texto tras `trim` con longitud en [min, max]; si no, `null`. */
const boundedText = (value: unknown, min: number, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length < min || trimmed.length > max ? null : trimmed;
};

const REQUEST_KEYS = ['language', 'text', 'options', 'items'] as const;
const OPTION_KEYS = ['key', 'description', 'isStatusQuo', 'class', 'profile'] as const;
const ITEM_KEYS = ['id', 'kind', 'option', 'code', 'byDoubt'] as const;

function parseOption(input: unknown, index: number): ExplanationParseResult<ExplanationOption, ExplanationRequestErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'invalid_options' };
  if (!hasOnlyKeys(input, OPTION_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!hasAllKeys(input, OPTION_KEYS)) return { ok: false, code: 'missing_key' };
  // Claves en orden de presentación: o1, o2, …
  if (input.key !== EXPLANATION_OPTION_KEYS[index]) return { ok: false, code: 'invalid_options' };
  if (typeof input.description !== 'string' || input.description.trim().length === 0) {
    return { ok: false, code: 'invalid_options' };
  }
  const description = input.description.trim();
  if (description.length > EXPLANATION_LIMITS.optionMax) return { ok: false, code: 'option_too_long' };
  if (typeof input.isStatusQuo !== 'boolean') return { ok: false, code: 'invalid_options' };
  if (!includes(EXPLAINED_CLASSES, input.class) || !includes(EXPLAINED_PROFILES, input.profile)) {
    return { ok: false, code: 'invalid_options' };
  }
  return {
    ok: true,
    value: {
      key: EXPLANATION_OPTION_KEYS[index],
      description,
      isStatusQuo: input.isStatusQuo,
      class: input.class as ExplanationOption['class'],
      profile: input.profile as ExplanationOption['profile'],
    },
  };
}

/**
 * Valida la forma de un hueco (sin comprobar que su Opción exista en la petición). Lo usa también
 * la caché de la app al releer los huecos guardados.
 */
export function parseExplanationItem(input: unknown): ExplanationParseResult<ExplanationItem, 'invalid_item'> {
  if (!isPlainObject(input) || !hasOnlyKeys(input, ITEM_KEYS) || !hasAllKeys(input, ITEM_KEYS)) {
    return { ok: false, code: 'invalid_item' };
  }
  const { id, kind, option, code, byDoubt } = input;
  if (!includes(EXPLANATION_OPTION_KEYS, option) || typeof byDoubt !== 'boolean') return { ok: false, code: 'invalid_item' };
  const optionKey = option as ExplanationItem['option'];
  if (kind === 'warning' && includes(EXPLAINED_WARNING_CODES, code)) {
    if (id !== explanationItemId('warning', optionKey, code as string)) return { ok: false, code: 'invalid_item' };
    return { ok: true, value: { id, kind, option: optionKey, code: code as 'concave_profile', byDoubt } };
  }
  if (kind === 'signal' && includes(EXPLAINED_SIGNAL_CODES, code)) {
    if (id !== explanationItemId('signal', optionKey, code as string)) return { ok: false, code: 'invalid_item' };
    return {
      ok: true,
      value: { id, kind, option: optionKey, code: code as (typeof EXPLAINED_SIGNAL_CODES)[number], byDoubt },
    };
  }
  return { ok: false, code: 'invalid_item' };
}

/** Valida y normaliza (trim) una petición de explicación. */
export function parseExplanationRequest(
  input: unknown,
): ExplanationParseResult<ExplanationRequest, ExplanationRequestErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'not_object' };
  if (!hasOnlyKeys(input, REQUEST_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!hasAllKeys(input, REQUEST_KEYS)) return { ok: false, code: 'missing_key' };
  if (!includes(EXPLANATION_LANGUAGES, input.language)) return { ok: false, code: 'invalid_language' };
  const language = input.language as ExplanationRequest['language'];
  if (typeof input.text !== 'string' || input.text.trim().length === 0) return { ok: false, code: 'invalid_text' };
  const text = input.text.trim();
  if (text.length > EXPLANATION_LIMITS.textMax) return { ok: false, code: 'text_too_long' };

  if (!Array.isArray(input.options) || input.options.length === 0) return { ok: false, code: 'invalid_options' };
  if (input.options.length > EXPLANATION_LIMITS.optionsMax) return { ok: false, code: 'too_many_options' };
  const options: ExplanationOption[] = [];
  for (const [index, raw] of input.options.entries()) {
    const option = parseOption(raw, index);
    if (!option.ok) return option;
    options.push(option.value);
  }
  if (options.filter((option) => option.isStatusQuo).length > 1) return { ok: false, code: 'invalid_options' };

  if (!Array.isArray(input.items) || input.items.length === 0) return { ok: false, code: 'invalid_items' };
  if (input.items.length > EXPLANATION_LIMITS.itemsMax) return { ok: false, code: 'too_many_items' };
  const optionKeys = options.map((option) => option.key);
  const items: ExplanationItem[] = [];
  const ids = new Set<string>();
  for (const raw of input.items) {
    const item = parseExplanationItem(raw);
    if (!item.ok) return item;
    if (!optionKeys.includes(item.value.option)) return { ok: false, code: 'invalid_item' };
    if (ids.has(item.value.id)) return { ok: false, code: 'duplicate_item' };
    ids.add(item.value.id);
    items.push(item.value);
  }
  return { ok: true, value: { language, text, options, items } };
}

const RESULT_KEYS = ['explanations'] as const;
const EXPLANATION_KEYS = ['id', 'text'] as const;

/**
 * Valida y normaliza (trim) el resultado de una explicación (salida del LLM, del proxy o de la
 * caché) contra los huecos pedidos. Cualquier fallo invalida la respuesta entera.
 */
export function parseExplanationResult(
  input: unknown,
  request: Pick<ExplanationRequest, 'items'>,
): ExplanationParseResult<ExplanationResult, ExplanationResultErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'not_object' };
  if (!hasOnlyKeys(input, RESULT_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!hasAllKeys(input, RESULT_KEYS)) return { ok: false, code: 'missing_key' };
  if (!Array.isArray(input.explanations)) return { ok: false, code: 'invalid_explanations' };
  if (input.explanations.length > request.items.length) return { ok: false, code: 'too_many_explanations' };

  const requested = new Set(request.items.map((item) => item.id));
  const seen = new Set<string>();
  const explanations: Explanation[] = [];
  for (const raw of input.explanations) {
    if (!isPlainObject(raw)) return { ok: false, code: 'invalid_explanations' };
    if (!hasOnlyKeys(raw, EXPLANATION_KEYS)) return { ok: false, code: 'unknown_key' };
    if (!hasAllKeys(raw, EXPLANATION_KEYS)) return { ok: false, code: 'missing_key' };
    if (typeof raw.id !== 'string' || !requested.has(raw.id)) return { ok: false, code: 'unknown_item' };
    if (seen.has(raw.id)) return { ok: false, code: 'duplicate_item' };
    seen.add(raw.id);
    const text = boundedText(raw.text, 1, EXPLANATION_LIMITS.explanationMax);
    if (text === null) return { ok: false, code: 'invalid_text' };
    if (FORBIDDEN_EXPLANATION_CHARS.test(text)) return { ok: false, code: 'forbidden_number' };
    explanations.push({ id: raw.id, text });
  }
  return { ok: true, value: { explanations } };
}
