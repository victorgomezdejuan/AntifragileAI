/**
 * Herramienta `record_extraction` (tool use forzado): JSON Schema construido desde las mismas
 * constantes que el validador. `additionalProperties: false` en todos los objetos y ningún tipo
 * numérico: el LLM no puede devolver probabilidades, porcentajes ni cifras.
 */
import {
  EXTRACTED_FACT_FIELDS,
  EXTRACTED_FACT_VALUES,
  EXTRACTED_RUIN_DOMAINS,
  EXTRACTION_LIMITS,
} from '../src/llm/extraction/contract';

export const EXTRACTION_TOOL_NAME = 'record_extraction';

type JsonSchema = { readonly [key: string]: unknown };

function factSchema(values: readonly (string | boolean)[]): JsonSchema {
  const isBoolean = values.every((value) => typeof value === 'boolean');
  return isBoolean ? { type: ['boolean', 'null'] } : { type: ['string', 'null'], enum: [...values, null] };
}

const factProperties: Record<string, JsonSchema> = {};
for (const field of EXTRACTED_FACT_FIELDS) {
  factProperties[field] = factSchema(EXTRACTED_FACT_VALUES[field]);
}

const factsSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: [...EXTRACTED_FACT_FIELDS, 'ruinDomains', 'lMaxText', 'upsideText'],
  properties: {
    ...factProperties,
    ruinDomains: {
      type: 'array',
      uniqueItems: true,
      items: { type: 'string', enum: [...EXTRACTED_RUIN_DOMAINS] },
    },
    lMaxText: { type: 'string', maxLength: EXTRACTION_LIMITS.factTextMax },
    upsideText: { type: 'string', maxLength: EXTRACTION_LIMITS.factTextMax },
  },
};

export const EXTRACTION_INPUT_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['options', 'candidateAssumptions', 'crisisSignal'],
  properties: {
    options: {
      type: 'array',
      minItems: 1,
      maxItems: EXTRACTION_LIMITS.resultOptionsMax,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['description', 'isStatusQuo', 'facts'],
        properties: {
          description: { type: 'string', minLength: 1, maxLength: EXTRACTION_LIMITS.optionMax },
          isStatusQuo: { type: 'boolean' },
          facts: factsSchema,
        },
      },
    },
    candidateAssumptions: {
      type: 'array',
      maxItems: EXTRACTION_LIMITS.assumptionsMax,
      items: { type: 'string', minLength: 1, maxLength: EXTRACTION_LIMITS.assumptionMax },
    },
    crisisSignal: { type: 'boolean' },
  },
};

export const EXTRACTION_TOOL = {
  name: EXTRACTION_TOOL_NAME,
  description:
    'Record the options, per-option facts, candidate assumptions and crisis flag extracted from the dilemma text. Use null for any fact the text does not support.',
  input_schema: EXTRACTION_INPUT_SCHEMA,
} as const;
