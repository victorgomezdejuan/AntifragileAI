/**
 * Herramienta `record_explanations` (tool use forzado) de `llm-explanations`: JSON Schema por
 * petición, con los `id` pedidos como `enum` y `additionalProperties: false` en todos los objetos.
 * Ningún tipo numérico: el LLM solo devuelve texto para huecos ya decididos por el Motor. El
 * esquema no puede prohibir dígitos dentro de un texto: eso lo garantiza el validador compartido
 * (`parseExplanationResult`), que descarta la respuesta entera.
 */
import { EXPLANATION_LIMITS, type ExplanationRequest } from '../src/llm/explanation/contract';

export const EXPLANATION_TOOL_NAME = 'record_explanations';

type JsonSchema = { readonly [key: string]: unknown };

export function buildExplanationInputSchema(request: Pick<ExplanationRequest, 'items'>): JsonSchema {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['explanations'],
    properties: {
      explanations: {
        type: 'array',
        maxItems: request.items.length,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'text'],
          properties: {
            id: { type: 'string', enum: request.items.map((item) => item.id) },
            text: { type: 'string', minLength: 1, maxLength: EXPLANATION_LIMITS.explanationMax },
          },
        },
      },
    },
  };
}

export function buildExplanationTool(request: Pick<ExplanationRequest, 'items'>) {
  return {
    name: EXPLANATION_TOOL_NAME,
    description:
      'Record one plain-language explanation per requested item id. Explain the given conclusion; never change, question or add conclusions, and never use digits, percentages or numbers.',
    input_schema: buildExplanationInputSchema(request),
  } as const;
}
