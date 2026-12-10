import { createHash } from 'node:crypto';
import type { Source, SourceError } from '../shared/contract.ts';
import { RpcAdmission } from './rpc-admission.ts';
import type { AttemptQuota } from './quota.ts';

export type Fetch = typeof fetch;
export const limits = { coingecko: 12, solana_rpc: 20, steps: 8, durationMs: 45_000 };
type Provider = Source['provider'];
type Result<T> = { value: T; source: Source } | { value?: never; source: Source & { error: NonNullable<Source['error']> } };
export type { Result };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const wait = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
  const timer = setTimeout(finish, ms);
  if (signal.aborted) finish();
  else signal.addEventListener('abort', finish, { once: true });
});

export class Budget {
  readonly count = { coingecko: 0, solana_rpc: 0 };
  readonly deadline: number;
  readonly signal: AbortSignal;
  readonly now: () => number;
  readonly caps: { coingecko: number; solana_rpc: number; durationMs: number };
  readonly flightScope?: string;
  readonly #parent?: Budget;

  constructor(now = Date.now, caps: Budget['caps'] = limits, cancellation?: AbortSignal, parent?: Budget, flightScope?: string) {
    this.now = now;
    this.caps = caps;
    this.#parent = parent;
    this.flightScope = flightScope ?? parent?.flightScope;
    const ownDeadline = now() + caps.durationMs;
    this.deadline = Math.min(ownDeadline, parent?.deadline ?? Infinity);
    if (parent && this.deadline === parent.deadline) this.signal = parent.signal;
    else {
      const timeout = AbortSignal.timeout(caps.durationMs);
      const inherited = parent?.signal ?? cancellation;
      this.signal = inherited ? AbortSignal.any([timeout, inherited]) : timeout;
    }
  }

  get expired() { return this.signal.aborted || this.now() >= this.deadline; }
  remaining(provider: Provider): number {
    return Math.min(this.caps[provider] - this.count[provider], this.#parent?.remaining(provider) ?? Infinity);
  }
  scope(caps: Omit<Budget['caps'], 'durationMs'> & { durationMs?: number }, flightScope?: string) {
    return new Budget(this.now, { durationMs: this.caps.durationMs, ...caps }, undefined, this, flightScope);
  }
  recordAttempt(provider: Provider) {
    this.count[provider]++;
    if (this.#parent) this.#parent.recordAttempt(provider);
  }
}

export class DailyBudget {
  #date = '';
  #count = 0;
  readonly limit: number;
  readonly now: () => number;
  #resets: boolean;

  constructor(limit: number, now = Date.now, resets = true) { this.limit = limit; this.now = now; this.#resets = resets; }
  get used() { return this.#count; }

  get resetAt() {
    const next = new Date(this.now());
    next.setUTCHours(24, 0, 0, 0);
    return next.toISOString();
  }

  take(): boolean {
    const date = new Date(this.now()).toISOString().slice(0, 10);
    if (this.#resets && date !== this.#date) { this.#date = date; this.#count = 0; }
    if (this.#count >= this.limit) return false;
    this.#count++;
    return true;
  }
}

type Request<T> = {
  source: Pick<Source, 'provider' | 'endpoint' | 'origin' | 'params' | 'page'>;
  url: string;
  init?: RequestInit;
  ttlMs: number;
  parse: (body: unknown) => T;
  /** Decode all JSON numbers, or one named field, from their original source literals. */
  exactNumbers?: true | string;
  classifyFailure?: (status: number, body: string) => SourceError | undefined;
};

export class ExactNumber { readonly literal: string; constructor(literal: string) { this.literal = literal; } }
const exactReviver = (_key: string, value: unknown, context?: { source?: string }) =>
  typeof value === 'number' && context?.source !== undefined ? new ExactNumber(context.source) : value;
const numberReviver = (selection: Request<unknown>['exactNumbers']) => {
  if (selection === true) return exactReviver;
  if (selection) return (key: string, value: unknown, context?: { source?: string }) => key === selection ? exactReviver(key, value, context) : value;
};
const cacheLimit = 96;
const bodyLimit = 2 * 1024 * 1024;
class BodyLimitError extends Error {}

async function readBounded(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return text + decoder.decode();
      size += chunk.value.byteLength;
      if (size > bodyLimit) { void reader.cancel().catch(() => {}); throw new BodyLimitError(); }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function classify(status: number, data: string): SourceError {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404 || (status === 400 && /not tracked for this network or dex/i.test(data))) return 'unsupported';
  if (status === 429) return 'rate_limited';
  return 'http_error';
}

export class Transport {
  #cache = new Map<string, { result: Result<unknown>; expires: number }>();
  #flights = new Map<string, { controller: AbortController; consumers: number; promise: Promise<Result<unknown>> }>();
  #generation = 0;
  #rpc: RpcAdmission;
  #sweep = setInterval(() => this.purgeExpired(), 15_000).unref();

  readonly options: { fetch: Fetch; now?: () => number; daily: DailyBudget; secret?: string;
    rpcDaily?: DailyBudget; quota?: AttemptQuota; rpcIntervalMs?: number; accessExpiresAt?: number; random?: () => number; wait?: typeof wait };

  constructor(options: Transport['options']) {
    this.options = options;
    this.#rpc = new RpcAdmission(options.rpcIntervalMs ?? 0);
  }

  now() { return (this.options.now ?? Date.now)(); }
  purgeExpired() {
    const now = this.now();
    for (const [key, entry] of this.#cache) if (entry.expires <= now) this.#cache.delete(key);
  }
  purgeAll() { this.#generation++; this.#cache.clear(); }
  close() {
    clearInterval(this.#sweep);
    this.#rpc.close();
    for (const flight of this.#flights.values()) flight.controller.abort();
    this.purgeAll();
  }

  async request<T>(request: Request<T>, budget: Budget): Promise<Result<T>> {
    const { provider } = request.source;
    const source = (): Source => ({ ...request.source, retrievedAt: new Date(this.now()).toISOString(), cached: false });
    const failure = (code: SourceError, http?: number, retryAt?: string): Result<T> => ({ source: { ...source(), error: {
      code, http, ...(retryAt ? { retryAt } : {}),
    } } });
    if (budget.expired) return failure('timeout');
    if (provider === 'coingecko' && !this.options.secret) return failure('credentials_missing');
    const until = this.options.accessExpiresAt ?? Infinity;
    if (this.now() >= until) { this.purgeExpired(); return failure('access_expired'); }
    const cacheKey = hash(provider + request.url + (request.init?.body ?? ''));
    this.purgeExpired();
    const entry = this.#cache.get(cacheKey);
    if (request.ttlMs > 0 && entry && !entry.result.source.error) {
      return { value: entry.result.value as T, source: { ...entry.result.source, ...request.source, cached: true } };
    }
    const generation = this.#generation;
    const execute = (signal: AbortSignal) => this.#attempt(request, budget, signal, source, failure, until)
      .then(result => {
        if (generation === this.#generation && !signal.aborted && !result.source.error && result.value != null && request.ttlMs > 0) {
          if (this.#cache.size >= cacheLimit) this.#cache.delete(this.#cache.keys().next().value!);
          this.#cache.set(cacheKey, { result, expires: Math.min(this.now() + request.ttlMs, until) });
        }
        return result;
      });
    if (provider !== 'solana_rpc') return execute(budget.signal);
    const flightKey = budget.flightScope ? `${cacheKey}:${budget.flightScope}` : cacheKey;
    const existing = this.#flights.get(flightKey);
    let flight = existing?.controller.signal.aborted ? undefined : existing;
    const joined = Boolean(flight);
    if (!flight) {
      const controller = new AbortController();
      const promise = execute(controller.signal).finally(() => {
        if (this.#flights.get(flightKey)?.controller === controller) this.#flights.delete(flightKey);
      });
      flight = { controller, consumers: 0, promise };
      this.#flights.set(flightKey, flight);
    }
    const pending = flight;
    pending.consumers++;
    return new Promise<Result<T>>((resolve, reject) => {
      const release = () => {
        budget.signal.removeEventListener('abort', abort);
        if (--pending.consumers === 0) pending.controller.abort();
      };
      const abort = () => { release(); resolve(failure('timeout')); };
      if (budget.signal.aborted) { abort(); return; }
      budget.signal.addEventListener('abort', abort, { once: true });
      const finish = () => { if (!budget.signal.aborted) release(); };
      void pending.promise.then(result => {
        if (budget.signal.aborted) return;
        finish();
        resolve(this.now() >= until ? failure('access_expired') : budget.expired ? failure('timeout') : {
          ...result, source: { ...result.source, ...request.source, ...(joined ? { coalesced: true } : {}) },
        } as Result<T>);
      }, error => { finish(); reject(error); });
    });
  }

  async #attempt<T>(request: Request<T>, budget: Budget, signal: AbortSignal, source: () => Source,
    failure: (code: SourceError, http?: number, retryAt?: string) => Result<T>, until: number): Promise<Result<T>> {
    const provider = request.source.provider;
    const rpc = provider === 'solana_rpc';
    const remaining = () => budget.deadline - budget.now();
    const expired = () => signal.aborted || remaining() <= 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (expired()) return failure('timeout');
      if (this.now() >= until) return failure('access_expired');
      if (budget.remaining(provider) <= 0) return failure('request_budget');
      const admissionSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, remaining()))]);
      const cooldown = rpc ? this.#rpc.cooldownMs : 0;
      const retryAt = (delay: number) => new Date(Math.min(this.now() + delay, 253_402_300_799_000)).toISOString();
      if (cooldown >= remaining()) return failure('rate_limited', undefined, retryAt(cooldown));
      const headers = new Headers(request.init?.headers);
      if (provider === 'coingecko') headers.set('x-cg-pro-api-key', this.options.secret!);
      const exchange = async () => {
        let timeout: AbortSignal | undefined;
        try {
          if (expired() || admissionSignal.aborted) return failure('timeout');
          if (this.now() >= until) return failure('access_expired');
          if (budget.remaining(provider) <= 0) return failure('request_budget');
          if (this.options.quota) {
            try {
              const reservation = this.options.quota.reserve(provider, this.now());
              if (!reservation.allowed) return failure('quota_exhausted', undefined, reservation.retryAt);
              if (this.now() >= reservation.expiresAt) return failure('quota_unavailable');
            } catch { return failure('quota_unavailable'); }
          } else {
            const daily = rpc ? this.options.rpcDaily : this.options.daily;
            if (daily && !daily.take()) return failure('daily_budget', undefined, daily.resetAt);
          }
          // Keep the durable reservation if a cutoff was crossed during the commit.
          if (this.now() >= until) return failure('access_expired');
          if (expired()) return failure('timeout');
          timeout = AbortSignal.any([signal, AbortSignal.timeout(Math.min(6500, Math.max(1, remaining()), Math.max(1, until - this.now())))]);
          budget.recordAttempt(provider);
          const response = await this.options.fetch(request.url, { ...request.init, headers, signal: timeout, redirect: 'error', cache: 'no-store' });
          let throttleDelay = 0;
          if (response.status === 429) {
            const header = response.headers.get('retry-after');
            const advised = header && /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000
              : header ? Math.max(0, Date.parse(header) - this.now()) : 0;
            const backoff = (rpc ? 1500 : 250) * 2 ** attempt + Math.floor((this.options.random ?? Math.random)() * 250);
            throttleDelay = Math.max(Number.isNaN(advised) ? 0 : advised, backoff);
            if (rpc) this.#rpc.pause(throttleDelay);
          }
          return { response, body: await readBounded(response), timeout, throttleDelay };
        } catch (error) {
          return failure(error instanceof BodyLimitError ? 'body_too_large' : timeout?.aborted ? 'timeout' : 'network_error');
        }
      };
      const wire = rpc ? await this.#rpc.dispatch(admissionSignal, exchange) : await exchange();
      if (!wire) return failure(admissionSignal.aborted ? 'timeout' : 'rate_limited');
      if ('source' in wire) return wire;
      const { response, body, timeout, throttleDelay } = wire;
      if (this.now() >= until) return failure('access_expired');
      if (expired() || timeout.aborted) return failure('timeout');
      if (!response.ok) {
        const code = request.classifyFailure?.(response.status, body) ?? classify(response.status, body);
        if (provider === 'coingecko' && code === 'unauthorized') this.purgeAll();
        if (code === 'rate_limited') {
          if (attempt === 0 && throttleDelay <= (rpc ? 8000 : 2000) && throttleDelay < remaining() && budget.remaining(provider) > 0) {
            if (!rpc) await (this.options.wait ?? wait)(throttleDelay, signal);
            continue;
          }
          return failure(code, response.status, retryAt(throttleDelay));
        }
        return failure(code, response.status);
      }
      try {
        if (this.options.secret && body.includes(this.options.secret)) return failure('schema_mismatch', response.status);
        return { value: request.parse(JSON.parse(body, numberReviver(request.exactNumbers))), source: { ...source(), digest: hash(body) } };
      } catch (error) {
        return failure(error instanceof RpcResponseError ? 'rpc_error' : 'schema_mismatch', response.status);
      }
    }
    return failure('rate_limited', 429);
  }
}

export class RpcResponseError extends Error {}
