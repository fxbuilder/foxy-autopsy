import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investigate } from '../src/engine/investigate.ts';
import { liquidityCheck, resolveVerdict } from '../src/engine/verdict.ts';
import { consumeInvestigationStream, parseInvestigationEventLine } from '../src/lib/stream.ts';
import { buildFindings } from '../src/shared/findings.ts';
import type { InvestigationEvent, Report } from '../src/shared/contract.ts';
import { Budget } from '../src/providers/transport.ts';
import { createAdmission } from '../src/server/admission.ts';
import { investigationHandler } from '../src/server/handler.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import { creator, key, mint, now, page, rpcResult, signatures, single, synthetic, transfer, wallets } from './fixtures/synthetic.ts';
import type { Options } from './fixtures/synthetic.ts';

const denial = () => Response.json({ status: { error_message: 'Liquidity events are not tracked for this network or DEX.' } }, { status: 400 });
const activeMetadata = () => Response.json(single({ address: mint, symbol: 'SYNTH', developer_address: creator,
  mint_authority: 'yes', freeze_authority: 'yes', holders: { count: 50, distribution_percentage: { top_10: '0.0' } } }));
const post = () => new Request('http://localhost/api/investigations', { method: 'POST',
  headers: { accept: 'application/x-ndjson', 'content-type': 'application/json' }, body: JSON.stringify({ mint }) });
const handler = (deps: ReturnType<typeof services>) => investigationHandler(createInvestigationService(deps), deps.now,
  createAdmission({ mode: 'local', localBound: true, now: deps.now }));

async function offline(options: Options = {}) {
  const mock = synthetic(options);
  const deps = services({ ...mock, key, now });
  try { return await investigate({ id: 'm52', mint, ...deps, budget: new Budget(now) }); }
  finally { deps.transport.close(); }
}

test('only confirmed liquidity unavailability can be excluded, while errors and observed removals remain unresolved', async () => {
  for (const [name, response, availability, verdict] of [
    ['confirmed denial', denial(), 'unsupported', 'not_observed'],
    ['bad request', new Response('{}', { status: 400 }), 'unknown', 'insufficient_evidence'],
    ['not found', new Response('{}', { status: 404 }), 'unknown', 'insufficient_evidence'],
    ['forbidden', new Response('{}', { status: 403 }), 'unknown', 'insufficient_evidence'],
    ['removal', Response.json(page([{ id: 'remove', attributes: { kind: 'remove', tx_hash: signatures[0], block_timestamp: '2026-05-12T00:01:00Z' } }])),
      'supported', 'insufficient_evidence'],
  ] as const) {
    const report = await offline({ deposits: 'none', override: url => url.pathname.endsWith('/liquidity_events') ? response : undefined });
    assert.equal(report.hypotheses[1].availability, availability, name);
    assert.equal(report.hypotheses[1].result, 'insufficient_evidence', name);
    assert.equal(report.verdict.result, verdict, name);
    assert.equal(report.state, 'partial', name);
    if (name === 'confirmed denial') {
      assert.equal(report.evidence.find(item => item.scope.startsWith('Removal events'))?.factStatus, 'UNKNOWN');
      assert(report.findings?.some(finding => finding.id === 'liquidity-gap' && finding.verification === 'coverage_gap'));
    }
  }
});

test('not applicable requires explicit token state, and excluded-only or unsupported inputs cannot produce a negative', async () => {
  const noData = await offline({ override: () => new Response('{}', { status: 404 }) });
  assert.equal(noData.verdict.result, 'insufficient_evidence');
  assert(!noData.evidence.some(item => item.factStatus === 'ABSENT'));
  assert.equal(resolveVerdict(noData.hypotheses.map(check => ({ ...check, availability: 'unsupported' })), { stop: 'converged' }).result,
    'insufficient_evidence');
  const ungraduated = await offline({ override: url => url.pathname.endsWith('/info')
    ? Response.json(single({ address: mint, launchpad_details: { completed: false } })) : undefined });
  const metadata = ungraduated.evidence[0];
  assert.equal(liquidityCheck(metadata).availability, 'not_applicable');
  assert.equal(liquidityCheck({ ...metadata, fields: { ...metadata.fields, migrationCompleted: null } }).availability, 'unknown');
  assert.equal(resolveVerdict(ungraduated.hypotheses, { metadata, stop: 'converged' }).result, 'insufficient_evidence');
});

test('authority and holder findings survive an unresolved verdict with provider-only provenance', async () => {
  const report = await offline({ deposits: 'none', override: url => url.pathname.endsWith('/info') ? activeMetadata()
    : url.pathname.endsWith('/liquidity_events') ? denial() : undefined });
  assert.equal(report.verdict.result, 'insufficient_evidence');
  const authorities = report.findings?.filter(finding => finding.kind.endsWith('_authority'));
  assert.deepEqual(authorities?.map(finding => finding.title), ['Active mint authority', 'Active freeze authority']);
  assert(authorities?.every(finding => finding.verification === 'provider_reported' && finding.sources.join() === 'coingecko' && finding.action.kind === 'evidence'));
  assert(report.findings?.some(finding => finding.kind === 'holder_concentration' && finding.limitations.some(note => /zero top-ten/.test(note))));
  const tinyShare = report.evidence.map(item => item.scope.startsWith('Current provider-reported holder count')
    ? { ...item, fields: { ...item.fields, top10SupplyPercentage: '4e-380' } } : item);
  const tinyFinding = buildFindings(tinyShare).findings.find(finding => finding.kind === 'holder_concentration');
  assert.match(tinyFinding?.explanation ?? '', /4e-380%/);
  assert(!tinyFinding?.limitations.some(note => /zero top-ten/.test(note)));
});

test('successful sampled RPC deposits, multisigners and ranked overlap remain visible independently of verdict', async () => {
  const positive = await offline({ override: url => url.pathname.endsWith('/liquidity_events') ? denial() : undefined });
  assert.equal(positive.verdict.result, 'pattern_observed');
  assert.equal(positive.verdict.pattern, 'H3_coordinated_deposits');
  for (const kind of ['verified_deposit', 'multi_signer', 'ranked_overlap']) assert(positive.findings?.some(item => item.kind === kind));
  const unresolved = await offline({ override: url => url.pathname.endsWith('/top_traders') ? new Response('{}', { status: 404 }) : undefined });
  assert.equal(unresolved.verdict.result, 'insufficient_evidence');
  assert(unresolved.findings?.some(finding => finding.kind === 'verified_deposit' && finding.verification === 'rpc_verified'));
  assert(!unresolved.findings?.some(finding => finding.kind === 'ranked_overlap'));
  const shortenedFeed = positive.evidence.map(item => item.scope.startsWith('Provider-indexed inbound')
    ? { ...item, scopeComplete: false, coverage: 'Partial' as const } : item);
  const depositGap = buildFindings(shortenedFeed, positive.hypotheses, true).findings.find(finding => finding.id === 'deposit-gap');
  assert(depositGap?.evidenceIds.includes(shortenedFeed.find(item => item.scope.startsWith('Provider-indexed inbound'))!.id));
});

test('a supported preliminary finding is delivered before another tool completes and replay stops at expiry', async () => {
  const held = Promise.withResolvers<Response>();
  const clock = { value: now() };
  const cutoff = clock.value + 10_000;
  const mock = synthetic({ override: url => url.pathname.endsWith('/info') ? activeMetadata()
    : url.pathname.endsWith('/pools') ? held.promise : undefined });
  const deps = services({ ...mock, key, now: () => clock.value, accessExpiresAt: cutoff });
  const route = handler(deps);
  try {
    const response = await route(post());
    const read = response.body!.getReader();
    const decode = (value?: Uint8Array) => parseInvestigationEventLine(new TextDecoder().decode(value));
    let next = decode((await read.read()).value);
    assert(next?.type === 'started');
    do { next = decode((await read.read()).value); } while (next && next.type !== 'findings');
    assert(next?.type === 'findings');
    assert(next.update.findings.some(item => item.kind === 'mint_authority'));
    assert.equal(next.phase, 'provisional');
    const replay = await route(post());
    clock.value = cutoff;
    const expired: InvestigationEvent[] = (await replay.text()).trim().split('\n').map(line => JSON.parse(line));
    assert.equal(expired.length, 1);
    assert(expired[0].type === 'report');
    assert.deepEqual(expired[0].report.findings, []);
    assert.equal(expired[0].report.evidence[0].sources[0].error?.code, 'access_expired');
    const end = decode((await read.read()).value);
    assert(end?.type === 'report');
    assert.deepEqual(end.report.findings, []);
    await read.cancel();
  } finally { held.resolve(Response.json({ data: [] })); deps.transport.close(); }
});

test('the first RPC finding can stream while a later signature is pending and cancellation ends provider work', async () => {
  const pendingRpc = Promise.withResolvers<void>();
  const rpcCancelled = Promise.withResolvers<void>();
  const candidates = wallets.slice(0, 3).map((_, i) => transfer(i));
  const mock = synthetic({ override: (url, init) => {
    if (url.pathname.endsWith('/transfers')) return Response.json(page(candidates));
    if (url.hostname !== 'api.mainnet-beta.solana.com') return;
    const signature = JSON.parse(String(init?.body)).params[0];
    const i = signatures.indexOf(signature);
    if (i === 2) {
      pendingRpc.resolve();
      return new Promise<Response>(resolve => init?.signal?.addEventListener('abort', () => {
        rpcCancelled.resolve();
        resolve(Response.json(rpcResult(signature, [wallets[i]], false)));
      }, { once: true }));
    }
    return Response.json(rpcResult(signature, [wallets[i]], false));
  } });
  const deps = services({ ...mock, key, now });
  try {
    const response = await handler(deps)(post());
    const reader = response.body!.getReader();
    let event: InvestigationEvent | null = null;
    do {
      const next = await reader.read();
      assert(!next.done);
      event = parseInvestigationEventLine(new TextDecoder().decode(next.value));
      assert(event?.type !== 'report');
    } while (event?.type !== 'findings' || !event.update.findings.some(finding => finding.verification === 'rpc_verified'));
    await pendingRpc.promise;
    await reader.cancel();
    await rpcCancelled.promise;
    assert.equal(mock.calls.filter(path => path.endsWith('/trades/range')).length, 0);
  } finally { deps.transport.close(); }
});

test('the stream accepts replacement and empty retraction snapshots and rejects missing or cross-mint proof', async () => {
  const report = await offline({ deposits: 'none', override: url => url.pathname.endsWith('/info') ? activeMetadata() : undefined });
  const update = buildFindings(report.evidence);
  const start = { type: 'started', id: report.id, mint, state: 'running' };
  const frame = { type: 'findings', id: report.id, phase: 'provisional', update } as const;
  const malformed = { ...frame, update: { ...frame.update, evidence: [] } };
  assert.equal(parseInvestigationEventLine(JSON.stringify(malformed)), null);
  const wrongMint = { ...frame, update: { ...update, evidence: update.evidence.map(item => ({ ...item, entity: { ...item.entity, mint: wallets[0] } })) } };
  const retract = { ...frame, update: { findings: [], evidence: [] } };
  const lines = [start, { ...frame, id: 'other-run' }, wrongMint, frame, retract, { type: 'report', id: report.id, report }];
  const receipts: number[] = [];
  const result = await consumeInvestigationStream({ mint, signal: new AbortController().signal,
    fetchImpl: async () => new Response(lines.map(line => JSON.stringify(line)).join('\n') + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } }),
    onEvent: event => { if (event.type === 'findings') receipts.push(event.update.findings.length); } });
  assert.deepEqual(receipts, [update.findings.length, 0]);
  assert.equal((result.report as Report).id, report.id);
});
