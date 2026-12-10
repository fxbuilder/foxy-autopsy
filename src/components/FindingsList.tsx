import type { ReactNode } from 'react';
import type { Finding } from '../shared/contract.ts';
import { formatUtcTimestamp } from '../lib/format.ts';
import { VerificationBadge } from './ForensicBadges.tsx';

export function FindingsList({
  findings,
  onInspect,
  cite,
}: {
  findings: Finding[];
  onInspect?: (finding: Finding) => void;
  cite: (id: string) => ReactNode;
}) {
  return (
    <div className="product-brief-grid findings-grid">
      {findings.map(finding => {
        const inspectLabel =
          finding.action.kind === 'transaction'
            ? 'Inspect transaction'
            : finding.action.kind === 'holders'
              ? 'Inspect holder distribution'
              : 'Inspect evidence';

        return (
          <article className="product-brief-point finding-card" data-finding-kind={finding.kind} key={finding.id}>
            <div className="product-actions">
              <VerificationBadge verification={finding.verification} />
              <span className="finding-source">
                {finding.sources.map(source => (source === 'coingecko' ? 'CoinGecko' : 'Solana RPC')).join(' · ')}
              </span>
            </div>
            <h3>{finding.title}</h3>
            <p>{finding.explanation}</p>
            <p className="finding-scope">
              {finding.scope}
              {finding.window && (
                <>
                  {' '}
                  · {formatUtcTimestamp(finding.window.from)} to {formatUtcTimestamp(finding.window.to)}
                </>
              )}
            </p>
            {finding.limitations.map(limit => (
              <p className="finding-scope" key={limit}>
                {limit}
              </p>
            ))}
            <div className="product-actions">
              {finding.evidenceIds.map(cite)}
              {onInspect && (
                <button type="button" className="btn btn-sm" onClick={() => onInspect(finding)}>
                  {inspectLabel}
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
