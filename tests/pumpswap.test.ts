import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateReport } from '../src/engine/evidence.ts';
import { lifecycleContext } from '../src/engine/lifecycle.ts';
import { profiles, toolRegistry } from '../src/engine/scheduler.ts';
import { buildExecutiveSummary } from '../src/lib/executive-summary.ts';
import { buildLiquidityIntelligence, vaultShare } from '../src/lib/liquidity.ts';
import { parseInvestigationEventLine } from '../src/lib/stream.ts';
import { SYNTHETIC_PUMPSWAP } from '../src/lib/synthetic-cases.ts';
import { buildSyntheticLifecycle } from '../src/lib/synthetic-lifecycle.ts';
import { DEFAULT_LIFECYCLE_QUERY } from '../src/lib/lifecycle-client.ts';
import { encodeBase58, systemProgram } from '../src/shared/solana.ts';
import { fixture, instructionData, replayReport, simulate } from './fixtures/pumpswap.ts';

test('Deep binds one finalized withdraw, LP burn and two exact SPL deltas to the indexed event and its trace', async () => {
  const { check, report, events, requests } = await simulate();
  assert(check && check.factStatus === 'FOUND' && check.scopeComplete);
  const [event] = report.liquidity!.events;
  assert.equal(report.state, 'completed');
  assert.equal(report.meta.methodVersion, '1.5.0');
  assert.equal(event.dexOperationVerification, 'pumpswap_withdraw');
  assert.equal(event.transactionConfirmation, 'finalized_success');
  assert.equal(event.verification, 'provider_reported');
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], { method: 'getTransaction', params: [event.signature,
    { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }], id: 1, jsonrpc: '2.0' });
  assert.equal(check.fields.lpBurnedRaw, '250000');
  assert.equal(check.fields.userSigner, event.reportedSender);
  assert.equal(check.fields.baseWithdrawnRaw, '9007199254740993');
  assert.equal(check.fields.baseDecimals, 6);
  assert.equal(check.fields.baseVaultFraction, '9007199254740993 / 36028797018963972');
  assert.equal(vaultShare(check.fields.baseWithdrawnRaw, check.fields.baseBeforeRaw), '25%');
  assert.equal(vaultShare('1', '3'), '1 / 3');
  assert.equal(vaultShare('1', '0'), 'Unknown');
  assert.equal(check.fields.baseAfterRaw, '27021597764222979');
  assert.equal(check.fields.quoteMint, 'So11111111111111111111111111111111111111112');
  assert.equal(check.fields.quoteDecimals, 9);
  assert.equal(check.fields.quoteVaultFraction, '1250000000 / 5000000000');
  assert.deepEqual([check.fields.burnInstruction, check.fields.baseInstruction, check.fields.quoteInstruction], ['1.0', '1.1', '1.2']);
  assert.equal(report.capital?.transfers.length, 0);
  assert.equal(report.graph.edges.length, 0);
  assert.equal(report.hypotheses[1].result, 'pattern_observed');
  assert.match(report.verdict.summary, /Creator responsibility remains unverified/);
  assert.equal(event.evidenceIds.length, 2);
  assert.equal(event.evidenceIds[1], check.id);
  assert(report.trace.at(-1)?.basisEvidenceIds?.includes(event.evidenceIds[0]));
  assert.deepEqual(report.trace.at(-1)?.evidenceIds, [check.id]);
  assert.equal(report.trace.at(-1)?.revisions[0].pattern, 'H2_liquidity_withdrawal');
  assert.equal(report.meta.objectives?.at(-1)?.status, 'resolved');
  assert.deepEqual(lifecycleContext(report).markers.find(m => m.reference?.id === event.id)?.evidenceIds, event.evidenceIds);
  assert.equal(buildLiquidityIntelligence(report).nativeDexVerificationAvailable, true);
  assert.equal(buildExecutiveSummary(report, true, null).liquidity.verifiedCount, 1);
  const transitions = events.filter(e => e.type === 'findings').flatMap(e => e.update.findings.filter(f => f.id === 'liquidity-removal'));
  assert.deepEqual(transitions.map(item => item.verification), ['provider_reported', 'cross_referenced']);
  assert(event.evidenceIds.every(id => transitions[1].evidenceIds.includes(id)));
  assert(events.every(e => parseInvestigationEventLine(JSON.stringify(e))));
  assert(!JSON.stringify(report).includes('preTokenBalances'));
  event.evidenceIds.pop();
  assert.throws(() => validateReport(report), /Missing withdrawal proof/);
});

test('offline case is reproducible from injected transports and opens the same synthetic lifecycle references', async () => {
  const { report, events } = SYNTHETIC_PUMPSWAP;
  assert.deepEqual(report, await replayReport());
  assert.equal(report.meta.rpcRequests + report.meta.coingeckoRequests, 0);
  assert(events.every(event => parseInvestigationEventLine(JSON.stringify(event))));
  assert.deepEqual(buildSyntheticLifecycle(report, DEFAULT_LIFECYCLE_QUERY).markers.find(m => m.reference?.kind === 'liquidity_event')?.evidenceIds,
    report.liquidity!.events[0].evidenceIds);
});

type Input = ReturnType<typeof fixture>;
const negatives: [string, (f: Input) => void][] = [
  ['swap with identical vault deltas', f => { f.withdraw.data = instructionData('buy'); }],
  ['fee collection', f => { f.withdraw.data = instructionData('collect_coin_creator_fee'); }],
  ['wrong DEX program', f => { f.withdraw.programId = systemProgram; }],
  ['wrong pool', f => { f.withdraw.accounts[0] = f.withdraw.accounts[1]; }],
  ['wrong vault order', f => { f.withdraw.accounts.splice(9, 2, ...f.withdraw.accounts.slice(9, 11).reverse()); }],
  ['unrelated balance owner', f => { f.meta.preTokenBalances[0].owner = f.withdraw.accounts[2]; }],
  ['post balance reassigned', f => { f.meta.postTokenBalances[0].owner = f.withdraw.accounts[2]; }],
  ['incorrect recipient account', f => { f.baseMove.parsed.info.destination = f.withdraw.accounts[7]; }],
  ['failed transaction', f => { f.meta.err = { InstructionError: [1, 'InvalidArgument'] }; }],
  ['null transaction', f => { f.rpc.result = null; }],
  ['missing metadata', f => { f.rpc.result = { ...f.result, meta: null }; }],
  ['missing post balance', f => { f.meta.postTokenBalances.pop(); }],
  ['duplicate account index', f => { f.meta.preTokenBalances[1].accountIndex = f.meta.preTokenBalances[0].accountIndex; }],
  ['unsupported instruction layout', f => { f.withdraw.data += '1'; }],
  ['unsupported transaction version', f => { f.result.version = 1; }],
  ['mixed outer operations', f => { f.message.instructions.push(f.withdraw); }],
  ['misbound inner group', f => { f.group.index = 0; }],
  ['nested CPI', f => { f.quoteMove.stackHeight = 3; }],
  ['unrelated inner action', f => { f.group.instructions.splice(3, 1, f.quoteMove); }],
  ['missing LP burn', f => { f.group.instructions.shift(); }],
  ['LP amount off by one', f => { f.burn.parsed.info.amount = '250001'; }],
  ['unrecognized event CPI', f => { f.log.data = f.withdraw.data; }],
  ['conflicting event reserves despite matching deltas', f => {
    f.meta.preTokenBalances[1].uiTokenAmount.amount = '5000000001';
    f.meta.postTokenBalances[1].uiTokenAmount.amount = '3750000001';
  }],
  ['provider amount off by one raw unit above safe integer range', f => { f.event.attributes.base_token_amount = '9007199254.740992'; }],
  ['sub-raw precision discrepancy', f => { f.event.attributes.quote_token_amount = '1.250000000000000001'; }],
  ['wrong sender', f => { f.event.attributes.tx_from_address = f.withdraw.accounts[0]; }],
  ['wrong tx signature', f => { f.result.transaction.signatures[0] = '1'.repeat(63) + 'K'; }],
  ['wrong slot', f => { f.result.slot++; }],
  ['wrong time', f => { f.result.blockTime++; }],
  ['wrong transfer decimals', f => { f.baseMove.parsed.info.tokenAmount.decimals++; }],
  ['unsigned user', f => { f.message.accountKeys[0].signer = false; }],
  ['invalid raw u64', f => { f.meta.preTokenBalances[0].uiTokenAmount.amount = '18446744073709551616'; }],
  ['native SOL substituted for wrapped SOL', f => { f.quoteMove.programId = systemProgram; }],
  ['wrong quote credit', f => { f.meta.postTokenBalances[3].uiTokenAmount.amount = '1'; }],
];
for (const [label, change] of negatives) test('PumpSwap remains UNKNOWN for ' + label, async () => {
  const f = fixture();
  change(f);
  const { check, report } = await simulate(f);
  assert.equal(check?.factStatus, 'UNKNOWN');
  assert.equal(report.liquidity?.events[0].dexOperationVerification, 'unverified');
  assert.equal(report.hypotheses[1].result, 'pattern_observed');
  assert.equal(report.findings?.find(item => item.kind === 'liquidity_removal')?.verification, 'provider_reported');
  assert.equal(report.meta.objectives?.at(-1)?.status, 'unresolved');
  assert.equal(report.state, 'partial');
  assert(!check?.fields.baseVaultFraction);
});

test('equivalent decimal notation and exact duplicate resource IDs retain one event and one signature lookup', async () => {
  const f = fixture();
  f.event.attributes.quote_token_amount = '125e-2';
  f.rows.push(structuredClone(f.event));
  f.group.instructions.pop();
  const { check, requests, report } = await simulate(f);
  assert.equal(report.liquidity?.events.length, 1);
  assert.equal(check?.factStatus, 'FOUND');
  assert.equal(requests.filter(r => r.method === 'getTransaction').length, 1);
});

test('ambiguous signature, conflicting ID, unsupported DEX and incomplete input do not dispatch proof requests', async () => {
  const changes: ((f: Input) => void)[] = [
    f => f.rows.push({ ...f.event, id: 'another' }),
    f => f.rows.push({ ...f.event, attributes: { ...f.event.attributes, block_number: 456 } }),
    f => { f.dex = 'meteora-damm-v2'; }, f => { f.dex = 'pumpswap-other'; },
    f => { Reflect.deleteProperty(f.event.attributes, 'base_token_amount'); },
    f => { f.event.attributes.quote_token_address = systemProgram; },
  ];
  for (const change of changes) {
    const f = fixture();
    change(f);
    const { check, report, requests } = await simulate(f);
    assert(!check);
    assert(!requests.some(r => r.method === 'getTransaction'));
    assert(report.liquidity?.events.every(e => e.dexOperationVerification === 'unverified'));
    assert.equal(report.meta.objectives?.at(-1)?.reason, 'evidence_gate');
  }
});

test('only the earliest eligible event is attempted, with no fallback on disagreement', async () => {
  const f = fixture();
  f.rows.unshift({ ...f.event, id: 'later', attributes: { ...f.event.attributes, tx_hash: '1'.repeat(63) + 'A', block_timestamp: '2026-05-12T00:03:00Z' } });
  f.event.attributes.block_number++;
  const { check, report, requests } = await simulate(f);
  assert.equal(check?.factStatus, 'UNKNOWN');
  assert.equal(requests.length, 2);
  assert.deepEqual(report.liquidity?.events.map(e => e.evidenceIds.length), [2, 1]);
  assert.equal(report.liquidity?.events[0].transactionConfirmation, 'finalized_success');
});

test('Quick and Standard skip proof and Deep inherits parent attempt limits', async () => {
  assert.deepEqual(profiles.deep.caps, { coingecko: 12, solana_rpc: 24, durationMs: 45000 });
  assert.deepEqual(toolRegistry.withdrawal_verification.maxAttempts, { coingecko: 0, solana_rpc: 2 });
  for (const profile of ['quick', 'standard'] as const) {
    const { report, requests } = await simulate(fixture(), { profile });
    assert(!requests.some(r => r.method === 'getTransaction'));
    assert.equal(report.liquidity?.events[0].dexOperationVerification, 'unverified');
  }
  const { report, requests } = await simulate(fixture(), { cap: 1 });
  assert.equal(requests.length, 1);
  assert.equal(report.meta.objectives?.at(-1)?.reason, 'request_budget');
  assert.equal(report.liquidity?.events[0].dexOperationVerification, 'unverified');
});

test('last available attempt cannot retry a throttle or claim the withdrawal', async () => {
  const { report, check, requests } = await simulate(fixture(), { cap: 2, reply: () => Response.json({}, { status: 429 }) });
  assert.equal(requests.length, 2);
  assert.equal(report.meta.rpcRequests, 2);
  assert.equal(check?.factStatus, 'UNKNOWN');
  assert.equal(check?.sources[0].error?.code, 'rate_limited');
});

test('cancellation during dispatch preserves the charge and discards late proof', async () => {
  const controller = new AbortController();
  const f = fixture();
  const { report, check, requests } = await simulate(f, { controller, reply: () => { controller.abort(); return Response.json(f.rpc); } });
  assert.equal(requests.length, 2);
  assert.equal(report.meta.rpcRequests, 2);
  assert.equal(report.meta.stopReason, 'deadline');
  assert.equal(check?.factStatus, 'UNKNOWN');
  assert.equal(report.liquidity?.events[0].dexOperationVerification, 'unverified');
});

test('large provisional streams preserve every indexed receipt and the one selected proof under separate hard bounds', async () => {
  for (const count of [14, 100]) {
    const f = fixture();
    for (let i = 1; i < count; i++) f.rows.push({ ...f.event, id: 'z' + i, attributes: {
      ...f.event.attributes, tx_hash: encodeBase58(new Uint8Array(64).fill(i)) } });
    const { events, report, check } = await simulate(f);
    const snapshots = events.filter(e => e.type === 'findings').filter(e => e.update.findings.some(v => v.id === 'liquidity-removal'));
    assert.equal(snapshots.length, 2);
    for (const frame of snapshots) {
      assert(parseInvestigationEventLine(JSON.stringify(frame)));
      const ids = frame.update.findings.find(item => item.id === 'liquidity-removal')!.evidenceIds;
      assert.equal(report.liquidity?.events.length, count);
      assert(report.liquidity.events.every(event => ids.includes(event.evidenceIds[0])));
    }
    const frame = snapshots[1];
    assert(frame.update.evidence.some(item => item.id === check?.id));
    const row = frame.update.evidence.find(item => item.fields.kind === 'remove')!;
    if (count === 100) row.sources[0].page = 2;
    else row.scope = 'Unrelated evidence';
    assert.equal(parseInvestigationEventLine(JSON.stringify(frame)), null);
  }
});
