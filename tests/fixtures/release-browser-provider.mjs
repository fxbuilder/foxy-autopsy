// _synthetic: deterministic provider responses for the loopback browser exercise.
import { creator, mint, page, pool, poolResult, quote, rpcResult, signatures, trade, transfer, wallets } from './synthetic.ts';

const { Response } = globalThis;

export function createReleaseBrowserFixture() {
  const hour = 3600;
  const D = 86_400;
  const start = Math.floor(Date.now() / 1000 / D) * D - D;
  const observed = new Date((start + 120) * 1000).toISOString();
  const secondRemoval = new Date((start + 90 * 60) * 1000).toISOString();
  const created = new Date(start * 1000).toISOString();
  const wrapped = 'So11111111111111111111111111111111111111112';
  const largeNative = '12500000001';
  const wrappedAmount = '2500000001';
  const deposit = (row, extra) => ({ ...row, attributes: { ...row.attributes, block_timestamp: observed, ...extra } });
  return (url, request) => {
    if (url.pathname.endsWith('/pools')) {
      const [venue] = poolResult.data;
      return Response.json({ data: [{ ...venue, attributes: { ...venue.attributes, pool_created_at: created } }] });
    }
    if (url.pathname.endsWith('/trades/range')) return Response.json(page([
      deposit(trade('mock-buy', 'buy', '0.03')), deposit(trade('mock-sell', 'sell', '0.012', creator, signatures[1])),
    ]));
    if (url.pathname.endsWith('/transfers')) return Response.json(page([
      deposit(transfer(0), { amount_raw: largeNative }),
      deposit(transfer(1, signatures[0])), deposit(transfer(2, signatures[0])), deposit(transfer(0, signatures[1], 'repeated')),
      deposit(transfer(0, signatures[0], 'wrapped'), { amount_raw: wrappedAmount, token_address: wrapped }),
    ]));
    if (request?.method === 'getTransaction') {
      const [signature] = request.params;
      const raw = rpcResult(signature, signature === signatures[0] ? wallets.slice(0, 3) : [wallets[0]], true);
      raw.result.blockTime = start + 120;
      if (signature === signatures[0]) {
        const message = raw.result.transaction.message;
        message.instructions[0].parsed.info.lamports = Number(largeNative);
        message.accountKeys.push({ pubkey: wallets[5], signer: false }, { pubkey: wallets[6], signer: false });
        message.instructions.push({ program: 'spl-associated-token-account', parsed: { type: 'create' } });
        raw.result.meta.preTokenBalances = [{ accountIndex: 4, mint: wrapped, owner: wallets[0], uiTokenAmount: { decimals: 9 } }];
        raw.result.meta.postTokenBalances = [{ accountIndex: 5, mint: wrapped, owner: creator, uiTokenAmount: { decimals: 9 } }];
        raw.result.meta.innerInstructions = [{ index: 3, instructions: [{
          programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          parsed: { type: 'transferChecked', info: { source: wallets[5], destination: wallets[6], authority: wallets[0], mint: wrapped,
            tokenAmount: { amount: wrappedAmount, decimals: 9 } } },
        }] }];
      }
      return Response.json(raw);
    }
    if (url.pathname.endsWith('/liquidity_events')) {
      if (url.searchParams.get('per_page') !== '50' || url.searchParams.get('kind') !== 'remove' || url.searchParams.has('cursor'))
        return Response.json({}, { status: 400 });
      const event = (id, at, signature, amount) => ({ id, type: 'liquidity_event', attributes: {
        kind: 'remove', tx_hash: signature, block_timestamp: at, tx_from_address: wallets[0], base_token_address: mint,
        quote_token_address: quote, base_token_amount: '1250.000000004', quote_token_amount: '0.250000001', volume_in_usd: amount,
      } });
      return Response.json(page([event('mock-removal-confirmed', observed, signatures[0], '25.0000000001'),
        event('mock-removal-unknown-volume', secondRemoval, signatures[4], null)], 'mock-next'));
    }
    if (!url.pathname.includes('/ohlcv/')) return;
    const timeframe = url.pathname.split('/').at(-1);
    const aggregate = Number(url.searchParams.get('aggregate'));
    const step = ({ minute: 60, hour, day: D })[timeframe] * aggregate;
    const before = Number(url.searchParams.get('before_timestamp'));
    const limit = Number(url.searchParams.get('limit'));
    if (!Number.isInteger(step) || !Number.isInteger(limit) || step <= 0 || limit < 1 || limit > 500) return Response.json({}, { status: 400 });
    const rows = [];
    const first = Math.max(start, Math.ceil((before - step * limit) / step) * step);
    for (let at = first; at < before; at += step) {
      if (at === start + hour || at === start + 4 * hour) continue;
      const isLaunch = at - start < 8 * hour;
      rows.push(isLaunch ? [at, 1, 2, 1, 1.25, 1500] : [at, 0.65, 0.8, 0.25, 0.5, 400]);
    }
    return Response.json({ data: { id: pool, type: 'ohlcv', attributes: { ohlcv_list: rows.toReversed() } },
      meta: { base: { address: mint, symbol: 'SYNTH' }, quote: { address: quote, symbol: 'QUOTE' } } });
  };
}
