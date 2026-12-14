import type {
  Coverage,
  Edge,
  EvidenceItem,
  FactStatus,
  Finding,
  Pattern,
  SchedulerObjective,
  SourceError,
  StopReason,
  TimelineRecord,
  Tool,
  Verdict,
  WalletRole,
} from '../shared/contract.ts';
import { isSolanaAddress, isSolanaSignature } from '../shared/solana.ts';
import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import { profiles } from '../engine/scheduler.ts';

export function truncateAddress(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

function plainDecimal(raw: string): string | null {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(raw);
  if (!match || raw.length > 512) return null;
  const [, sign, integral, fractional = '', exponent = '0'] = match;
  const digits = integral + fractional;
  if (!digits) return null;
  const point = integral.length + Number(exponent);
  const whole = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0').replace(/^0+(?=\d)/, '');
  const fraction = point < 0 ? '0'.repeat(-point) + digits : digits.slice(point);
  const negative = sign === '-' && /[1-9]/.test(digits);
  return `${negative ? '-' : ''}${whole}${fraction ? '.' + fraction : ''}`;
}

/**
 * Formats an exact decimal string for display without converting high-precision
 * values through IEEE-754 floating-point numbers.
 */
export function formatExactDecimal(value: string | number | null | undefined, maxDisplayDecimals = 8): string {
  if (value === null || value === undefined) return 'Unknown';
  const raw = typeof value === 'number' ? String(value) : value.trim();
  const plain = plainDecimal(raw);
  if (!plain) return raw || 'Unknown';
  const negative = plain.startsWith('-');
  const unsigned = negative ? plain.slice(1) : plain;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (!fracPart || /^0+$/.test(fracPart)) {
    return `${negative && intPart !== '0' ? '-' : ''}${formattedInt}`;
  }
  const trimmedFrac = fracPart.replace(/0+$/, '');
  if (trimmedFrac.length <= maxDisplayDecimals) {
    return `${negative ? '-' : ''}${formattedInt}.${trimmedFrac}`;
  }
  const firstNonZero = trimmedFrac.search(/[1-9]/);
  if (firstNonZero >= maxDisplayDecimals) {
    // Preserve leading significant digits for sub-cent / sub-nanounit magnitudes.
    const sigSlice = trimmedFrac.slice(0, firstNonZero + 3);
    return `${negative ? '-' : ''}${formattedInt}.${sigSlice}${sigSlice.length < trimmedFrac.length ? '…' : ''}`;
  }
  return `${negative ? '-' : ''}${formattedInt}.${trimmedFrac.slice(0, maxDisplayDecimals)}…`;
}

export function formatExactUsd(value: string | number | null | undefined): { display: string; exact: string | null } {
  if (value === null || value === undefined) return { display: 'Unknown', exact: null };
  const raw = typeof value === 'number' ? String(value) : value.trim();
  const plain = plainDecimal(raw);
  if (!plain) return { display: 'Unknown', exact: null };
  const negative = plain.startsWith('-');
  const formatted = formatExactDecimal(negative ? raw.slice(1) : raw, 6);
  return {
    display: `${negative ? '-$' : '$'}${formatted}`,
    exact: raw,
  };
}

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toISOString().replace('T', ' ').replace('.000Z', ' UTC').replace(/Z$/, ' UTC');
}

export function formatUtcShort(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toISOString().slice(11, 19) + ' UTC';
}

export function solscanAccountUrl(address: string): string | null {
  if (!isSolanaAddress(address) || isExampleIdentifier(address)) return null;
  return `https://solscan.io/account/${encodeURIComponent(address)}`;
}

export function solscanTxUrl(signature: string): string | null {
  if (!isSolanaSignature(signature) || isExampleIdentifier(signature)) return null;
  return `https://solscan.io/tx/${encodeURIComponent(signature)}`;
}

export function evidenceCitationLabel(item: EvidenceItem | undefined, fallbackId: string): string {
  const numMatch = fallbackId.match(/:(?:tool-(\d+):)?(\d+)$/);
  const tag = numMatch ? `#${numMatch[1] ? `${numMatch[1]}.` : ''}${numMatch[2]}` : fallbackId;
  if (!item) return `Evidence ${tag}`;
  const scope = item.scope;
  if (scope.startsWith('Provider token identity')) return `${tag} · Token Identity`;
  if (scope.startsWith('Finalized Solana mint')) return `${tag} · Mint Account`;
  if (scope.startsWith('Finalized token supply')) return `${tag} · Supply Cross-check`;
  if (scope.startsWith('Provider-reported versus')) return `${tag} · Authority Comparison`;
  if (scope.startsWith('Dated base-mint') || scope.startsWith('Earliest dated base-mint')) return `${tag} · Indexed Pool`;
  if (scope.startsWith('Provider-reported realized and unrealized')) return `${tag} · Creator PnL`;
  if (scope.startsWith('Provider-indexed inbound transfer')) return `${tag} · Transfer Candidates`;
  if (scope.startsWith('Candidate signature and transfer')) return `${tag} · RPC Tx Proof`;
  if (scope.startsWith('RPC verification of provider-indexed')) return `${tag} · RPC Aggregate`;
  if (scope.startsWith('Provider-ranked wallet slice')) return `${tag} · Ranked Traders`;
  if (scope.startsWith('Positive provider-reported realized PnL')) return `${tag} · Trader PnL`;
  if (scope.startsWith('Indexed token trade fills')) return `${tag} · Pool Trade Tape`;
  if (scope.startsWith('Removal events within')) return `${tag} · Liquidity Events`;
  if (scope.startsWith('Finalized PumpSwap withdrawal')) return `${tag} · PumpSwap Proof`;
  if (scope.startsWith('Provider-indexed pool liquidity removal')) return `${tag} · Indexed Removal`;
  if (scope.startsWith('Verified deposit senders')) return `${tag} · Deposit Summary`;
  if (scope.startsWith('Observed buy within five minutes')) return `${tag} · Early Buy`;
  return `${tag} · Evidence`;
}

export const verdictLabel = (verdict: Verdict): string => {
  switch (verdict) {
    case 'pattern_observed':
      return 'Pattern Observed';
    case 'not_observed':
      return 'Not Observed';
    case 'insufficient_evidence':
      return 'Insufficient Evidence';
  }
};

export const patternLabel = (pattern: Pattern | 'H4_none_matched' | null): string => {
  switch (pattern) {
    case 'H1_freeze_authority':
      return 'H1 · Active Freeze Authority Flag';
    case 'H2_liquidity_withdrawal':
      return 'H2 · Indexed Liquidity Removal';
    case 'H3_coordinated_deposits':
      return 'H3 · Verified Deposit & PnL Co-Occurrence';
    case 'H4_none_matched':
      return 'H4 · No Defined Pattern Observed';
    case null:
      return 'Unresolved Scope';
  }
};

export const toolLabel = (tool: Tool): string => {
  switch (tool) {
    case 'token_metadata':
      return 'Token Metadata';
    case 'indexed_pools':
      return 'Indexed Pools';
    case 'launch_tape':
      return 'Pool Trade Tape';
    case 'creator_pnl':
      return 'Creator Provider PnL';
    case 'creator_deposits':
      return 'Creator Inbound Transfers';
    case 'ranked_traders':
      return 'Ranked Traders Slice';
    case 'transaction_verification':
      return 'Finalized RPC Verification';
    case 'liquidity_events':
      return 'Indexed Liquidity Events';
    case 'withdrawal_verification':
      return 'PumpSwap Withdrawal Proof';
    case 'mint_verification':
      return 'Finalized Mint Verification';
  }
};

export const timelineLabel = (kind: TimelineRecord['kind']): string => {
  switch (kind) {
    case 'indexed_pool_created':
      return 'Indexed Pool Created';
    case 'first_observed_buy':
      return 'First Observed Buy Fill';
    case 'first_observed_sell':
      return 'First Observed Sell Fill';
    case 'verified_creator_deposit':
      return 'Verified Creator Deposit';
    case 'observed_liquidity_removal':
      return 'Observed Liquidity Removal';
    case 'observed_price_drawdown':
      return 'Observed Price Drawdown';
  }
};

export const edgeLabel = (kind: Edge['kind']): string => {
  switch (kind) {
    case 'deposited_to_creator_in_tx':
      return 'Verified Deposit to Creator';
    case 'cosigned_with_creator':
      return 'Co-Signed with Creator';
    case 'appears_in_multiple_deposit_txs':
      return 'Recurring Deposit Sender';
    case 'same_slot_as':
      return 'Same-Slot Timing (Non-Ownership)';
  }
};

export const walletRoleLabel = (role: WalletRole): string => {
  switch (role) {
    case 'creator_address':
      return 'Provider-Attributed Creator';
    case 'early_buyer':
      return 'Observed Early Buyer (≤5m)';
    case 'high_pnl_trader':
      return 'Ranked Positive-PnL Trader';
    case 'creator_linked_deposit_wallet':
      return 'Verified Deposit Sender';
  }
};

export const stopReasonLabel = (reason: StopReason, profile?: 'standard' | 'quick' | 'deep'): string => {
  const stepCap = profile ? profiles[profile]?.stepLimit ?? null : null;
  const durationCap = profile && profiles[profile] ? profiles[profile].caps.durationMs / 1000 + 's' : null;
  switch (reason) {
    case 'converged':
      return 'Converged — planner exhausted applicable checks';
    case 'no_progress':
      return 'Stopped early — two consecutive steps yielded no new evidence';
    case 'step_budget':
      return stepCap !== null ? `Step budget reached (${stepCap} steps max for ${profile} profile)` : 'Profile step budget reached';
    case 'request_budget':
      return 'Provider request or daily budget ceiling reached';
    case 'deadline':
      return durationCap !== null
        ? `Investigation wall-clock ceiling reached (${durationCap} for ${profile} profile)`
        : 'Profile wall-clock ceiling reached';
    case 'provider_unavailable':
      return 'Provider access unavailable';
  }
};

export const sourceErrorLabel = (code: SourceError): string => {
  switch (code) {
    case 'credentials_missing':
      return 'Server CoinGecko credentials not configured';
    case 'unauthorized':
      return 'CoinGecko API rejected authentication (401)';
    case 'forbidden':
      return 'Provider entitlement forbidden (403)';
    case 'unsupported':
      return 'Endpoint or network/DEX not supported by provider';
    case 'rate_limited':
      return 'Provider rate limit exceeded (429)';
    case 'http_error':
      return 'Upstream HTTP error';
    case 'timeout':
      return 'Provider request or run deadline timed out';
    case 'network_error':
      return 'Upstream network transport failure';
    case 'schema_mismatch':
      return 'Provider response failed schema validation';
    case 'request_budget':
      return 'Per-run provider request cap reached';
    case 'daily_budget':
      return 'Daily provider quota ceiling reached';
    case 'quota_exhausted':
      return 'Provider quota exhausted for this window';
    case 'quota_unavailable':
      return 'Live provider access is temporarily unavailable';
    case 'invalid_window':
      return 'Observation window outside valid provider bounds';
    case 'invalid_parameters':
      return 'Provider request parameters rejected';
    case 'invalid_cursor':
      return 'Provider pagination cursor invalid or expired';
    case 'rpc_error':
      return 'Solana RPC returned a JSON-RPC error';
    case 'body_too_large':
      return 'Provider response exceeded 2 MB safety limit';
    case 'access_expired':
      return 'CoinGecko access has expired. A renewed authorized grant is required for live investigations.';
  }
};

export const factStatusTone = (status: FactStatus): 'found' | 'absent' | 'unknown' => {
  if (status === 'FOUND') return 'found';
  if (status === 'ABSENT') return 'absent';
  return 'unknown';
};

export const coverageTone = (coverage: Coverage): 'sufficient' | 'partial' | 'unsupported' | 'failed' => {
  if (coverage === 'Sufficient') return 'sufficient';
  if (coverage === 'Partial') return 'partial';
  if (coverage === 'Unsupported') return 'unsupported';
  return 'failed';
};

export const verificationLabel = (verification: Finding['verification']): string => {
  switch (verification) {
    case 'provider_reported':
      return 'Provider Reported';
    case 'rpc_verified':
      return 'RPC Verified';
    case 'cross_referenced':
      return 'Cross-Referenced';
    case 'coverage_gap':
      return 'Coverage Gap';
  }
};

export const verificationDescription = (verification: Finding['verification']): string => {
  switch (verification) {
    case 'provider_reported':
      return 'Reported by CoinGecko on-chain indexing; not independently confirmed by finalized Solana RPC.';
    case 'rpc_verified':
      return 'Independently verified from finalized Solana RPC account state or parsed transaction instructions.';
    case 'cross_referenced':
      return 'Reconciled across CoinGecko indexed data and finalized Solana RPC observations.';
    case 'coverage_gap':
      return 'Incomplete, unsupported, or unavailable evidence. Never proves absence of activity.';
  }
};

export const objectiveReasonLabel = (reason: SchedulerObjective['reason']): string => {
  switch (reason) {
    case 'scoped_result':
      return 'Scoped result established';
    case 'incomplete_evidence':
      return 'Evidence incomplete or sampled';
    case 'prerequisite_unresolved':
      return 'Prerequisite unresolved (skipped)';
    case 'evidence_gate':
      return 'Skipped by evidence gate';
    case 'provider_unavailable':
      return 'Provider unavailable';
    case 'request_budget':
      return 'Request budget ceiling reached';
    case 'step_budget':
      return 'Step budget ceiling reached';
    case 'deadline':
      return 'Run deadline reached';
  }
};

export const tokenCapabilityLabel = (capability: string): string => {
  switch (capability) {
    case 'transfer_fee':
      return 'Transfer Fee Configured';
    case 'transfer_fee_authority':
      return 'Transfer-Fee Authority Active';
    case 'mint_close_authority':
      return 'Mint-Close Authority Active';
    case 'default_account_frozen':
      return 'Default Account State: Frozen';
    case 'non_transferable':
      return 'Non-Transferable Mint';
    case 'permanent_delegate':
      return 'Permanent Delegate Active';
    case 'transfer_hook_program':
      return 'Transfer Hook Program Set';
    case 'transfer_hook_authority':
      return 'Transfer Hook Authority Active';
    case 'pausable':
      return 'Pausable Extension Active';
    case 'paused':
      return 'Mint Currently Paused';
    default:
      return capability;
  }
};
