import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateReport } from '../src/engine/evidence.ts';
import { createAdmission } from '../src/server/admission.ts';
import { investigationHandler } from '../src/server/handler.ts';
import { lifecycleHandler } from '../src/server/lifecycle-handler.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import { buildCapitalReconstruction } from '../src/lib/capital-flow.ts';
import {
  computeObservedExtrema,
  createLifecycleStore,
  DEFAULT_LIFECYCLE_QUERY,
  fetchLifecycleSeries,
} from '../src/lib/lifecycle-client.ts';
import { buildLiquidityIntelligence } from '../src/lib/liquidity.ts';
import { buildSyntheticLifecycle } from '../src/lib/synthetic-lifecycle.ts';
import {
  ALL_SYNTHETIC_CASES,
  SYNTHETIC_CASES,
  SYNTHETIC_STRESS_CASE,
  SYNTHETIC_V2_DEEP_CASE,
} from '../src/lib/synthetic-cases.ts';
import { solscanAccountUrl, solscanTxUrl, verificationLabel } from '../src/lib/format.ts';
import { isExampleIdentifier } from '../src/shared/example-identifiers.ts';
import { systemProgram } from '../src/shared/solana.ts';
import type { Report } from '../src/shared/contract.ts';
import { key, mint, now, pool, quote, synthetic } from './fixtures/synthetic.ts';

const daySec = 86_400;
const baseSec = Date.parse('2026-05-12T00:00:00Z') / 1000;
const ohlcvRow = (ts: number, o: string, h: string, l: string, c: string, v: string) =>
  `[${ts},${o},${h},${l},${c},${v}]`;
const ohlcvBody = (rows: string[]) =>
  `{"data":{"id":"x","type":"ohlcv","attributes":{"ohlcv_list":[${rows.join(',')}]}},"meta":{"base":{"address":"${mint}","symbol":"SYNTH"},"quote":{"address":"${quote}","symbol":"QUOTE"}}}`;

test('actual POST /api/lifecycle integration reuses report reference without duplicating investigation or candle requests', async t => {
  let time = now();
  const clock = () => time;
  const mock = synthetic({
    override: url => {
      if (!url.pathname.includes('/ohlcv/')) return;
      return new Response(
        ohlcvBody([
          ohlcvRow(baseSec, '0.00010000', '0.00025000', '0.00009000', '0.00022000', '42000'),
          ohlcvRow(baseSec + 2 * daySec, '0.00022000', '0.00023000', '0.00005000', '0.00006000', '18500'),
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  const deps = services({ ...mock, key, now: clock, cache: false });
  t.after(() => deps.transport.close());
  const service = createInvestigationService(deps);
  const admit = createAdmission({ mode: 'local', localBound: true, now: clock });
  const invRoute = investigationHandler(service, clock, admit);
  const lcRoute = lifecycleHandler(service, clock, admit);

  const invRes = await invRoute(
    new Request('http://localhost/api/investigations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ mint }),
    }),
  );
  assert.equal(invRes.status, 200);
  const report = (await invRes.json()) as Report;
  const callsAfterInvestigation = mock.calls.length;

  let lifecycleHttpCalls = 0;
  const store = createLifecycleStore(async (input, init) => {
    lifecycleHttpCalls++;
    return lcRoute(new Request('http://localhost' + String(input), init));
  });

  const opts = { timeframe: 'day' as const, aggregate: 1, limit: 10, currency: 'usd' as const };
  const [first, second] = await Promise.all([
    store.load({ mint, reportId: report.id, options: opts, signal: new AbortController().signal }),
    store.load({ mint, reportId: report.id, options: opts, signal: new AbortController().signal }),
  ]);

  assert.equal(first.error, null);
  assert.equal(second.error, null);
  assert.equal(first.lifecycle?.state, 'partial');
  assert.equal(first.lifecycle?.pool?.address, pool);
  assert.equal(first.lifecycle?.coverage?.missingIntervals, 1);
  assert.equal(first.lifecycle?.candles.length, 2);
  // Deduplicated in-flight + cached on subsequent tab switch
  const third = await store.load({ mint, reportId: report.id, options: opts, signal: new AbortController().signal });
  assert.equal(third.lifecycle?.reportId, report.id);
  assert.equal(lifecycleHttpCalls, 1);
  // Opening lifecycle dispatched ONLY one OHLCV request and zero duplicate investigation requests
  assert.deepEqual(mock.calls.slice(callsAfterInvestigation), [
    `/api/v3/onchain/networks/solana/pools/${pool}/ohlcv/day`,
  ]);

  // Every chart marker references a real evidence ID in the originating report
  const reportEvIds = new Set(report.evidence.map(e => e.id));
  assert.ok(first.lifecycle!.markers.length > 0);
  for (const marker of first.lifecycle!.markers) {
    assert.ok(marker.evidenceIds.every(id => reportEvIds.has(id)));
  }

  // Extrema and peak-to-trough drawdown computed cleanly over valid returned candles
  const extrema = computeObservedExtrema(first.lifecycle!.candles);
  assert.ok(extrema);
  assert.equal(extrema.observedHigh.price, '0.00025');
  assert.equal(extrema.observedLow.price, '0.00005');
  assert.equal(extrema.peakToTroughDrawdown?.percentChange, '-80.00');

  // After 5-minute report reference expiry, server returns restart_required without making provider calls
  time += 5 * 60_000 + 1000;
  const expired = await fetchLifecycleSeries({
    mint,
    reportId: report.id,
    options: opts,
    signal: new AbortController().signal,
    fetchImpl: async (input, init) => lcRoute(new Request('http://localhost' + String(input), init)),
  });
  assert.equal(expired.lifecycle?.state, 'restart_required');
  assert.equal(mock.calls.length, callsAfterInvestigation + 1);
});

test('lifecycle client handles cancellation and HTTP 429 Retry-After cleanly', async () => {
  const controller = new AbortController();
  controller.abort();
  const cancelled = await fetchLifecycleSeries({
    mint,
    reportId: '00000000-0000-4000-8000-000000000001',
    options: DEFAULT_LIFECYCLE_QUERY,
    signal: controller.signal,
    fetchImpl: async (_url, init) => {
      throw init?.signal?.reason ?? new DOMException('Aborted', 'AbortError');
    },
  });
  assert.equal(cancelled.lifecycle, null);
  assert.equal(cancelled.error?.kind, 'cancelled');

  const rateLimited = await fetchLifecycleSeries({
    mint,
    reportId: '00000000-0000-4000-8000-000000000001',
    options: DEFAULT_LIFECYCLE_QUERY,
    signal: new AbortController().signal,
    fetchImpl: async () =>
      Response.json(
        { error: { code: 'rate_limited', message: 'Slow down' } },
        { status: 429, headers: { 'Retry-After': '19' } },
      ),
  });
  assert.equal(rateLimited.error?.code, 'rate_limited');
  assert.equal(rateLimited.error?.retryAfterSeconds, 19);
});

test('capital reconstruction computes single-asset inflows strictly from verified transactions and never sums graph edges or combines SOL with SPL', () => {
  const model = buildCapitalReconstruction(SYNTHETIC_V2_DEEP_CASE.report);
  assert.equal(model.assets.length, 2, 'SOL and SPL mint must remain strictly separate');

  const sol = model.assets.find(a => a.asset === systemProgram);
  const spl = model.assets.find(a => a.asset !== systemProgram);
  assert.ok(sol && spl);

  // 12.5 + 4.25 + 6.75 = 23.5 SOL across 3 unique senders and 2 transactions
  assert.equal(sol.totalInflowRaw, '23500000000');
  assert.equal(sol.totalInflowFormatted, '23.5 SOL');
  assert.equal(sol.uniqueSenders, 3);
  assert.equal(sol.verifiedTransactions, 2);
  assert.equal(sol.rankedOverlapSenders, 2);
  assert.equal(sol.outflowSupported, false);
  assert.equal(sol.netMovementSupported, false);

  // 2500 SPL tokens (decimals 6) in 1 separate transaction
  assert.equal(spl.totalInflowRaw, '2500000000');
  assert.equal(spl.totalInflowFormatted, '2500 tokens');
  assert.equal(spl.uniqueSenders, 1);
  assert.equal(spl.verifiedTransactions, 1);

  // Report with graph edges but NO verified transactions produces zero capital totals (never sums edges)
  const edgesOnly = buildCapitalReconstruction({
    transactions: [],
    evidence: SYNTHETIC_CASES[0].report.evidence,
  });
  assert.equal(edgesOnly.assets.length, 0);
  assert.equal(edgesOnly.totalTransfers, 0);
});

test('liquidity intelligence preserves unsupported warnings, positive removal findings, and never invents historical removal percentages', () => {
  // Positive removal finding (V2 Deep synthetic case)
  const positive = buildLiquidityIntelligence(SYNTHETIC_V2_DEEP_CASE.report);
  assert.equal(positive.supportState, 'supported');
  assert.equal(positive.factStatus, 'FOUND');
  assert.equal(positive.observedRemovalCount, 2);
  assert.equal(positive.nativeDexVerificationAvailable, false);
  assert.equal(positive.historicalRemovalPercentAvailable, false);

  // Unsupported DEX liquidity feed (STRESS61 / PARTL) stays explicitly unsupported and UNKNOWN
  const unsupported = buildLiquidityIntelligence(SYNTHETIC_CASES[2].report);
  assert.equal(unsupported.supportState, 'unsupported');
  assert.equal(unsupported.factStatus, 'UNKNOWN');
  assert.equal(unsupported.observedRemovalCount, null);
  assert.equal(unsupported.nativeDexVerificationAvailable, false);

  // Scoped absence (CLEAR)
  const absent = buildLiquidityIntelligence(SYNTHETIC_CASES[1].report);
  assert.equal(absent.supportState, 'supported');
  assert.equal(absent.factStatus, 'ABSENT');
  assert.equal(absent.observedRemovalCount, 0);
});

test('V2 Deep synthetic fixture passes validateReport, preserves Token-2022 conflict, progressive wave events, and synthetic isolation', () => {
  const validated = validateReport(SYNTHETIC_V2_DEEP_CASE.report);
  assert.equal(validated.meta.profile, 'deep');
  assert.equal(validated.meta.methodVersion, '1.4.0');
  assert.equal(isExampleIdentifier(validated.mint), true);
  assert.equal(solscanAccountUrl(validated.mint), null);
  for (const tx of validated.transactions ?? []) {
    assert.equal(solscanTxUrl(tx.signature), null);
  }

  // Verify Token-2022 capabilities and authority contradiction finding
  assert.ok(validated.findings?.some(f => f.kind === 'token_capability' && f.verification === 'rpc_verified'));
  assert.ok(validated.findings?.some(f => f.kind === 'source_discrepancy' && f.verification === 'cross_referenced'));
  assert.equal(verificationLabel('rpc_verified'), 'RPC Verified');
  assert.equal(verificationLabel('cross_referenced'), 'Cross-Referenced');
  assert.equal(verificationLabel('provider_reported'), 'Provider Reported');
  assert.equal(verificationLabel('coverage_gap'), 'Coverage Gap');

  // Verify progressive streaming includes concurrent tool_started wave and provisional findings
  const evTypes = SYNTHETIC_V2_DEEP_CASE.events.map(e => e.type);
  assert.equal(evTypes[0], 'started');
  assert.ok(evTypes.includes('findings'));
  assert.equal(evTypes.at(-1), 'report');

  // Verify synthetic lifecycle works offline for all synthetic cases and preserves report-linked markers
  for (const demo of ALL_SYNTHETIC_CASES) {
    const lc = buildSyntheticLifecycle(demo.report, DEFAULT_LIFECYCLE_QUERY);
    assert.equal(lc.meta.coingeckoRequests, 0);
    if (demo.report.pool && demo.report.state !== 'unavailable') {
      assert.ok(lc.candles.length > 0);
      assert.ok((lc.coverage?.missingIntervals ?? 0) > 0);
      const ids = new Set(demo.report.evidence.map(e => e.id));
      for (const m of lc.markers) {
        assert.ok(m.evidenceIds.every(id => ids.has(id)));
      }
    } else {
      assert.equal(lc.state, 'unavailable');
      assert.equal(lc.candles.length, 0);
    }
  }

  // Dense stress case remains intact at 61 nodes and 198 edges
  assert.equal(SYNTHETIC_STRESS_CASE.report.graph.nodes.length, 61);
  assert.equal(SYNTHETIC_STRESS_CASE.report.graph.edges.length, 198);
});
