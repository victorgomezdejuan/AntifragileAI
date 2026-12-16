/**
 * Proxy configuration from an environment object passed by the platform adapter (in tests, an
 * object literal). The API key lives only in the proxy environment: never in the repo or the app.
 */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 30_000;

export interface ProxyConfig {
  /** `undefined` if missing: the handler responds `config_error` without calling the upstream. */
  readonly apiKey: string | undefined;
  readonly model: string;
  /**
   * Explanation-writing model (`llm-explanations`, D9): `ANTHROPIC_EXPLANATION_MODEL` if set,
   * otherwise the same as extraction.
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
