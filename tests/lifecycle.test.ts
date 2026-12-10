import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { investigate } from '../src/engine/investigate.ts';
import { buildLifecycle, parseLifecycleOptions } from '../src/engine/lifecycle.ts';
import { toolRegistry, profiles, validateProfile, dependencyLayers } from '../src/engine/scheduler.ts';
import { CoinGecko } from '../src/providers/coingecko.ts';
import { Budget, DailyBudget, Transport, limits } from '../src/providers/transport.ts';
import { createAdmission } from '../src/server/admission.ts';
import { investigationHandler } from '../src/server/handler.ts';
import { lifecycleHandler } from '../src/server/lifecycle-handler.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import type { Report } from '../src/shared/contract.ts';
import { creator, key, mint, now, page, pool, quote, signatures, synthetic } from './fixtures/synthetic.ts';

const day = 86_400;
const at = (iso: string) => Date.parse(iso) / 1000;
const d12 = at('2026-05-12T00:00:00Z');
const row = (ts: number, o: string, h: string, l: string, c: string, v: string) => `[${ts},${o},${h},${l},${c},${v}]`;
const body = (rows: string[], meta = `{"base":{"address":"${mint}","symbol":"SYNTH"},"quote":{"address":"${quote}","symbol":"QUOTE"}}`) =>
  `{"data":{"id":"x","type":"ohlcv","attributes":{"ohlcv_list":[${rows.join(',')}]}},"meta":${meta}}`;

async function standardReport(): Promise<Report> {
  const deps = services({ key, fetch: synthetic().fetch, now, cache: false });
  try { return await investigate({ id: 'lc', mint, ...deps, budget: new Budget(deps.now) }); } finally { deps.transport.close(); }
}
function lifecycleDeps(fetch: typeof globalThis.fetch) {
  const transport = new Transport({ fetch, secret: key, daily: new DailyBudget(20, now), now });
  return { transport, cg: new CoinGecko(transport, { live: 0, metadata: 0 }) };
}
const options = { timeframe: 'day', aggregate: 1, limit: 10, currency: 'usd' } as const;
const text = (payload: string, status = 200) => async () => new Response(payload, { status, headers: { 'content-type': 'application/json' } });

test('OHLCV keeps exact decimals, marks missing and outside rows, and links markers to report evidence', async t => {
  const report = await standardReport();
  const urls: URL[] = [];
  const { transport, cg } = lifecycleDeps(async input => {
    urls.push(new URL(String(input)));
    return text(body([row(d12 + 2 * day, '1e-8', '0.000000012345678901234567', '0.9e-8', '1.1e-8', 'null'),
      row(d12, '0.00000001', '0.00000002', '0.00000001', '0.00000002', '1500'), row(d12 - 2 * day, '1', '1', '1', '1', '1')]))();
  });
  t.after(() => transport.close());
  const budget = new Budget(now);
  const result = await buildLifecycle({ cg }, report, options, budget);
  assert.equal(result.state, 'partial');
  assert.equal(result.candles.length, 2);
  assert.equal(result.candles[1].high, '0.000000012345678901234567');
  assert.equal(result.candles[1].open, '0.00000001');
  assert.deepEqual(result.candles[1].flags, ['missing_value']);
  assert.equal(result.candles[1].volume, null);
  assert.equal(result.coverage?.expectedIntervals, 3);
  assert.equal(result.coverage?.missingIntervals, 1);
  assert.equal(result.coverage?.missingRanges[0].from, '2026-05-13T00:00:00.000Z');
  assert.equal(result.coverage?.rowsOutsideWindow, 1);
  assert.deepEqual(result.price?.denomination, { kind: 'usd' });
  assert.equal(result.pair?.quote?.address, quote);
  assert.equal(result.window?.to, '2026-05-15T00:00:00.000Z');
  assert.equal(budget.count.coingecko, 1);
  const query = urls[0].searchParams;
  assert.equal(urls[0].pathname, `/api/v3/onchain/networks/solana/pools/${pool}/ohlcv/day`);
  assert.equal(query.get('token'), 'base');
  assert.equal(query.get('include_empty_intervals'), 'false');
  assert.equal(query.get('limit'), '10');
  const ids = new Set(report.evidence.map(item => item.id));
  const created = result.markers.find(marker => marker.kind === 'indexed_pool_created')!;
  assert.equal(created.placement, 'in_candle');
  assert.equal(created.candleStart, '2026-05-12T00:00:00.000Z');
  assert(result.markers.every(marker => marker.evidenceIds.every(id => ids.has(id))));
  assert(result.limitations.some(note => /do not establish that an event moved the price/.test(note)));
});

test('a complete series is completed and a different base token or unaligned timestamp withholds the series', async () => {
  const report = await standardReport();
  const run = async (payload: string, status = 200) => {
    const { transport, cg } = lifecycleDeps(text(payload, status));
    try { return await buildLifecycle({ cg }, report, options, new Budget(now)); } finally { transport.close(); }
  };
  const full = await run(body([row(d12, '1', '2', '1', '2', '3'), row(d12 + day, '2', '3', '2', '3', '3'), row(d12 + 2 * day, '3', '4', '3', '4', '3')]));
  assert.equal(full.state, 'completed');
  assert.equal(full.coverage?.missingIntervals, 0);
  const other = await run(body([row(d12, '1', '1', '1', '1', '1')], `{"base":{"address":"${creator}"},"quote":null}`));
  assert.equal(other.state, 'unavailable');
  assert.equal(other.candles.length, 0);
  const wrongQuote = await run(body([row(d12, '1', '1', '1', '1', '1')], `{"base":{"address":"${mint}"},"quote":{"address":"${creator}"}}`));
  assert.equal(wrongQuote.state, 'unavailable');
  assert.equal(wrongQuote.incidentMetrics, undefined);
  assert.equal((await run(body([row(d12 + 5, '1', '1', '1', '1', '1')]))).state, 'unavailable');
  assert.equal((await run(body([row(d12, '1', '1', '1', '1', '1'), row(d12, '1', '1', '1', '1', '1')]))).state, 'unavailable');
  const inconsistent = await run(body([row(d12, '5', '4', '1', '2', '3')]));
  assert.deepEqual(inconsistent.candles[0].flags, ['inconsistent_ohlc']);
  assert.equal(inconsistent.candles[0].high, null);
  assert.equal((await run('{}', 500)).state, 'unavailable');
});

test('lifecycle makes no request without a verified pool, and cancellation stops the call', async t => {
  const report = await standardReport();
  let calls = 0;
  const { transport, cg } = lifecycleDeps(async () => { calls++; return Response.json({}); });
  t.after(() => transport.close());
  assert.equal((await buildLifecycle({ cg }, { ...report, pool: null }, options, new Budget(now))).state, 'unavailable');
  assert.equal(calls, 0);
  const control = new AbortController();
  control.abort();
  const cancelled = await buildLifecycle({ cg }, report, options, new Budget(now, limits, control.signal));
  assert.equal(cancelled.state, 'unavailable');
  assert.equal(calls, 0);
});

test('incident metrics use chronological candle bounds and preserve capital and liquidity markers across a gap', async t => {
  const removalAt = '2026-05-12T01:00:00.000Z';
  const mock = synthetic({ override: url => url.pathname.endsWith('/liquidity_events') ? Response.json(page([{ id: 'synthetic-gap-removal',
    type: 'liquidity_event', attributes: { kind: 'remove', tx_hash: signatures[0], block_timestamp: removalAt, base_token_address: mint },
  }])) : undefined });
  const deps = services({ ...mock, key, now, cache: false });
  t.after(() => deps.transport.close());
  const report = await investigate({ id: 'incident', mint, ...deps, budget: new Budget(now) });
  let requests = 0;
  const { transport, cg } = lifecycleDeps(async () => {
    requests++;
    return text(body([row(d12 + 7200, '6', '15.000000000000000001', '5', '7', '1'),
      row(d12, '10', '12', '9', '11', '1')]))();
  });
  t.after(() => transport.close());
  const result = await buildLifecycle({ cg }, report, { timeframe: 'hour', aggregate: 1, limit: 80, currency: 'quote' }, new Budget(now));
  assert.equal(requests, 1);
  assert.equal(result.state, 'partial');
  assert.equal(result.incidentMetrics?.sample, 'partial');
  assert.equal(result.incidentMetrics?.returnPercent, '-30');
  assert.equal(result.incidentMetrics?.high?.price, '15.000000000000000001');
  assert.equal(result.incidentMetrics?.low?.price, '5');
  assert.deepEqual(result.incidentMetrics?.drawdown, { percent: '-58.333333333333',
    peak: { at: '2026-05-12T00:00:00.000Z', price: '12' }, trough: { at: '2026-05-12T02:00:00.000Z', price: '5' } });
  assert.equal(result.coverage?.missingRanges[0].from, removalAt);
  const capitalMarker = result.markers.find(marker => marker.reference?.kind === 'capital_transaction');
  const liquidityMarker = result.markers.find(marker => marker.reference?.kind === 'liquidity_event');
  assert.equal(capitalMarker?.placement, 'in_candle');
  assert.equal(liquidityMarker?.placement, 'no_candle_returned');
  assert.equal(liquidityMarker?.reference?.id, 'synthetic-gap-removal');
  assert.deepEqual(liquidityMarker?.evidenceIds, [report.liquidity!.events[0].evidenceIds[0]]);
  assert(result.markers.every((marker, index) => !index || result.markers[index - 1].at <= marker.at));
  assert.deepEqual(result.price?.denomination, { kind: 'quote_token', address: quote, symbol: 'QUOTE' });
});

test('lifecycle options and OHLCV requests are bounded and validated', () => {
  assert.equal(parseLifecycleOptions({})?.limit, 168);
  assert.equal(parseLifecycleOptions({ timeframe: 'day', aggregate: 5 }), undefined);
  assert.equal(parseLifecycleOptions({ limit: 501 }), undefined);
  assert.equal(parseLifecycleOptions({ limit: 0 }), undefined);
  const { cg, transport } = lifecycleDeps(async () => Response.json({}));
  try {
    assert.throws(() => cg.ohlcv('not-a-pool', { timeframe: 'day', aggregate: 1, limit: 10, beforeSeconds: 1, currency: 'usd' }, new Budget(now)));
    assert.throws(() => cg.ohlcv(pool, { timeframe: 'hour', aggregate: 1, limit: 501, beforeSeconds: 1, currency: 'usd' }, new Budget(now)));
  } finally { transport.close(); }
});

test('lifecycle requires a delivered report from the same verified client and reuses only its pool', async t => {
  let time = now();
  const clock = () => time;
  const mock = synthetic({ override: url => url.pathname.includes('/ohlcv/') ?
    new Response(body([row(d12, '0.000000012345678901234567', '1', '0.000000001', '0.1', '1')])) : undefined });
  const deps = services({ ...mock, key, now: clock, cache: false });
  t.after(() => deps.transport.close());
  const service = createInvestigationService(deps);
  const secret = 'offline-verified-client-test-key';
  const admit = createAdmission({ now: clock, mode: 'public-single', publicOrigin: 'https://localhost', ingressKey: secret });
  const investigation = investigationHandler(service, clock, admit);
  const lifecycle = lifecycleHandler(service, clock, admit);
  const request = (payload: unknown, who = 'a') => {
    const client = who.repeat(64);
    const expires = Math.floor(time / 1000) + 30;
    const signature = createHmac('sha256', secret).update('foxy:investigation:v1:' + expires + ':' + client).digest('hex');
    return new Request('https://localhost/api/lifecycle', { method: 'POST', headers: { 'Content-Type': 'application/json',
      'X-Foxy-Client-Proof': ['v1', expires, client, signature].join('.') }, body: JSON.stringify(payload) });
  };
  assert.equal((await (await lifecycle(request({ mint }))).json()).state, 'restart_required');
  assert.equal((await (await lifecycle(request({ mint, reportId: randomUUID() }))).json()).state, 'restart_required');
  assert.equal(mock.calls.length, 0);
  const report = await (await investigation(request({ mint }))).json() as Report;
  const before = mock.calls.length;
  assert.equal((await (await lifecycle(request({ mint, reportId: report.id }, 'b'))).json()).state, 'restart_required');
  assert.equal((await (await lifecycle(request({ mint: '1'.repeat(31) + 'Y', reportId: report.id }))).json()).state, 'restart_required');
  assert.equal(mock.calls.length, before);
  const series = await (await lifecycle(request({ mint, reportId: report.id, ...options, currency: 'quote' }))).json();
  assert.equal(series.pool.address, pool);
  assert.equal(series.reportId, report.id);
  assert.equal(series.candles[0].open, '0.000000012345678901234567');
  assert.equal(series.price.denomination.kind, 'quote_token');
  assert(series.markers.length > 0);
  assert.equal(series.meta.coingeckoRequests, 1);
  assert.deepEqual(mock.calls.slice(before), ['/api/v3/onchain/networks/solana/pools/' + pool + '/ohlcv/day']);
  time += 5 * 60_000;
  assert.equal((await (await lifecycle(request({ mint, reportId: report.id }))).json()).state, 'restart_required');
  assert.equal(mock.calls.length, before + 1);
});

test('lifecycle cancellation and grant expiry abort candle work and preserve its charge', async t => {
  for (const condition of ['client', 'grant'] as const) await t.test(condition, async t => {
    let time = now();
    const clock = () => time;
    const accessExpiresAt = time + 100;
    const started = Promise.withResolvers<AbortSignal>();
    const mock = synthetic({ override: (url, init) => {
      if (!url.pathname.includes('/ohlcv/')) return;
      const signal = init!.signal!;
      started.resolve(signal);
      return delay(3000, new Response('{}'), { signal });
    } });
    const deps = services({ ...mock, key, now: clock, accessExpiresAt, cache: false });
    t.after(() => deps.transport.close());
    const service = createInvestigationService(deps);
    const run = service.start(mint);
    const report = await run.promise;
    run.unsubscribe();
    service.rememberLifecycle('client', report);
    const controller = new AbortController();
    const result = service.lifecycle('client', mint, report.id, options, controller.signal);
    const upstream = await started.promise;
    if (condition === 'client') controller.abort();
    else time = accessExpiresAt;
    const series = await result;
    assert.equal(upstream.aborted, true);
    assert.equal(series.state, 'unavailable');
    assert.equal(series.reason, condition === 'client' ? 'cancelled' : 'grant_expired');
    assert.equal(series.meta.coingeckoRequests, 1);
    assert.deepEqual(series.markers, []);
    assert.deepEqual(series.candles, []);
    assert.equal(series.pool, null);
  });
});

test('D3 registry: profiles validate, default is unchanged, and dependency layers are deterministic', () => {
  for (const profile of Object.values(profiles)) assert.deepEqual(validateProfile(profile), []);
  assert.deepEqual(profiles.standard.tools, ['token_metadata', 'indexed_pools', 'creator_pnl', 'launch_tape', 'creator_deposits', 'ranked_traders', 'transaction_verification', 'liquidity_events']);
  assert.equal(profiles.standard.stepLimit, limits.steps);
  assert.deepEqual(profiles.standard.caps, { coingecko: limits.coingecko, solana_rpc: limits.solana_rpc, durationMs: limits.durationMs });
  assert.deepEqual(dependencyLayers(profiles.deep)[0], ['token_metadata']);
  assert.deepEqual(dependencyLayers(profiles.deep), dependencyLayers(profiles.deep));
  assert(validateProfile({ ...profiles.quick, tools: ['launch_tape'] }).length > 0);
  assert(toolRegistry.pool_ohlcv.requires.includes('indexed_pools'));
});
