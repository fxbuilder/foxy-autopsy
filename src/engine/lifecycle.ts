import { maxCandles, ohlcvTimeframes } from '../providers/coingecko.ts';
import type { CoinGecko } from '../providers/coingecko.ts';
import type { Budget } from '../providers/transport.ts';
import { dataAttribution } from '../shared/contract.ts';
import type { Report, Source } from '../shared/contract.ts';
import { lifecycleTimeframes } from '../shared/lifecycle.ts';
import type { Candle, Lifecycle, LifecycleMarker, LifecycleRequest, LifecycleTimeframe, MissingRange } from '../shared/lifecycle.ts';
import { exact } from './evidence.ts';
import { incidentMetrics } from './incident-metrics.ts';

export type LifecycleOptions = { timeframe: LifecycleTimeframe; aggregate: number; limit: number; currency: 'usd' | 'quote' };
export const defaultLifecycleOptions: LifecycleOptions = { timeframe: 'hour', aggregate: 1, limit: 168, currency: 'usd' };
const maxListedRanges = 50;
const maxMarkers = 128;

export function parseLifecycleOptions(input: Omit<LifecycleRequest, 'mint' | 'reportId'>): LifecycleOptions | undefined {
  const options = { ...defaultLifecycleOptions, ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) } as LifecycleOptions;
  const rule = (ohlcvTimeframes as Record<string, { aggregates: readonly number[] }>)[options.timeframe];
  if (!lifecycleTimeframes.includes(options.timeframe) || !rule || !rule.aggregates.includes(options.aggregate) ||
    !Number.isSafeInteger(options.limit) || options.limit < 1 || options.limit > maxCandles || !['usd', 'quote'].includes(options.currency)) return undefined;
  return options;
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const decimal = /^\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/;
const value = (literal: string | undefined): string | null | undefined => {
  if (literal === undefined) return null;
  if (literal.length > 40 || !decimal.test(literal)) return undefined;
  return exact(literal).toFixed();
};

export type LifecycleContext = Pick<Report, 'id' | 'mint' | 'symbol'> & {
  pool: Lifecycle['pool']; poolCreatedAt: string | null; quoteMint: string | null; markers: Report['timeline'];
};

export function lifecycleContext(report: Report): LifecycleContext {
  const { id, mint, symbol, pool } = report;
  const poolEvidence = pool && report.state !== 'unavailable' ? report.evidence.find(item => pool.evidenceIds.includes(item.id) &&
    item.entity.mint === mint && item.entity.pool === pool.address && item.factStatus === 'FOUND') : undefined;
  const ids = new Set(report.evidence.map(item => item.id));
  const createdAt = poolEvidence?.fields.indexedPoolCreatedAt;
  const quoteMint = poolEvidence?.fields.indexedQuoteMint;
  return { id, mint, symbol, pool: pool && poolEvidence ? { address: pool.address, dex: pool.dex, evidenceIds: [...pool.evidenceIds] } : null,
    poolCreatedAt: typeof createdAt === 'string' ? createdAt : null, quoteMint: typeof quoteMint === 'string' ? quoteMint : null,
    markers: poolEvidence ? report.timeline.filter(record => record.evidenceIds.length && record.evidenceIds.every(evidenceId => ids.has(evidenceId)))
      .toSorted((a, b) => a.at.localeCompare(b.at)).slice(0, maxMarkers)
      .map(({ at, kind, evidenceIds, reference }) => ({ at, kind, evidenceIds: [...evidenceIds], ...(reference ? { reference: { ...reference } } : {}) })) : [] };
}

export async function buildLifecycle(deps: { cg: CoinGecko }, input: Report | LifecycleContext, options: LifecycleOptions, budget: Budget): Promise<Lifecycle> {
  const report = 'evidence' in input ? lifecycleContext(input) : input;
  const generatedAt = new Date(budget.now()).toISOString();
  const base = (state: Lifecycle['state'], limitations: string[], sources: Source[] = [], rest: Partial<Lifecycle> = {}): Lifecycle => ({
    contractVersion: '1', reportId: report.id, mint: report.mint, state, pool: null, pair: null, price: null, interval: null, window: null,
    candles: [], coverage: null, markers: [], limitations, sources, attribution: dataAttribution,
    meta: { generatedAt, coingeckoRequests: budget.count.coingecko }, ...rest });
  const pool = report.pool;
  if (!pool) {
    return base('unavailable', ['No verified indexed pool is available for this mint, so no candle request was made.']);
  }
  const step = ohlcvTimeframes[options.timeframe].seconds * options.aggregate;
  const beforeSeconds = Math.floor(budget.now() / 1000);
  const from = beforeSeconds - options.limit * step;
  const interval = { timeframe: options.timeframe, aggregate: options.aggregate, seconds: step };
  const window = { from: iso(from), to: iso(beforeSeconds) };
  const response = await deps.cg.ohlcv(pool.address, { ...options, currency: options.currency === 'usd' ? 'usd' : 'token', beforeSeconds }, budget);
  const common = { pool, interval, window };
  if (!response.value) {
    return base('unavailable', [`The provider candle request did not complete (${response.source.error?.code ?? 'unknown'}).`], [response.source], common);
  }
  const { rows, base: baseToken, quote } = response.value;
  if (baseToken && baseToken.address !== report.mint) {
    return base('unavailable', ['The provider reported a different base token for this pool, so the series was withheld.'], [response.source], common);
  }
  if (quote && report.quoteMint && quote.address !== report.quoteMint) {
    return base('unavailable', ['The provider reported a different quote token for this pool, so the series was withheld.'], [response.source], common);
  }
  const first = Math.ceil(from / step) * step;
  const last = Math.floor((beforeSeconds - 1) / step) * step;
  const createdAt = Date.parse(report.poolCreatedAt ?? '');
  const created = Number.isFinite(createdAt) ? Math.floor(createdAt / 1000 / step) * step : undefined;
  const expectedFirst = created === undefined ? first : Math.max(first, created);
  const candles = new Map<number, Candle>();
  let outside = 0;
  for (const [stamp, ...fields] of rows) {
    if (!/^\d{1,12}$/.test(stamp.literal)) return base('unavailable', ['A provider candle timestamp was malformed.'], [response.source], common);
    const start = Number(stamp.literal);
    if (start % step !== 0) return base('unavailable', ['Provider candle timestamps do not align to the requested interval.'], [response.source], common);
    if (candles.has(start)) return base('unavailable', ['The provider returned duplicate candle timestamps.'], [response.source], common);
    if (start < expectedFirst || start > last) { outside++; continue; }
    const decoded = fields.map(field => value(field?.literal));
    const flags: Candle['flags'] = [];
    let [open, high, low, close, volume] = decoded.map(item => item ?? null);
    if (decoded.some(item => item === null)) flags.push('missing_value');
    const invalid = decoded.some(item => item === undefined);
    if (invalid || (open !== null && high !== null && low !== null && close !== null &&
      (exact(high).lt(exact(open)) || exact(high).lt(exact(close)) || exact(high).lt(exact(low)) || exact(low).gt(exact(open)) || exact(low).gt(exact(close))))) {
      flags.push('inconsistent_ohlc');
      [open, high, low, close] = [null, null, null, null];
      if (invalid) volume = null;
    }
    candles.set(start, { start: iso(start), end: iso(start + step), open, high, low, close, volume, flags });
  }
  const ordered = [...candles.entries()].sort(([a], [b]) => a - b).map(([, candle]) => candle);
  const missing: MissingRange[] = [];
  let missingCount = 0;
  const expected = expectedFirst > last ? 0 : (last - expectedFirst) / step + 1;
  for (let at = expectedFirst, run: MissingRange | undefined; at <= last; at += step) {
    if (candles.has(at)) { run = undefined; continue; }
    missingCount++;
    if (run) { run.to = iso(at + step); run.intervals++; } else if (missing.length < maxListedRanges) {
      run = { from: iso(at), to: iso(at + step), intervals: 1 }; missing.push(run);
    }
  }
  const flagged = ordered.filter(candle => candle.flags.length).length;
  const limitReached = rows.length >= options.limit;
  const markers: LifecycleMarker[] = report.markers.map(record => {
      const seconds = Math.floor(Date.parse(record.at) / 1000);
      if (!Number.isFinite(seconds) || seconds < first || seconds >= beforeSeconds) {
        return { ...record, candleStart: null, placement: 'outside_window' as const };
      }
      const start = Math.floor(seconds / step) * step;
      return candles.has(start)
        ? { ...record, candleStart: iso(start), placement: 'in_candle' as const }
        : { ...record, candleStart: null, placement: 'no_candle_returned' as const };
    });
  const quoteToken = quote ? { address: quote.address, symbol: quote.symbol ?? null }
    : report.quoteMint ? { address: report.quoteMint, symbol: null } : null;
  const limitations = ['Markers show temporal coincidence with a candle. They do not establish that an event moved the price.',
    'An interval without a returned candle may have had no trades or may be absent from the provider. The two cannot be distinguished.',
    'Prices are provider pool-level aggregates. They do not establish executable prices or liquidity depth. Volume is provider-reported and its denomination is not independently verified.',
    'Derived prices and returns use the observed candle sample. Drawdown compares highs with lows in later intervals.',
    ...(options.currency === 'quote' ? ['Prices are denominated in the pool quote token, not in USD.'] : []),
    ...(outside ? [`${outside} provider rows fell outside the requested window or before pool creation and were excluded.`] : []),
    ...(flagged ? ['Flagged candles have missing or inconsistent values. Inconsistent open, high, low and close values are withheld.'] : []),
    ...(limitReached ? ['The candle limit was reached, so earlier intervals in the window may be truncated.'] : []),
    ...(missingCount > missing.reduce((sum, range) => sum + range.intervals, 0) ? [`Only the first ${maxListedRanges} missing ranges are listed. The total count is exact.`] : []),
    ...(baseToken ? [] : ['The provider response did not identify the pair tokens. Identity rests on the verified pool.'])];
  return base(!missingCount && !flagged && !outside ? 'completed' : 'partial', limitations, [response.source], { ...common, candles: ordered, markers,
    incidentMetrics: incidentMetrics(ordered, missingCount > 0 || outside > 0),
    pair: { base: { address: report.mint, symbol: baseToken?.symbol ?? report.symbol }, quote: quoteToken },
    price: { asset: report.mint, denomination: options.currency === 'usd' ? { kind: 'usd' } : { kind: 'quote_token', address: quoteToken?.address ?? null, symbol: quoteToken?.symbol ?? null } },
    coverage: { expectedIntervals: expected, returnedCandles: ordered.length, missingIntervals: missingCount, missingRanges: missing,
      rowsOutsideWindow: outside, flaggedCandles: flagged, limitReached } });
}

export function unavailableLifecycle(mint: string, reportId: string | null, reason: NonNullable<Lifecycle['reason']>, now: number, coingeckoRequests = 0): Lifecycle {
  const limitation = { report_unavailable: 'The investigation is unavailable. Run a new investigation before opening lifecycle.',
    grant_expired: 'CoinGecko access has expired. A current grant is required for a live request.', cancelled: 'The lifecycle request was cancelled.' }[reason];
  return { contractVersion: '1', reportId, mint, state: reason === 'report_unavailable' ? 'restart_required' : 'unavailable', reason,
    pool: null, pair: null, price: null, interval: null,
    window: null, candles: [], coverage: null, markers: [], limitations: [limitation], sources: [], attribution: dataAttribution,
    meta: { generatedAt: new Date(now).toISOString(), coingeckoRequests } };
}
