import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { renameSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces } from 'node:os';
import { acceptAgreementOn, fixtureState, startProduction, requestOn, investigateOn, eventsFrom, waitFor } from './fixtures/production-http.mjs';
import { mint, pool, quote } from './fixtures/synthetic.ts';

const stateRun = async (t, mode, config, quota) => {
  const state = fixtureState(quota);
  let app;
  t.after(async () => { try { await app?.stop(); } finally { state.close(); } });
  app = await startProduction(state, mode, config);
  return { state, app };
};

test('replicated startup fails and an unavailable database leaves only synthetic access', { timeout: 30_000 }, async t => {
  const state = fixtureState();
  let app;
  t.after(async () => { try { await app?.stop(); } finally { state.close(); } });
  await assert.rejects(startProduction(state, 'normal', { mode: 'public-replicated' }), /Production startup exited/);
  renameSync(state.quotaEnv.FOXY_QUOTA_DB, state.quotaEnv.FOXY_QUOTA_DB + '.offline');
  app = await startProduction(state, 'normal', { health: 503 });
  const home = await requestOn(app.base, '/');
  assert.equal(home.statusCode, 200);
  home.resume();
  const attempt = await investigateOn(app.base);
  assert.equal(attempt.statusCode, 503);
  attempt.resume();
  assert(!state.events().some(item => item.event === 'attempt'));
});

test('production legal pages stay public and live routes require same-origin agreement before any dispatch', { timeout: 30_000 }, async t => {
  const { state, app } = await stateRun(t, 'normal', { skipAgreement: true });
  const body = JSON.stringify({ mint });
  for (const path of ['/terms', '/privacy']) {
    const response = await requestOn(app.base, path);
    assert.equal(response.statusCode, 200);
    let markup = '';
    for await (const chunk of response) markup += chunk;
    assert.match(markup, /Synthetic fixture operator/);
    assert.match(markup, /href="\/terms"/);
    assert.match(markup, /href="\/privacy"/);
  }
  for (const path of ['/api/investigations', '/api/lifecycle']) {
    const response = await requestOn(app.base, path, { method: 'POST', body,
      headers: { 'Content-Type': 'application/json', Origin: app.base, Cookie: 'foxy_live_agreement=fabricated' } });
    assert.equal(response.statusCode, 403);
    response.resume();
  }
  assert.equal(state.events().filter(item => item.event === 'attempt').length, 0);
  const cookie = await acceptAgreementOn(app.base);
  const forwarded = await requestOn(app.base, '/api/lifecycle', { method: 'POST', body,
    headers: { 'Content-Type': 'application/json', Origin: app.base, Cookie: `other=discarded; ${cookie}` } });
  assert.equal(forwarded.statusCode, 200);
  forwarded.resume();
  const duplicate = await requestOn(app.base, '/api/lifecycle', { method: 'POST', body,
    headers: { 'Content-Type': 'application/json', Origin: app.base, Cookie: `${cookie}; ${cookie}` } });
  assert.equal(duplicate.statusCode, 403);
  duplicate.resume();
  const connectionCookie = await requestOn(app.base, '/api/lifecycle', { method: 'POST', body,
    headers: { 'Content-Type': 'application/json', Origin: app.base, Cookie: cookie, Connection: 'cookie' } });
  assert.equal(connectionCookie.statusCode, 403);
  connectionCookie.resume();
  const inv = await investigateOn(app.base, { Cookie: cookie }, 'quick');
  const terminal = await eventsFrom(inv).find('report');
  assert.equal(terminal.data.report.meta.profile, 'quick');
});

test('production rejects live agreement issuance and provider routes until adoption', { timeout: 30_000 }, async t => {
  const { app, state } = await stateRun(t, 'normal', { skipAgreement: true, env: { FOXY_LEGAL_ADOPTED_VERSION: '' } });
  const page = await requestOn(app.base, '/privacy');
  assert.equal(page.statusCode, 200);
  let markup = '';
  for await (const chunk of page) markup += chunk;
  assert.match(markup, /Live investigations are closed/);
  for (const path of ['/api/legal/acceptance', '/api/investigations', '/api/lifecycle']) {
    const response = await requestOn(app.base, path, { method: 'POST', body: '{}',
      headers: { 'Content-Type': 'application/json', Origin: app.base } });
    assert.equal(response.statusCode, 503);
    response.resume();
  }
  assert.equal(state.events().filter(item => item.event === 'attempt').length, 0);
});

test('production TLS ingress streams a finding before the terminal report, meters retry and serves minimal health', { timeout: 30_000 }, async t => {
  const { state, app } = await stateRun(t, 'retry');
  const health = await requestOn(app.base, '/api/health');
  assert.equal(health.statusCode, 200);
  const body = [];
  for await (const part of health) body.push(part);
  assert.deepEqual(JSON.parse(Buffer.concat(body)), { status: 'ok' });
  const bodyJson = JSON.stringify({ mint });
  const directOrigin = await globalThis.fetch('http://127.0.0.1:' + app.originPort + '/api/investigations', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: app.base }, body: bodyJson,
  });
  assert.equal(directOrigin.status, 403);
  await directOrigin.body.cancel();
  const addresses = Object.values(networkInterfaces()).flat().filter(item => item?.family === 'IPv4' && !item.internal);
  for (const endpoint of addresses) await new Promise((resolve, reject) => {
    const socket = createConnection({ host: endpoint.address, port: app.originPort });
    socket.once('connect', () => { socket.destroy(); reject(new Error('Origin accepted a non-loopback connection')); });
    socket.once('error', resolve);
    socket.setTimeout(800, () => { socket.destroy(); resolve(); });
  });
  const foreign = await investigateOn(app.base, { Origin: 'https://foreign.example' });
  assert.equal(foreign.statusCode, 400);
  foreign.resume();
  const wrongHost = await investigateOn(app.base, { Host: 'foreign.example' });
  assert.equal(wrongHost.statusCode, 400);
  wrongHost.resume();
  assert(!state.events().some(item => item.event === 'attempt'));

  const response = await investigateOn(app.base);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-type'], /^application\/x-ndjson/);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['content-encoding'], undefined);
  const stream = eventsFrom(response);
  const first = await stream.find('started');
  const finding = await stream.find('findings');
  assert(finding.data.update.findings.some(item => item.kind === 'mint_authority'));
  const terminal = await stream.find('report');
  assert(finding.at - first.at > 10 && terminal.at - finding.at > 100);
  assert(terminal.data.report.findings.some(item => item.verification === 'rpc_verified'));
  const attempts = state.events().filter(item => item.event === 'attempt');
  assert.equal(attempts.filter(item => item.step === 'info').length, 2);
  assert.equal(terminal.data.report.meta.coingeckoRequests, attempts.filter(item => item.provider === 'cg').length);
  assert.equal(terminal.data.report.meta.rpcRequests, attempts.filter(item => item.provider === 'rpc').length);
  assert(!app.diagnostics().includes('offline-fixture-provider-key'));
  console.log('Synthetic ingress timing ms', { firstToFinding: finding.at - first.at, findingToReport: terminal.at - finding.at });
});

test('client abort and disconnect propagate through HTTPS and release admission leases', { timeout: 30_000 }, async t => {
  const { state, app } = await stateRun(t, 'hold');
  const first = await investigateOn(app.base);
  const a = eventsFrom(first);
  const active = await a.find('findings');
  await waitFor(() => state.events().some(event => event.event === 'attempt' && event.step === 'pools'));
  const second = await investigateOn(app.base, { 'X-Forwarded-For': '203.0.113.7' });
  const b = eventsFrom(second);
  assert.equal((await b.find('findings')).data.id, active.data.id);
  const denied = await investigateOn(app.base, { 'X-Forwarded-For': '203.0.113.8', 'X-Foxy-Client-Proof': 'client-supplied' });
  assert.equal(denied.statusCode, 429);
  denied.resume();
  first.destroy();
  await waitFor(a.ended);
  await setTimeout(250);
  assert(!state.events().some(event => event.event === 'cancel' && event.step === 'pools'));
  second.destroy();
  await waitFor(() => state.events().some(event => event.event === 'cancel' && event.step === 'pools'));
  const replacement = await investigateOn(app.base);
  const c = eventsFrom(replacement);
  assert.notEqual((await c.find('started')).data.id, active.data.id);
  replacement.destroy();
});

test('grant cutoff stops an active stream and prevents expired findings replay', { timeout: 37_000 }, async t => {
  const { state, app } = await stateRun(t, 'expiry', { expiryMs: 13_000 });
  const response = await investigateOn(app.base);
  const stream = eventsFrom(response);
  const finding = await stream.find('findings');
  assert(finding.at < Date.parse(app.expiresAt));
  const terminal = await stream.find('report', 17_000);
  assert.equal(terminal.data.report.state, 'unavailable');
  assert.equal(terminal.data.report.evidence[0].sources[0].error.code, 'access_expired');
  await waitFor(() => state.events().some(item => item.event === 'cancel' && item.at >= Date.parse(app.expiresAt) - 50));
  const count = state.events().filter(item => item.event === 'attempt').length;
  const next = await investigateOn(app.base);
  const repeat = eventsFrom(next);
  const report = await repeat.find('report');
  assert.equal(report.data.report.evidence[0].sources[0].error.code, 'access_expired');
  assert.equal(report.data.report.findings.length, 0);
  assert(!repeat.lines.some(item => item.data.type === 'findings'));
  assert.equal(state.events().filter(item => item.event === 'attempt').length, count);
});

test('interrupting the production origin drops the stream and preserves charged attempts through restart', { timeout: 40_000 }, async t => {
  const state = fixtureState('2');
  let app;
  t.after(async () => { try { await app?.stop(); } finally { state.close(); } });
  app = await startProduction(state, 'hold');
  const response = await investigateOn(app.base);
  const stream = eventsFrom(response);
  await stream.find('findings');
  await waitFor(() => state.events().filter(item => item.event === 'attempt').length === 2);
  await app.stop();
  await waitFor(stream.ended);
  assert(!stream.lines.some(item => item.data.type === 'report'));
  app = await startProduction(state, 'normal');
  const repeat = await investigateOn(app.base);
  const restarted = eventsFrom(repeat);
  const terminal = await restarted.find('report');
  assert.equal(terminal.data.report.meta.coingeckoRequests, 0);
  assert.equal(terminal.data.report.meta.stopReason, 'request_budget');
  assert(terminal.data.report.evidence.some(item => item.sources.some(source => source.error?.code === 'quota_exhausted' && source.error.retryAt)));
  assert.equal(state.events().filter(item => item.event === 'attempt').length, 2);
});

test('a long investigation stays progressive and respects the production execution deadline', { timeout: 65_000 }, async t => {
  const { state, app } = await stateRun(t, 'deadline');
  const start = Date.now();
  const response = await investigateOn(app.base);
  const stream = eventsFrom(response);
  assert((await stream.find('started')).at - start < 5000);
  const early = await stream.find('findings', 12_000);
  const terminal = await stream.find('report', 48_000);
  assert(terminal.at - early.at > 20_000);
  assert(terminal.at - start >= 43_000 && terminal.at - start < 52_000);
  assert.equal(terminal.data.report.meta.stopReason, 'deadline');
  const peaks = Object.fromEntries(['edge', 'origin'].map(component => {
    const samples = state.events().filter(item => item.event === 'usage' && item.component === component);
    return [component, { peakMiB: Math.ceil(Math.max(...samples.map(item => item.maxRSS)) / 1024),
      cpuMs: Math.max(...samples.map(item => item.cpuMs)) }];
  }));
  console.log('Synthetic 45-second execution', { completedMs: terminal.at - start, ...peaks });
});

test('production Quick streams Token-2022 and lifecycle only dispatches candles for its report', { timeout: 30_000 }, async t => {
  const { state, app } = await stateRun(t, 'token2022');
  const track = () => state.events().filter(item => item.event === 'attempt');
  const lifecycle = async payload => {
    const response = await requestOn(app.base, '/api/lifecycle', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: app.base, Cookie: app.agreementCookie }, body: JSON.stringify(payload) });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    const chunks = [];
    for await (const chunk of response) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks));
  };
  assert.equal((await lifecycle({ mint })).state, 'restart_required');
  assert.equal(track().length, 0);
  const response = await investigateOn(app.base, {}, 'quick');
  const stream = eventsFrom(response);
  const report = (await stream.find('report')).data.report;
  assert.equal(report.meta.profile, 'quick');
  assert(report.findings.some(finding => finding.title === 'Token-2022 mint verified'));
  const before = track().length;
  const series = await lifecycle({ mint, reportId: report.id, timeframe: 'day', limit: 500, currency: 'quote' });
  assert.equal(series.reportId, report.id);
  assert.equal(series.pool?.address, pool);
  assert.equal(series.price?.denomination.address, quote);
  assert.equal(series.candles[0]?.open, '0.000000012345678901234567');
  assert(series.markers.some(marker => marker.placement === 'in_candle'));
  assert.deepEqual(track().slice(before).map(({ provider, step }) => [provider, step]), [['cg', 'day']]);
});

test('production delivers incident markers and exact capital from bounded investigation attempts', { timeout: 30_000 }, async t => {
  const { state, app } = await stateRun(t, 'incident');
  const stream = eventsFrom(await investigateOn(app.base));
  const { report } = (await stream.find('report')).data;
  assert.equal(report.hypotheses[1].result, 'pattern_observed');
  assert.equal(report.liquidity.observedRemovalVolumeUsd, '1.000000000000000001');
  assert.equal(report.liquidity.events[0].dexOperationVerification, 'unverified');
  assert.equal(report.capital.assets[0].inflowRaw, '400');
  assert.equal(report.capital.assets[0].netRaw, null);
  const attempts = state.events().filter(item => item.event === 'attempt');
  const rpc = attempts.filter(item => item.provider === 'rpc');
  assert(rpc.length >= 2);
  const gaps = rpc.slice(1).map((item, index) => item.dispatchMs - rpc[index].dispatchMs);
  assert(gaps.every(gap => gap >= 1100), `Production RPC fetch-start gaps in ms ${gaps.join(', ')}`);
  console.log('Minimum mocked production RPC fetch-start gap', Math.min(...gaps).toFixed(3), 'ms');
  const before = attempts.length;
  const response = await requestOn(app.base, '/api/lifecycle', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: app.base, Cookie: app.agreementCookie }, body: JSON.stringify({ mint, reportId: report.id, timeframe: 'day', limit: 500 }) });
  assert.equal(response.statusCode, 200);
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  const result = JSON.parse(Buffer.concat(chunks));
  assert.equal(result.incidentMetrics.sample, 'partial');
  assert(result.markers.some(marker => marker.reference?.kind === 'liquidity_event'));
  assert(result.markers.some(marker => marker.reference?.kind === 'capital_transaction'));
  assert.deepEqual(state.events().filter(item => item.event === 'attempt').slice(before).map(item => item.step), ['day']);
});
