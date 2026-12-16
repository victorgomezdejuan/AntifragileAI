/**
 * The app's single gateway to the proxy's explanations endpoint (`llm-explanations`, D10–D11), with
 * the same pattern as `getExtractDilemma` (`gateway.ts`): the Evaluation screen only requests
 * explanations through `loadExplanations` -> `getExplainEvaluation()`; tests register a double
 * with `setExplainEvaluation()`. The default value (created when the module loads, like the
 * extraction one) composes the `app.json` URL (`expo.extra.explanationEndpoint`), the anonymous
 * installation token shared with extraction, `platformFetch` and `requestExplanations`. It never
 * throws or logs anything: errors are codes.
 */
import { platformFetch, type ClientFetch } from './client';
import { getExplanationEndpoint } from './config';
import type { ExplanationRequest, ExplanationResult } from './explanation/contract';
import { requestExplanations, type ExplanationClientErrorCode } from './explanationClient';
import { getOrCreateInstallationToken, randomInstallationToken } from './installationToken';

export type ExplainEvaluationErrorCode = ExplanationClientErrorCode | 'not_configured' | 'token_unavailable';

export type ExplainEvaluationResult =
  | { ok: true; result: ExplanationResult }
  | { ok: false; code: ExplainEvaluationErrorCode };

/** Requests the explanations for an already built request. Should never throw. */
export type ExplainEvaluation = (request: ExplanationRequest) => Promise<ExplainEvaluationResult>;

/** Double with no proxy configured: never uses the network. */
export const notConfiguredExplainEvaluation: ExplainEvaluation = async () => ({ ok: false, code: 'not_configured' });

export interface ExplainEvaluationDeps {
  /** `https://` URL of the explanation endpoint, or `null` if not configured. */
  getEndpoint?: () => string | null;
  generateToken?: () => string;
  fetchFn?: ClientFetch;
  timeoutMs?: number;
}

/**
 * Composes config + token + `fetch` + client. Without an endpoint it neither generates a token nor
 * calls `fetch` (`not_configured`); if the token is unavailable, `token_unavailable` without network.
 */
export function createExplainEvaluation({
  getEndpoint = () => getExplanationEndpoint(),
  generateToken = randomInstallationToken,
  fetchFn = platformFetch,
  timeoutMs,
}: ExplainEvaluationDeps = {}): ExplainEvaluation {
  return async (request) => {
    let endpoint: string | null;
    try {
      endpoint = getEndpoint();
    } catch {
      return { ok: false, code: 'not_configured' };
    }
    if (endpoint === null) return { ok: false, code: 'not_configured' };
    let installationToken: string;
    try {
      installationToken = await getOrCreateInstallationToken(generateToken);
    } catch {
      return { ok: false, code: 'token_unavailable' };
    }
    return requestExplanations(request, { endpoint, installationToken, fetchFn, timeoutMs });
  };
}

const defaultExplainEvaluation: ExplainEvaluation = createExplainEvaluation();
let current: ExplainEvaluation = defaultExplainEvaluation;

/** The active gateway (by default, the real one through the proxy). */
export function getExplainEvaluation(): ExplainEvaluation {
  return current;
}

/** Replaces the active gateway (a double in tests); without an argument, restores the real one. */
export function setExplainEvaluation(explain: ExplainEvaluation = defaultExplainEvaluation): void {
  current = explain;
}
