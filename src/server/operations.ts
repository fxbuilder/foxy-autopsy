import type { AttemptQuota, QuotaProvider } from '../providers/quota.ts';
import { openQuota, quotaConfig } from './durable-quota.ts';

type Operation = 'quota_exhausted' | 'quota_unavailable' | 'ingress_ready' | 'ingress_stopped' | 'origin_unavailable';
const loggedAt = new Map<string, number>();

export function operation(event: Operation, provider?: QuotaProvider) {
  const now = Date.now();
  const key = event + (provider ?? '');
  if (now - (loggedAt.get(key) ?? -Infinity) < 60_000) return;
  loggedAt.set(key, now);
  console.log(JSON.stringify({ time: new Date(now).toISOString(), event, ...(provider ? { provider } : {}) }));
}

let ledger: ReturnType<typeof openQuota> | undefined;
function getLedger() { return ledger ??= openQuota(quotaConfig()); }

export const productionQuota: AttemptQuota = {
  reserve(provider, now) {
    try {
      const decision = getLedger().reserve(provider, now);
      if (!decision.allowed) operation('quota_exhausted', provider);
      return decision;
    } catch {
      operation('quota_unavailable', provider);
      throw new Error('Provider quota is unavailable');
    }
  },
};

export function quotaReady() {
  try { getLedger().check(); return true; }
  catch { operation('quota_unavailable'); return false; }
}
