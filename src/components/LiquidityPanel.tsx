'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, Droplets, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { Report } from '../shared/contract.ts';
import { buildLiquidityIntelligence, liquidityIssueLabels, vaultShare } from '../lib/liquidity.ts';
import {
  formatExactDecimal,
  formatExactUsd,
  formatUtcTimestamp,
  sourceErrorLabel,
} from '../lib/format.ts';
import { CopyableIdentifier, CoverageBadge, FactStatusBadge, VerificationBadge } from './ForensicBadges.tsx';

export function LiquidityPanel({
  report,
  isSynthetic,
  cite,
  selectedEventId,
}: {
  report: Report;
  isSynthetic: boolean;
  cite: (id: string) => ReactNode;
  selectedEventId?: string | null;
}) {
  const model = buildLiquidityIntelligence(report);
  const check = model.withdrawalCheck;
  const reserveFormatted = formatExactUsd(model.poolReserveSnapshotUsd);
  const volumeFormatted = formatExactUsd(model.poolVolume24hUsd);

  const verificationKind =
    model.factStatus === 'FOUND' || model.factStatus === 'ABSENT'
      ? 'provider_reported'
      : 'coverage_gap';

  return (
    <section className="panel" aria-labelledby="liquidity-heading">
      <div className="panel-header">
        <div>
          <h2 id="liquidity-heading" className="panel-title" tabIndex={-1}>
            <Droplets size={16} strokeWidth={1.85} aria-hidden="true" />
            <span>Liquidity Intelligence</span>
          </h2>
          <div className="panel-subtitle">
            CoinGecko’s removal feed for the selected pool
          </div>
        </div>
        <div className="product-actions">
          <VerificationBadge verification={verificationKind} />
          {model.coverage && <CoverageBadge coverage={model.coverage} />}
          {model.factStatus && <FactStatusBadge status={model.factStatus} />}
          {isSynthetic && <span className="badge badge-synthetic">Synthetic Fixture</span>}
        </div>
      </div>

      <div className="panel-body product-stack">
        {/* Support & Coverage State Banner (Never labels unsupported DEXes safe!) */}
        {model.supportState === 'unsupported' && (
          <div className="chart-state-box chart-state-warning" role="alert">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <ShieldAlert size={15} aria-hidden="true" />
                Provider Liquidity Feed Unsupported for This Pool — Withdrawal Activity Remains UNKNOWN
              </strong>
              <span>
                The upstream provider does not cover indexed liquidity events for this pool or DEX
                {model.pool ? ` (${model.pool.dex})` : ''}. Unsupported coverage is never a clean or safe signal.
              </span>
              {model.sourceError && (
                <span className="mono" style={{ fontSize: '0.75rem' }}>
                  Source error: {model.sourceError.code}
                  {model.sourceError.http ? ` (HTTP ${model.sourceError.http})` : ''} — {sourceErrorLabel(model.sourceError.code)}
                </span>
              )}
            </div>
          </div>
        )}

        {model.supportState === 'failed' && (
          <div className="chart-state-box chart-state-error" role="alert">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <AlertTriangle size={15} aria-hidden="true" />
                Liquidity Feed Retrieval Failed — Activity Remains UNKNOWN
              </strong>
              <span>
                {model.sourceError
                  ? `${model.sourceError.code}: ${sourceErrorLabel(model.sourceError.code)}`
                  : 'The provider request failed before liquidity events could be established.'}
              </span>
            </div>
          </div>
        )}

        {model.supportState === 'not_applicable' && (
          <div className="control-notice-bar" role="note">
            <span>
              <strong>Not Applicable in Declared Scope:</strong> {model.hypothesisReason ?? 'Positive token state indicates no migration destination pool.'}
            </span>
          </div>
        )}

        {model.nativeDexVerificationAvailable && check && (
          <div className="control-notice-bar" role="note">
            <span className="break-anywhere">
              <strong>Finalized PumpSwap withdrawal verified.</strong> The LP burn and both transfers match the selected removal.
              <br />
              Base vault {vaultShare(check.fields.baseWithdrawnRaw, check.fields.baseBeforeRaw)}
              {' · '}Quote vault {vaultShare(check.fields.quoteWithdrawnRaw, check.fields.quoteBeforeRaw)}
              {check.fields.quoteMint === 'So11111111111111111111111111111111111111112' && ' (Wrapped SOL)'}
              <br />These shares describe each pre-transaction balance. Creator responsibility remains unknown.
              {check.fields.proofMethod === '1.6.0' && <> Net proceeds and native SOL receipt remain unknown.</>}
              {' '}{cite(check.id)}
            </span>
          </div>
        )}
        {model.factStatus === 'FOUND' && !model.nativeDexVerificationAvailable && (
          <div className="control-notice-bar control-notice-warning" role="note">
            <span>
              <strong>Provider-Indexed Liquidity Removals Observed ({model.observedRemovalCount ?? '≥1'}):</strong>{' '}
              Removals appeared in CoinGecko’s indexed event feed within the observation window. Provider-reported
              events and sender fields alone do not establish creator responsibility or independently decoded DEX
              withdrawal semantics.
            </span>
          </div>
        )}

        {model.supportState === 'supported' && model.factStatus === 'ABSENT' && (
          <div className="control-notice-bar" role="note">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <ShieldCheck size={15} color="var(--sem-verified-bright)" aria-hidden="true" />
              <span>
                <strong>Scoped Absence in Indexed Feed:</strong> Zero liquidity removals were returned within the
                exhausted provider feed for the declared observation window. Activity outside the window or unindexed
                venues remains outside scope.
              </span>
            </span>
          </div>
        )}

        {/* Pool Identity & Observed vs Historical Ratio Boundary */}
        <div className="metric-grid">
          <div className="metric-cell">
            <div className="metric-label">Selected Indexed Pool</div>
            {model.pool ? (
              <>
                <div style={{ marginBottom: '0.25rem' }}>
                  <CopyableIdentifier value={model.pool.address} kind="address" />
                </div>
                <div className="metric-note">
                  DEX: <strong style={{ color: 'var(--text-primary)' }}>{model.pool.dex}</strong> · Liveness: {model.pool.liveness}
                </div>
              </>
            ) : (
              <div className="metric-note">No verified indexed pool available.</div>
            )}
          </div>

          <div className="metric-cell">
            <div className="metric-label">Indexed Removals in Window</div>
            <div className="mono tabular" style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {model.observedRemovalCount !== null ? formatExactDecimal(model.observedRemovalCount) : 'Unknown'}
            </div>
            <div className="metric-note">
              {model.firstObservedRemovalAt
                ? `First observed removal: ${formatUtcTimestamp(model.firstObservedRemovalAt)}`
                : model.factStatus === 'ABSENT'
                  ? 'No removals returned in exhausted feed'
                  : 'Removal timestamp unknown'}
            </div>
          </div>

          <div className="metric-cell">
            <div className="metric-label">Point-in-Time Reserve Snapshot</div>
            <div className="mono tabular" style={{ fontSize: '0.9rem', fontWeight: 600 }}>
              {reserveFormatted.display}
            </div>
            <div className="metric-note">
              Retrieval-time pool reserve (24h vol: {volumeFormatted.display}). Not historical pre-removal reserve.
            </div>
          </div>

          <div className="metric-cell">
            <div className="metric-label">Observed Removal Volume</div>
            <div className="mono" style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              {model.observedRemovalVolumeUsd === null ? 'Unknown' : formatExactUsd(model.observedRemovalVolumeUsd).display}
            </div>
            <div className="metric-note">
              Provider-reported USD value of eligible returned removals.
            </div>
          </div>
        </div>

        {/* Historical Observation Window & Pagination Denominators */}
        <div className="product-inset product-stack">
          <div className="product-actions" style={{ justifyContent: 'space-between' }}>
            <span className="metric-label" style={{ marginBottom: 0 }}>
              Historical Coverage &amp; Feed Denominators
            </span>
            <span className="badge badge-neutral">
              {model.coverageStatus ? `Coverage ${model.coverageStatus}` : model.scopeComplete ? 'Feed exhausted' : 'Unresolved feed'}
            </span>
          </div>
          <div className="metric-grid">
            <div className="metric-cell">
              <div className="metric-label">Observation Window (UTC)</div>
              <div className="mono" style={{ fontSize: '0.76rem' }}>
                {model.observationWindow
                  ? `${formatUtcTimestamp(model.observationWindow.from)} → ${formatUtcTimestamp(model.observationWindow.to)}`
                  : 'Unavailable'}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-label">Indexed Feed Pages</div>
              <div className="mono tabular" style={{ fontSize: '0.82rem' }}>
                {model.returnedPages !== null && model.attemptedPages !== null
                  ? `${model.returnedPages} / ${model.attemptedPages} pages`
                  : 'Not reported'}
              </div>
              <div className="metric-note">
                {model.terminalCursor === true
                  ? 'Terminal cursor reached'
                  : model.terminalCursor === false
                    ? 'Terminal cursor unverified'
                    : 'Cursor status unspecified'}
              </div>
            </div>
            <div className="metric-cell">
              <div className="metric-label">Decoded Provider Rows</div>
              <div className="mono tabular" style={{ fontSize: '0.82rem' }}>
                {model.providerRows !== null ? `${model.providerRows} ${model.providerRows === 1 ? 'row' : 'rows'}` : 'Not reported'}
              </div>
              {model.excludedRows !== null && <div className="metric-note">{model.excludedRows} rows excluded</div>}
            </div>
            <div className="metric-cell">
              <div className="metric-label">PumpSwap Withdrawal Proof</div>
              <div className="mono" style={{ fontSize: '0.8rem' }}>
                {model.verifiedCount ? 'Selected withdrawal verified' : check ? 'Unknown' : 'No operation verified'}
              </div>
              <div className="metric-note">
                {check ? check.limitations[0] : 'Deep checks one eligible direct PumpSwap removal when RPC capacity remains.'}
              </div>
              {check && !model.nativeDexVerificationAvailable && cite(check.id)}
            </div>
          </div>

          {model.issues.length > 0 && <ul className="chart-limitations-list">
            {model.issues.map(issue => <li key={issue}>{liquidityIssueLabels[issue]}</li>)}
          </ul>}

          <div className="product-actions">
            <span className="metric-label" style={{ marginBottom: 0 }}>
              Supporting evidence:
            </span>
            {model.evidenceId && cite(model.evidenceId)}
            {model.poolEvidenceIds.map(cite)}
          </div>
        </div>

        {/* Provider-Indexed Structured Liquidity Events Table (Forward-Compatible with Forthcoming Backend Contract) */}
        <div className="product-stack">
          <div className="product-actions" style={{ justifyContent: 'space-between' }}>
            <h3 className="panel-title" style={{ fontSize: '0.88rem' }}>
              Provider-Indexed Liquidity Removals
            </h3>
            <span className="badge badge-neutral">
              {model.events.length > 0 ? `${model.events.length} structured ${model.events.length === 1 ? 'event' : 'events'}` : 'Aggregate summary only'}
            </span>
          </div>

          {model.events.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp (UTC)</th>
                    <th>Event &amp; ID</th>
                    <th>Observed Amounts</th>
                    <th>Provider Volume (USD)</th>
                    <th>Reported Sender</th>
                    <th>Signature &amp; RPC Check</th>
                    <th>Source &amp; Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {model.events.map(ev => (
                    <tr key={ev.id} id={'liquidity-event-' + ev.id} tabIndex={-1}
                      style={selectedEventId === ev.id ? { background: 'rgba(139, 92, 246, 0.12)' } : undefined}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {formatUtcTimestamp(ev.at)}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            ev.kind === 'remove'
                              ? 'badge-failed'
                              : ev.kind === 'add'
                                ? 'badge-sufficient'
                                : 'badge-neutral'
                          }`}
                        >
                          {ev.kind === 'remove' ? 'Removal' : ev.kind === 'add' ? 'Addition' : 'Unknown'}
                        </span>
                        <div className="mono metric-note break-anywhere">{ev.id}</div>
                      </td>
                      <td className="mono tabular">
                        <div>Base: {ev.baseAmount === null ? 'Unknown' : formatExactDecimal(ev.baseAmount)}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          Quote: {ev.quoteAmount === null ? 'Unknown' : formatExactDecimal(ev.quoteAmount)}
                        </div>
                      </td>
                      <td className="mono tabular">{ev.volumeUsd === null ? 'Unknown' : formatExactUsd(ev.volumeUsd).display}</td>
                      <td>
                        {ev.reportedSender ? (
                          <CopyableIdentifier value={ev.reportedSender} kind="address" />
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>Unknown</span>
                        )}
                      </td>
                      <td>
                        {ev.signature ? <CopyableIdentifier value={ev.signature} kind="tx" /> : 'Unknown'}
                        <div style={{ marginTop: '0.2rem' }}>
                          <span
                            className={`badge ${
                              ev.transactionConfirmation === 'finalized_success'
                                ? 'badge-verif-rpc'
                                : 'badge-neutral'
                            }`}
                          >
                            {ev.transactionConfirmation === 'finalized_success' ? 'Finalized transaction confirmed' : 'Transaction unverified'}
                          </span>
                          {ev.dexOperationVerification === 'pumpswap_withdraw' && check ? (
                            <div className="metric-note">
                              <span className="badge badge-verif-rpc">LP burn + both transfers verified</span>
                              <div>Base vault debited {String(check.fields.baseVaultFraction)} raw</div>
                              <div>Quote vault debited {String(check.fields.quoteVaultFraction)} raw</div>
                            </div>
                          ) : <div className="metric-note">DEX operation unverified</div>}
                        </div>
                      </td>
                      <td>
                        <div className="product-actions">
                          <VerificationBadge verification={ev.verification} />
                          <span className="badge badge-neutral">CoinGecko</span>
                          {ev.evidenceIds.map(cite)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="product-inset">
              <p className="product-note">
                {model.factStatus === 'ABSENT' ? 'The complete indexed scope returned no removals.' : 'Individual removal records are unavailable in this report.'}
              </p>
            </div>
          )}
        </div>

        <ul className="chart-limitations-list">
          {model.limitations.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
