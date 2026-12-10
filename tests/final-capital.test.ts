import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconstructCapital } from '../src/engine/capital-reconstruction.ts';
import { investigate } from '../src/engine/investigate.ts';
import { Budget } from '../src/providers/transport.ts';
import { services } from '../src/server/service.ts';
import type { VerifiedTransaction } from '../src/shared/contract.ts';
import { systemProgram } from '../src/shared/solana.ts';
import { creator, key, mint, now, observedAt, page, quote, rpcResult, signatures, synthetic, transfer, wallets, window } from './fixtures/synthetic.ts';

test('capital reconstructs exact large SOL and SPL instructions from the existing finalized request', async t => {
  const signature = signatures[0];
  const amount = '18446744073709551614';
  const tokens = '9007199254740994';
  const native = transfer(0, signature);
  const large = { ...transfer(0, signature, 'large-native'), attributes: { ...native.attributes, amount_raw: amount } };
  const spl = { ...transfer(0, signature, 'spl'), attributes: { ...native.attributes, amount_raw: tokens, token_address: quote } };
  const mock = synthetic({ pnl: '10', override(url) {
    if (url.pathname.endsWith('/transfers')) return Response.json(page([large, large, native, spl]));
    if (url.pathname.endsWith('/top_holders')) return Response.json({ data: { id: 'solana_' + mint, attributes: {
      last_updated_at: observedAt, holders: [{ rank: 1, address: wallets[0], amount: '12', percentage: '3' },
        { rank: 2, address: wallets[9], amount: '3', percentage: '1' }],
    } } });
    if (url.hostname !== 'api.mainnet-beta.solana.com') return;
    const raw = rpcResult(signature, [wallets[0]], true);
    const message = raw.result.transaction.message;
    const payment = structuredClone(message.instructions[0]);
    payment.parsed.info.lamports = 1234567;
    const instructions = [payment, ...message.instructions, { program: 'spl-associated-token-account', parsed: { type: 'create' } }];
    message.accountKeys.push({ pubkey: wallets[1], signer: false }, { pubkey: wallets[2], signer: false });
    const balances = (accountIndex: number, owner: string) => ({ accountIndex, mint: quote, owner, uiTokenAmount: { decimals: 6 } });
    const result = { ...raw.result, meta: { ...raw.result.meta,
      preTokenBalances: [balances(2, wallets[0])], postTokenBalances: [balances(3, creator)],
      innerInstructions: [{ index: 2, instructions: [{ programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', parsed: {
        type: 'transferChecked', info: { source: wallets[1], destination: wallets[2], authority: wallets[0], mint: quote, tokenAmount: { amount: tokens, decimals: 6 } },
      } }] }],
    }, transaction: { ...raw.result.transaction, message: { ...message, instructions } } };
    return new Response(JSON.stringify({ ...raw, result }).replace('"lamports":1234567', '"lamports":' + amount));
  } });
  const dependencies = services({ ...mock, now, key, cache: false, topHolders: true });
  t.after(() => dependencies.transport.close());
  const report = await investigate({ ...dependencies, mint, id: 'capital-wire', budget: new Budget(now) });
  const capital = report.capital!;
  assert.deepEqual(capital.counts, { verifiedSenders: 1, transactions: 1, transferInstructions: 3, multiSignerTransactions: 1 });
  assert.equal(capital.inboundCoverage, 'complete_indexed_candidates');
  assert.equal(capital.outboundCoverage, 'unknown');
  assert.deepEqual(capital.assets.map(item => [item.asset, item.grossRaw, item.inflowRaw, item.outflowRaw, item.netRaw]),
    [[systemProgram, '18446744073709551714', '18446744073709551714', null, null], [quote, tokens, tokens, null, null]]);
  assert.deepEqual(capital.transfers.map(item => [item.instruction, item.rawAmount, item.sourceAccount, item.destinationAccount]),
    [['0', amount, wallets[0], creator], ['1', '100', wallets[0], creator], ['2.0', tokens, wallets[1], wallets[2]]]);
  assert.equal(capital.assets[0].wallets[0].contributionRaw, '18446744073709551714');
  assert.deepEqual(capital.overlap.rankedTraders, { matched: 1, verifiedSenderCount: 1, returnedWalletCount: 3,
    evidenceIds: [report.trace.find(item => item.tool === 'ranked_traders')!.evidenceIds[0]] });
  assert.equal(capital.overlap.currentHolders.returnedWalletCount, 2);
  assert.equal(capital.overlap.currentHolders.matched, 1);
  assert(report.graph.edges.some(edge => edge.kind === 'cosigned_with_creator'));
  assert.equal(report.meta.rpcRequests, 1);
  assert.equal(capital.transactions[0].feePayer, creator);
  assert.deepEqual(capital.transactions[0].signers, [creator, wallets[0]]);
  assert.equal(capital.transactions[0].transferIds.length, 3);
  assert(report.timeline.some(marker => marker.reference?.kind === 'capital_transaction' && marker.reference.id === signature));
  assert(capital.transfers.every(item => item.evidenceIds.some(id => report.evidence.find(e => e.id === id)?.sources.some(s => s.provider === 'solana_rpc'))));
});

test('capital excludes conflicting identities and counts identical repeats once without inventing outflows or denominator data', () => {
  const proof = { instruction: '1', sender: wallets[0], recipient: creator, asset: systemProgram, rawAmount: '100', decimals: 9,
    rankedTrader: null, evidenceIds: ['proof-a'] };
  const tx: VerifiedTransaction = { signature: signatures[0], at: observedAt, slot: 9, feePayer: wallets[0], signers: [wallets[0]],
    evidenceIds: ['tx-proof'], deposits: [proof, { ...proof, instruction: '0', rawAmount: '300' }] };
  const repeated = { ...tx, deposits: [{ ...proof, rawAmount: '100', evidenceIds: ['proof-b'] },
    { ...proof, instruction: '0', rawAmount: '301' }] };
  const result = reconstructCapital({ creator, window, transactions: [tx, repeated] });
  assert.equal(result.conflictsExcluded, 1);
  assert.equal(result.counts.transferInstructions, 1);
  assert.equal(result.counts.transactions, 1);
  assert.deepEqual(result.transfers[0].evidenceIds, ['proof-a', 'proof-b']);
  assert.equal(result.assets[0].inflowRaw, '100');
  assert.equal(result.inboundCoverage, 'partial');
  assert.equal(result.assets[0].outflowRaw, null);
  assert.equal(result.assets[0].netRaw, null);
  assert.equal(result.overlap.rankedTraders.matched, null);
  assert.equal(result.overlap.currentHolders.returnedWalletCount, null);
});

test('transaction groups are chronological and do not multiply recurring and same-slot graph relations', async t => {
  const mock = synthetic();
  const deps = services({ ...mock, now, key, cache: false });
  t.after(() => deps.transport.close());
  const report = await investigate({ ...deps, id: 'capital-groups', mint, budget: new Budget(now) });
  const capital = report.capital!;
  assert(report.graph.edges.length > capital.counts.transferInstructions);
  assert(report.graph.edges.some(edge => edge.kind === 'appears_in_multiple_deposit_txs'));
  assert(report.graph.edges.some(edge => edge.kind === 'same_slot_as'));
  assert.equal(capital.assets[0].grossRaw, '400');
  assert.equal(capital.counts.verifiedSenders, 3);
  assert.equal(capital.counts.transactions, 2);
  assert.deepEqual(capital.transactions.map(tx => tx.signature), signatures.slice(0, 2));
  assert.deepEqual(capital.assets[0].wallets.map(item => item.contributionRaw), ['200', '100', '100']);
});
