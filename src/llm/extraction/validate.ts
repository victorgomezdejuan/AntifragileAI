/**
 * Validador estricto (escrito a mano) del contrato de extracción. Lo usan el proxy y el cliente.
 * Devuelve códigos, nunca contenido. Rechaza claves extra en todos los niveles y cualquier valor
 * fuera de los enums: no se admite ningún número (probabilidades, "% confianza", cifras).
 */
import {
  EXTRACTED_FACT_FIELDS,
  EXTRACTED_FACT_TEXT_FIELDS,
  EXTRACTED_FACT_VALUES,
  EXTRACTED_RUIN_DOMAINS,
  EXTRACTION_LANGUAGES,
  EXTRACTION_LIMITS,
  type ExtractedFacts,
  type ExtractedOption,
  type ExtractionRequest,
  type ExtractionRequestErrorCode,
  type ExtractionResult,
  type ExtractionResultErrorCode,
  type ParseResult,
} from './contract';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOnlyKeys = (value: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.keys(value).every((key) => allowed.includes(key));

const hasAllKeys = (value: Record<string, unknown>, required: readonly string[]): boolean =>
  required.every((key) => Object.prototype.hasOwnProperty.call(value, key));

/** Texto tras `trim` con longitud en [min, max]; si no, `null`. */
const boundedText = (value: unknown, min: number, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length < min || trimmed.length > max ? null : trimmed;
};

const REQUEST_KEYS = ['language', 'text', 'options'] as const;

/** Valida y normaliza (trim) una petición de extracción. */
export function parseExtractionRequest(
  input: unknown,
): ParseResult<ExtractionRequest, ExtractionRequestErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'not_object' };
  if (!hasOnlyKeys(input, REQUEST_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!(EXTRACTION_LANGUAGES as readonly unknown[]).includes(input.language)) {
    return { ok: false, code: 'invalid_language' };
  }
  const language = input.language as ExtractionRequest['language'];
  if (typeof input.text !== 'string' || input.text.trim().length === 0) return { ok: false, code: 'invalid_text' };
  const text = input.text.trim();
  if (text.length > EXTRACTION_LIMITS.textMax) return { ok: false, code: 'text_too_long' };
  if (input.options === undefined) return { ok: true, value: { language, text } };
  if (!Array.isArray(input.options)) return { ok: false, code: 'invalid_options' };
  if (input.options.length > EXTRACTION_LIMITS.userOptionsMax) return { ok: false, code: 'too_many_options' };
  const options: string[] = [];
  for (const option of input.options) {
    if (typeof option !== 'string' || option.trim().length === 0) return { ok: false, code: 'invalid_options' };
    if (option.trim().length > EXTRACTION_LIMITS.optionMax) return { ok: false, code: 'option_too_long' };
    options.push(option.trim());
  }
  return { ok: true, value: { language, text, options } };
}

const RESULT_KEYS = ['options', 'candidateAssumptions', 'crisisSignal'] as const;
const OPTION_KEYS = ['description', 'isStatusQuo', 'facts'] as const;
const FACTS_KEYS = [...EXTRACTED_FACT_FIELDS, 'ruinDomains', ...EXTRACTED_FACT_TEXT_FIELDS] as const;

function parseFacts(input: unknown): ParseResult<ExtractedFacts, ExtractionResultErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'not_object' };
  if (!hasOnlyKeys(input, FACTS_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!hasAllKeys(input, FACTS_KEYS)) return { ok: false, code: 'missing_key' };
  for (const field of EXTRACTED_FACT_FIELDS) {
    const value = input[field];
    if (value !== null && !(EXTRACTED_FACT_VALUES[field] as readonly unknown[]).includes(value)) {
      return { ok: false, code: 'invalid_fact' };
    }
  }
  const domains = input.ruinDomains;
  if (
    !Array.isArray(domains) ||
    !domains.every((domain) => (EXTRACTED_RUIN_DOMAINS as readonly unknown[]).includes(domain)) ||
    new Set(domains).size !== domains.length
  ) {
    return { ok: false, code: 'invalid_ruin_domains' };
  }
  const lMaxText = boundedText(input.lMaxText, 0, EXTRACTION_LIMITS.factTextMax);
  const upsideText = boundedText(input.upsideText, 0, EXTRACTION_LIMITS.factTextMax);
  if (lMaxText === null || upsideText === null) return { ok: false, code: 'invalid_fact_text' };
  const facts = { ...input, ruinDomains: [...domains], lMaxText, upsideText } as unknown as ExtractedFacts;
  return { ok: true, value: facts };
}

function parseOption(input: unknown): ParseResult<ExtractedOption, ExtractionResultErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'not_object' };
  if (!hasOnlyKeys(input, OPTION_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!hasAllKeys(input, OPTION_KEYS)) return { ok: false, code: 'missing_key' };
  const description = boundedText(input.description, 1, EXTRACTION_LIMITS.optionMax);
  if (description === null) return { ok: false, code: 'invalid_description' };
  if (typeof input.isStatusQuo !== 'boolean') return { ok: false, code: 'invalid_options' };
  const facts = parseFacts(input.facts);
  if (!facts.ok) return facts;
  return { ok: true, value: { description, isStatusQuo: input.isStatusQuo, facts: facts.value } };
}

/** Valida y normaliza (trim) el resultado de una extracción (salida del LLM o del proxy). */
export function parseExtractionResult(input: unknown): ParseResult<ExtractionResult, ExtractionResultErrorCode> {
  if (!isPlainObject(input)) return { ok: false, code: 'not_object' };
  if (!hasOnlyKeys(input, RESULT_KEYS)) return { ok: false, code: 'unknown_key' };
  if (!hasAllKeys(input, RESULT_KEYS)) return { ok: false, code: 'missing_key' };

  if (!Array.isArray(input.options) || input.options.length === 0) return { ok: false, code: 'invalid_options' };
  if (input.options.length > EXTRACTION_LIMITS.resultOptionsMax) return { ok: false, code: 'too_many_options' };
  const options: ExtractedOption[] = [];
  for (const raw of input.options) {
    const option = parseOption(raw);
    if (!option.ok) return option;
    options.push(option.value);
  }
  const statusQuo = options.filter((option) => option.isStatusQuo).length;
  if (statusQuo > 1) return { ok: false, code: 'too_many_status_quo' };
  if (options.length - statusQuo > EXTRACTION_LIMITS.userOptionsMax) return { ok: false, code: 'too_many_user_options' };

  const assumptionsInput = input.candidateAssumptions;
  if (!Array.isArray(assumptionsInput) || assumptionsInput.length > EXTRACTION_LIMITS.assumptionsMax) {
    return { ok: false, code: 'invalid_assumptions' };
  }
  const candidateAssumptions: string[] = [];
  for (const raw of assumptionsInput) {
    const assumption = boundedText(raw, 1, EXTRACTION_LIMITS.assumptionMax);
    if (assumption === null) return { ok: false, code: 'invalid_assumptions' };
    candidateAssumptions.push(assumption);
  }

  if (typeof input.crisisSignal !== 'boolean') return { ok: false, code: 'invalid_crisis_signal' };
  return { ok: true, value: { options, candidateAssumptions, crisisSignal: input.crisisSignal } };
}
