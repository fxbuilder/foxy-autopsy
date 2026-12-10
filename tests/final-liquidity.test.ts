import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investigate } from '../src/engine/investigate.ts';
import { Budget } from '../src/providers/transport.ts';
import { createAdmission } from '../src/server/admission.ts';
import { investigationHandler } from '../src/server/handler.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import type { InvestigationEvent } from '../src/shared/contract.ts';
import { creation, creator, key, mint, now, observedAt, page, pool, poolResult, quote, signatures, synthetic } from './fixtures/synthetic.ts';

type Reply = (url: URL) => Response;
const row = (id: string, changes: Record<string, unknown> = {}) => ({
  id, type: 'liquidity_event', attributes: { tx_hash: signatures[0], block_number: 123, block_timestamp: observedAt, kind: 'remove',
    tx_from_address: creator, base_token_address: mint, quote_token_address: quote, base_token_amount: '18446744073709.551615',
    quote_token_amount: '0.000000000001', base_token_price_in_usd: '1e-12', quote_token_price_in_usd: '100.25',
    volume_in_usd: '10.000000000000000001', ...changes },
});

async function run(reply: Reply, options: { dex?: string; time?: string; deposits?: 'none' | 'multi' } = {}) {
  const seen: URL[] = [];
  const mock = synthetic({ deposits: options.deposits ?? 'none', override: url => {
    if (url.pathname.endsWith('/liquidity_events')) { seen.push(url); return reply(url); }
    if (!options.dex && !options.time || !url.pathname.endsWith('/pools')) return;
    const [venue] = poolResult.data;
    return Response.json({ data: [{ attributes: { ...venue.attributes, pool_created_at: options.time ?? creation },
      relationships: { ...venue.relationships, dex: { data: { id: options.dex ?? 'pumpswap' } } } }] });
  } });
  const deps = services({ ...mock, key, now, cache: false });
  try { return { report: await investigate({ ...deps, id: 'liquidity', mint, budget: new Budget(now) }), seen }; }
  finally { deps.transport.close(); }
}

test('liquidity endpoint validates its own limits and opaque cursors without changing trade pagination', async t => {
  const mock = synthetic();
  const deps = services({ ...mock, key, now, cache: false });
  t.after(() => deps.transport.close());
  const budget = new Budget(now);
  for (const per_page of [-1, 0, 1.5, 51, 300]) {
    const result = await deps.cg.call('liquidity', pool, { per_page }, budget);
    assert.equal(result.source.error?.code, 'invalid_parameters');
  }
  for (const cursor of ['', 'bad cursor', 'x'.repeat(4097)]) {
    assert.equal((await deps.cg.call('liquidity', pool, { per_page: 50, cursor }, budget)).source.error?.code, 'invalid_cursor');
  }
  assert.equal((await deps.cg.call('liquidity', pool, { volume_in_usd_greater_than: 0 }, budget)).source.error?.code, 'invalid_parameters');
  assert.equal(mock.calls.length, 0);
  for (const per_page of [1, 50]) assert((await deps.cg.call('liquidity', pool, { per_page }, budget)).value);
  assert((await deps.cg.call('poolTradeRange', pool, { from: creation, to: observedAt, per_page: 300 }, budget)).value);
});

test('positive H2 preserves documented rows and deduplicates by event ID across pages, not signature', async () => {
  const { report, seen } = await run(url => Response.json(url.searchParams.has('cursor') ? page([row('one'), row('two')])
    : page([row('one')], 'opaque+/=')));
  assert.deepEqual(seen.map(url => [url.searchParams.get('kind'), url.searchParams.get('per_page'), url.searchParams.get('cursor')]),
    [['remove', '50', null], ['remove', '50', 'opaque+/=']]);
  assert(seen.every(url => url.pathname.endsWith('/solana/pools/' + pool + '/liquidity_events')));
  assert.equal(report.hypotheses[1].result, 'pattern_observed');
  assert.equal(report.verdict.pattern, 'H2_liquidity_withdrawal');
  assert.match(report.verdict.summary, /Creator responsibility.*unverified/);
  const liquidity = report.liquidity!;
  assert.equal(liquidity.coverage.status, 'complete');
  assert.equal(liquidity.observedRemovalVolumeUsd, '20.000000000000000002');
  assert.deepEqual(liquidity.events.map(event => [event.id, event.signature, event.page]), [['one', signatures[0], 1], ['two', signatures[0], 2]]);
  const [first] = liquidity.events;
  assert.equal(first.reportedSender, creator);
  assert.equal(first.baseMint, mint);
  assert.equal(first.quoteMint, quote);
  assert.equal(first.baseAmount, '18446744073709.551615');
  assert.equal(first.quoteAmount, '0.000000000001');
  assert.equal(first.basePriceUsd, '1e-12');
  assert.equal(first.quotePriceUsd, '100.25');
  assert.equal(first.blockNumber, 123);
  assert.equal(first.transactionConfirmation, 'unverified');
  assert.equal(first.dexOperationVerification, 'unverified');
  assert(report.findings?.some(item => item.kind === 'liquidity_removal' && item.verification === 'provider_reported' &&
    item.evidenceIds.includes(first.evidenceIds[0])));
  assert(!JSON.stringify(report).includes('opaque+/='));
});

test('each valid removal reaches NDJSON and the final report exactly once per snapshot across both schedulers', async t => {
  for (const [profile, dex] of [['standard', 'pumpswap'], ['deep', 'pumpswap'], ['deep', 'meteora-damm-v2']] as const) {
    const mock = synthetic({ deposits: 'none', override: url => {
      if (url.pathname.endsWith('/pools')) {
        const [venue] = poolResult.data;
        return Response.json({ data: [{ ...venue, relationships: { ...venue.relationships, dex: { data: { id: dex } } } }] });
      }
      if (!url.pathname.endsWith('/liquidity_events')) return;
      return Response.json(url.searchParams.has('cursor') ? page([row('second'), row('first')]) : page([row('first')], 'next'));
    } });
    const deps = services({ ...mock, key, now, cache: false });
    t.after(() => deps.transport.close());
    const handle = investigationHandler(createInvestigationService(deps), deps.now, createAdmission({ mode: 'local', localBound: true, now }));
    const response = await handle(new Request('http://localhost/api/investigations', { method: 'POST',
      headers: { accept: 'application/x-ndjson', 'content-type': 'application/json' }, body: JSON.stringify({ mint, profile }) }));
    assert.equal(response.status, 200);
    const events: InvestigationEvent[] = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    const reportFrame = events.at(-1);
    assert(reportFrame?.type === 'report', profile);
    const { report } = reportFrame;
    assert.equal(report.liquidity?.dex, dex);
    assert.equal(report.liquidity?.coverage.status, 'complete');
    const expectedIds = report.liquidity!.events.map(event => event.evidenceIds[0]);
    assert.deepEqual(report.liquidity!.events.map(event => event.id), ['first', 'second']);
    const final = report.findings!.find(finding => finding.id === 'liquidity-removal');
    assert.deepEqual(final?.evidenceIds, [...expectedIds, report.liquidity!.evidenceIds[0]]);
    const snapshots = events.filter(event => event.type === 'findings').filter(event => event.update.findings.some(item => item.id === final?.id));
    assert(snapshots.length > 0, profile);
    for (const { update } of snapshots) {
      assert.deepEqual(update.findings.find(finding => finding.id === final?.id)?.evidenceIds, final?.evidenceIds);
      const removals = update.evidence.filter(item => item.scope === 'Provider-indexed pool liquidity removal event');
      assert.deepEqual(removals, expectedIds.map(id => report.evidence.find(item => item.id === id)));
    }
    const trace = events.find(event => event.type === 'step' && event.trace.tool === 'liquidity_events');
    assert(trace?.type === 'step');
    assert.deepEqual(trace.trace.evidenceIds, [report.liquidity!.evidenceIds[0], ...expectedIds]);
  }
});

test('nullable amounts stay unknown and existing transaction proof does not promote DEX semantics', async () => {
  const { report } = await run(() => Response.json(page([row('unknown', { base_token_amount: null, quote_token_amount: null, volume_in_usd: null })])),
    { deposits: 'multi' });
  assert.equal(report.hypotheses[1].result, 'pattern_observed');
  assert.equal(report.verdict.pattern, 'H3_coordinated_deposits');
  assert.equal(report.liquidity?.observedRemovalVolumeUsd, null);
  const [event] = report.liquidity!.events;
  assert.equal(event.baseAmount, null);
  assert.equal(event.quoteAmount, null);
  assert.equal(event.transactionConfirmation, 'finalized_success');
  assert.equal(event.dexOperationVerification, 'unverified');
  assert(event.evidenceIds.some(id => report.evidence.some(item => item.id === id && item.sources.some(source => source.provider === 'solana_rpc'))));
});

test('absence requires coverage of the supported DEX, history and complete usable page scope', async () => {
  const cases = [
    [undefined, undefined, page([]), 'complete', 'not_observed', undefined],
    ['meteora-damm-v2', undefined, page([]), 'complete', 'not_observed', undefined],
    ['meteora', undefined, page([]), 'partial', 'insufficient_evidence', 'dex_outside_documentation'],
    ['meteora-damm-v2-copy', undefined, page([]), 'partial', 'insufficient_evidence', 'dex_outside_documentation'],
    ['pumpswap-copy', undefined, page([]), 'partial', 'insufficient_evidence', 'dex_outside_documentation'],
    ['orca', undefined, page([]), 'partial', 'insufficient_evidence', 'dex_outside_documentation'],
    [undefined, '2026-04-30T00:00:00Z', page([]), 'partial', 'insufficient_evidence', 'history_unavailable'],
    [undefined, undefined, { data: [] }, 'partial', 'insufficient_evidence', 'incomplete_pagination'],
    [undefined, undefined, page([row('other', { pool_address: creator })]), 'partial', 'insufficient_evidence', 'filtered_rows'],
    [undefined, undefined, page([row('add', { kind: 'add' })]), 'partial', 'insufficient_evidence', 'filtered_rows'],
    [undefined, undefined, page([row('wrong-token', { base_token_address: quote })]), 'partial', 'insufficient_evidence', 'filtered_rows'],
    [undefined, undefined, page([row('window-end', { block_timestamp: '2026-05-13T00:00:00Z' })]), 'partial', 'insufficient_evidence', 'filtered_rows'],
    [undefined, undefined, page([row('bad', { tx_hash: 'non-signature' })]), 'partial', 'insufficient_evidence', 'malformed_rows'],
    [undefined, undefined, page([row('same'), row('same', { volume_in_usd: '99' })]), 'partial', 'insufficient_evidence', 'conflicting_event_ids'],
  ] as const;
  for (const [dex, time, payload, coverage, result, issue] of cases) {
    const { report } = await run(() => Response.json(payload), { dex, time });
    assert.equal(report.liquidity?.coverage.status, coverage, issue);
    assert.equal(report.hypotheses[1].result, result, issue);
    assert.equal(report.liquidity?.observedRemovalVolumeUsd, coverage === 'complete' ? '0' : null);
    if (issue) assert(report.liquidity?.coverage.issues.includes(issue), issue);
    if (issue === 'dex_outside_documentation') assert.equal(report.hypotheses[1].availability, 'unknown', dex);
  }
});

test('the exact Meteora capability cannot establish absence when scope evidence is incomplete', async () => {
  for (const [reply, time, coverage, issue] of [
    [() => Response.json(page([])), '2026-04-30T00:00:00Z', 'partial', 'history_unavailable'],
    [() => Response.json(page([row('wrong-pool', { pool_address: creator })])), undefined, 'partial', 'filtered_rows'],
    [() => Response.json(page([], 'next')), undefined, 'partial', 'invalid_cursor'],
    [() => Response.json({ error: 'not tracked for this network or DEX' }, { status: 400 }), undefined, 'unsupported', 'unsupported'],
  ] as const) {
    const { report } = await run(reply, { dex: 'meteora-damm-v2', time });
    assert.equal(report.liquidity?.coverage.status, coverage);
    assert(report.liquidity?.coverage.issues.includes(issue));
    assert.equal(report.liquidity?.observedRemovalVolumeUsd, null);
    assert.equal(report.hypotheses[1].result, 'insufficient_evidence');
  }
});

test('unsupported, generic rejection, expired cursors and incomplete pagination stay distinct and bounded', async () => {
  const cases = [
    [() => Response.json({ error: 'not tracked for this network or DEX' }, { status: 400 }), 1, 'unsupported'],
    [() => Response.json({}, { status: 400 }), 1, 'provider_failure'],
    [() => Response.json({ error: 'per_page must be between 1 and 50' }, { status: 400 }), 1, 'invalid_parameters'],
    [(url: URL) => url.searchParams.has('cursor') ? Response.json({ error: 'expired cursor' }, { status: 400 }) : Response.json(page([row('one')], 'next')),
      2, 'invalid_cursor'],
    [() => Response.json(page([], 'repeated')), 2, 'invalid_cursor'],
    [() => Response.json(page([], 'space inside')), 1, 'invalid_cursor'],
    [(url: URL) => Response.json(page([], url.searchParams.has('cursor') ? 'third' : 'second')), 2, 'incomplete_pagination'],
    [() => Response.json({}, { status: 502 }), 1, 'provider_failure'],
  ] as const;
  for (const [reply, count, issue] of cases) {
    const { report, seen } = await run(reply);
    assert.equal(seen.length, count, issue);
    assert(report.liquidity?.coverage.issues.includes(issue), issue);
    if (issue === 'provider_failure') assert(report.evidence.some(item => item.sources.some(source =>
      source.endpoint.endsWith('/liquidity_events') && source.error?.code === 'http_error')));
    assert.notEqual(report.hypotheses[1].result, 'not_observed');
    if (report.liquidity?.events.length) {
      assert.equal(report.hypotheses[1].result, 'pattern_observed');
      assert.equal(report.liquidity.coverage.status, 'partial');
    }
  }
});
