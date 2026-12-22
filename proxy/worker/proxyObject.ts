/**
 * Object layer (Durable Object): one instance, in the EU, composes the handlers with the shared
 * limiters, so the handlers and the call to the provider run inside it. A plain class with
 * `fetch()` and `alarm()` is enough for the platform and stays loadable in Jest.
 *
 * It stores only `rate_limit` rows (`sqlRateLimiter.ts`), deleted on every hit and by the alarm set
 * at the end of the newest window: no row outlives two windows. Without a valid
 * `RATE_LIMIT_HMAC_KEY` it fails closed. No exception leaves it: the platform would log its message.
 */
import type { ProxyFetch } from '../anthropic';
import { readProxyConfig, type ProxyEnv } from '../config';
import { createExplanationHandler } from '../explanationHandler';
import { createExtractionHandler, type ProxyRequest, type ProxyResponse } from '../handler';
import { consoleLogger, type ProxyLogEvent } from '../logger';
import { DEFAULT_IP_LIMIT, DEFAULT_TOKEN_LIMIT, HOUR_MS } from '../rateLimiter';

import { createKeyHasher, type KeyHasher } from './keyHash';
import type { ObjectContext, ObjectStorage } from './platform';
import { CLIENT_IP_HEADER, findRoute, jsonResponse } from './routes';
import { createRateLimitTable, createSqlRateLimiter, lastWindowEnd, purgeExpired } from './sqlRateLimiter';

type Handler = (req: ProxyRequest) => Promise<ProxyResponse>;

export interface ProxyObjectDeps {
  readonly fetchFn: ProxyFetch;
  /** Current epoch ms. */
  readonly now: () => number;
}

/** Text variables and secrets only (the environment also holds the object binding). */
const textEnv = (env: Readonly<Record<string, unknown>>): ProxyEnv =>
  Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

export class ProxyObject {
  private readonly storage: ObjectStorage;
  private readonly env: ProxyEnv;
  private readonly hashKey: KeyHasher | undefined;
  private handlers: Readonly<Record<ProxyLogEvent['event'], Handler>> | undefined;

  constructor(
    ctx: ObjectContext,
    env: Readonly<Record<string, unknown>>,
    private readonly deps: ProxyObjectDeps,
  ) {
    this.storage = ctx.storage;
    this.env = textEnv(env);
    this.hashKey = createKeyHasher(this.env.RATE_LIMIT_HMAC_KEY);
  }

  async fetch(request: Request): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      const route = findRoute(path);
      if (!route) return jsonResponse(404, { error: 'not_found' });
      if (!this.hashKey) return this.configError(route.event);

      this.handlers ??= this.createHandlers(this.hashKey);
      const response = await this.handlers[route.event]({
        method: request.method,
        headers: { authorization: request.headers.get('authorization') ?? undefined },
        // `ignoreBOM` keeps the BOM: stripping it could make a truncated body look valid in size.
        body: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await request.arrayBuffer()),
        clientIp: request.headers.get(CLIENT_IP_HEADER) ?? undefined,
      });
      return new Response(response.body, { status: response.status, headers: response.headers });
    } catch {
      return jsonResponse(500, { error: 'internal_error' });
    }
  }

  /** Deletes the expired rows; if any is still live, it comes back at the end of its window. */
  async alarm(): Promise<void> {
    const current = this.deps.now();
    try {
      createRateLimitTable(this.storage.sql);
      purgeExpired(this.storage.sql, HOUR_MS, current);
      const next = lastWindowEnd(this.storage.sql, HOUR_MS);
      if (next !== null) await this.storage.setAlarm(next);
    } catch {
      // Not rethrown (its message would be logged): retried later, and every hit purges as well.
      this.scheduleAlarm(current + HOUR_MS);
    }
  }

  private createHandlers(hashKey: KeyHasher) {
    const { fetchFn, now } = this.deps;
    const { sql } = this.storage;
    createRateLimitTable(sql);
    const limiter = (scope: string, limit: number) =>
      createSqlRateLimiter({
        sql,
        scope,
        hashKey,
        limit,
        windowMs: HOUR_MS,
        now,
        onWindowOpened: (windowEnd) => this.scheduleAlarm(windowEnd),
      });
    const deps = (event: ProxyLogEvent['event']) => ({
      env: this.env,
      fetchFn,
      now,
      logger: consoleLogger,
      tokenLimiter: limiter(`${event}:token`, DEFAULT_TOKEN_LIMIT),
      ipLimiter: limiter(`${event}:ip`, DEFAULT_IP_LIMIT),
    });
    return {
      extraction: createExtractionHandler(deps('extraction')),
      explanation: createExplanationHandler(deps('explanation')),
    };
  }

  private scheduleAlarm(epochMs: number): void {
    this.storage.setAlarm(epochMs).catch(() => undefined);
  }

  private configError(event: ProxyLogEvent['event']): Response {
    const { model, explanationModel } = readProxyConfig(this.env);
    consoleLogger.log({
      event,
      status: 500,
      errorCode: 'config_error',
      latencyMs: 0,
      model: event === 'extraction' ? model : explanationModel,
    });
    return jsonResponse(500, { error: 'config_error' });
  }
}
