'use client';

import { useContext } from 'react';
import { CopyableIdentifier, SyntheticEvidence, VerificationBadge } from './ForensicBadges.tsx';
import { formatUtcTimestamp } from '../lib/format.ts';
import { buildHolderDistributionVisual } from '../lib/holder-distribution.ts';
import type { HolderIntelligence } from '../shared/contract.ts';
import type { ReactNode } from 'react';

const percentage = (value: string | null) => (value === null ? 'Unknown' : `${value}%`);

export function HolderPanel({
  holders,
  cite,
}: {
  holders: HolderIntelligence | undefined;
  cite: (id: string) => ReactNode;
}) {
  const synthetic = useContext(SyntheticEvidence);
  const snapshot = holders?.snapshot;
  const top = holders?.top;
  const distribution = snapshot ? buildHolderDistributionVisual(snapshot) : null;
  const overlaps = top
    ? [
        { label: 'Verified deposit senders', key: 'depositSender' as const },
        { label: 'Returned ranked traders', key: 'rankedTrader' as const },
      ]
    : [];

  return (
    <section className="panel" aria-labelledby="holder-heading">
      <div className="panel-header">
        <div>
          <h2 className="panel-title" id="holder-heading" tabIndex={-1}>
            Holder distribution
          </h2>
          <div className="panel-subtitle">
            {synthetic ? 'Synthetic example' : 'Current CoinGecko snapshot'} · share of total supply (all wallet types)
          </div>
        </div>
        <div className="product-actions">
          <VerificationBadge verification={snapshot ? 'provider_reported' : 'coverage_gap'} />
          {synthetic && <span className="badge badge-synthetic">Synthetic Data</span>}
          <span className="badge badge-neutral">
            {snapshot?.updatedAt ? formatUtcTimestamp(snapshot.updatedAt) : 'Update time unknown'}
          </span>
        </div>
      </div>

      <div className="panel-body product-stack">
        {snapshot && distribution ? (
          <>
            {/* Accessible Supply Distribution Visualization (never normalizes incomplete buckets) */}
            <div className="product-inset product-stack">
              <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div className="metric-label" style={{ marginBottom: '0.12rem' }}>
                    Reported Supply Concentration by Rank Bucket
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Denominator: <strong>100% of total token supply</strong> (provider-reported snapshot; all wallet
                    types included)
                  </div>
                </div>
                <span className={`badge ${distribution.isIncomplete ? 'badge-partial' : 'badge-neutral'} mono tabular`}>
                  {distribution.reportedTotal !== null
                    ? `Reported sum: ${distribution.reportedTotal}%`
                    : distribution.knownSum !== null
                      ? `Known sum: ${distribution.knownSum}%`
                      : 'Distribution unknown'}
                </span>
              </div>

              <div
                className="holder-stacked-bar"
                role="img"
                aria-label={`Holder distribution of total supply: ${distribution.buckets
                  .map(b => `${b.label} ${percentage(b.rawValue)}`)
                  .join(', ')}${
                  distribution.unreportedPercent !== null
                    ? `, Unreported or unknown portion ${distribution.unreportedPercent}%`
                    : ''
                }`}
              >
                {distribution.buckets.map(bucket =>
                  bucket.barWidthPercent > 0 ? (
                    <div
                      key={bucket.key}
                      className="holder-bar-segment"
                      style={{
                        width: `${bucket.barWidthPercent}%`,
                        background: bucket.color,
                      }}
                      title={`${bucket.label}: ${bucket.rawValue}% of total supply`}
                    >
                      {bucket.barWidthPercent >= 10 && (
                        <span className="holder-bar-label mono">{bucket.rawValue}%</span>
                      )}
                    </div>
                  ) : null,
                )}
                {distribution.unreportedBarWidthPercent > 0 && (
                  <div
                    className="holder-bar-segment holder-bar-segment--unknown"
                    style={{ width: `${distribution.unreportedBarWidthPercent}%` }}
                    title={`Unreported / unknown portion: ${distribution.unreportedPercent}% of total supply`}
                  >
                    {distribution.unreportedBarWidthPercent >= 14 && (
                      <span className="holder-bar-label mono">Unknown ({distribution.unreportedPercent}%)</span>
                    )}
                  </div>
                )}
              </div>

              <div className="holder-bucket-grid" aria-label="Supply share breakdown by bucket">
                {distribution.buckets.map(bucket => (
                  <div key={bucket.key} className="holder-bucket-item">
                    <div className="holder-bucket-top">
                      <span className="holder-bucket-name">
                        <span
                          className="holder-swatch"
                          style={{ background: bucket.rawValue !== null ? bucket.color : 'transparent', borderColor: bucket.color }}
                          aria-hidden="true"
                        />
                        <span>{bucket.label}</span>
                      </span>
                      <span
                        className="mono tabular"
                        style={{
                          fontWeight: 600,
                          color: bucket.rawValue !== null ? 'var(--text-primary)' : 'var(--sem-warning-bright)',
                        }}
                      >
                        {percentage(bucket.rawValue)}
                      </span>
                    </div>
                    <div className="holder-mini-track" aria-hidden="true">
                      {bucket.barWidthPercent > 0 && (
                        <div
                          className="holder-mini-fill"
                          style={{ width: `${Math.min(100, bucket.barWidthPercent)}%`, background: bucket.color }}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {distribution.hasMissingBuckets && (
                <div className="control-notice-bar control-notice-warning" role="note">
                  <span>
                    <strong>Incomplete distribution:</strong> One or more rank buckets were not returned by the provider
                    and remain <code className="mono">Unknown</code>. Returned buckets are plotted against 100% of total
                    supply and are never normalized to fill missing share.
                  </span>
                </div>
              )}

              {distribution.exceedsHundred && (
                <p className="metric-note" style={{ margin: 0, color: 'var(--sem-warning-bright)' }}>
                  Provider-reported buckets sum to {distribution.knownSum}% due to upstream rounding; segment widths
                  reflect their relative shares without altering reported values.
                </p>
              )}
            </div>

            <dl className="product-metrics">
              <div>
                <dt>Reported holder count</dt>
                <dd className="mono tabular">{snapshot.count?.toLocaleString('en-US') ?? 'Unknown'}</dd>
              </div>
              {distribution.buckets.map(bucket => (
                <div key={bucket.key}>
                  <dt>{bucket.label}</dt>
                  <dd className="mono tabular">{percentage(bucket.rawValue)}</dd>
                </div>
              ))}
            </dl>

            <p className="product-note">
              All wallet types (including pools, vaults, and exchanges) are included in CoinGecko’s percentages. The
              snapshot is separate from launch-period activity and shows address concentration only — it never infers
              common ownership or wallet clustering.
            </p>
            {snapshot.reportedTotal !== null && (
              <p className="product-note">
                The provider’s reported buckets sum to <span className="mono">{snapshot.reportedTotal}%</span> of total
                supply.
              </p>
            )}
            <div className="product-actions">{snapshot.evidenceIds.map(cite)}</div>
          </>
        ) : (
          <p className="product-note">Holder count and distribution are unknown for this report.</p>
        )}

        {top ? (
          <details className="tech-details" open>
            <summary>Top holders and address matches</summary>
            <div className="tech-details-body product-stack">
              <p className="product-note">
                {top.rows.length} returned of up to {top.requested} requested ·{' '}
                {top.updatedAt ? formatUtcTimestamp(top.updatedAt) : 'Update time unknown'}. This slice covers a subset
                of the holder population and does not infer common ownership.
              </p>
              <dl className="product-metrics">
                {overlaps.map(({ label, key }) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>
                      {top.rows[0]?.[key] == null
                        ? 'Unknown'
                        : `${top.rows.filter(row => row[key]).length} of ${top.rows.length} returned holders`}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="product-actions">{top.evidenceIds.map(cite)}</div>
              <div className="table-wrap">
                <table className="data-table" aria-label="Returned top holder slice">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Address</th>
                      <th>Token balance</th>
                      <th>Total supply</th>
                      <th>Observed matches</th>
                      <th>Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.rows.map(row => (
                      <tr key={row.address}>
                        <td>{row.rank}</td>
                        <td>
                          <CopyableIdentifier value={row.address} kind="address" />
                        </td>
                        <td className="mono">{row.amount ?? 'Unknown'}</td>
                        <td className="mono">{percentage(row.percentage)}</td>
                        <td>
                          {row.depositSender && <div>Verified deposit sender</div>}
                          {row.rankedTrader && <div>Returned ranked trader</div>}
                          {!row.depositSender &&
                            !row.rankedTrader &&
                            (row.depositSender === null || row.rankedTrader === null
                              ? 'Comparison incomplete'
                              : 'No match in the compared samples')}
                        </td>
                        <td>
                          <div className="product-actions">{row.evidenceIds.map(cite)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        ) : (
          <div className="product-stack">
            <p className="product-note">
              {holders?.topStatus === 'unknown'
                ? 'Top-holder positions are unknown. Inspect the source for details.'
                : 'A top-holder slice was not retrieved in this investigation.'}
            </p>
            <div className="product-actions">{holders?.topEvidenceIds.map(cite)}</div>
          </div>
        )}
      </div>
    </section>
  );
}
