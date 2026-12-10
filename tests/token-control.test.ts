import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investigate } from '../src/engine/investigate.ts';
import { profiles } from '../src/engine/scheduler.ts';
import { checkSupply, compareAuthority } from '../src/engine/token-control.ts';
import { decodeMintAccount } from '../src/providers/token-mint.ts';
import { SolanaRpc } from '../src/providers/solana-rpc.ts';
import { Budget, DailyBudget, Transport, limits } from '../src/providers/transport.ts';
import { services } from '../src/server/service.ts';
import type { InvestigationEvent, Report } from '../src/shared/contract.ts';
import { accountInfo, extended, keyOf, legacyProgram, mintBytes, permanentDelegate, tlv, token2022, tokenSupply, transferFee, transferHook } from './fixtures/mint.ts';
import { creator, key, mint, now, single, synthetic } from './fixtures/synthetic.ts';

const rpcHost = 'api.mainnet-beta.solana.com';
const info = (mintAuthority: 'yes' | 'no', freezeAuthority: 'yes' | 'no') => () => Response.json(single({ address: mint, symbol: 'SYNTH',
  developer_address: creator, mint_authority: mintAuthority, freeze_authority: freezeAuthority }));

type Plan = { account?: () => Response; supply?: () => Response; info?: () => Response };
async function run(plan: Plan, profile: 'standard' | 'deep' = 'deep') {
  const methods: string[] = [];
  const mock = synthetic({ override: (url, init) => {
    if (url.hostname === rpcHost) {
      const method = JSON.parse(String(init?.body)).method as string;
      methods.push(method);
      if (method === 'getAccountInfo' && plan.account) return plan.account();
      if (method === 'getTokenSupply' && plan.supply) return plan.supply();
    }
    if (url.pathname.endsWith('/info') && plan.info) return plan.info();
  } });
  const deps = services({ key, fetch: mock.fetch, now, cache: false });
  const events: InvestigationEvent[] = [];
  try {
    const report = await investigate({ id: 'd1', mint, ...deps, profile, emit: event => events.push(event),
      budget: new Budget(deps.now, profiles[profile].caps) });
    return { report, events, methods };
  } finally { deps.transport.close(); }
}
const respond = (body: unknown, status = 200) => () => Response.json(body, { status });
const scope = (report: Report, prefix: string) => report.evidence.find(item => item.scope.startsWith(prefix));
const finding = (report: Report, id: string) => report.findings?.find(item => item.id === id);

test('decodes a valid legacy SPL mint with exact u64 supply, decimals and optional authorities', () => {
  const decoded = decodeMintAccount(legacyProgram, mintBytes({ supply: 18_446_744_073_709_551_615n, decimals: 9, freezeAuthority: null }));
  assert(decoded.ok);
  assert.equal(decoded.supplyRaw, '18446744073709551615');
  assert.equal(decoded.decimals, 9);
  assert.deepEqual(decoded.mintAuthority, { state: 'active', address: keyOf(7) });
  assert.deepEqual(decoded.freezeAuthority, { state: 'none' });
  assert.equal(decoded.layout, 'base_82');
  assert.equal(decoded.extensionStatus, 'none');
});

test('decodes Token-2022 base and extended mints without assuming extensions follow byte 82', () => {
  const plain = decodeMintAccount(token2022, mintBytes());
  assert(plain.ok && plain.layout === 'base_82' && plain.program === 'token_2022');
  const data = extended(mintBytes(), [permanentDelegate(), transferHook(), transferFee()]);
  const decoded = decodeMintAccount(token2022, data);
  assert(decoded.ok);
  assert.equal(decoded.extensionStatus, 'decoded');
  assert.deepEqual(decoded.extensions.map(entry => entry.name), ['PermanentDelegate', 'TransferHook', 'TransferFeeConfig']);
  assert.equal(decoded.extensions[0].details.delegate, keyOf(9));
  assert.equal(decoded.extensions[1].details.programId, keyOf(4));
  assert.equal(decoded.extensions[2].details.newerBasisPoints, 250);
  assert.equal(decoded.extensions[2].details.newerMaximumFeeRaw, '9000');
  assert(!decodeMintAccount(legacyProgram, data).ok);
});

test('rejects wrong owners, non-mint accounts and invalid layouts', () => {
  const failure = (owner: string, data: Uint8Array) => { const result = decodeMintAccount(owner, data); return result.ok ? 'ok' : result.reason; };
  assert.equal(failure(keyOf(1), mintBytes()), 'wrong_owner');
  assert.equal(failure(legacyProgram, new Uint8Array(165)), 'not_a_token_mint');
  assert.equal(failure(legacyProgram, new Uint8Array(355)), 'not_a_token_mint');
  assert.equal(failure(token2022, extended(mintBytes(), [], 2)), 'not_a_token_mint');
  assert.equal(failure(legacyProgram, mintBytes().subarray(0, 81)), 'invalid_layout');
  assert.equal(failure(token2022, new Uint8Array(100)), 'invalid_layout');
  assert.equal(failure(legacyProgram, mintBytes({ mintTag: 2 })), 'invalid_layout');
  assert.equal(failure(legacyProgram, mintBytes({ freezeTag: 7 })), 'invalid_layout');
  assert.equal(failure(legacyProgram, mintBytes({ init: 2 })), 'invalid_layout');
  assert.equal(failure(legacyProgram, mintBytes({ init: 0 })), 'uninitialized_mint');
  assert.equal(failure(token2022, extended(mintBytes(), [], 0)), 'invalid_layout');
  const padded = extended(mintBytes(), []);
  padded[100] = 1;
  assert.equal(failure(token2022, padded), 'invalid_layout');
});

test('malformed TLV records leave the base mint valid but mark extensions unverified', () => {
  const overrun = extended(mintBytes(), [permanentDelegate().subarray(0, 20)]);
  const truncated = extended(mintBytes(), [new Uint8Array([12, 0])]);
  const duplicate = extended(mintBytes(), [permanentDelegate(), permanentDelegate()]);
  const wrongLength = extended(mintBytes(), [tlv(12, new Uint8Array(31))]);
  for (const data of [overrun, truncated, duplicate, wrongLength]) {
    const decoded = decodeMintAccount(token2022, data);
    assert(decoded.ok);
    assert.equal(decoded.extensionStatus, 'malformed');
    assert.equal(decoded.supplyRaw, '1000000');
  }
});

test('unknown and uninterpreted extensions are disclosed explicitly', () => {
  const decoded = decodeMintAccount(token2022, extended(mintBytes(), [tlv(10, new Uint8Array(52)), tlv(999, new Uint8Array(3)), permanentDelegate()]));
  assert(decoded.ok);
  assert.equal(decoded.extensionStatus, 'partial');
  assert.deepEqual(decoded.extensions.map(entry => entry.support), ['recognized_not_interpreted', 'unknown', 'decoded']);
});

test('supply cross-check treats same-slot disagreement as conflict and cross-slot supply change as timing', () => {
  const account = { slot: 100, state: 'present' as const, owner: token2022, decode: decodeMintAccount(token2022, mintBytes({ supply: 5n })) };
  assert.equal(checkSupply(account, { slot: 100, amountRaw: '5', decimals: 6 }).outcome, 'matched');
  assert.equal(checkSupply(account, { slot: 100, amountRaw: '6', decimals: 6 }).outcome, 'conflict');
  assert.equal(checkSupply(account, { slot: 101, amountRaw: '4', decimals: 6 }).outcome, 'different_slot_difference');
  assert.equal(checkSupply(account, { slot: 101, amountRaw: '5', decimals: 9 }).outcome, 'conflict');
});

test('authority comparison separates contradiction, possible timing and absent evidence', () => {
  assert.equal(compareAuthority('no', 'active'), 'contradiction');
  assert.equal(compareAuthority('yes', 'none'), 'possible_timing_difference');
  assert.equal(compareAuthority('yes', 'active'), 'agree');
  assert.equal(compareAuthority(null, 'none'), 'provider_not_reported');
  assert.equal(compareAuthority('no', 'unknown'), 'rpc_unverified');
});

test('agreeing provider and RPC state yields cross-referenced findings and streams them before the report', async () => {
  const { report, events, methods } = await run({ info: info('yes', 'yes'), account: respond(accountInfo(500, legacyProgram, mintBytes())) });
  assert.equal(finding(report, 'mint-authority')?.verification, 'cross_referenced');
  assert.equal(finding(report, 'freeze-authority')?.verification, 'cross_referenced');
  assert.equal(finding(report, 'control-discrepancy'), undefined);
  assert.equal(scope(report, 'Finalized Solana mint')?.fields.rpcSlot, 500);
  assert.deepEqual(methods.filter(method => method === 'getTokenSupply'), []);
  assert.equal(report.meta.profile, 'deep');
  assert.equal(report.meta.methodVersion, '1.4.0');
  const firstFinding = events.findIndex(event => event.type === 'findings' && event.update.findings.some(item => item.id === 'mint-authority' && item.verification === 'cross_referenced'));
  const stepAt = events.findIndex(event => event.type === 'step' && event.trace.tool === 'mint_verification');
  assert(firstFinding >= 0 && firstFinding < stepAt);
});

test('a provider "no" against an active RPC authority is a contradiction with both observations preserved', async () => {
  const { report } = await run({ info: info('no', 'no'), account: respond(accountInfo(500, legacyProgram, mintBytes())) });
  assert.equal(finding(report, 'mint-authority')?.verification, 'rpc_verified');
  const discrepancy = finding(report, 'control-discrepancy');
  assert.equal(discrepancy?.kind, 'source_discrepancy');
  assert.match(discrepancy!.title, /conflict/);
  const recon = scope(report, 'Provider-reported versus')!;
  assert.equal(recon.fields.providerMintAuthority, 'no');
  assert.equal(recon.fields.rpcMintAuthorityState, 'active');
  assert.equal(recon.fields.mintAuthorityComparison, 'contradiction');
  assert(recon.sources.some(source => source.provider === 'coingecko') && recon.sources.some(source => source.provider === 'solana_rpc'));
});

test('a provider "yes" against no RPC authority is a possible timing difference, never an active finding', async () => {
  const { report } = await run({ info: info('yes', 'yes'), account: respond(accountInfo(500, legacyProgram, mintBytes({ mintAuthority: null, freezeAuthority: null }))) });
  assert.equal(finding(report, 'mint-authority'), undefined);
  assert.match(finding(report, 'control-discrepancy')!.title, /differ/);
  assert.equal(scope(report, 'Finalized Solana mint')?.fields.mintAuthorityState, 'none');
});

test('failed RPC leaves authorities unknown, not absent, and keeps provider-only provenance', async () => {
  const { report } = await run({ info: info('yes', 'no'), account: () => new Response('{}', { status: 500 }) });
  const control = scope(report, 'Finalized Solana mint')!;
  assert.equal(control.factStatus, 'UNKNOWN');
  assert.equal(control.fields.mintAuthorityState, undefined);
  assert.equal(finding(report, 'mint-authority')?.verification, 'provider_reported');
  assert.equal(finding(report, 'control-gap')?.verification, 'coverage_gap');
});

test('a wrong program owner is never decoded as a token', async () => {
  const { report } = await run({ account: respond(accountInfo(500, keyOf(1), mintBytes())) });
  const control = scope(report, 'Finalized Solana mint')!;
  assert.equal(control.factStatus, 'UNKNOWN');
  assert.equal(control.fields.verificationOutcome, 'wrong_program_owner');
  assert.equal(control.fields.supplyRaw, undefined);
  assert(finding(report, 'control-gap'));
});

test('Token-2022 capabilities are verified with a same-slot supply cross-check; a conflict withholds control values', async () => {
  const data = extended(mintBytes({ supply: 42n }), [permanentDelegate(), transferHook()]);
  const ok = await run({ account: respond(accountInfo(600, token2022, data)), supply: respond(tokenSupply(600, '42', 6)) });
  assert(ok.methods.includes('getTokenSupply'));
  assert.equal(scope(ok.report, 'Finalized token supply')?.fields.crossCheckOutcome, 'matched');
  assert.match(finding(ok.report, 'token-capabilities')!.explanation, /permanent delegate/);
  const bad = await run({ account: respond(accountInfo(600, token2022, data)), supply: respond(tokenSupply(600, '43', 6)) });
  const control = scope(bad.report, 'Finalized Solana mint')!;
  assert.equal(control.factStatus, 'UNKNOWN');
  assert.equal(control.fields.verificationOutcome, 'decoder_supply_conflict');
  assert.equal(finding(bad.report, 'token-capabilities'), undefined);
});

test('partially interpreted extensions produce an explicit verification gap', async () => {
  const data = extended(mintBytes(), [tlv(999, new Uint8Array(2))]);
  const { report } = await run({ account: respond(accountInfo(600, token2022, data)), supply: respond(tokenSupply(600, '1000000', 6)) });
  assert.match(finding(report, 'control-gap')!.title, /not fully verified/);
});

test('the standard profile is unchanged and makes no mint-account request', async () => {
  const { report, methods } = await run({}, 'standard');
  assert(!methods.includes('getAccountInfo'));
  assert.equal(report.meta.profile, undefined);
  assert.equal(report.meta.methodVersion, '1.3.0');
  assert(!report.trace.some(step => step.tool === 'mint_verification'));
});

function adapter(fetch: typeof globalThis.fetch, options: Partial<Transport['options']> = {}) {
  const transport = new Transport({ fetch, secret: key, daily: new DailyBudget(20, now), now, ...options });
  return { transport, rpc: new SolanaRpc(transport, 0) };
}

test('cancellation and grant expiry stop mint lookups before any fetch', async t => {
  let calls = 0;
  const fetch = async () => { calls++; return Response.json(accountInfo(1, legacyProgram, mintBytes())); };
  const first = adapter(fetch);
  const second = adapter(fetch, { accessExpiresAt: now() - 1 });
  t.after(() => { first.transport.close(); second.transport.close(); });
  const control = new AbortController();
  control.abort();
  assert.equal((await first.rpc.getMintAccount(mint, new Budget(now, limits, control.signal))).source.error?.code, 'timeout');
  assert.equal((await second.rpc.getMintAccount(mint, new Budget(now))).source.error?.code, 'access_expired');
  assert.equal(calls, 0);
});

test('every mint and supply attempt is reserved against the durable quota and denial blocks dispatch', async t => {
  let reserved = 0;
  let allow = true;
  let calls = 0;
  const quota = { reserve: () => { reserved++; return allow ? { allowed: true as const, expiresAt: now() + 60_000 } : { allowed: false as const, retryAt: '2026-05-16T00:00:00.000Z' }; } };
  const { rpc, transport } = adapter(async (_, init) => {
    calls++;
    return Response.json(JSON.parse(String(init?.body)).method === 'getAccountInfo' ? accountInfo(1, token2022, mintBytes()) : tokenSupply(1, '1000000', 6));
  }, { quota });
  t.after(() => transport.close());
  const budget = new Budget(now);
  assert((await rpc.getMintAccount(mint, budget)).value);
  assert((await rpc.getTokenSupply(mint, budget)).value);
  assert.equal(reserved, 2);
  allow = false;
  assert.equal((await rpc.getMintAccount(mint, new Budget(now))).source.error?.code, 'quota_exhausted');
  assert.equal(calls, 2);
});
