/**
 * Proxy configuration from an environment object passed by the platform adapter (in tests, an
 * object literal). The provider is chosen only here: the default Anthropic host, or another service
 * that speaks the Messages API (`ANTHROPIC_BASE_URL`). The credential lives only in the proxy
 * environment: never in the repo or the app.
 */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 30_000;

const MESSAGES_PATH = '/v1/messages';

/** `api_key` is sent as `x-api-key`; `bearer`, as `Authorization: Bearer`. */
export interface ProviderCredential {
  readonly scheme: 'api_key' | 'bearer';
  readonly value: string;
}

export interface ProviderUpstream {
  readonly messagesUrl: string;
  readonly credential: ProviderCredential;
}

export interface ProxyConfig {
  /** `undefined` if missing or invalid: the handler responds `config_error` without calling the upstream. */
  readonly upstream: ProviderUpstream | undefined;
  readonly model: string;
  /**
   * Explanation-writing model (`llm-explanations`, D9): `ANTHROPIC_EXPLANATION_MODEL` if set,
   * otherwise the same as extraction.
   */
  readonly explanationModel: string;
}

export type ProxyEnv = Readonly<Record<string, string | undefined>>;

/** Messages URL and whether the host is Anthropic's, or `undefined` if the base URL is not acceptable. */
function readBaseUrl(raw: string): { messagesUrl: string; isDefaultHost: boolean } | undefined {
  // Checked on the text: `URL` drops an empty query, fragment or user info.
  if (/[?#@]/.test(raw)) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:') return undefined;
  return {
    messagesUrl: `${url.origin}${url.pathname.replace(/\/+$/, '')}${MESSAGES_PATH}`,
    isDefaultHost: url.origin === DEFAULT_ANTHROPIC_BASE_URL,
  };
}

/**
 * Each credential is valid only with its own kind of host (API key with Anthropic, bearer token with
 * a custom base URL), so during a provider switch neither provider can receive the other's key.
 */
function readUpstream(env: ProxyEnv): ProviderUpstream | undefined {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const authToken = env.ANTHROPIC_AUTH_TOKEN?.trim();
  const base = readBaseUrl(env.ANTHROPIC_BASE_URL?.trim() || DEFAULT_ANTHROPIC_BASE_URL);
  if (!base) return undefined;
  if (apiKey && !authToken && base.isDefaultHost) {
    return { messagesUrl: base.messagesUrl, credential: { scheme: 'api_key', value: apiKey } };
  }
  if (authToken && !apiKey && !base.isDefaultHost && env.ANTHROPIC_MODEL?.trim()) {
    return { messagesUrl: base.messagesUrl, credential: { scheme: 'bearer', value: authToken } };
  }
  return undefined;
}

export function readProxyConfig(env: ProxyEnv): ProxyConfig {
  const model = env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
  const explanationModel = env.ANTHROPIC_EXPLANATION_MODEL?.trim() || model;
  return { upstream: readUpstream(env), model, explanationModel };
}

/**
 * Provider calls allowed per UTC day (`DAILY_CALL_CAP`): a plain decimal from 0 to 999999, where `0`
 * stops all calls. `undefined` if missing or invalid: the deployment fails closed.
 */
export function readDailyCallCap(env: ProxyEnv): number | undefined {
  const raw = env.DAILY_CALL_CAP;
  return raw !== undefined && /^(0|[1-9]\d{0,5})$/.test(raw) ? Number(raw) : undefined;
}
