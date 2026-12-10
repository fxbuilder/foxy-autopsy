import type { Decoded } from '../providers/coingecko-schemas.ts';
import type { RpcTransaction, RpcTransfer } from '../providers/solana-rpc.ts';
import type { Fields, Window } from '../shared/contract.ts';
import { exact, sum } from './evidence.ts';

export type Trade = Decoded<'tradeRange'>['rows'][number];
export type Transfer = Decoded<'transfers'>['rows'][number];
export type Trader = Decoded<'topTraders'>[number];
export type Pool = Decoded<'tokenPools'>[number];
export const inWindow = (at: string, window: Window) => at >= window.from && at <= window.to;

export function uniqueRows<Row extends { id: string }>(rows: Row[]) {
  const byId = new Map<string, Row>();
  let conflict = false;
  for (const row of rows) {
    const existing = byId.get(row.id);
    if (!existing) byId.set(row.id, row);
    else if (JSON.stringify(existing) !== JSON.stringify(row)) conflict = true;
  }
  return { rows: [...byId.values()], conflict };
}

export function liveness(pool: Pool): 'active' | 'inactive' | 'unknown' {
  const volume = pool.attributes.volume_usd?.h24;
  const tx = pool.attributes.transactions?.h24;
  if ((volume != null && exact(volume).gt(0)) || (tx?.buys ?? 0) > 0 || (tx?.sells ?? 0) > 0) return 'active';
  if (volume != null && exact(volume).eq(0) && tx?.buys === 0 && tx.sells === 0) return 'inactive';
  return 'unknown';
}

export function selectPool(rows: Pool[], mint: string) {
  return rows.filter(row => row.relationships.base_token.data.id === `solana_${mint}` && row.attributes.pool_created_at)
    .sort((a, b) => a.attributes.pool_created_at!.localeCompare(b.attributes.pool_created_at!) ||
      a.attributes.address.localeCompare(b.attributes.address))[0];
}

export function summarizeTape(rows: Trade[], mint: string, pool: string, window: Window) {
  const unique = uniqueRows(rows);
  const trades = unique.rows.filter(row => row.pool_address === pool && inWindow(row.block_timestamp, window) &&
    (row.kind === 'buy' ? row.to_token_address : row.from_token_address) === mint)
    .sort((a, b) => a.block_timestamp.localeCompare(b.block_timestamp) || a.id.localeCompare(b.id));
  return { trades, conflict: unique.conflict, firstBuy: trades.find(row => row.kind === 'buy'),
    firstSell: trades.find(row => row.kind === 'sell') };
}

export function observedDrawdown(trades: Trade[]) {
  let peak: { amount: string; at: string } | undefined;
  for (const [at, group] of Map.groupBy(trades, trade => trade.block_timestamp)) {
    let nextPeak = peak;
    for (const trade of group) {
      const amount = trade.kind === 'buy' ? trade.price_to_in_usd : trade.price_from_in_usd;
      if (amount == null || !exact(amount).gt(0)) continue;
      if (peak && exact(amount).times(2).lte(peak.amount)) {
        return { priceAt: at, observedPriceUsd: amount, earlierPriceAt: peak.at, earlierObservedPriceUsd: peak.amount };
      }
      if (!nextPeak || exact(amount).gt(nextPeak.amount)) nextPeak = { amount, at };
    }
    peak = nextPeak;
  }
}

export function walletCashFlow(trades: Trade[], wallet: string): Fields {
  const selected = trades.filter(row => row.tx_from_address === wallet);
  const qualifiers = { walletObservedFillCount: selected.length, walletObservedBuyFillCount: selected.filter(row => row.kind === 'buy').length,
    walletObservedSellFillCount: selected.filter(row => row.kind === 'sell').length };
  if (!selected.length || selected.some(row => row.volume_in_usd == null || exact(row.volume_in_usd).lt(0))) return qualifiers;
  const buys = sum(selected.filter(row => row.kind === 'buy').map(row => row.volume_in_usd!));
  const sells = sum(selected.filter(row => row.kind === 'sell').map(row => row.volume_in_usd!));
  return { ...qualifiers, observedBuyNotionalUsd: buys, observedSellNotionalUsd: sells,
    observedNetTradingCashFlowUsd: exact(sells).minus(buys).toFixed() };
}

export function depositCandidates(rows: Transfer[], creator: string, window: Window) {
  const { rows: unique, conflict } = uniqueRows(rows);
  const candidates = unique.filter(row => row.direction === 'in' && row.to_address === creator &&
    row.from_address !== creator && BigInt(row.amount_raw) > 0n && row.block_timestamp >= window.from && row.block_timestamp < window.to);
  return { conflict, candidates: candidates.sort((a, b) => a.block_timestamp.localeCompare(b.block_timestamp) || a.id.localeCompare(b.id)) };
}

type TransferProof = Omit<RpcTransfer, 'instruction' | 'decimals'>;
type Payment<T> = { candidate: Transfer; instruction: T };
export function matchDepositInstructions<T extends TransferProof>(tx: Omit<RpcTransaction, 'transfers'> & { transfers: T[] },
  candidates: Transfer[], creator: string, window: Window): Payment<T>[] {
  if (!tx.success || tx.blockTime == null) return [];
  const at = new Date(tx.blockTime * 1000).toISOString();
  if (at < window.from || at >= window.to) return [];
  const available = [...tx.transfers];
  return candidates.flatMap(candidate => {
    if (!tx.signers.includes(candidate.from_address)) return [];
    const index = available.findIndex(transfer => transfer.destination === creator && transfer.source === candidate.from_address &&
      transfer.asset === candidate.token_address && transfer.amountRaw === BigInt(candidate.amount_raw).toString());
    if (index < 0) return [];
    const [instruction] = available.splice(index, 1);
    return [{ candidate, instruction }];
  });
}

export function verifyDeposits(tx: Omit<RpcTransaction, 'transfers'> & { transfers: TransferProof[] }, candidates: Transfer[],
  creator: string, window: Window) {
  return matchDepositInstructions(tx, candidates, creator, window).map(payment => payment.candidate);
}
