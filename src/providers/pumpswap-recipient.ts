import { z } from 'zod';
import { systemProgram } from '../shared/solana.ts';
import { address } from './coingecko-schemas.ts';
import { tokenProgram } from './token-mint.ts';
import { ExactNumber } from './transport.ts';

export const wsol = 'So11111111111111111111111111111111111111112';
const ata = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const outer = { stackHeight: z.literal(1), program: z.string().optional() };
export const setup = z.strictObject({ ...outer, programId: z.literal(ata), parsed: z.strictObject({
  type: z.enum(['create', 'createIdempotent']),
  info: z.strictObject({ source: address, wallet: address, account: address, mint: address,
    systemProgram: z.literal(systemProgram), tokenProgram: address }),
}) });
export const close = z.strictObject({ ...outer, programId: z.literal(tokenProgram), parsed: z.strictObject({
  type: z.literal('closeAccount'), info: z.strictObject({ account: address, owner: address, destination: address }),
}) });

const tokenCpi = { stackHeight: z.literal(2), programId: z.literal(tokenProgram), program: z.string().optional() };
const creation = z.tuple([
  z.strictObject({ ...tokenCpi, parsed: z.strictObject({ type: z.literal('getAccountDataSize'),
    info: z.strictObject({ mint: address, extensionTypes: z.tuple([z.literal('immutableOwner')]) }) }) }),
  z.strictObject({ ...tokenCpi, programId: z.literal(systemProgram), parsed: z.strictObject({
    type: z.literal('createAccount'), info: z.strictObject({ source: address, newAccount: address, space: z.literal(165),
      owner: z.literal(tokenProgram), lamports: z.instanceof(ExactNumber).refine(n => /^[1-9]\d{0,19}$/.test(n.literal) &&
        BigInt(n.literal) <= 0xffffffffffffffffn) }),
  }) }),
  z.strictObject({ ...tokenCpi, parsed: z.strictObject({ type: z.literal('initializeImmutableOwner'),
    info: z.strictObject({ account: address }) }) }),
  z.strictObject({ ...tokenCpi, parsed: z.strictObject({ type: z.literal('initializeAccount3'),
    info: z.strictObject({ account: address, mint: address, owner: address }) }) }),
]);

type Companion = z.infer<typeof setup> | z.infer<typeof close>;
export type Lifecycle = { setupIndex?: number; created?: boolean; closeIndex?: number };
type Recipient = { mint: string; destination: string; program: string };

// A finalized successful ATA program call enforces the wallet, token-program and mint PDA.
// Idempotent creation alone is not evidence that the account was newly initialized.
export function recipientLayout(companions: [number, Companion][], groups: Map<number, unknown[]>,
  outerIndex: number, user: string, keys: ReadonlyMap<string, { writable: boolean }>, recipients: Recipient[]) {
  const paths = new Map<string, Lifecycle>();
  for (const [index, op] of companions) {
    const { parsed } = op;
    const key = parsed.info.account;
    const target = recipients.find(r => r.destination === key);
    if (!target || !keys.has(op.programId)) return;
    const path = paths.get(key) ?? {};
    paths.set(key, path);
    const inner = groups.get(index);
    if (parsed.type === 'closeAccount') {
      if (index <= outerIndex || path.closeIndex !== undefined || inner || target.mint !== wsol ||
          target.program !== tokenProgram || parsed.info.owner !== user || parsed.info.destination !== user ||
          !keys.get(user)?.writable) return;
      path.closeIndex = index;
      continue;
    }
    const { info } = parsed;
    if (index >= outerIndex || path.setupIndex !== undefined || info.source !== user || info.wallet !== user ||
        !keys.has(systemProgram) || info.mint !== target.mint || info.tokenProgram !== target.program) return;
    path.setupIndex = index;
    if (!inner) {
      if (parsed.type !== 'createIdempotent') return;
      continue;
    }
    const steps = creation.safeParse(inner).data;
    if (!steps || target.program !== tokenProgram || !keys.get(user)?.writable) return;
    const [size, create, immutable, init] = steps.map(step => step.parsed);
    if (size.type !== 'getAccountDataSize' || size.info.mint !== target.mint ||
        create.type !== 'createAccount' || create.info.source !== user || create.info.newAccount !== key ||
        immutable.type !== 'initializeImmutableOwner' || immutable.info.account !== key ||
        init.type !== 'initializeAccount3' || init.info.mint !== target.mint || init.info.owner !== user ||
        init.info.account !== key) return;
    path.created = true;
    groups.delete(index);
  }
  if (groups.size) return;
  return paths;
}
