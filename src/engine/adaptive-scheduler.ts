import type { SchedulerObjective, SourceError, StopReason, Tool } from '../shared/contract.ts';
import type { Observations } from './investigation-tools.ts';
import { nextAction } from './planner.ts';
import type { Action } from './planner.ts';
import { toolRegistry } from './scheduler.ts';
import type { RequestBudget, ToolScheduler } from './scheduler.ts';

type Provider = keyof RequestBudget;
type Block = 'provider_unavailable' | 'request_budget';
const providerOf = (tool: Tool): Provider => toolRegistry[tool].maxAttempts.solana_rpc ? 'solana_rpc' : 'coingecko';
const rank = (a: Tool, b: Tool) => toolRegistry[a].rank - toolRegistry[b].rank;
const prerequisites = (tool: Tool, state: Observations) => toolRegistry[tool].requires.every(dependency => state[dependency as Tool]);
const blockFor = (code: SourceError): Block | undefined => {
  if (code === 'credentials_missing' || code === 'unauthorized' || code === 'access_expired' || code === 'quota_unavailable') return 'provider_unavailable';
  if (code === 'daily_budget' || code === 'quota_exhausted') return 'request_budget';
};

const basis: Record<Tool, readonly Tool[]> = {
  token_metadata: [], mint_verification: ['token_metadata'], indexed_pools: ['token_metadata'], creator_pnl: ['token_metadata'],
  launch_tape: ['indexed_pools', 'creator_pnl'], creator_deposits: ['token_metadata', 'indexed_pools', 'creator_pnl'],
  ranked_traders: ['creator_pnl', 'creator_deposits'], transaction_verification: ['creator_deposits', 'ranked_traders'],
  liquidity_events: ['indexed_pools', 'launch_tape'],
  withdrawal_verification: ['indexed_pools', 'liquidity_events'],
};

function candidates(state: Observations, tools: readonly Tool[]): Action[] {
  const remaining = new Set(tools.filter(tool => !state[tool] && prerequisites(tool, state)));
  const actions: Action[] = [];
  // The planner orders currently actionable objectives from the same evidence snapshot.
  for (let action = nextAction(state, remaining); action; action = nextAction(state, remaining)) {
    actions.push({ ...action, basisEvidenceIds: [...basis[action.tool].flatMap(tool => state[tool]?.evidence.id ?? []),
      ...(action.basisEvidenceIds ?? [])] });
    remaining.delete(action.tool);
  }
  return actions;
}

export const adaptiveScheduler: ToolScheduler = {
  async run({ profile, budget, stepLimit, observations }, execute, reduce) {
    const blocked = new Map<Provider, { reason: Block; evidenceIds: string[] }>();
    let steps = 0;
    let stop: StopReason = 'converged';
    const providerBlock = (provider: Provider) => blocked.get(provider)?.reason ??
      (budget.remaining(provider) <= 0 ? 'request_budget' : undefined);

    for (;;) {
      if (budget.expired) { stop = 'deadline'; break; }
      const ready = candidates(observations, profile.tools);
      const runnable = ready.filter(action => !providerBlock(providerOf(action.tool)));
      if (!runnable.length) {
        const reasons = [...blocked.values()].map(item => item.reason).concat(ready.flatMap(action => providerBlock(providerOf(action.tool)) ?? []));
        if (reasons.includes('provider_unavailable')) stop = 'provider_unavailable';
        else if (reasons.includes('request_budget')) stop = 'request_budget';
        break;
      }
      if (steps >= stepLimit) { stop = 'step_budget'; break; }

      // Only one tool per provider can spend from its lane in a wave. Ranked results inform RPC signature selection
      // whenever that slice is actionable. Other independent objectives can proceed in parallel.
      const providers = new Set<Provider>();
      const selected = runnable.filter(action => {
        if (action.tool === 'transaction_verification' && runnable.some(candidate => candidate.tool === 'ranked_traders')) return false;
        const provider = providerOf(action.tool);
        if (providers.has(provider)) return false;
        providers.add(provider);
        return true;
      }).slice(0, Math.min(profile.maxConcurrency, stepLimit - steps)).sort((a, b) => rank(a.tool, b.tool));

      const settled = await Promise.allSettled(selected.map((action, index) =>
        execute(action, steps + index + 1, budget.scope(toolRegistry[action.tool].maxAttempts))));
      // Wait for all siblings before propagating an unexpected failure, so their leases still have a single owner.
      for (const result of settled) if (result.status === 'rejected') throw result.reason;
      for (let index = 0; index < settled.length; index++) {
        const result = settled[index];
        if (result.status !== 'fulfilled') continue;
        const action = selected[index];
        reduce(action, result.value, ++steps);
        const { evidence } = result.value;
        for (const source of evidence.sources) {
          const reason = source.error && blockFor(source.error.code);
          if (reason) blocked.set(source.provider, { reason, evidenceIds: [evidence.id] });
        }
      }
    }

    const ready = new Map(candidates(observations, profile.tools).map(action => [action.tool, action]));
    const objectives: SchedulerObjective[] = [...profile.tools].sort(rank).map(tool => {
      const item = observations[tool]?.evidence;
      if (item) {
        const complete = item.scopeComplete && item.factStatus !== 'UNKNOWN';
        const failure = item.sources.flatMap(source => source.error ? blockFor(source.error.code) ?? [] : [])[0];
        return { tool, status: complete ? 'resolved' : 'unresolved', reason: complete ? 'scoped_result' : failure ?? 'incomplete_evidence', evidenceIds: [item.id] };
      }
      const available = ready.get(tool);
      const provider = providerOf(tool);
      const reason = available ? stop === 'deadline' ? 'deadline' : providerBlock(provider) ?? 'step_budget'
        : prerequisites(tool, observations) ? 'evidence_gate' : 'prerequisite_unresolved';
      const evidenceIds = available?.basisEvidenceIds ?? basis[tool].flatMap(id => observations[id]?.evidence.id ?? []);
      return { tool, status: 'unresolved', reason, evidenceIds: [...new Set([...evidenceIds, ...(blocked.get(provider)?.evidenceIds ?? [])])] };
    });
    return { stop, objectives };
  },
};
