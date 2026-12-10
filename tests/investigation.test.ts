import { test } from 'node:test';
import assert from 'node:assert/strict';
import { investigate } from '../src/engine/investigate.ts';
import { runTool } from '../src/engine/investigation-tools.ts';
import { validateReport } from '../src/engine/evidence.ts';
import { Budget, limits } from '../src/providers/transport.ts';
import { services, createInvestigationService } from '../src/server/service.ts';
import { investigationHandler } from '../src/server/handler.ts';
import { createAdmission } from '../src/server/admission.ts';
import type { Report, StopReason, Tool } from '../src/shared/contract.ts';
import { key, mint, now, page, trade, single, synthetic, transfer, wallets, signatures, rpcResult, pool, poolResult } from './fixtures/synthetic.ts';
import type { Options } from './fixtures/synthetic.ts';

const localAdmission = () => createAdmission({ mode: 'local', localBound: true });

async function run(options: Options = {}, settings: { caps?: Budget['caps']; clock?: () => number; stepLimit?: number;
  key?: string; poolHint?: string; accessExpiresAt?: number } = {}) {
  const mock = synthetic(options);
  const dependencies = services({ key: settings.key ?? key, fetch: mock.fetch, now: settings.clock ?? now,
    cache: false, accessExpiresAt: settings.accessExpiresAt });
  try {
    const report = await investigate({ id: 'synthetic-run', mint, ...dependencies, poolHint: settings.poolHint,
      budget: new Budget(dependencies.now, settings.caps), stepLimit: settings.stepLimit });
    return { report, calls: mock.calls };
  } finally { dependencies.transport.close(); }
}

const scope = (report: Report, text: string) => report.evidence.find(item => item.scope.startsWith(text))!;
const hypothesis = (report: Report, index: number) => report.hypotheses[index];

test('descriptive pattern integrates real parser, verified deposits, trader intersection and precise realized PnL', async () => {
  const { report } = await run();
  assert.equal(report.verdict.pattern, 'H3_coordinated_deposits');
  assert.equal(report.verdict.result, 'pattern_observed');
  assert.equal(hypothesis(report, 0).result, 'not_observed');
  assert.equal(scope(report, 'Verified deposit senders').fields.linkedProviderRealizedPnlUsd, '0.00000000000000001');
  assert.equal(scope(report, 'Provider-reported realized').fields.providerRealizedPnlUsd, '0.00861334444461384');
  assert.equal(scope(report, 'Indexed token trade').fields.observedNetTradingCashFlowUsd, '0.2');
  assert.equal(report.graph.edges.filter(edge => edge.kind === 'cosigned_with_creator').length, 4);
  assert.equal(report.graph.edges.filter(edge => edge.kind === 'appears_in_multiple_deposit_txs').length, 1);
  assert(report.graph.edges.some(edge => edge.kind === 'same_slot_as' && new Set(edge.transactionSignatures).size === 2));
  assert.deepEqual(report.graph.nodes.find(node => node.address === wallets[8])?.roles, ['high_pnl_trader']);
  assert(!report.graph.edges.some(edge => edge.from === wallets[8] || edge.to === wallets[8]));
  assert(report.trace.some(step => step.tool === 'transaction_verification' && step.reason.includes('instruction proof')));
  assert.equal(report.pool?.liveness, 'inactive');
  assert(!/confirmed insider|jito bundle|bundle membership|common owner|fraud|collusion|early warning|will collapse|risk score/i.test(JSON.stringify(report)));
  assert(!JSON.stringify(report).includes(key));
  assert.throws(() => validateReport({ ...report, verdict: { ...report.verdict, summary: 'The fee was $50,000' } }));
});

test('independent single-signer payments from ten wallets reject the structural hypothesis', async () => {
  const { report, calls } = await run({ deposits: 'single' });
  assert.equal(hypothesis(report, 2).result, 'not_observed');
  assert.equal(report.verdict.pattern, 'H4_none_matched');
  assert.equal(report.meta.rpcRequests, 12);
  assert(report.graph.edges.some(edge => edge.kind === 'deposited_to_creator_in_tx'));
  assert(!report.graph.edges.some(edge => edge.kind === 'cosigned_with_creator'));
  assert(calls.some(call => call.endsWith('top_traders')));
  assert.equal(scope(report, 'RPC verification').fields.successfulSingleSignerSignatures, 12);
});

test('different mint-specific PnL changes tool order, and missing creator changes tool selection', async () => {
  const positive = (await run({ pnl: '20' })).report.trace.map(step => step.tool);
  const small = (await run()).report.trace.map(step => step.tool);
  const missing = (await run({ creator: false })).report;
  assert(positive.indexOf('launch_tape') < positive.indexOf('creator_deposits'));
  assert(small.indexOf('transaction_verification') < small.indexOf('launch_tape'));
  assert(!missing.trace.some(step => step.tool === 'creator_deposits' || step.tool === 'creator_pnl' || step.tool === 'transaction_verification'));
  assert.equal(missing.verdict.result, 'insufficient_evidence');
  assert.equal(missing.creator, null);
});

test('an off-page audit pool is used only after checking its returned address and base mint', async () => {
  for (const wrongMint of [false, true]) {
    const { report, calls } = await run({ deposits: 'none', override: url => {
      if (url.pathname.endsWith('/pools')) return Response.json({ data: [] });
      if (url.pathname.endsWith('/pools/' + pool)) {
        const fixture = structuredClone(poolResult.data[0]);
        if (wrongMint) fixture.relationships.base_token.data.id = 'solana_' + wallets[0];
        return Response.json({ data: fixture });
      }
    } }, { poolHint: pool });
    assert(calls.some(path => path.endsWith('/pools/' + pool)));
    assert.equal(report.pool?.address, wrongMint ? undefined : pool);
    assert.equal(report.trace.some(step => step.tool === 'creator_deposits'), !wrongMint);
  }
});

test('empty transfer feed yields scoped absence despite positive provider creator PnL', async () => {
  const { report } = await run({ pnl: '45391.0', deposits: 'none' });
  assert.equal(scope(report, 'Provider-indexed inbound').factStatus, 'ABSENT');
  assert.equal(hypothesis(report, 2).result, 'not_observed');
  assert.equal(report.verdict.pattern, 'H4_none_matched');
  assert.equal(report.meta.rpcRequests, 0);
});

test('missing mint row preserves unknown PnL even when global wallet PnL exists', async () => {
  const { report } = await run({ pnl: null });
  const item = scope(report, 'Provider-reported realized');
  assert.equal(item.factStatus, 'UNKNOWN');
  assert.equal(item.fields.providerRealizedPnlUsd, null);
  assert(!JSON.stringify(report).includes('50000000'));
});

test('404-ranked traders remain unknown and a valid empty ranked slice is scoped absence', async () => {
  const unsupported = (await run({ override: url => url.pathname.endsWith('top_traders') ? Response.json({}, { status: 404 }) : undefined })).report;
  const unavailable = scope(unsupported, 'Provider-ranked');
  assert.deepEqual([unavailable.coverage, unavailable.factStatus, hypothesis(unsupported, 2).result], ['Unsupported', 'UNKNOWN', 'insufficient_evidence']);
  const empty = (await run({ override: url => url.pathname.endsWith('top_traders') ? Response.json(single({ traders: [] })) : undefined })).report;
  assert.equal(scope(empty, 'Provider-ranked').factStatus, 'ABSENT');
  assert.equal(hypothesis(empty, 2).result, 'not_observed');
});

test('incorrect nested shape and missing matched numeric fields do not become zero', async () => {
  const malformed = (await run({ override: url => url.pathname.endsWith('top_traders') ? Response.json({ data: { traders: [] } }) : undefined })).report;
  assert.equal(scope(malformed, 'Provider-ranked').sources[0].error?.code, 'schema_mismatch');
  assert.equal(scope(malformed, 'Provider-ranked').factStatus, 'UNKNOWN');
  const unknown = (await run({ override: url => url.pathname.endsWith('top_traders')
    ? Response.json(single({ traders: [{ address: wallets[0] }] })) : undefined })).report;
  assert.equal(hypothesis(unknown, 2).result, 'insufficient_evidence');
  assert.equal(scope(unknown, 'Verified deposit senders').fields.linkedProviderRealizedPnlUsd, null);
});

test('failed, unsupported and unfinished transfer requests never establish absence', async () => {
  for (const response of [() => Response.json({}, { status: 400 }), () => Response.json({}, { status: 403 }),
    () => Response.json(page([], 'opaque-cursor')), () => Response.json({ data: [] })]) {
    const { report } = await run({ override: url => url.pathname.endsWith('transfers') ? response() : undefined });
    assert.equal(scope(report, 'Provider-indexed inbound').factStatus, 'UNKNOWN');
    assert.equal(hypothesis(report, 2).result, 'insufficient_evidence');
    assert(!JSON.stringify(report).includes('opaque-cursor'));
  }
});

test('multi-page tape deduplicates repeated row IDs and retains different fills in one transaction', async () => {
  const first = trade('fill-1', 'buy', '0.1');
  const second = trade('fill-2', 'buy', '0.2');
  const third = trade('fill-3', 'sell', '0.4', undefined, signatures[1]);
  const { report } = await run({ override: url => url.pathname.endsWith('trades/range') ? Response.json(url.searchParams.has('cursor')
    ? page([second, third]) : page([first, second], 'opaque-next')) : undefined });
  const tape = scope(report, 'Indexed token trade');
  assert.equal(tape.scopeComplete, true);
  assert.equal(tape.fields.observedFills, 3);
  assert.equal(tape.fields.observedTransactions, 2);
  assert.equal(tape.fields.observedNetTradingCashFlowUsd, '0.1');
  assert.equal(tape.sources[1].page, 2);
  assert(!Object.hasOwn(tape.sources[1].params, 'cursor'));
});

test('a conflicting duplicate identity invalidates the tape summary and derived roles', async () => {
  const { report } = await run({ override: url => url.pathname.endsWith('trades/range')
    ? Response.json(page([trade('same', 'buy', '1'), trade('same', 'buy', '2')])) : undefined });
  assert.equal(scope(report, 'Indexed token trade').factStatus, 'UNKNOWN');
  assert(!report.timeline.some(item => item.kind === 'first_observed_buy'));
  assert(!report.graph.nodes.some(node => node.roles.includes('early_buyer')));
});

test('an empty second page with failed pagination preserves a labeled sampled first page', async () => {
  const { report } = await run({ override: url => url.pathname.endsWith('trades/range') ? url.searchParams.has('cursor')
    ? Response.json({}, { status: 503 }) : Response.json(page([trade('fill', 'buy', '1')], 'next')) : undefined });
  const tape = scope(report, 'Indexed token trade');
  assert.equal(tape.factStatus, 'FOUND');
  assert.equal(tape.coverage, 'Partial');
  assert.equal(tape.scopeComplete, false);
});

test('price collapse and liquidity endpoint report insufficient proof where removal ownership is absent', async () => {
  const { report } = await run({ deposits: 'none', override: url => url.pathname.endsWith('liquidity_events')
    ? Response.json({ status: { error_message: 'Liquidity events are not tracked for this network or DEX.' } }, { status: 400 }) : undefined });
  assert.equal(hypothesis(report, 1).result, 'insufficient_evidence');
  assert.equal(scope(report, 'Removal events').coverage, 'Unsupported');
  assert.equal(scope(report, 'Removal events').factStatus, 'UNKNOWN');
  assert.equal(hypothesis(report, 1).availability, 'unsupported');
  assert.equal(report.state, 'partial');
  assert.equal(report.verdict.result, 'not_observed');
  assert.match(report.verdict.summary, /supported checks and declared scope/);
});

test('wallet co-signing and a positive provider-only overlap cannot substitute for matched payments', async () => {
  const { report } = await run({ override: (url, init) => url.hostname.includes('solana.com')
    ? Response.json(rpcResult(JSON.parse(String(init?.body)).params[0], [wallets[0]], true, wallets[2])) : undefined });
  assert.equal(report.graph.edges.length, 0);
  assert.equal(hypothesis(report, 2).result, 'insufficient_evidence');
  const correlation = scope(report, 'Verified deposit senders');
  assert.equal(correlation.fields.unverifiedCandidateProviderRealizedPnlUsd, '0.00000000000000001');
  assert.equal(correlation.fields.linkedProviderRealizedPnlUsd, null);
});

test('an invalid transfer signature never enters RPC or the report graph', async () => {
  const row = transfer(0);
  row.attributes.tx_hash = 'invalid-sig';
  const { report } = await run({ override: url => url.pathname.endsWith('transfers') ? Response.json(page([row])) : undefined });
  assert.equal(report.meta.rpcRequests, 0);
  assert.equal(report.graph.edges.length, 0);
  assert.equal(scope(report, 'Provider-indexed inbound').sources[0].error?.code, 'schema_mismatch');
});

test('mixed-validity provider rows keep verified payments and block an exhaustive negative', async () => {
  const bad = transfer(1);
  bad.attributes.to_address = '';
  const { report } = await run({ override: url => url.pathname.endsWith('transfers') ? Response.json(page([transfer(0), bad])) : undefined });
  assert.equal(scope(report, 'Provider-indexed inbound').coverage, 'Partial');
  assert.equal(hypothesis(report, 2).result, 'insufficient_evidence');
  assert(report.graph.edges.some(edge => edge.kind === 'deposited_to_creator_in_tx'));
});

test('the pool-scoped tape yields a grounded drawdown timeline record without altering withdrawal proof', async () => {
  const early = trade('peak', 'buy', '1');
  const late = trade('trough', 'sell', '1', undefined, signatures[1]);
  late.attributes.block_timestamp = '2026-05-12T00:03:00.000Z';
  Object.assign(early.attributes, { price_to_in_usd: '1.02' });
  Object.assign(late.attributes, { price_from_in_usd: '0.5' });
  const { report } = await run({ deposits: 'none', override: url => url.pathname.includes('/pools/') && url.pathname.endsWith('trades/range')
    ? Response.json(page([early, late])) : undefined });
  const record = report.timeline.find(item => item.kind === 'observed_price_drawdown')!;
  assert.equal(record.at, late.attributes.block_timestamp);
  assert.equal(scope(report, 'Indexed token trade').fields.earlierObservedPriceUsd, '1.02');
  assert.equal(hypothesis(report, 1).result, 'not_observed');
});

test('tool whitelist, step, request and time limits prevent further network dispatch', async () => {
  await assert.rejects(runTool('constructor' as Tool, {} as Parameters<typeof runTool>[1]), /Unknown investigation tool/);
  const step = await run({}, { stepLimit: 2 });
  const low = await run({}, { caps: { ...limits, coingecko: 3 } });
  let time = now();
  const elapsed = await run({ override: () => { time += limits.durationMs + 1; return Response.json({}); } }, { clock: () => time });
  for (const [run, reason, requests] of [[step, 'step_budget', 2], [low, 'request_budget', 3], [elapsed, 'deadline', 1]] as const) {
    assert.equal(run.report.meta.stopReason, reason satisfies StopReason);
    assert.equal(run.calls.length, requests);
    assert.equal(run.report.state, 'partial');
  }
});

test('two consecutive observations without progress stop early and seeded runs are deterministic', async () => {
  const { report } = await run({ override: () => Response.json({}, { status: 500 }) });
  assert.equal(report.meta.stopReason, 'no_progress');
  assert.equal(report.trace.length, 2);
  const first = (await run()).report;
  const second = (await run()).report;
  assert.deepEqual(first, second);
});

test('expired credentials, no key and reflected error bodies produce safe degraded reports', async () => {
  const missing = await run({}, { key: '' });
  assert.equal(missing.calls.length, 0);
  assert.equal(missing.report.state, 'unavailable');
  const unauthorized = await run({ override: () => Response.json({ detail: key }, { status: 401 }) });
  assert.equal(unauthorized.report.state, 'unavailable');
  assert.equal(unauthorized.calls.length, 1);
  const reflected = await run({ override: () => Response.json({ detail: key }, { status: 500 }) });
  assert(!JSON.stringify(reflected.report).includes(key));
  const grant = await run({}, { accessExpiresAt: now() });
  assert.equal(grant.calls.length, 0);
  assert.equal(grant.report.state, 'unavailable');
  assert.equal(grant.report.evidence[0].sources[0].error?.code, 'access_expired');
});

test('HTTP JSON and NDJSON validate input and replay a shared investigation without duplicate requests', async () => {
  const mock = synthetic();
  const dependencies = services({ ...mock, key, now, cache: false });
  const handler = investigationHandler(createInvestigationService(dependencies), Date.now, localAdmission());
  const post = (address: string, accept = 'application/json', extra?: Record<string, string>) => handler(new Request('http://localhost/api/investigations',
    { method: 'POST', headers: { 'Content-Type': 'application/json', accept, ...extra }, body: JSON.stringify({ mint: address }) }));
  try {
    assert.equal((await post('not-a-mint')).status, 400);
    assert.equal((await post(mint, 'application/json', { origin: 'https://other.example' })).status, 400);
    assert.equal(mock.calls.length, 0);
    const [json, stream] = await Promise.all([post(mint), post(mint, 'application/x-ndjson')]);
    const report = await json.json();
    const events = (await stream.text()).trim().split('\n').map(line => JSON.parse(line));
    assert.equal(events[0].type, 'started');
    assert.equal(events[1].type, 'tool_started');
    assert.equal(events[2].type, 'step');
    assert.deepEqual(events.at(-1)?.report, report);
    assert.equal(mock.calls.length, report.meta.rpcRequests + report.meta.coingeckoRequests);
  } finally { dependencies.transport.close(); }
});

test('the sixth local API submission receives Retry-After and does not dispatch', async () => {
  const mock = synthetic({ deposits: 'none' });
  const dependencies = services({ ...mock, key, now, cache: false });
  const handler = investigationHandler(createInvestigationService(dependencies), now, localAdmission());
  const post = () => handler(new Request('http://localhost/api/investigations', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mint }) }));
  try {
    for (let index = 0; index < 5; index++) assert.equal((await post()).status, 200);
    const alreadyDispatched = mock.calls.length;
    const limited = await post();
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('Retry-After'), '60');
    assert.equal((await limited.json()).error.code, 'rate_limited');
    assert.equal(mock.calls.length, alreadyDispatched);
  } finally { dependencies.transport.close(); }
});

test('Next loopback alias accepts the actual browser origin only when it matches the direct host', async () => {
  const mock = synthetic({ deposits: 'none' });
  const deps = services({ ...mock, key, now, cache: false });
  const handler = investigationHandler(createInvestigationService(deps), now, localAdmission());
  const post = (origin: string, host: string) => handler(new Request('http://localhost:3000/api/investigations', { method: 'POST',
    headers: { 'content-type': 'application/json', origin, host }, body: JSON.stringify({ mint }) }));
  try {
    assert.equal((await post('http://outside.example:3000', 'outside.example:3000')).status, 400);
    assert.equal((await post('http://127.0.0.1:3001', '127.0.0.1:3001')).status, 400);
    assert.equal((await post('http://127.0.0.1:3000', 'outside.example:3000')).status, 400);
    for (const body of [JSON.stringify({ mint, pool }), JSON.stringify({ mint: 'x'.repeat(1024) })]) {
      const oversized = await handler(new Request('http://localhost:3000/api/investigations', { method: 'POST',
        headers: { 'content-type': 'application/json' }, body }));
      assert.equal(oversized.status, 400);
    }
    assert.equal(mock.calls.length, 0);
    assert.equal((await post('http://127.0.0.1:3000', '127.0.0.1:3000')).status, 200);
  } finally { deps.transport.close(); }
});

test('four distinct investigations fill the process ceiling while existing mints still coalesce', async () => {
  const mock = synthetic();
  const deps = services({ ...mock, key, now });
  const service = createInvestigationService(deps);
  const addresses = [...'STUVW'].map(suffix => '1'.repeat(31) + suffix);
  const active = addresses.slice(0, 4).map(address => service.start(address));
  try {
    assert.throws(() => service.start(addresses[4]));
    const shared = service.start(addresses[0]);
    assert.equal(shared.promise, active[0].promise);
    shared.unsubscribe();
    active.forEach(run => run.unsubscribe());
    assert((await Promise.all(active.map(run => run.promise))).every(report => report.meta.coingeckoRequests === 0));
  } finally { deps.transport.close(); }
});

test('cancelling one stream preserves shared work and cancelling the final stream aborts the provider request', async () => {
  const began = Promise.withResolvers<AbortSignal>();
  const stopped = Promise.withResolvers<void>();
  const deps = services({ key, now, fetch: async (_, init) => {
    const signal = init!.signal!;
    began.resolve(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => {
      stopped.resolve();
      reject(new Error('Aborted'));
    }, { once: true }));
  } });
  const handler = investigationHandler(createInvestigationService(deps), Date.now, localAdmission());
  const post = () => handler(new Request('http://localhost/api/investigations', { method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/x-ndjson' }, body: JSON.stringify({ mint }) }));
  try {
    const [first, second] = await Promise.all([post(), post()]);
    const signal = await began.promise;
    await first.body!.cancel();
    assert.equal(signal.aborted, false);
    await second.body!.cancel();
    await stopped.promise;
    assert.equal(signal.aborted, true);
  } finally { deps.transport.close(); }
});
