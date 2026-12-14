import type { SchedulerObjective, StopReason, Tool } from '../shared/contract.ts';
import type { Budget } from '../providers/transport.ts';
import type { Action } from './planner.ts';
import type { Observations } from './investigation-tools.ts';

import type { ProfileId } from '../shared/profiles.ts';
export type { ProfileId } from '../shared/profiles.ts';
export type SchedulerToolId = Tool | 'pool_ohlcv';
export type RequestBudget = { coingecko: number; solana_rpc: number };
export type ToolSpec = {
  id: SchedulerToolId;
  /** Hard dependencies: the tool cannot start until each required tool has produced an observation. */
  requires: readonly SchedulerToolId[];
  /** Upper bound of physical provider attempts, including retries, that one execution may charge. */
  maxAttempts: RequestBudget;
  /** Fields that make two executions the same provider work. A coalesced request must also match the profile mode. */
  coalesceOn: readonly ('mint' | 'pool' | 'wallet' | 'window' | 'profile')[];
  /** Reducer ordering is fixed by this rank, never by completion time. */
  rank: number;
};

export const toolRegistry: Readonly<Record<SchedulerToolId, ToolSpec>> = {
  token_metadata: { id: 'token_metadata', requires: [], maxAttempts: { coingecko: 2, solana_rpc: 0 }, coalesceOn: ['mint'], rank: 1 },
  mint_verification: { id: 'mint_verification', requires: ['token_metadata'], maxAttempts: { coingecko: 0, solana_rpc: 4 }, coalesceOn: ['mint'], rank: 2 },
  indexed_pools: { id: 'indexed_pools', requires: ['token_metadata'], maxAttempts: { coingecko: 4, solana_rpc: 0 }, coalesceOn: ['mint', 'pool'], rank: 3 },
  creator_pnl: { id: 'creator_pnl', requires: ['token_metadata'], maxAttempts: { coingecko: 2, solana_rpc: 0 }, coalesceOn: ['wallet', 'mint'], rank: 4 },
  launch_tape: { id: 'launch_tape', requires: ['indexed_pools'], maxAttempts: { coingecko: 4, solana_rpc: 0 }, coalesceOn: ['pool', 'window'], rank: 5 },
  creator_deposits: { id: 'creator_deposits', requires: ['token_metadata', 'indexed_pools'], maxAttempts: { coingecko: 4, solana_rpc: 0 }, coalesceOn: ['wallet', 'window'], rank: 6 },
  ranked_traders: { id: 'ranked_traders', requires: ['creator_deposits'], maxAttempts: { coingecko: 2, solana_rpc: 0 }, coalesceOn: ['mint'], rank: 7 },
  transaction_verification: { id: 'transaction_verification', requires: ['creator_deposits'], maxAttempts: { coingecko: 0, solana_rpc: 20 }, coalesceOn: ['mint', 'window'], rank: 8 },
  liquidity_events: { id: 'liquidity_events', requires: ['indexed_pools'], maxAttempts: { coingecko: 4, solana_rpc: 0 }, coalesceOn: ['pool', 'window'], rank: 9 },
  pool_ohlcv: { id: 'pool_ohlcv', requires: ['indexed_pools'], maxAttempts: { coingecko: 2, solana_rpc: 0 }, coalesceOn: ['pool', 'window', 'profile'], rank: 10 },
  withdrawal_verification: { id: 'withdrawal_verification', requires: ['liquidity_events'], maxAttempts: { coingecko: 0, solana_rpc: 2 },
    coalesceOn: ['mint', 'pool', 'window', 'profile'], rank: 11 },
};

export type InvestigationProfile = {
  id: ProfileId;
  summary: string;
  tools: readonly Tool[];
  stepLimit: number;
  caps: { coingecko: number; solana_rpc: number; durationMs: number };
  /** Maximum simultaneous tool executions. */
  maxConcurrency: 1 | 2 | 3;
  limitations: readonly string[];
};

const base: readonly Tool[] = ['token_metadata', 'indexed_pools', 'creator_pnl', 'launch_tape', 'creator_deposits', 'ranked_traders',
  'transaction_verification', 'liquidity_events'];

export const profiles: Readonly<Record<ProfileId, InvestigationProfile>> = {
  standard: { id: 'standard', summary: 'The existing forensic investigation. Unchanged default.', tools: base, stepLimit: 8,
    caps: { coingecko: 12, solana_rpc: 20, durationMs: 45_000 }, maxConcurrency: 1, limitations: [] },
  deep: { id: 'deep', summary: 'Adds finalized mint checks and a selected PumpSwap withdrawal check.',
    tools: [...base, 'mint_verification', 'withdrawal_verification'], stepLimit: 10, caps: { coingecko: 12, solana_rpc: 24, durationMs: 45_000 }, maxConcurrency: 2,
    limitations: ['Deep checks at most one unambiguous PumpSwap removal within the shared time and RPC limits. Other operations remain unverified.'] },
  quick: { id: 'quick', summary: 'Token controls, indexed venue, trading tape and liquidity feed. Skips creator profit and deposit forensics.',
    tools: ['token_metadata', 'mint_verification', 'indexed_pools', 'launch_tape', 'liquidity_events'], stepLimit: 5,
    caps: { coingecko: 8, solana_rpc: 3, durationMs: 30_000 }, maxConcurrency: 2,
    limitations: ['Creator profit, creator-deposit and signer forensics are not run, so the coordinated-deposit check stays unresolved.',
      'A quick report is not a substitute for the standard investigation and never reports absence for skipped scopes.'] },
};

export const isProfileId = (value: unknown): value is ProfileId => typeof value === 'string' && Object.hasOwn(profiles, value);

/** Rejects unknown dependencies, cycles and profiles whose enabled tools depend on a tool that is not enabled. */
export function validateProfile(profile: InvestigationProfile): string[] {
  const problems: string[] = [];
  const enabled = new Set<SchedulerToolId>(profile.tools);
  for (const id of enabled) {
    const spec = toolRegistry[id];
    if (!spec) { problems.push(`unknown tool ${id}`); continue; }
    for (const dependency of spec.requires) if (!enabled.has(dependency)) problems.push(`${id} requires ${dependency}`);
  }
  const visiting = new Set<SchedulerToolId>();
  const done = new Set<SchedulerToolId>();
  const visit = (id: SchedulerToolId) => {
    if (done.has(id)) return;
    if (visiting.has(id)) { problems.push(`dependency cycle at ${id}`); return; }
    visiting.add(id);
    for (const dependency of toolRegistry[id]?.requires ?? []) visit(dependency);
    visiting.delete(id);
    done.add(id);
  };
  for (const id of enabled) visit(id);
  const worst = profile.tools.reduce((sum, id) => ({ coingecko: sum.coingecko + toolRegistry[id].maxAttempts.coingecko,
    solana_rpc: sum.solana_rpc + toolRegistry[id].maxAttempts.solana_rpc }), { coingecko: 0, solana_rpc: 0 });
  if (profile.stepLimit < profile.tools.length && profile.id !== 'quick') problems.push('step limit is below the number of enabled tools');
  if (profile.caps.solana_rpc <= 0 && worst.solana_rpc > 0) problems.push('RPC budget is zero for RPC tools');
  return problems;
}

/** Deterministic dependency layers. Tools in one layer have no mutual dependency and are the only safe concurrency candidates. */
export function dependencyLayers(profile: InvestigationProfile): SchedulerToolId[][] {
  const remaining = new Set<SchedulerToolId>(profile.tools);
  const placed = new Set<SchedulerToolId>();
  const layers: SchedulerToolId[][] = [];
  while (remaining.size) {
    const layer = [...remaining].filter(id => toolRegistry[id].requires.every(dependency => placed.has(dependency)))
      .sort((a, b) => toolRegistry[a].rank - toolRegistry[b].rank);
    if (!layer.length) throw new Error('Dependency cycle or missing dependency');
    for (const id of layer) { remaining.delete(id); placed.add(id); }
    layers.push(layer);
  }
  return layers;
}

/** Tool budgets inherit the run signal and ceilings. Transport reserves each physical attempt just before dispatch. */
export interface SchedulerRuntime {
  readonly profile: InvestigationProfile;
  readonly budget: Budget;
  readonly stepLimit: number;
  readonly observations: Observations;
}
export type ToolObservation = NonNullable<Observations[Tool]>;
export interface ToolScheduler {
  run(runtime: SchedulerRuntime, execute: (action: Action, step: number, budget: Budget) => Promise<ToolObservation>,
    reduce: (action: Action, result: ToolObservation, step: number) => void): Promise<{ stop: StopReason; objectives: SchedulerObjective[] }>;
}
