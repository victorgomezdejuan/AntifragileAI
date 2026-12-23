/** Routes and internal header shared by both layers of the adapter (`router.ts`, `proxyObject.ts`). */
import { EXPLANATION_LIMITS } from '../../src/llm/explanation/contract';
import { EXTRACTION_LIMITS } from '../../src/llm/extraction/contract';
import type { ProxyLogEvent } from '../logger';

export interface ProxyRoute {
  /** Event name and prefix of the rate-limit scopes. */
  readonly event: ProxyLogEvent['event'];
  readonly bodyMaxBytes: number;
}

const ROUTES: Readonly<Record<string, ProxyRoute>> = {
  '/v1/extract': { event: 'extraction', bodyMaxBytes: EXTRACTION_LIMITS.bodyMaxBytes },
  '/v1/explain': { event: 'explanation', bodyMaxBytes: EXPLANATION_LIMITS.bodyMaxBytes },
  '/v1/token': { event: 'token', bodyMaxBytes: 0 },
};

export const findRoute = (path: string): ProxyRoute | undefined =>
  Object.prototype.hasOwnProperty.call(ROUTES, path) ? ROUTES[path] : undefined;

/** Set only by the Worker, from `cf-connecting-ip`; a value sent by the client is never copied. */
export const CLIENT_IP_HEADER = 'x-client-ip';

/** Content-free JSON response of the adapter itself. */
export const jsonResponse = (status: number, body: Readonly<Record<string, string>>): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
