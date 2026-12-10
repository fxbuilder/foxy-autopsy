import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { evidenceFactory } from '../src/engine/evidence.ts';
import { createAdmission, localListenConfigured } from '../src/server/admission.ts';
import { investigationHandler } from '../src/server/handler.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import { SYNTHETIC_STRESS_CASE } from '../src/lib/synthetic-cases.ts';
import type { InvestigationEvent, Report } from '../src/shared/contract.ts';
import { key, mint, now, synthetic } from './fixtures/synthetic.ts';
import { CoinGecko } from '../src/providers/coingecko.ts';
import { Budget, DailyBudget, Transport } from '../src/providers/transport.ts';

const rawRequest = (stream: boolean, address = mint, signal?: AbortSignal) => new Request('http://127.0.0.1:3000/api/investigations', {
  method: 'POST', headers: { 'content-type': 'application/json', accept: stream ? 'application/x-ndjson' : 'application/json' },
  body: JSON.stringify({ mint: address }), signal,
});

function assertExpired(report: Report) {
  assert.equal(report.state, 'unavailable');
  assert.equal(report.symbol, null);
  assert.equal(report.evidence.length, 1);
  assert.equal(report.evidence[0].sources[0].error?.code, 'access_expired');
  assert.deepEqual(report.trace, []);
  assert.deepEqual(report.graph, { nodes: [], edges: [] });
}

test('explicit local mode requires a verified loopback listener, regardless of spoofed request headers', () => {
  assert.equal(localListenConfigured(['start', '--hostname', '127.0.0.1']), true);
  assert.equal(localListenConfigured(['start', '--hostname=::1']), true);
  for (const args of [['start'], ['start', '--hostname', '0.0.0.0'], ['start', '--hostname', 'localhost'],
    ['start', '--', '--hostname', '127.0.0.1'], ['start', '-H', '0.0.0.0', '--hostname', '127.0.0.1']]) {
    assert.equal(localListenConfigured(args), false);
  }
  const spoof = new Request('http://attacker.invalid/api/investigations', {
    headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': 'localhost:3000' },
  });
  for (const mode of ['', 'invalid', 'local', 'public-single']) {
    const admission = createAdmission({ mode, localBound: false, ingressKey: '', publicOrigin: '' });
    assert('rejection' in admission(spoof));
    assert('rejection' in admission(rawRequest(false)));
  }
  assert('rejection' in createAdmission({ mode: 'local', localBound: true })(spoof));
  assert('release' in createAdmission({ mode: 'local', localBound: true })(rawRequest(false)));
});

test('live route rejects demonstration mints, wallet addresses and signatures before work', async () => {
  const mock = synthetic();
  const deps = services({ ...mock, key, now });
  try {
    const report = SYNTHETIC_STRESS_CASE.report;
    const handle = investigationHandler(createInvestigationService(deps), now, createAdmission({ mode: 'local', localBound: true }));
    for (const example of [report.mint, report.creator!.address, report.graph.nodes[2].address, report.transactions![0].signature]) {
      assert.equal((await handle(rawRequest(false, example))).status, 400);
    }
    assert.equal(mock.calls.length, 0);
  } finally { deps.transport.close(); }
});

test('pre-cutoff joins replay, while exactly-at-cutoff joins and pending JSON/NDJSON return sanitized evidence', async () => {
  let clock = now();
  const cutoff = clock + 20_000;
  const awaitingPool = Promise.withResolvers<void>();
  const releasePool = Promise.withResolvers<Response>();
  const mock = synthetic({ override(url) {
    if (url.pathname.endsWith('/pools')) { awaitingPool.resolve(); return releasePool.promise; }
  } });
  const deps = services({ ...mock, key, now: () => clock, accessExpiresAt: cutoff });
  const service = createInvestigationService(deps);
  const handle = investigationHandler(service, deps.now, createAdmission({ mode: 'local', localBound: true }));
  try {
    const stream = await handle(rawRequest(true));
    const json = handle(rawRequest(false));
    await awaitingPool.promise;
    const before: InvestigationEvent[] = [];
    clock = cutoff - 1;
    const attached = service.start(mint, event => before.push(event));
    assert(before.some(event => event.type === 'step'));
    const upstreamBefore = mock.calls.length;
    clock = cutoff;
    const after: InvestigationEvent[] = [];
    const refused = service.start(mint, event => after.push(event));
    assert.deepEqual(after, []);
    assertExpired(await refused.promise);
    assertExpired(await attached.promise);
    assertExpired(await (await json).json());
    const wire = (await stream.text()).trim().split('\n').map(line => JSON.parse(line) as InvestigationEvent);
    assert.equal(wire.length, 1);
    assert(wire[0].type === 'report');
    assertExpired(wire[0].report);
    releasePool.resolve(Response.json({ data: [] }));
    clock = cutoff + 1;
    assertExpired(await (await handle(rawRequest(false))).json());
    assert.equal(mock.calls.length, upstreamBefore);
  } finally { releasePool.resolve(Response.json({ data: [] })); deps.transport.close(); }
});

test('an unconsumed completed stream discards its terminal report at the cutoff', async () => {
  let clock = now();
  const deps = services({ ...synthetic(), key, now: () => clock, accessExpiresAt: clock + 20_000 });
  const service = createInvestigationService(deps);
  const handle = investigationHandler(service, deps.now, createAdmission({ mode: 'local', localBound: true }));
  try {
    const stream = await handle(rawRequest(true));
    assert.equal((await service.start(mint).promise).verdict.result, 'pattern_observed');
    clock = deps.accessExpiresAt;
    const event = JSON.parse((await stream.text()).trim()) as InvestigationEvent;
    assert(event.type === 'report');
    assertExpired(event.report);
  } finally { deps.transport.close(); }
});

test('the evidence factory refuses negative claims with any failed source', () => {
  const make = evidenceFactory('audit');
  const ok = { provider: 'coingecko' as const, endpoint: 'sample', params: {}, retrievedAt: new Date(now()).toISOString(), cached: false };
  const bad = { ...ok, error: { code: 'unsupported' as const } };
  const fields = { entity: { mint }, observationWindow: null, scope: 'sample', scopeComplete: true, coverage: 'Sufficient' as const,
    method: 'sample', fields: {}, limitations: [] };
  assert.throws(() => make({ ...fields, factStatus: 'ABSENT', sources: [ok, bad] }));
  assert.throws(() => make({ ...fields, factStatus: 'FOUND', sources: [bad] }));
  assert.equal(make({ ...fields, factStatus: 'ABSENT', sources: [ok] }).factStatus, 'ABSENT');
});

test('aborted JSON releases its public admission lease before unrelated subscribers finish', async () => {
  const secret = 'test-only proxy secret for lease regression';
  const time = now();
  const client = 'a'.repeat(64);
  const expiry = time / 1000 + 30;
  const mac = createHmac('sha256', secret).update(`foxy:investigation:v1:${expiry}:${client}`).digest('hex');
  const pools = Promise.withResolvers<Response>();
  const reachedPools = Promise.withResolvers<void>();
  const mock = synthetic({ override(url) { if (url.pathname.endsWith('/pools')) { reachedPools.resolve(); return pools.promise; } } });
  const deps = services({ ...mock, key, now });
  const handle = investigationHandler(createInvestigationService(deps), now,
    createAdmission({ now, mode: 'public-single', publicOrigin: 'https://audit.invalid', ingressKey: secret }));
  const post = (stream: boolean, signal?: AbortSignal) => {
    const request = rawRequest(stream, mint, signal);
    request.headers.set('x-foxy-client-proof', `v1.${expiry}.${client}.${mac}`);
    return handle(request);
  };
  try {
    const controller = new AbortController();
    const json = post(false, controller.signal);
    await reachedPools.promise;
    const initialStream = await post(true);
    assert.equal(initialStream.status, 200);
    assert.equal((await post(true)).status, 429);
    controller.abort();
    const replacement = await post(true);
    assert.equal(replacement.status, 200);
    pools.resolve(Response.json({ data: [] }));
    await Promise.all([json, initialStream.text(), replacement.text()]);
  } finally { pools.resolve(Response.json({ data: [] })); deps.transport.close(); }
});

test('crossing the cutoff during Retry-After prevents the next provider attempt', async () => {
  const cutoff = now() + 1000;
  let time = cutoff - 1;
  const clock = () => time;
  const daily = new DailyBudget(10, clock);
  const transport = new Transport({ secret: key, daily, now: clock, accessExpiresAt: cutoff, random: () => 0,
    fetch: async () => new Response('{}', { status: 429 }), wait: async () => { time = cutoff; } });
  try {
    const cg = new CoinGecko(transport, { live: 0, metadata: 0 });
    const result = await cg.call('ping', undefined, {}, new Budget(clock));
    assert.equal(result.source.error?.code, 'access_expired');
    assert.equal(daily.used, 1);
  } finally { transport.close(); }
});
