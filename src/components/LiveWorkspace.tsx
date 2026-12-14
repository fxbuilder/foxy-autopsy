'use client';

import { Activity, AlertTriangle, CheckCircle2, Radio, RefreshCw, RotateCcw, ShieldAlert, Square, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { CopyableIdentifier, HypothesisBadge, SyntheticEvidence } from './ForensicBadges.tsx';
import { EvidenceExplorerDrawer } from './EvidenceExplorerDrawer.tsx';
import { FindingsList } from './FindingsList.tsx';
import { evidenceCitationLabel, patternLabel, toolLabel } from '../lib/format.ts';
import type { StreamFailure } from '../lib/stream.ts';
import type { FindingsUpdate, Hypothesis, Pattern, Tool, TraceStep } from '../shared/contract.ts';
import { profiles } from '../engine/scheduler.ts';
import type { ProfileId } from '../shared/profiles.ts';

export type ActiveToolState = {
  step: number;
  tool: Tool;
  gap: string;
  reason: string;
  basisEvidenceIds?: string[];
};

export interface LiveWorkspaceProps {
  mint: string;
  runId: string | null;
  isSynthetic: boolean;
  isRunning: boolean;
  elapsedMs: number;
  activeTools: ActiveToolState[];
  profile: ProfileId;
  steps: TraceStep[];
  provisional: FindingsUpdate | null;
  failure: StreamFailure | null;
  onCancel: () => void;
  onRetryLive: () => void;
  onResetHome: () => void;
}

const ALL_PATTERNS: Pattern[] = [
  'H1_freeze_authority',
  'H2_liquidity_withdrawal',
  'H3_coordinated_deposits',
];

const PIPELINE_TOOLS: { tool: Tool; shortLabel: string }[] = [
  { tool: 'token_metadata', shortLabel: 'Identity' },
  { tool: 'mint_verification', shortLabel: 'Mint Verification' },
  { tool: 'indexed_pools', shortLabel: 'Pools' },
  { tool: 'creator_pnl', shortLabel: 'Creator PnL' },
  { tool: 'creator_deposits', shortLabel: 'Deposits' },
  { tool: 'transaction_verification', shortLabel: 'RPC Proof' },
  { tool: 'ranked_traders', shortLabel: 'Traders' },
  { tool: 'launch_tape', shortLabel: 'Trade Tape' },
  { tool: 'liquidity_events', shortLabel: 'Liquidity' },
  { tool: 'withdrawal_verification', shortLabel: 'Withdrawal Proof' },
];

function toolProviderLabel(tool: Tool): string {
  return tool === 'transaction_verification' || tool === 'mint_verification' || tool === 'withdrawal_verification' ? 'Solana RPC' : 'CoinGecko On-Chain';
}

function plainToolSummary(tool: Tool): string {
  switch (tool) {
    case 'token_metadata':
      return 'Inspecting token identity, freeze authority, and creator attribution';
    case 'indexed_pools':
      return 'Locating the earliest indexed liquidity pool to anchor the timeline';
    case 'creator_pnl':
      return 'Checking reported creator profit on this token';
    case 'creator_deposits':
      return 'Scanning inbound transfer candidates sent to the creator';
    case 'transaction_verification':
      return 'Verifying deposit signatures and instruction signers on Solana RPC';
    case 'ranked_traders':
      return 'Cross-checking top profitable wallets for overlap with verified senders';
    case 'launch_tape':
      return 'Reading early trade fills, price changes, and trading cash flow';
    case 'liquidity_events':
      return 'Checking indexed pool feed for liquidity removal events';
    case 'withdrawal_verification':
      return 'Matching a PumpSwap withdrawal to its finalized LP burn and vault transfers';
    case 'mint_verification':
      return 'Verifying mint authorities and supported extensions on finalized Solana state';
  }
}

function outcomeBadgeClass(outcome: TraceStep['outcome']): string {
  if (outcome === 'new_evidence') return 'badge badge-found';
  if (outcome === 'error') return 'badge badge-error';
  return 'badge badge-neutral';
}

export function LiveWorkspace({
  mint,
  runId,
  isSynthetic,
  isRunning,
  elapsedMs,
  activeTools,
  profile,
  steps,
  provisional,
  failure,
  onCancel,
  onRetryLive,
  onResetHome,
}: LiveWorkspaceProps) {
  const [drawerEvidenceId, setDrawerEvidenceId] = useState<string | null>(null);
  const pipeline = PIPELINE_TOOLS.filter(item => profiles[profile].tools.includes(item.tool));
  const preliminaryEvidence = provisional?.evidence ?? [];
  const openEvidenceId = preliminaryEvidence.some(item => item.id === drawerEvidenceId) ? drawerEvidenceId : null;
  const latestHypotheses = new Map<Pattern, Hypothesis>();
  const completedByTool = new Map<Tool, TraceStep>();
  for (const step of steps) {
    completedByTool.set(step.tool, step);
    for (const rev of step.revisions) {
      latestHypotheses.set(rev.pattern, rev);
    }
  }

  const evidenceDiscoveredCount = new Set(steps.flatMap(step => step.evidenceIds)).size;
  const errorCount = steps.filter(s => s.outcome === 'error').length;
  const profileSpec = profiles[profile];
  const currentStepProgress = Math.max(steps.length, ...activeTools.map(t => t.step), 0);
  const isRpcTool = (tool: Tool) => toolProviderLabel(tool) === 'Solana RPC';
  const isRpcActive = activeTools.some(item => isRpcTool(item.tool));
  const activeProviders = [...new Set(activeTools.map(item => toolProviderLabel(item.tool)))];

  return (
    <SyntheticEvidence.Provider value={isSynthetic}>
    <div className="report-shell" aria-live="polite">
      {isSynthetic && (
        <div className="synthetic-banner" role="note">
          <span>
            <strong>Synthetic Stream Replay</strong> — Replaying demonstration events with invented data. No live API or
            RPC calls are being made.
          </span>
          <span className="badge badge-synthetic">Synthetic Data</span>
        </div>
      )}

      {/* Command Theater Header */}
      <section className="case-dossier-header" aria-labelledby="stream-status-title">
        <div className="case-dossier-top">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
              {isRunning && <span className={isRpcActive ? 'pulse-dot pulse-dot-cyan' : 'pulse-dot'} aria-hidden="true" />}
              <h1 id="stream-status-title" className="case-symbol-title" style={{ fontSize: 'clamp(1.3rem, 2.2vw, 1.85rem)' }}>
                {isRunning
                  ? isSynthetic
                    ? 'Tracing Synthetic Case'
                    : 'Investigating Token On-Chain'
                  : failure
                    ? 'Investigation Interrupted'
                    : 'Assembling Case Report'}
              </h1>
              <span className="badge badge-violet mono tabular">
                {profile[0].toUpperCase() + profile.slice(1)} · {steps.length} / {profileSpec.stepLimit} checks · {(elapsedMs / 1000).toFixed(1)}s
              </span>
              {activeTools.length > 1 && (
                <span className="badge badge-observed mono tabular">{activeTools.length} concurrent lanes</span>
              )}
            </div>
            <CopyableIdentifier value={mint} kind="address" label="Token" />
          </div>

          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            {isRunning ? (
              <button type="button" className="btn btn-sm btn-danger" onClick={onCancel}>
                <Square size={13} strokeWidth={1.9} aria-hidden="true" />
                Cancel
              </button>
            ) : (
              !isSynthetic && (
                <button type="button" className="btn btn-sm btn-primary" onClick={onRetryLive}>
                  <RefreshCw size={13} strokeWidth={1.9} aria-hidden="true" />
                  Retry Trace
                </button>
              )
            )}
            <button type="button" className="btn btn-sm btn-ghost" onClick={onResetHome}>
              <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
              Home
            </button>
          </div>
        </div>

        <div className="telemetry-strip">
          <div className="telemetry-item">
            <div className="telemetry-label">Active Data Source</div>
            <div className="telemetry-value" style={{ color: isRpcActive ? 'var(--sem-observed-bright)' : 'var(--text-primary)' }}>
              {activeProviders.length ? activeProviders.join(' · ') : isRunning ? 'Preparing next check…' : failure ? 'Stopped' : 'Complete'}
            </div>
          </div>
          <div className="telemetry-item">
            <div className="telemetry-label">Evidence Discovered</div>
            <div className="telemetry-value mono tabular">
              {evidenceDiscoveredCount} recorded {evidenceDiscoveredCount === 1 ? 'item' : 'items'}
            </div>
          </div>
          <div className="telemetry-item">
            <div className="telemetry-label">Partial / Unavailable Checks</div>
            <div className="telemetry-value mono tabular" style={{ color: errorCount > 0 ? 'var(--sem-warning-bright)' : 'var(--text-primary)' }}>
              {errorCount === 0 ? 'None' : `${errorCount} source notice${errorCount > 1 ? 's' : ''}`}
            </div>
          </div>
          <div className="telemetry-item">
            <div className="telemetry-label">Run ID</div>
            <div className="telemetry-value mono break-anywhere" style={{ fontSize: '0.77rem' }}>
              {runId ?? 'Allocating…'}
            </div>
          </div>
        </div>
      </section>

      {provisional && isRunning && <section className="panel" aria-labelledby="preliminary-heading">
        <div className="panel-header">
          <h2 id="preliminary-heading" className="panel-title">Preliminary findings</h2>
          <span className="badge badge-violet">Provisional</span>
        </div>
        <div className="panel-body product-stack">
          {provisional.findings.length ? <FindingsList findings={provisional.findings} cite={id => <button type="button" className="evidence-chip" key={id}
            onClick={() => setDrawerEvidenceId(id)}>{evidenceCitationLabel(preliminaryEvidence.find(item => item.id === id), id)}</button>} />
            : <p className="product-note">The preliminary findings have been withdrawn. The investigation is still running.</p>}
        </div>
        <EvidenceExplorerDrawer evidence={preliminaryEvidence} selectedId={openEvidenceId} onSelectId={setDrawerEvidenceId} onClose={() => setDrawerEvidenceId(null)} />
      </section>}

      {failure && (
        <div
          role="alert"
          style={{
            padding: '1rem 1.15rem',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--sem-error-soft)',
            border: '1px solid rgba(244, 63, 94, 0.5)',
            color: 'var(--sem-error-bright)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
              marginBottom: '0.35rem',
            }}
          >
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.88rem' }}>
              <AlertTriangle size={15} strokeWidth={1.9} aria-hidden="true" />
              {failure.code ? `Investigation Notice (${failure.code})` : `Stream Notice (${failure.kind.replace('_', ' ')})`}
            </strong>
            {failure.retryAfterSeconds !== undefined && (
              <span className="mono" style={{ fontSize: '0.78rem' }}>
                Retry-After: {failure.retryAfterSeconds}s
              </span>
            )}
          </div>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-primary)' }}>{failure.message}</p>
        </div>
      )}

      {/* Live Investigation Constellation & Stream Feed */}
      <div className="live-command-grid">
        {/* Left Zone: Real-Event Investigation Radar + Live Hypothesis Updates */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
          <section className="panel" aria-labelledby="active-scanner-heading">
            <div className="panel-header">
              <h2 id="active-scanner-heading" className="panel-title">
                <Radio size={16} strokeWidth={1.85} aria-hidden="true" />
                Live Investigation Radar
              </h2>
              <span className="badge badge-violet mono tabular">{currentStepProgress} / {pipeline.length} steps</span>
            </div>

            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Event-Driven 8-Stage Signal Constellation */}
              <div className="live-radar-stage" aria-hidden="true">
                <svg viewBox="0 0 420 220" width="100%" height="220" style={{ display: 'block' }}>
                  <defs>
                    <radialGradient id="radarHubGlow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor={isRpcActive ? '#22d3ee' : '#8b5cf6'} stopOpacity="0.34" />
                      <stop offset="100%" stopColor="#0b0715" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <circle cx="210" cy="110" r="88" fill="url(#radarHubGlow)" />
                  <circle cx="210" cy="110" r="76" fill="none" stroke="rgba(167, 139, 250, 0.16)" strokeWidth="1" strokeDasharray="3 5" />

                  {pipeline.map((item, idx) => {
                    const angle = (2 * Math.PI * idx) / pipeline.length - Math.PI / 2;
                    const nx = 210 + Math.cos(angle) * 76;
                    const ny = 110 + Math.sin(angle) * 76;
                    const lx = 210 + Math.cos(angle) * 102;
                    const ly = 110 + Math.sin(angle) * 96;

                    const done = completedByTool.get(item.tool);
                    const isActive = isRunning && activeTools.some(active => active.tool === item.tool);

                    const tone = isActive
                      ? isRpcTool(item.tool)
                        ? '#22d3ee'
                        : '#c4b5fd'
                      : done?.outcome === 'new_evidence'
                        ? '#34d399'
                        : done?.outcome === 'error'
                          ? '#f43f5e'
                          : done?.outcome === 'no_change'
                            ? '#94a3b8'
                            : 'rgba(167, 139, 250, 0.25)';

                    return (
                      <g key={item.tool}>
                        <line
                          x1="210"
                          y1="110"
                          x2={nx}
                          y2={ny}
                          stroke={tone}
                          strokeWidth={isActive ? 2.2 : done ? 1.4 : 0.8}
                          strokeOpacity={isActive ? 0.95 : done ? 0.65 : 0.28}
                          className={isActive ? 'edge-pulse-line' : undefined}
                        />
                        {isActive && (
                          <circle cx={nx} cy={ny} r="14" fill="none" stroke={tone} strokeWidth="1.2" opacity="0.55" />
                        )}
                        <circle
                          cx={nx}
                          cy={ny}
                          r={isActive ? 7.5 : done ? 6 : 4.5}
                          fill={done || isActive ? '#171025' : '#0b0715'}
                          stroke={tone}
                          strokeWidth={isActive ? 2.2 : 1.6}
                        />
                        <text
                          x={lx}
                          y={ly + 3}
                          textAnchor={Math.cos(angle) > 0.28 ? 'start' : Math.cos(angle) < -0.28 ? 'end' : 'middle'}
                          fill={isActive ? '#ede9fe' : done ? '#c4b5fd' : '#7a7598'}
                          fontSize="9.5"
                          fontWeight={isActive ? '600' : '500'}
                        >
                          {item.shortLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* Central Mint Hub */}
                  <circle
                    cx="210"
                    cy="110"
                    r="21"
                    fill="#171025"
                    stroke={failure ? '#f43f5e' : isRpcActive ? '#22d3ee' : '#8b5cf6'}
                    strokeWidth="2"
                  />
                  <text x="210" y="108" textAnchor="middle" fill="#ede9fe" fontSize="8.5" fontFamily="var(--font-mono)" fontWeight="600">
                    {mint.slice(0, 4)}
                  </text>
                  <text x="210" y="119" textAnchor="middle" fill="#a78bfa" fontSize="7.5" fontFamily="var(--font-mono)">
                    {evidenceDiscoveredCount} EV
                  </text>
                </svg>
              </div>

              {isRunning && activeTools.length > 0 ? (
                <div className="active-tools-grid" aria-label="In-flight investigation tools">
                  {activeTools.map(current => (
                    <motion.div
                      key={`active-${current.step}-${current.tool}`}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="live-scanner-card"
                    >
                      <div className="live-scanner-sweep" aria-hidden="true" />
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          flexWrap: 'wrap',
                          marginBottom: '0.35rem',
                        }}
                      >
                        <strong style={{ fontSize: '0.88rem', color: 'var(--violet-bright)' }}>
                          Step {current.step} · {toolLabel(current.tool)}
                        </strong>
                        <span className={isRpcTool(current.tool) ? 'badge badge-observed' : 'badge badge-violet'}>
                          {toolProviderLabel(current.tool)}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--violet-highlight)', marginBottom: '0.25rem' }}>
                        Objective: {current.gap}
                      </div>
                      <div style={{ fontSize: '0.81rem', color: 'var(--text-primary)', marginBottom: '0.28rem', fontWeight: 500 }}>
                        {plainToolSummary(current.tool)}
                      </div>
                      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                        {current.reason}
                      </p>
                      {current.basisEvidenceIds && current.basisEvidenceIds.length > 0 && (
                        <div style={{ marginTop: '0.45rem', display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Basis:</span>
                          {current.basisEvidenceIds.map(id => (
                            <span key={id} className="badge badge-neutral mono" style={{ fontSize: '0.68rem' }}>
                              {id}
                            </span>
                          ))}
                        </div>
                      )}
                    </motion.div>
                  ))}
                </div>
              ) : isRunning ? (
                <div
                  style={{
                    padding: '0.9rem 1rem',
                    background: 'var(--bg-recessed)',
                    border: '1px solid var(--hairline)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.84rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Connected to investigation stream — awaiting the next verified check…
                </div>
              ) : (
                <div
                  style={{
                    padding: '0.9rem 1rem',
                    background: 'var(--bg-recessed)',
                    border: '1px solid var(--hairline)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.84rem',
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  <ShieldAlert size={15} color="var(--text-muted)" aria-hidden="true" />
                  <span>Stream stopped. All acknowledged steps and evidence citations remain visible.</span>
                </div>
              )}
            </div>
          </section>

          <section className="panel" aria-labelledby="live-hypotheses-heading">
            <div className="panel-header">
              <h2 id="live-hypotheses-heading" className="panel-title">
                Live Findings Tracker
              </h2>
              <span className="badge badge-neutral">Updates on proof</span>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
              {ALL_PATTERNS.map(pattern => {
                const hyp = latestHypotheses.get(pattern);
                return (
                  <div
                    key={pattern}
                    style={{
                      padding: '0.82rem 0.92rem',
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-recessed)',
                      border: `1px solid ${hyp ? 'var(--hairline-strong)' : 'var(--hairline)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.38rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                        {patternLabel(pattern)}
                      </strong>
                      {hyp ? (
                        <HypothesisBadge hypothesis={hyp} />
                      ) : (
                        <span className="badge badge-neutral">Checking…</span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.79rem', color: hyp ? 'var(--text-secondary)' : 'var(--text-muted)', lineHeight: 1.5 }}>
                      {hyp ? hyp.reason : 'Waiting for required on-chain checks to complete.'}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Zone: Chronological Evidence Discovery Sequence */}
        <section className="panel" aria-labelledby="discovery-feed-heading">
          <div className="panel-header">
            <h2 id="discovery-feed-heading" className="panel-title">
              <Activity size={16} strokeWidth={1.85} aria-hidden="true" />
              Evidence Discovery Feed
            </h2>
            <span className="badge badge-violet mono tabular">{steps.length} completed</span>
          </div>
          <div className="panel-body">
            {steps.length === 0 ? (
              <div
                style={{
                  padding: '1.25rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-recessed)',
                  border: '1px solid var(--hairline)',
                  fontSize: '0.84rem',
                  color: 'var(--text-muted)',
                }}
              >
                Waiting for the first completed check. Each result streams here immediately with its supporting
                evidence IDs.
              </div>
            ) : (
              <div className="step-feed-list">
                {steps.map(step => (
                  <motion.article
                    key={step.step}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="step-feed-item"
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span className="badge badge-violet mono">Step {step.step}</span>
                        <strong style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                          {toolLabel(step.tool)}
                        </strong>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          ({toolProviderLabel(step.tool)})
                        </span>
                      </div>

                      <span className={outcomeBadgeClass(step.outcome)}>
                        {step.outcome === 'new_evidence' && <CheckCircle2 size={11} aria-hidden="true" />}
                        {step.outcome === 'error' && <XCircle size={11} aria-hidden="true" />}
                        {step.outcome === 'new_evidence'
                          ? 'Evidence Found'
                          : step.outcome === 'error'
                            ? 'Source Notice'
                            : 'No Change'}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.78rem', color: 'var(--violet-highlight)' }}>
                      {plainToolSummary(step.tool)}
                    </div>

                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {step.reason}
                    </p>

                    {step.evidenceIds.length > 0 && (
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center', paddingTop: '0.2rem' }}>
                        <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>Evidence:</span>
                        {step.evidenceIds.map(id => (
                          <span key={id} className="badge badge-neutral mono" style={{ fontSize: '0.7rem' }}>
                            {id}
                          </span>
                        ))}
                      </div>
                    )}
                  </motion.article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
    </SyntheticEvidence.Provider>
  );
}
