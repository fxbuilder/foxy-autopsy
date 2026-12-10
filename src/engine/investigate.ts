import { holderLimit } from '../providers/coingecko.ts';
import type { CoinGecko } from '../providers/coingecko.ts';
import type { SolanaRpc } from '../providers/solana-rpc.ts';
import type { Budget } from '../providers/transport.ts';
import type { EvidenceItem, InvestigationEvent, SchedulerObjective, StopReason, TraceStep } from '../shared/contract.ts';
import { buildFindings } from '../shared/findings.ts';
import { isSolanaAddress } from '../shared/solana.ts';
import { evidenceFactory } from './evidence.ts';
import { evaluate } from './hypotheses.ts';
import type { Observations } from './investigation-tools.ts';
import { runTool } from './investigation-tools.ts';
import { nextAction } from './planner.ts';
import type { Action } from './planner.ts';
import { adaptiveScheduler } from './adaptive-scheduler.ts';
import { assembleReport } from './report.ts';
import { profiles, toolRegistry } from './scheduler.ts';
import type { ProfileId, ToolObservation } from './scheduler.ts';

export async function investigate(options: { id: string; mint: string; cg: CoinGecko; rpc: SolanaRpc;
  budget: Budget; poolHint?: string; stepLimit?: number; profile?: ProfileId; topHolders?: boolean; emit?: (event: InvestigationEvent) => void }) {
  const { id, mint, emit, cg, rpc } = options;
  if (!isSolanaAddress(mint)) throw new Error('Invalid Solana mint');
  if (options.poolHint && !isSolanaAddress(options.poolHint)) throw new Error('Invalid Solana pool');
  const profile = profiles[options.profile ?? 'standard'];
  const budget = profile.id === 'standard' ? options.budget : options.budget.scope(profile.caps, id);
  const observations: Observations = {};
  const evidence = evidenceFactory(id);
  const trace: TraceStep[] = [];
  const availableEvidence = new Map<string, EvidenceItem>();
  let lastFindings = '[]';
  const publishFindings = () => {
    if (!emit || budget.expired) return;
    const update = buildFindings([...availableEvidence.values()], evaluate(observations));
    const fingerprint = JSON.stringify(update.findings);
    if (fingerprint === lastFindings) return;
    lastFindings = fingerprint;
    emit({ type: 'findings', phase: 'provisional', id, update });
  };
  const stepLimit = Math.min(options.stepLimit ?? profile.stepLimit, profile.stepLimit);
  let stop: StopReason = 'converged';
  let objectives: SchedulerObjective[] | undefined;
  emit?.({ type: 'started', id, mint, state: 'running', ...(profile.id === 'standard' ? {} : { profile: profile.id }) });
  const reduce = (action: Action, observation: ToolObservation, step: number) => {
    const previous = evaluate(observations);
    Object.assign(observations, { [action.tool]: observation });
    const current = evaluate(observations);
    const changedResult = (hypothesis: typeof current[number], index: number) =>
      hypothesis.result !== previous[index].result ||
      (hypothesis.availability === previous[index].availability && hypothesis.reason !== previous[index].reason);
    const revisions = current.filter((hypothesis, index) => changedResult(hypothesis, index) || hypothesis.availability !== previous[index].availability);
    const result = observation.evidence;
    const errors = result.sources.flatMap(source => source.error ? [source.error.code] : []);
    const outcome = result.factStatus !== 'UNKNOWN' || current.some(changedResult) ? 'new_evidence' : errors.length ? 'error' : 'no_change';
    const liquidityChecks = action.tool === 'liquidity_events' ? observations.liquidity_events?.checks ?? [] : [];
    const entry: TraceStep = { step, ...action, outcome, evidenceIds: [result.id, ...liquidityChecks.map(item => item.id)], revisions };
    trace.push(entry);
    availableEvidence.set(result.id, result);
    for (const item of liquidityChecks) availableEvidence.set(item.id, item);
    publishFindings();
    emit?.({ type: 'step', id, trace: entry });
    return { outcome, errors };
  };
  const publishEvidence = (item: EvidenceItem) => { availableEvidence.set(item.id, item); publishFindings(); };

  if (profile.id === 'standard') {
    let stalling = 0;
    for (;;) {
      if (budget.expired) { stop = 'deadline'; break; }
      const action = nextAction(observations);
      if (!action) break;
      if (trace.length >= stepLimit) { stop = 'step_budget'; break; }
      const provider = action.tool === 'transaction_verification' ? 'solana_rpc' : 'coingecko';
      if (budget.remaining(provider) <= 0) { stop = 'request_budget'; break; }
      const step = trace.length + 1;
      emit?.({ type: 'tool_started', id, step, ...action });
      const observation = await runTool(action.tool, { mint, budget, cg, rpc, evidence, observations,
        poolHint: options.poolHint, onEvidence: publishEvidence });
      const { errors, outcome } = reduce(action, observation, step);
      if (errors.some(code => code === 'credentials_missing' || code === 'unauthorized' || code === 'access_expired' || code === 'quota_unavailable')) {
        stop = 'provider_unavailable'; break;
      }
      if (errors.some(code => code === 'daily_budget' || code === 'request_budget' || code === 'quota_exhausted')) { stop = 'request_budget'; break; }
      stalling = outcome === 'new_evidence' ? 0 : stalling + 1;
      if (stalling >= 2) { stop = 'no_progress'; break; }
    }
  } else {
    const buffered = new Map<number, EvidenceItem[]>();
    ({ stop, objectives } = await adaptiveScheduler.run({ profile, budget, observations, stepLimit }, async (action, step, toolBudget) => {
      emit?.({ type: 'tool_started', id, step, ...action });
      const items: EvidenceItem[] = [];
      buffered.set(step, items);
      return runTool(action.tool, { mint, budget: toolBudget, cg, rpc, observations: { ...observations }, poolHint: options.poolHint,
        evidence: evidenceFactory(`${id}:tool-${toolRegistry[action.tool].rank}`), onEvidence: item => items.push(item) });
    }, (action, observation, step) => {
      for (const item of buffered.get(step) ?? []) publishEvidence(item);
      buffered.delete(step);
      reduce(action, observation, step);
    }));
  }
  // A single optional query after the core investigation, within the same attempt and time ceilings.
  const topHolders = options.topHolders && stop === 'converged' && observations.token_metadata?.token &&
    !budget.expired && budget.remaining('coingecko') > 0 && budget.deadline - budget.now() >= 7000
    ? await cg.call('topHolders', mint, { holders: holderLimit, include_pnl_details: false }, budget) : undefined;
  return assembleReport({ id, mint, budget, observations, makeEvidence: evidence, trace, stop, topHolders, profile: profile.id, objectives });
}
