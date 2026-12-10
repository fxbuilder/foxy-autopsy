import assert from 'node:assert/strict';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import { Budget, DailyBudget, Transport, limits } from '../src/providers/transport.ts';
import type { Fetch } from '../src/providers/transport.ts';
import { SolanaRpc } from '../src/providers/solana-rpc.ts';
import { CoinGecko } from '../src/providers/coingecko.ts';
import { RpcAdmission } from '../src/providers/rpc-admission.ts';
import { key, mint, now, rpcResult, signatures, single, wallets } from './fixtures/synthetic.ts';

function mocked(fetch: Fetch, options: Partial<Transport['options']> = {}) {
  const transport = new Transport({ fetch, secret: key, daily: new DailyBudget(20, now), now, ...options });
  return { transport, rpc: new SolanaRpc(transport, 0), cg: new CoinGecko(transport, { live: 60_000, metadata: 600_000 }) };
}
const tx = signatures[0];
const reply = (signature = tx) => Response.json(rpcResult(signature, [wallets[0]], false));

test('identical RPC calls share one attempt even when the first subscriber cancels', async t => {
  const started = Promise.withResolvers<AbortSignal>();
  const completion = Promise.withResolvers<Response>();
  let calls = 0;
  const { rpc, transport } = mocked(async (_, init) => { calls++; started.resolve(init!.signal!); return completion.promise; });
  t.after(() => transport.close());
  const controller = new AbortController();
  const first = new Budget(now, limits, controller.signal);
  const follower = new Budget(now);
  const leaving = rpc.getTransaction(tx, first);
  const remaining = rpc.getTransaction(tx, follower);
  const wireSignal = await started.promise;
  controller.abort();
  assert.equal((await leaving).source.error?.code, 'timeout');
  assert.equal(wireSignal.aborted, false);
  completion.resolve(reply());
  assert.equal((await remaining).source.coalesced, true);
  assert.equal(calls, 1);
  assert.equal(first.count.solana_rpc, 1);
  assert.equal(follower.count.solana_rpc, 0);
});

test('final RPC subscriber cancellation aborts the in-flight fetch and drops queued attempts', async t => {
  const started = Promise.withResolvers<AbortSignal>();
  const { rpc, transport } = mocked(async (_, init) => {
    const signal = init!.signal!;
    started.resolve(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true }));
  }, { rpcIntervalMs: 100 });
  t.after(() => transport.close());
  const control = new AbortController();
  const budget = new Budget(now, limits, control.signal);
  const first = rpc.getTransaction(tx, budget);
  const second = rpc.getTransaction(signatures[1], budget);
  const wireSignal = await started.promise;
  control.abort();
  assert.equal((await first).source.error?.code, 'timeout');
  assert.equal((await second).source.error?.code, 'timeout');
  assert.equal(budget.count.solana_rpc, 1);
  assert(wireSignal.aborted);
});

test('RPC admission paces synchronous starts and drops cancelled waiters on a controlled clock', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
  const queue = new RpcAdmission(5, Date.now);
  t.after(() => queue.close());
  const completions = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const starts: number[] = [];
  const enqueue = (index: number, signal = new AbortController().signal) => queue.dispatch(signal, async () => {
    starts.push(Date.now());
    if (index === 0) t.mock.timers.setTime(20);
    return completions[index].promise;
  });
  const first = enqueue(0);
  const second = enqueue(1);
  const cancel = new AbortController();
  const cancelled = queue.dispatch(cancel.signal, async () => { assert.fail('Cancelled admission started'); });
  const third = enqueue(2);
  cancel.abort();
  assert.equal(await cancelled, undefined);
  t.mock.timers.tick(4);
  assert.deepEqual(starts, [0]);
  t.mock.timers.tick(1);
  assert.deepEqual(starts, [0, 25]);
  t.mock.timers.tick(5);
  assert.deepEqual(starts, [0, 25]);
  completions[0].resolve();
  await first;
  await Promise.resolve();
  assert.deepEqual(starts, [0, 25, 30]);
  completions[1].resolve();
  completions[2].resolve();
  await Promise.all([second, third]);
});

test('RPC transport dispatches at least 5 ms apart on real timers and holds at most two active attempts', { timeout: 3000 }, async t => {
  let active = 0;
  let peak = 0;
  let pair = Promise.withResolvers<void>();
  const starts: number[] = [];
  const { rpc, transport } = mocked(async (_, init) => {
    starts.push(performance.now());
    const current = pair;
    peak = Math.max(peak, ++active);
    if (active === 2) {
      current.resolve();
      pair = Promise.withResolvers<void>();
    }
    await current.promise;
    active--;
    return reply(JSON.parse(String(init?.body)).params[0]);
  }, { rpcIntervalMs: 5 });
  t.after(() => transport.close());
  const out = await Promise.all(signatures.slice(0, 6).map(signature => rpc.getTransaction(signature, new Budget(now))));
  assert.equal(peak, 2);
  assert.equal(starts.length, 6);
  const gaps = starts.slice(1).map((time, index) => time - starts[index]);
  assert(gaps.every(gap => gap >= 5), `Fetch start gaps in ms ${gaps.join(', ')}`);
  t.diagnostic(`Minimum mocked RPC fetch-start gap: ${Math.min(...gaps).toFixed(3)} ms`);
  assert(out.every(value => value.value?.success));
});

test('a long Retry-After pauses the configured gateway without spending queued or alternate requests', async t => {
  let calls = 0;
  const { rpc, transport } = mocked(async () => { calls++; return Response.json({}, { status: 429, headers: { 'Retry-After': '90' } }); });
  t.after(() => transport.close());
  const budget = new Budget(now);
  const first = await rpc.getTransaction(tx, budget);
  const next = await rpc.getTransaction(signatures[1], budget);
  assert.equal(first.source.error?.http, 429);
  assert.equal(Date.parse(first.source.error!.retryAt!) - now(), 90_000);
  assert.equal(next.source.error?.code, 'rate_limited');
  assert.equal(next.source.error?.http, undefined);
  assert.equal(budget.count.solana_rpc, 1);
  assert.equal(calls, 1);
});

test('campaign attempts are capped across UTC rollover and protect the configured endpoint budget', async t => {
  let time = now();
  const clock = () => time;
  const rpcDaily = new DailyBudget(1, clock, false);
  const { rpc, transport } = mocked(async () => reply(), { now: clock, rpcDaily });
  t.after(() => transport.close());
  assert((await rpc.getTransaction(tx, new Budget(clock))).value?.success);
  time += 86_400_000;
  const later = new Budget(clock);
  assert.equal((await rpc.getTransaction(tx, later)).source.error?.code, 'daily_budget');
  assert.equal(rpcDaily.used, 1);
  assert.equal(later.count.solana_rpc, 0);
});

test('grant expiry bypasses warm cache and purge prevents an in-flight response from recreating a cache entry', async t => {
  let time = now();
  const clock = () => time;
  let calls = 0;
  const pending = Promise.withResolvers<Response>();
  const { cg, transport } = mocked(async () => ++calls === 1 ? pending.promise : Response.json(single({ address: mint })),
    { now: clock, accessExpiresAt: time + 5_000 });
  t.after(() => transport.close());
  const first = cg.call('tokenInfo', mint, {}, new Budget(clock));
  transport.purgeAll();
  pending.resolve(Response.json(single({ address: mint })));
  assert((await first).value);
  assert.equal((await cg.call('tokenInfo', mint, {}, new Budget(clock))).source.cached, false);
  assert.equal((await cg.call('tokenInfo', mint, {}, new Budget(clock))).source.cached, true);
  time += 5_000;
  const after = new Budget(clock);
  assert.equal((await cg.call('tokenInfo', mint, {}, after)).source.error?.code, 'access_expired');
  assert.equal(after.count.coingecko, 0);
  assert.equal(calls, 2);
});

test('the Helius credential is attached only to the fixed server RPC endpoint and excluded from provenance', async t => {
  const rpcKey = 'synthetic-rpc-credential';
  const { transport } = mocked(async (url, init) => {
    assert.equal(new URL(String(url)).origin, 'https://mainnet.helius-rpc.com');
    assert(new URL(String(url)).searchParams.get('api-key') === rpcKey);
    assert.equal(new Headers(init?.headers).has('x-cg-pro-api-key'), false);
    return reply();
  });
  t.after(() => transport.close());
  const rpc = new SolanaRpc(transport, 0, 'helius', rpcKey);
  const result = await rpc.getTransaction(tx, new Budget(now));
  assert.equal(result.source.origin, 'https://mainnet.helius-rpc.com');
  assert(!JSON.stringify(result).includes(rpcKey));
  assert.throws(() => new SolanaRpc(transport, 0, 'helius'));
});
