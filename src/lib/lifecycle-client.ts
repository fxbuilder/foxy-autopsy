import Decimal from 'decimal.js';
import { dataAttribution } from '../shared/contract.ts';
import type { ApiError } from '../shared/contract.ts';
import type { IncidentMetrics } from '../shared/forensics.ts';
import type { Candle, Lifecycle, LifecycleRequest, LifecycleTimeframe } from '../shared/lifecycle.ts';

export type LifecycleQueryOptions = { timeframe: LifecycleTimeframe; aggregate: number; limit: number; currency: 'usd' | 'quote' };
export const LIFECYCLE_PRESETS = [
  { id: 'minute:1', label: '1m', timeframe: 'minute', aggregate: 1 },
  { id: 'minute:5', label: '5m', timeframe: 'minute', aggregate: 5 },
  { id: 'minute:15', label: '15m', timeframe: 'minute', aggregate: 15 },
  { id: 'hour:1', label: '1h', timeframe: 'hour', aggregate: 1 },
  { id: 'hour:4', label: '4h', timeframe: 'hour', aggregate: 4 },
  { id: 'hour:12', label: '12h', timeframe: 'hour', aggregate: 12 },
  { id: 'day:1', label: '1d', timeframe: 'day', aggregate: 1 },
] as const;
export const LIFECYCLE_LIMIT_OPTIONS = [48, 120, 168, 300, 500] as const;
export const DEFAULT_LIFECYCLE_QUERY: LifecycleQueryOptions = { timeframe: 'hour', aggregate: 1, limit: 168, currency: 'usd' };
export const LIFECYCLE_REFERENCE_TTL_MS = 5 * 60_000;

export type LifecycleClientError = { kind: 'api_error' | 'network_error' | 'cancelled' | 'invalid_response';
  code?: string; status?: number; message: string; retryAfterSeconds?: number };
type LifecycleExpiry = 'grant_expired' | 'report_unavailable';
export type LifecycleFetchResult = { lifecycle: Lifecycle | null; error: LifecycleClientError | null;
  validUntil?: number; scheduledExpiry?: LifecycleExpiry };

export function lifecycleCacheKey(mint: string, reportId: string, options: LifecycleQueryOptions): string {
  return [mint, reportId, options.timeframe, options.aggregate, options.limit, options.currency].join('|');
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
function isValidLifecyclePayload(value: unknown, mint: string, reportId: string, options: LifecycleQueryOptions): value is Lifecycle {
  if (!isRecord(value) || value.contractVersion !== '1' || value.mint !== mint || value.reportId !== reportId) return false;
  if (!['completed', 'partial', 'unavailable', 'restart_required'].includes(String(value.state))) return false;
  if (!Array.isArray(value.candles) || !Array.isArray(value.markers) || !Array.isArray(value.limitations) || !Array.isArray(value.sources) ||
    !isRecord(value.attribution) || !isRecord(value.meta) || value.attribution.href !== dataAttribution.href) return false;
  const series = value.state === 'completed' || value.state === 'partial';
  if (series && (!isRecord(value.interval) || value.interval.timeframe !== options.timeframe || value.interval.aggregate !== options.aggregate ||
    !isRecord(value.price) || value.price.asset !== mint || !isRecord(value.price.denomination) ||
    value.price.denomination.kind !== (options.currency === 'usd' ? 'usd' : 'quote_token'))) return false;
  const reuse = value.meta.reuse;
  return reuse === undefined || (isRecord(reuse) && typeof reuse.remainingMs === 'number' && Number.isSafeInteger(reuse.remainingMs) &&
    reuse.remainingMs >= 0 && reuse.remainingMs <= LIFECYCLE_REFERENCE_TTL_MS &&
    (reuse.scheduledExpiry === 'report_unavailable' || reuse.scheduledExpiry === 'grant_expired'));
}

const cancelled = (): LifecycleFetchResult => ({ lifecycle: null, error: { kind: 'cancelled', message: 'Lifecycle request cancelled.' } });

export function expiredLifecycleResult(mint: string, reportId: string, reason: LifecycleExpiry): LifecycleFetchResult {
  return { lifecycle: { contractVersion: '1', mint, reportId,
    state: reason === 'grant_expired' ? 'unavailable' : 'restart_required', reason,
    pool: null, pair: null, price: null, interval: null, window: null, candles: [], coverage: null, markers: [],
    limitations: [reason === 'grant_expired' ? 'The provider grant has expired.' : 'The report reference has expired. Start a new investigation to reopen lifecycle.'],
    sources: [], attribution: dataAttribution, meta: { generatedAt: new Date().toISOString(), coingeckoRequests: 0 },
  }, error: null };
}

export async function fetchLifecycleSeries({ mint, reportId, options, signal, fetchImpl = fetch }: {
  mint: string; reportId: string; options: LifecycleQueryOptions; signal: AbortSignal; fetchImpl?: typeof fetch;
}): Promise<LifecycleFetchResult> {
  if (signal.aborted) return cancelled();
  const payload: LifecycleRequest = { mint, reportId, ...options };
  try {
    const response = await fetchImpl('/api/lifecycle', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload), signal, cache: 'no-store' });
    const body: unknown = await response.json().catch(() => null);
    if (signal.aborted) return cancelled();
    if (!response.ok) {
      const apiError = (body as { error?: ApiError } | null)?.error;
      const retry = response.headers.get('Retry-After');
      const delay = retry && /^\d{1,8}$/.test(retry) ? Number(retry) : retry ? Math.ceil((Date.parse(retry) - Date.now()) / 1000) : NaN;
      return { lifecycle: null, error: { kind: 'api_error', status: response.status, code: apiError?.code,
        message: apiError?.message ?? 'Lifecycle request rejected with HTTP ' + response.status + '.',
        retryAfterSeconds: Number.isFinite(delay) ? Math.max(0, delay) : undefined } };
    }
    return isValidLifecyclePayload(body, mint, reportId, options) ? { lifecycle: body, error: null }
      : { lifecycle: null, error: { kind: 'invalid_response', message: 'The server returned a lifecycle response for an unexpected query.' } };
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return cancelled();
    return { lifecycle: null, error: { kind: 'network_error', message: 'Network error while fetching lifecycle candles.' } };
  }
}

export function isValidPriceCandle(candle: Candle): boolean {
  return !candle.flags.includes('inconsistent_ohlc') && candle.open !== null && candle.high !== null && candle.low !== null && candle.close !== null;
}

export function computeObservedExtrema(candles: readonly Candle[]) {
  const valid = candles.filter(isValidPriceCandle).sort((a, b) => a.start.localeCompare(b.start));
  const first = valid[0], last = valid.at(-1);
  if (!first || !last) return null;
  let observedHigh = { price: first.high!, at: first.start };
  let observedLow = { price: first.low!, at: first.start };
  let drop: Decimal | undefined;
  let peakToTroughDrawdown: { peakPrice: string; peakAt: string; troughPrice: string; troughAt: string; percentChange: string } | null = null;
  for (const candle of valid) {
    const low = new Decimal(candle.low!);
    const previousHigh = new Decimal(observedHigh.price);
    if (low.lt(observedLow.price)) observedLow = { price: candle.low!, at: candle.start };
    if (candle.start > observedHigh.at && previousHigh.gt(0) && low.lt(previousHigh)) {
      const change = low.div(previousHigh).minus(1);
      if (!drop || change.lt(drop)) {
        drop = change;
        peakToTroughDrawdown = { peakPrice: observedHigh.price, peakAt: observedHigh.at, troughPrice: candle.low!,
          troughAt: candle.start, percentChange: change.mul(100).toFixed(2) };
      }
    }
    if (new Decimal(candle.high!).gt(previousHigh)) observedHigh = { price: candle.high!, at: candle.start };
  }
  return { validCandleCount: valid.length, observedHigh, observedLow, firstValidClose: { price: first.close!, at: first.start },
    lastValidClose: { price: last.close!, at: last.start }, peakToTroughDrawdown };
}

export function displayedIncidentMetrics(series: Lifecycle, synthetic: boolean): IncidentMetrics | null {
  if (series.incidentMetrics) return series.incidentMetrics;
  if (!synthetic) return null;
  const sample = computeObservedExtrema(series.candles);
  if (!sample) return null;
  const drawdown = sample.peakToTroughDrawdown;
  return { sample: series.state === 'completed' ? 'complete' : 'partial', returnPercent: null,
    start: sample.firstValidClose, end: sample.lastValidClose, high: sample.observedHigh, low: sample.observedLow,
    drawdown: drawdown && { percent: drawdown.percentChange, peak: { at: drawdown.peakAt, price: drawdown.peakPrice },
      trough: { at: drawdown.troughAt, price: drawdown.troughPrice } } };
}

type Flight = { controller: AbortController; promise: Promise<LifecycleFetchResult>; subscribers: number };
type ReportCache = {
  results: Map<string, LifecycleFetchResult>; flights: Map<string, Flight>;
  deadline?: { at: number; reason: LifecycleExpiry }; expired?: LifecycleExpiry;
  expiryTimer?: ReturnType<typeof setTimeout>; retryUntil?: number; limitError?: LifecycleClientError;
};

export function createLifecycleStore(fetchImpl?: typeof fetch, now = Date.now) {
  const reports = new Map<string, ReportCache>();
  const reportKey = (mint: string, reportId: string) => mint + '|' + reportId;
  const clear = (entry: ReportCache) => {
    entry.results.clear();
    for (const flight of entry.flights.values()) flight.controller.abort();
    entry.flights.clear();
    clearTimeout(entry.expiryTimer);
  };
  const expire = (entry: ReportCache, reason: LifecycleExpiry) => { entry.expired = reason; clear(entry); };
  const latest = (entry: ReportCache) => {
    if (entry.expired) return entry.expired;
    if (entry.deadline && now() >= entry.deadline.at) expire(entry, entry.deadline.reason);
    return entry.expired;
  };
  const updateDeadline = (entry: ReportCache, at: number, reason: LifecycleExpiry) => {
    if (entry.deadline && entry.deadline.at <= at) return;
    entry.deadline = { at, reason };
    clearTimeout(entry.expiryTimer);
    entry.expiryTimer = setTimeout(() => expire(entry, reason), Math.max(0, at - now()));
    if (typeof entry.expiryTimer === 'object') entry.expiryTimer.unref?.();
  };

  return {
    async load({ mint, reportId, options, signal }: {
      mint: string; reportId: string; options: LifecycleQueryOptions; signal: AbortSignal;
    }): Promise<LifecycleFetchResult> {
      if (signal.aborted) return cancelled();
      const collectionKey = reportKey(mint, reportId);
      const entry: ReportCache = reports.get(collectionKey) ?? { results: new Map(), flights: new Map() };
      reports.set(collectionKey, entry);
      const expired = latest(entry);
      if (expired) return expiredLifecycleResult(mint, reportId, expired);
      const key = lifecycleCacheKey(mint, reportId, options);
      const hit = entry.results.get(key);
      if (hit) return { ...hit, validUntil: entry.deadline?.at, scheduledExpiry: entry.deadline?.reason };
      if (entry.retryUntil !== undefined && entry.limitError && now() < entry.retryUntil) {
        return { lifecycle: null, error: { ...entry.limitError, retryAfterSeconds: Math.ceil((entry.retryUntil - now()) / 1000) } };
      }
      let work = entry.flights.get(key);
      if (!work) {
        const controller = new AbortController();
        const sentAt = now();
        const flight: Flight = { controller, subscribers: 0,
          promise: fetchLifecycleSeries({ mint, reportId, options, signal: controller.signal, fetchImpl }).then(result => {
            if (entry.flights.get(key) !== flight) return entry.expired ? expiredLifecycleResult(mint, reportId, entry.expired) : cancelled();
            entry.flights.delete(key);
            const reason = result.lifecycle?.reason;
            if (reason === 'grant_expired' || reason === 'report_unavailable') { expire(entry, reason); return result; }
            if (result.error?.status === 429 && result.error.retryAfterSeconds !== undefined) {
              entry.limitError = result.error;
              entry.retryUntil = now() + result.error.retryAfterSeconds * 1000;
            }
            const reuse = result.lifecycle?.meta.reuse;
            if (!reuse) return result;
            // Dispatch anchors the server lifetime conservatively. Network time cannot extend it.
            updateDeadline(entry, sentAt + reuse.remainingMs, reuse.scheduledExpiry);
            const cutoff = latest(entry);
            if (cutoff) return expiredLifecycleResult(mint, reportId, cutoff);
            if (entry.results.size >= 16) entry.results.delete(entry.results.keys().next().value!);
            entry.results.set(key, result);
            return { ...result, validUntil: entry.deadline?.at, scheduledExpiry: entry.deadline?.reason };
          }) };
        entry.flights.set(key, flight);
        work = flight;
      }
      const pending = work;
      pending.subscribers++;
      return new Promise<LifecycleFetchResult>(resolve => {
        const release = (result: LifecycleFetchResult) => {
          signal.removeEventListener('abort', abandon);
          if (--pending.subscribers === 0 && entry.flights.get(key) === pending) {
            entry.flights.delete(key);
            pending.controller.abort();
          }
          resolve(result);
        };
        const abandon = () => release(cancelled());
        signal.addEventListener('abort', abandon, { once: true });
        void pending.promise.then(result => { if (!signal.aborted) release(result); });
      });
    },
    clearForReport(mint: string, reportId: string): void {
      const key = reportKey(mint, reportId);
      const entry = reports.get(key);
      if (entry) clear(entry);
      reports.delete(key);
    },
  };
}
