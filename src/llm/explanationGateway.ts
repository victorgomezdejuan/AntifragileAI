/**
 * Puerta única de la app al endpoint de explicaciones del proxy (`llm-explanations`, D10–D11), con
 * el mismo patrón que `getExtractDilemma` (`gateway.ts`): la pantalla de Evaluación solo pide
 * explicaciones a través de `loadExplanations` -> `getExplainEvaluation()`; los tests registran un
 * doble con `setExplainEvaluation()`. El valor por defecto (creado al cargar el módulo, como el de
 * extracción) compone la URL de `app.json` (`expo.extra.explanationEndpoint`), el token anónimo de
 * instalación compartido con la extracción, `platformFetch` y `requestExplanations`. Nunca lanza ni
 * registra nada: errores con código.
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

/** Pide las explicaciones de una petición ya construida. Nunca debería lanzar. */
export type ExplainEvaluation = (request: ExplanationRequest) => Promise<ExplainEvaluationResult>;

/** Doble sin proxy configurado: nunca usa la red. */
export const notConfiguredExplainEvaluation: ExplainEvaluation = async () => ({ ok: false, code: 'not_configured' });

export interface ExplainEvaluationDeps {
  /** URL `https://` del endpoint de explicación, o `null` si no está configurada. */
  getEndpoint?: () => string | null;
  generateToken?: () => string;
  fetchFn?: ClientFetch;
  timeoutMs?: number;
}

/**
 * Compone config + token + `fetch` + cliente. Sin endpoint no genera token ni llama a `fetch`
 * (`not_configured`); si el token no está disponible, `token_unavailable` sin red.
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

/** La puerta activa (por defecto, la real a través del proxy). */
export function getExplainEvaluation(): ExplainEvaluation {
  return current;
}

/** Sustituye la puerta activa (doble en tests); sin argumento, restaura la real. */
export function setExplainEvaluation(explain: ExplainEvaluation = defaultExplainEvaluation): void {
  current = explain;
}
