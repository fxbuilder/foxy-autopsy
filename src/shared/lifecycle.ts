import type { Source, TimelineRecord, Window } from './contract.ts';
import type { IncidentMetrics, IncidentReference } from './forensics.ts';

/** The selected investigation is identified by the report received from this process. */
export const lifecycleTimeframes = ['minute', 'hour', 'day'] as const;
export type LifecycleTimeframe = typeof lifecycleTimeframes[number];
export type LifecycleRequest = { mint: string; reportId?: string; timeframe?: LifecycleTimeframe; aggregate?: number; limit?: number; currency?: 'usd' | 'quote' };

export type CandleFlag = 'missing_value' | 'inconsistent_ohlc';
export type Candle = {
  /** Inclusive UTC start of the interval and its exclusive end. */
  start: string; end: string;
  /** Exact decimal strings in the declared price denomination. `null` means the provider did not supply a usable value. */
  open: string | null; high: string | null; low: string | null; close: string | null;
  /** Provider-reported volume. Its denomination is not independently verified. */
  volume: string | null;
  flags: CandleFlag[];
};

export type LifecycleMarker = {
  at: string; kind: TimelineRecord['kind'];
  /** Evidence IDs that exist in the investigation report. Markers never carry a causal claim. */
  evidenceIds: string[];
  reference?: IncidentReference;
  candleStart: string | null;
  placement: 'in_candle' | 'no_candle_returned' | 'outside_window';
};

export type MissingRange = { from: string; to: string; intervals: number };
export type Lifecycle = {
  contractVersion: '1';
  reportId: string | null;
  mint: string;
  state: 'completed' | 'partial' | 'unavailable' | 'restart_required';
  reason?: 'report_unavailable' | 'grant_expired' | 'cancelled';
  pool: { address: string; dex: string; evidenceIds: string[] } | null;
  pair: { base: { address: string; symbol: string | null }; quote: { address: string; symbol: string | null } | null } | null;
  price: { asset: string; denomination: { kind: 'usd' } | { kind: 'quote_token'; address: string | null; symbol: string | null } } | null;
  interval: { timeframe: LifecycleTimeframe; aggregate: number; seconds: number } | null;
  /** The explicit request window. Candles are only valid inside it. */
  window: Window | null;
  candles: Candle[];
  coverage: {
    expectedIntervals: number; returnedCandles: number; missingIntervals: number; missingRanges: MissingRange[];
    rowsOutsideWindow: number; flaggedCandles: number; limitReached: boolean;
  } | null;
  markers: LifecycleMarker[];
  incidentMetrics?: IncidentMetrics;
  limitations: string[];
  sources: Source[];
  attribution: { label: string; href: string };
  meta: { generatedAt: string; coingeckoRequests: number;
    reuse?: { remainingMs: number; scheduledExpiry: 'grant_expired' | 'report_unavailable' } };
};
