import type { Coverage, FactStatus, Report } from '../shared/contract.ts';
import type { LiquidityIntelligence, LiquidityIssue } from '../shared/forensics.ts';

type SupportState = 'supported' | 'unsupported' | 'not_applicable' | 'failed' | 'unknown';
// Preserve an exact fraction whenever a percentage would require rounding.
export function vaultShare(amount: unknown, before: unknown) {
  if (typeof amount !== 'string' || typeof before !== 'string' ||
      !/^[1-9]\d{0,19}$/.test(amount) || !/^[1-9]\d{0,19}$/.test(before) || BigInt(amount) > BigInt(before)) return 'Unknown';
  const scaled = BigInt(amount) * 1_000_000n;
  if (scaled % BigInt(before)) return amount + ' / ' + before;
  return String(Number(scaled / BigInt(before)) / 10_000) + '%';
}
const coverageLabels: Record<LiquidityIntelligence['coverage']['status'], Coverage> = {
  complete: 'Sufficient', partial: 'Partial', unsupported: 'Unsupported', unavailable: 'Failed',
};
export const liquidityIssueLabels: Record<LiquidityIssue, string> = {
  dex_outside_documentation: 'This DEX identifier is outside confirmed feed coverage',
  history_unavailable: 'The window extends before available history',
  invalid_parameters: 'Provider rejected a stated parameter',
  invalid_cursor: 'Cursor was invalid or expired',
  unsupported: 'Provider reported an untracked DEX or network',
  provider_failure: 'Provider request failed',
  incomplete_pagination: 'Feed pagination did not complete',
  malformed_rows: 'Malformed provider rows were excluded',
  conflicting_event_ids: 'Conflicting event IDs were excluded',
  filtered_rows: 'Rows outside the declared scope were excluded',
};

export function buildLiquidityIntelligence(report: Report) {
  const indexed = report.liquidity;
  const ev = report.evidence.find(item => indexed ? indexed.evidenceIds.includes(item.id) : item.scope.startsWith('Removal events within'));
  const poolEvidence = report.evidence.find(item => report.pool?.evidenceIds.includes(item.id));
  const h2 = report.hypotheses.find(item => item.pattern === 'H2_liquidity_withdrawal');
  const sourceError = ev?.sources.find(source => source.error)?.error ?? null;
  const events = indexed?.events ?? [];
  const verified = events.filter(event => event.dexOperationVerification === 'pumpswap_withdraw');
  const check = report.evidence.find(item => item.scope.startsWith('Finalized PumpSwap withdrawal'));
  const status = indexed?.coverage.status;
  const factStatus: FactStatus | null = indexed ? events.length ? 'FOUND' : status === 'complete' ? 'ABSENT' : 'UNKNOWN' : ev?.factStatus ?? null;
  let supportState: SupportState = 'unknown';
  if (status === 'unsupported' || h2?.availability === 'unsupported' || (!indexed && ev?.coverage === 'Unsupported')) supportState = 'unsupported';
  else if (status === 'unavailable' || ev?.coverage === 'Failed') supportState = 'failed';
  else if (h2?.availability === 'not_applicable') supportState = 'not_applicable';
  else if (factStatus === 'FOUND' || factStatus === 'ABSENT' || h2?.availability === 'supported') supportState = 'supported';
  const fields = ev?.fields ?? {};
  const str = (value: unknown) => typeof value === 'string' && value.length > 0 ? value : null;
  const num = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
  return {
    pool: report.pool, poolReserveSnapshotUsd: str(poolEvidence?.fields.reserveSnapshotUsd),
    poolVolume24hUsd: str(poolEvidence?.fields.volumeUsd24h), supportState, factStatus,
    coverage: status ? coverageLabels[status] : ev?.coverage ?? null, coverageStatus: status ?? null,
    issues: indexed?.coverage.issues ?? [], scopeComplete: indexed ? status === 'complete' : ev?.scopeComplete ?? false,
    observationWindow: indexed?.window ?? ev?.observationWindow ?? null,
    observedRemovalCount: indexed ? factStatus === 'UNKNOWN' ? null : events.length : num(fields.observedRemovalCount),
    firstObservedRemovalAt: indexed ? events[0]?.at ?? null : str(fields.firstObservedRemovalAt),
    observedRemovalVolumeUsd: indexed?.observedRemovalVolumeUsd ?? null,
    attemptedPages: indexed?.coverage.attemptedPages ?? num(fields.attemptedPages),
    returnedPages: indexed?.coverage.pagesRead ?? num(fields.returnedPages),
    providerRows: indexed?.coverage.returnedRows ?? num(fields.providerRows),
    excludedRows: indexed?.coverage.excludedRows ?? null,
    terminalCursor: indexed?.coverage.terminalCursor ?? (typeof fields.terminalCursor === 'boolean' ? fields.terminalCursor : null),
    sourceError, hypothesisReason: h2?.reason ?? null,
    evidenceId: ev?.id ?? null, poolEvidenceIds: report.pool?.evidenceIds ?? [],
    limitations: ev?.limitations ?? [], events, withdrawalCheck: check, verifiedCount: verified.length,
    nativeDexVerificationAvailable: verified.length > 0, historicalRemovalPercentAvailable: false,
  };
}
