/**
 * Cloudflare Workers entry point (`proxy/wrangler.jsonc`): the production composition with the real
 * `fetch`, the system clock and the object in the EU. The only file in `proxy/` that reads the
 * clock. The platform treats every named export as an entry point, so it exports only the class.
 */
import type { ProxyFetch } from '../anthropic';

import type { ObjectContext, WorkerEnv } from './platform';
import { ProxyObject } from './proxyObject';
import { createWorkerFetch, euObject } from './router';

/** `redirect: 'manual'`: the key and the text never follow a redirect to another host. */
const providerFetch: ProxyFetch = (url, init) => fetch(url, { ...init, redirect: 'manual' });

export class LlmProxyObject extends ProxyObject {
  constructor(ctx: ObjectContext, env: WorkerEnv) {
    super(ctx, env, { fetchFn: providerFetch, now: () => Date.now() });
  }
}

const worker = { fetch: createWorkerFetch(euObject) };

export default worker;
