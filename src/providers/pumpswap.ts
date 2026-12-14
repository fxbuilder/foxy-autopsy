// Narrow jsonParsed decoder for pump-fun/pump-public-docs, idl/pump_amm.json, withdraw.
// The caller has already checked the requested signature, execution and signer count.
// Keep only normalized operation facts in the transaction cache, never the RPC payload.
import { z } from 'zod';
import { address } from './coingecko-schemas.ts';
import { encodeBase58, systemProgram } from '../shared/solana.ts';
import { tokenProgram, token2022Program } from './token-mint.ts';
import { close, recipientLayout, setup, wsol } from './pumpswap-recipient.ts';
import type { Lifecycle } from './pumpswap-recipient.ts';

export const pumpSwap = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const config = 'ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw';
const eventAuthority = 'GS4CU59F31iL7aR2Q8zVS8DRrcRnXX1yjQ66TqNVQnaR'; // PDA ["__event_authority"]
const compute = 'ComputeBudget111111111111111111111111111111';
const withdraw = Buffer.from([183, 18, 70, 156, 148, 109, 161, 34]);
// Anchor EVENT_IX_TAG_LE followed by the PumpSwap WithdrawEvent discriminator.
const eventTag = Buffer.from('e445a52e51cb9a1d1609851aa02c47c0', 'hex');
const eventSize = 264;
const eventWithFeeSize = eventSize + 8; // @pump-fun/pump-swap-sdk 2.2.0 appends quote_transfer_fee: u64.

function bytes(text: string, size: number) {
  if (text.length > Math.ceil(size * 1.366) || text.length < size) return;
  let value = 0n;
  for (const c of text) {
    const digit = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c);
    if (digit < 0) return;
    value = value * 58n + BigInt(digit);
  }
  const hex = value.toString(16);
  if (hex.length > size * 2) return;
  const raw = Buffer.from(hex.padStart(size * 2, '0'), 'hex');
  return encodeBase58(raw) === text ? raw : undefined;
}

const raw = z.string().regex(/^([1-9]\d{0,19}|0)$/).transform(value => BigInt(value)).pipe(z.bigint().max(0xffffffffffffffffn));
const units = z.object({ amount: raw, decimals: z.int().min(0).max(255) });
const program = z.enum([tokenProgram, token2022Program]);
const balances = z.array(z.object({ accountIndex: z.int().min(0).max(255), owner: address,
  mint: address, programId: program, uiTokenAmount: units })).min(3).max(5);
const instruction = z.strictObject({ programId: address, accounts: z.array(address).max(15), data: z.string().max(370), stackHeight: z.number() });
const eventInstruction = instruction.extend({ data: z.string().max(Math.ceil(eventWithFeeSize * 1.366)) });
const token = z.strictObject({ program: z.string().optional(), programId: program, stackHeight: z.literal(2), parsed: z.strictObject({
  type: z.enum(['burn', 'burnChecked', 'transfer', 'transferChecked']),
  info: z.strictObject({ authority: address, account: address.optional(), mint: address.optional(), source: address.optional(),
    destination: address.optional(), amount: raw.optional(), tokenAmount: units.optional() }),
}) });
const shape = z.object({
  blockTime: z.int().nonnegative(),
  version: z.union([z.literal('legacy'), z.literal(0)]),
  transaction: z.object({ message: z.object({
    accountKeys: z.array(z.object({ pubkey: address, signer: z.boolean(), writable: z.boolean() })).max(256),
    instructions: z.array(z.union([instruction, setup, close])).min(1).max(8),
  }) }),
  meta: z.object({ preTokenBalances: balances, postTokenBalances: balances,
    innerInstructions: z.array(z.object({ index: z.int().nonnegative(), instructions: z.array(z.unknown()).min(3).max(4) })).min(1).max(3) }),
});

type Balance = z.infer<typeof balances>[number];
type Token = z.infer<typeof token>;
function change(pre: Map<string, Balance>, post: Map<string, Balance>, key: string, mint: string, owner: string) {
  const a = pre.get(key), b = post.get(key);
  if (!a || !b || a.owner !== owner || b.owner !== owner || a.mint !== mint || b.mint !== mint ||
      a.programId !== b.programId || a.uiTokenAmount.decimals !== b.uiTokenAmount.decimals) return;
  const { decimals, amount } = a.uiTokenAmount;
  if (mint === wsol && (decimals !== 9 || a.programId !== tokenProgram)) return;
  return { before: amount, after: b.uiTokenAmount.amount, decimals, program: a.programId };
}

function matchesAmount(ix: Token, amount: bigint, decimals: number) {
  const { type, info } = ix.parsed;
  return type.endsWith('Checked')
    ? info.tokenAmount?.amount === amount && info.tokenAmount.decimals === decimals && info.amount === undefined
    : info.amount === amount && info.tokenAmount === undefined;
}

type Side = { mint: string; vault: string; destination: string; program: string; decimals: number; lifecycle?: Lifecycle;
  before: string; after: string; amount: string; instruction: string };
type Proof = { pool: string; user: string; outer: number; base: Side; quote: Side; lpMint: string; lpAccount: string;
  lpRaw: string; lpDecimals: number; lpBefore: string; lpAfter: string; burnInstruction: string };
export type PumpResult = { proof: Proof } | { reason: string };

export function decodePumpSwap(result: unknown): PumpResult {
  const parsed = shape.safeParse(result);
  if (!parsed.success) return { reason: 'Unsupported transaction layout or incomplete token metadata.' };
  const { transaction: { message }, meta } = parsed.data;
  const keys = message.accountKeys;
  const byKey = new Map(keys.map(key => [key.pubkey, key]));
  const groups = new Map(meta.innerInstructions.map(g => [g.index, g.instructions]));
  const outer = message.instructions.findIndex(op => op.programId === pumpSwap);
  const group = groups.get(outer);
  const companions = message.instructions.flatMap((op, i) => 'parsed' in op ? [[i, op] as [number, typeof op]] : []);
  const ix = message.instructions[outer];
  if (byKey.size !== keys.length || keys.some((k, i) => k.signer && i > 0 && !keys[i-1].signer) ||
      !ix || !('accounts' in ix) || ix.programId !== pumpSwap || ix.accounts.length !== 15 ||
      !group || groups.size !== meta.innerInstructions.length ||
      message.instructions.some((op, i) => op.stackHeight !== 1 ||
        (i !== outer && 'accounts' in op && (op.programId !== compute || op.accounts.length || !byKey.has(compute))))) {
    return { reason: 'Expected one direct PumpSwap operation with uniquely bound instructions.' };
  }
  const data = bytes(ix.data, 32);
  if (!data || !data.subarray(0, 8).equals(withdraw)) return { reason: 'Unknown or non-withdraw instruction.' };
  const lp = data.readBigUInt64LE(8);
  const [pool, global, user, baseMint, quoteMint, lpMint, toBase, toQuote, lpAccount, baseVault, quoteVault,
    spl, spl22, authority, programId] = ix.accounts;
  const writable = [pool, lpMint, toBase, toQuote, lpAccount, baseVault, quoteVault];
  if (!lp || global !== config || spl !== tokenProgram || spl22 !== token2022Program || authority !== eventAuthority ||
      programId !== pumpSwap || new Set(ix.accounts).size !== 15 || ix.accounts.some(key => !byKey.has(key) || key === systemProgram) ||
      !byKey.get(user)?.signer || writable.some(key => !byKey.get(key)?.writable) || byKey.get(pool)?.signer) {
    return { reason: 'Withdrawal accounts, program identities or user signature do not match.' };
  }

  // The IDL constrains both vaults and all three mints through the selected Pool.
  // Reconcile those exact indices, including recipient and LP balances, independently of instruction order.
  const index = (rows: Balance[]) => new Map(rows.map(b => [keys[b.accountIndex]?.pubkey, b]));
  const pre = index(meta.preTokenBalances), post = index(meta.postTokenBalances);
  const tracked = new Set([baseVault, quoteVault, lpAccount, toBase, toQuote]);
  if (pre.size !== meta.preTokenBalances.length || post.size !== meta.postTokenBalances.length ||
      [...pre.keys(), ...post.keys()].some(k => !tracked.has(k))) return { reason: 'Invalid or ambiguous token balance index.' };
  groups.delete(outer);
  const paths = recipientLayout(companions, groups, outer, user, byKey, [
    { mint: baseMint, destination: toBase, program: pre.get(baseVault)?.programId ?? '' },
    { mint: quoteMint, destination: toQuote, program: pre.get(quoteVault)?.programId ?? '' },
  ]);
  if (!paths) return { reason: 'Unproven recipient setup, closure or unrelated instruction group.' };
  const lpChange = change(pre, post, lpAccount, lpMint, user);
  if (!lpChange || lpChange.program !== token2022Program || lpChange.before - lpChange.after !== lp) {
    return { reason: 'LP balance change does not establish the requested burn.' };
  }
  const actions: (Token & { path: string })[] = [];
  let event: Buffer | undefined;
  for (const [i, inner] of group.entries()) {
    const move = token.safeParse(inner);
    if (move.success) {
      actions.push({ ...move.data, path: outer + '.' + i });
      continue;
    }
    const log = eventInstruction.safeParse(inner).data;
    if (event) return { reason: 'Multiple unparsed inner instructions.' };
    if (!log) return { reason: 'Inner instruction does not match the token or event schema.' };
    if (log.programId !== pumpSwap || log.stackHeight !== 2) return { reason: 'Unexpected event program or CPI depth.' };
    if (log.accounts.length !== 1 || log.accounts[0] !== eventAuthority) return { reason: 'Unexpected event authority layout.' };
    event = bytes(log.data, eventSize) ?? bytes(log.data, eventWithFeeSize);
    if (!event) return { reason: 'Unsupported PumpSwap event length or encoding.' };
    if (!event.subarray(0, 16).equals(eventTag)) return { reason: 'Unsupported PumpSwap event discriminator.' };
    // A fee-bearing quote transfer needs separate gross debit and net recipient reconciliation.
    if (event.length === eventWithFeeSize && event.readBigUInt64LE(eventSize) !== 0n) {
      return { reason: 'Nonzero PumpSwap quote transfer fee is unsupported.' };
    }
  }
  const burn = actions.find(op => op.parsed.type === 'burn' || op.parsed.type === 'burnChecked');
  if (companions.length && (!event || actions[0]?.parsed.info.source !== baseVault ||
      actions[1]?.parsed.info.source !== quoteVault || actions[2] !== burn || actions[2]?.path !== outer + '.2')) {
    return { reason: 'Unsupported lifecycle transfer, burn or event ordering.' };
  }
  if (actions.length !== 3 || !burn || burn.programId !== token2022Program || burn.parsed.info.authority !== user ||
      burn.parsed.info.source !== undefined || burn.parsed.info.destination !== undefined ||
      burn.parsed.info.account !== lpAccount || burn.parsed.info.mint !== lpMint || !matchesAmount(burn, lp, lpChange.decimals)) {
    return { reason: 'Missing, ambiguous or conflicting LP burn.' };
  }
  const side = (vault: string, destination: string, mint: string, minimum: bigint): Side | undefined => {
    const from = change(pre, post, vault, mint, pool);
    if (!from) return;
    const amount = from.before - from.after;
    const move = actions.find(op => op.parsed.info.source === vault);
    if (!move || move.programId !== from.program || amount <= 0n || amount < minimum ||
        !matchesAmount(move, amount, from.decimals)) return;
    const { type, info } = move.parsed;
    if (info.authority !== pool || info.destination !== destination || info.account !== undefined ||
        !(type === 'transferChecked' ? info.mint === mint : type === 'transfer' && info.mint === undefined)) return;
    const lifecycle = paths.get(destination);
    const before = pre.get(destination), after = post.get(destination);
    if (companions.length && type !== 'transferChecked') return;
    if (Boolean(lifecycle?.created) !== !before || (lifecycle?.closeIndex !== undefined) !== !after) return;
    for (const entry of [before, after]) {
      if (entry && (entry.owner !== user || entry.mint !== mint || entry.programId !== from.program ||
          entry.uiTokenAmount.decimals !== from.decimals)) return;
    }
    // Only the validated fresh ATA path establishes an empty initialized token account.
    // Closure proves no numerical post balance or net SOL proceeds.
    if (after && after.uiTokenAmount.amount !== (lifecycle?.created ? amount : before!.uiTokenAmount.amount + amount)) return;
    return { mint, vault, destination, program: from.program, decimals: from.decimals, before: String(from.before),
      after: String(from.after), amount: String(amount), instruction: move.path, ...(lifecycle ? { lifecycle } : {}) };
  };
  const base = side(baseVault, toBase, baseMint, data.readBigUInt64LE(16));
  const quote = side(quoteVault, toQuote, quoteMint, data.readBigUInt64LE(24));
  if (!base || !quote) return { reason: 'Vaults, recipients, exact transfers or balance changes disagree.' };
  if (event) {
    const log = event;
    // Accept only the pre-reserve layout. No conversion of LP supply to a share of pool value.
    if (log.readBigInt64LE(16) !== BigInt(parsed.data.blockTime) || !log.subarray(24, 48).equals(data.subarray(8)) ||
        [toBase, toQuote, baseVault, quoteVault].some((key, i) => log.readBigUInt64LE(48 + 8 * i) !==
          (paths.get(key)?.created ? 0n : pre.get(key)?.uiTokenAmount.amount)) ||
        log.readBigUInt64LE(80) !== BigInt(base.amount) || log.readBigUInt64LE(88) !== BigInt(quote.amount) ||
        log.readBigUInt64LE(96) < lpChange.before ||
        [pool, user, toBase, toQuote, lpAccount].some((key, i) => encodeBase58(log.subarray(104 + 32 * i, 136 + 32 * i)) !== key)) {
      return { reason: 'PumpSwap event contradicts the withdrawal.' };
    }
  }
  return { proof: { pool, user, outer, base, quote, lpMint, lpAccount, lpRaw: String(lp), lpDecimals: lpChange.decimals,
    lpBefore: String(lpChange.before), lpAfter: String(lpChange.after), burnInstruction: burn.path } };
}
