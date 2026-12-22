/**
 * LLM explanations proxy client (`llm-explanations`): the second allowed way for Dilemma content
 * (text and Options) to leave the device, alongside `client.ts`. It delegates to
 * `requestFromProxy` (`proxyClient.ts`: `https://` only, never throws, content-free codes) and
 * re-validates the response against the requested slots with the same validator as the proxy.
 * Only the `explanationGateway.ts` gateway calls it.
 */
import type { ExplanationResult } from './explanation/contract';
import { parseExplanationRequest, parseExplanationResult } from './explanation/validate';
import { requestFromProxy, type ClientFetch, type ProxyClientErrorCode, type ProxyClientResult } from './proxyClient';

export type ExplanationClientErrorCode = ProxyClientErrorCode;

export type ExplanationClientResult = ProxyClientResult<ExplanationResult>;

export interface ExplanationClientOptions {
  endpoint: string;
  installationToken: string;
  fetchFn: ClientFetch;
  /** Defaults to 35 s (slightly more than the proxy's timeout towards the LLM). */
  timeoutMs?: number;
}

export const DEFAULT_EXPLANATION_TIMEOUT_MS = 35_000;

export async function requestExplanations(
  input: unknown,
  { endpoint, installationToken, fetchFn, timeoutMs = DEFAULT_EXPLANATION_TIMEOUT_MS }: ExplanationClientOptions,
): Promise<ExplanationClientResult> {
  return requestFromProxy(
    input,
    { parseRequest: parseExplanationRequest, parseResult: parseExplanationResult },
    { endpoint, installationToken, fetchFn, timeoutMs },
  );
}
