import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Budget, DailyBudget, Transport } from '../src/providers/transport.ts';
import type { Fetch } from '../src/providers/transport.ts';
import { CoinGecko } from '../src/providers/coingecko.ts';
import { schemas } from '../src/providers/coingecko-schemas.ts';
import { SolanaRpc } from '../src/providers/solana-rpc.ts';
import { mint, key, now, window, page, single, pool, wallets, signatures, rpcResult, creator, quote } from './fixtures/synthetic.ts';

function harness(fetch: Fetch, options: Partial<Transport['options']> = {}) {
  const transport = new Transport({ fetch, now, secret: key, daily: new DailyBudget(120, now), ...options });
  const cg = new CoinGecko(transport, { live: 60_000, metadata: 600_000 });
  return { transport, cg, rpc: new SolanaRpc(transport, 0), budget: new Budget(options.now ?? now) };
}

test('typed provider operation uses published path, from and to parameters and header only at fixed origin', async t => {
  const requests: { url: URL; init: RequestInit }[] = [];
  const harnessed = harness(async (input, init) => { requests.push({ url: new URL(String(input)), init: init! }); return Response.json(page([])); });
  t.after(() => harnessed.transport.close());
  const { cg, budget } = harnessed;
  await cg.call('tradeRange', mint, { ...window, per_page: 300, cursor: 'opaque' }, budget, 2);
  const [{ url, init }] = requests;
  assert.equal(url.origin, 'https://pro-api.coingecko.com');
  assert(url.pathname.endsWith('/tokens/' + mint + '/trades/range'));
  assert.deepEqual([...url.searchParams.keys()], ['cursor', 'from', 'per_page', 'to']);
  assert.equal(url.searchParams.get('from'), String(Date.parse(window.from) / 1000));
  assert.equal(url.searchParams.get('to'), String(Date.parse(window.to) / 1000));
  assert.equal(init.redirect, 'error');
  assert(new Headers(init.headers).get('x-cg-pro-api-key') === key);
  assert(!url.href.includes(key));
  await assert.rejects(cg.call('poolInfo', 'https://other.example', {}, budget));
  assert.equal(requests.length, 1);
});

test('future and greater-than-thirty-day ranges fail locally without spending requests', async t => {
  const h = harness(async () => { throw new Error('fetch must not run'); });
  t.after(() => h.transport.close());
  for (const scope of [{ from: '2026-05-12T00:00:00.000Z', to: '2026-05-20T00:00:00.000Z' },
    { from: '2026-03-01T00:00:00.000Z', to: window.to }, { from: window.to, to: window.from }]) {
    assert.equal((await h.cg.call('transfers', mint, scope, h.budget)).source.error?.code, 'invalid_window');
  }
  assert.equal(h.budget.count.coingecko, 0);
});

test('one rate-limit retry honors Retry-After, is counted and cannot exceed hard credit budget', async t => {
  let calls = 0;
  const pauses: number[] = [];
  const h = harness(async () => {
    calls++;
    return calls === 1 ? Response.json({}, { status: 429, headers: { 'retry-after': '1' } }) : Response.json({ gecko_says: 'ok' });
  }, { wait: async ms => { pauses.push(ms); }, random: () => 0.5 });
  t.after(() => h.transport.close());
  assert.equal((await h.cg.call('ping', undefined, {}, h.budget)).value, true);
  assert.deepEqual(pauses, [1000]);
  assert.equal(h.budget.count.coingecko, 2);
  for (let i = 2; i < 12; i++) await h.cg.call('ping', undefined, {}, h.budget);
  assert.equal((await h.cg.call('ping', undefined, {}, h.budget)).source.error?.code, 'request_budget');
  assert.equal(calls, 12);
});

test('HTTP, empty JSON, invalid numeric type and timeout yield explicit provider errors', async t => {
  let reply: () => Response = () => Response.json({}, { status: 401 });
  const h = harness(async () => reply(), { wait: async () => {} });
  t.after(() => h.transport.close());
  for (const [status, code] of [[401, 'unauthorized'], [403, 'forbidden'], [404, 'unsupported'], [429, 'rate_limited'], [500, 'http_error']] as const) {
    reply = () => Response.json({ diagnostic: key }, { status });
    const item = await h.cg.call('ping', undefined, {}, h.budget);
    assert.equal(item.source.error?.code, code);
    assert(!JSON.stringify(item).includes(key));
  }
  reply = () => new Response('');
  assert.equal((await h.cg.call('ping', undefined, {}, h.budget)).source.error?.code, 'schema_mismatch');
  reply = () => Response.json(single({ traders: [{ address: wallets[0], realized_pnl_usd: 0.3 }] }));
  assert.equal((await h.cg.call('topTraders', mint, {}, h.budget)).source.error?.code, 'schema_mismatch');
  const expired = new Budget(() => 1, { durationMs: 0, coingecko: 12, solana_rpc: 20 });
  assert.equal((await h.cg.call('ping', undefined, {}, expired)).source.error?.code, 'timeout');
});

test('cache uses original retrieval timestamp and fails closed on expiry and explicit deletion', async t => {
  let time = now();
  let fits = true;
  const h = harness(async () => fits ? Response.json(single({ address: mint })) : Response.json({}, { status: 503 }), { now: () => time });
  t.after(() => h.transport.close());
  const initial = await h.cg.call('tokenInfo', mint, {}, h.budget);
  time += 1000;
  const cached = await h.cg.call('tokenInfo', mint, {}, new Budget(() => time));
  assert.equal(cached.source.cached, true);
  assert.equal(cached.source.retrievedAt, initial.source.retrievedAt);
  assert.equal(cached.source.digest, initial.source.digest);
  time += 600_000;
  fits = false;
  assert.equal((await h.cg.call('tokenInfo', mint, {}, new Budget(() => time))).source.error?.code, 'http_error');
  fits = true;
  await h.cg.call('tokenInfo', mint, {}, new Budget(() => time));
  h.transport.purgeAll();
  assert.equal((await h.cg.call('tokenInfo', mint, {}, new Budget(() => time))).source.cached, false);
});

test('daily request cap can reset by UTC date without consuming denied requests', async t => {
  let time = now();
  const clock = () => time;
  const h = harness(async () => Response.json({ gecko_says: 'ok' }), { now: clock, daily: new DailyBudget(1, clock) });
  t.after(() => h.transport.close());
  assert.equal((await h.cg.call('ping', undefined, {}, h.budget)).value, true);
  assert.equal((await h.cg.call('ping', undefined, {}, h.budget)).source.error?.code, 'daily_budget');
  assert.equal(h.budget.count.coingecko, 1);
  time += 86_400_000;
  assert.equal((await h.cg.call('ping', undefined, {}, new Budget(clock))).value, true);
});

test('RPC uses fixed host and finalized method, validates transaction identity and does not send CoinGecko auth', async t => {
  const h = harness(async (input, init) => {
    assert.equal(new URL(String(input)).hostname, 'api.mainnet-beta.solana.com');
    assert.equal(new Headers(init?.headers).has('x-cg-pro-api-key'), false);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.method, 'getTransaction');
    assert.equal(body.params[1].commitment, 'finalized');
    return Response.json(rpcResult(signatures[0], [wallets[0]], false));
  });
  t.after(() => h.transport.close());
  assert((await h.rpc.getTransaction(signatures[0], h.budget)).value?.success);
  assert.equal((await h.rpc.getTransaction(signatures[1], h.budget)).source.error?.code, 'schema_mismatch');
  assert.throws(() => h.rpc.getTransaction('https://other.example', h.budget));
  assert.equal(h.budget.count.solana_rpc, 2);
});

test('allowlisted alternate gateway verifies SPL source owner, destination owner and asset', async t => {
  let authority = wallets[0];
  const h = harness(async (input, init) => {
    assert.equal(new URL(String(input)).hostname, 'solana-rpc.publicnode.com');
    assert.equal(new Headers(init?.headers).has('x-cg-pro-api-key'), false);
    const payload = rpcResult(signatures[0], [wallets[0]], false);
    const message = payload.result.transaction.message;
    message.accountKeys.push({ pubkey: wallets[1], signer: false }, { pubkey: wallets[2], signer: false });
    const preTokenBalances = [{ accountIndex: 1, mint: quote, owner: wallets[0] }, { accountIndex: 2, mint: quote, owner: creator }];
    Object.assign(payload.result.meta, { preTokenBalances });
    return Response.json({ ...payload, result: { ...payload.result, transaction: { ...payload.result.transaction,
      message: { ...message, instructions: [{ programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', parsed: {
        type: 'transferChecked', info: { authority, mint: quote, source: wallets[1], destination: wallets[2], tokenAmount: { amount: '100' } },
      } }] },
    } } });
  });
  t.after(() => h.transport.close());
  assert.throws(() => new SolanaRpc(h.transport, 0, 'constructor' as 'solana'));
  const rpc = new SolanaRpc(h.transport, 0, 'publicnode');
  const matched = await rpc.getTransaction(signatures[0], h.budget);
  assert.deepEqual(matched.value?.transfers, [{ source: wallets[0], destination: creator, amountRaw: '100', asset: quote,
    instruction: '0', decimals: null }]);
  assert.equal(matched.source.origin, 'https://solana-rpc.publicnode.com');
  authority = wallets[7];
  assert.deepEqual((await rpc.getTransaction(signatures[0], h.budget)).value?.transfers, []);
});

test('auxiliary Pool Info, candles and sampled trade endpoints parse their separate payload shapes', async t => {
  const h = harness(async input => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/info')) return Response.json({ data: [{ attributes: { address: mint } }] });
    if (url.pathname.endsWith('/day')) return Response.json(single({ ohlcv_list: [[0, 1, 2, 1, 2, 10]] }));
    return Response.json(page([]));
  });
  t.after(() => h.transport.close());
  assert.deepEqual((await h.cg.call('poolInfo', pool, {}, h.budget)).value, [{ address: mint }]);
  assert.equal((await h.cg.call('candles', pool, { aggregate: '1', limit: 100 }, h.budget)).value?.length, 1);
  assert.deepEqual((await h.cg.call('recentTrades', mint, { include_anomalous: true }, h.budget)).value?.rows, []);
});


test('CoinGecko trader responses preserve the collection limit', async t => {
  let count = 50;
  const h = harness(async () => Response.json(single({
    traders: Array.from({ length: count }, () => ({ address: wallets[0], realized_pnl_usd: '0.25' })),
  })));
  t.after(() => h.transport.close());
  const withinLimit = await h.cg.call('topTraders', mint, {}, h.budget);
  assert.equal(withinLimit.value?.length, 50);

  h.transport.purgeAll();
  count++;
  const overLimit = await h.cg.call('topTraders', mint, {}, h.budget);
  assert.equal(overLimit.source.error?.code, 'schema_mismatch');
  assert.equal(overLimit.value, undefined);
});

test('finalized RPC transaction responses preserve the account-key limit', async t => {
  const h = harness(async (_input, init) => {
    const requestedSignature = JSON.parse(String(init?.body)).params[0];
    const response = rpcResult(requestedSignature, [wallets[0]], false);
    const keys = response.result.transaction.message.accountKeys;
    const total = requestedSignature === signatures[0] ? 256 : 257;
    keys.push(...Array.from({ length: total - keys.length }, () => ({ pubkey: wallets[1], signer: false })));
    return Response.json(response);
  });
  t.after(() => h.transport.close());
  const withinLimit = await h.rpc.getTransaction(signatures[0], h.budget);
  assert.equal(withinLimit.value?.success, true);
  assert.equal(withinLimit.value?.transfers.length, 1);

  const overLimit = await h.rpc.getTransaction(signatures[1], h.budget);
  assert.equal(overLimit.source.error?.code, 'schema_mismatch');
  assert.equal(overLimit.value, undefined);
});


test('omitted provider metadata retains its prior missing-value representation', () => {
  assert.equal(schemas.tokenInfo.parse(single({ address: mint })).holders, null);
  assert.deepEqual(schemas.tokenInfo.parse(single({ address: mint, holders: {} })).holders, {
    count: null,
    distribution_percentage: null,
    last_updated: null,
  });
  assert.equal(schemas.liquidity.parse({ data: [], meta: {} }).cursor, undefined);
});
