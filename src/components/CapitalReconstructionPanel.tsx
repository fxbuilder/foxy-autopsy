'use client';

import Decimal from 'decimal.js';
import { useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowRightLeft, Expand, Filter, GitFork, Minimize2, Search, X } from 'lucide-react';
import type { Report } from '../shared/contract.ts';
import { systemProgram } from '../shared/solana.ts';
import {
  buildCapitalReconstruction,
  type AssetCapitalSummary,
  type AssetSenderContribution,
} from '../lib/capital-flow.ts';
import { depositAmount } from '../lib/deposit-amounts.ts';
import { formatUtcTimestamp, truncateAddress } from '../lib/format.ts';
import { CopyableIdentifier, SyntheticEvidence, VerificationBadge } from './ForensicBadges.tsx';
import { useDialogInteraction } from './useDialogInteraction.ts';

type SankeySenderSlot = {
  id: string;
  label: string;
  address: string | null;
  rawAmount: bigint;
  formattedAmount: string;
  sharePercent: string | null;
  transferCount: number;
  rankedTrader: boolean | null;
  groupedCount: number;
  y: number;
  h: number;
};

function computeSankeyGeometry(summary: AssetCapitalSummary, maxIndividual = 8) {
  const totalRaw = BigInt(summary.totalInflowRaw);
  const topSenders = summary.senders.slice(0, maxIndividual);
  const tailSenders = summary.senders.slice(maxIndividual);

  const items: Omit<SankeySenderSlot, 'y' | 'h'>[] = topSenders.map(s => ({
    id: s.sender,
    label: truncateAddress(s.sender, 5, 4),
    address: s.sender,
    rawAmount: BigInt(s.rawAmount),
    formattedAmount: s.formattedAmount,
    sharePercent: s.sharePercent,
    transferCount: s.transferCount,
    rankedTrader: s.rankedTrader,
    groupedCount: 1,
  }));

  if (tailSenders.length > 0) {
    const tailRaw = tailSenders.reduce((sum, s) => sum + BigInt(s.rawAmount), 0n);
    const tailTransfers = tailSenders.reduce((sum, s) => sum + s.transferCount, 0);
    const share =
      totalRaw > 0n
        ? new Decimal(tailRaw.toString()).div(totalRaw.toString()).mul(100).toDecimalPlaces(2).toFixed(2)
        : null;
    items.push({
      id: '__others__',
      label: `Other ${tailSenders.length} senders`,
      address: null,
      rawAmount: tailRaw,
      formattedAmount: depositAmount(tailRaw.toString(), summary.decimals, summary.asset),
      sharePercent: share,
      transferCount: tailTransfers,
      rankedTrader: tailSenders.some(s => s.rankedTrader === true) ? true : null,
      groupedCount: tailSenders.length,
    });
  }

  const padY = 26;
  const gap = 10;
  const minBarH = 22;
  const targetPlotH = Math.max(250, items.length * 40);
  const totalGap = Math.max(0, items.length - 1) * gap;
  const usableH = targetPlotH - padY * 2 - totalGap;

  // Allocate bar heights proportionally with a readable minimum floor
  const rawHeights = items.map(item => {
    if (totalRaw <= 0n) return usableH / Math.max(1, items.length);
    const frac = new Decimal(item.rawAmount.toString()).div(totalRaw.toString()).toNumber();
    return Math.max(minBarH, frac * usableH);
  });
  const heightSum = rawHeights.reduce((a, b) => a + b, 0);
  const scale = heightSum > usableH && heightSum > 0 ? usableH / heightSum : 1;

  let cursorY = padY;
  const senderSlots: SankeySenderSlot[] = items.map((item, idx) => {
    const h = Math.max(16, rawHeights[idx] * scale);
    const slot: SankeySenderSlot = { ...item, y: cursorY, h };
    cursorY += h + gap;
    return slot;
  });

  const totalHeight = Math.max(targetPlotH, cursorY + padY);
  const rightBarH = Math.max(68, Math.min(totalHeight - padY * 2, senderSlots.reduce((sum, s) => sum + s.h, 0)));
  const rightBarY = (totalHeight - rightBarH) / 2;

  return { senderSlots, totalHeight, rightBarY, rightBarH };
}

export function CapitalReconstructionPanel({
  report,
  initialSignature,
  cite,
  openWallet,
}: {
  report: Report;
  initialSignature: string | null;
  cite: (id: string) => ReactNode;
  openWallet: (address: string) => void;
}) {
  const synthetic = useContext(SyntheticEvidence);
  const model = useMemo(() => buildCapitalReconstruction(report), [report]);

  const [selectedAsset, setSelectedAsset] = useState<string>(() =>
    model.assets.find(asset => asset.transfers.some(row => row.signature === initialSignature))?.asset ?? model.assets[0]?.asset ?? '');
  const [selectedSender, setSelectedSender] = useState<string | null>(null);
  const [hoveredSender, setHoveredSender] = useState<string | null>(null);
  const [rankedOnly, setRankedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(() =>
    model.assets.flatMap(asset => asset.transfers).find(row => row.signature === initialSignature)?.id ?? null);

  const sankeyDialogRef = useRef<HTMLDivElement>(null);
  const transfersSectionRef = useRef<HTMLDivElement>(null);
  useDialogInteraction(isFullscreen, sankeyDialogRef, () => setIsFullscreen(false));

  const activeSummary: AssetCapitalSummary | null =
    model.assets.find(a => a.asset === selectedAsset) ?? model.assets[0] ?? null;

  const sankey = useMemo(() => (activeSummary ? computeSankeyGeometry(activeSummary) : null), [activeSummary]);

  const query = search.trim().toLowerCase();

  const filteredSenders: AssetSenderContribution[] = useMemo(() => {
    if (!activeSummary) return [];
    return activeSummary.senders.filter(row => {
      if (rankedOnly && row.rankedTrader !== true) return false;
      if (query && !row.sender.toLowerCase().includes(query) && !row.signatures.some(s => s.toLowerCase().includes(query))) {
        return false;
      }
      return true;
    });
  }, [activeSummary, rankedOnly, query]);

  const filteredTransfers = useMemo(() => {
    if (!activeSummary) return [];
    return activeSummary.transfers.filter(row => {
      if (selectedSender && row.sender !== selectedSender) return false;
      if (rankedOnly && row.rankedTrader !== true) return false;
      if (
        query &&
        !row.signature.toLowerCase().includes(query) &&
        !row.sender.toLowerCase().includes(query) &&
        !row.recipient.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [activeSummary, selectedSender, rankedOnly, query]);

  const focusedTransfer =
    filteredTransfers.find(row => row.id === selectedTransferId) ?? filteredTransfers[0] ?? null;
  const selectedSenderRow = selectedSender
    ? activeSummary?.senders.find(row => row.sender === selectedSender) ?? null
    : null;

  const primaryRecipient = activeSummary?.recipient;
  const coverageLabel = { complete_indexed_candidates: 'Complete indexed candidate scope', partial: 'Partial inbound coverage', unknown: 'Inbound coverage unknown' };
  const verificationKind =
    model.assets.length === 0
      ? 'coverage_gap'
      : activeSummary?.rankedOverlapSenders
        ? 'cross_referenced'
        : 'rpc_verified';

  return (
    <section className="panel" aria-labelledby="capital-flow-heading">
      <div className="panel-header">
        <div>
          <h2 id="capital-flow-heading" className="panel-title" tabIndex={-1}>
            <ArrowRightLeft size={16} strokeWidth={1.85} aria-hidden="true" />
            <span>Capital Reconstruction Workspace</span>
          </h2>
          <div className="panel-subtitle">
            {synthetic
              ? 'Synthetic verified transfer fixture · Single-asset inflows computed from parsed instructions only'
              : 'Finalized transfer instructions and server-reconstructed totals by asset'}
          </div>
        </div>
        <div className="product-actions">
          <VerificationBadge verification={verificationKind} />
          {synthetic && <span className="badge badge-synthetic">Synthetic Fixture</span>}
        </div>
      </div>

      <div className="panel-body product-stack">
        {model.inboundCoverage && <div className="product-actions">
          <span className="badge badge-neutral">{coverageLabel[model.inboundCoverage]}</span>
          {model.totals && <span className="product-note">{model.totals.verifiedSenders} verified senders · {model.totals.transactions} transactions · {model.totals.transferInstructions} instructions · {model.totals.multiSignerTransactions} multi-signer transactions</span>}
          {model.conflictsExcluded > 0 && <span className="badge badge-partial">{model.conflictsExcluded} conflicting instructions excluded</span>}
        </div>}
        {model.assets.length === 0 || !activeSummary || !sankey ? (
          <div className="chart-state-box" role="status">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <strong>No Verified Deposit Transfers in Current Report Scope</strong>
              <span>
                {model.basis === 'unavailable' ? 'This report lacks an authoritative capital reconstruction.' : 'The inspected scope returned no verified transfer amounts.'}
              </span>
              {model.aggregateEvidenceIds.length > 0 && (
                <div className="product-actions" style={{ marginTop: '0.25rem' }}>
                  {model.aggregateEvidenceIds.map(cite)}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Step 1: Single-Asset Scope Selector (Never mixes SOL and SPL) */}
            <div className="capital-asset-bar" role="tablist" aria-label="Select verified asset for capital reconstruction">
              {model.assets.map(asset => {
                const isSelected = asset.asset === activeSummary.asset;
                return (
                  <button
                    key={asset.asset}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`capital-asset-tab ${isSelected ? 'is-active' : ''}`}
                    onClick={() => {
                      setSelectedAsset(asset.asset);
                      setSelectedSender(null);
                      setSelectedTransferId(null);
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>{asset.label}</span>
                    <span className="mono tabular" style={{ fontSize: '0.76rem', color: isSelected ? 'var(--violet-bright)' : 'var(--text-secondary)' }}>
                      {asset.totalInflowFormatted}
                    </span>
                    <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      {asset.uniqueSenders} senders · {asset.verifiedTransactions} txs
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Step 2: Unified Flow Workflow — Asset Identity + Summary Strip + Directed Sankey Canvas */}
            <div className="capital-workflow-stage">
              <div className="capital-asset-identity" aria-label="Selected asset identity">
                <div className="product-actions">
                  <span className="badge badge-violet">{activeSummary.isNativeSol ? 'Native SOL' : 'SPL Token Mint'}</span>
                  <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>{activeSummary.label}</strong>
                  {activeSummary.isNativeSol ? (
                    <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      System Program · {activeSummary.decimals ?? 9} decimals
                    </span>
                  ) : (
                    <CopyableIdentifier value={activeSummary.asset} kind="address" label="Mint" />
                  )}
                </div>
                <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  Single-asset view · Never combines SOL and SPL
                </span>
              </div>

              <div className="capital-summary-bar" aria-label="Selected asset verified metrics">
                <div className="capital-kpi capital-kpi--primary">
                  <div className="metric-label">Primary Verified Inflow ({activeSummary.label})</div>
                  <div className="mono tabular capital-kpi-val capital-kpi-val--hero">{activeSummary.totalInflowFormatted}</div>
                  <div className="mono metric-note break-anywhere">
                    Raw base units: {activeSummary.totalInflowRaw}
                    {activeSummary.decimals !== null ? ` (10^${activeSummary.decimals})` : ' (decimals unknown)'}
                  </div>
                  <div className="metric-note">Gross observed: {depositAmount(activeSummary.grossRaw, activeSummary.decimals, activeSummary.asset)}</div>
                </div>

                <div className="capital-kpi">
                  <div className="metric-label">Outflows &amp; Net Movement</div>
                  <div className="mono capital-kpi-val" style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    Outflow: {activeSummary.outflowRaw === null ? 'Unknown' : depositAmount(activeSummary.outflowRaw, activeSummary.decimals, activeSummary.asset)}
                  </div>
                  <div className="metric-note">
                    Net: {activeSummary.netRaw === null ? 'Unknown' : depositAmount(activeSummary.netRaw, activeSummary.decimals, activeSummary.asset)}
                  </div>
                </div>

                {model.overlap ? ([['Ranked-trader overlap', model.overlap.rankedTraders],
                  ['Current-holder overlap', model.overlap.currentHolders]] as const).map(([label, sample]) => (
                  <div className="capital-kpi" key={label}>
                    <div className="metric-label">{label}</div>
                    <div className="mono tabular capital-kpi-val">{sample.matched === null ? 'Unknown' : `${sample.matched} of ${sample.verifiedSenderCount} verified senders`}</div>
                    <div className="metric-note">{sample.returnedWalletCount === null ? 'Address sample unavailable' : `${sample.returnedWalletCount} returned wallets in report-wide sample`}</div>
                    <div className="product-actions">{sample.evidenceIds.map(cite)}</div>
                  </div>
                )) : <div className="capital-kpi">
                  <div className="metric-label">Unique Senders / Transactions</div>
                  <div className="mono tabular capital-kpi-val">
                    {activeSummary.uniqueSenders} senders · {activeSummary.verifiedTransactions} txs
                  </div>
                  <div className="metric-note">{activeSummary.verifiedTransfers} parsed deposit instructions</div>
                </div>}

                {!model.overlap && <div className="capital-kpi">
                  <div className="metric-label">Ranked-Trader Overlap</div>
                  <div className="mono tabular capital-kpi-val">
                    {activeSummary.rankedComparisonAvailable
                      ? `${activeSummary.rankedOverlapSenders} of ${activeSummary.uniqueSenders} senders`
                      : 'Unknown'}
                  </div>
                  <div className="metric-note">Overlap in returned slice; does not prove profit funding.</div>
                </div>}
              </div>

              {/* Aggregate Supporting Evidence Bar */}
              <div className="capital-evidence-strip">
                <span className="metric-label" style={{ marginBottom: 0 }}>
                  Aggregate proof:
                </span>
                {activeSummary.evidenceIds.slice(0, 6).map(cite)}
                {activeSummary.evidenceIds.length > 6 && (
                  <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                    +{activeSummary.evidenceIds.length - 6} more in transfer ledger
                  </span>
                )}
              </div>

              {/* Directed Single-Asset Sankey-Style Flow Visualization (with optional Fullscreen modal) */}
              <div
                ref={sankeyDialogRef}
                className={isFullscreen ? 'sankey-container sankey-container-expanded' : 'sankey-container'}
                role={isFullscreen ? 'dialog' : undefined}
                aria-modal={isFullscreen || undefined}
                aria-label={isFullscreen ? `Fullscreen directed verified inflow for ${activeSummary.label}` : undefined}
                tabIndex={isFullscreen ? -1 : undefined}
              >
                <div className="sankey-header">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', fontWeight: 600 }}>
                    <GitFork size={14} color="var(--violet-highlight)" aria-hidden="true" />
                    Directed Verified Inflow — {activeSummary.label} ({activeSummary.totalInflowFormatted})
                  </span>
                  <div className="product-actions">
                    <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      Click any sender flow to isolate verified instructions · Width = exact asset share
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: '30px', padding: '0.2rem 0.58rem', fontSize: '0.73rem' }}
                      aria-pressed={isFullscreen}
                      data-initial-dialog-focus={isFullscreen ? true : undefined}
                      onClick={() => setIsFullscreen(v => !v)}
                    >
                      {isFullscreen ? <Minimize2 size={13} aria-hidden="true" /> : <Expand size={13} aria-hidden="true" />}
                      <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
                    </button>
                  </div>
                </div>

                <div className={isFullscreen ? 'sankey-scroll-stage sankey-scroll-stage-expanded' : 'sankey-scroll-stage'}>
                  <svg
                    className="sankey-svg"
                    viewBox={`0 0 920 ${sankey.totalHeight}`}
                    width="100%"
                    height={isFullscreen ? Math.max(440, sankey.totalHeight) : Math.min(480, sankey.totalHeight)}
                    role="img"
                    aria-label={`Directed verified inflow diagram for ${activeSummary.label}: ${activeSummary.uniqueSenders} senders transferring ${activeSummary.totalInflowFormatted}`}
                  >
                    {/* Column Labels */}
                    <text x="16" y="15" fill="#b4b0ca" fontSize="10.5" fontWeight="600">
                      VERIFIED SENDERS ({activeSummary.uniqueSenders})
                    </text>
                    <text x="904" y="15" textAnchor="end" fill="#b4b0ca" fontSize="10.5" fontWeight="600">
                      RECIPIENT ({activeSummary.uniqueRecipients})
                    </text>

                    {/* Right Target Recipient Bar */}
                    <g>
                      <rect
                        x="690"
                        y={sankey.rightBarY}
                        width="16"
                        height={sankey.rightBarH}
                        rx="3"
                        fill="#8b5cf6"
                      />
                      <text
                        x="716"
                        y={sankey.rightBarY + sankey.rightBarH / 2 - 10}
                        fill="#ede9fe"
                        fontSize="11.5"
                        fontFamily="var(--font-mono)"
                        fontWeight="600"
                      >
                        {primaryRecipient ? truncateAddress(primaryRecipient, 6, 5) : 'Recipient'}
                      </text>
                      <text
                        x="716"
                        y={sankey.rightBarY + sankey.rightBarH / 2 + 8}
                        fill="#c4b5fd"
                        fontSize="11"
                        fontFamily="var(--font-mono)"
                        fontWeight="600"
                      >
                        {activeSummary.totalInflowFormatted}
                      </text>
                      <text
                        x="716"
                        y={sankey.rightBarY + sankey.rightBarH / 2 + 23}
                        fill="#a19cc0"
                        fontSize="9.5"
                      >
                        Provider-attributed recipient
                      </text>
                    </g>

                    {/* Flow Ribbons & Sender Bars */}
                    {(() => {
                      let rightOffset = sankey.rightBarY;
                      const totalSlotH = sankey.senderSlots.reduce((s, slot) => s + slot.h, 0) || 1;
                      return sankey.senderSlots.map(slot => {
                        const targetSliceH = (slot.h / totalSlotH) * sankey.rightBarH;
                        const y1Top = slot.y;
                        const y1Bot = slot.y + slot.h;
                        const y2Top = rightOffset;
                        const y2Bot = rightOffset + targetSliceH;
                        rightOffset += targetSliceH;

                        const x1 = 212;
                        const x2 = 690;
                        const midX = (x1 + x2) / 2;
                        const path = [
                          `M ${x1} ${y1Top}`,
                          `C ${midX} ${y1Top}, ${midX} ${y2Top}, ${x2} ${y2Top}`,
                          `L ${x2} ${y2Bot}`,
                          `C ${midX} ${y2Bot}, ${midX} ${y1Bot}, ${x1} ${y1Bot}`,
                          'Z',
                        ].join(' ');

                        const isSelected = selectedSender !== null && slot.address === selectedSender;
                        const isHovered = hoveredSender === slot.id;
                        const isDimmed = selectedSender !== null && slot.address !== selectedSender;
                        const barColor = slot.rankedTrader ? '#a78bfa' : '#22d3ee';
                        const amountText = `${slot.formattedAmount}${slot.sharePercent ? ` (${slot.sharePercent}%)` : ''}${slot.rankedTrader ? ' · Ranked' : ''}`;
                        const pillW = Math.min(265, Math.max(110, amountText.length * 6.5 + 16));

                        return (
                          <g
                            key={slot.id}
                            style={{ cursor: slot.address ? 'pointer' : 'default' }}
                            role={slot.address ? 'button' : undefined}
                            tabIndex={slot.address ? 0 : undefined}
                            aria-pressed={slot.address ? isSelected : undefined}
                            aria-label={`${slot.label}: ${slot.formattedAmount} (${slot.sharePercent ?? '—'}%, ${slot.transferCount} transfers)`}
                            onMouseEnter={() => setHoveredSender(slot.id)}
                            onMouseLeave={() => setHoveredSender(prev => (prev === slot.id ? null : prev))}
                            onClick={() => {
                              if (!slot.address) return;
                              setSelectedSender(prev => (prev === slot.address ? null : slot.address));
                            }}
                            onKeyDown={e => {
                              if (slot.address && (e.key === 'Enter' || e.key === ' ')) {
                                e.preventDefault();
                                setSelectedSender(prev => (prev === slot.address ? null : slot.address));
                              }
                            }}
                          >
                            <path
                              d={path}
                              fill={barColor}
                              opacity={isDimmed ? 0.2 : isSelected || isHovered ? 0.66 : 0.36}
                              stroke={isSelected || isHovered ? barColor : 'rgba(237, 233, 254, 0.14)'}
                              strokeWidth={isSelected || isHovered ? '1.6' : '0.7'}
                            />
                            <rect
                              x="196"
                              y={slot.y}
                              width="16"
                              height={slot.h}
                              rx="2.5"
                              fill={barColor}
                              opacity={isDimmed ? 0.45 : 1}
                            />
                            <text
                              x="186"
                              y={slot.y + slot.h / 2 + 4}
                              textAnchor="end"
                              fill={isDimmed ? '#a5a0c4' : '#f5f3ff'}
                              fontSize="11"
                              fontFamily="var(--font-mono)"
                              fontWeight={isSelected ? '700' : '600'}
                            >
                              {slot.label}
                            </text>
                            {/* High-contrast readable amount badge cleanly anchored on flow start */}
                            <rect
                              x="220"
                              y={slot.y + slot.h / 2 - 9.5}
                              width={pillW}
                              height="19"
                              rx="4"
                              fill="rgba(9, 6, 17, 0.86)"
                              stroke={isSelected ? barColor : 'rgba(167, 139, 250, 0.26)'}
                              strokeWidth={isSelected ? '1.2' : '0.8'}
                              opacity={isDimmed ? 0.72 : 1}
                            />
                            <text
                              x="228"
                              y={slot.y + slot.h / 2 + 3.5}
                              fill={isDimmed ? '#b4b0ca' : '#ede9fe'}
                              fontSize="10.2"
                              fontFamily="var(--font-mono)"
                              fontWeight={isSelected ? '600' : '500'}
                            >
                              {amountText}
                            </text>
                          </g>
                        );
                      });
                    })()}
                  </svg>
                </div>

                {selectedSender && (
                  <div className="sankey-filter-pill">
                    <span>
                      Selected flow: <code className="mono">{truncateAddress(selectedSender, 8, 6)}</code>
                      {selectedSenderRow && (
                        <>
                          {' '}· <strong className="mono">{selectedSenderRow.formattedAmount}</strong>
                          {selectedSenderRow.sharePercent ? ` (${selectedSenderRow.sharePercent}%)` : ''} ·{' '}
                          {filteredTransfers.length} matching instruction{filteredTransfers.length === 1 ? '' : 's'}
                        </>
                      )}
                    </span>
                    <div className="product-actions">
                      {!isFullscreen && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => transfersSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
                        >
                          <ArrowDown size={12} aria-hidden="true" />
                          Jump to Instructions
                        </button>
                      )}
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => openWallet(selectedSender)}>
                        View in Network Graph
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setSelectedSender(null)}>
                        <X size={12} aria-hidden="true" />
                        Clear Sender Filter
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: Filter Controls + Wallet Contributions Table */}
            <div className="capital-filter-strip" aria-label="Capital flow filters">
              <div className="graph-search-wrap" style={{ maxWidth: '320px' }}>
                <Search size={13} className="graph-search-icon" aria-hidden="true" />
                <input
                  type="search"
                  className="graph-search-input"
                  placeholder="Filter sender, recipient, or signature…"
                  aria-label="Filter verified transfers by wallet or signature"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>
              <label className="product-check" style={{ padding: 0, alignSelf: 'center' }}>
                <input type="checkbox" checked={rankedOnly} onChange={e => setRankedOnly(e.target.checked)} />
                <span>Ranked-trader overlap only</span>
              </label>
              <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
                {filteredTransfers.length} of {activeSummary.verifiedTransfers} instructions shown
              </span>
            </div>

            {/* Wallet Contributions Table */}
            <details className="tech-details" open>
              <summary style={{ padding: '0.72rem 1rem', fontSize: '0.84rem' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Filter size={14} color="var(--violet-highlight)" aria-hidden="true" />
                  Wallet Contributions — {activeSummary.label} ({filteredSenders.length})
                </span>
              </summary>
              <div className="tech-details-body" style={{ padding: '0.75rem 1rem' }}>
                <div className="table-wrap" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Verified Sender</th>
                        <th>Verified Amount</th>
                        <th>Asset Share</th>
                        <th>Txs / Insts</th>
                        <th>Ranked Slice</th>
                        <th>Actions &amp; Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSenders.map(row => (
                        <tr key={row.sender} style={selectedSender === row.sender ? { background: 'rgba(139, 92, 246, 0.14)' } : undefined}>
                          <td>
                            <CopyableIdentifier value={row.sender} kind="address" />
                          </td>
                          <td className="mono tabular" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                            {row.formattedAmount}
                          </td>
                          <td className="mono tabular">{row.sharePercent ? `${row.sharePercent}%` : '—'}</td>
                          <td className="mono tabular">
                            {row.transactionCount} tx · {row.transferCount} inst
                          </td>
                          <td>
                            {row.rankedTrader === true ? (
                              <span className="badge badge-verif-cross">In Ranked Slice</span>
                            ) : row.rankedTrader === false ? (
                              <span className="badge badge-neutral">Not in Slice</span>
                            ) : (
                              <span className="badge badge-unknown">Unknown</span>
                            )}
                          </td>
                          <td>
                            <div className="product-actions">
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ minHeight: '28px', padding: '0.15rem 0.5rem', fontSize: '0.72rem' }}
                                onClick={() => setSelectedSender(prev => (prev === row.sender ? null : row.sender))}
                              >
                                {selectedSender === row.sender ? 'Show All' : 'Isolate'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                style={{ minHeight: '28px', padding: '0.15rem 0.5rem', fontSize: '0.72rem' }}
                                onClick={() => openWallet(row.sender)}
                              >
                                Graph
                              </button>
                              {row.evidenceIds.slice(0, 2).map(cite)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>

            {/* Step 4: Supporting Transactions & Instruction Details (Money Movement vs Signer Participation) */}
            <div
              ref={transfersSectionRef}
              className={`product-stack ${selectedSender ? 'capital-linked-ledger' : ''}`}
            >
              <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                <h3 className="panel-title" style={{ fontSize: '0.88rem' }}>
                  Supporting Finalized Transfers &amp; Instructions ({filteredTransfers.length})
                </h3>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Transfer sender (money movement) is shown separately from transaction signers and fee payer
                </span>
              </div>

              {selectedSender && (
                <div className="capital-selection-connector" role="status">
                  <span>
                    Showing <strong>{filteredTransfers.length}</strong> of {activeSummary.verifiedTransfers} verified{' '}
                    {activeSummary.label} instructions linked to selected flow{' '}
                    <code className="mono">{truncateAddress(selectedSender, 6, 5)}</code>
                  </span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelectedSender(null)}>
                    Show all senders
                  </button>
                </div>
              )}

              {filteredTransfers.length === 0 ? (
                <p className="product-note">No verified deposit instructions match the active filter.</p>
              ) : (
                <>
                  <div className="table-wrap" style={{ maxHeight: '340px', overflowY: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Timestamp (UTC) &amp; Slot</th>
                          <th>Signature / Inst</th>
                          <th>Money Movement (Sender → Recipient)</th>
                          <th>Verified Amount</th>
                          <th>Signers</th>
                          <th>Evidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTransfers.map(row => {
                          const isFocused = focusedTransfer?.id === row.id;
                          return (
                            <tr
                              key={row.id}
                              style={isFocused ? { background: 'rgba(139, 92, 246, 0.12)' } : undefined}
                            >
                              <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                                <div style={{ color: 'var(--text-primary)' }}>{formatUtcTimestamp(row.at)}</div>
                                <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>Slot {row.slot}</div>
                              </td>
                              <td>
                                <CopyableIdentifier value={row.signature} kind="tx" />
                                <div style={{ marginTop: '0.2rem' }}>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-ghost"
                                    style={{ minHeight: '24px', padding: '0.1rem 0.4rem', fontSize: '0.7rem' }}
                                    aria-pressed={isFocused}
                                    onClick={() => setSelectedTransferId(row.id)}
                                  >
                                    Instruction #{row.instruction}
                                  </button>
                                </div>
                              </td>
                              <td>
                                <div className="product-flow-path">
                                  <button
                                    type="button"
                                    className="evidence-chip mono"
                                    title={row.sender}
                                    onClick={() => openWallet(row.sender)}
                                  >
                                    {truncateAddress(row.sender, 5, 4)}
                                  </button>
                                  <span aria-hidden="true">→</span>
                                  <button
                                    type="button"
                                    className="evidence-chip mono"
                                    title={row.recipient}
                                    onClick={() => openWallet(row.recipient)}
                                  >
                                    {truncateAddress(row.recipient, 5, 4)}
                                  </button>
                                </div>
                              </td>
                              <td className="mono tabular" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                                {depositAmount(row.rawAmount, row.decimals, row.asset)}
                                <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                                  {row.asset === systemProgram ? 'Native SOL' : `SPL ${truncateAddress(row.asset, 4, 4)}`}
                                </div>
                              </td>
                              <td className="mono" style={{ fontSize: '0.74rem' }}>
                                <div>{row.signers.length} verified signers</div>
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>
                                  Fee payer: {truncateAddress(row.feePayer, 4, 4)}
                                </div>
                              </td>
                              <td>
                                <div className="product-actions">{row.evidenceIds.map(cite)}</div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Focused Transaction Signer Inspection Strip */}
                  {focusedTransfer && (
                    <div className="product-inset product-stack">
                      <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                        <strong style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                          Focused Transfer · Instruction #{focusedTransfer.instruction} · Slot {focusedTransfer.slot}
                        </strong>
                        <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {formatUtcTimestamp(focusedTransfer.at)}
                        </span>
                      </div>
                      <CopyableIdentifier value={focusedTransfer.signature} kind="tx" truncate={false} label="Signature" />
                      <CopyableIdentifier value={focusedTransfer.feePayer} kind="address" label="Fee Payer" />
                      <div className="product-actions">
                        <CopyableIdentifier value={focusedTransfer.sender} kind="address" label="Sender Wallet" />
                        <CopyableIdentifier value={focusedTransfer.recipient} kind="address" label="Recipient Wallet" />
                        {focusedTransfer.sourceAccount && <CopyableIdentifier value={focusedTransfer.sourceAccount} kind="address" label="Source Account" />}
                        {focusedTransfer.destinationAccount && <CopyableIdentifier value={focusedTransfer.destinationAccount} kind="address" label="Destination Account" />}
                      </div>
                      <div>
                        <div className="metric-label">
                          Verified Transaction Signers ({focusedTransfer.signers.length}) — Signer participation does not prove ownership or shared custody
                        </div>
                        <div className="product-actions" style={{ marginTop: '0.3rem' }}>
                          {focusedTransfer.signers.map(signer => (
                            <CopyableIdentifier key={signer} value={signer} kind="address" />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
