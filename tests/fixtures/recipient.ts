// _synthetic. Independent jsonParsed transaction builder. The adapter harness supplies the pool and feed.
import { createHash } from 'node:crypto';
import { encodeBase58, systemProgram } from '../../src/shared/solana.ts';
import { fixture } from './pumpswap.ts';
import { observedAt } from './synthetic.ts';

const spl = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const extensions = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ata = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const program = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const global = 'ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw';
const authority = 'GS4CU59F31iL7aR2Q8zVS8DRrcRnXX1yjQ66TqNVQnaR';
const wsol = 'So11111111111111111111111111111111111111112';
const key = (id: number) => encodeBase58(Buffer.alloc(32, id));
const u64 = (n: bigint) => { const out = Buffer.alloc(8); out.writeBigUInt64LE(n); return out; };
const tag = (label: string) => createHash('sha256').update(label).digest().subarray(0, 8);
const parsed = <T>(programId: string, type: string, info: T, stackHeight = 2) => ({ programId, stackHeight, parsed: { type, info } });

export function recipientFixture(mode: 'temporary' | 'existing' | 'open' | 'persistent' = 'temporary', reverse = false) {
  const input = fixture();
  const indexed = input.event.attributes;
  const pool = input.withdraw.accounts[0], user = key(8), token = indexed.base_token_address;
  const lp = key(9), shares = key(10), burned = 89n;
  const native = { mint: wsol, program: spl, decimals: 9, before: 5_000_000_000n, amount: 1_250_000_000n,
    recipient: key(11), vault: key(12), opening: mode === 'existing' ? 41n : 0n, accountByte: 11 };
  const asset = { mint: token, program: extensions, decimals: 6, before: 95_000_000_000_000_001n, amount: 9_007_199_254_740_993n,
    recipient: key(13), vault: key(14), opening: 20n, accountByte: 13 };
  const [a, b] = reverse ? [native, asset] : [asset, native];
  const fresh = mode === 'temporary' || mode === 'open';
  const closed = mode === 'temporary' || mode === 'existing';
  const accounts = [pool, global, user, a.mint, b.mint, lp, a.recipient, b.recipient, shares,
    a.vault, b.vault, spl, extensions, authority, program];
  const keys = [user, ...accounts.filter(k => k !== user), ata, systemProgram];
  const accountKeys = keys.map(pubkey => ({ pubkey, signer: pubkey === user, writable:
    [user, pool, lp, shares, a.recipient, b.recipient, a.vault, b.vault].includes(pubkey) }));
  function balances(moved: boolean) {
    const rows = [{ accountIndex: keys.indexOf(shares), owner: user, programId: extensions, mint: lp,
      uiTokenAmount: { amount: moved ? '111' : '200', decimals: 6 } }];
    for (const side of [a, b]) {
      const { program: programId, mint, decimals, vault, recipient, amount, opening, before } = side;
      const delta = moved ? amount : 0n;
      rows.push({ accountIndex: keys.indexOf(vault), owner: pool, programId, mint,
        uiTokenAmount: { amount: String(before - delta), decimals } });
      if (side !== native || !(moved ? closed : fresh)) rows.push({ accountIndex: keys.indexOf(recipient),
        owner: user, programId, mint, uiTokenAmount: { amount: String(opening + delta), decimals } });
    }
    return rows.reverse();
  }
  const setup = parsed(ata, 'createIdempotent', { account: native.recipient, source: user, wallet: user,
    mint: wsol, systemProgram, tokenProgram: spl }, 1);
  const size = parsed(spl, 'getAccountDataSize', { mint: wsol, extensionTypes: ['immutableOwner'] });
  const create = parsed(systemProgram, 'createAccount', { source: user, newAccount: native.recipient,
    lamports: 2039280, space: 165, owner: spl });
  const immutable = parsed(spl, 'initializeImmutableOwner', { account: native.recipient });
  const init = parsed(spl, 'initializeAccount3', { account: native.recipient, owner: user, mint: wsol });
  const allocation = { index: 0, instructions: [size, create, immutable, init] as unknown[] };
  const close = parsed(spl, 'closeAccount', { account: native.recipient, owner: user, destination: user }, 1);
  const args = [burned, a.amount - 2n, b.amount - 3n];
  const withdraw = { programId: program, accounts, stackHeight: 1,
    data: encodeBase58(Buffer.concat([tag('global:withdraw'), ...args.map(u64)])) };
  const transfer = (s: typeof native) => parsed(s.program, 'transferChecked', { mint: s.mint, source: s.vault,
    destination: s.recipient, authority: pool, tokenAmount: { amount: String(s.amount), decimals: s.decimals } });
  const first = transfer(a), second = transfer(b);
  const burn = parsed(extensions, 'burn', { mint: lp, account: shares, authority: user, amount: String(burned) });
  const blockTime = Date.parse(observedAt) / 1000;
  const poolBytes = Buffer.alloc(32);
  poolBytes[31] = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(pool.at(-1)!);
  const eventBytes = Buffer.concat([
    tag('anchor:event').reverse(), tag('event:WithdrawEvent'),
    ...[BigInt(blockTime), ...args, a.opening, b.opening, a.before, b.before, a.amount, b.amount, 900n].map(u64),
    poolBytes, ...[8, a.accountByte, b.accountByte, 10].map(id => Buffer.alloc(32, id)),
  ]);
  const event = { programId: program, accounts: [authority], stackHeight: 2, data: encodeBase58(eventBytes) };
  const instructions: unknown[] = [...(fresh ? [setup] : []), withdraw, ...(closed ? [close] : [])];
  const group = { index: fresh ? 1 : 0, instructions: [first, second, burn, event] as unknown[] };
  const meta = { err: null, fee: 5900, preTokenBalances: balances(false), postTokenBalances: balances(true),
    innerInstructions: [...(fresh ? [allocation] : []), group] };
  indexed.tx_from_address = user;
  const result = { version: 0, slot: indexed.block_number, blockTime, meta,
    transaction: { signatures: [indexed.tx_hash], message: { accountKeys, instructions } } };
  input.rpc.result = result;
  return { input, indexed, meta, native, asset, setup, create, immutable, init, allocation, instructions, withdraw,
    close, group, first, second, burn, event, eventBytes, accountKeys };
}
