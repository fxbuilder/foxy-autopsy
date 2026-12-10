// Dependency-free decoder for SPL Token and Token-2022 mint accounts.
// Layouts: https://github.com/solana-program/token (Mint, 82 bytes) and
// https://github.com/solana-program/token-2022 (base mint, zero padding to 165 bytes, account type byte, TLV extensions).
// The extension type numbers follow the Token-2022 `ExtensionType` enum. Decoding is fail-closed: anything that is not a
// provably valid initialized mint under the owning program is rejected, never coerced into a token.
import { encodeBase58 } from '../shared/solana.ts';

export const tokenProgram = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const token2022Program = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export type TokenProgramName = 'spl_token' | 'token_2022';

const mintLength = 82;
const accountLength = 165;
const multisigLength = 355;
const accountTypeOffset = accountLength;
const tlvOffset = accountLength + 1;
export const maxMintAccountBytes = 16_384;

export type Authority = { state: 'none' } | { state: 'active'; address: string };
export type ExtensionSupport = 'decoded' | 'recognized_not_interpreted' | 'unknown' | 'invalid_length';
export type ExtensionDetails = Record<string, string | number | boolean | null>;
export type ExtensionEntry = { type: number; name: string; length: number; support: ExtensionSupport; details: ExtensionDetails };
export type ExtensionStatus = 'none' | 'decoded' | 'partial' | 'malformed';
export type MintFailure = 'wrong_owner' | 'not_a_token_mint' | 'uninitialized_mint' | 'invalid_layout';
export type MintDecode =
  | { ok: true; program: TokenProgramName; layout: 'base_82' | 'token_2022_extended'; supplyRaw: string; decimals: number;
    mintAuthority: Authority; freezeAuthority: Authority; extensionStatus: ExtensionStatus; extensions: ExtensionEntry[] }
  | { ok: false; reason: MintFailure };

const names: Record<number, string> = {
  1: 'TransferFeeConfig', 2: 'TransferFeeAmount', 3: 'MintCloseAuthority', 4: 'ConfidentialTransferMint',
  5: 'ConfidentialTransferAccount', 6: 'DefaultAccountState', 7: 'ImmutableOwner', 8: 'MemoTransfer', 9: 'NonTransferable',
  10: 'InterestBearingConfig', 11: 'CpiGuard', 12: 'PermanentDelegate', 13: 'NonTransferableAccount', 14: 'TransferHook',
  15: 'TransferHookAccount', 16: 'ConfidentialTransferFeeConfig', 17: 'ConfidentialTransferFeeAmount', 18: 'MetadataPointer',
  19: 'TokenMetadata', 20: 'GroupPointer', 21: 'TokenGroup', 22: 'GroupMemberPointer', 23: 'TokenGroupMember',
  24: 'ConfidentialMintBurn', 25: 'ScaledUiAmountConfig', 26: 'PausableConfig', 27: 'PausableAccount',
};
export const extensionLabel = (type: number) => names[type] ? `${names[type]}(${type})` : `unknown(${type})`;

const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);
const zero = (data: Uint8Array) => data.every(byte => byte === 0);
const key = (data: Uint8Array, offset: number) => encodeBase58(data.subarray(offset, offset + 32));
const optionalKey = (data: Uint8Array, offset: number): string | null => {
  const bytes = data.subarray(offset, offset + 32);
  return zero(bytes) ? null : encodeBase58(bytes);
};
const u64 = (data: Uint8Array, offset: number) => view(data).getBigUint64(offset, true).toString();
const u16 = (data: Uint8Array, offset: number) => view(data).getUint16(offset, true);

function coption(data: Uint8Array, offset: number): Authority | undefined {
  const tag = view(data).getUint32(offset, true);
  if (tag === 0) return { state: 'none' };
  if (tag === 1) return { state: 'active', address: key(data, offset + 4) };
  return undefined;
}

type Fixed = { length: number; read: (value: Uint8Array) => ExtensionDetails };
const fee = (value: Uint8Array, offset: number, prefix: string): ExtensionDetails => ({
  [`${prefix}Epoch`]: u64(value, offset), [`${prefix}MaximumFeeRaw`]: u64(value, offset + 8), [`${prefix}BasisPoints`]: u16(value, offset + 16),
});
// Only layouts with a fixed length that this decoder can verify are interpreted. Everything else is disclosed, never guessed.
const interpreted: Record<number, Fixed> = {
  1: { length: 108, read: value => ({ configAuthority: optionalKey(value, 0), withdrawWithheldAuthority: optionalKey(value, 32),
    withheldAmountRaw: u64(value, 64), ...fee(value, 72, 'older'), ...fee(value, 90, 'newer') }) },
  3: { length: 32, read: value => ({ closeAuthority: optionalKey(value, 0) }) },
  6: { length: 1, read: value => ({ state: value[0] === 0 ? 'uninitialized' : value[0] === 1 ? 'initialized' : value[0] === 2 ? 'frozen' : null }) },
  9: { length: 0, read: () => ({ nonTransferable: true }) },
  12: { length: 32, read: value => ({ delegate: optionalKey(value, 0) }) },
  14: { length: 64, read: value => ({ authority: optionalKey(value, 0), programId: optionalKey(value, 32) }) },
  26: { length: 33, read: value => ({ authority: optionalKey(value, 0), paused: value[32] === 1 ? true : value[32] === 0 ? false : null }) },
};

function parseExtensions(data: Uint8Array): { status: ExtensionStatus; entries: ExtensionEntry[] } {
  const entries: ExtensionEntry[] = [];
  const seen = new Set<number>();
  let offset = tlvOffset;
  const malformed = () => ({ status: 'malformed' as const, entries });
  while (offset < data.length) {
    if (data.length - offset < 4) return zero(data.subarray(offset)) ? finish(entries) : malformed();
    const type = u16(data, offset);
    const length = u16(data, offset + 2);
    if (type === 0) return zero(data.subarray(offset)) ? finish(entries) : malformed();
    const start = offset + 4;
    if (start + length > data.length || seen.has(type)) return malformed();
    seen.add(type);
    const shape = interpreted[type];
    const value = data.subarray(start, start + length);
    if (shape && shape.length !== length) entries.push({ type, name: names[type], length, support: 'invalid_length', details: {} });
    else if (shape) entries.push({ type, name: names[type], length, support: 'decoded', details: shape.read(value) });
    else entries.push({ type, name: names[type] ?? 'unknown', length, support: names[type] ? 'recognized_not_interpreted' : 'unknown', details: {} });
    offset = start + length;
  }
  return finish(entries);
}

function finish(entries: ExtensionEntry[]): { status: ExtensionStatus; entries: ExtensionEntry[] } {
  if (entries.some(entry => entry.support === 'invalid_length')) return { status: 'malformed', entries };
  if (!entries.length) return { status: 'none', entries };
  return { status: entries.every(entry => entry.support === 'decoded') ? 'decoded' : 'partial', entries };
}

export function decodeMintAccount(owner: string, data: Uint8Array): MintDecode {
  const fail = (reason: MintFailure): MintDecode => ({ ok: false, reason });
  const program: TokenProgramName | undefined = owner === tokenProgram ? 'spl_token' : owner === token2022Program ? 'token_2022' : undefined;
  if (!program) return fail('wrong_owner');
  if (data.length > maxMintAccountBytes) return fail('invalid_layout');
  if (data.length === accountLength || data.length === multisigLength) return fail('not_a_token_mint');
  if (program === 'spl_token' ? data.length !== mintLength : data.length < mintLength || (data.length > mintLength && data.length < tlvOffset)) {
    return fail('invalid_layout');
  }
  const extended = program === 'token_2022' && data.length > mintLength;
  if (extended) {
    const accountType = data[accountTypeOffset];
    if (accountType === 2) return fail('not_a_token_mint');
    if (accountType !== 1 || !zero(data.subarray(mintLength, accountLength))) return fail('invalid_layout');
  }
  const initialized = data[45];
  if (initialized !== 0 && initialized !== 1) return fail('invalid_layout');
  const mintAuthority = coption(data, 0);
  const freezeAuthority = coption(data, 46);
  if (!mintAuthority || !freezeAuthority) return fail('invalid_layout');
  if (initialized === 0) return fail('uninitialized_mint');
  const { status, entries } = extended ? parseExtensions(data) : { status: 'none' as const, entries: [] };
  return { ok: true, program, layout: extended ? 'token_2022_extended' : 'base_82', supplyRaw: u64(data, 36), decimals: data[44],
    mintAuthority, freezeAuthority, extensionStatus: status, extensions: entries };
}
