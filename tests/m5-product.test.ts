import assert from 'node:assert/strict';
import { test } from 'node:test';
import { investigate } from '../src/engine/investigate.ts';
import { investigationBrief } from '../src/lib/investigation-brief.ts';
import { depositAmount, depositTotals } from '../src/lib/deposit-amounts.ts';
import { solscanAccountUrl, solscanTxUrl } from '../src/lib/format.ts';
import { ALL_SYNTHETIC_CASES } from '../src/lib/synthetic-cases.ts';
import { readWatchlist, watchEntry, watchlistKey, writeWatchlist } from '../src/lib/watchlist.ts';
import { schemas } from '../src/providers/coingecko-schemas.ts';
import { Budget, limits } from '../src/providers/transport.ts';
import { services } from '../src/server/service.ts';
import { isExampleIdentifier } from '../src/shared/example-identifiers.ts';
import { systemProgram } from '../src/shared/solana.ts';
import { creator, key, mint, now, page, pool, quote, rpcResult, signatures, single, synthetic, trade, transfer, wallets } from './fixtures/synthetic.ts';
import type { Options } from './fixtures/synthetic.ts';

async function run(options: Options = {}, enrich = false, caps = limits) {
  const mock = synthetic(options);
  const deps = services({ ...mock, key, now, cache: false });
  const budget = new Budget(now, caps);
  try { return { report: await investigate({ id: 'product', mint, ...deps, budget, topHolders: enrich }), calls: mock.calls }; }
  finally { deps.transport.close(); }
}

test('the brief differentiates all three outcomes, and its citations and actions resolve', () => {
  const outcomes = new Set();
  for (const { report } of ALL_SYNTHETIC_CASES) {
    outcomes.add(report.verdict.result);
    const brief = investigationBrief(report);
    assert.deepEqual(brief.map(point => point.heading), ['What we found', 'Why it matters', 'What remains unknown', 'What to investigate next']);
    assert(brief[0].evidenceIds.length > 0);
    assert(brief.every(point => point.evidenceIds.every(id => report.evidence.some(item => item.id === id))));
    const action = brief.at(-1)?.action;
    if (action?.kind === 'transactions') assert(report.transactions?.some(tx => tx.signature === action.signature));
    if (action?.kind === 'timeline') assert(report.timeline.length > 0);
  }
  assert.deepEqual([...outcomes].sort(), ['insufficient_evidence', 'not_observed', 'pattern_observed']);
});

test('holder fields stay null when malformed, and the validated nested slice binds to a Solana mint', () => {
  const info = schemas.tokenInfo.parse(single({ address: mint, developer_address: creator, holders: { count: '5', last_updated: 'old',
    distribution_percentage: { top_10: '101', '11_20': '2.00001', '21_40': null, rest: 88 } } }));
  assert.equal(info.developer_address, creator);
  assert.deepEqual(info.holders, { count: null, last_updated: null,
    distribution_percentage: { top_10: null, '11_20': '2.00001', '21_40': null, rest: null } });
  assert.equal(schemas.tokenInfo.parse(single({ address: mint, holders: null })).holders, null);
  assert.equal(schemas.topHolders.safeParse({ data: { id: `eth_${mint}`, attributes: { holders: [] } } }).success, false);
  const root = { data: { id: `solana_${mint}`, attributes: { last_updated_at: null, holders: [{ rank: 1, address: wallets[0], amount: null, percentage: null }] } } };
  assert.deepEqual(schemas.topHolders.parse(root).holders[0], { rank: 1, address: wallets[0], amount: null, percentage: null });
  assert.equal(schemas.topHolders.safeParse({ data: { ...root.data, attributes: { holders: Array(41).fill(root.data.attributes.holders[0]) } } }).success, false);
});

test('holder snapshot reuses /info and exact arithmetic, and optional top holders match verified and ranked addresses', async () => {
  const options: Options = { override(url) {
    if (url.pathname.endsWith('/info')) return Response.json(single({ address: mint, developer_address: creator,
      freeze_authority: 'no', holders: { count: 77, last_updated: '2026-05-14T00:00:00Z',
        distribution_percentage: { top_10: '0.000000000000000001', '11_20': '1', '21_40': '1', rest: '97.999999999999999999' } } }));
    if (url.pathname.endsWith('/top_holders')) {
      assert.equal(url.searchParams.get('holders'), '40');
      assert.equal(url.searchParams.get('include_pnl_details'), 'false');
      return Response.json({ data: { id: `solana_${mint}`, attributes: { last_updated_at: null, holders: [
        { rank: 1, address: wallets[0], amount: '50.000000000000000001', percentage: null },
        { rank: 2, address: wallets[8], amount: null, percentage: '2' },
      ] } } });
    }
  } };
  const { report, calls } = await run(options, true);
  assert.equal(report.holders?.snapshot?.reportedTotal, '100');
  assert.equal(report.holders?.snapshot?.distribution.top_10, '0.000000000000000001');
  assert.equal(report.holders?.top?.updatedAt, null);
  assert.deepEqual(report.holders?.top?.rows.map(row => [row.depositSender, row.rankedTrader]), [[true, true], [false, true]]);
  assert.equal(calls.filter(path => path.endsWith('/info')).length, 1);
  assert(calls.at(-1)?.endsWith('/top_holders'));
  assert(report.meta.coingeckoRequests <= limits.coingecko && report.meta.rpcRequests <= limits.solana_rpc);
  const capped = await run(options, true, { ...limits, coingecko: 2 });
  assert(!capped.calls.some(path => path.endsWith('/top_holders')));
  const absent = await run({}, true);
  assert.equal(absent.report.holders?.topStatus, 'unknown');
  assert.equal(absent.report.holders?.snapshot?.count, null);
});

test('contradictory terminal wallet/pool pages remain UNKNOWN, and truly empty scoped pages can be ABSENT', async () => {
  const bad = await run({ override(url) {
    if (url.pathname.endsWith('/transfers')) {
      const row = transfer(0);
      return Response.json(page([{ ...row, attributes: { ...row.attributes, to_address: wallets[9] } }]));
    }
    if (url.pathname.endsWith('/trades/range')) {
      const row = trade('other-pool', 'buy', '1');
      return Response.json(page([{ ...row, attributes: { ...row.attributes, pool_address: quote } }]));
    }
  } });
  for (const tool of ['creator_deposits', 'launch_tape']) {
    const step = bad.report.trace.find(entry => entry.tool === tool);
    assert(step, `Expected the contradictory ${tool} response to be examined`);
    const evidence = bad.report.evidence.find(item => item.id === step.evidenceIds[0]);
    assert.equal(evidence?.factStatus, 'UNKNOWN');
    assert.equal(evidence?.scopeComplete, false);
  }
  assert.equal(bad.report.verdict.result, 'insufficient_evidence');
  assert.equal(bad.report.evidence.find(item => item.scope.startsWith('Verified deposit senders'))?.fields.matchedRankedWallets, null);
  const offPool = await run({ override(url) {
    if (url.pathname.endsWith('/liquidity_events')) return Response.json(page([{ id: 'other-pool',
      attributes: { tx_hash: signatures[0], block_timestamp: new Date(now() - 172_000_000).toISOString(), kind: 'remove', pool_address: quote } }]));
  } });
  const liquidity = offPool.report.evidence.find(item => item.scope.startsWith('Removal events'));
  assert.equal(liquidity?.factStatus, 'UNKNOWN');
  assert.equal(liquidity?.scopeComplete, false);
  const empty = await run({ deposits: 'none' });
  assert.equal(empty.report.evidence.find(item => item.scope.startsWith('Provider-indexed inbound'))?.factStatus, 'ABSENT');
  assert.equal(empty.report.verdict.result, 'not_observed');
});

test('verified instructions group by signature and keep identical-looking instructions and mixed assets distinct', async () => {
  const tx = signatures[0];
  const first = transfer(0, tx);
  const second = transfer(0, tx, 'another-native-instruction');
  const spl = { ...transfer(0, tx, 'new-ata-spl'), attributes: { ...first.attributes, token_address: quote, amount_raw: '1000' } };
  const { report } = await run({ override(url) {
    if (url.pathname.endsWith('/transfers')) return Response.json(page([first, first, second, spl]));
    if (url.hostname !== 'api.mainnet-beta.solana.com') return;
    const raw = rpcResult(tx, [wallets[0]], false);
    const message = raw.result.transaction.message;
    message.accountKeys.push({ pubkey: wallets[1], signer: false }, { pubkey: wallets[2], signer: false });
    const instructions = [...message.instructions, ...message.instructions, { program: 'spl-associated-token-account', parsed: { type: 'create' } }];
    const tokenInfo = (index: number, owner: string) => ({ accountIndex: index, mint: quote, owner, uiTokenAmount: { decimals: 6 } });
    return Response.json({ ...raw, result: { ...raw.result, meta: {
      ...raw.result.meta, preTokenBalances: [tokenInfo(1, wallets[0])], postTokenBalances: [tokenInfo(2, creator)],
      innerInstructions: [{ index: 2, instructions: [{ programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', parsed: {
        type: 'transferChecked', info: { source: wallets[1], destination: wallets[2], authority: wallets[0], mint: quote,
          tokenAmount: { amount: '1000', decimals: 6 } },
      } }] }],
    }, transaction: { ...raw.result.transaction, message: { ...message, instructions } } } });
  } });
  assert.equal(report.transactions?.length, 1);
  const observed = report.transactions![0];
  assert.equal(observed.feePayer, wallets[0]);
  assert.equal(observed.signature, tx);
  assert.deepEqual(observed.deposits.map(row => [row.instruction, row.asset]), [['0', systemProgram], ['1', systemProgram], ['2.0', quote]]);
  assert.deepEqual(depositTotals(observed.deposits), [{ asset: systemProgram, rawAmount: '200', decimals: 9 },
    { asset: quote, rawAmount: '1000', decimals: 6 }]);
  assert.equal(depositAmount('1000', 6, quote), '0.001 tokens');
  assert.equal(depositAmount('1000', null, quote), '1000 base units');
  assert.equal(report.pool?.address, pool);
});

test('all demonstrator identifiers are isolated and watchlist persistence projects only validated labels and mints', () => {
  for (const { report } of ALL_SYNTHETIC_CASES) {
    assert(isExampleIdentifier(report.mint));
    for (const node of report.graph.nodes) assert.equal(solscanAccountUrl(node.address), null);
    for (const edge of report.graph.edges) for (const tx of edge.transactionSignatures) assert.equal(solscanTxUrl(tx), null);
    assert.equal(watchEntry(report.mint, 'example'), null);
  }
  const store = new Map<string, string>();
  const storage = { setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  const entries = [{ mint, label: ' Test ', report: { price: 'restricted' } }, { mint: 'invalid', label: 'invalid' }];
  writeWatchlist(storage, entries);
  assert.deepEqual(JSON.parse(store.get(watchlistKey)!), [{ mint, label: 'Test' }]);
  assert.deepEqual(readWatchlist('{bad'), []);
  writeWatchlist(storage, []);
  assert.equal(store.size, 0);
});
