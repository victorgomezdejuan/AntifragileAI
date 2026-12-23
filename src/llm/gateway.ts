/**
 * The app's single gateway to the extraction proxy (D9 of `llm-facts-prefill`), following the
 * `setNotificationScheduler` pattern: the UI and services call `getExtractDilemma()`; tests replace
 * it with a simulated proxy via `setExtractDilemma`. The default value composes the `app.json` URLs,
 * the installation token issued by the proxy (`withInstallationToken`), `platformFetch` and
 * `requestExtraction` (the only one that sends content off the device). It never throws or logs
 * anything: errors are codes.
 */
import {
  platformFetch,
  requestExtraction,
  type ClientFetch,
  type ExtractionClientErrorCode,
  type ExtractionClientResult,
} from './client';
import { getExtractionEndpoint, getTokenEndpoint, isSecureEndpoint } from './config';
import type { ExtractionRequest } from './extraction/contract';
import { withInstallationToken } from './installationToken';

export type ExtractDilemmaErrorCode = ExtractionClientErrorCode | 'not_configured' | 'token_unavailable';

export type ExtractDilemmaResult =
  | Extract<ExtractionClientResult, { ok: true }>
  | { ok: false; code: ExtractDilemmaErrorCode };

export type ExtractDilemma = (request: ExtractionRequest) => Promise<ExtractDilemmaResult>;

export interface ExtractDilemmaDeps {
  getEndpoint?: () => string | null;
  getIssuanceEndpoint?: () => string | null;
  fetchFn?: ClientFetch;
  timeoutMs?: number;
}

/** Composes config + token + `fetch` + client. Without both URLs it neither requests a token nor calls `fetch`. */
export function createExtractDilemma({
  getEndpoint = () => getExtractionEndpoint(),
  getIssuanceEndpoint = () => getTokenEndpoint(),
  fetchFn = platformFetch,
  timeoutMs,
}: ExtractDilemmaDeps = {}): ExtractDilemma {
  return async (request) => {
    const endpoint = getEndpoint();
    const tokenEndpoint = getIssuanceEndpoint();
    if (endpoint === null || tokenEndpoint === null) return { ok: false, code: 'not_configured' };
    if (!isSecureEndpoint(endpoint)) return { ok: false, code: 'insecure_endpoint' };
    return withInstallationToken({ endpoint: tokenEndpoint, fetchFn }, (installationToken) =>
      requestExtraction(request, { endpoint, installationToken, fetchFn, timeoutMs }),
    );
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
