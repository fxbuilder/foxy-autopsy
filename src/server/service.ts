import { randomUUID } from 'node:crypto';
import { CoinGecko } from '../providers/coingecko.ts';
import { SolanaRpc } from '../providers/solana-rpc.ts';
import type { RpcEndpoint } from '../providers/solana-rpc.ts';
import { Budget, DailyBudget, Transport } from '../providers/transport.ts';
import type { Fetch } from '../providers/transport.ts';
import { investigate } from '../engine/investigate.ts';
import { profiles } from '../engine/scheduler.ts';
import type { ProfileId } from '../shared/profiles.ts';
import { dataAttribution } from '../shared/contract.ts';
import type { InvestigationEvent, Report } from '../shared/contract.ts';
import { evidenceFactory } from '../engine/evidence.ts';
import { createLifecycleService } from './lifecycle-service.ts';
import { isSolanaAddress } from '../shared/solana.ts';
import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import { productionQuota } from './operations.ts';
import type { AttemptQuota } from '../providers/quota.ts';

type Listener = (event: InvestigationEvent) => void;
type Run = { promise: Promise<Report>; events: InvestigationEvent[]; listeners: Set<Listener>;
  id: string; subscribers: number; controller: AbortController; expire: () => void; usage: () => Budget['count'] };
export class BusyError extends Error {}

export function services(options: { key?: string; fetch?: Fetch; now?: () => number; dailyLimit?: number; rpcLimit?: number;
  cache?: boolean; accessExpiresAt?: number; rpcEndpoint?: RpcEndpoint; topHolders?: boolean; quota?: AttemptQuota } = {}) {
  const envLimit = (name: string, fallback: number, cap = fallback) => {
    const raw = process.env[name];
    if (raw === undefined || !/^\d+$/.test(raw)) return fallback;
    return Math.min(Number(raw), cap);
  };
  const ttl = (name: string, fallback: number) => options.cache === false ? 0 : envLimit(name, fallback);
  const now = options.now ?? Date.now;
  const rpcEndpoint = options.rpcEndpoint ?? process.env.FOXY_SOLANA_RPC ?? 'solana';
  const dailyCeiling = options.dailyLimit ?? Math.floor(envLimit('FOXY_DAILY_CG_LIMIT', 120, 1000) * 0.8);
  const expiration = process.env.FOXY_COINGECKO_EXPIRES_AT ?? '2027-01-01T00:00:00Z';
  const expiryTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(expiration) ? Date.parse(expiration) : NaN;
  const validExpiry = Number.isFinite(expiryTime) && new Date(expiryTime).toISOString() === expiration.replace(/Z$/, '.000Z');
  const accessExpiresAt = options.accessExpiresAt ?? (validExpiry ? expiryTime : 0);
  const quota = options.quota ?? (process.env.FOXY_ACCESS_MODE === 'public-single' ? productionQuota : undefined);
  const transport = new Transport({ fetch: options.fetch ?? fetch, secret: options.key ?? process.env.COINGECKO_API_KEY,
    daily: new DailyBudget(dailyCeiling, now, options.dailyLimit === undefined),
    rpcDaily: new DailyBudget(options.rpcLimit ?? envLimit('FOXY_DAILY_RPC_LIMIT', 180, 600), now, options.rpcLimit === undefined),
    rpcIntervalMs: options.fetch ? 0 : Math.max(1100, envLimit('FOXY_RPC_INTERVAL_MS', 1100, 6000)), quota, accessExpiresAt, now });
  return { now, accessExpiresAt, topHolders: options.topHolders ?? process.env.FOXY_TOP_HOLDERS === '1',
    transport, cg: new CoinGecko(transport, { live: ttl('FOXY_LIVE_CACHE_MS', 60_000), metadata: ttl('FOXY_METADATA_CACHE_MS', 600_000) }),
    rpc: new SolanaRpc(transport, ttl('FOXY_RPC_CACHE_MS', 600_000), rpcEndpoint as RpcEndpoint, process.env.FOXY_HELIUS_RPC_KEY) };
}

export function createInvestigationService(dependencies = services(), poolHints?: ReadonlyMap<string, string>) {
  const running = new Map<string, Run>();
  const { now, accessExpiresAt } = dependencies;
  const authorized = () => now() < accessExpiresAt;
  const expiredReport = (id: string, mint: string, counts?: Budget['count'], profile: ProfileId = 'standard'): Report => {
    const generatedAt = new Date(now()).toISOString();
    const reason = 'CoinGecko access has expired. A current grant is required for a live investigation.';
    const item = evidenceFactory(id)({ entity: { mint }, observationWindow: null, scope: 'Live provider access',
      factStatus: 'UNKNOWN', coverage: 'Failed', scopeComplete: false, method: 'Check the configured grant cutoff before disclosure',
      fields: {}, limitations: [reason], sources: [{ provider: 'coingecko', endpoint: 'grant', params: {},
        retrievedAt: generatedAt, cached: false, error: { code: 'access_expired' } }] });
    return { id, mint, contractVersion: '1', state: 'unavailable', symbol: null, pool: null, creator: null,
      verdict: { result: 'insufficient_evidence', pattern: null, summary: reason, evidenceIds: [item.id] },
      evidence: [item], hypotheses: [], findings: [], graph: { nodes: [], edges: [] }, timeline: [], trace: [], limitations: [reason],
      attribution: dataAttribution, meta: { generatedAt, methodVersion: '1.3.0', stopReason: 'provider_unavailable',
        coingeckoRequests: counts?.coingecko ?? 0, rpcRequests: counts?.solana_rpc ?? 0,
        ...(profile === 'standard' ? {} : { profile }) } };
  };
  return {
    ...createLifecycleService(dependencies),
    authorized,
    expiredReport,
    start(mint: string, listener?: Listener, profile: ProfileId = 'standard') {
      if (!isSolanaAddress(mint) || isExampleIdentifier(mint)) throw new Error('Invalid Solana mint');
      const poolHint = poolHints?.get(mint);
      const runKey = JSON.stringify([mint, profile, poolHint]);
      const caps = profiles[profile].caps;
      if (!authorized()) {
        for (const active of running.values()) active.expire();
        const id = randomUUID();
        return { id, promise: Promise.resolve(expiredReport(id, mint, undefined, profile)), unsubscribe: () => {}, usage: () => ({ coingecko: 0, solana_rpc: 0 }) };
      }
      let run = running.get(runKey);
      if (!run) {
        if (running.size >= 4) throw new BusyError();
        const id = randomUUID();
        const events: InvestigationEvent[] = [];
        const listeners = new Set<Listener>();
        const controller = new AbortController();
        const budget = new Budget(now, caps, controller.signal);
        const cutoff = Promise.withResolvers<Report>();
        const expire = () => {
          events.length = 0;
          listeners.clear();
          dependencies.transport.purgeAll();
          controller.abort();
          cutoff.resolve(expiredReport(id, mint, budget.count, profile));
        };
        const untilCutoff = accessExpiresAt - now();
        const timer = untilCutoff <= caps.durationMs ? setTimeout(expire, Math.max(0, untilCutoff)) : undefined;
        timer?.unref();
        const emit = (event: InvestigationEvent) => {
          if (!authorized()) { expire(); return; }
          if (controller.signal.aborted) return;
          events.push(event);
          for (const subscriber of listeners) {
            try { subscriber(event); } catch { listeners.delete(subscriber); }
          }
        };
        const work = Promise.resolve().then(() => authorized()
          ? investigate({ id, mint, ...dependencies, poolHint, profile, budget, emit }) : expiredReport(id, mint, budget.count, profile))
          .then(report => {
            if (!authorized()) { expire(); return expiredReport(id, mint, budget.count, profile); }
            emit({ type: 'report', id, report });
            return report;
          });
        const promise = Promise.race([work, cutoff.promise]).finally(() => {
          clearTimeout(timer);
          if (running.get(runKey)?.controller === controller) running.delete(runKey);
        });
        run = { id, promise, events, listeners, controller, expire, usage: () => ({ ...budget.count }), subscribers: 0 };
        running.set(runKey, run);
      }
      if (run.subscribers >= 12 || run.controller.signal.aborted) throw new BusyError();
      if (listener) {
        for (const event of run.events) {
          if (!authorized()) { run.expire(); break; }
          listener(event);
        }
        if (authorized()) run.listeners.add(listener);
      }
      run.subscribers++;
      const active = run;
      let subscribed = true;
      return { id: run.id, promise: run.promise, usage: run.usage, unsubscribe: () => {
        if (!subscribed) return;
        subscribed = false;
        if (listener) active.listeners.delete(listener);
        if (--active.subscribers === 0) {
          active.controller.abort();
          active.events.length = 0;
          if (running.get(runKey) === active) running.delete(runKey);
        }
      } };
    },
  };
}
