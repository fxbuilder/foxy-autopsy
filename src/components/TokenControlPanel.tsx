'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { Report } from '../shared/contract.ts';
import { formatExactDecimal, tokenCapabilityLabel } from '../lib/format.ts';
import { CopyableIdentifier, CoverageBadge, VerificationBadge } from './ForensicBadges.tsx';

function formatComparisonBadge(comparison: unknown) {
  if (comparison === 'agree') return <span className="badge badge-sufficient">Agree</span>;
  if (comparison === 'contradiction') return <span className="badge badge-failed">Conflict (Revocation Order Required)</span>;
  if (comparison === 'possible_timing_difference') return <span className="badge badge-partial">Differs (Timing Possible)</span>;
  if (comparison === 'provider_not_reported') return <span className="badge badge-neutral">Provider Not Reported</span>;
  if (comparison === 'rpc_unverified') return <span className="badge badge-unknown">RPC Unverified</span>;
  return <span className="badge badge-unknown">Unknown</span>;
}

function formatAuthorityValue(value: unknown, kind: 'provider' | 'rpc'): string {
  if (kind === 'provider') {
    if (value === 'yes') return 'yes (active)';
    if (value === 'no') return 'no (inactive)';
    return 'Unknown';
  }
  if (value === 'active') return 'active';
  if (value === 'none') return 'none (verified null)';
  return 'UNKNOWN';
}

function revocationOrderText(order: unknown): string | null {
  if (order === 'rpc_before_provider') {
    return 'A revocation in a continuous mint account would require RPC to have observed the earlier state. Provider observation slot is unknown.';
  }
  if (order === 'provider_before_rpc') {
    return 'A revocation in a continuous mint account would require CoinGecko to have observed the earlier state. Provider observation slot is unknown.';
  }
  return null;
}

export function TokenControlPanel({
  report,
  cite,
}: {
  report: Report;
  cite: (id: string) => ReactNode;
}) {
  const metadata = report.evidence.find(item => item.scope.startsWith('Provider token identity'));
  const control = report.evidence.find(item => item.scope.startsWith('Finalized Solana mint account state'));
  const supplyCheck = report.evidence.find(item => item.scope.startsWith('Finalized token supply cross-check'));
  const reconciliation = report.evidence.find(item =>
    item.scope.startsWith('Provider-reported versus RPC-verified token controls'),
  );

  const isRpcVerified =
    control?.factStatus === 'FOUND' &&
    control.fields.verificationOutcome === 'verified_mint' &&
    control.sources.some(src => src.provider === 'solana_rpc' && !src.error);

  const hasDiscrepancy =
    reconciliation?.factStatus === 'FOUND' &&
    (reconciliation.fields.mintAuthorityComparison === 'contradiction' ||
      reconciliation.fields.mintAuthorityComparison === 'possible_timing_difference' ||
      reconciliation.fields.freezeAuthorityComparison === 'contradiction' ||
      reconciliation.fields.freezeAuthorityComparison === 'possible_timing_difference');

  const activeCapabilities = Array.isArray(control?.fields.activeCapabilities)
    ? (control.fields.activeCapabilities as string[])
    : [];
  const notInterpreted = Array.isArray(control?.fields.extensionsNotInterpreted)
    ? (control.fields.extensionsNotInterpreted as string[])
    : [];
  const unknownExts = Array.isArray(control?.fields.extensionsUnknown)
    ? (control.fields.extensionsUnknown as string[])
    : [];
  const extensionStatus = typeof control?.fields.extensionStatus === 'string' ? control.fields.extensionStatus : null;

  const verificationKind =
    isRpcVerified && reconciliation?.factStatus === 'FOUND'
      ? 'cross_referenced'
      : isRpcVerified
        ? 'rpc_verified'
        : control
          ? 'coverage_gap'
          : 'provider_reported';

  const citedIds: string[] = [
    ...(control ? [control.id] : []),
    ...(supplyCheck ? [supplyCheck.id] : []),
    ...(reconciliation ? [reconciliation.id] : []),
    ...(metadata ? [metadata.id] : []),
  ];

  const programLabel =
    control?.fields.tokenProgram === 'token_2022'
      ? 'Token-2022'
      : control?.fields.tokenProgram === 'spl_token'
        ? 'SPL Token'
        : 'Unverified';

  const mintAuthAddr = typeof control?.fields.mintAuthority === 'string' ? control.fields.mintAuthority : null;
  const freezeAuthAddr = typeof control?.fields.freezeAuthority === 'string' ? control.fields.freezeAuthority : null;
  const rpcSlot = control?.fields.rpcSlot;
  const supplyRaw = typeof control?.fields.supplyRaw === 'string' ? control.fields.supplyRaw : null;
  const decimals = typeof control?.fields.decimals === 'number' ? control.fields.decimals : null;

  const providerMint = reconciliation ? reconciliation.fields.providerMintAuthority : metadata?.fields.mintAuthority;
  const providerFreeze = reconciliation ? reconciliation.fields.providerFreezeAuthority : metadata?.fields.freezeAuthority;
  const rpcMint = reconciliation ? reconciliation.fields.rpcMintAuthorityState : isRpcVerified ? control?.fields.mintAuthorityState : 'unknown';
  const rpcFreeze = reconciliation ? reconciliation.fields.rpcFreezeAuthorityState : isRpcVerified ? control?.fields.freezeAuthorityState : 'unknown';

  const mintOrderNote = revocationOrderText(reconciliation?.fields.mintRevocationRequiresOrder);
  const freezeOrderNote = revocationOrderText(reconciliation?.fields.freezeRevocationRequiresOrder);

  return (
    <section className="panel" aria-labelledby="token-control-heading">
      <div className="panel-header">
        <div>
          <h2 id="token-control-heading" className="panel-title">
            {hasDiscrepancy ? (
              <AlertTriangle size={15} color="var(--sem-warning-bright)" aria-hidden="true" />
            ) : isRpcVerified ? (
              <ShieldCheck size={15} color="var(--sem-verified-bright)" aria-hidden="true" />
            ) : (
              <ShieldQuestion size={15} color="var(--text-muted)" aria-hidden="true" />
            )}
            <span>Independent Token-Control Verification</span>
          </h2>
          <div className="panel-subtitle">
            Provider-reported flags versus finalized Solana RPC mint account state
          </div>
        </div>
        <div className="product-actions">
          <VerificationBadge verification={verificationKind} />
          {control && <CoverageBadge coverage={control.coverage} />}
          {!control && metadata && <CoverageBadge coverage={metadata.coverage} />}
        </div>
      </div>

      <div className="panel-body product-stack">
        {!control && (
          <div className="control-notice-bar" role="note">
            <span>
              <strong>Provider-only authority snapshot:</strong> Independent RPC mint verification did not run in this{' '}
              <code className="mono">{report.meta.profile ?? 'standard'}</code> profile. Select <strong>Quick</strong>{' '}
              or <strong>Deep</strong> to verify SPL Token / Token-2022 controls directly against finalized Solana state.
            </span>
          </div>
        )}

        {control && !isRpcVerified && (
          <div className="control-notice-bar control-notice-warning" role="note">
            <span>
              <strong>Independent mint verification incomplete:</strong>{' '}
              {typeof control.fields.verificationOutcome === 'string'
                ? `Outcome: ${control.fields.verificationOutcome}. `
                : ''}
              Control values remain <code className="mono">UNKNOWN</code> and are never coerced to revoked/none.
            </span>
          </div>
        )}

        {/* Side-by-side Provider vs RPC Authority Comparison Table */}
        <div className="table-wrap">
          <table className="data-table" aria-label="Provider versus finalized RPC token authority comparison">
            <thead>
              <tr>
                <th>Control Field</th>
                <th>CoinGecko (Provider)</th>
                <th>Solana RPC (Finalized)</th>
                <th>Reconciliation</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ color: 'var(--text-primary)', fontWeight: 500 }}>Mint Authority</td>
                <td className="mono">{formatAuthorityValue(providerMint, 'provider')}</td>
                <td>
                  <div className="mono" style={{ color: rpcMint === 'active' ? 'var(--sem-warning-bright)' : 'var(--text-primary)' }}>
                    {formatAuthorityValue(rpcMint, 'rpc')}
                  </div>
                  {mintAuthAddr && (
                    <div style={{ marginTop: '0.25rem' }}>
                      <CopyableIdentifier value={mintAuthAddr} kind="address" />
                    </div>
                  )}
                </td>
                <td>
                  {reconciliation ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'flex-start' }}>
                      {formatComparisonBadge(reconciliation.fields.mintAuthorityComparison)}
                      {mintOrderNote && <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>{mintOrderNote}</span>}
                    </div>
                  ) : (
                    <span className="badge badge-neutral">{control ? 'Not reconciled' : 'Provider only'}</span>
                  )}
                </td>
              </tr>
              <tr>
                <td style={{ color: 'var(--text-primary)', fontWeight: 500 }}>Freeze Authority</td>
                <td className="mono">{formatAuthorityValue(providerFreeze, 'provider')}</td>
                <td>
                  <div className="mono" style={{ color: rpcFreeze === 'active' ? 'var(--sem-warning-bright)' : 'var(--text-primary)' }}>
                    {formatAuthorityValue(rpcFreeze, 'rpc')}
                  </div>
                  {freezeAuthAddr && (
                    <div style={{ marginTop: '0.25rem' }}>
                      <CopyableIdentifier value={freezeAuthAddr} kind="address" />
                    </div>
                  )}
                </td>
                <td>
                  {reconciliation ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'flex-start' }}>
                      {formatComparisonBadge(reconciliation.fields.freezeAuthorityComparison)}
                      {freezeOrderNote && <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>{freezeOrderNote}</span>}
                    </div>
                  ) : (
                    <span className="badge badge-neutral">{control ? 'Not reconciled' : 'Provider only'}</span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Verified Mint State & Supply Cross-Check */}
        {isRpcVerified && (
          <div className="metric-grid">
            <div className="metric-cell">
              <div className="metric-label">Token Program &amp; Slot</div>
              <div className="mono tabular" style={{ fontSize: '0.86rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                {programLabel} · Slot {formatExactDecimal(typeof rpcSlot === 'number' ? rpcSlot : null)}
              </div>
              <div className="metric-note">Commitment: finalized · Layout: {String(control.fields.accountLayout ?? 'standard')}</div>
            </div>
            <div className="metric-cell">
              <div className="metric-label">Exact Base-Unit Supply</div>
              <div className="mono tabular break-anywhere" style={{ fontSize: '0.84rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                {supplyRaw ?? 'Unknown'}
              </div>
              <div className="metric-note">
                Decimals: {decimals ?? 'Unknown'} · Minted supply (not circulating supply)
              </div>
            </div>
            {supplyCheck && (
              <div className="metric-cell">
                <div className="metric-label">Supply Cross-Check</div>
                <div className="mono tabular" style={{ fontSize: '0.84rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                  {String(supplyCheck.fields.crossCheckOutcome ?? 'unknown')}
                </div>
                <div className="metric-note">
                  Account slot {String(supplyCheck.fields.accountSlot ?? '—')} vs supply slot{' '}
                  {String(supplyCheck.fields.supplySlot ?? '—')}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Token-2022 Capabilities & Extension Gaps */}
        {isRpcVerified && (activeCapabilities.length > 0 || extensionStatus === 'partial' || extensionStatus === 'malformed') && (
          <div className="product-inset product-stack">
            <div className="product-actions" style={{ justifyContent: 'space-between' }}>
              <span className="metric-label" style={{ marginBottom: 0 }}>
                Token-2022 Verified Capabilities &amp; Extensions
              </span>
              {extensionStatus && (
                <span className={extensionStatus === 'complete' ? 'badge badge-sufficient' : 'badge badge-partial'}>
                  Extensions: {extensionStatus}
                </span>
              )}
            </div>

            {activeCapabilities.length > 0 && (
              <div className="product-actions">
                {activeCapabilities.map(cap => (
                  <span key={cap} className="badge badge-partial">
                    {tokenCapabilityLabel(cap)}
                  </span>
                ))}
              </div>
            )}

            {(notInterpreted.length > 0 || unknownExts.length > 0 || extensionStatus === 'malformed') && (
              <p className="product-note" style={{ color: 'var(--sem-warning-bright)' }}>
                {extensionStatus === 'malformed'
                  ? 'Extension TLV region failed validation; extension capabilities are unverified.'
                  : `Uninterpreted extensions present (${[...notInterpreted, ...unknownExts].join(', ')}); their behavior is unverified.`}
              </p>
            )}

            <p className="metric-note" style={{ margin: 0 }}>
              Configured capabilities reflect finalized mint state at the observed slot and do not establish historical use or intent.
            </p>
          </div>
        )}

        {citedIds.length > 0 && (
          <div className="product-actions" aria-label="Token control supporting evidence">
            <span className="metric-label" style={{ marginBottom: 0 }}>
              Supporting evidence:
            </span>
            {citedIds.map(cite)}
          </div>
        )}
      </div>
    </section>
  );
}
