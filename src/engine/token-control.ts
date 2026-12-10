import type { MintObservation, SupplyObservation } from '../providers/solana-rpc.ts';
import type { Authority, ExtensionEntry, MintDecode } from '../providers/token-mint.ts';
import { extensionLabel } from '../providers/token-mint.ts';
import type { Fields } from '../shared/contract.ts';

export const controlScope = 'Finalized Solana mint account state';
export const supplyScope = 'Finalized token supply cross-check';
export const reconciliationScope = 'Provider-reported versus RPC-verified token controls';
export type AuthorityState = 'active' | 'none' | 'unknown';
export type Comparison = 'agree' | 'contradiction' | 'possible_timing_difference' | 'provider_not_reported' | 'rpc_unverified';
export type ProviderFlag = 'yes' | 'no' | null | undefined;
type Verified = Extract<MintDecode, { ok: true }>;

const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
const state = (authority: Authority): AuthorityState => authority.state;
const address = (authority: Authority) => authority.state === 'active' ? authority.address : null;

// Comparison describes the flags against the RPC reference. For the same mint incarnation, revocation permits only
// active -> none. The provider has no chain slot, so the comparison alone cannot establish which state came first.
export function compareAuthority(provider: ProviderFlag, rpc: AuthorityState): Comparison {
  if (rpc === 'unknown') return 'rpc_unverified';
  if (provider == null) return 'provider_not_reported';
  if (provider === 'yes') return rpc === 'active' ? 'agree' : 'possible_timing_difference';
  return rpc === 'none' ? 'agree' : 'contradiction';
}

export function revocationOrder(comparison: Comparison) {
  if (comparison === 'contradiction') return 'rpc_before_provider';
  if (comparison === 'possible_timing_difference') return 'provider_before_rpc';
  return null;
}

function capabilities(entries: ExtensionEntry[]): string[] {
  const found: string[] = [];
  for (const { type, details } of entries.filter(entry => entry.support === 'decoded')) {
    if (type === 1) {
      if (details.olderBasisPoints !== 0 || details.newerBasisPoints !== 0) found.push('transfer_fee');
      if (details.configAuthority !== null || details.withdrawWithheldAuthority !== null) found.push('transfer_fee_authority');
    } else if (type === 3 && details.closeAuthority !== null) found.push('mint_close_authority');
    else if (type === 6 && details.state === 'frozen') found.push('default_account_frozen');
    else if (type === 9) found.push('non_transferable');
    else if (type === 12 && details.delegate !== null) found.push('permanent_delegate');
    else if (type === 14) {
      if (details.programId !== null) found.push('transfer_hook_program');
      if (details.authority !== null) found.push('transfer_hook_authority');
    } else if (type === 26) {
      if (details.authority !== null || details.paused === true) found.push('pausable');
      if (details.paused === true) found.push('paused');
    }
  }
  return found;
}

function extensionFields(decode: Verified): Fields {
  const fields: Fields = {};
  for (const entry of decode.extensions) {
    if (entry.support !== 'decoded') continue;
    for (const [name, value] of Object.entries(entry.details)) fields[`${lower(entry.name)}.${name}`] = value;
  }
  return fields;
}

export function mintFields(observation: MintObservation): { found: boolean; fields: Fields; limitations: string[] } {
  const base = ['Finalized account state at the reported slot. Authority and capability values describe configuration then, not historical use or intent.'];
  if (observation.state === 'missing') {
    return { found: false, fields: { verificationOutcome: 'account_not_found', rpcSlot: observation.slot, commitment: 'finalized' }, limitations: [
      'The finalized RPC state at the reported slot contains no account at this address. Token controls were not verified.'] };
  }
  const { decode } = observation;
  if (!decode.ok) {
    const outcome = { wrong_owner: 'wrong_program_owner', not_a_token_mint: 'not_a_token_mint', uninitialized_mint: 'uninitialized_mint',
      invalid_layout: 'invalid_layout' }[decode.reason];
    return { found: false, fields: { verificationOutcome: outcome, rpcSlot: observation.slot, commitment: 'finalized', ownerProgram: observation.owner },
      limitations: ['The account is not a valid initialized SPL Token or Token-2022 mint under its owning program. Token controls were not verified.'] };
  }
  const labels = (support: ExtensionEntry['support']) => decode.extensions.filter(entry => entry.support === support).map(entry => extensionLabel(entry.type));
  const notes = [...base, 'Supply is minted supply in base units. It does not establish circulating supply.'];
  if (decode.extensionStatus === 'partial') notes.push('Some Token-2022 extensions are present but were not interpreted. Their effects are not verified.');
  if (decode.extensionStatus === 'malformed') notes.push('The Token-2022 extension region failed validation. Extension capabilities are unverified.');
  if (decode.extensions.some(entry => entry.type === 1 && entry.support === 'decoded')) {
    notes.push('Both configured transfer-fee schedules are shown. The schedule in force for the current epoch was not determined.');
  }
  return { found: true, limitations: notes, fields: {
    verificationOutcome: 'verified_mint', rpcSlot: observation.slot, commitment: 'finalized', ownerProgram: observation.owner,
    tokenProgram: decode.program, accountLayout: decode.layout, mintInitialized: true, supplyRaw: decode.supplyRaw, decimals: decode.decimals,
    mintAuthorityState: state(decode.mintAuthority), mintAuthority: address(decode.mintAuthority),
    freezeAuthorityState: state(decode.freezeAuthority), freezeAuthority: address(decode.freezeAuthority),
    extensionStatus: decode.extensionStatus, extensionTypes: decode.extensions.map(entry => extensionLabel(entry.type)),
    extensionsInterpreted: labels('decoded'),
    extensionsNotInterpreted: [...labels('recognized_not_interpreted'), ...labels('invalid_length')],
    extensionsUnknown: labels('unknown'),
    activeCapabilities: capabilities(decode.extensions), ...extensionFields(decode),
  } };
}

export type SupplyCheck = { outcome: 'matched' | 'different_slot_difference' | 'conflict'; sameSlot: boolean; fields: Fields };

// A same-slot disagreement or any decimals disagreement is a conflict. Supply can legitimately change between slots through
// minting or burning, so a supply difference at different slots is a timing difference, never a contradiction.
export function checkSupply(account: MintObservation & { state: 'present' }, supply: SupplyObservation): SupplyCheck {
  const decode = account.decode as Verified;
  const sameSlot = supply.slot === account.slot;
  const supplyEqual = supply.amountRaw === decode.supplyRaw;
  const decimalsEqual = supply.decimals === decode.decimals;
  const outcome = !decimalsEqual || (sameSlot && !supplyEqual) ? 'conflict' : supplyEqual ? 'matched' : 'different_slot_difference';
  return { outcome, sameSlot, fields: { accountSlot: account.slot, supplySlot: supply.slot, slotRelation: sameSlot ? 'same_slot' : 'different_slots',
    accountSupplyRaw: decode.supplyRaw, rpcSupplyRaw: supply.amountRaw, accountDecimals: decode.decimals, rpcDecimals: supply.decimals,
    supplyMatchesAccount: supplyEqual, decimalsMatch: decimalsEqual, crossCheckOutcome: outcome } };
}
