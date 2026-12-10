'use client';

import Decimal from 'decimal.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Clock,
  Expand,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { EvidenceItem, Report } from '../shared/contract.ts';
import { dataAttribution } from '../shared/contract.ts';
import type { IncidentReference } from '../shared/forensics.ts';
import type { Candle, Lifecycle, LifecycleMarker } from '../shared/lifecycle.ts';
import {
  displayedIncidentMetrics,
  DEFAULT_LIFECYCLE_QUERY,
  expiredLifecycleResult,
  isValidPriceCandle,
  LIFECYCLE_LIMIT_OPTIONS,
  LIFECYCLE_PRESETS,
  LIFECYCLE_REFERENCE_TTL_MS,
  lifecycleCacheKey,
  type createLifecycleStore,
  type LifecycleFetchResult,
  type LifecycleQueryOptions,
} from '../lib/lifecycle-client.ts';
import { buildSyntheticLifecycle } from '../lib/synthetic-lifecycle.ts';
import {
  evidenceCitationLabel,
  formatExactDecimal,
  formatUtcShort,
  formatUtcTimestamp,
  timelineLabel,
  truncateAddress,
} from '../lib/format.ts';
import { CopyableIdentifier, VerificationBadge } from './ForensicBadges.tsx';
import { IncidentButton } from './IncidentButton.tsx';
import { useDialogInteraction } from './useDialogInteraction.ts';

type SlotBucket =
  | { kind: 'candle'; startMs: number; startIso: string; candle: Candle }
  | { kind: 'missing'; startMs: number; startIso: string };

const MARKER_LEGEND_ITEMS: readonly { kind: LifecycleMarker['kind']; glyph: string; label: string }[] = [
  { kind: 'indexed_pool_created', glyph: 'P', label: 'Pool Created' },
  { kind: 'first_observed_buy', glyph: 'B', label: 'First Buy' },
  { kind: 'first_observed_sell', glyph: 'S', label: 'First Sell' },
  { kind: 'verified_creator_deposit', glyph: 'D', label: 'Verified Deposit' },
  { kind: 'observed_liquidity_removal', glyph: 'L', label: 'Liquidity Removal' },
  { kind: 'observed_price_drawdown', glyph: '↓', label: 'Price Drawdown' },
];

function markerGlyph(kind: LifecycleMarker['kind']): string {
  return MARKER_LEGEND_ITEMS.find(item => item.kind === kind)?.glyph ?? '•';
}

function markerColor(kind: LifecycleMarker['kind']): string {
  switch (kind) {
    case 'indexed_pool_created':
      return '#a78bfa';
    case 'first_observed_buy':
      return '#34d399';
    case 'first_observed_sell':
      return '#22d3ee';
    case 'verified_creator_deposit':
      return '#8b5cf6';
    case 'observed_liquidity_removal':
      return '#f43f5e';
    case 'observed_price_drawdown':
      return '#f59e0b';
  }
}

function formatPriceWithDenom(value: string | null, lifecycle: Lifecycle, maxDecimals = 24): string {
  if (value === null) return 'Unknown';
  const denom = lifecycle.price?.denomination;
  const formatted = formatExactDecimal(value, maxDecimals);
  if (!denom || denom.kind === 'usd') return `$${formatted}`;
  const sym = denom.symbol ?? (denom.address ? truncateAddress(denom.address, 4, 4) : 'QUOTE');
  return `${formatted} ${sym}`;
}

function buildTimelineSlots(lifecycle: Lifecycle): SlotBucket[] {
  const intervalMs = (lifecycle.interval?.seconds ?? 3600) * 1000;
  const byStart = new Map<number, Candle>();
  for (const candle of lifecycle.candles) {
    const ms = Date.parse(candle.start);
    if (Number.isFinite(ms)) byStart.set(ms, candle);
  }

  // Determine slot bounds from returned candles + missing ranges so explicit gaps render in place
  const points: number[] = [...byStart.keys()];
  for (const gap of lifecycle.coverage?.missingRanges ?? []) {
    const fromMs = Date.parse(gap.from);
    const toMs = Date.parse(gap.to) - intervalMs;
    if (Number.isFinite(fromMs)) points.push(fromMs);
    if (Number.isFinite(toMs) && toMs >= fromMs) points.push(toMs);
  }
  if (points.length === 0) return [];

  const minMs = Math.min(...points);
  const maxMs = Math.max(...points);
  const totalSpanBuckets = Math.floor((maxMs - minMs) / intervalMs) + 1;

  // Guard against overly huge synthetic spans; backend caps limit at 500
  if (totalSpanBuckets > 600 || totalSpanBuckets <= 0) {
    return lifecycle.candles
      .map(candle => ({
        kind: 'candle' as const,
        startMs: Date.parse(candle.start),
        startIso: candle.start,
        candle,
      }))
      .sort((a, b) => a.startMs - b.startMs);
  }

  const slots: SlotBucket[] = [];
  for (let ms = minMs; ms <= maxMs; ms += intervalMs) {
    const existing = byStart.get(ms);
    if (existing) {
      slots.push({ kind: 'candle', startMs: ms, startIso: existing.start, candle: existing });
    } else {
      slots.push({ kind: 'missing', startMs: ms, startIso: new Date(ms).toISOString() });
    }
  }
  return slots;
}

export function LifecycleChartPanel({
  report,
  isSynthetic,
  store,
  evidenceById,
  onSelectEvidence,
  onOpenIncident,
  onRestartInvestigation,
  onLifecycleChange,
}: {
  report: Report;
  isSynthetic: boolean;
  store: ReturnType<typeof createLifecycleStore>;
  evidenceById: Map<string, EvidenceItem>;
  onSelectEvidence: (id: string) => void;
  onOpenIncident: (reference: IncidentReference) => void;
  onRestartInvestigation?: () => void;
  onLifecycleChange?: (lifecycle: Lifecycle | null) => void;
}) {
  const [options, setOptions] = useState<LifecycleQueryOptions>(DEFAULT_LIFECYCLE_QUERY);
  const queryKey = lifecycleCacheKey(report.mint, report.id, options);
  const [loaded, setLoaded] = useState<{ key: string; result: LifecycleFetchResult } | null>(null);
  const current = loaded?.key === queryKey ? loaded.result : null;
  const lifecycle = current?.lifecycle ?? null;
  const clientError = current?.error ?? null;
  const loading = current === null;
  const [retryToken, setRetryToken] = useState(0);
  const [remainingRefSec, setRemainingRefSec] = useState<number | null>(null);

  // Viewport zoom & pan over slot indices [viewStart, viewEnd)
  const [viewRange, setViewRange] = useState<{ start: number; end: number } | null>(null);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number | null>(null);
  const [selectedMarkers, setSelectedMarkers] = useState<LifecycleMarker[]>([]);
  const [hoveredMarkers, setHoveredMarkers] = useState<LifecycleMarker[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);

  const panelRef = useRef<HTMLElement>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState(860);
  const dragAnchorRef = useRef<{ x: number; start: number; end: number } | null>(null);

  useDialogInteraction(isExpanded, panelRef, () => setIsExpanded(false));

  // Notify parent when authorized lifecycle series is available or cleared (e.g. expiry)
  useEffect(() => {
    if (!onLifecycleChange) return;
    if (lifecycle && (lifecycle.state === 'completed' || lifecycle.state === 'partial')) {
      onLifecycleChange(lifecycle);
    } else if (lifecycle && (lifecycle.state === 'unavailable' || lifecycle.state === 'restart_required')) {
      onLifecycleChange(null);
    }
  }, [lifecycle, onLifecycleChange]);

  // Keep displayed data and the countdown inside the same lifetime used by the cache.
  useEffect(() => {
    if (isSynthetic) {
      setRemainingRefSec(null);
      return;
    }
    if (current?.lifecycle?.reason === 'grant_expired' || current?.lifecycle?.state === 'restart_required') {
      setRemainingRefSec(0);
      return;
    }
    const deadline = current?.validUntil ?? Date.parse(report.meta.generatedAt) + LIFECYCLE_REFERENCE_TTL_MS;
    if (!Number.isFinite(deadline)) return;
    const update = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemainingRefSec(left);
    };
    update();
    const timer = window.setInterval(update, 1000);
    const expiry = current?.scheduledExpiry;
    const cutoff = current?.validUntil !== undefined && expiry ? window.setTimeout(() => {
      setLoaded(previous => previous?.key === queryKey && previous.result === current
        ? { key: queryKey, result: expiredLifecycleResult(report.mint, report.id, expiry) } : previous);
      setRemainingRefSec(0);
    }, Math.max(0, deadline - Date.now())) : undefined;
    return () => { window.clearInterval(timer); window.clearTimeout(cutoff); };
  }, [isSynthetic, report.mint, report.id, report.meta.generatedAt, current, queryKey]);

  // Load lifecycle data (synthetic fixture OR real POST /api/lifecycle with report-scoped caching)
  useEffect(() => {
    setViewRange(null);
    setActiveSlotIdx(null);
    setSelectedMarkers([]);
    setHoveredMarkers([]);
    setLoaded(null);
    const deliver = (result: LifecycleFetchResult) => setLoaded({ key: queryKey, result });

    if (isSynthetic) {
      deliver({ lifecycle: buildSyntheticLifecycle(report, options), error: null });
      return;
    }

    // No verified pool: do not dispatch an unnecessary network call if report already has pool === null
    if (!report.pool || report.state === 'unavailable') {
      deliver({ error: null, lifecycle: {
        contractVersion: '1',
        reportId: report.id,
        mint: report.mint,
        state: 'unavailable',
        pool: null,
        pair: null,
        price: null,
        interval: null,
        window: null,
        candles: [],
        coverage: null,
        markers: [],
        limitations: ['No verified indexed pool is available in this investigation report, so no candle request was made.'],
        sources: [],
        attribution: report.attribution,
        meta: { generatedAt: report.meta.generatedAt, coingeckoRequests: 0 },
      } });
      return;
    }

    const controller = new AbortController();

    void store
      .load({
        mint: report.mint,
        reportId: report.id,
        options,
        signal: controller.signal,
      })
      .then(result => {
        if (controller.signal.aborted) return;
        deliver(result);
      });

    return () => {
      controller.abort();
    };
  }, [isSynthetic, options, queryKey, report, retryToken, store]);

  // Measure chart width responsively
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const measure = () => {
      const width = Math.max(300, Math.round(el.getBoundingClientRect().width));
      setChartWidth(prev => (prev === width ? prev : width));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [lifecycle, isExpanded]);

  const slots = useMemo(() => (lifecycle ? buildTimelineSlots(lifecycle) : []), [lifecycle]);
  const metrics = useMemo(() => lifecycle ? displayedIncidentMetrics(lifecycle, isSynthetic) : null, [lifecycle, isSynthetic]);

  const effectiveRange = useMemo(() => {
    if (slots.length === 0) return { start: 0, end: 0 };
    if (!viewRange) return { start: 0, end: slots.length };
    const start = Math.max(0, Math.min(slots.length - 1, viewRange.start));
    const end = Math.max(start + 1, Math.min(slots.length, viewRange.end));
    return { start, end };
  }, [slots.length, viewRange]);

  const visibleSlots = useMemo(
    () => slots.slice(effectiveRange.start, effectiveRange.end),
    [slots, effectiveRange],
  );

  // Group in-candle markers by candleStart ISO timestamp
  const markersByCandleStart = useMemo(() => {
    const map = new Map<string, LifecycleMarker[]>();
    for (const marker of lifecycle?.markers ?? []) {
      if (marker.placement === 'in_candle' && marker.candleStart) {
        const list = map.get(marker.candleStart);
        if (list) list.push(marker);
        else map.set(marker.candleStart, [marker]);
      }
    }
    return map;
  }, [lifecycle]);

  const unplacedMarkers = useMemo(
    () => (lifecycle?.markers ?? []).filter(m => m.placement !== 'in_candle'),
    [lifecycle],
  );

  // Compute exact decimal Y-domain over visible valid candles
  const yMetrics = useMemo(() => {
    const valid = visibleSlots
      .filter((s): s is Extract<SlotBucket, { kind: 'candle' }> => s.kind === 'candle' && isValidPriceCandle(s.candle))
      .map(s => s.candle);
    if (valid.length === 0) return null;

    let minDec = new Decimal(valid[0].low!);
    let maxDec = new Decimal(valid[0].high!);
    let maxVol = new Decimal(0);

    for (const c of valid) {
      const lo = new Decimal(c.low!);
      const hi = new Decimal(c.high!);
      if (lo.lt(minDec)) minDec = lo;
      if (hi.gt(maxDec)) maxDec = hi;
      if (c.volume !== null) {
        const v = new Decimal(c.volume);
        if (v.gt(maxVol)) maxVol = v;
      }
    }

    const span = maxDec.minus(minDec);
    const pad = span.gt(0) ? span.mul(0.08) : maxDec.gt(0) ? maxDec.mul(0.05) : new Decimal(1);
    const domainMin = Decimal.max(0, minDec.minus(pad));
    const domainMax = maxDec.plus(pad);
    const domainSpan = domainMax.minus(domainMin);

    return {
      domainMin,
      domainMax,
      domainSpan: domainSpan.gt(0) ? domainSpan : new Decimal(1),
      maxVol,
    };
  }, [visibleSlots]);

  const hasVolume = Boolean(yMetrics && yMetrics.maxVol.gt(0));

  // Chart layout geometry
  const padLeft = 10;
  const padRight = 84;
  const padTop = 34;
  const priceHeight = isExpanded ? 360 : 255;
  const volGap = hasVolume ? 14 : 0;
  const volHeight = hasVolume ? 60 : 0;
  const axisBottom = 26;
  const svgHeight = padTop + priceHeight + volGap + volHeight + axisBottom;
  const plotW = Math.max(200, chartWidth - padLeft - padRight);
  const slotW = visibleSlots.length > 0 ? plotW / visibleSlots.length : plotW;
  // Allow room for the inward-aligned first and last UTC labels on narrow plots.
  const tickCount = Math.min(visibleSlots.length, 7, Math.max(2, Math.floor((plotW - 12) / 72)));
  const utcTickIndices = Array.from({ length: tickCount }, (_, tick) =>
    Math.round((tick * (visibleSlots.length - 1)) / Math.max(1, tickCount - 1)),
  );

  const priceToY = (raw: string): number => {
    if (!yMetrics) return padTop + priceHeight / 2;
    const ratio = new Decimal(raw).minus(yMetrics.domainMin).div(yMetrics.domainSpan).toNumber();
    return padTop + priceHeight - Math.max(0, Math.min(1, ratio)) * priceHeight;
  };

  const volToHeight = (raw: string): number => {
    if (!yMetrics || !yMetrics.maxVol.gt(0)) return 0;
    const ratio = new Decimal(raw).div(yMetrics.maxVol).toNumber();
    return Math.max(2, Math.min(volHeight, ratio * volHeight));
  };

  const zoomChart = (direction: 'in' | 'out') => {
    if (slots.length <= 4) return;
    const currentCount = effectiveRange.end - effectiveRange.start;
    const center = (effectiveRange.start + effectiveRange.end) / 2;
    const nextCount =
      direction === 'in'
        ? Math.max(8, Math.floor(currentCount * 0.65))
        : Math.min(slots.length, Math.ceil(currentCount * 1.45));
    let start = Math.round(center - nextCount / 2);
    let end = start + nextCount;
    if (start < 0) {
      start = 0;
      end = Math.min(slots.length, nextCount);
    }
    if (end > slots.length) {
      end = slots.length;
      start = Math.max(0, slots.length - nextCount);
    }
    setViewRange({ start, end });
  };

  const panChart = (deltaBuckets: number) => {
    if (slots.length === 0) return;
    const count = effectiveRange.end - effectiveRange.start;
    let start = effectiveRange.start + deltaBuckets;
    start = Math.max(0, Math.min(slots.length - count, start));
    setViewRange({ start, end: start + count });
  };

  const activeSlot =
    activeSlotIdx !== null && activeSlotIdx >= 0 && activeSlotIdx < visibleSlots.length
      ? visibleSlots[activeSlotIdx]
      : visibleSlots.findLast(s => s.kind === 'candle') ?? null;

  const presentMarkerKinds = useMemo(() => {
    const kinds = new Set((lifecycle?.markers ?? []).map(m => m.kind));
    return MARKER_LEGEND_ITEMS.filter(item => kinds.size === 0 || kinds.has(item.kind));
  }, [lifecycle]);

  const currentPresetId = `${options.timeframe}:${options.aggregate}`;
  const denomLabel =
    lifecycle?.price?.denomination.kind === 'quote_token'
      ? lifecycle.price.denomination.symbol ??
        (lifecycle.price.denomination.address ? truncateAddress(lifecycle.price.denomination.address, 4, 4) : 'Quote Token')
      : 'USD';

  const renderCite = (id: string) => (
    <button
      key={id}
      type="button"
      className="evidence-chip"
      title={`Evidence ID: ${id}`}
      onClick={() => onSelectEvidence(id)}
    >
      {evidenceCitationLabel(evidenceById.get(id), id)}
    </button>
  );

  // Y-axis tick values (5 evenly spaced decimal ticks)
  const yTicks = useMemo(() => {
    if (!yMetrics) return [];
    const count = 5;
    return Array.from({ length: count }, (_, idx) => {
      const frac = idx / (count - 1);
      const val = yMetrics.domainMin.plus(yMetrics.domainSpan.mul(1 - frac));
      return {
        y: padTop + frac * priceHeight,
        label: formatExactDecimal(val.toFixed(10), 6),
      };
    });
  }, [yMetrics]);

  return (
    <section
      ref={panelRef}
      className={isExpanded ? 'panel chart-panel-expanded' : 'panel'}
      aria-labelledby="lifecycle-chart-heading"
      role={isExpanded ? 'dialog' : undefined}
      aria-modal={isExpanded || undefined}
      tabIndex={isExpanded ? -1 : undefined}
    >
      <div className="panel-header">
        <div>
          <h2 id="lifecycle-chart-heading" className="panel-title" tabIndex={-1}>
            <CandlestickChart size={16} strokeWidth={1.85} aria-hidden="true" />
            <span>Lifecycle &amp; Market Incident Chart</span>
          </h2>
          <div className="panel-subtitle">
            {lifecycle?.pair
              ? `${lifecycle.pair.base.symbol ?? truncateAddress(report.mint, 4, 4)} / ${lifecycle.pair.quote?.symbol ?? 'QUOTE'} · ${lifecycle.pool?.dex ?? report.pool?.dex ?? 'Indexed Pool'} · Price in ${denomLabel} · UTC`
              : 'Pool OHLCV candlesticks with explicit gap coverage and evidence-linked incident markers (UTC)'}
          </div>
        </div>

        <div className="product-actions">
          <VerificationBadge verification={lifecycle?.state === 'unavailable' || lifecycle?.state === 'restart_required' ? 'coverage_gap' : 'provider_reported'} />
          {isSynthetic ? (
            <span className="badge badge-synthetic">Synthetic Chart Fixture</span>
          ) : remainingRefSec !== null ? (
            <span className={`badge mono tabular ${remainingRefSec < 60 ? 'badge-partial' : 'badge-neutral'}`} title="Process-local lifecycle reference TTL (5 min max)">
              <Clock size={11} aria-hidden="true" />
              {remainingRefSec > 0 ? `Ref ${Math.floor(remainingRefSec / 60)}m ${remainingRefSec % 60}s` : 'Ref expired'}
            </span>
          ) : null}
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
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: '32px', padding: '0.2rem 0.58rem', fontSize: '0.73rem' }}
            aria-pressed={isExpanded}
            data-initial-dialog-focus={isExpanded ? true : undefined}
            onClick={() => setIsExpanded(v => !v)}
            aria-label={isExpanded ? 'Exit fullscreen lifecycle chart' : 'Expand lifecycle chart fullscreen'}
          >
            {isExpanded ? <Minimize2 size={13} aria-hidden="true" /> : <Expand size={13} aria-hidden="true" />}
            <span>{isExpanded ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        </div>
      </div>

      <div className="panel-body product-stack">
        {/* Controls Bar */}
        <div className="chart-controls-bar" role="toolbar" aria-label="Lifecycle chart controls">
          <div className="chart-control-group" role="group" aria-label="Candle timeframe">
            {LIFECYCLE_PRESETS.map(preset => (
              <button
                key={preset.id}
                type="button"
                className={`btn btn-sm ${currentPresetId === preset.id ? 'btn-primary' : 'btn-ghost'}`}
                style={{ minHeight: '32px', padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                aria-pressed={currentPresetId === preset.id}
                disabled={loading}
                onClick={() =>
                  setOptions(prev => ({
                    ...prev,
                    timeframe: preset.timeframe,
                    aggregate: preset.aggregate,
                  }))
                }
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="chart-control-group">
            <div className="chart-segmented" role="group" aria-label="Price denomination">
              <button
                type="button"
                className={`btn btn-sm ${options.currency === 'usd' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ minHeight: '32px', padding: '0.2rem 0.6rem', fontSize: '0.75rem' }}
                aria-pressed={options.currency === 'usd'}
                disabled={loading}
                onClick={() => setOptions(prev => ({ ...prev, currency: 'usd' }))}
              >
                USD
              </button>
              <button
                type="button"
                className={`btn btn-sm ${options.currency === 'quote' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ minHeight: '32px', padding: '0.2rem 0.6rem', fontSize: '0.75rem' }}
                aria-pressed={options.currency === 'quote'}
                disabled={loading}
                onClick={() => setOptions(prev => ({ ...prev, currency: 'quote' }))}
              >
                Quote
              </button>
            </div>

            <label className="chart-limit-label">
              <span>Bars</span>
              <select
                aria-label="Candle limit"
                className="chart-limit-select"
                value={options.limit}
                disabled={loading}
                onChange={e => setOptions(prev => ({ ...prev, limit: Number(e.target.value) }))}
              >
                {LIFECYCLE_LIMIT_OPTIONS.map(lim => (
                  <option key={lim} value={lim}>
                    {lim}
                  </option>
                ))}
              </select>
            </label>

            <div className="chart-zoom-group" role="group" aria-label="Chart zoom and pan">
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: '32px', padding: '0.2rem 0.45rem' }}
                aria-label="Pan earlier"
                disabled={effectiveRange.start <= 0}
                onClick={() => panChart(-Math.max(2, Math.floor((effectiveRange.end - effectiveRange.start) * 0.25)))}
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: '32px', padding: '0.2rem 0.45rem' }}
                aria-label="Pan later"
                disabled={effectiveRange.end >= slots.length}
                onClick={() => panChart(Math.max(2, Math.floor((effectiveRange.end - effectiveRange.start) * 0.25)))}
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: '32px', padding: '0.2rem 0.45rem' }}
                aria-label="Zoom in chart"
                disabled={slots.length <= 8}
                onClick={() => zoomChart('in')}
              >
                <ZoomIn size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: '32px', padding: '0.2rem 0.45rem' }}
                aria-label="Zoom out chart"
                disabled={!viewRange}
                onClick={() => zoomChart('out')}
              >
                <ZoomOut size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ minHeight: '32px', padding: '0.2rem 0.5rem', fontSize: '0.73rem' }}
                disabled={!viewRange}
                onClick={() => setViewRange(null)}
              >
                <RotateCcw size={12} aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* Selected Pool Identity Bar */}
        {(lifecycle?.pool ?? report.pool) && (
          <div className="chart-pool-bar">
            <CopyableIdentifier value={(lifecycle?.pool ?? report.pool)!.address} kind="address" label="Selected Pool" />
            <span className="badge badge-neutral">DEX: {(lifecycle?.pool ?? report.pool)!.dex}</span>
            {lifecycle?.window && (
              <span className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                Window: {formatUtcTimestamp(lifecycle.window.from)} → {formatUtcTimestamp(lifecycle.window.to)}
              </span>
            )}
            <div className="product-actions">
              {(lifecycle?.pool?.evidenceIds ?? report.pool?.evidenceIds ?? []).map(renderCite)}
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="chart-state-box" role="status" aria-live="polite">
            <span className="pulse-dot" aria-hidden="true" />
            <span>
              Fetching bounded OHLCV series from <code className="mono">POST /api/lifecycle</code> using authorized
              report reference <code className="mono">{report.id}</code>…
            </span>
          </div>
        )}

        {/* Client Error State */}
        {!loading && clientError && (
          <div className="chart-state-box chart-state-error" role="alert">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <AlertTriangle size={15} aria-hidden="true" />
                {clientError.code ? `Lifecycle Request Notice (${clientError.code})` : 'Lifecycle Request Failed'}
              </strong>
              <span>
                {clientError.message}
                {clientError.retryAfterSeconds !== undefined ? ` Retry after ${clientError.retryAfterSeconds}s.` : ''}
              </span>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setRetryToken(n => n + 1)}>
              <RefreshCw size={13} aria-hidden="true" />
              Retry Chart
            </button>
          </div>
        )}

        {/* Restart Required / Expired Report Reference State */}
        {!loading && lifecycle?.state === 'restart_required' && (
          <div className="chart-state-box chart-state-warning" role="alert">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <Clock size={15} aria-hidden="true" />
                Investigation Reference Expired or Unavailable
              </strong>
              <span>
                {lifecycle.limitations[0] ??
                  'The 5-minute process-local lifecycle reference has expired or is unavailable to this client. FOXY never re-runs an investigation automatically.'}
              </span>
            </div>
            {onRestartInvestigation && !isSynthetic && (
              <button type="button" className="btn btn-sm btn-primary" onClick={onRestartInvestigation}>
                <RefreshCw size={13} aria-hidden="true" />
                Re-run Investigation
              </button>
            )}
          </div>
        )}

        {/* Unavailable State (no pool / grant expired / provider error / cancelled) */}
        {!loading && lifecycle?.state === 'unavailable' && (
          <div className="chart-state-box chart-state-error" role="status">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <AlertTriangle size={15} aria-hidden="true" />
                {lifecycle.reason === 'grant_expired'
                  ? 'Provider Access Expired — Candles Withheld'
                  : lifecycle.reason === 'cancelled'
                    ? 'Lifecycle Request Cancelled'
                    : 'Lifecycle Series Unavailable'}
              </strong>
              {lifecycle.limitations.map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </div>
            {!isSynthetic && lifecycle.reason !== 'grant_expired' && report.pool && (
              <button type="button" className="btn btn-sm" onClick={() => setRetryToken(n => n + 1)}>
                <RefreshCw size={13} aria-hidden="true" />
                Retry
              </button>
            )}
          </div>
        )}

        {/* Active Completed or Partial Chart */}
        {!loading && lifecycle && (lifecycle.state === 'completed' || lifecycle.state === 'partial') && (
          <>
            {/* Partial Coverage Banner */}
            {lifecycle.state === 'partial' && lifecycle.coverage && (
              <div className="control-notice-bar control-notice-warning" role="note">
                <span>
                  <strong>Partial Series Coverage:</strong> Returned{' '}
                  <strong className="mono">{lifecycle.coverage.returnedCandles}</strong> of{' '}
                  <strong className="mono">{lifecycle.coverage.expectedIntervals}</strong> expected intervals (
                  <strong className="mono">{lifecycle.coverage.missingIntervals}</strong> missing,{' '}
                  <strong className="mono">{lifecycle.coverage.flaggedCandles}</strong> flagged). Missing intervals are
                  shaded explicitly and never interpolated — no trades cannot be distinguished from provider absence.
                </span>
              </div>
            )}

            {/* Event-Type & Missing-Interval Legend */}
            <div className="chart-event-legend" aria-label="Chart marker and missing interval legend">
              <div className="chart-legend-items">
                {presentMarkerKinds.map(item => (
                  <span key={item.kind} className="chart-legend-chip">
                    <span
                      className="chart-legend-pin mono"
                      style={{ background: markerColor(item.kind) }}
                      aria-hidden="true"
                    >
                      {item.glyph}
                    </span>
                    <span>{item.label}</span>
                  </span>
                ))}
                <span className="chart-legend-chip">
                  <span className="chart-legend-gap" aria-hidden="true" />
                  <span>Missing Interval (Not Interpolated)</span>
                </span>
              </div>
              <span className="chart-legend-caveat">Temporal association only · not price causation</span>
            </div>

            {/* Crosshair Full-Precision OHLCV Readout Strip */}
            <div className="chart-crosshair-bar mono tabular" aria-live="polite">
              {activeSlot?.kind === 'candle' ? (
                <>
                  <span style={{ color: 'var(--violet-bright)', fontWeight: 600 }}>
                    {formatUtcTimestamp(activeSlot.candle.start)}
                  </span>
                  <span title={activeSlot.candle.open ?? undefined}>
                    <em className="chart-kv-key">O</em> {formatPriceWithDenom(activeSlot.candle.open, lifecycle)}
                  </span>
                  <span title={activeSlot.candle.high ?? undefined}>
                    <em className="chart-kv-key">H</em> {formatPriceWithDenom(activeSlot.candle.high, lifecycle)}
                  </span>
                  <span title={activeSlot.candle.low ?? undefined}>
                    <em className="chart-kv-key">L</em> {formatPriceWithDenom(activeSlot.candle.low, lifecycle)}
                  </span>
                  <span title={activeSlot.candle.close ?? undefined}>
                    <em className="chart-kv-key">C</em> {formatPriceWithDenom(activeSlot.candle.close, lifecycle)}
                  </span>
                  <span title={activeSlot.candle.volume ?? undefined}>
                    <em className="chart-kv-key">Vol</em>{' '}
                    {activeSlot.candle.volume !== null ? formatExactDecimal(activeSlot.candle.volume, 6) : 'Unknown'}
                  </span>
                  {activeSlot.candle.flags.length > 0 && (
                    <span className="badge badge-partial">{activeSlot.candle.flags.join(', ')}</span>
                  )}
                </>
              ) : activeSlot?.kind === 'missing' ? (
                <>
                  <span style={{ color: 'var(--sem-warning-bright)', fontWeight: 600 }}>
                    {formatUtcTimestamp(activeSlot.startIso)}
                  </span>
                  <span>Missing interval — no candle returned (no trades or absent provider coverage)</span>
                </>
              ) : (
                <span>Hover or tap any candle to inspect exact full-precision UTC OHLCV values.</span>
              )}
            </div>

            {/* Accessible Hover / Focus Marker Tooltip */}
            {hoveredMarkers.length > 0 && (
              <div className="chart-marker-tooltip" role="status" aria-live="polite">
                <span className="badge badge-violet mono">
                  {hoveredMarkers.length === 1 ? 'Incident Marker' : `${hoveredMarkers.length} Events in Candle`}
                </span>
                <span>
                  {hoveredMarkers.map(m => `${timelineLabel(m.kind)} (${formatUtcShort(m.at)})`).join(' · ')}
                </span>
                <span style={{ color: 'var(--text-muted)', marginLeft: 'auto', fontSize: '0.73rem' }}>
                  Click or press Enter to inspect supporting evidence
                </span>
              </div>
            )}

            {/* Interactive SVG Candlestick & Volume Canvas */}
            <div ref={chartWrapRef} className="chart-canvas-stage">
              {visibleSlots.length === 0 || !yMetrics ? (
                <div className="chart-state-box">
                  No valid OHLC candles were returned inside the requested window.
                </div>
              ) : (
                <svg
                  className="lifecycle-svg"
                  viewBox={`0 0 ${chartWidth} ${svgHeight}`}
                  width="100%"
                  height={svgHeight}
                  role="img"
                  aria-label={`Interactive candlestick chart for ${report.symbol ?? report.mint} in ${denomLabel} showing ${lifecycle.candles.length} candles and ${lifecycle.coverage?.missingIntervals ?? 0} missing intervals`}
                  onPointerDown={e => {
                    if (e.button !== 0) return;
                    const target = e.target as Element;
                    if (target.closest('[data-marker]')) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    dragAnchorRef.current = { x: e.clientX, start: effectiveRange.start, end: effectiveRange.end };
                  }}
                  onPointerMove={e => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = e.clientX - rect.left - padLeft;
                    if (relX >= 0 && relX <= plotW && visibleSlots.length > 0) {
                      const idx = Math.max(0, Math.min(visibleSlots.length - 1, Math.floor(relX / slotW)));
                      setActiveSlotIdx(idx);
                    }
                    const drag = dragAnchorRef.current;
                    if (!drag || slotW <= 0) return;
                    const dxSlots = Math.round((drag.x - e.clientX) / Math.max(8, slotW));
                    if (dxSlots !== 0) {
                      const span = drag.end - drag.start;
                      const nextStart = Math.max(0, Math.min(slots.length - span, drag.start + dxSlots));
                      setViewRange({ start: nextStart, end: nextStart + span });
                    }
                  }}
                  onPointerUp={() => {
                    dragAnchorRef.current = null;
                  }}
                  onPointerLeave={() => {
                    dragAnchorRef.current = null;
                  }}
                  onWheel={e => {
                    if (!e.ctrlKey && !e.metaKey) return;
                    e.preventDefault();
                    zoomChart(e.deltaY < 0 ? 'in' : 'out');
                  }}
                >
                  <defs>
                    <pattern id="missingGapHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(245, 158, 11, 0.24)" strokeWidth="2" />
                    </pattern>
                  </defs>

                  {/* Horizontal Price Gridlines & Right Y-Axis */}
                  {yTicks.map((tick, i) => (
                    <g key={i}>
                      <line
                        x1={padLeft}
                        y1={tick.y}
                        x2={padLeft + plotW}
                        y2={tick.y}
                        stroke="rgba(167, 139, 250, 0.1)"
                        strokeDasharray="2 4"
                      />
                      <text
                        x={padLeft + plotW + 6}
                        y={tick.y + 3.5}
                        fill="#918cb2"
                        fontSize="10"
                        fontFamily="var(--font-mono)"
                      >
                        {tick.label}
                      </text>
                    </g>
                  ))}

                  {/* Volume Divider */}
                  {hasVolume && (
                    <>
                      <line
                        x1={padLeft}
                        y1={padTop + priceHeight + volGap / 2}
                        x2={padLeft + plotW}
                        y2={padTop + priceHeight + volGap / 2}
                        stroke="rgba(167, 139, 250, 0.18)"
                      />
                      <text
                        x={padLeft + plotW + 6}
                        y={padTop + priceHeight + volGap + 12}
                        fill="#918cb2"
                        fontSize="9"
                        fontFamily="var(--font-mono)"
                      >
                        VOL
                      </text>
                    </>
                  )}

                  {/* Missing Interval Bands & Candlesticks */}
                  {visibleSlots.map((slot, idx) => {
                    const xCenter = padLeft + (idx + 0.5) * slotW;
                    const xLeft = padLeft + idx * slotW;
                    const isFocused = activeSlotIdx === idx;

                    if (slot.kind === 'missing') {
                      return (
                        <g key={`gap-${slot.startMs}`}>
                          <rect
                            x={xLeft}
                            y={padTop}
                            width={Math.max(2, slotW)}
                            height={priceHeight + volGap + volHeight}
                            fill="url(#missingGapHatch)"
                            opacity={isFocused ? 0.95 : 0.65}
                          />
                          <line
                            x1={xLeft}
                            y1={padTop}
                            x2={xLeft}
                            y2={padTop + priceHeight}
                            stroke="rgba(245, 158, 11, 0.35)"
                            strokeDasharray="3 3"
                          />
                        </g>
                      );
                    }

                    const { candle } = slot;
                    const valid = isValidPriceCandle(candle);
                    const candleBodyW = Math.max(3, Math.min(18, slotW * 0.64));
                    const slotMarkers = markersByCandleStart.get(candle.start) ?? [];

                    let isUp = true;
                    let yHigh = padTop + priceHeight / 2;
                    let yLow = padTop + priceHeight / 2;
                    let yOpen = yHigh;
                    let yClose = yHigh;

                    if (valid) {
                      const dOpen = new Decimal(candle.open!);
                      const dClose = new Decimal(candle.close!);
                      isUp = dClose.gte(dOpen);
                      yHigh = priceToY(candle.high!);
                      yLow = priceToY(candle.low!);
                      yOpen = priceToY(candle.open!);
                      yClose = priceToY(candle.close!);
                    }

                    const bodyTop = Math.min(yOpen, yClose);
                    const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
                    const tone = !valid ? '#f59e0b' : isUp ? '#10b981' : '#f43f5e';
                    const volH = candle.volume !== null ? volToHeight(candle.volume) : 0;

                    return (
                      <g key={candle.start}>
                        {isFocused && (
                          <line
                            x1={xCenter}
                            y1={padTop}
                            x2={xCenter}
                            y2={padTop + priceHeight + volGap + volHeight}
                            stroke="rgba(167, 139, 250, 0.45)"
                            strokeDasharray="3 3"
                          />
                        )}

                        {valid ? (
                          <>
                            <line x1={xCenter} y1={yHigh} x2={xCenter} y2={yLow} stroke={tone} strokeWidth="1.4" />
                            <rect
                              x={xCenter - candleBodyW / 2}
                              y={bodyTop}
                              width={candleBodyW}
                              height={bodyH}
                              rx="1"
                              fill={candle.flags.length ? 'transparent' : tone}
                              stroke={tone}
                              strokeWidth="1.2"
                            />
                          </>
                        ) : (
                          <g>
                            <rect
                              x={xCenter - candleBodyW / 2}
                              y={padTop + priceHeight / 2 - 8}
                              width={candleBodyW}
                              height={16}
                              fill="rgba(245, 158, 11, 0.2)"
                              stroke="#f59e0b"
                              strokeDasharray="2 2"
                            />
                          </g>
                        )}

                        {/* Volume Bar */}
                        {hasVolume && volH > 0 && (
                          <rect
                            x={xCenter - candleBodyW / 2}
                            y={padTop + priceHeight + volGap + (volHeight - volH)}
                            width={candleBodyW}
                            height={volH}
                            fill={tone}
                            opacity={isFocused ? 0.85 : 0.42}
                          />
                        )}

                        {/* Evidence-Linked Event Markers (grouped if multiple fall in same candle) */}
                        {slotMarkers.length > 0 && (
                          <g
                            data-marker="true"
                            role="button"
                            tabIndex={0}
                            style={{ cursor: 'pointer' }}
                            aria-label={`${slotMarkers.map(m => timelineLabel(m.kind)).join(', ')} at ${formatUtcTimestamp(slotMarkers[0].at)}. Activate to inspect evidence.`}
                            onMouseEnter={() => setHoveredMarkers(slotMarkers)}
                            onMouseLeave={() => setHoveredMarkers(prev => (prev === slotMarkers ? [] : prev))}
                            onFocus={() => setHoveredMarkers(slotMarkers)}
                            onBlur={() => setHoveredMarkers(prev => (prev === slotMarkers ? [] : prev))}
                            onClick={() => {
                              setSelectedMarkers(slotMarkers);
                              if (slotMarkers.length === 1 && slotMarkers[0].evidenceIds[0]) {
                                onSelectEvidence(slotMarkers[0].evidenceIds[0]);
                              }
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedMarkers(slotMarkers);
                                if (slotMarkers.length === 1 && slotMarkers[0].evidenceIds[0]) {
                                  onSelectEvidence(slotMarkers[0].evidenceIds[0]);
                                }
                              }
                            }}
                          >
                            <title>
                              {`${slotMarkers.map(m => `${timelineLabel(m.kind)} (${formatUtcTimestamp(m.at)})`).join('\n')}\nTemporal association only — click to inspect evidence`}
                            </title>
                            <line
                              x1={xCenter}
                              y1={19}
                              x2={xCenter}
                              y2={valid ? yHigh - 4 : padTop + 14}
                              stroke={markerColor(slotMarkers[0].kind)}
                              strokeWidth="1.4"
                              strokeDasharray="2 2"
                              opacity="0.82"
                            />
                            {/* Outer discoverability halo */}
                            <circle
                              cx={xCenter}
                              cy={16}
                              r={slotMarkers.length > 1 ? 13 : 11.5}
                              fill={markerColor(slotMarkers[0].kind)}
                              opacity={hoveredMarkers === slotMarkers || selectedMarkers === slotMarkers ? 0.32 : 0.16}
                            />
                            <circle
                              cx={xCenter}
                              cy={16}
                              r={slotMarkers.length > 1 ? 9.5 : 8}
                              fill={markerColor(slotMarkers[0].kind)}
                              stroke="#090611"
                              strokeWidth="1.8"
                            />
                            <text
                              x={xCenter}
                              y={19.2}
                              textAnchor="middle"
                              fill="#090611"
                              fontSize={slotMarkers.length > 1 ? '9' : '8.5'}
                              fontWeight="800"
                              fontFamily="var(--font-mono)"
                            >
                              {slotMarkers.length > 1 ? slotMarkers.length : markerGlyph(slotMarkers[0].kind)}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* X-Axis UTC Labels */}
                  {utcTickIndices.map(idx => {
                    const slot = visibleSlots[idx];
                    const x = padLeft + (idx + 0.5) * slotW;
                    const label =
                      options.timeframe === 'day'
                        ? slot.startIso.slice(5, 10)
                        : `${slot.startIso.slice(5, 10)} ${formatUtcShort(slot.startIso).slice(0, 5)}`;
                    return (
                      <text
                        key={`xtick-${slot.startMs}`}
                        className="chart-utc-tick"
                        x={x}
                        y={svgHeight - 7}
                        textAnchor={idx === 0 ? 'start' : idx === visibleSlots.length - 1 ? 'end' : 'middle'}
                        fill="#918cb2"
                        fontSize="9.5"
                        fontFamily="var(--font-mono)"
                      >
                        {label}
                      </text>
                    );
                  })}
                </svg>
              )}
            </div>

            {/* Observed Extrema & Coverage Summary Strip (every aggregate linked to evidence) */}
            <div className="metric-grid" aria-label="Observed candle extrema and coverage">
              {metrics && (
                <>
                  <div className="metric-cell">
                    <div className="metric-label">Observed High (Returned Candles)</div>
                    <div className="mono tabular" style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--sem-verified-bright)' }}>
                      {metrics.high ? formatPriceWithDenom(metrics.high.price, lifecycle) : 'Unknown'}
                    </div>
                    {metrics.high && <div className="metric-note mono">{formatUtcTimestamp(metrics.high.at)}</div>}
                  </div>
                  <div className="metric-cell">
                    <div className="metric-label">Observed Low (Returned Candles)</div>
                    <div className="mono tabular" style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--sem-error-bright)' }}>
                      {metrics.low ? formatPriceWithDenom(metrics.low.price, lifecycle) : 'Unknown'}
                    </div>
                    {metrics.low && <div className="metric-note mono">{formatUtcTimestamp(metrics.low.at)}</div>}
                  </div>
                  {!isSynthetic && <div className="metric-cell">
                    <div className="metric-label">Observed Window Return</div>
                    <div className="mono tabular">{metrics.returnPercent === null ? 'Unknown' : `${metrics.returnPercent}%`}</div>
                    {metrics.start && metrics.end && <div className="metric-note">{formatUtcShort(metrics.start.at)} → {formatUtcShort(metrics.end.at)}</div>}
                    <div className="metric-note">{metrics.sample === 'partial' ? 'Partial candle sample' : 'Complete candle sample'}</div>
                  </div>}
                  <div className="metric-cell">
                    <div className="metric-label">Observed Peak-to-Trough Drawdown</div>
                    <div className="mono tabular" style={{ fontSize: '0.88rem', fontWeight: 600, color: metrics.drawdown ? 'var(--sem-warning-bright)' : 'var(--text-muted)' }}>
                      {metrics.drawdown ? `${metrics.drawdown.percent}%` : 'Unresolved'}
                    </div>
                    <div className="metric-note">
                      {metrics.drawdown
                        ? `${formatUtcShort(metrics.drawdown.peak.at)} → ${formatUtcShort(metrics.drawdown.trough.at)} (returned candles only)`
                        : 'The returned candles did not establish a later trough below an earlier high.'}
                    </div>
                  </div>
                </>
              )}
              {lifecycle.coverage && (
                <div className="metric-cell">
                  <div className="metric-label">Interval Coverage</div>
                  <div className="mono tabular" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                    {lifecycle.coverage.returnedCandles} / {lifecycle.coverage.expectedIntervals} candles
                  </div>
                  <div className="metric-note">
                    {lifecycle.coverage.missingIntervals} missing · {lifecycle.coverage.flaggedCandles} flagged
                    {lifecycle.coverage.limitReached ? ' · Limit reached' : ''}
                  </div>
                </div>
              )}
            </div>

            {/* Selected Marker Notice (supports single or co-located candle markers) */}
            {selectedMarkers.length > 0 && (
              <div className="product-inset product-stack" role="status">
                <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: '0.86rem', color: 'var(--violet-bright)' }}>
                    {selectedMarkers.length === 1
                      ? `${timelineLabel(selectedMarkers[0].kind)} · ${formatUtcTimestamp(selectedMarkers[0].at)}`
                      : `${selectedMarkers.length} Co-Located Incident Events · Candle ${formatUtcTimestamp(selectedMarkers[0].candleStart ?? selectedMarkers[0].at)}`}
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ minHeight: '26px', fontSize: '0.72rem' }}
                    onClick={() => setSelectedMarkers([])}
                  >
                    Dismiss
                  </button>
                </div>
                <p className="product-note">
                  Temporal coincidence only — a marker placed on a candle does not establish that the event moved the price.
                </p>
                <div className="product-stack">
                  {selectedMarkers.map((marker, idx) => (
                    <div key={`${marker.at}-${marker.kind}-${idx}`} className="product-actions">
                      <span
                        className="chart-legend-pin mono"
                        style={{ background: markerColor(marker.kind) }}
                        aria-hidden="true"
                      >
                        {markerGlyph(marker.kind)}
                      </span>
                      <strong style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                        {timelineLabel(marker.kind)}
                      </strong>
                      <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {formatUtcTimestamp(marker.at)}
                      </span>
                      <span className="badge badge-neutral">Placement: {marker.placement}</span>
                      {marker.evidenceIds.map(renderCite)}
                      {marker.reference && <IncidentButton reference={marker.reference} onOpen={onOpenIncident} />}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Evidence-Linked Event Markers Ledger */}
            {lifecycle.markers.length > 0 && (
              <div className="product-stack">
                <div className="product-actions" style={{ justifyContent: 'space-between' }}>
                  <h3 className="panel-title" style={{ fontSize: '0.86rem' }}>
                    Evidence-Linked Incident Markers ({lifecycle.markers.length})
                  </h3>
                  <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                    {unplacedMarkers.length > 0
                      ? `${lifecycle.markers.length - unplacedMarkers.length} in candle · ${unplacedMarkers.length} outside/gap`
                      : 'All markers matched to returned candles'}
                  </span>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Timestamp (UTC)</th>
                        <th>Incident Event</th>
                        <th>Chart Placement</th>
                        <th>Supporting Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lifecycle.markers.map((marker, idx) => (
                        <tr key={`${marker.at}-${marker.kind}-${idx}`}>
                          <td className="mono" style={{ whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>
                            {formatUtcTimestamp(marker.at)}
                          </td>
                          <td>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--text-primary)' }}>
                              <span
                                aria-hidden="true"
                                style={{
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '999px',
                                  background: markerColor(marker.kind),
                                  flexShrink: 0,
                                }}
                              />
                              {timelineLabel(marker.kind)}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                marker.placement === 'in_candle'
                                  ? 'badge-sufficient'
                                  : marker.placement === 'no_candle_returned'
                                    ? 'badge-partial'
                                    : 'badge-neutral'
                              }`}
                            >
                              {marker.placement === 'in_candle'
                                ? 'In Candle'
                                : marker.placement === 'no_candle_returned'
                                  ? 'No Candle Returned'
                                  : 'Outside Window'}
                            </span>
                          </td>
                          <td>
                            <div className="product-actions">{marker.evidenceIds.map(renderCite)}
                              {marker.reference && <IncidentButton reference={marker.reference} onOpen={onOpenIncident} />}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Explicit Missing Ranges Disclosure */}
            {lifecycle.coverage && lifecycle.coverage.missingRanges.length > 0 && (
              <details className="tech-details">
                <summary style={{ padding: '0.65rem 0.9rem', fontSize: '0.81rem' }}>
                  <span>
                    Missing Interval Ranges ({lifecycle.coverage.missingRanges.length} ranges ·{' '}
                    {lifecycle.coverage.missingIntervals} intervals)
                  </span>
                </summary>
                <div className="tech-details-body">
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>From (UTC)</th>
                          <th>To (UTC)</th>
                          <th>Missing Intervals</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lifecycle.coverage.missingRanges.map((gap, i) => (
                          <tr key={i}>
                            <td className="mono">{formatUtcTimestamp(gap.from)}</td>
                            <td className="mono">{formatUtcTimestamp(gap.to)}</td>
                            <td className="mono tabular">{gap.intervals}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>
            )}

            {/* Chart Limitations */}
            {lifecycle.limitations.length > 0 && (
              <ul className="chart-limitations-list">
                {lifecycle.limitations.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
