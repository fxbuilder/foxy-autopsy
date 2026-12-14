import type { EvidenceItem, Hypothesis, Pattern, Verdict } from '../shared/contract.ts';
import { exact, sum } from './evidence.ts';
import type { Observations, Verified } from './investigation-tools.ts';
import { liquidityCheck } from './verdict.ts';

export const qualifyingMultiSigner = (transaction: Verified, creator: string) =>
  transaction.rpc.signers.length >= 2 && (transaction.rpc.feePayer === creator || transaction.rpc.signers.includes(creator));

export function h3Facts(observations: Observations) {
  const creator = observations.token_metadata?.token?.developer_address;
  const verified = observations.transaction_verification?.verified ?? [];
  const senders = new Set(verified.flatMap(entry => entry.deposits.map(row => row.from_address)));
  const multiSignerCount = creator ? verified.filter(entry => qualifyingMultiSigner(entry, creator)).length : 0;
  const ranked = observations.ranked_traders;
  const linked = ranked?.traders.filter(row => senders.has(row.address));
  const resolvedSenders = senders.size > 0 || observations.creator_deposits?.evidence.factStatus === 'ABSENT' ||
    observations.transaction_verification?.evidence.scopeComplete;
  const realized = resolvedSenders && ranked?.evidence.scopeComplete && linked && linked.every(row => row.realized_pnl_usd != null)
    ? sum(linked.map(row => row.realized_pnl_usd!)) : undefined;
  return { senders, multiSignerCount, realized, linkedCount: linked?.length ?? 0,
    linkedWithRealizedPnl: linked?.filter(row => row.realized_pnl_usd != null).length ?? 0 };
}

export function evaluate(s: Observations): Hypothesis[] {
  const result = (pattern: Pattern, result: Verdict, reason: string, ...sources: (EvidenceItem | undefined)[]): Hypothesis =>
    ({ pattern, result, reason, evidenceIds: sources.filter(item => item !== undefined).map(item => item.id) });
  const { token_metadata: meta, liquidity_events: liquidity, creator_deposits: deposits,
    transaction_verification: verification, ranked_traders: traders } = s;
  const control = s.mint_verification?.evidence;
  const rpcFreeze = control?.factStatus === 'FOUND' ? control.fields.freezeAuthorityState : undefined;
  const reconciliation = s.mint_verification?.checks.find(item => item.fields.freezeAuthorityComparison !== undefined);
  const h1 = rpcFreeze === 'none' || rpcFreeze === 'active' ? {
    ...result('H1_freeze_authority', rpcFreeze === 'none' ? 'not_observed' : 'insufficient_evidence',
      `Finalized Solana state at slot ${control!.fields.rpcSlot} shows ${rpcFreeze === 'none' ? 'no freeze authority' : 'an active freeze authority'}. Historical account freezes remain outside scope.`,
      control, reconciliation), availability: 'supported' as const,
  } : { ...result('H1_freeze_authority', meta?.token?.freeze_authority === 'no' ? 'not_observed' : 'insufficient_evidence',
    meta?.token?.freeze_authority === 'no' ? 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.'
      : 'A current flag alone cannot establish a historical account freeze or the cause of a failed sale.', meta?.evidence),
    availability: meta?.token?.freeze_authority != null ? 'supported' as const : 'unknown' as const };
  const h2 = liquidityCheck(meta?.evidence, liquidity?.evidence, liquidity?.checks);
  const withdrawal = s.withdrawal_verification?.evidence;
  if (withdrawal && h2.result === 'pattern_observed') {
    h2.evidenceIds.push(withdrawal.id);
    h2.reason = withdrawal.factStatus === 'FOUND'
      ? 'A finalized PumpSwap withdrawal matches the selected CoinGecko event, including its LP burn and both vault transfers. Creator responsibility remains unverified.'
      : 'CoinGecko reported a removal. The selected withdrawal remains unverified. ' + withdrawal.limitations[0];
  }
  const h3 = (verdict: Verdict, reason: string): Hypothesis => ({ ...result('H3_coordinated_deposits', verdict, reason,
    meta?.evidence, deposits?.evidence, verification?.evidence, traders?.evidence),
    availability: deposits?.evidence.sources.some(source => !source.error) ? 'supported' : 'unknown' });
  const complete = deposits?.evidence.scopeComplete && (!deposits.candidates.length || verification?.evidence.scopeComplete);
  const facts = h3Facts(s);
  let relationship: Hypothesis;
  if (!meta?.token?.developer_address) {
    relationship = h3('insufficient_evidence', 'CoinGecko did not resolve a creator address.');
  } else if (complete && (facts.senders.size < 3 || !facts.multiSignerCount)) {
    relationship = h3('not_observed', 'Verified transfers in the declared scope did not meet the sender and creator signer conditions.');
  } else if (facts.senders.size >= 3 && facts.multiSignerCount && facts.realized !== undefined && exact(facts.realized).gt(0)) {
    relationship = h3('pattern_observed', 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.');
  } else if (complete && facts.realized !== undefined) {
    relationship = h3('not_observed', 'Realized PnL of the linked wallets in the returned trader slice did not sum to a positive value.');
  } else {
    relationship = h3('insufficient_evidence', 'Deposit coverage, transaction proof or realized PnL is incomplete for this scope.');
  }
  return [h1, h2, relationship];
}
