'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  ArrowUpRight,
  CandlestickChart,
  ChevronDown,
  Clock,
  Database,
  Droplets,
  GitBranch,
  LayoutDashboard,
  RotateCcw,
  Share2,
  Users,
} from 'lucide-react';
import { CapitalReconstructionPanel } from './CapitalReconstructionPanel.tsx';
import { DecisionTracePanel } from './DecisionTracePanel.tsx';
import { EvidenceDetailCard, EvidenceExplorerDrawer } from './EvidenceExplorerDrawer.tsx';
import { FindingsList } from './FindingsList.tsx';
import {
  CopyableIdentifier,
  CoverageBadge,
  FactStatusBadge,
  HypothesisBadge,
  StateBadge,
  SyntheticEvidence,
  VerdictBadge,
  VerificationBadge,
  VerificationTaxonomyLegend,
} from './ForensicBadges.tsx';
import { HolderPanel } from './HolderPanel.tsx';
import { LifecycleChartPanel } from './LifecycleChartPanel.tsx';
import { LiquidityPanel } from './LiquidityPanel.tsx';
import { TimelinePanel } from './TimelinePanel.tsx';
import { TokenControlPanel } from './TokenControlPanel.tsx';
import { WalletGraph } from './WalletGraph.tsx';
import { investigationBrief, type BriefAction } from '../lib/investigation-brief.ts';
import { buildExecutiveSummary } from '../lib/executive-summary.ts';
import {
  evidenceCitationLabel,
  formatExactDecimal,
  formatExactUsd,
  formatUtcTimestamp,
  patternLabel,
  sourceErrorLabel,
  stopReasonLabel,
  walletRoleLabel,
} from '../lib/format.ts';
import { createLifecycleStore } from '../lib/lifecycle-client.ts';
import { buildCapitalReconstruction } from '../lib/capital-flow.ts';
import { resolveIncidentTarget } from '../lib/incident-navigation.ts';
import type { EvidenceItem, FactStatus, Finding, Report } from '../shared/contract.ts';
import { dataAttribution } from '../shared/contract.ts';
import type { IncidentReference } from '../shared/forensics.ts';
import type { Lifecycle } from '../shared/lifecycle.ts';

type ReportTab =
  | 'overview'
  | 'lifecycle'
  | 'capital'
  | 'liquidity'
  | 'graph'
  | 'holders'
  | 'timeline'
  | 'evidence'
  | 'trace';

function findEvidenceField(items: EvidenceItem[], evidenceIds: string[], fieldKey: string): unknown {
  for (const id of evidenceIds) {
    const match = items.find(item => item.id === id);
    if (match && fieldKey in match.fields) {
      return match.fields[fieldKey];
    }
  }
  return undefined;
}

function readNumericField(item: EvidenceItem | undefined, key: string): string | number | null {
  const value = item?.fields[key];
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

export function CaseReportView({
  report,
  isSynthetic,
  onResetHome,
  onRestartInvestigation,
}: {
  report: Report;
  isSynthetic: boolean;
  onResetHome: () => void;
  onRestartInvestigation?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ReportTab>('overview');
  const [drawerEvidenceId, setDrawerEvidenceId] = useState<string | null>(null);
  const [evidenceFilter, setEvidenceFilter] = useState<'ALL' | FactStatus>('ALL');
  const [showAllWallets, setShowAllWallets] = useState(false);
  const [focusWallet, setFocusWallet] = useState<string | null>(null);
  const [focusTransaction, setFocusTransaction] = useState<string | null>(null);
  const [focusLiquidityEvent, setFocusLiquidityEvent] = useState<string | null>(null);
  // Populated ONLY when the user explicitly opens Lifecycle Chart and receives an authorized series.
  // Never triggers an automatic lifecycle fetch from Overview.
  const [loadedLifecycle, setLoadedLifecycle] = useState<Lifecycle | null>(null);

  // Scoped to report.id so tab switching & rerenders never trigger duplicate POST /api/lifecycle requests
  const lifecycleStore = useMemo(() => createLifecycleStore(), []);
  useEffect(() => {
    setLoadedLifecycle(null);
    return () => lifecycleStore.clearForReport(report.mint, report.id);
  }, [lifecycleStore, report.mint, report.id]);

  const brief = useMemo(() => investigationBrief(report), [report]);
  const summary = useMemo(
    () => buildExecutiveSummary(report, isSynthetic, loadedLifecycle),
    [report, isSynthetic, loadedLifecycle],
  );
  const material = summary.allMaterialFindings;
  const gaps = summary.coverageGaps;
  const topFindingIds = useMemo(() => new Set(summary.topFindings.map(item => item.finding.id)), [summary.topFindings]);
  const additionalMaterial = useMemo(
    () => material.filter(finding => !topFindingIds.has(finding.id)),
    [material, topFindingIds],
  );
  const excluded = report.hypotheses.filter(
    check => check.availability === 'unsupported' || check.availability === 'not_applicable',
  );
  const unresolvedObjectives = summary.coverage.unresolvedObjectives;
  const capitalSummary = useMemo(() => buildCapitalReconstruction(report), [report]);

  function jumpTo(tab: ReportTab, heading: string) {
    setActiveTab(tab);
    requestAnimationFrame(() => {
      const target = document.getElementById(heading);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start' });
    });
  }

  function openWallet(address: string) {
    setFocusWallet(address);
    jumpTo('graph', 'graph-section-heading');
  }

  function openCapitalForWallet(address: string) {
    const match = capitalSummary.assets.flatMap(asset => asset.transfers).find(row => row.sender === address);
    setFocusTransaction(match?.signature ?? null);
    jumpTo('capital', 'capital-flow-heading');
  }

  function openIncident(reference: IncidentReference) {
    const target = resolveIncidentTarget(report, reference);
    if (!target) return;
    if (target.tab === 'capital') setFocusTransaction(target.id);
    else setFocusLiquidityEvent(target.id);
    jumpTo(target.tab, target.anchor);
  }

  function inspectFinding(finding: Finding) {
    const { action } = finding;
    if (action.kind === 'holders') jumpTo('holders', 'holder-heading');
    else if (finding.kind === 'liquidity_removal') jumpTo('liquidity', 'liquidity-heading');
    else if (action.kind === 'transaction' && (report.transactions?.some(tx => tx.signature === action.signature) || report.capital?.transactions.some(tx => tx.signature === action.signature))) {
      setFocusTransaction(action.signature);
      jumpTo('capital', 'capital-flow-heading');
    } else setDrawerEvidenceId(finding.evidenceIds[0]);
  }

  function useBriefAction(action: BriefAction) {
    switch (action.kind) {
      case 'evidence':
        setDrawerEvidenceId(action.id);
        break;
      case 'wallet':
        openWallet(action.address);
        break;
      case 'timeline':
        jumpTo('timeline', 'timeline-heading');
        break;
      case 'transactions':
        setFocusTransaction(action.signature);
        jumpTo('capital', 'capital-flow-heading');
        break;
    }
  }

  const evidenceById = useMemo(() => new Map(report.evidence.map(item => [item.id, item])), [report.evidence]);

  const tokenEvidence = useMemo(
    () => report.evidence.find(item => item.scope.startsWith('Provider token identity')),
    [report.evidence],
  );
  const poolEvidence = useMemo(
    () => (report.pool ? evidenceById.get(report.pool.evidenceIds[0]) : undefined),
    [report.pool, evidenceById],
  );
  const pnlEvidence = useMemo(
    () => report.evidence.find(item => item.scope.startsWith('Provider-reported realized and unrealized PnL')),
    [report.evidence],
  );
  const tapeEvidence = useMemo(
    () => report.evidence.find(item => item.scope.startsWith('Indexed token trade fills')),
    [report.evidence],
  );
  const traderEvidenceItems = useMemo(
    () => report.evidence.filter(item => item.scope.startsWith('Positive provider-reported realized PnL')),
    [report.evidence],
  );

  const providerErrors = useMemo(() => {
    return report.evidence.flatMap(item =>
      item.sources
        .filter(src => src.error)
        .map(src => ({ evidenceId: item.id, provider: src.provider, error: src.error! })),
    );
  }, [report.evidence]);

  const filteredEvidence = useMemo(() => {
    return evidenceFilter === 'ALL'
      ? report.evidence
      : report.evidence.filter(item => item.factStatus === evidenceFilter);
  }, [report.evidence, evidenceFilter]);

  const creatorRealizedPnl = formatExactUsd(readNumericField(pnlEvidence, 'providerRealizedPnlUsd'));
  const creatorUnrealizedPnl = formatExactUsd(readNumericField(pnlEvidence, 'providerUnrealizedPnlUsd'));
  const cashFlowNet = formatExactUsd(readNumericField(tapeEvidence, 'observedNetTradingCashFlowUsd'));
  const cashFlowSells = formatExactUsd(readNumericField(tapeEvidence, 'observedSellNotionalUsd'));
  const cashFlowBuys = formatExactUsd(readNumericField(tapeEvidence, 'observedBuyNotionalUsd'));
  const reserveSnapshot = formatExactUsd(readNumericField(poolEvidence, 'reserveSnapshotUsd'));
  const volume24h = formatExactUsd(readNumericField(poolEvidence, 'volumeUsd24h'));

  const renderCitationChip = (id: string) => (
    <button
      key={id}
      type="button"
      className="evidence-chip"
      title={`Evidence ID: ${id}`}
      onClick={() => setDrawerEvidenceId(id)}
    >
      {evidenceCitationLabel(evidenceById.get(id), id)}
    </button>
  );

  const navItems: { id: ReportTab; label: string; count?: number; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'lifecycle', label: 'Lifecycle Chart', icon: CandlestickChart },
    { id: 'capital', label: 'Capital Flow', count: capitalSummary.basis === 'unavailable' ? undefined : capitalSummary.totalTransactions, icon: ArrowRightLeft },
    { id: 'liquidity', label: 'Liquidity', icon: Droplets },
    { id: 'graph', label: 'Wallet Network', count: report.graph.nodes.length, icon: Share2 },
    { id: 'holders', label: 'Holders', icon: Users },
    { id: 'timeline', label: 'Timeline (UTC)', count: report.timeline.length, icon: Clock },
    { id: 'evidence', label: 'Evidence', count: report.evidence.length, icon: Database },
    { id: 'trace', label: 'Decision Trace', count: report.trace.length, icon: GitBranch },
  ];

  const depositSummary = report.evidence.find(item => item.scope.startsWith('Verified deposit senders'));
  const rpcSample = report.evidence.find(item => item.scope.startsWith('RPC verification of provider-indexed'));
  const sufficientCount = report.evidence.filter(e => e.coverage === 'Sufficient').length;

  const sampleCounts = [
    {
      label: 'Verified ranked matches',
      evidence: depositSummary,
      numerator: 'matchedRankedWallets',
      denominator: 'returnedRankedWallets',
    },
    {
      label: 'Checked RPC signatures',
      evidence: rpcSample,
      numerator: 'returnedSignatures',
      denominator: 'selectedSignatures',
    },
    {
      label: 'Selected / candidate txs',
      evidence: rpcSample,
      numerator: 'selectedSignatures',
      denominator: 'candidateSignatures',
    },
  ].filter(
    row =>
      readNumericField(row.evidence, row.numerator) !== null &&
      readNumericField(row.evidence, row.denominator) !== null,
  );

  const visibleWalletRows = showAllWallets ? report.graph.nodes : report.graph.nodes.slice(0, 8);
  const profileLabel = report.meta.profile
    ? report.meta.profile[0].toUpperCase() + report.meta.profile.slice(1)
    : 'Standard';
  const hasAccessExpired = providerErrors.some(err => err.error.code === 'access_expired');
  const liveSessionTone =
    hasAccessExpired || report.state === 'unavailable'
      ? 'error'
      : report.state === 'partial'
        ? 'partial'
        : 'ready';
  const liveSessionHeading = hasAccessExpired
    ? 'Live Investigation Halted — Provider Grant Expired'
    : report.state === 'unavailable'
      ? 'Live Investigation Unavailable'
      : report.state === 'partial'
        ? 'Live Ephemeral Investigation — Partial Coverage'
        : 'Live Ephemeral Investigation';
  const liveSessionBadge = hasAccessExpired
    ? { cls: 'badge badge-failed', text: 'Access Expired' }
    : report.state === 'unavailable'
      ? { cls: 'badge badge-failed', text: 'Unavailable' }
      : report.state === 'partial'
        ? { cls: 'badge badge-partial', text: 'Partial Coverage' }
        : { cls: 'badge badge-verif-rpc', text: 'Live Session' };

  return (
    <SyntheticEvidence.Provider value={isSynthetic}>
      <div className="report-shell">
        {isSynthetic ? (
          <div className="synthetic-banner" role="status">
            <span>
              <strong>Synthetic Demonstration Case</strong> — Invented offline fixture for interface evaluation. Zero
              live provider calls. <code className="mono">{report.id}</code>
            </span>
            <span className="badge badge-synthetic">Synthetic Data</span>
          </div>
        ) : (
          <div
            className={`live-mode-banner live-mode-banner--${liveSessionTone}`}
            role={liveSessionTone === 'error' ? 'alert' : 'status'}
          >
            <span>
              <strong>{liveSessionHeading}</strong> — Profile: <code className="mono">{profileLabel}</code> ·
              Run <code className="mono">{report.id}</code> · Generated {formatUtcTimestamp(report.meta.generatedAt)}
            </span>
            <span className={liveSessionBadge.cls}>{liveSessionBadge.text}</span>
          </div>
        )}

        <div className="report-workbench">
          {/* Desktop Navigation Rail */}
          <aside className="report-rail" aria-label="Analyst workspace sections">
            <div style={{ fontSize: '0.73rem', fontWeight: 600, color: 'var(--text-muted)', padding: '0 0.25rem' }}>
              Analyst Views
            </div>

            <nav className="rail-nav-list" role="tablist" aria-label="Case report sections">
              {navItems.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    className="rail-nav-btn"
                    aria-selected={activeTab === item.id}
                    onClick={() => setActiveTab(item.id)}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.52rem', minWidth: 0 }}>
                      <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.label}
                      </span>
                    </span>
                    {item.count !== undefined && <span className="rail-count">{item.count}</span>}
                  </button>
                );
              })}
            </nav>

            <div className="rail-meta-footer">
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {sufficientCount}/{report.evidence.length} evidence complete · v{report.meta.methodVersion}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                Click any citation chip or chart marker to open provenance in the Evidence Inspector.
              </div>
              <button type="button" className="btn btn-sm" onClick={onResetHome}>
                <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                New Investigation
              </button>
            </div>
          </aside>

          <div className="report-main-column">
            {/* Persistent Token Identity Header */}
            <section className="case-dossier-header" aria-labelledby="case-identity-heading">
              <div className="case-dossier-top">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                    <h1 id="case-identity-heading" className="case-symbol-title">
                      {report.symbol ?? 'Unresolved Token'}
                    </h1>
                    <StateBadge state={report.state} />
                    <span className="badge badge-violet">{profileLabel}</span>
                    {report.pool && (
                      <span className="badge badge-neutral mono">
                        {report.pool.dex} · {report.pool.liveness}
                      </span>
                    )}
                  </div>
                  <CopyableIdentifier value={report.mint} kind="address" truncate={false} label="Mint" />
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <a
                    href={report.attribution.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="attribution-link"
                  >
                    <span>{dataAttribution.label}</span>
                    <ArrowUpRight size={12} strokeWidth={1.8} aria-hidden="true" />
                  </a>
                  {!isSynthetic && <a href={dataAttribution.href} target="_blank" rel="noopener noreferrer" className="attribution-link">On-chain data powered by CoinGecko API</a>}
                  <button type="button" className="btn btn-sm" onClick={onResetHome}>
                    <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                    Home
                  </button>
                </div>
              </div>

              {/* Compact Accessible Verification & Coverage Legend */}
              <VerificationTaxonomyLegend />
            </section>

            {/* Mobile / Tablet Horizontal Tab Bar */}
            <div className="mobile-tab-bar" role="tablist" aria-label="Case report sections mobile">
              {navItems.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  className="tab-btn"
                  aria-selected={activeTab === item.id}
                  onClick={() => setActiveTab(item.id)}
                >
                  {item.label}
                  {item.count !== undefined ? ` (${item.count})` : ''}
                </button>
              ))}
            </div>

            {/* Unavailable Provider State */}
            {report.state === 'unavailable' && (
              <section
                className="panel"
                role="alert"
                style={{ borderColor: 'rgba(244, 63, 94, 0.5)' }}
                aria-labelledby="unavailable-heading"
              >
                <div className="panel-header" style={{ background: 'var(--sem-error-soft)' }}>
                  <h2 id="unavailable-heading" className="panel-title" style={{ color: 'var(--sem-error-bright)' }}>
                    Data Source Unavailable
                  </h2>
                  <div className="product-actions">
                    <VerificationBadge verification="coverage_gap" />
                    <span className="badge badge-failed">Investigation Halted</span>
                  </div>
                </div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                    The investigation could not retrieve required market or token identity data from upstream providers.
                    This is a data source failure — not proof that suspicious activity is absent.
                  </p>
                  {providerErrors.map((err, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '0.78rem 0.95rem',
                        background: 'var(--bg-recessed)',
                        border: '1px solid var(--hairline)',
                        borderRadius: 'var(--radius-xs)',
                        fontSize: '0.83rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--sem-error-bright)' }}>
                          {err.provider === 'coingecko' ? 'CoinGecko' : 'Solana RPC'} · {err.error.code}
                          {err.error.http ? ` (HTTP ${err.error.http})` : ''}
                        </strong>
                        {renderCitationChip(err.evidenceId)}
                      </div>
                      <div style={{ marginTop: '0.28rem', color: 'var(--text-secondary)' }}>
                        {sourceErrorLabel(err.error.code)}
                        {err.error.retryAt && ` Retry after ${formatUtcTimestamp(err.error.retryAt)}.`}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Partial Coverage Notice */}
            {report.state === 'partial' && (
              <section
                className="panel"
                role="note"
                style={{ borderColor: 'rgba(245, 158, 11, 0.42)' }}
                aria-labelledby="partial-heading"
              >
                <div
                  className="panel-header"
                  style={{ background: 'var(--sem-warning-soft)', padding: '0.72rem 1.15rem' }}
                >
                  <h2
                    id="partial-heading"
                    className="panel-title"
                    style={{ color: 'var(--sem-warning-bright)', fontSize: '0.88rem' }}
                  >
                    Partial Coverage — {stopReasonLabel(report.meta.stopReason, report.meta.profile)}
                  </h2>
                  <div className="product-actions">
                    <VerificationBadge verification="coverage_gap" />
                    <span className="badge badge-partial">{report.meta.stopReason}</span>
                  </div>
                </div>
              </section>
            )}

            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div className="report-shell">
                {/* P0 Executive Summary — Compact, Immediately Scannable First Screen */}
                <section className="panel exec-summary-panel" aria-labelledby="executive-summary-heading">
                  <div className="panel-header">
                    <div>
                      <h2 id="executive-summary-heading" className="panel-title">
                        Investigation Executive Summary
                      </h2>
                      <div className="panel-subtitle">
                        Authoritative report metrics, plain-English supported findings, and explicit verification boundaries
                      </div>
                    </div>
                    <div className="product-actions">
                      <VerdictBadge verdict={report.verdict.result} />
                      <StateBadge state={report.state} />
                    </div>
                  </div>

                  <div className="panel-body product-stack">
                    {/* Scoped Conclusion Callout */}
                    <div className="exec-conclusion-bar">
                      <div className="exec-conclusion-copy">
                        <div className="metric-label" style={{ marginBottom: '0.2rem' }}>
                          Scoped Forensic Conclusion
                        </div>
                        <p className="exec-conclusion-text">{report.verdict.summary}</p>
                        <div className="product-actions" style={{ marginTop: '0.45rem' }}>
                          {report.verdict.evidenceIds.slice(0, 5).map(renderCitationChip)}
                          {report.verdict.evidenceIds.length > 5 && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{ minHeight: '28px', fontSize: '0.73rem' }}
                              onClick={() => jumpTo('evidence', 'evidence-list-heading')}
                            >
                              +{report.verdict.evidenceIds.length - 5} more citations
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="exec-quick-links" aria-label="Jump to analytical views">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => jumpTo('lifecycle', 'lifecycle-chart-heading')}
                        >
                          <CandlestickChart size={13} aria-hidden="true" />
                          Lifecycle
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => jumpTo('capital', 'capital-flow-heading')}
                        >
                          <ArrowRightLeft size={13} aria-hidden="true" />
                          Capital Flow
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => jumpTo('liquidity', 'liquidity-heading')}
                        >
                          <Droplets size={13} aria-hidden="true" />
                          Liquidity
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => jumpTo('graph', 'graph-section-heading')}
                        >
                          <Share2 size={13} aria-hidden="true" />
                          Graph ({report.graph.nodes.length})
                        </button>
                      </div>
                    </div>

                    {/* Authoritative Executive KPI Strip */}
                    <div className="exec-kpi-grid" aria-label="Key authoritative investigation metrics">
                      {/* 1. Verified Inbound Capital separated strictly by asset */}
                      <div className="exec-kpi-card">
                        <div className="exec-kpi-head">
                          <span className="metric-label" style={{ marginBottom: 0 }}>
                            Verified Inbound Capital
                          </span>
                          <VerificationBadge
                            verification={summary.capital.status === 'verified' ? 'rpc_verified' : 'coverage_gap'}
                          />
                        </div>
                        {summary.capital.assets.length > 0 ? (
                          <div className="exec-capital-list">
                            {summary.capital.assets.slice(0, 3).map(asset => (
                              <div key={asset.asset} className="exec-capital-row">
                                <span className="exec-kpi-value mono tabular">{asset.totalInflowFormatted}</span>
                                <span className="exec-capital-asset">{asset.label}</span>
                              </div>
                            ))}
                            {summary.capital.assets.length > 3 && (
                              <div className="metric-note">
                                +{summary.capital.assets.length - 3} more asset(s) in Capital Flow
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="exec-kpi-value mono" style={{ color: 'var(--text-muted)' }}>
                            {summary.capital.status === 'none_verified' ? 'None verified' : 'Unknown'}
                          </div>
                        )}
                        <div className="exec-kpi-foot">
                          <span className="metric-note" style={{ marginTop: 0 }}>
                            {summary.capital.assets.length > 0
                              ? `${summary.capital.totalTransfers} instructions · outflows unknown`
                              : 'Separate by asset; never sums edges'}
                          </span>
                          <button
                            type="button"
                            className="exec-kpi-link"
                            onClick={() => jumpTo('capital', 'capital-flow-heading')}
                          >
                            Inspect
                          </button>
                        </div>
                      </div>

                      {/* 2. Reported Top-10 Holder Concentration */}
                      <div className="exec-kpi-card">
                        <div className="exec-kpi-head">
                          <span className="metric-label" style={{ marginBottom: 0 }}>
                            Top-10 Holder Share
                          </span>
                          <VerificationBadge
                            verification={summary.holders.top10Percent !== null ? 'provider_reported' : 'coverage_gap'}
                          />
                        </div>
                        <div className="exec-kpi-value mono tabular">
                          {summary.holders.top10Percent !== null ? `${summary.holders.top10Percent}%` : 'Unknown'}
                        </div>
                        <div className="exec-kpi-foot">
                          <span className="metric-note" style={{ marginTop: 0 }}>
                            {summary.holders.holderCount !== null
                              ? `${summary.holders.holderCount.toLocaleString('en-US')} holders · total supply`
                              : 'CoinGecko current snapshot'}
                          </span>
                          <button
                            type="button"
                            className="exec-kpi-link"
                            onClick={() => jumpTo('holders', 'holder-heading')}
                          >
                            Inspect
                          </button>
                        </div>
                      </div>

                      {/* 3. Observed Liquidity Removal Events */}
                      <div className="exec-kpi-card">
                        <div className="exec-kpi-head">
                          <span className="metric-label" style={{ marginBottom: 0 }}>
                            Liquidity Removals
                          </span>
                          <VerificationBadge
                            verification={
                              summary.liquidity.status === 'observed' || summary.liquidity.status === 'absent'
                                ? 'provider_reported'
                                : 'coverage_gap'
                            }
                          />
                        </div>
                        <div className="exec-kpi-value mono tabular">
                          {summary.liquidity.status === 'observed'
                            ? `${summary.liquidity.removalCount ?? '≥1'} observed`
                            : summary.liquidity.status === 'absent'
                              ? '0 (scoped absence)'
                              : summary.liquidity.status === 'unsupported'
                                ? 'Unknown (unsupported)'
                                : summary.liquidity.status === 'not_applicable'
                                  ? 'Not applicable'
                                  : 'Unknown'}
                        </div>
                        <div className="exec-kpi-foot">
                          <span className="metric-note" style={{ marginTop: 0 }}>
                            {summary.liquidity.verifiedCount ? `${summary.liquidity.verifiedCount} PumpSwap withdrawal verified`
                              : summary.liquidity.status === 'observed' && summary.liquidity.volumeUsd !== null
                              ? `Reported vol: ${formatExactUsd(summary.liquidity.volumeUsd).display}`
                              : summary.liquidity.status === 'observed'
                                ? 'DEX operation unverified'
                                : 'Indexed pool removal feed'}
                          </span>
                          <button
                            type="button"
                            className="exec-kpi-link"
                            onClick={() => jumpTo('liquidity', 'liquidity-heading')}
                          >
                            Inspect
                          </button>
                        </div>
                      </div>

                      {/* 4. Investigation Coverage & Material Unresolved Objectives */}
                      <div className="exec-kpi-card">
                        <div className="exec-kpi-head">
                          <span className="metric-label" style={{ marginBottom: 0 }}>
                            Coverage &amp; Unresolved
                          </span>
                          <span
                            className={`badge ${
                              summary.coverage.unresolvedObjectives.length > 0 || summary.coverage.gapCount > 0
                                ? 'badge-partial'
                                : 'badge-sufficient'
                            }`}
                          >
                            {summary.coverage.sufficientEvidence}/{summary.coverage.totalEvidence} complete
                          </span>
                        </div>
                        <div className="exec-kpi-value mono tabular">
                          {summary.coverage.unresolvedObjectives.length > 0
                            ? `${summary.coverage.unresolvedObjectives.length} unresolved obj.`
                            : summary.coverage.gapCount > 0
                              ? `${summary.coverage.gapCount} coverage gap${summary.coverage.gapCount > 1 ? 's' : ''}`
                              : 'All scoped checks run'}
                        </div>
                        <div className="exec-kpi-foot">
                          <span className="metric-note" style={{ marginTop: 0 }}>
                            {profileLabel} profile · {report.trace.length} steps
                          </span>
                          <button
                            type="button"
                            className="exec-kpi-link"
                            onClick={() => jumpTo('trace', 'trace-heading')}
                          >
                            Trace
                          </button>
                        </div>
                      </div>

                      {/* 5. Observed Drawdown — ONLY displayed when authorized lifecycle data is ALREADY available */}
                      {summary.lifecycleDrawdown.available && (
                        <div className="exec-kpi-card">
                          <div className="exec-kpi-head">
                            <span className="metric-label" style={{ marginBottom: 0 }}>
                              Observed Drawdown
                            </span>
                            <VerificationBadge verification="provider_reported" />
                          </div>
                          <div
                            className="exec-kpi-value mono tabular"
                            style={{
                              color: summary.lifecycleDrawdown.drawdown
                                ? 'var(--sem-warning-bright)'
                                : 'var(--text-muted)',
                            }}
                          >
                            {summary.lifecycleDrawdown.drawdown
                              ? `${summary.lifecycleDrawdown.drawdown.percent}%`
                              : 'Unresolved'}
                          </div>
                          <div className="exec-kpi-foot">
                            <span className="metric-note" style={{ marginTop: 0 }}>
                              Loaded candles only · not causation
                            </span>
                            <button
                              type="button"
                              className="exec-kpi-link"
                              onClick={() => jumpTo('lifecycle', 'lifecycle-chart-heading')}
                            >
                              Chart
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Concise Plain-English Supported Findings */}
                    <div className="product-stack">
                      <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                        <h3 id="findings-heading" className="panel-title" style={{ fontSize: '0.88rem' }}>
                          Key Supported Findings ({material.length})
                        </h3>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          Observation · Forensic relevance · Verification source · Supporting evidence
                        </span>
                      </div>

                      {summary.topFindings.length > 0 ? (
                        <div className="exec-findings-grid">
                          {summary.topFindings.map(item => (
                            <article
                              key={item.finding.id}
                              className="exec-finding-card"
                              data-finding-kind={item.finding.kind}
                            >
                              <div className="exec-finding-top">
                                <div className="product-actions">
                                  <VerificationBadge verification={item.finding.verification} />
                                  <span className="finding-source">
                                    {item.finding.sources
                                      .map(s => (s === 'coingecko' ? 'CoinGecko' : 'Solana RPC'))
                                      .join(' · ')}
                                  </span>
                                </div>
                              </div>
                              <h4 className="exec-finding-title">{item.finding.title}</h4>
                              <dl className="exec-finding-qa">
                                <div>
                                  <dt>Observed</dt>
                                  <dd>{item.observed}</dd>
                                </div>
                                <div>
                                  <dt>Why it matters</dt>
                                  <dd>{item.whyItMatters}</dd>
                                </div>
                                <div>
                                  <dt>Verification</dt>
                                  <dd>{item.verificationNote}</dd>
                                </div>
                              </dl>
                              <div className="product-actions exec-finding-actions">
                                {item.finding.evidenceIds.slice(0, 3).map(renderCitationChip)}
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  style={{ minHeight: '28px', padding: '0.18rem 0.6rem', fontSize: '0.73rem' }}
                                  onClick={() => inspectFinding(item.finding)}
                                >
                                  {item.inspectLabel}
                                </button>
                              </div>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <p className="product-note">
                          No positive material findings were established in this run’s covered scope.
                        </p>
                      )}

                      {additionalMaterial.length > 0 && (
                        <div className="exec-more-findings" aria-label="Additional supported findings">
                          <div className="metric-label" style={{ marginBottom: '0.35rem' }}>
                            Additional Supported Findings ({additionalMaterial.length})
                          </div>
                          <div className="exec-more-list">
                            {additionalMaterial.map(finding => (
                              <div key={finding.id} className="exec-more-row" data-finding-kind={finding.kind}>
                                <div className="product-actions" style={{ minWidth: 0 }}>
                                  <VerificationBadge verification={finding.verification} />
                                  <strong style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                                    {finding.title}
                                  </strong>
                                  <span className="finding-source" style={{ fontSize: '0.76rem' }}>
                                    — {finding.explanation}
                                  </span>
                                </div>
                                <div className="product-actions">
                                  {finding.evidenceIds.slice(0, 2).map(renderCitationChip)}
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-ghost"
                                    style={{ minHeight: '26px', padding: '0.12rem 0.48rem', fontSize: '0.72rem' }}
                                    onClick={() => inspectFinding(finding)}
                                  >
                                    Inspect
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Compact Unresolved Coverage Gaps & Excluded Checks */}
                    {(gaps.length > 0 || excluded.length > 0 || unresolvedObjectives.length > 0) && (
                      <div className="exec-gaps-strip" aria-label="Coverage gaps and unresolved scopes">
                        <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                          <span className="metric-label" style={{ marginBottom: 0, color: 'var(--sem-warning-bright)' }}>
                            Coverage Gaps &amp; Unresolved Scope ({gaps.length} gaps · {unresolvedObjectives.length} unresolved objectives)
                          </span>
                          {unresolvedObjectives.length > 0 && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{ minHeight: '26px', fontSize: '0.72rem' }}
                              onClick={() => jumpTo('trace', 'trace-heading')}
                            >
                              Inspect Decision Trace
                            </button>
                          )}
                        </div>
                        {excluded.length > 0 && (
                          <div className="product-stack" aria-label="Excluded checks">
                            {excluded.map(check => (
                              <div className="product-actions" key={check.pattern}>
                                <HypothesisBadge hypothesis={check} />
                                <span className="product-note">{check.reason}</span>
                                {check.evidenceIds.map(renderCitationChip)}
                              </div>
                            ))}
                          </div>
                        )}
                        {gaps.length > 0 && (
                          <details className="tech-details">
                            <summary style={{ padding: '0.58rem 0.85rem', fontSize: '0.8rem' }}>
                              <span>Inspect {gaps.length} Detailed Coverage Gap Notice{gaps.length > 1 ? 's' : ''}</span>
                              <ChevronDown size={14} color="var(--text-muted)" aria-hidden="true" />
                            </summary>
                            <div className="tech-details-body" style={{ padding: '0.85rem' }}>
                              <FindingsList findings={gaps} onInspect={inspectFinding} cite={renderCitationChip} />
                            </div>
                          </details>
                        )}
                      </div>
                    )}

                    {/* Collapsible Technical Brief, Hypothesis Matrix, Sample Counts & Telemetry */}
                    <details className="tech-details">
                      <summary style={{ padding: '0.68rem 0.9rem', fontSize: '0.82rem' }}>
                        <span>Investigation Brief, Hypothesis Matrix (H1 · H2 · H3), Sample Counts &amp; Run Telemetry</span>
                        <ChevronDown size={15} color="var(--text-muted)" aria-hidden="true" />
                      </summary>
                      <div
                        className="tech-details-body"
                        style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem', padding: '0.95rem' }}
                      >
                        {sampleCounts.length > 0 && (
                          <div className="metric-grid" aria-label="Evidence verification coverage">
                            {sampleCounts.map(({ label, evidence, numerator, denominator }) => (
                              <div className="metric-cell" key={label}>
                                <div className="metric-label">{label}</div>
                                <div
                                  className="mono tabular"
                                  style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--text-primary)' }}
                                >
                                  {formatExactDecimal(readNumericField(evidence, numerator))} /{' '}
                                  {formatExactDecimal(readNumericField(evidence, denominator))}
                                </div>
                                {evidence && <div style={{ marginTop: '0.35rem' }}>{renderCitationChip(evidence.id)}</div>}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="product-brief-grid">
                          {brief.map(point => (
                            <article key={point.heading} className="product-brief-point">
                              <h3>{point.heading}</h3>
                              <p>{point.text}</p>
                              <div className="product-actions">{point.evidenceIds.map(renderCitationChip)}</div>
                              {point.action && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => point.action && useBriefAction(point.action)}
                                >
                                  {point.action.kind === 'transactions'
                                    ? 'Open capital flow'
                                    : point.action.kind === 'wallet'
                                      ? 'Inspect creator wallet'
                                      : point.action.kind === 'timeline'
                                        ? 'Open timeline'
                                        : 'Inspect evidence'}
                                </button>
                              )}
                            </article>
                          ))}
                        </div>

                        <div className="three-col-grid">
                          {report.hypotheses.map(hyp => {
                            const linkedCoverage = hyp.evidenceIds
                              .map(id => evidenceById.get(id)?.coverage)
                              .filter((c): c is NonNullable<typeof c> => Boolean(c));
                            const uniqueCoverage = [...new Set(linkedCoverage)];

                            return (
                              <article key={hyp.pattern} className="hypothesis-column">
                                <div>
                                  <div
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      gap: '0.45rem',
                                      flexWrap: 'wrap',
                                      marginBottom: '0.42rem',
                                    }}
                                  >
                                    <strong style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                                      {patternLabel(hyp.pattern)}
                                    </strong>
                                    <HypothesisBadge hypothesis={hyp} />
                                  </div>
                                  <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                                    {hyp.reason}
                                  </p>
                                </div>

                                <div
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.4rem',
                                    paddingTop: '0.55rem',
                                    borderTop: '1px solid var(--hairline)',
                                  }}
                                >
                                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                                    <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>Coverage:</span>
                                    {uniqueCoverage.length === 0 ? (
                                      <span className="badge badge-unknown">No linked sources</span>
                                    ) : (
                                      uniqueCoverage.map(cov => <CoverageBadge key={cov} coverage={cov} />)
                                    )}
                                  </div>
                                  <div style={{ display: 'flex', gap: '0.32rem', flexWrap: 'wrap' }}>
                                    {hyp.evidenceIds.map(renderCitationChip)}
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>

                        <div className="telemetry-strip" style={{ borderTop: 'none', paddingTop: 0 }}>
                          <div className="telemetry-item">
                            <div className="telemetry-label">Coverage Counts</div>
                            <div className="telemetry-value">
                              {sufficientCount} of {report.evidence.length} complete · {report.graph.nodes.length} wallets
                            </div>
                          </div>
                          <div className="telemetry-item">
                            <div className="telemetry-label">Stop Reason</div>
                            <div className="telemetry-value">
                              {stopReasonLabel(report.meta.stopReason, report.meta.profile)}
                            </div>
                          </div>
                          <div className="telemetry-item">
                            <div className="telemetry-label">Upstream Requests</div>
                            <div className="telemetry-value mono tabular">
                              CoinGecko: {report.meta.coingeckoRequests} · RPC: {report.meta.rpcRequests}
                            </div>
                          </div>
                          <div className="telemetry-item">
                            <div className="telemetry-label">Generated (UTC)</div>
                            <div className="telemetry-value mono">{formatUtcTimestamp(report.meta.generatedAt)}</div>
                          </div>
                        </div>
                      </div>
                    </details>
                  </div>
                </section>

                {/* Independent Token-Control Verification (Provider vs Finalized Solana RPC) */}
                <TokenControlPanel report={report} cite={renderCitationChip} />

                {/* Analytical Grid: Market & Pool Scope + Creator Financials & Holder Concentration */}
                <div className="two-col-grid">
                  <section className="panel" aria-labelledby="pool-heading">
                    <div className="panel-header">
                      <h2 id="pool-heading" className="panel-title">
                        Market &amp; Indexed Pool Scope
                      </h2>
                      <VerificationBadge verification={report.pool ? 'provider_reported' : 'coverage_gap'} />
                    </div>
                    <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                      <div className="metric-grid">
                        <div className="metric-cell">
                          <div className="metric-label">Creator Holding %</div>
                          <div className="mono tabular" style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                            {tokenEvidence?.fields.creatorHoldingPercentage != null
                              ? `${formatExactDecimal(String(tokenEvidence.fields.creatorHoldingPercentage))}%`
                              : 'Unknown'}
                          </div>
                          {tokenEvidence && <div style={{ marginTop: '0.3rem' }}>{renderCitationChip(tokenEvidence.id)}</div>}
                        </div>
                        <div className="metric-cell">
                          <div className="metric-label">Holder Concentration (Top 10)</div>
                          <div className="mono tabular" style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                            {report.holders?.snapshot?.distribution.top_10 != null
                              ? `${report.holders.snapshot.distribution.top_10}%`
                              : typeof tokenEvidence?.fields.top10SupplyPercentage === 'string'
                                ? `${tokenEvidence.fields.top10SupplyPercentage}%`
                                : 'Unknown'}
                          </div>
                          <div className="metric-note">
                            {report.holders?.snapshot?.count != null
                              ? `${report.holders.snapshot.count.toLocaleString('en-US')} reported holders`
                              : 'Share of total supply'}
                          </div>
                        </div>
                      </div>

                      {report.pool ? (
                        <div className="product-inset product-stack">
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <div>
                              <div className="metric-label">Indexed Pool ({report.pool.dex})</div>
                              <CopyableIdentifier value={report.pool.address} kind="address" />
                            </div>
                            <span
                              className={
                                report.pool.liveness === 'active'
                                  ? 'badge badge-found'
                                  : report.pool.liveness === 'inactive'
                                    ? 'badge badge-partial'
                                    : 'badge badge-unknown'
                              }
                            >
                              Liveness: {report.pool.liveness}
                            </span>
                          </div>

                          <div className="metric-grid">
                            <div className="metric-cell">
                              <div className="metric-label">24h Volume</div>
                              <div className="mono tabular" style={{ fontSize: '0.85rem' }}>
                                {volume24h.display}
                              </div>
                            </div>
                            <div className="metric-cell">
                              <div className="metric-label">24h Buys / Sells</div>
                              <div className="mono tabular" style={{ fontSize: '0.85rem' }}>
                                {poolEvidence?.fields.buys24h != null && poolEvidence?.fields.sells24h != null
                                  ? `${poolEvidence.fields.buys24h} / ${poolEvidence.fields.sells24h}`
                                  : 'Unknown'}
                              </div>
                            </div>
                            <div className="metric-cell">
                              <div className="metric-label">Reserve Snapshot</div>
                              <div className="mono tabular" style={{ fontSize: '0.85rem' }}>
                                {reserveSnapshot.display}
                              </div>
                            </div>
                          </div>

                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            Indexed Pool Created:{' '}
                            <span className="mono">
                              {formatUtcTimestamp(
                                typeof poolEvidence?.fields.indexedPoolCreatedAt === 'string'
                                  ? poolEvidence.fields.indexedPoolCreatedAt
                                  : null,
                              )}
                            </span>
                          </div>

                          <div className="product-actions">
                            {report.pool.evidenceIds.map(renderCitationChip)}
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => jumpTo('lifecycle', 'lifecycle-chart-heading')}
                            >
                              Open Lifecycle Chart
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                          No dated indexed pool was resolved for this mint in the current scope.
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Creator & Financials (PnL strictly separate from Cash Flow) */}
                  <section className="panel" aria-labelledby="creator-heading">
                    <div className="panel-header">
                      <h2 id="creator-heading" className="panel-title">
                        Creator &amp; Financial Telemetry
                      </h2>
                      {report.creator && (
                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                          {report.creator.evidenceIds.map(renderCitationChip)}
                        </div>
                      )}
                    </div>

                    <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                      <div>
                        <div className="metric-label" style={{ marginBottom: '0.25rem' }}>
                          Provider-Attributed Creator Address
                        </div>
                        {report.creator ? (
                          <CopyableIdentifier value={report.creator.address} kind="address" truncate={false} />
                        ) : (
                          <span style={{ fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                            Unknown — provider did not resolve a creator address.
                          </span>
                        )}
                      </div>

                      <div className="metric-grid">
                        <div className="metric-cell">
                          <div className="metric-label">Provider Realized PnL</div>
                          <div className="mono tabular" style={{ fontSize: '0.9rem', fontWeight: 600 }}>
                            {creatorRealizedPnl.display}
                          </div>
                          {creatorRealizedPnl.exact && (
                            <div className="mono break-anywhere" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                              Exact: {creatorRealizedPnl.exact}
                            </div>
                          )}
                          <div className="metric-note">Mint-specific provider PnL; time window unspecified.</div>
                          {pnlEvidence && <div style={{ marginTop: '0.3rem' }}>{renderCitationChip(pnlEvidence.id)}</div>}
                        </div>

                        <div className="metric-cell">
                          <div className="metric-label">Provider Unrealized PnL</div>
                          <div className="mono tabular" style={{ fontSize: '0.9rem', fontWeight: 600 }}>
                            {creatorUnrealizedPnl.display}
                          </div>
                          <div className="metric-note">Separate from realized PnL and cash flow.</div>
                        </div>

                        <div className="metric-cell">
                          <div className="metric-label">Net Cash Flow (Sampled Pool Fills)</div>
                          <div className="mono tabular" style={{ fontSize: '0.9rem', fontWeight: 600 }}>
                            {cashFlowNet.display}
                          </div>
                          <div className="metric-note">
                            Sells ({cashFlowSells.display}) − Buys ({cashFlowBuys.display}); excludes fees.
                          </div>
                          {tapeEvidence && <div style={{ marginTop: '0.3rem' }}>{renderCitationChip(tapeEvidence.id)}</div>}
                        </div>
                      </div>

                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '0.4rem',
                            gap: '0.5rem',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div className="metric-label" style={{ marginBottom: 0 }}>
                            Observed Wallets &amp; Ranked Overlap ({report.graph.nodes.length})
                          </div>
                          {report.graph.nodes.length > 8 && (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{ minHeight: '28px', fontSize: '0.73rem' }}
                              onClick={() => setShowAllWallets(v => !v)}
                            >
                              {showAllWallets ? 'Show top 8' : `Show all ${report.graph.nodes.length} wallets`}
                            </button>
                          )}
                        </div>
                        {report.graph.nodes.length === 0 ? (
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                            No wallet roles observed in the available scope.
                          </div>
                        ) : (
                          <div
                            className="table-wrap"
                            style={{
                              maxHeight: showAllWallets ? '340px' : undefined,
                              overflowY: showAllWallets ? 'auto' : undefined,
                            }}
                          >
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Wallet</th>
                                  <th>Observed Roles</th>
                                  <th>Provider PnL</th>
                                </tr>
                              </thead>
                              <tbody>
                                {visibleWalletRows.map(node => {
                                  const matchedPnl = findEvidenceField(
                                    traderEvidenceItems,
                                    node.evidenceIds,
                                    'providerRealizedPnlUsd',
                                  );
                                  const formattedPnl = formatExactUsd(
                                    typeof matchedPnl === 'string' || typeof matchedPnl === 'number'
                                      ? matchedPnl
                                      : null,
                                  );
                                  return (
                                    <tr key={node.address}>
                                      <td style={{ whiteSpace: 'nowrap' }}>
                                        <CopyableIdentifier value={node.address} kind="address" />
                                      </td>
                                      <td>
                                        <div style={{ display: 'flex', gap: '0.28rem', flexWrap: 'wrap' }}>
                                          {node.roles.map(role => (
                                            <span key={role} className="badge badge-neutral">
                                              {walletRoleLabel(role)}
                                            </span>
                                          ))}
                                        </div>
                                      </td>
                                      <td className="mono tabular">
                                        {matchedPnl !== undefined ? (
                                          <span title={formattedPnl.exact ?? undefined}>{formattedPnl.display}</span>
                                        ) : (
                                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* LIFECYCLE CHART TAB */}
            {activeTab === 'lifecycle' && (
              <LifecycleChartPanel
                report={report}
                isSynthetic={isSynthetic}
                store={lifecycleStore}
                evidenceById={evidenceById}
                onSelectEvidence={setDrawerEvidenceId}
                onOpenIncident={openIncident}
                onRestartInvestigation={onRestartInvestigation}
                onLifecycleChange={setLoadedLifecycle}
              />
            )}

            {/* CAPITAL RECONSTRUCTION TAB */}
            {activeTab === 'capital' && (
              <CapitalReconstructionPanel
                key={focusTransaction ?? 'capital'}
                report={report}
                initialSignature={focusTransaction}
                cite={renderCitationChip}
                openWallet={openWallet}
              />
            )}

            {/* LIQUIDITY INTELLIGENCE TAB */}
            {activeTab === 'liquidity' && (
              <LiquidityPanel report={report} isSynthetic={isSynthetic} cite={renderCitationChip} selectedEventId={focusLiquidityEvent} />
            )}

            {/* WALLET NETWORK GRAPH TAB */}
            {activeTab === 'graph' && (
              <WalletGraph
                key={focusWallet ?? 'graph'}
                initialWallet={focusWallet}
                nodes={report.graph.nodes}
                edges={report.graph.edges}
                evidenceById={evidenceById}
                onSelectEvidence={setDrawerEvidenceId}
                onInspectCapitalFlow={openCapitalForWallet}
              />
            )}

            {/* HOLDERS TAB */}
            {activeTab === 'holders' && <HolderPanel holders={report.holders} cite={renderCitationChip} />}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && (
              <TimelinePanel
                timeline={report.timeline}
                evidenceById={evidenceById}
                onSelectEvidence={setDrawerEvidenceId}
                onOpenIncident={openIncident}
              />
            )}

            {/* EVIDENCE EXPLORER TAB */}
            {activeTab === 'evidence' && (
              <section className="panel" aria-labelledby="evidence-list-heading">
                <div className="panel-header">
                  <h2 id="evidence-list-heading" className="panel-title">
                    Evidence Explorer ({filteredEvidence.length} of {report.evidence.length})
                  </h2>
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {(['ALL', 'FOUND', 'ABSENT', 'UNKNOWN'] as const).map(status => (
                      <button
                        key={status}
                        type="button"
                        className={`btn btn-sm ${evidenceFilter === status ? 'btn-primary' : ''}`}
                        onClick={() => setEvidenceFilter(status)}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {filteredEvidence.map(item => (
                    <EvidenceDetailCard key={item.id} item={item} />
                  ))}
                </div>
              </section>
            )}

            {/* DECISION TRACE TAB */}
            {activeTab === 'trace' && (
              <DecisionTracePanel
                trace={report.trace}
                objectives={report.meta.objectives}
                profile={report.meta.profile}
                evidenceById={evidenceById}
                onSelectEvidence={setDrawerEvidenceId}
              />
            )}

            {/* Report Scope & Governance Limitations */}
            <section className="panel" aria-labelledby="limitations-heading">
              <div className="panel-header">
                <h2 id="limitations-heading" className="panel-title">
                  Report Scope &amp; Boundaries
                </h2>
                <FactStatusBadge
                  status={
                    report.verdict.result === 'pattern_observed'
                      ? 'FOUND'
                      : report.verdict.result === 'not_observed'
                        ? 'ABSENT'
                        : 'UNKNOWN'
                  }
                />
              </div>
              <div className="panel-body">
                <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  {report.limitations.map((line, idx) => (
                    <li key={idx} style={{ marginBottom: '0.3rem' }}>
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </div>

        <EvidenceExplorerDrawer
          evidence={report.evidence}
          selectedId={drawerEvidenceId}
          onSelectId={setDrawerEvidenceId}
          onClose={() => setDrawerEvidenceId(null)}
        />
      </div>
    </SyntheticEvidence.Provider>
  );
}
