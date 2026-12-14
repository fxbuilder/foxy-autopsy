import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recipientFixture } from './fixtures/recipient.ts';
import { instructionData, simulate } from './fixtures/pumpswap.ts';
import { encodeBase58, systemProgram } from '../src/shared/solana.ts';
import { parseInvestigationEventLine } from '../src/lib/stream.ts';

for (const [mode, path] of [['persistent', undefined], ['temporary', 'created_then_closed'],
  ['existing', 'existing_then_closed'], ['open', 'created_open']] as const) {
  for (const reverse of [false, true]) test('recipient • ' + mode + (reverse ? ' reversed IDL sides' : ''), async () => {
    const { input, native } = recipientFixture(mode, reverse);
    const { check, report, events } = await simulate(input);
    assert.ok(check && check.factStatus === 'FOUND' && check.scopeComplete);
    assert.equal(check.fields.quoteVault, native.vault);
    assert.equal(check.fields.quoteWithdrawnRaw, '1250000000');
    assert.equal(check.fields.baseWithdrawnRaw, '9007199254740993');
    assert.equal(check.fields.quoteVaultFraction, '1250000000 / 5000000000');
    assert.ok(report.liquidity?.events[0].evidenceIds.includes(check.id));
    assert.ok(events.every(e => parseInvestigationEventLine(JSON.stringify(e))));
    assert.equal(report.meta.methodVersion, path || reverse ? '1.6.0' : '1.5.0');
    if (!path && !reverse) return;
    assert.equal(check.fields.providerMintOrder, reverse ? 'reversed' : 'direct');
    assert.equal(check.fields.quoteRecipientLifecycle, path ?? 'persistent');
    assert.equal(check.fields.nativeSolReceipt, 'UNKNOWN');
    assert.equal(check.fields.recipientNetProceeds, 'UNKNOWN');
    assert.equal(check.fields.quoteCloseDestination, path?.endsWith('closed') ? check.fields.userSigner : null);
  });
}

test('recipient • idempotent companion on a persistent account does not count as creation', async () => {
  const f = recipientFixture();
  const existing = structuredClone(f.setup);
  Object.assign(existing.parsed.info, { mint: f.asset.mint, account: f.asset.recipient, tokenProgram: f.asset.program });
  f.instructions.splice(1, 0, existing);
  f.group.index++;
  const { check } = await simulate(f.input);
  assert.equal(check?.fields.baseRecipientLifecycle, 'persistent');
  assert.equal(check?.fields.quoteRecipientLifecycle, 'created_then_closed');
});

test('recipient • fees and lamport movement have no effect on token accounting', async () => {
  const f = recipientFixture();
  f.meta.fee = 800000;
  Object.assign(f.meta, { preBalances: [0], postBalances: [5000000000] });
  const { check } = await simulate(f.input);
  assert.equal(check?.fields.quoteWithdrawnRaw, '1250000000');
  assert.equal(check?.fields.nativeSolReceipt, 'UNKNOWN');
});

type Fixture = ReturnType<typeof recipientFixture>;

for (const reverse of [false, true]) test('recipient • SDK zero-fee event with ' + (reverse ? 'reversed' : 'direct') + ' mints', async () => {
  const f = recipientFixture('temporary', reverse);
  f.event.data = encodeBase58(Buffer.concat([f.eventBytes, Buffer.alloc(8)]));
  const { check, report } = await simulate(f.input);
  assert.ok(check?.scopeComplete && check.factStatus === 'FOUND');
  assert.equal(check.fields.providerMintOrder, reverse ? 'reversed' : 'direct');
  assert.equal(check.fields.baseVault, f.asset.vault);
  assert.equal(check.fields.quoteVault, f.native.vault);
  assert.equal(check.fields.baseWithdrawnRaw, '9007199254740993');
  assert.equal(check.fields.quoteWithdrawnRaw, '1250000000');
  assert.equal(check.fields.lpBurnedRaw, '89');
  assert.equal(check.fields.quoteRecipientLifecycle, 'created_then_closed');
  assert.equal(check.fields.nativeSolReceipt, 'UNKNOWN');
  assert.equal(check.fields.recipientNetProceeds, 'UNKNOWN');
  assert.ok(report.liquidity?.events[0].evidenceIds.includes(check.id));
});

const invalidEnvelopes: [string, (bytes: Buffer) => Buffer][] = [
  ['incorrect Anchor prefix from the former fixture', b => { b[7] = 0xc5; return b; }],
  ['wrong WithdrawEvent on a zero-fee payload', b => { b[8] ^= 1; return Buffer.concat([b, Buffer.alloc(8)]); }],
  ['partial quote fee', b => Buffer.concat([b, Buffer.alloc(7)])],
  ['nonzero quote fee', b => Buffer.concat([b, Buffer.of(1, 0, 0, 0, 0, 0, 0, 0)])],
  ['high fee byte', b => Buffer.concat([b, Buffer.of(0, 0, 0, 0, 0, 0, 0, 128)])],
  ['trailing data after fee', b => Buffer.concat([b, Buffer.alloc(9)])],
  ['contradictory quote output with zero fee', b => { b[88] ^= 1; return Buffer.concat([b, Buffer.alloc(8)]); }],
  ['wrong LP account with zero fee', b => { b[263] ^= 1; return Buffer.concat([b, Buffer.alloc(8)]); }],
];
for (const [label, mutate] of invalidEnvelopes) test('recipient • reject ' + label, async () => {
  const f = recipientFixture();
  f.event.data = encodeBase58(mutate(f.eventBytes));
  const { check, report } = await simulate(f.input);
  assert.equal(check?.factStatus, 'UNKNOWN');
  assert.equal(check.fields.quoteVaultFraction, undefined);
  assert.equal(report.liquidity?.events[0]?.dexOperationVerification, 'unverified');
});

const malformedEvents: [string, (f: Fixture) => void, RegExp][] = [
  ['authority', f => { f.event.accounts[0] = f.native.recipient; }, /authority layout/],
  ['length', f => { f.event.data = encodeBase58(Buffer.alloc(263, 3)); }, /length or encoding/],
  ['discriminator', f => { f.event.data = encodeBase58(Buffer.alloc(264, 5)); }, /discriminator/],
  ['depth', f => { f.event.stackHeight++; }, /CPI depth/],
  ['schema', f => { f.second.parsed.type = 'unsupported'; }, /schema/],
];
for (const [name, change, reason] of malformedEvents) test('recipient • specific inner rejection for ' + name, async () => {
  const f = recipientFixture();
  change(f);
  const { check } = await simulate(f.input);
  assert.equal(check?.factStatus, 'UNKNOWN');
  assert.match(check.limitations[0], reason);
});

const negatives: [string, (f: Fixture) => void][] = [
  ['missing setup group', f => { f.meta.innerInstructions.shift(); }],
  ['missing closure', f => { f.instructions.pop(); }],
  ['unbound ATA', f => { f.setup.parsed.info.wallet = f.asset.recipient; }],
  ['counterfeit ATA program', f => { f.setup.programId = systemProgram; }],
  ['idempotent creation without initialization', f => { f.allocation.instructions.pop(); }],
  ['initialization mint', f => { f.init.parsed.info.mint = f.asset.mint; }],
  ['initialization authority', f => { f.init.parsed.info.owner = f.native.vault; }],
  ['initialization program', f => { f.init.programId = f.asset.program; }],
  ['allocation program', f => { f.create.parsed.info.owner = f.asset.program; }],
  ['wrong allocated account', f => { f.create.parsed.info.newAccount = f.native.vault; }],
  ['wrong initialization order', f => { f.allocation.instructions.reverse(); }],
  ['wrong CPI level', f => { f.immutable.stackHeight = 3; }],
  ['wrong closure authority', f => { f.close.parsed.info.owner = f.asset.recipient; }],
  ['unrelated close destination', f => { f.close.parsed.info.destination = f.asset.recipient; }],
  ['wrong close source', f => { f.close.parsed.info.account = f.native.vault; }],
  ['close before withdrawal', f => { f.instructions.splice(1, 0, f.instructions.pop()); f.group.index++; }],
  ['wrong token program for closure', f => { f.close.programId = f.asset.program; }],
  ['extra token transfer', f => { f.group.instructions.push(f.first); }],
  ['unaccounted group', f => { f.meta.innerInstructions.push({ index: 2, instructions: f.group.instructions }); }],
  ['nested CPI', f => { f.second.stackHeight++; }],
  ['out of sequence burn', f => { f.group.instructions.splice(0, 3, f.burn, f.first, f.second); }],
  ['ambiguous pair', f => { f.indexed.quote_token_address = f.indexed.base_token_address; }],
  ['position-only amount swap', f => { f.indexed.quote_token_amount = f.indexed.base_token_amount; }],
  ['subunit discrepancy', f => { f.indexed.quote_token_amount = '1.2500000001'; }],
  ['wrong transfer precision', f => { f.second.parsed.info.tokenAmount.decimals++; }],
  ['wrong vault debit', f => { f.meta.postTokenBalances[0].uiTokenAmount.amount = '1'; }],
  ['wrong transfer source', f => { f.second.parsed.info.source = f.asset.vault; }],
  ['rent added to withdrawal', f => { f.indexed.quote_token_amount = '1.25203928'; }],
  ['unrelated system transfer', f => { f.instructions.push({ ...f.create, stackHeight: 1 }); }],
  ['unaccounted sync', f => { f.instructions.push({ ...f.close, parsed: { type: 'syncNative', info: { account: f.native.recipient } } }); }],
  ['swap', f => { f.withdraw.data = instructionData('buy'); }],
  ['fee collection', f => { f.withdraw.data = instructionData('collect_coin_creator_fee'); }],
  ['multi-operation', f => { f.instructions.push(f.withdraw); }],
  ['routed operation', f => { f.instructions.unshift({ ...f.withdraw, programId: f.asset.program }); }],
];
for (const [name, mutate] of negatives) test('recipient • reject ' + name, async () => {
  const f = recipientFixture();
  mutate(f);
  const { check, report } = await simulate(f.input);
  assert.ok(!check || check.factStatus === 'UNKNOWN');
  assert.notEqual(report.liquidity?.events[0]?.dexOperationVerification, 'pumpswap_withdraw');
  assert.ok(!check?.fields.baseVaultFraction);
});
