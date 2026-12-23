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
const DECISIONS_PATH = '/v1/decisions';

/** `api_key` is sent as `x-api-key`; `bearer`, as `Authorization: Bearer`. */
export interface ProviderCredential {
  readonly scheme: 'api_key' | 'bearer';
  readonly value: string;
}

export interface ProviderUpstream {
  readonly messagesUrl: string;
  readonly credential: ProviderCredential;
}

/** Crisis check of `crisisCheck.ts`: same base URL and credential as the Messages API. */
export interface CrisisCheckConfig {
  readonly decisionsUrl: string;
  readonly model: string;
  readonly bearerToken: string;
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
  /** Absent without `CRISIS_CHECK_MODEL` (no check) or without a valid `upstream`. */
  readonly crisisCheck?: CrisisCheckConfig;
}

export type ProxyEnv = Readonly<Record<string, string | undefined>>;

/** Base URL without a trailing slash and whether the host is Anthropic's, or `undefined` if it is not acceptable. */
function readBaseUrl(raw: string): { baseUrl: string; isDefaultHost: boolean } | undefined {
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
    baseUrl: `${url.origin}${url.pathname.replace(/\/+$/, '')}`,
    isDefaultHost: url.origin === DEFAULT_ANTHROPIC_BASE_URL,
  };
}

/**
 * Each credential is valid only with its own kind of host (API key with Anthropic, bearer token with
 * a custom base URL), so during a provider switch neither provider can receive the other's key.
 * The default host has no `/v1/decisions`: with `CRISIS_CHECK_MODEL` it is invalid, because skipping the
 * check in silence would look like protection.
 */
function readProvider(env: ProxyEnv): Pick<ProxyConfig, 'upstream' | 'crisisCheck'> {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const authToken = env.ANTHROPIC_AUTH_TOKEN?.trim();
  const base = readBaseUrl(env.ANTHROPIC_BASE_URL?.trim() || DEFAULT_ANTHROPIC_BASE_URL);
  if (!base) return { upstream: undefined };
  const messagesUrl = `${base.baseUrl}${MESSAGES_PATH}`;
  const checkModel = env.CRISIS_CHECK_MODEL?.trim();
  if (apiKey && !authToken && base.isDefaultHost && !checkModel) {
    return { upstream: { messagesUrl, credential: { scheme: 'api_key', value: apiKey } } };
  }
  if (authToken && !apiKey && !base.isDefaultHost && env.ANTHROPIC_MODEL?.trim()) {
    const upstream: ProviderUpstream = { messagesUrl, credential: { scheme: 'bearer', value: authToken } };
    if (!checkModel) return { upstream };
    const decisionsUrl = `${base.baseUrl}${DECISIONS_PATH}`;
    return { upstream, crisisCheck: { decisionsUrl, model: checkModel, bearerToken: authToken } };
  }
  return { upstream: undefined };
}

export function readProxyConfig(env: ProxyEnv): ProxyConfig {
  const model = env.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL;
  const explanationModel = env.ANTHROPIC_EXPLANATION_MODEL?.trim() || model;
  return { ...readProvider(env), model, explanationModel };
}

/**
 * Provider calls allowed per UTC day (`DAILY_CALL_CAP`): a plain decimal from 0 to 999999, where `0`
 * stops all calls. `undefined` if missing or invalid: the deployment fails closed.
 */
export function readDailyCallCap(env: ProxyEnv): number | undefined {
  const raw = env.DAILY_CALL_CAP;
  return raw !== undefined && /^(0|[1-9]\d{0,5})$/.test(raw) ? Number(raw) : undefined;
}
