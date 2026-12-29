/**
 * Call to the Messages API (Anthropic or a compatible provider, `config.ts`) with forced tool use (`record_extraction` or
 * `record_explanations`), without the SDK:
 * builds the request for an injected `fetch` and extracts the `input` of the `tool_use` block.
 * Never returns or logs the response body: only the `input` and the token usage.
 */
import type { ExplanationRequest } from '../src/llm/explanation/contract';
import type { ExtractionRequest } from '../src/llm/extraction/contract';

import type { ProviderCredential } from './config';
import { buildExplanationUserMessage, EXPLANATION_SYSTEM_PROMPTS } from './explanationPrompt';
import { buildExplanationTool, EXPLANATION_TOOL_NAME } from './explanationToolSchema';
import { buildUserMessage, SYSTEM_PROMPTS } from './prompt';
import { EXTRACTION_TOOL, EXTRACTION_TOOL_NAME } from './toolSchema';

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01';
export const EXTRACTION_MAX_TOKENS = 2048;
export const EXPLANATION_MAX_TOKENS = 2048;

/** Subset of `fetch` used by the proxy (injected; in tests, a double with recorded responses). */
export type ProxyFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number; text(): Promise<string> }>;

/**
 * Body of the extraction call. `isRetry`: after an invalid response, with a reminder in the user message
 * and the provider's default temperature, because at zero a failed request tends to fail again.
 */
export function buildAnthropicBody(
  model: string,
  request: ExtractionRequest,
  isRetry = false,
): Record<string, unknown> {
  return {
    model,
    max_tokens: EXTRACTION_MAX_TOKENS,
    ...(isRetry ? {} : { temperature: 0 }),
    system: SYSTEM_PROMPTS[request.language],
    tools: [EXTRACTION_TOOL],
    tool_choice: { type: 'tool', name: EXTRACTION_TOOL_NAME },
    messages: [{ role: 'user', content: buildUserMessage(request, isRetry) }],
  };
}

/** Body of the explanation call (`llm-explanations`): forced tool use `record_explanations`. */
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

export function buildAnthropicHeaders({ scheme, value }: ProviderCredential): Record<string, string> {
  return {
    'content-type': 'application/json',
    ...(scheme === 'api_key' ? { 'x-api-key': value } : { authorization: `Bearer ${value}` }),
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
 * `input` of the `tool_use` block for `toolName` (default `record_extraction`), or `null` if it is
 * missing, if the response was cut off (`stop_reason: 'max_tokens'`) or if it does not have the
 * shape of a Messages API response.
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

export type ToolUseFailure = 'max_tokens' | 'empty_response' | 'no_tool_use';

/** Why `readToolUse` returned `null`, without content: cut off, no content at all, or no usable tool call. */
export function toolUseFailure(response: unknown): ToolUseFailure {
  if (!isObject(response)) return 'no_tool_use';
  if (response.stop_reason === 'max_tokens') return 'max_tokens';
  return Array.isArray(response.content) && response.content.length === 0 ? 'empty_response' : 'no_tool_use';
}
