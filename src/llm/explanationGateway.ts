/**
 * Puerta inyectable de las explicaciones LLM (`llm-explanations`, D10–D11), con el patrón
 * get/set de `src/notifications`. La pantalla de Evaluación solo pide explicaciones a través de
 * `getExplainEvaluation()`; los tests registran un doble con `setExplainEvaluation()`.
 *
 * En esta base no hay URL del proxy, token anónimo ni `platformFetch` (llegan con
 * `llm-facts-prefill`, PR #22): la puerta por defecto responde `not_configured` sin red. Tras el
 * merge se registra `createExplainEvaluation({ getEndpoint, getInstallationToken, fetchFn })` al
 * arrancar.
 */
import type { ClientFetch } from './client';
import type { ExplanationRequest, ExplanationResult } from './explanation/contract';
import { requestExplanations, type ExplanationClientErrorCode } from './explanationClient';

export type ExplainEvaluationErrorCode = ExplanationClientErrorCode | 'not_configured';

export type ExplainEvaluationResult =
  | { ok: true; result: ExplanationResult }
  | { ok: false; code: ExplainEvaluationErrorCode };

/** Pide las explicaciones de una petición ya construida. Nunca debería lanzar. */
export type ExplainEvaluation = (request: ExplanationRequest) => Promise<ExplainEvaluationResult>;

/** Puerta sin proxy configurado: nunca usa la red. */
export const notConfiguredExplainEvaluation: ExplainEvaluation = async () => ({ ok: false, code: 'not_configured' });

type Source = () => string | null | Promise<string | null>;

export interface ExplainEvaluationDeps {
  /** URL `https://` del endpoint de explicación, o `null` si no está configurada. */
  readonly getEndpoint: Source;
  /** Token anónimo de instalación, o `null` si no hay. */
  readonly getInstallationToken: Source;
  readonly fetchFn: ClientFetch;
  readonly timeoutMs?: number;
}

/** Puerta real: sin URL o sin token responde `not_configured` sin llamar a la red. */
export function createExplainEvaluation({
  getEndpoint,
  getInstallationToken,
  fetchFn,
  timeoutMs,
}: ExplainEvaluationDeps): ExplainEvaluation {
  return async (request) => {
    let endpoint: string | null;
    let installationToken: string | null;
    try {
      endpoint = await getEndpoint();
      installationToken = await getInstallationToken();
    } catch {
      return { ok: false, code: 'not_configured' };
    }
    if (!endpoint || !installationToken) return { ok: false, code: 'not_configured' };
    return requestExplanations(request, { endpoint, installationToken, fetchFn, timeoutMs });
  };
}

let current: ExplainEvaluation = notConfiguredExplainEvaluation;

/** La puerta activa (por defecto, sin configurar). */
export function getExplainEvaluation(): ExplainEvaluation {
  return current;
}

/** Sustituye la puerta activa (la real al arrancar, o un doble en tests). */
export function setExplainEvaluation(explain: ExplainEvaluation): void {
  current = explain;
}
