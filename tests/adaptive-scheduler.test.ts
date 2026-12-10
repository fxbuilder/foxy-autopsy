import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { investigate } from '../src/engine/investigate.ts';
import { Budget } from '../src/providers/transport.ts';
import { initializeQuota, openQuota } from '../src/server/durable-quota.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import type { InvestigationEvent } from '../src/shared/contract.ts';
import { accountInfo, legacyProgram, mintBytes } from './fixtures/mint.ts';
import { key, mint, now, synthetic } from './fixtures/synthetic.ts';

const mintResponse = () => Response.json(accountInfo(700, legacyProgram, mintBytes()));
const methodOf = (init?: RequestInit) => init?.method === 'POST' ? JSON.parse(String(init.body)).method as string : undefined;

async function schedule(pnl: string, slow: 'rpc' | 'pools', creator = true) {
  const active = new Set<string>();
  const completed: string[] = [];
  let peak = 0;
  const mock = synthetic({ pnl, creator });
  const deps = services({ key, now, cache: false, fetch: async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const lane = methodOf(init) === 'getAccountInfo' ? 'rpc' : url.pathname.endsWith('/pools') ? 'pools' : undefined;
    if (lane) {
      active.add(lane);
      peak = Math.max(peak, active.size);
      await delay(lane === slow ? 25 : 3);
      active.delete(lane);
      completed.push(lane);
      if (lane === 'rpc') return mintResponse();
    }
    return mock.fetch(input, init);
  } });
  try {
    const events: InvestigationEvent[] = [];
    const report = await investigate({ ...deps, mint, id: 'adaptive', profile: 'deep', budget: new Budget(now), emit: event => events.push(event) });
    return { peak, completed, report, events };
  } finally { deps.transport.close(); }
}

test('Deep adapts within the same profile using observed PnL and attribution', async () => {
  const high = await schedule('1', 'rpc');
  const low = await schedule('0', 'rpc');
  const unknownCreator = await schedule('1', 'rpc', false);
  const tools = (run: typeof high) => run.report.trace.map(step => step.tool);
  assert(tools(high).indexOf('launch_tape') < tools(high).indexOf('creator_deposits'));
  assert(tools(low).indexOf('creator_deposits') < tools(low).indexOf('launch_tape'));
  assert(!tools(unknownCreator).includes('creator_deposits'));
  assert(!tools(unknownCreator).includes('transaction_verification'));
  assert.equal(unknownCreator.report.meta.objectives?.find(item => item.tool === 'creator_deposits')?.reason, 'evidence_gate');
  const decision = high.report.trace.find(item => item.tool === 'launch_tape');
  assert(decision?.basisEvidenceIds?.includes(high.report.trace.find(item => item.tool === 'creator_pnl')!.evidenceIds[0]));
});

test('concurrent tools overlap and reduce in registry order across opposite completion orders', async () => {
  const slowRpc = await schedule('0', 'rpc');
  const slowPools = await schedule('0', 'pools');
  assert.equal(slowRpc.peak, 2);
  assert.equal(slowPools.peak, 2);
  assert.deepEqual(slowRpc.completed, ['pools', 'rpc']);
  assert.deepEqual(slowPools.completed, ['rpc', 'pools']);
  assert.deepEqual(slowRpc.report, slowPools.report);
  assert.deepEqual(slowRpc.events, slowPools.events);
});

test('Deep preserves an unsupported liquidity scope without inferring withdrawal from transaction samples', async t => {
  const mock = synthetic({ override: (url, init) => {
    if (methodOf(init) === 'getAccountInfo') return mintResponse();
    if (url.pathname.endsWith('/liquidity_events')) return Response.json({ error: 'not tracked for this network or dex' }, { status: 400 });
  } });
  const deps = services({ ...mock, key, now, cache: false });
  t.after(() => deps.transport.close());
  const run = createInvestigationService(deps).start(mint, undefined, 'deep');
  const report = await run.promise;
  run.unsubscribe();
  assert(report.trace.some(item => item.tool === 'transaction_verification'));
  const liquidity = report.hypotheses.find(item => item.pattern === 'H2_liquidity_withdrawal');
  assert.equal(liquidity?.availability, 'unsupported');
  assert.equal(liquidity?.result, 'insufficient_evidence');
  const evidence = report.evidence.find(item => item.id === liquidity?.evidenceIds[0]);
  assert.equal(evidence?.factStatus, 'UNKNOWN');
  assert(!report.timeline.some(item => item.kind === 'observed_liquidity_removal'));
});

test('durable exhaustion in one lane preserves the other and charges the exact dispatched attempts', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'foxy-scheduler-'));
  const config = { path: join(folder, 'quota.sqlite'), limits: { coingecko: { limit: 1, windowMs: 60_000 }, solana_rpc: { limit: 2, windowMs: 60_000 } } };
  initializeQuota(config);
  const quota = openQuota(config);
  const mock = synthetic({ override: (_url, init) => methodOf(init) === 'getAccountInfo' ? mintResponse() : undefined });
  const deps = services({ ...mock, key, now, cache: false, quota });
  t.after(() => { deps.transport.close(); quota.close(); rmSync(folder, { recursive: true, force: true }); });
  const service = createInvestigationService(deps);
  const run = service.start(mint, undefined, 'deep');
  const report = await run.promise;
  run.unsubscribe();
  assert.equal(report.meta.stopReason, 'request_budget');
  assert.equal(report.meta.coingeckoRequests, 1);
  assert.equal(report.meta.rpcRequests, 1);
  assert.equal(mock.calls.length, 2);
  assert(report.findings?.some(finding => finding.id === 'mint-account'));
  assert.equal(report.meta.objectives?.find(item => item.tool === 'indexed_pools')?.reason, 'request_budget');
  const reopened = openQuota(config);
  try {
    assert.equal(reopened.reserve('coingecko', now()).allowed, false);
    assert.equal(reopened.reserve('solana_rpc', now()).allowed, true);
    assert.equal(reopened.reserve('solana_rpc', now()).allowed, false);
  } finally { reopened.close(); }
});

test('coalesces matching profiles, isolates replay and cancels both lanes after the last subscriber leaves', async t => {
  const signals = new Map<string, AbortSignal[]>();
  const mock = synthetic({ override: (url, init) => {
    const lane = methodOf(init) === 'getAccountInfo' ? 'mint' : url.pathname.endsWith('/pools') ? 'pools' : undefined;
    if (!lane) return;
    const signal = init!.signal!;
    const laneSignals = signals.get(lane) ?? [];
    laneSignals.push(signal);
    signals.set(lane, laneSignals);
    return delay(5_000, mintResponse(), { signal });
  } });
  const deps = services({ ...mock, key, now, cache: false });
  t.after(() => deps.transport.close());
  const service = createInvestigationService(deps);
  const quick = service.start(mint, undefined, 'quick');
  const deep = service.start(mint, undefined, 'deep');
  for (let i = 0; i < 100 && (signals.get('mint')?.length !== 2 || signals.get('pools')?.length !== 2); i++) await delay(5);
  assert.equal(signals.get('mint')?.length, 2);
  assert.equal(signals.get('pools')?.length, 2);
  const replay: InvestigationEvent[] = [];
  const joined = service.start(mint, event => replay.push(event), 'quick');
  assert.notEqual(quick.id, deep.id);
  assert.equal(quick.id, joined.id);
  assert(replay.length > 1 && replay.every(event => event.type !== 'error' && event.id === quick.id));
  quick.unsubscribe();
  assert([...signals.values()].flat().every(signal => !signal.aborted));
  joined.unsubscribe();
  await quick.promise;
  assert([...signals.values()].every(lane => lane.filter(signal => signal.aborted).length === 1));
  const replacement = service.start(mint, undefined, 'quick');
  assert.notEqual(replacement.id, quick.id);
  replacement.unsubscribe();
  deep.unsubscribe();
  await Promise.all([replacement.promise, deep.promise]);
  assert([...signals.values()].flat().every(signal => signal.aborted));
});

test('grant expiry cancels both adaptive lanes and releases the run without replaying restricted evidence', async t => {
  let time = now();
  const accessExpiresAt = time + 350;
  const signals: AbortSignal[] = [];
  const began = Promise.withResolvers<void>();
  const mock = synthetic({ override: (url, init) => {
    if (methodOf(init) !== 'getAccountInfo' && !url.pathname.endsWith('/pools')) return;
    const signal = init!.signal!;
    signals.push(signal);
    if (signals.length === 2) began.resolve();
    return delay(3000, mintResponse(), { signal });
  } });
  const deps = services({ ...mock, key, now: () => time, accessExpiresAt, cache: false });
  t.after(() => deps.transport.close());
  const service = createInvestigationService(deps);
  const run = service.start(mint, undefined, 'quick');
  await Promise.race([began.promise, run.promise.then(() => assert.fail('Expected concurrent provider work before expiry'))]);
  time = accessExpiresAt;
  const result = await run.promise;
  assert.equal(result.meta.profile, 'quick');
  assert.equal(result.state, 'unavailable');
  assert.equal(result.evidence[0].sources[0].error?.code, 'access_expired');
  assert.equal(result.meta.coingeckoRequests, 2);
  assert.equal(result.meta.rpcRequests, 1);
  assert(signals.every(signal => signal.aborted));
  const replay: InvestigationEvent[] = [];
  const after = service.start(mint, event => replay.push(event), 'quick');
  assert.notEqual(after.id, run.id);
  assert.equal((await after.promise).meta.coingeckoRequests, 0);
  assert.deepEqual(replay, []);
  run.unsubscribe();
  after.unsubscribe();
});
