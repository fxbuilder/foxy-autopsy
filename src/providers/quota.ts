import type { Source } from '../shared/contract.ts';

export type QuotaProvider = Source['provider'];
export type QuotaDecision = { allowed: true; expiresAt: number } | { allowed: false; retryAt: string };
export type AttemptQuota = { reserve: (provider: QuotaProvider, now: number) => QuotaDecision };
