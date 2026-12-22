/**
 * Minimal local view of the Cloudflare Workers platform: only what the adapter uses. The project
 * has no Workers types package, and importing `cloudflare:workers` would not load in Jest.
 */
export type SqlBinding = string | number | null;

/** `ctx.storage.sql`: synchronous; each call runs one parameterized statement. */
export interface SqlStorage {
  exec(query: string, ...bindings: SqlBinding[]): { toArray(): Record<string, unknown>[] };
}

export interface ObjectStorage {
  readonly sql: SqlStorage;
  /** Replaces the object's only alarm. */
  setAlarm(epochMs: number): Promise<void>;
}

export interface ObjectContext {
  readonly storage: ObjectStorage;
}

export interface ObjectStub {
  fetch(url: string, init: RequestInit): Promise<Response>;
}

export interface ObjectNamespace {
  jurisdiction(name: 'eu'): ObjectNamespace;
  idFromName(name: string): unknown;
  get(id: unknown): ObjectStub;
}

/** Bindings of the deployment: the object, and text variables and secrets. */
export interface WorkerEnv {
  readonly LLM_PROXY: ObjectNamespace;
  readonly [name: string]: unknown;
}
