import { pumpSwap } from '../providers/pumpswap.ts';
import type { RpcTransaction } from '../providers/solana-rpc.ts';
import type { Fields } from '../shared/contract.ts';
import type { LiquidityEvent, LiquidityIntelligence } from '../shared/forensics.ts';
import type { Observations } from './investigation-tools.ts';
import { exact } from './evidence.ts';

// readLiquidity orders by timestamp then event ID, after de-duplicating exact copies.
// Never assign one transaction to multiple feed events or silently try a second candidate.
export function withdrawalCandidate(state: Observations) {
  return selectWithdrawal(state.liquidity_events?.liquidity, state.indexed_pools?.evidence.entity.mint, state.indexed_pools?.quoteMint);
}

export function selectWithdrawal(feed?: Pick<LiquidityIntelligence, 'dex' | 'coverage' | 'events' | 'pool'>,
  base?: string, quote?: string) {
  if (feed?.dex !== 'pumpswap' || !quote || feed.coverage.issues.some(issue =>
    issue === 'conflicting_event_ids' || issue === 'malformed_rows' || issue === 'filtered_rows')) return;
  const groups = Map.groupBy(feed.events, event => event.signature);
  return feed.events.find(event => groups.get(event.signature)?.length === 1 &&
    event.kind === 'remove' && event.pool === feed.pool && event.reportedSender && event.blockNumber !== null &&
    event.baseMint === base && event.quoteMint === quote &&
    event.baseAmount && event.quoteAmount && exact(event.baseAmount).gt(0) && exact(event.quoteAmount).gt(0));
}

export function reconcileWithdrawal(event: LiquidityEvent, tx?: RpcTransaction | null): { fields?: Fields; reason?: string } {
  if (!tx) return { reason: 'Finalized transaction unavailable.' };
  if (!tx.success) return { reason: 'Transaction execution failed.' };
  if (!tx.pumpSwap) return { reason: 'No direct PumpSwap instruction.' };
  if ('reason' in tx.pumpSwap) return { reason: tx.pumpSwap.reason };
  const p = tx.pumpSwap.proof;
  const reversed = p.base.mint === event.quoteMint && p.quote.mint === event.baseMint;
  const direct = p.base.mint === event.baseMint && p.quote.mint === event.quoteMint;
  if (tx.blockTime === null || Date.parse(event.at) !== tx.blockTime * 1000 || event.blockNumber !== tx.slot ||
      event.kind !== 'remove' || p.pool !== event.pool || p.user !== event.reportedSender || !tx.signers.includes(p.user) ||
      direct === reversed) {
    return { reason: 'Provider and RPC disagree on the operation, pool, mints, signer, slot or time.' };
  }
  const legs = reversed ? { base: p.quote, quote: p.base } : p;
  if (!event.baseAmount || !event.quoteAmount ||
      !exact(event.baseAmount).times(10n ** BigInt(legs.base.decimals)).eq(legs.base.amount) ||
      !exact(event.quoteAmount).times(10n ** BigInt(legs.quote.decimals)).eq(legs.quote.amount)) {
    return { reason: 'Provider amounts do not match the exact raw vault withdrawals.' };
  }
  const extended = reversed || p.base.lifecycle || p.quote.lifecycle;
  const leg = (side: 'base' | 'quote') => {
    const value = legs[side];
    const path = value.lifecycle;
    const closed = path?.closeIndex !== undefined;
    return { [side + 'Mint']: value.mint, [side + 'TokenProgram']: value.program, [side + 'Vault']: value.vault,
      ...(extended ? {
        [side + 'RecipientTransfer']: 'verified',
        [side + 'RecipientLifecycle']: path?.created ? closed ? 'created_then_closed' : 'created_open' :
          closed ? 'existing_then_closed' : 'persistent',
        [side + 'SetupInstruction']: path?.setupIndex ?? null,
        [side + 'CloseInstruction']: path?.closeIndex ?? null,
        [side + 'CloseAuthority']: closed ? p.user : null, [side + 'CloseDestination']: closed ? p.user : null,
      } : {}),
      [side + 'RecipientAccount']: value.destination, [side + 'Decimals']: value.decimals, [side + 'Instruction']: value.instruction,
      [side + 'BeforeRaw']: value.before, [side + 'AfterRaw']: value.after, [side + 'WithdrawnRaw']: value.amount,
      [side + 'VaultFraction']: value.amount + ' / ' + value.before };
  };
  return { fields: { operation: 'pumpswap_withdraw', programId: pumpSwap, outerInstruction: p.outer, userSigner: p.user,
    ...(extended ? { proofMethod: '1.6.0', providerMintOrder: reversed ? 'reversed' : 'direct',
      nativeSolReceipt: 'UNKNOWN', recipientNetProceeds: 'UNKNOWN' } : {}),
    feePayerAddress: tx.feePayer, signerAddresses: tx.signers, lpMint: p.lpMint, lpAccount: p.lpAccount,
    lpBurnedRaw: p.lpRaw, lpDecimals: p.lpDecimals, lpBeforeRaw: p.lpBefore, lpAfterRaw: p.lpAfter,
    burnInstruction: p.burnInstruction, ...leg('base'), ...leg('quote') } };
}
