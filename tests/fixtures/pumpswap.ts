// _synthetic. All event and participant data are invented. Program constants follow the public IDL.
import { createHash } from 'node:crypto';
import { encodeBase58 } from '../../src/shared/solana.ts';
import { investigate } from '../../src/engine/investigate.ts';
import { profiles } from '../../src/engine/scheduler.ts';
import { Budget } from '../../src/providers/transport.ts';
import { services } from '../../src/server/service.ts';
import type { InvestigationEvent } from '../../src/shared/contract.ts';
import { accountInfo, legacyProgram, mintBytes, token2022 } from './mint.ts';
import { creation, key, now, observedAt, page, single, synthetic } from './synthetic.ts';

export const _synthetic = true;
const id = (letter: string) => '1'.repeat(31) + letter;
const [pool, user, base, lp, baseAccount, quoteAccount, lpAccount, baseVault, quoteVault] = [...'PQREFGHJK'].map(id);
const quote = 'So11111111111111111111111111111111111111112';
const signature = '1'.repeat(63) + 'L';
const program = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const authority = 'GS4CU59F31iL7aR2Q8zVS8DRrcRnXX1yjQ66TqNVQnaR';
const global = 'ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw';
const compute = 'ComputeBudget111111111111111111111111111111';
const u64 = (n: bigint) => { const bytes = Buffer.alloc(8); bytes.writeBigUInt64LE(n); return bytes; };
const tag = (name: string) => createHash('sha256').update(name).digest().subarray(0, 8);
const baseOut = 9_007_199_254_740_993n;
const quoteOut = 1_250_000_000n;
const lpIn = 250_000n;
const args = [lpIn, baseOut - 1n, quoteOut - 1n];
const timestamp = Date.parse(observedAt) / 1000;
export const instructionData = (name = 'withdraw') => encodeBase58(Buffer.concat([tag('global:' + name), ...args.map(u64)]));

export function fixture() {
  const event = { id: 'synthetic-withdrawal', type: 'liquidity_event', attributes: {
    kind: 'remove', tx_hash: signature, block_number: 123, block_timestamp: observedAt, tx_from_address: user,
    base_token_address: base, base_token_amount: '9007199254.740993', quote_token_address: quote, quote_token_amount: '1.25' } };
  const accounts = [pool, global, user, base, quote, lp, baseAccount, quoteAccount, lpAccount, baseVault, quoteVault,
    legacyProgram, token2022, authority, program];
  const writable = [user, pool, lp, baseAccount, quoteAccount, lpAccount, baseVault, quoteVault];
  const keys = [...new Set([...writable, ...accounts, compute])];
  const balance = (account: string, mint: string, owner: string, amount: bigint, decimals: number) => ({
    accountIndex: keys.indexOf(account), mint, owner, programId: mint === quote ? legacyProgram : token2022,
    uiTokenAmount: { amount: String(amount), decimals } });
  const balances = (moved: bigint) => [
    balance(baseVault, base, pool, (4n - moved) * baseOut, 6), balance(quoteVault, quote, pool, (4n - moved) * quoteOut, 9),
    balance(baseAccount, base, user, moved * baseOut, 6), balance(quoteAccount, quote, user, moved * quoteOut, 9),
    balance(lpAccount, lp, user, (2n - moved) * lpIn, 6) ];
  const transfer = (mint: string, source: string, destination: string, amount: bigint, decimals: number) => ({
    program: 'spl-token', programId: mint === quote ? legacyProgram : token2022, stackHeight: 2,
    parsed: { type: 'transferChecked', info: { mint, source, destination, authority: pool, tokenAmount: { amount: String(amount), decimals } } } });
  const burn = { program: 'spl-token', programId: token2022, stackHeight: 2, parsed: { type: 'burn',
    info: { authority: user, account: lpAccount, mint: lp, amount: String(lpIn) } } };
  const baseMove = transfer(base, baseVault, baseAccount, baseOut, 6);
  const quoteMove = transfer(quote, quoteVault, quoteAccount, quoteOut, 9);
  const addresses = [pool, user, baseAccount, quoteAccount, lpAccount].map(key => {
    const bytes = Buffer.alloc(32);
    bytes[31] = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(key.at(-1)!);
    return bytes;
  });
  const log = { programId: program, stackHeight: 2, accounts: [authority], data: encodeBase58(Buffer.concat([
    u64(0x1d9acb512ea545e4n), tag('event:WithdrawEvent'),
    ...[BigInt(timestamp), ...args, 0n, 0n, 4n * baseOut, 4n * quoteOut, baseOut, quoteOut, 4n * lpIn].map(u64), ...addresses,
  ])) };
  const withdraw = { programId: program, stackHeight: 1, accounts, data: instructionData() };
  const message = { accountKeys: keys.map(pubkey => ({ pubkey, signer: pubkey === user, writable: writable.includes(pubkey) })),
    instructions: [{ programId: compute, stackHeight: 1, accounts: [], data: encodeBase58(Uint8Array.of(2, 64, 13, 3, 0)) }, withdraw] };
  const group = { index: 1, instructions: [burn, baseMove, quoteMove, log] };
  const meta = { err: null as unknown, preTokenBalances: balances(0n), postTokenBalances: balances(1n), innerInstructions: [group] };
  const result = { version: 0, slot: 123, blockTime: timestamp, transaction: { signatures: [signature], message }, meta };
  return { event, meta, message, group, withdraw, burn, baseMove, quoteMove, log, result, rows: [event],
    dex: 'pumpswap', rpc: { jsonrpc: '2.0', id: 1, result: result as unknown } };
}

export function pumpFixtures(input = fixture(), options: { reply?: () => Response | Promise<Response>; created?: string } = {}) {
  const requests: { method: string; params: unknown[] }[] = [];
  const mock = synthetic({ deposits: 'none', override(url, init) {
    if (url.hostname === 'api.mainnet-beta.solana.com') {
      const request = JSON.parse(String(init?.body));
      requests.push(request);
      if (request.method === 'getAccountInfo') return Response.json(accountInfo(125, token2022,
        mintBytes({ mintAuthority: null, freezeAuthority: null, supply: baseOut * 4n })));
      if (request.method !== 'getTransaction') throw new Error('Unexpected synthetic lookup');
      return options.reply ? options.reply() : Response.json(input.rpc);
    }
    if (url.pathname.endsWith('/info')) return Response.json(single({ address: base, symbol: 'POOLTEST', developer_address: id('C'),
      mint_authority: 'no', freeze_authority: 'no' }));
    if (url.pathname.endsWith('/pnl')) return Response.json(single({ wallet_address: id('C'), token_stats: [
      { network: 'solana', address: base, realized_pnl_usd: '0' }] }));
    if (url.pathname.endsWith('/pools')) return Response.json({ data: [{ attributes: { address: pool, pool_created_at: options.created ?? creation },
      relationships: { base_token: { data: { id: 'solana_' + base } }, quote_token: { data: { id: 'solana_' + quote } },
        dex: { data: { id: input.dex } } } }] });
    if (url.pathname.endsWith('/trades/range')) return Response.json(page([]));
    if (url.pathname.endsWith('/liquidity_events')) return Response.json(url.searchParams.has('cursor')
      ? page(input.rows.slice(50)) : page(input.rows.slice(0, 50), input.rows.length > 50 ? 'second' : null));
  } });
  return { ...mock, requests };
}

export async function simulate(input = fixture(), options: { cap?: number; controller?: AbortController;
  profile?: 'standard' | 'quick' | 'deep'; reply?: () => Response | Promise<Response> } = {}) {
  const events: InvestigationEvent[] = [];
  const mock = pumpFixtures(input, options);
  const { requests } = mock;
  const deps = services({ ...mock, key, now, cache: false, rpcEndpoint: 'solana', accessExpiresAt: now() + 60_000 });
  const caps = profiles.deep.caps;
  const budget = new Budget(now, { ...caps, solana_rpc: options.cap ?? caps.solana_rpc }, options.controller?.signal);
  try {
    const report = await investigate({ ...deps, mint: base, id: 'synth-pumpswap', budget,
      profile: options.profile ?? 'deep', emit: event => events.push(event) });
    return { report, events, requests, check: report.evidence.find(item => item.scope.startsWith('Finalized PumpSwap withdrawal')) };
  } finally { deps.transport.close(); }
}

// Persist only the normalized, credential-free display model. Test the replay against a fresh run.
export async function replayReport() {
  const { report } = await simulate();
  report.limitations.unshift('SYNTHETIC DEMONSTRATION FIXTURE. All observations, signatures and participants are invented. No provider calls were made.');
  report.meta.coingeckoRequests = report.meta.rpcRequests = 0;
  return JSON.parse(JSON.stringify(report));
}
