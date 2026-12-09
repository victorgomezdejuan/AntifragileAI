/**
 * Puerta única de la app al proxy de extracción (D9 de `llm-facts-prefill`), con el patrón de
 * `setNotificationScheduler`: la UI y los servicios piden `getExtractDilemma()`; los tests la
 * sustituyen por un proxy simulado con `setExtractDilemma`. El valor por defecto compone la URL de
 * `app.json`, el token anónimo de instalación, `platformFetch` y `requestExtraction` (el único que
 * envía contenido fuera del dispositivo). Nunca lanza ni registra nada: errores con código.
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

/** Compone config + token + `fetch` + cliente. Sin endpoint no genera token ni llama a `fetch`. */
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

/** La extracción activa (por defecto, la real a través del proxy). */
export function getExtractDilemma(): ExtractDilemma {
  return current;
}

/** Sustituye la extracción activa (proxy simulado en tests); sin argumento, restaura la real. */
export function setExtractDilemma(extract: ExtractDilemma = defaultExtractDilemma): void {
  current = extract;
}
