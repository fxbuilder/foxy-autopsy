import { z } from 'zod';
import { address, signature } from './coingecko-schemas.ts';
import { isSolanaAddress, isSolanaSignature, systemProgram } from '../shared/solana.ts';
import { ExactNumber, RpcResponseError } from './transport.ts';
import { decodeMintAccount, maxMintAccountBytes } from './token-mint.ts';
import type { MintDecode } from './token-mint.ts';
import type { Budget, Result, Transport } from './transport.ts';
import { decodePumpSwap, pumpSwap, type PumpResult } from './pumpswap.ts';

const rpcOrigins = { solana: 'https://api.mainnet-beta.solana.com', publicnode: 'https://solana-rpc.publicnode.com',
  helius: 'https://mainnet.helius-rpc.com' } as const;
export type RpcEndpoint = keyof typeof rpcOrigins;
const instructions = z.array(z.unknown()).max(512);
const decimals = z.number().int().min(0).max(255);
const rawAmount = z.string().refine(value => /^\d{1,20}$/.test(value) && BigInt(value) <= 18_446_744_073_709_551_615n);
const tokenBalance = z.object({ accountIndex: z.number().int().nonnegative().max(255), mint: address, owner: address.nullish(),
  uiTokenAmount: z.object({ decimals }).nullish() });
const transaction = z.object({
  slot: z.number().int().nonnegative(),
  blockTime: z.number().int().nonnegative().max(253_402_300_799).nullish(),
  meta: z.object({ err: z.unknown(),
    innerInstructions: z.array(z.object({ index: z.number().int().min(0).max(511), instructions })).max(256).nullish(),
    preTokenBalances: z.array(tokenBalance).max(256).nullish(), postTokenBalances: z.array(tokenBalance).max(256).nullish(),
  }).nullable(),
  transaction: z.object({ signatures: z.array(signature).min(1).max(64), message: z.object({
    accountKeys: z.array(z.object({ pubkey: address, signer: z.boolean() })).min(1).max(256),
    instructions,
  }) }),
});
const systemTransfer = z.object({
  program: z.literal('system'), programId: z.literal(systemProgram),
  parsed: z.object({ type: z.literal('transfer'), info: z.object({
    source: address, destination: address,
    lamports: z.instanceof(ExactNumber).transform(value => value.literal)
      .pipe(rawAmount.refine(value => /^\d{1,20}$/.test(value) && BigInt(value) > 0n)),
  }) }),
});
const tokenInstruction = z.object({
  programId: z.enum(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']),
  parsed: z.object({ type: z.enum(['transfer', 'transferChecked']), info: z.object({ source: address, destination: address,
    authority: address, amount: rawAmount.optional(), mint: address.optional(),
    tokenAmount: z.object({ amount: rawAmount, decimals: decimals.optional() }).optional(),
  }) }),
});

export type RpcTransfer = { instruction: string; source: string; destination: string; asset: string; amountRaw: string; decimals: number | null };
export type RpcTransaction = {
  slot: number; blockTime: number | null; success: boolean; signers: string[]; feePayer: string;
  transfers: RpcTransfer[];
  pumpSwap?: PumpResult;
  tokenAccounts?: Record<string, { source: string; destination: string }>;
};

function decode(body: unknown, tx: string): RpcTransaction | null {
  const envelope = z.object({ jsonrpc: z.literal('2.0'), id: z.literal(1), error: z.unknown().optional(),
    result: z.unknown().optional() }).parse(body);
  if (envelope.error != null) throw new RpcResponseError();
  if (envelope.result === null) return null;
  const result = transaction.parse(envelope.result);
  if (result.transaction.signatures[0] !== tx || !result.meta || !Object.hasOwn(result.meta, 'err')) {
    throw new Error('RPC transaction identity or execution status is missing');
  }
  const { accountKeys, instructions } = result.transaction.message;
  const signers = accountKeys.filter(account => account.signer).map(account => account.pubkey);
  if (!accountKeys[0].signer || signers.length !== result.transaction.signatures.length || new Set(signers).size !== signers.length) {
    throw new Error('Invalid signer set');
  }
  const balances = new Map<string, { owner: string; mint: string } | null>();
  const mintDecimals = new Map<string, Set<number>>();
  for (const balance of [...(result.meta.preTokenBalances ?? []), ...(result.meta.postTokenBalances ?? [])]) {
    if (balance.uiTokenAmount) {
      const known = mintDecimals.get(balance.mint) ?? new Set<number>();
      known.add(balance.uiTokenAmount.decimals);
      mintDecimals.set(balance.mint, known);
    }
    const account = accountKeys[balance.accountIndex]?.pubkey;
    if (!account || !balance.owner) continue;
    const previous = balances.get(account);
    const inconsistent = previous === null || (previous && (previous.owner !== balance.owner || previous.mint !== balance.mint));
    balances.set(account, inconsistent ? null : { owner: balance.owner, mint: balance.mint });
  }
  const inner = result.meta.innerInstructions ?? [];
  if (new Set(inner.map(group => group.index)).size !== inner.length || inner.some(group => group.index >= instructions.length)) {
    throw new Error('Invalid inner instruction identities');
  }
  const located = [...instructions.map((ix, index) => ({ ix, instruction: String(index) })),
    ...inner.flatMap(group => group.instructions.map((ix, index) => ({ ix, instruction: `${group.index}.${index}` })))];
  const transfers: RpcTransfer[] = [];
  const tokenAccounts: NonNullable<RpcTransaction['tokenAccounts']> = {};
  for (const { instruction, ix } of located) {
    const native = systemTransfer.safeParse(ix);
    if (native.success) {
      const { source, destination, lamports } = native.data.parsed.info;
      transfers.push({ instruction, source, destination, asset: systemProgram, amountRaw: lamports, decimals: 9 });
      continue;
    }
    const token = tokenInstruction.safeParse(ix);
    if (!token.success) continue;
    const { type, info } = token.data.parsed;
    const from = balances.get(info.source);
    const to = balances.get(info.destination);
    if (!from || !to || from.owner !== info.authority || from.mint !== to.mint) continue;
    const amount = type === 'transferChecked' && info.mint === from.mint ? info.tokenAmount?.amount
      : type === 'transfer' ? info.amount : undefined;
    if (amount) {
      const known = new Set(mintDecimals.get(from.mint));
      if (type === 'transferChecked' && info.tokenAmount?.decimals !== undefined) known.add(info.tokenAmount.decimals);
      transfers.push({ instruction, source: from.owner, destination: to.owner, asset: from.mint,
        amountRaw: BigInt(amount).toString(), decimals: known.size === 1 ? [...known][0] : null });
      tokenAccounts[instruction] = { source: info.source, destination: info.destination };
    }
  }
  const pump = result.meta.err === null && instructions.some(ix =>
    ix && typeof ix === 'object' && 'programId' in ix && ix.programId === pumpSwap);
  return { slot: result.slot, blockTime: result.blockTime ?? null, success: result.meta.err === null,
    ...(pump ? { pumpSwap: decodePumpSwap(envelope.result) } : {}),
    signers, feePayer: accountKeys[0].pubkey, transfers, ...(Object.keys(tokenAccounts).length ? { tokenAccounts } : {}) };
}

const envelope = z.object({ jsonrpc: z.literal('2.0'), id: z.literal(1), error: z.unknown().optional(), result: z.unknown().optional() });
const context = z.object({ slot: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) });
const accountInfo = z.object({ context, value: z.object({
  data: z.tuple([z.string().max(Math.ceil(maxMintAccountBytes / 3) * 4), z.literal('base64')]), owner: address,
  space: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
}).nullable() });
const tokenSupply = z.object({ context, value: z.object({ amount: z.string().regex(/^\d{1,20}$/), decimals }) });

export type MintObservation = { slot: number } & ({ state: 'missing' } | { state: 'present'; owner: string; decode: MintDecode });
export type SupplyObservation = { slot: number; amountRaw: string; decimals: number };

function rpcResult(body: unknown): unknown {
  const parsed = envelope.parse(body);
  if (parsed.error != null) throw new RpcResponseError();
  return parsed.result;
}

function decodeMint(body: unknown): MintObservation {
  const result = accountInfo.parse(rpcResult(body));
  const { slot } = result.context;
  if (!result.value) return { slot, state: 'missing' };
  const bytes = Buffer.from(result.value.data[0], 'base64');
  // Reject non-canonical base64 and any disagreement between the returned length and the decoded bytes.
  if (bytes.toString('base64') !== result.value.data[0] || bytes.length !== result.value.space) throw new Error('RPC account data is inconsistent');
  return { slot, state: 'present', owner: result.value.owner, decode: decodeMintAccount(result.value.owner, new Uint8Array(bytes)) };
}

export class SolanaRpc {
  readonly transport: Transport;
  readonly ttlMs: number;
  readonly origin: string;
  #url: string;

  constructor(transport: Transport, ttlMs: number, endpoint: RpcEndpoint = 'solana', apiKey?: string) {
    if (!Object.hasOwn(rpcOrigins, endpoint)) throw new Error('Unknown Solana RPC endpoint');
    this.transport = transport;
    this.ttlMs = ttlMs;
    this.origin = rpcOrigins[endpoint];
    const url = new URL(this.origin);
    if (endpoint === 'helius') {
      if (!apiKey?.trim()) throw new Error('The selected RPC endpoint requires a server credential');
      url.searchParams.set('api-key', apiKey);
    }
    this.#url = url.href;
  }

  // Mint state is mutable, so the shared cache lifetime is capped. The returned slot anchors every observation.
  getMintAccount(mint: string, budget: Budget): Promise<Result<MintObservation>> {
    if (!isSolanaAddress(mint)) throw new Error('Invalid mint address');
    const options = { encoding: 'base64', commitment: 'finalized' };
    return this.transport.request({
      source: { provider: 'solana_rpc', origin: this.origin, endpoint: 'getAccountInfo', params: { address: mint, ...options } },
      url: this.#url, init: { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, options] }) },
      ttlMs: Math.min(this.ttlMs, 15_000), parse: decodeMint,
    }, budget);
  }

  getTokenSupply(mint: string, budget: Budget): Promise<Result<SupplyObservation>> {
    if (!isSolanaAddress(mint)) throw new Error('Invalid mint address');
    const options = { commitment: 'finalized' };
    return this.transport.request({
      source: { provider: 'solana_rpc', origin: this.origin, endpoint: 'getTokenSupply', params: { address: mint, ...options } },
      url: this.#url, init: { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenSupply', params: [mint, options] }) },
      ttlMs: Math.min(this.ttlMs, 15_000), parse: body => {
        const result = tokenSupply.parse(rpcResult(body));
        return { slot: result.context.slot, amountRaw: result.value.amount, decimals: result.value.decimals };
      },
    }, budget);
  }

  getTransaction(tx: string, budget: Budget): Promise<Result<RpcTransaction | null>> {
    if (!isSolanaSignature(tx)) throw new Error('Invalid transaction signature');
    const options = { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 };
    return this.transport.request({
      source: { provider: 'solana_rpc', origin: this.origin, endpoint: 'getTransaction', params: { signature: tx, ...options } },
      url: this.#url, init: { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [tx, options] }) },
      ttlMs: this.ttlMs, exactNumbers: 'lamports', parse: body => decode(body, tx),
    }, budget);
  }
}
