/**
 * Configuración del proxy desde un objeto de entorno que pasa el adaptador de plataforma (en tests,
 * un objeto literal). La API key vive solo en el entorno del proxy: nunca en el repo ni en la app.
 */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 30_000;

export interface ProxyConfig {
  /** `undefined` si falta: el handler responde `config_error` sin llamar al upstream. */
  readonly apiKey: string | undefined;
  readonly model: string;
  /**
   * Modelo de redacción de explicaciones (`llm-explanations`, D9): `ANTHROPIC_EXPLANATION_MODEL` si
   * está, si no el mismo que la extracción.
   */
  readonly explanationModel: string;
}

export type ProxyEnv = Readonly<Record<string, string | undefined>>;

export function readProxyConfig(env: ProxyEnv): ProxyConfig {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const model = env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
  const explanationModel = env.ANTHROPIC_EXPLANATION_MODEL?.trim() || model;
  return {
    apiKey: apiKey ? apiKey : undefined,
    model,
    explanationModel,
  };
}
