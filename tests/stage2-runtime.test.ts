import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investigationHandler } from '../src/server/handler.ts';
import { createAdmission } from '../src/server/admission.ts';
import { createInvestigationService, services } from '../src/server/service.ts';
import type { InvestigationEvent, Report } from '../src/shared/contract.ts';
import { accountInfo, extended, legacyProgram, mintBytes, permanentDelegate, token2022, tokenSupply } from './fixtures/mint.ts';
import { key, mint, now, synthetic } from './fixtures/synthetic.ts';

const post = (payload: unknown, accept = 'application/json') => new Request('http://localhost/api/investigations', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Accept: accept }, body: JSON.stringify(payload),
});

function runtime(extendedMint = false, credentials = key) {
  const supply = 18_446_744_073_709_551_615n;
  const data = mintBytes({ supply, mintAuthority: null, freezeAuthority: null });
  const mock = synthetic({ override: (_url, init) => {
    if (init?.method !== 'POST') return;
    const { method } = JSON.parse(String(init.body));
    if (method === 'getAccountInfo') return Response.json(accountInfo(700, extendedMint ? token2022 : legacyProgram,
      extendedMint ? extended(data, [permanentDelegate()]) : data));
    if (method === 'getTokenSupply') return Response.json(tokenSupply(701, String(supply - 1n), 6));
  } });
  const dependencies = services({ key: credentials, fetch: mock.fetch, now, cache: false });
  return { ...dependencies, handler: investigationHandler(createInvestigationService(dependencies), now,
    createAdmission({ mode: 'local', localBound: true, now })), mock };
}

test('mint-only and explicit standard reports agree and invalid profiles make no requests', async t => {
  const { handler, transport, mock } = runtime();
  t.after(() => transport.close());
  assert.equal((await handler(post({ mint, profile: 'constructor' }))).status, 400);
  assert.equal(mock.calls.length, 0);
  const [implicit, explicit] = await Promise.all([handler(post({ mint })), handler(post({ mint, profile: 'standard' }))]);
  const a = await implicit.json() as Report;
  assert.deepEqual(a, await explicit.json());
  assert.equal(a.meta.profile, undefined);
  assert(!a.trace.some(step => step.tool === 'mint_verification'));
});

test('Quick exposes independent SPL Token state even when CoinGecko credentials are missing', async t => {
  const { handler, transport } = runtime(false, '');
  t.after(() => transport.close());
  const response = await handler(post({ mint, profile: 'quick' }));
  assert.equal(response.status, 200);
  const report = await response.json() as Report;
  assert.equal(report.meta.profile, 'quick');
  assert.equal(report.meta.coingeckoRequests, 0);
  assert.equal(report.meta.rpcRequests, 1);
  const verification = report.findings?.find(finding => finding.id === 'mint-account');
  assert.equal(verification?.title, 'SPL Token mint verified');
  const evidence = report.evidence.find(item => item.id === verification?.evidenceIds[0]);
  assert.equal(evidence?.fields.supplyRaw, '18446744073709551615');
  assert.equal(evidence?.fields.mintAuthorityState, 'none');
  assert.equal(evidence?.fields.rpcSlot, 700);
});

test('Deep NDJSON streams Token-2022 verification and preserves both supply slots and exact conflicting values', async t => {
  const { handler, transport } = runtime(true);
  t.after(() => transport.close());
  const response = await handler(post({ mint, profile: 'deep' }, 'application/x-ndjson'));
  const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line) as InvestigationEvent);
  assert(events[0].type === 'started' && events[0].profile === 'deep');
  assert(events.slice(0, -1).some(event => event.type === 'findings' && event.update.findings.some(finding => finding.kind === 'token_capability')));
  const terminal = events.at(-1);
  assert(terminal?.type === 'report');
  const { report } = terminal;
  assert.equal(report.meta.profile, 'deep');
  const supply = report.evidence.find(item => item.scope.startsWith('Finalized token supply'));
  assert.equal(supply?.fields.crossCheckOutcome, 'different_slot_difference');
  assert.equal(supply?.fields.accountSlot, 700);
  assert.equal(supply?.fields.supplySlot, 701);
  assert.equal(supply?.fields.rpcSupplyRaw, '18446744073709551614');
  const reconciliation = report.evidence.find(item => item.scope.startsWith('Provider-reported versus'));
  assert.equal(reconciliation?.fields.observationOrder, 'unknown');
  assert.equal(reconciliation?.fields.providerObservationSlot, null);
});
