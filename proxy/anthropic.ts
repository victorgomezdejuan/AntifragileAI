/**
 * Llamada a la Messages API de Anthropic con tool use forzado (`record_extraction` o
 * `record_explanations`), sin SDK:
 * construye la petición para un `fetch` inyectado y extrae el `input` del bloque `tool_use`.
 * Nunca devuelve ni registra el cuerpo de la respuesta: solo el `input` y el uso de tokens.
 */
import type { ExplanationRequest } from '../src/llm/explanation/contract';
import type { ExtractionRequest } from '../src/llm/extraction/contract';

import { buildExplanationUserMessage, EXPLANATION_SYSTEM_PROMPTS } from './explanationPrompt';
import { buildExplanationTool, EXPLANATION_TOOL_NAME } from './explanationToolSchema';
import { buildUserMessage, SYSTEM_PROMPTS } from './prompt';
import { EXTRACTION_TOOL, EXTRACTION_TOOL_NAME } from './toolSchema';

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01';
export const EXTRACTION_MAX_TOKENS = 2048;
export const EXPLANATION_MAX_TOKENS = 2048;

/** Subconjunto de `fetch` que usa el proxy (inyectado; en tests, un doble con respuestas grabadas). */
export type ProxyFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; text(): Promise<string> }>;

export function buildAnthropicBody(model: string, request: ExtractionRequest): Record<string, unknown> {
  return {
    model,
    max_tokens: EXTRACTION_MAX_TOKENS,
    temperature: 0,
    system: SYSTEM_PROMPTS[request.language],
    tools: [EXTRACTION_TOOL],
    tool_choice: { type: 'tool', name: EXTRACTION_TOOL_NAME },
    messages: [{ role: 'user', content: buildUserMessage(request) }],
  };
}

/** Cuerpo de la llamada de explicación (`llm-explanations`): tool use forzado `record_explanations`. */
export function buildExplanationBody(model: string, request: ExplanationRequest): Record<string, unknown> {
  return {
    model,
    max_tokens: EXPLANATION_MAX_TOKENS,
    temperature: 0,
    system: EXPLANATION_SYSTEM_PROMPTS[request.language],
    tools: [buildExplanationTool(request)],
    tool_choice: { type: 'tool', name: EXPLANATION_TOOL_NAME },
    messages: [{ role: 'user', content: buildExplanationUserMessage(request) }],
  };
}

export function buildAnthropicHeaders(apiKey: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
  };
}

export interface ToolUseOutput {
  readonly input: unknown;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const tokenCount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

/**
 * `input` del bloque `tool_use` de `toolName` (por defecto `record_extraction`), o `null` si falta,
 * si la respuesta se cortó (`stop_reason: 'max_tokens'`) o si no tiene la forma de una respuesta de
 * la Messages API.
 */
export function readToolUse(response: unknown, toolName: string = EXTRACTION_TOOL_NAME): ToolUseOutput | null {
  if (!isObject(response) || !Array.isArray(response.content)) return null;
  if (response.stop_reason === 'max_tokens') return null;
  const block = response.content.find(
    (item: unknown) => isObject(item) && item.type === 'tool_use' && item.name === toolName,
  ) as Record<string, unknown> | undefined;
  if (!block || !('input' in block)) return null;
  const usage = isObject(response.usage) ? response.usage : {};
  return {
    input: block.input,
    inputTokens: tokenCount(usage.input_tokens),
    outputTokens: tokenCount(usage.output_tokens),
  };
}
