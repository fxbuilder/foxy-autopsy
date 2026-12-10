// Synthetic, schema-shaped CoinGecko and Solana responses. Identities, amounts and dates are invented.
import { systemProgram } from '../../src/shared/solana.ts';
import type { Fetch } from '../../src/providers/transport.ts';

export const _synthetic = true;
export const mint = '1'.repeat(31) + 'Z';
export const pool = '1'.repeat(31) + 'B';
export const creator = '1'.repeat(31) + 'C';
export const quote = '1'.repeat(31) + 'D';
export const wallets = [...'EFGHJKLMNPQ'].map(suffix => '1'.repeat(31) + suffix);
export const signatures = [...'NPQRSTUVWXYZ'].map(suffix => '1'.repeat(63) + suffix);
export const key = 'synthetic-test-key';
export const creation = '2026-05-12T00:00:00.000Z';
export const observedAt = '2026-05-12T00:02:00.000Z';
export const now = () => Date.parse('2026-05-15T00:00:00.000Z');
export const window = { from: creation, to: '2026-05-13T00:00:00.000Z' };

const item = <T>(attributes: T) => ({ attributes });
export const single = <T>(attributes: T) => ({ data: item(attributes) });
export const page = <T>(data: T[], next_cursor: string | null = null) => ({ data, meta: { next_cursor } });

export const poolResult = { data: [{ attributes: { address: pool, pool_created_at: creation,
  volume_usd: { h24: '0.0' }, transactions: { h24: { buys: 0, sells: 0 } }, reserve_in_usd: '48900000',
  price_change_percentage: { h24: '-100' } }, relationships: {
  base_token: { data: { id: 'solana_' + mint } }, quote_token: { data: { id: 'solana_' + quote } }, dex: { data: { id: 'pumpswap' } },
} }] };

export function transfer(index: number, tx = signatures[index], id = 'deposit-' + index) {
  return { id, attributes: { tx_hash: tx, block_timestamp: observedAt, token_address: systemProgram,
    amount_raw: '100', direction: 'in', from_address: wallets[index], to_address: creator } };
}

export function trade(id: string, kind: 'buy' | 'sell', amount: string, wallet = creator, hash = signatures[0]) {
  return { id, attributes: { tx_hash: hash, block_timestamp: observedAt, pool_address: pool, tx_from_address: wallet,
    kind, from_token_address: kind === 'buy' ? quote : mint, to_token_address: kind === 'buy' ? mint : quote,
    from_token_amount: '1', to_token_amount: '2', volume_in_usd: amount, is_anomalous: false } };
}

export function rpcResult(tx: string, senders: string[], shared: boolean, destination = creator) {
  const signers = shared ? [creator, ...senders] : senders;
  return { jsonrpc: '2.0', id: 1, result: { slot: 123, blockTime: Date.parse(observedAt) / 1000,
    meta: { err: null, innerInstructions: [] }, transaction: { signatures: [tx, ...signatures.slice(8, 7 + signers.length)],
      message: { accountKeys: signers.map(pubkey => ({ pubkey, signer: true })),
        instructions: senders.map(source => ({ program: 'system', programId: systemProgram,
          parsed: { type: 'transfer', info: { source, destination, lamports: 100 } } })) } } } };
}

export type Options = { creator?: boolean; freeze?: 'yes' | 'no'; pnl?: string | null; deposits?: 'none' | 'single' | 'multi';
  override?: (url: URL, init: RequestInit | undefined) => Response | Promise<Response> | undefined };
export function synthetic(options: Options = {}) {
  const calls: string[] = [];
  const kind = options.deposits ?? 'multi';
  const deposits = kind === 'none' ? [] : kind === 'single'
    ? [...wallets.slice(0, 10).map((_, index) => transfer(index)), transfer(0, signatures[10], 'extra-one'), transfer(0, signatures[11], 'extra-two')]
    : [transfer(0), transfer(1, signatures[0]), transfer(2, signatures[0]), transfer(0, signatures[1], 'repeat')];
  const fetch: Fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push(url.pathname);
    const custom = options.override?.(url, init);
    if (custom) return custom;
    if (url.hostname === 'api.mainnet-beta.solana.com') {
      const tx = JSON.parse(String(init?.body)).params[0];
      const senders = deposits.filter(row => row.attributes.tx_hash === tx).map(row => row.attributes.from_address);
      return Response.json(rpcResult(tx, senders, kind === 'multi'));
    }
    if (url.pathname.endsWith('/ping')) return Response.json({ gecko_says: 'synthetic' });
    if (url.pathname.endsWith('/info')) return Response.json(single({ address: mint, symbol: 'SYNTH',
      developer_address: options.creator === false ? null : creator, freeze_authority: options.freeze ?? 'no', developer_holding_percentage: '0.0' }));
    if (url.pathname.endsWith('/pools')) return Response.json(poolResult);
    if (url.pathname.endsWith('/pnl')) return Response.json(single({ wallet_address: creator, total_realized_pnl_usd: '50000000',
      token_stats: options.pnl === null ? [] : [{ address: mint, network: 'solana', realized_pnl_usd: options.pnl ?? '0.00861334444461384' }] }));
    if (url.pathname.endsWith('/transfers')) return Response.json(page(deposits));
    if (url.pathname.endsWith('/top_traders')) return Response.json(single({ traders: [
      { address: wallets[0], realized_pnl_usd: '2.00000000000000001' }, { address: wallets[1], realized_pnl_usd: '-2' },
      { address: wallets[8], realized_pnl_usd: '10' },
    ] }));
    if (url.pathname.endsWith('/trades/range')) return Response.json(page([trade('buy', 'buy', '0.1'), trade('sell', 'sell', '0.3', creator, signatures[1])]));
    if (url.pathname.endsWith('/liquidity_events')) return Response.json(page([]));
    return Response.json({}, { status: 404 });
  };
  return { fetch, calls };
}
