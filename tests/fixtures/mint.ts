export const _synthetic = true;
import { encodeBase58 } from '../../src/shared/solana.ts';

export const legacyProgram = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const token2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const keyOf = (fill: number) => encodeBase58(new Uint8Array(32).fill(fill));

type MintOptions = { mintAuthority?: number | null; freezeAuthority?: number | null; supply?: bigint; decimals?: number;
  init?: number; mintTag?: number; freezeTag?: number };

/** The 82-byte base mint layout shared by SPL Token and Token-2022. */
export function mintBytes(options: MintOptions = {}): Uint8Array {
  const bytes = new Uint8Array(82);
  const view = new DataView(bytes.buffer);
  const mint = options.mintAuthority === undefined ? 7 : options.mintAuthority;
  const freeze = options.freezeAuthority === undefined ? 8 : options.freezeAuthority;
  view.setUint32(0, options.mintTag ?? (mint === null ? 0 : 1), true);
  if (mint !== null) bytes.fill(mint, 4, 36);
  view.setBigUint64(36, options.supply ?? 1_000_000n, true);
  bytes[44] = options.decimals ?? 6;
  bytes[45] = options.init ?? 1;
  view.setUint32(46, options.freezeTag ?? (freeze === null ? 0 : 1), true);
  if (freeze !== null) bytes.fill(freeze, 50, 82);
  return bytes;
}

export const tlv = (type: number, value: Uint8Array) => {
  const out = new Uint8Array(4 + value.length);
  new DataView(out.buffer).setUint16(0, type, true);
  new DataView(out.buffer).setUint16(2, value.length, true);
  out.set(value, 4);
  return out;
};

/** Token-2022 extended layout: base mint, zero padding to 165 bytes, account type byte, then TLV records. */
export function extended(base: Uint8Array, entries: Uint8Array[], accountType = 1, trailing = 0): Uint8Array {
  const body = entries.reduce((sum, entry) => sum + entry.length, 0);
  const out = new Uint8Array(166 + body + trailing);
  out.set(base, 0);
  out[165] = accountType;
  let offset = 166;
  for (const entry of entries) { out.set(entry, offset); offset += entry.length; }
  return out;
}

export const permanentDelegate = (fill = 9) => tlv(12, new Uint8Array(32).fill(fill));
export const transferHook = (authority = 3, program = 4) => {
  const value = new Uint8Array(64);
  value.fill(authority, 0, 32);
  value.fill(program, 32, 64);
  return tlv(14, value);
};
export function transferFee(basisPoints = 250) {
  const value = new Uint8Array(108);
  const view = new DataView(value.buffer);
  value.fill(5, 0, 32);
  value.fill(6, 32, 64);
  view.setBigUint64(64, 12n, true);
  view.setBigUint64(72, 100n, true); view.setBigUint64(80, 5000n, true); view.setUint16(88, 100, true);
  view.setBigUint64(90, 200n, true); view.setBigUint64(98, 9000n, true); view.setUint16(106, basisPoints, true);
  return tlv(1, value);
}

export const accountInfo = (slot: number, owner: string, data: Uint8Array | null) => ({ jsonrpc: '2.0', id: 1, result: {
  context: { slot, apiVersion: '2.0.0' },
  value: data ? { data: [Buffer.from(data).toString('base64'), 'base64'], executable: false, lamports: 1_461_600, owner, rentEpoch: 0, space: data.length } : null,
} });
export const tokenSupply = (slot: number, amount: string, decimals: number) => ({ jsonrpc: '2.0', id: 1, result: {
  context: { slot }, value: { amount, decimals, uiAmount: null, uiAmountString: '0' },
} });
