/**
 * LLM extraction proxy client: one of the two ways Dilemma content leaves the device, alongside
 * `explanationClient.ts`. It delegates to `requestFromProxy` (`proxyClient.ts`: `https://` only,
 * validated before sending and after receiving, never throws, content-free codes) with the same
 * validators as the proxy.
 */
import type { ExtractionResult } from './extraction/contract';
import { parseExtractionRequest, parseExtractionResult } from './extraction/validate';
import { requestFromProxy, type ClientFetch, type ProxyClientErrorCode, type ProxyClientResult } from './proxyClient';

export type { ClientFetch } from './proxyClient';

export type ExtractionClientErrorCode = ProxyClientErrorCode;

export type ExtractionClientResult = ProxyClientResult<ExtractionResult>;

/** Platform (React Native) `fetch` shaped as `ClientFetch`: the app's only `fetch(`. */
export const platformFetch: ClientFetch = (url, init) => fetch(url, init);

export interface ExtractionClientOptions {
  endpoint: string;
  installationToken: string;
  fetchFn: ClientFetch;
  /** Defaults to 35 s (slightly more than the proxy's timeout towards the LLM). */
  timeoutMs?: number;
}

export const DEFAULT_CLIENT_TIMEOUT_MS = 35_000;

export async function requestExtraction(
  input: unknown,
  { endpoint, installationToken, fetchFn, timeoutMs = DEFAULT_CLIENT_TIMEOUT_MS }: ExtractionClientOptions,
): Promise<ExtractionClientResult> {
  return requestFromProxy(
    input,
    { parseRequest: parseExtractionRequest, parseResult: (result) => parseExtractionResult(result) },
    { endpoint, installationToken, fetchFn, timeoutMs },
  );
}
