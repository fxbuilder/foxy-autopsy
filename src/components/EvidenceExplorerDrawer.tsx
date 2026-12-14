'use client';

import { useContext, useRef } from 'react';
import type { EvidenceItem } from '../shared/contract.ts';
import { dataAttribution } from '../shared/contract.ts';
import {
  evidenceCitationLabel,
  formatExactDecimal,
  formatExactUsd,
  formatUtcTimestamp,
  sourceErrorLabel,
} from '../lib/format.ts';
import { CopyableIdentifier, CoverageBadge, FactStatusBadge, SyntheticEvidence } from './ForensicBadges.tsx';
import { useDialogInteraction } from './useDialogInteraction.ts';

const USD_FIELDS = new Set([
  'providerRealizedPnlUsd',
  'providerUnrealizedPnlUsd',
  'linkedProviderRealizedPnlUsd',
  'unverifiedCandidateProviderRealizedPnlUsd',
  'observedBuyNotionalUsd',
  'observedSellNotionalUsd',
  'observedNetTradingCashFlowUsd',
  'reserveSnapshotUsd',
  'volumeUsd24h',
  'observedPriceUsd',
  'earlierObservedPriceUsd',
]);

const FIELD_LABELS: Record<string, string> = {
  creatorAddress: 'Creator Address',
  freezeAuthority: 'Freeze Authority',
  mintAuthority: 'Mint Authority',
  creatorHoldingPercentage: 'Creator Holding %',
  migrationCompleted: 'Migration Completed',
  migrationDestinationPool: 'Migration Destination Pool',
  indexedPoolCreatedAt: 'Indexed Pool Created',
  liveness: 'Pool Liveness',
  volumeUsd24h: '24h Pool Volume',
  buys24h: '24h Buys',
  sells24h: '24h Sells',
  reserveSnapshotUsd: 'Reserve Snapshot',
  providerRealizedPnlUsd: 'Provider Realized PnL',
  providerUnrealizedPnlUsd: 'Provider Unrealized PnL',
  linkedProviderRealizedPnlUsd: 'Linked Trader Realized PnL',
  unverifiedCandidateProviderRealizedPnlUsd: 'Unverified Candidate Provider PnL',
  observedBuyNotionalUsd: 'Observed Buy Notional',
  observedSellNotionalUsd: 'Observed Sell Notional',
  observedNetTradingCashFlowUsd: 'Net Trading Cash Flow',
  candidateSenders: 'Candidate Senders',
  candidateTransactions: 'Candidate Transactions',
  candidateSignatures: 'Candidate Signatures',
  checkedSignatures: 'Checked Signatures',
  selectedSignatures: 'Selected Signatures',
  returnedSignatures: 'Returned Signatures',
  matchedRankedWallets: 'Verified Ranked Wallet Matches',
  returnedRankedWallets: 'Returned Ranked Wallets',
  verifiedSignatures: 'Verified Signatures',
  returnedTraderCount: 'Returned Trader Rows',
  observedFills: 'Observed Fills',
  observedTransactions: 'Observed Transactions',
  firstObservedBuyAt: 'First Observed Buy',
  firstObservedSellAt: 'First Observed Sell',
  observedRemovalCount: 'Observed Removals',
  firstObservedRemovalAt: 'First Observed Removal',
  userSigner: 'Withdrawal signer',
  lpBurnedRaw: 'LP tokens burned (raw)',
  baseVaultFraction: 'Base debited / pre-transaction balance',
  quoteVaultFraction: 'Quote debited / pre-transaction balance',
  baseWithdrawnRaw: 'Base debited (raw)',
  quoteWithdrawnRaw: 'Quote debited (raw)',
  baseBeforeRaw: 'Base vault before (raw)',
  baseAfterRaw: 'Base vault after (raw)',
  quoteBeforeRaw: 'Quote vault before (raw)',
  quoteAfterRaw: 'Quote vault after (raw)',
  verificationOutcome: 'RPC Verification Outcome',
  rpcSlot: 'Finalized RPC Slot',
  commitment: 'RPC Commitment',
  ownerProgram: 'Account Owner Program',
  tokenProgram: 'Token Program',
  accountLayout: 'Mint Account Layout',
  mintInitialized: 'Mint Initialized',
  supplyRaw: 'Minted Supply (Base Units)',
  decimals: 'Token Decimals',
  mintAuthorityState: 'RPC Mint Authority State',
  freezeAuthorityState: 'RPC Freeze Authority State',
  extensionStatus: 'Extension Validation Status',
  extensionTypes: 'Detected Extensions',
  extensionsInterpreted: 'Decoded Extensions',
  extensionsNotInterpreted: 'Recognized (Not Interpreted)',
  extensionsUnknown: 'Unknown Extension Types',
  activeCapabilities: 'Active Token-2022 Capabilities',
  accountSlot: 'Mint Account Slot',
  supplySlot: 'Supply Query Slot',
  slotRelation: 'Slot Relation',
  accountSupplyRaw: 'Decoded Account Supply (Raw)',
  rpcSupplyRaw: 'RPC getTokenSupply (Raw)',
  crossCheckOutcome: 'Supply Cross-Check Outcome',
  providerMintAuthority: 'CoinGecko Mint Authority',
  providerFreezeAuthority: 'CoinGecko Freeze Authority',
  providerObservationSlot: 'Provider Observation Slot',
  observationOrder: 'Chain Observation Order',
  rpcMintAuthorityState: 'RPC Mint Authority',
  rpcFreezeAuthorityState: 'RPC Freeze Authority',
  mintAuthorityComparison: 'Mint Authority Reconciliation',
  freezeAuthorityComparison: 'Freeze Authority Reconciliation',
  mintRevocationRequiresOrder: 'Mint Revocation Order Requirement',
  freezeRevocationRequiresOrder: 'Freeze Revocation Order Requirement',
};

function renderFieldValue(key: string, value: EvidenceItem['fields'][string]) {
  if (value === null) {
    return <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Unknown (null)</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span style={{ color: 'var(--text-muted)' }}>None (0 items)</span>;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        {value.map((entry, idx) => (
          <CopyableIdentifier key={`${entry}-${idx}`} value={entry} kind="address" truncate={false} />
        ))}
      </div>
    );
  }
  if (typeof value === 'boolean') {
    return <code className="mono">{value ? 'true' : 'false'}</code>;
  }
  if (USD_FIELDS.has(key) && (typeof value === 'string' || typeof value === 'number')) {
    const formatted = formatExactUsd(value);
    return (
      <div>
        <span className="mono tabular" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
          {formatted.display}
        </span>
        {formatted.exact &&
          formatted.display !== `$${formatted.exact}` &&
          formatted.display !== `-$${formatted.exact.slice(1)}` && (
            <div className="mono break-anywhere" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              Exact: {formatted.exact} USD
            </div>
          )}
      </div>
    );
  }
  if (typeof value === 'string' && /At$/.test(key) && Number.isFinite(Date.parse(value))) {
    return <span className="mono">{formatUtcTimestamp(value)}</span>;
  }
  if (typeof value === 'string' && /Address$|Pool$/.test(key) && value.length >= 32) {
    return <CopyableIdentifier value={value} kind="address" truncate={false} />;
  }
  if (typeof value === 'number') {
    return <span className="mono tabular">{formatExactDecimal(value)}</span>;
  }
  return <span className="mono break-anywhere">{String(value)}</span>;
}

export function EvidenceDetailCard({ item }: { item: EvidenceItem }) {
  const synthetic = useContext(SyntheticEvidence);
  const fieldEntries = Object.entries(item.fields);

  return (
    <article className="panel" aria-label={`Evidence item ${item.id}`}>
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '0.88rem', color: 'var(--violet-bright)' }}>
            {evidenceCitationLabel(item, item.id)}
          </strong>
          <code className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {item.id}
          </code>
          <FactStatusBadge status={item.factStatus} />
          <CoverageBadge coverage={item.coverage} />
          <span className={item.scopeComplete ? 'badge badge-sufficient' : 'badge badge-partial'}>
            {item.scopeComplete ? 'Scope Complete' : 'Scope Partial'}
          </span>
        </div>
      </div>

      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <div className="metric-label">Declared Scope</div>
          <div style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{item.scope}</div>
        </div>

        <div className="metric-grid">
          <div className="metric-cell">
            <div className="metric-label">Observation Window (UTC)</div>
            <div className="mono" style={{ fontSize: '0.77rem', color: 'var(--text-primary)' }}>
              {item.observationWindow
                ? `${formatUtcTimestamp(item.observationWindow.from)} → ${formatUtcTimestamp(item.observationWindow.to)}`
                : 'Point-in-time snapshot / Unscoped'}
            </div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">Calculation Method</div>
            <div style={{ fontSize: '0.81rem', color: 'var(--text-secondary)' }}>{item.method}</div>
          </div>
        </div>

        <div>
          <div className="metric-label" style={{ marginBottom: '0.35rem' }}>
            Entity Identifiers
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.35rem',
              padding: '0.7rem',
              background: 'var(--bg-recessed)',
              border: '1px solid var(--hairline)',
              borderRadius: 'var(--radius-xs)',
            }}
          >
            <div style={{ fontSize: '0.78rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Mint: </span>
              <CopyableIdentifier value={item.entity.mint} kind="address" truncate={false} />
            </div>
            {item.entity.pool && (
              <div style={{ fontSize: '0.78rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Pool: </span>
                <CopyableIdentifier value={item.entity.pool} kind="address" truncate={false} />
              </div>
            )}
            {item.entity.wallet && (
              <div style={{ fontSize: '0.78rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Wallet: </span>
                <CopyableIdentifier value={item.entity.wallet} kind="address" truncate={false} />
              </div>
            )}
            {item.entity.tx && (
              <div style={{ fontSize: '0.78rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Transaction: </span>
                <CopyableIdentifier value={item.entity.tx} kind="tx" truncate={false} />
              </div>
            )}
          </div>
        </div>

        <div>
          <div className="metric-label" style={{ marginBottom: '0.35rem' }}>
            Observed Fields ({fieldEntries.length})
          </div>
          {fieldEntries.length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              No verified fields populated for this evidence item.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Observed Value</th>
                  </tr>
                </thead>
                <tbody>
                  {fieldEntries.map(([key, val]) => (
                    <tr key={key}>
                      <td style={{ color: 'var(--text-primary)', width: '38%' }}>
                        <div style={{ fontWeight: 500 }}>{FIELD_LABELS[key] ?? key}</div>
                        {FIELD_LABELS[key] && (
                          <div className="mono" style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>
                            {key}
                          </div>
                        )}
                      </td>
                      <td>{renderFieldValue(key, val)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {item.limitations.length > 0 && (
          <div>
            <div className="metric-label" style={{ marginBottom: '0.35rem' }}>
              Limitations &amp; Caveats
            </div>
            <ul style={{ margin: 0, paddingLeft: '1.15rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {item.limitations.map((limitation, idx) => (
                <li key={idx} style={{ marginBottom: '0.2rem' }}>
                  {limitation}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <div className="metric-label" style={{ marginBottom: '0.4rem' }}>
            Provenance &amp; Sources ({item.sources.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {item.sources.map((src, idx) => (
              <div
                key={idx}
                style={{
                  padding: '0.78rem',
                  background: 'var(--bg-recessed)',
                  border: '1px solid var(--hairline)',
                  borderRadius: 'var(--radius-xs)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.42rem',
                  fontSize: '0.78rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span className="badge badge-neutral">
                      {src.provider === 'coingecko' ? 'CoinGecko' : 'Solana RPC'}
                    </span>
                    <span className={src.cached || src.coalesced ? 'badge badge-partial' : 'badge badge-found'}>
                      {synthetic ? 'Example Source' : src.cached ? 'Cached Projection' : src.coalesced ? 'Shared Lookup' : 'Fresh Retrieval'}
                    </span>
                    {!synthetic && src.provider === 'coingecko' && <a className="attribution-link" href={dataAttribution.href} target="_blank" rel="noreferrer">{dataAttribution.label}</a>}
                    {src.page !== undefined && <span className="badge badge-neutral">Page {src.page}</span>}
                  </div>
                  <span className="mono" style={{ color: 'var(--text-muted)', fontSize: '0.73rem' }}>
                    {synthetic ? 'Example timestamp' : 'Retrieved'}: {formatUtcTimestamp(src.retrievedAt)}
                  </span>
                </div>

                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Endpoint: </span>
                  <code className="mono break-anywhere" style={{ color: 'var(--text-primary)' }}>
                    {src.origin
                      ? `${src.origin}${src.endpoint.startsWith('/') ? src.endpoint : ` · ${src.endpoint}`}`
                      : src.endpoint}
                  </code>
                </div>

                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Redacted Params: </span>
                  <code className="mono break-anywhere" style={{ color: 'var(--text-secondary)' }}>
                    {Object.keys(src.params).length ? JSON.stringify(src.params) : '{}'}
                  </code>
                </div>

                {src.digest && (
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>SHA-256 Digest: </span>
                    <code className="mono break-anywhere" style={{ color: 'var(--text-secondary)', fontSize: '0.73rem' }}>
                      {src.digest}
                    </code>
                  </div>
                )}

                {src.error && (
                  <div
                    role="note"
                    style={{
                      marginTop: '0.2rem',
                      padding: '0.5rem 0.65rem',
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--sem-error-soft)',
                      border: '1px solid rgba(244, 63, 94, 0.42)',
                      color: 'var(--sem-error-bright)',
                    }}
                  >
                    <strong>
                      Error ({src.error.code}
                      {src.error.http ? ` · HTTP ${src.error.http}` : ''}):
                    </strong>{' '}
                    {sourceErrorLabel(src.error.code)}
                    {src.error.retryAt && (
                      <div className="mono" style={{ marginTop: '0.2rem', fontSize: '0.72rem' }}>
                        Quota Retry After: {formatUtcTimestamp(src.error.retryAt)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}

export function EvidenceExplorerDrawer({
  evidence,
  selectedId,
  onSelectId,
  onClose,
}: {
  evidence: EvidenceItem[];
  selectedId: string | null;
  onSelectId: (id: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const synthetic = useContext(SyntheticEvidence);
  useDialogInteraction(Boolean(selectedId), dialogRef, onClose);

  if (!selectedId) return null;
  const index = evidence.findIndex(item => item.id === selectedId);
  const current = index >= 0 ? evidence[index] : null;

  return (
    <div
      className="drawer-backdrop"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-labelledby="evidence-drawer-title"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <div className="panel-header" style={{ background: 'var(--bg-elevated)' }}>
          <div>
            <h2 id="evidence-drawer-title" className="panel-title" style={{ margin: 0 }}>
              Evidence Inspector
            </h2>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Item {index >= 0 ? index + 1 : 0} of {evidence.length} · {synthetic ? 'Synthetic example' : 'Provenance-linked normalized claim'}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={index <= 0}
              onClick={() => index > 0 && onSelectId(evidence[index - 1].id)}
            >
              Prev
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={index < 0 || index >= evidence.length - 1}
              onClick={() => index < evidence.length - 1 && onSelectId(evidence[index + 1].id)}
            >
              Next
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onClose}
              data-initial-dialog-focus
              aria-label="Close evidence drawer"
            >
              Close
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {current ? (
            <EvidenceDetailCard item={current} />
          ) : (
            <div className="panel-body">
              Evidence ID <code className="mono">{selectedId}</code> was not found in this report.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
