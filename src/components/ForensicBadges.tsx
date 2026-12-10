'use client';

import { createContext, useContext, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Info } from 'lucide-react';
import type { Coverage, FactStatus, Finding, Hypothesis, InvestigationState, Verdict } from '../shared/contract.ts';
import {
  coverageTone,
  factStatusTone,
  solscanAccountUrl,
  solscanTxUrl,
  truncateAddress,
  verdictLabel,
  verificationDescription,
  verificationLabel,
} from '../lib/format.ts';

export const SyntheticEvidence = createContext(false);

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const cls =
    verdict === 'pattern_observed'
      ? 'badge badge-observed'
      : verdict === 'not_observed'
        ? 'badge badge-absent-verdict'
        : 'badge badge-unknown';
  return <span className={cls}>{verdictLabel(verdict)}</span>;
}

export function HypothesisBadge({ hypothesis }: { hypothesis: Hypothesis }) {
  if (hypothesis.availability === 'unsupported') return <span className="badge badge-unsupported">Source unsupported</span>;
  if (hypothesis.availability === 'not_applicable') return <span className="badge badge-neutral">Not applicable</span>;
  if (hypothesis.availability === 'unknown') return <span className="badge badge-unknown">Coverage unestablished</span>;
  return <VerdictBadge verdict={hypothesis.result} />;
}

export function FactStatusBadge({ status }: { status: FactStatus }) {
  const tone = factStatusTone(status);
  const cls = tone === 'found' ? 'badge badge-found' : tone === 'absent' ? 'badge badge-neutral' : 'badge badge-unknown';
  return <span className={cls}>{status}</span>;
}

export function CoverageBadge({ coverage }: { coverage: Coverage }) {
  const tone = coverageTone(coverage);
  const cls =
    tone === 'sufficient'
      ? 'badge badge-sufficient'
      : tone === 'partial'
        ? 'badge badge-partial'
        : tone === 'unsupported'
          ? 'badge badge-unsupported'
          : 'badge badge-failed';
  return <span className={cls}>{coverage}</span>;
}

export function StateBadge({ state }: { state: InvestigationState }) {
  const cls =
    state === 'completed'
      ? 'badge badge-sufficient'
      : state === 'partial'
        ? 'badge badge-partial'
        : state === 'unavailable'
          ? 'badge badge-failed'
          : 'badge badge-violet';
  return <span className={cls}>{state}</span>;
}

export function VerificationBadge({ verification }: { verification: Finding['verification'] }) {
  const cls =
    verification === 'rpc_verified'
      ? 'badge badge-verif-rpc'
      : verification === 'cross_referenced'
        ? 'badge badge-verif-cross'
        : verification === 'provider_reported'
          ? 'badge badge-verif-provider'
          : 'badge badge-verif-gap';
  return (
    <span className={cls} title={verificationDescription(verification)} data-verification={verification}>
      {verificationLabel(verification)}
    </span>
  );
}

const ALL_VERIFICATIONS: readonly Finding['verification'][] = [
  'rpc_verified',
  'cross_referenced',
  'provider_reported',
  'coverage_gap',
];

const ALL_COVERAGES: readonly { coverage: Coverage; summary: string }[] = [
  { coverage: 'Sufficient', summary: 'Declared scope completely retrieved with zero conflicting duplicate rows.' },
  { coverage: 'Partial', summary: 'Sampled, paginated, or stopped at a budget/slot ceiling; gaps remain open.' },
  { coverage: 'Unsupported', summary: 'Provider or entitlement explicitly does not cover this pool or query.' },
  { coverage: 'Failed', summary: 'Upstream timeout, transport error, or strict schema validation failure.' },
];

export function VerificationTaxonomyLegend() {
  return (
    <details className="taxonomy-legend" aria-label="Verification source and evidence coverage legend">
      <summary className="taxonomy-legend-summary">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.42rem' }}>
          <Info size={14} strokeWidth={1.85} color="var(--violet-highlight)" aria-hidden="true" />
          <span>Verification Taxonomy &amp; Coverage Legend</span>
        </span>
        <span className="taxonomy-legend-pills" aria-hidden="true">
          <VerificationBadge verification="rpc_verified" />
          <VerificationBadge verification="cross_referenced" />
          <VerificationBadge verification="provider_reported" />
          <VerificationBadge verification="coverage_gap" />
        </span>
        <ChevronDown size={14} color="var(--text-muted)" aria-hidden="true" />
      </summary>
      <div className="taxonomy-legend-body">
        <div className="taxonomy-legend-col">
          <div className="metric-label">Verification Type (Source Provenance)</div>
          <p className="taxonomy-legend-intro">
            Identifies how a finding was corroborated. Verification type is independent of how completely a feed was covered.
          </p>
          <dl className="taxonomy-legend-list">
            {ALL_VERIFICATIONS.map(kind => (
              <div key={kind} className="taxonomy-legend-row">
                <dt>
                  <VerificationBadge verification={kind} />
                </dt>
                <dd>{verificationDescription(kind)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="taxonomy-legend-col">
          <div className="metric-label">Evidence Coverage (Scope Completeness)</div>
          <p className="taxonomy-legend-intro">
            Measures how completely the declared observation window or dataset was retrieved. Incomplete coverage never establishes absence.
          </p>
          <dl className="taxonomy-legend-list">
            {ALL_COVERAGES.map(item => (
              <div key={item.coverage} className="taxonomy-legend-row">
                <dt>
                  <CoverageBadge coverage={item.coverage} />
                </dt>
                <dd>{item.summary}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </details>
  );
}

export function CopyableIdentifier({
  value,
  kind = 'address',
  truncate = true,
  label,
}: {
  value: string;
  kind?: 'address' | 'tx' | 'plain';
  truncate?: boolean;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const synthetic = useContext(SyntheticEvidence);
  const explorerHref = synthetic ? null : kind === 'address' ? solscanAccountUrl(value) : kind === 'tx' ? solscanTxUrl(value) : null;
  const display = truncate ? truncateAddress(value, 6, 6) : value;
  const displayLabel = synthetic && kind !== 'plain' ? `Example ${label ?? (kind === 'tx' ? 'signature' : 'ID')}` : label;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted browser context.
    }
  };

  return (
    <span
      className={truncate ? 'identifier-inline' : 'identifier-block'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.4rem',
        flexWrap: 'wrap',
        maxWidth: '100%',
      }}
    >
      {displayLabel && <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{displayLabel}:</span>}
      <code
        className={truncate ? 'mono break-anywhere' : 'mono identifier-full'}
        title={value}
        style={{ fontSize: truncate ? '0.79rem' : '0.73rem', color: 'var(--text-primary)' }}
      >
        {display}
      </code>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={copy}
          aria-label={`Copy ${synthetic ? 'example ' : ''}${kind === 'tx' ? 'signature' : 'identifier'} ${value}`}
          style={{
            minHeight: '26px',
            padding: '0.14rem 0.46rem',
            fontSize: '0.71rem',
            borderColor: copied ? 'var(--sem-verified)' : 'var(--hairline)',
            color: copied ? 'var(--sem-verified-bright)' : 'var(--text-secondary)',
          }}
        >
          {copied ? <Check size={11} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={11} strokeWidth={1.8} aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
        {explorerHref && (
          <a
            href={explorerHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.2rem',
              fontSize: '0.72rem',
              whiteSpace: 'nowrap',
              color: 'var(--violet-highlight)',
            }}
            aria-label={`Inspect ${value} on Solscan (opens new tab)`}
          >
            <span>Solscan</span>
            <ExternalLink size={11} strokeWidth={1.8} aria-hidden="true" />
          </a>
        )}
      </span>
    </span>
  );
}
