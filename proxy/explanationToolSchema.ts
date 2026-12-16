/**
 * `record_explanations` tool (forced tool use) of `llm-explanations`: per-request JSON Schema,
 * with the requested `id`s as an `enum` and `additionalProperties: false` on every object.
 * No numeric types: the LLM only returns text for slots already decided by the Engine. The schema
 * cannot forbid digits inside a text: the shared validator (`parseExplanationResult`) guarantees
 * that by discarding the whole response.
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
