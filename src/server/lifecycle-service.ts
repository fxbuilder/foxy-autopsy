import { buildLifecycle, lifecycleContext, unavailableLifecycle } from '../engine/lifecycle.ts';
import type { LifecycleContext, LifecycleOptions } from '../engine/lifecycle.ts';
import type { CoinGecko } from '../providers/coingecko.ts';
import { Budget } from '../providers/transport.ts';
import type { Report } from '../shared/contract.ts';

const reuseMs = 5 * 60_000;
const maxReferences = 128;
const candleBudget = { coingecko: 2, solana_rpc: 0, durationMs: 20_000 };

export function createLifecycleService(deps: { cg: CoinGecko; now: () => number; accessExpiresAt: number }) {
  const { now, accessExpiresAt } = deps;
  const references = new Map<string, { context: LifecycleContext; expires: number; timer: ReturnType<typeof setTimeout> }>();
  const drop = (key: string) => {
    const entry = references.get(key);
    if (entry) clearTimeout(entry.timer);
    references.delete(key);
  };
  return {
    rememberLifecycle(client: string, report: Report) {
      const key = `${client}:${report.id}`;
      const expires = Math.min(accessExpiresAt, Date.parse(report.meta.generatedAt) + reuseMs);
      if (expires <= now() || references.has(key)) return;
      if (references.size >= maxReferences) drop(references.keys().next().value!);
      references.set(key, { context: lifecycleContext(report), expires,
        timer: setTimeout(() => drop(key), Math.max(1, expires - now())).unref() });
    },
    async lifecycle(client: string, mint: string, reportId: string | null, options: LifecycleOptions, signal: AbortSignal) {
      if (now() >= accessExpiresAt) return unavailableLifecycle(mint, reportId, 'grant_expired', now());
      if (signal.aborted) return unavailableLifecycle(mint, reportId, 'cancelled', now());
      const key = `${client}:${reportId}`;
      const entry = reportId ? references.get(key) : undefined;
      if (entry && entry.expires <= now()) drop(key);
      if (!entry || entry.expires <= now() || entry.context.mint !== mint) return unavailableLifecycle(mint, reportId, 'report_unavailable', now());

      const expiry = AbortSignal.timeout(Math.max(1, entry.expires - now()));
      const budget = new Budget(now, candleBudget, AbortSignal.any([signal, expiry]));
      const result = await buildLifecycle(deps, entry.context, options, budget);
      if (now() >= accessExpiresAt) return unavailableLifecycle(mint, reportId, 'grant_expired', now(), budget.count.coingecko);
      if (signal.aborted) return unavailableLifecycle(mint, reportId, 'cancelled', now(), budget.count.coingecko);
      if (now() >= entry.expires || expiry.aborted) return unavailableLifecycle(mint, reportId, 'report_unavailable', now(), budget.count.coingecko);
      if (result.state === 'completed' || result.state === 'partial') return { ...result, meta: { ...result.meta, reuse: {
        remainingMs: Math.max(0, entry.expires - now()),
        scheduledExpiry: entry.expires === accessExpiresAt ? 'grant_expired' as const : 'report_unavailable' as const,
      } } };
      return result;
    },
  };
}
