import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investigate } from '../src/engine/investigate.ts';
import { buildCapitalReconstruction } from '../src/lib/capital-flow.ts';
import { resolveIncidentTarget } from '../src/lib/incident-navigation.ts';
import { createLifecycleStore, DEFAULT_LIFECYCLE_QUERY, displayedIncidentMetrics, fetchLifecycleSeries } from '../src/lib/lifecycle-client.ts';
import { buildLiquidityIntelligence } from '../src/lib/liquidity.ts';
import { SYNTHETIC_V2_DEEP_CASE } from '../src/lib/synthetic-cases.ts';
import { solscanAccountUrl, solscanTxUrl } from '../src/lib/format.ts';
import { Budget } from '../src/providers/transport.ts';
import { services } from '../src/server/service.ts';
import { dataAttribution } from '../src/shared/contract.ts';
import type { Lifecycle, LifecycleRequest } from '../src/shared/lifecycle.ts';
import { systemProgram } from '../src/shared/solana.ts';
import { creator, key, mint, now, observedAt, page, pool, signatures, synthetic } from './fixtures/synthetic.ts';

test('capital view keeps server amounts, asset identity, sample denominators and exact instruction IDs', async t => {
  const mock = synthetic();
  const deps = services({ ...mock, key, now, cache: false });
  t.after(() => deps.transport.close());
  const report = await investigate({ ...deps, id: 'integrated-capital', mint, budget: new Budget(now) });
  const capital = report.capital!;
  const [asset] = capital.assets;
  const [row] = capital.transfers;
  const wrapped = 'So11111111111111111111111111111111111111112';
  const wrappedRaw = '18446744073709551614';
  const splId = row.signature + ':2.0';
  const model = buildCapitalReconstruction({ ...report, transactions: [],
    capital: { ...capital, conflictsExcluded: 1, counts: { ...capital.counts, transferInstructions: 5 },
      assets: [asset, { ...asset, asset: wrapped, kind: 'spl_mint', decimals: 9, inflowRaw: wrappedRaw, grossRaw: wrappedRaw,
        wallets: [{ address: row.sender, contributionRaw: wrappedRaw, transferIds: [splId] }] }],
      transfers: [...capital.transfers, { ...row, id: splId, asset: wrapped, rawAmount: wrappedRaw, instruction: '2.0' }],
      transactions: capital.transactions.map(tx => tx.signature === row.signature ? { ...tx, transferIds: [...tx.transferIds, splId] } : tx),
    } });
  assert.equal(model.basis, 'backend');
  assert.equal(model.totalTransfers, 5);
  assert.equal(model.conflictsExcluded, 1);
  assert.equal(model.assets[0].asset, systemProgram);
  assert.equal(model.assets[0].totalInflowFormatted, '0.0000004 SOL');
  assert.equal(model.assets[1].label, 'Wrapped SOL · SPL');
  assert.equal(model.assets[1].totalInflowFormatted, '18446744073.709551614 tokens');
  assert.equal(model.assets[1].senders[0].rawAmount, wrappedRaw);
  assert.equal(model.assets[1].transfers[0].id, splId);
  assert.equal(model.overlap?.rankedTraders.returnedWalletCount, 3);
  assert.equal(model.overlap?.currentHolders.returnedWalletCount, null);
  assert.equal(model.assets[1].outflowRaw, null);
  assert.equal(model.assets[1].netRaw, null);
  assert.equal(buildCapitalReconstruction({ ...report, capital: undefined }).basis, 'unavailable');
});

test('synthetic transaction fallback eliminates duplicate and conflicting instructions and isolates explorer links', () => {
  const report = SYNTHETIC_V2_DEEP_CASE.report;
  const [first, ...tail] = report.transactions!;
  const [conflict, clean] = first.deposits;
  const rebuilt = buildCapitalReconstruction({ ...report, transactions: [{ ...first, deposits: [conflict, clean, clean,
    { ...conflict, rawAmount: '90000000000' }] }, ...tail] });
  assert.equal(rebuilt.basis, 'synthetic');
  assert.equal(rebuilt.assets[0].totalInflowFormatted, '11 SOL');
  assert.equal(rebuilt.totalTransfers, 3);
  assert.equal(solscanTxUrl(first.signature), null);
  assert.equal(solscanAccountUrl(report.mint), null);
});

test('positive H2 survives a partial feed with unknown volume and separate event verification and navigation', async t => {
  const mock = synthetic({ override: url => {
    if (!url.pathname.endsWith('/liquidity_events')) return;
    if (url.searchParams.has('cursor')) return Response.json({}, { status: 400 });
    return Response.json(page([{ id: 'integrated-event', type: 'liquidity_event', attributes: {
      kind: 'remove', block_timestamp: observedAt, tx_hash: signatures[0], tx_from_address: creator,
      base_token_address: mint, base_token_amount: '1.000000000000000001', volume_in_usd: null,
    } }], 'page-two'));
  } });
  const deps = services({ ...mock, key, now, cache: false });
  t.after(() => deps.transport.close());
  const report = await investigate({ ...deps, id: 'integrated-liquidity', mint, budget: new Budget(now) });
  const model = buildLiquidityIntelligence(report);
  assert.equal(report.hypotheses[1].result, 'pattern_observed');
  assert.equal(model.coverageStatus, 'partial');
  assert.equal(model.factStatus, 'FOUND');
  assert.equal(model.observedRemovalVolumeUsd, null);
  assert.equal(model.sourceError?.code, 'http_error');
  assert(model.issues.includes('provider_failure'));
  const [event] = model.events;
  assert.equal(event.reportedSender, creator);
  assert.equal(event.volumeUsd, null);
  assert.equal(event.baseAmount, '1.000000000000000001');
  assert.equal(event.verification, 'provider_reported');
  assert.equal(event.transactionConfirmation, 'finalized_success');
  assert.equal(event.dexOperationVerification, 'unverified');
  assert.equal(event.evidenceIds.length, 2);
  assert.deepEqual(resolveIncidentTarget(report, { kind: 'liquidity_event', id: event.id }),
    { tab: 'liquidity', id: event.id, anchor: 'liquidity-event-integrated-event' });
  const transfer = report.timeline.find(record => record.reference?.kind === 'capital_transaction')!;
  assert.equal(resolveIncidentTarget(report, transfer.reference!)?.tab, 'capital');
  assert.equal(resolveIncidentTarget(report, { kind: 'liquidity_event', id: signatures[0] }), null);
});

const reportId = '00000000-0000-4000-8000-000000000001';
const payload = (request: LifecycleRequest, remainingMs = 10_000, scheduledExpiry: 'grant_expired' | 'report_unavailable' = 'grant_expired'): Lifecycle => ({
  contractVersion: '1', reportId: request.reportId!, mint: request.mint, state: 'partial',
  pool: { address: pool, dex: 'pumpswap', evidenceIds: [] }, pair: null,
  price: { asset: request.mint, denomination: request.currency === 'quote' ? { kind: 'quote_token', address: null, symbol: null } : { kind: 'usd' } },
  interval: { timeframe: request.timeframe!, aggregate: request.aggregate!, seconds: 3600 }, window: null,
  candles: [], markers: [], coverage: null, limitations: [], sources: [], attribution: dataAttribution,
  meta: { generatedAt: observedAt, coingeckoRequests: 1, reuse: { remainingMs, scheduledExpiry } },
});

const query = (overrides: Partial<Parameters<ReturnType<typeof createLifecycleStore>['load']>[0]> = {}) =>
  ({ mint, reportId, options: DEFAULT_LIFECYCLE_QUERY, signal: new AbortController().signal, ...overrides });

test('authoritative market metrics render unchanged when candles disagree or older responses omit them', () => {
  const series = payload({ mint, reportId, ...DEFAULT_LIFECYCLE_QUERY });
  series.incidentMetrics = { sample: 'partial', returnPercent: '-12.345678901234', high: { price: '1.2345678901234', at: observedAt },
    low: null, start: null, end: null, drawdown: null };
  assert.strictEqual(displayedIncidentMetrics(series, false), series.incidentMetrics);
  assert.equal(displayedIncidentMetrics({ ...series, incidentMetrics: undefined }, false), null);
});

test('lifecycle deduplicates subscribers, survives one cancellation and isolates reports and quote queries', async () => {
  const delivered = Promise.withResolvers<void>();
  let dispatches = 0;
  const store = createLifecycleStore(async (_input, init) => {
    dispatches++;
    await delivered.promise;
    assert.equal(init?.signal?.aborted, false);
    return Response.json(payload(JSON.parse(String(init?.body))));
  });
  const controller = new AbortController();
  const first = store.load(query({ signal: controller.signal }));
  const second = store.load(query());
  assert.equal(dispatches, 1);
  controller.abort();
  assert.equal((await first).error?.kind, 'cancelled');
  delivered.resolve();
  assert.equal((await second).lifecycle?.reportId, reportId);
  await store.load(query());
  assert.equal(dispatches, 1);
  const quote = await store.load(query({ options: { ...DEFAULT_LIFECYCLE_QUERY, currency: 'quote' } }));
  assert.equal(quote.lifecycle?.price?.denomination.kind, 'quote_token');
  const newer = await store.load(query({ reportId: reportId.replace(/1$/, '2') }));
  assert.notEqual(newer.lifecycle?.reportId, reportId);
  assert.equal(dispatches, 3);
});

test('abandoned lifecycle responses cannot populate cache and wrong report responses are rejected', async () => {
  const firstReply = Promise.withResolvers<Response>();
  let dispatches = 0;
  const store = createLifecycleStore(async (_input, init) => {
    dispatches++;
    const request = JSON.parse(String(init?.body)) as LifecycleRequest;
    return dispatches === 1 ? firstReply.promise : Response.json(payload(request, 9_000));
  });
  const controller = new AbortController();
  const stale = store.load(query({ signal: controller.signal }));
  controller.abort();
  assert.equal((await stale).error?.kind, 'cancelled');
  await store.load(query({ options: { ...DEFAULT_LIFECYCLE_QUERY, limit: 48 } }));
  firstReply.resolve(Response.json(payload({ mint, reportId, ...DEFAULT_LIFECYCLE_QUERY }, 1)));
  assert.equal((await store.load(query())).lifecycle?.meta.reuse?.remainingMs, 9_000);
  assert.equal(dispatches, 3);
  const wrong = await fetchLifecycleSeries({ ...query(), fetchImpl: async () =>
    Response.json(payload({ mint, reportId: reportId.replace(/1$/, '2'), ...DEFAULT_LIFECYCLE_QUERY })) });
  assert.equal(wrong.error?.kind, 'invalid_response');
});

test('cached lifecycle obeys grant or reference cutoff and reuses Retry-After across uncached queries', async () => {
  let time = 1000, calls = 0;
  const store = createLifecycleStore(async (_input, init) => {
    calls++;
    if (calls === 1) return Response.json({ error: { code: 'rate_limited', message: 'Wait' } }, { status: 429, headers: { 'Retry-After': '2' } });
    return Response.json(payload(JSON.parse(String(init?.body)), 1200));
  }, () => time);
  assert.equal((await store.load(query())).error?.retryAfterSeconds, 2);
  time += 1000;
  assert.equal((await store.load(query({ options: { ...DEFAULT_LIFECYCLE_QUERY, limit: 48 } }))).error?.retryAfterSeconds, 1);
  assert.equal(calls, 1);
  time += 1000;
  assert.equal((await store.load(query())).validUntil, 4200);
  time = 4200;
  assert.equal((await store.load(query())).lifecycle?.reason, 'grant_expired');
  assert.deepEqual((await store.load(query())).lifecycle?.candles, []);
  assert.equal(calls, 2);
  const early = createLifecycleStore(async (_input, init) => Response.json(payload(JSON.parse(String(init?.body)), 10, 'report_unavailable')), () => time);
  await early.load(query());
  time += 10;
  assert.equal((await early.load(query())).lifecycle?.state, 'restart_required');
});
