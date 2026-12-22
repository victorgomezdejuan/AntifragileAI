/**
 * Worker layer: validates the route, builds a clean internal request and forwards it to the single
 * object that runs the handlers. It runs at the Cloudflare edge nearest the user (possibly outside
 * the EU) and handles the bytes only in memory; only the object is pinned to the EU.
 *
 * It logs nothing and lets no exception out: the platform would log its message.
 */
import type { ObjectNamespace, ObjectStub, WorkerEnv } from './platform';
import { CLIENT_IP_HEADER, findRoute, jsonResponse } from './routes';

const OBJECT_NAME = 'global';
const INTERNAL_ORIGIN = 'https://llm-proxy.internal';
/** Requests without a client IP share one bucket instead of skipping the IP limit. */
const UNKNOWN_IP = 'unknown';

export const globalObject = (namespace: ObjectNamespace): ObjectStub =>
  namespace.get(namespace.idFromName(OBJECT_NAME));

/** The production object, in the EU jurisdiction. There is no fallback without a jurisdiction. */
export const euObject = (env: WorkerEnv): ObjectStub => globalObject(env.LLM_PROXY.jurisdiction('eu'));

/** Reads at most `maxBytes` and cancels the rest. */
async function readBytes(stream: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = new Uint8Array(maxBytes);
  if (!stream) return buffer.slice(0, 0);
  const reader = stream.getReader();
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) return buffer.slice(0, size);
    const chunk = value.subarray(0, maxBytes - size);
    buffer.set(chunk, size);
    size += chunk.length;
  }
  // Not awaited: a source that fails to cancel must not change the response.
  reader.cancel().catch(() => undefined);
  return buffer;
}

export function createWorkerFetch(
  getObject: (env: WorkerEnv) => ObjectStub,
): (request: Request, env: WorkerEnv) => Promise<Response> {
  return async (request, env) => {
    try {
      const path = new URL(request.url).pathname;
      if (path === '/healthz' && request.method === 'GET') return jsonResponse(200, { status: 'ok' });
      const route = findRoute(path);
      if (!route) return jsonResponse(404, { error: 'not_found' });

      const headers: Record<string, string> = {
        [CLIENT_IP_HEADER]: request.headers.get('cf-connecting-ip')?.trim() || UNKNOWN_IP,
      };
      const authorization = request.headers.get('authorization');
      if (authorization !== null) headers.authorization = authorization;
      // One byte above the limit is enough for the handler to answer 413, in its usual order.
      const body = request.method === 'POST' ? await readBytes(request.body, route.bodyMaxBytes + 1) : undefined;
      return await getObject(env).fetch(`${INTERNAL_ORIGIN}${path}`, { method: request.method, headers, body });
    } catch {
      return jsonResponse(500, { error: 'internal_error' });
    }
  };
}
