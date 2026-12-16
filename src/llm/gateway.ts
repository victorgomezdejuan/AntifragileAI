/**
 * The app's single gateway to the extraction proxy (D9 of `llm-facts-prefill`), following the
 * `setNotificationScheduler` pattern: the UI and services call `getExtractDilemma()`; tests replace
 * it with a simulated proxy via `setExtractDilemma`. The default value composes the `app.json` URL,
 * the anonymous installation token, `platformFetch` and `requestExtraction` (the only one that
 * sends content off the device). It never throws or logs anything: errors are codes.
 */
import {
  platformFetch,
  requestExtraction,
  type ClientFetch,
  type ExtractionClientErrorCode,
  type ExtractionClientResult,
} from './client';
import { getExtractionEndpoint } from './config';
import type { ExtractionRequest } from './extraction/contract';
import { getOrCreateInstallationToken, randomInstallationToken } from './installationToken';

export type ExtractDilemmaErrorCode = ExtractionClientErrorCode | 'not_configured' | 'token_unavailable';

export type ExtractDilemmaResult =
  | Extract<ExtractionClientResult, { ok: true }>
  | { ok: false; code: ExtractDilemmaErrorCode };

export type ExtractDilemma = (request: ExtractionRequest) => Promise<ExtractDilemmaResult>;

export interface ExtractDilemmaDeps {
  getEndpoint?: () => string | null;
  generateToken?: () => string;
  fetchFn?: ClientFetch;
  timeoutMs?: number;
}

/** Composes config + token + `fetch` + client. Without an endpoint it neither generates a token nor calls `fetch`. */
export function createExtractDilemma({
  getEndpoint = () => getExtractionEndpoint(),
  generateToken = randomInstallationToken,
  fetchFn = platformFetch,
  timeoutMs,
}: ExtractDilemmaDeps = {}): ExtractDilemma {
  return async (request) => {
    const endpoint = getEndpoint();
    if (endpoint === null) return { ok: false, code: 'not_configured' };
    let installationToken: string;
    try {
      installationToken = await getOrCreateInstallationToken(generateToken);
    } catch {
      return { ok: false, code: 'token_unavailable' };
    }
    return requestExtraction(request, { endpoint, installationToken, fetchFn, timeoutMs });
  };
}

const defaultExtractDilemma: ExtractDilemma = createExtractDilemma();
let current: ExtractDilemma = defaultExtractDilemma;

/** The active extraction (by default, the real one through the proxy). */
export function getExtractDilemma(): ExtractDilemma {
  return current;
}

/** Replaces the active extraction (simulated proxy in tests); without an argument, restores the real one. */
export function setExtractDilemma(extract: ExtractDilemma = defaultExtractDilemma): void {
  current = extract;
}
