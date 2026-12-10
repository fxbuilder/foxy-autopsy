import type { Report } from '../shared/contract.ts';
import { dataAttribution } from '../shared/contract.ts';
import type { Candle, Lifecycle, LifecycleMarker, MissingRange } from '../shared/lifecycle.ts';
import type { LifecycleQueryOptions } from './lifecycle-client.ts';

const SECONDS_PER_TIMEFRAME = {
  minute: 60,
  hour: 3_600,
  day: 86_400,
} as const;

/**
 * Generates a deterministic synthetic OHLCV lifecycle series anchored to a synthetic report.
 * Never performs network requests. Explicitly models missing intervals, flagged candles,
 * exact decimal strings, and report-linked markers with temporal-coincidence caveats.
 */
export function buildSyntheticLifecycle(report: Report, options: LifecycleQueryOptions): Lifecycle {
  const generatedAt = report.meta.generatedAt;
  if (!report.pool || report.state === 'unavailable') {
    return {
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
      limitations: [
        'SYNTHETIC DEMONSTRATION FIXTURE: No verified indexed pool is available for this case, so no candle series exists.',
      ],
      sources: [],
      attribution: dataAttribution,
      meta: { generatedAt, coingeckoRequests: 0 },
    };
  }

  const step = SECONDS_PER_TIMEFRAME[options.timeframe] * options.aggregate;
  const poolEvidence = report.evidence.find(item => report.pool!.evidenceIds.includes(item.id));
  const createdIso =
    typeof poolEvidence?.fields.indexedPoolCreatedAt === 'string'
      ? poolEvidence.fields.indexedPoolCreatedAt
      : '2026-05-12T00:00:00.000Z';
  const createdSec = Math.floor(Date.parse(createdIso) / 1000 / step) * step;
  const candleCount = Math.min(options.limit, options.timeframe === 'day' ? 14 : options.timeframe === 'hour' ? 36 : 48);
  const windowFrom = createdSec;
  const windowTo = createdSec + candleCount * step;

  const isQuote = options.currency === 'quote';
  const quoteScale = isQuote ? 0.00625 : 1; // Synthetic SOL-denominated scale vs USD
  const isDrawdownCase = report.id === 'synth-dense-network' || report.id === 'synth-h3-pattern' || report.id === 'synth-v2-deep-t2022';

  // Deterministic missing intervals (to demonstrate non-interpolated gap rendering)
  const missingIndices = new Set<number>(
    candleCount >= 18 ? [7, 8, Math.floor(candleCount * 0.58)] : candleCount >= 8 ? [4] : [],
  );
  // Deterministic flagged candle with missing volume to demonstrate candle flags
  const missingVolumeIdx = candleCount >= 12 ? 10 : -1;

  const candles: Candle[] = [];
  const candleStarts = new Set<number>();

  let prevClose = isDrawdownCase ? 0.00084215 : 0.00142;

  for (let i = 0; i < candleCount; i++) {
    const startSec = windowFrom + i * step;
    if (missingIndices.has(i)) continue;

    // Deterministic synthetic price trajectory with realistic launch spike & drawdown
    let deltaFactor: number;
    if (isDrawdownCase) {
      if (i < 4) deltaFactor = 1.18 + (i % 2) * 0.09;
      else if (i === 4) deltaFactor = 1.24;
      else if (i < 11) deltaFactor = 0.87 - (i % 3) * 0.03;
      else if (i < 18) deltaFactor = 0.92 + (i % 2) * 0.04;
      else deltaFactor = 0.985 + ((i * 7) % 5 - 2) * 0.015;
    } else {
      deltaFactor = 1 + (((i * 11) % 7) - 3) * 0.022;
    }

    const open = prevClose;
    const close = Math.max(0.000018, open * deltaFactor);
    const wickUp = 1.04 + ((i * 3) % 4) * 0.018;
    const wickDown = 0.96 - ((i * 5) % 3) * 0.015;
    const high = Math.max(open, close) * wickUp;
    const low = Math.min(open, close) * wickDown;
    const vol = i === missingVolumeIdx ? null : (14800 + ((i * 3917) % 42000) * (i < 6 ? 2.4 : 0.65)).toFixed(2);

    const fmt = (val: number) => (val * quoteScale).toFixed(10).replace(/0+$/, '').replace(/\.$/, '');

    candles.push({
      start: new Date(startSec * 1000).toISOString(),
      end: new Date((startSec + step) * 1000).toISOString(),
      open: fmt(open),
      high: fmt(high),
      low: fmt(low),
      close: fmt(close),
      volume: vol,
      flags: vol === null ? ['missing_value'] : [],
    });
    candleStarts.add(startSec);
    prevClose = close;
  }

  // Build explicit missing ranges
  const missingRanges: MissingRange[] = [];
  let missingIntervals = 0;
  for (let i = 0; i < candleCount; i++) {
    const startSec = windowFrom + i * step;
    if (candleStarts.has(startSec)) continue;
    missingIntervals++;
    const fromIso = new Date(startSec * 1000).toISOString();
    const toIso = new Date((startSec + step) * 1000).toISOString();
    const prev = missingRanges.at(-1);
    if (prev && prev.to === fromIso) {
      prev.to = toIso;
      prev.intervals++;
    } else {
      missingRanges.push({ from: fromIso, to: toIso, intervals: 1 });
    }
  }

  const evidenceIds = new Set(report.evidence.map(item => item.id));
  const markers: LifecycleMarker[] = report.timeline
    .filter(record => record.evidenceIds.some(id => evidenceIds.has(id)))
    .map(record => {
      const sec = Math.floor(Date.parse(record.at) / 1000);
      if (!Number.isFinite(sec) || sec < windowFrom || sec >= windowTo) {
        return {
          at: record.at,
          kind: record.kind,
          reference: record.reference,
          evidenceIds: record.evidenceIds.filter(id => evidenceIds.has(id)),
          candleStart: null,
          placement: 'outside_window' as const,
        };
      }
      const bucket = Math.floor(sec / step) * step;
      return candleStarts.has(bucket)
        ? {
            at: record.at,
            kind: record.kind,
            reference: record.reference,
            evidenceIds: record.evidenceIds.filter(id => evidenceIds.has(id)),
            candleStart: new Date(bucket * 1000).toISOString(),
            placement: 'in_candle' as const,
          }
        : {
            at: record.at,
            kind: record.kind,
            reference: record.reference,
            evidenceIds: record.evidenceIds.filter(id => evidenceIds.has(id)),
            candleStart: null,
            placement: 'no_candle_returned' as const,
          };
    });

  const quoteAddress = 'So11111111111111111111111111111111111111112';
  const flaggedCandles = candles.filter(c => c.flags.length > 0).length;

  return {
    contractVersion: '1',
    reportId: report.id,
    mint: report.mint,
    state: missingIntervals > 0 || flaggedCandles > 0 ? 'partial' : 'completed',
    pool: {
      address: report.pool.address,
      dex: report.pool.dex,
      evidenceIds: [...report.pool.evidenceIds],
    },
    pair: {
      base: { address: report.mint, symbol: report.symbol },
      quote: { address: quoteAddress, symbol: 'SOL' },
    },
    price: {
      asset: report.mint,
      denomination: isQuote
        ? { kind: 'quote_token', address: quoteAddress, symbol: 'SOL' }
        : { kind: 'usd' },
    },
    interval: {
      timeframe: options.timeframe,
      aggregate: options.aggregate,
      seconds: step,
    },
    window: {
      from: new Date(windowFrom * 1000).toISOString(),
      to: new Date(windowTo * 1000).toISOString(),
    },
    candles,
    coverage: {
      expectedIntervals: candleCount,
      returnedCandles: candles.length,
      missingIntervals,
      missingRanges,
      rowsOutsideWindow: 0,
      flaggedCandles,
      limitReached: false,
    },
    markers,
    limitations: [
      'SYNTHETIC DEMONSTRATION FIXTURE: Candle prices, volumes, and gap intervals are deterministically invented for chart evaluation without live CoinGecko calls.',
      'Markers show temporal coincidence with a candle. They do not establish that an event moved the price.',
      'An interval without a returned candle may have had no trades or may be absent from the provider. The two cannot be distinguished.',
      ...(isQuote ? ['Prices are denominated in the pool quote token (SOL), not in USD.'] : []),
    ],
    sources: [
      {
        provider: 'coingecko',
        endpoint: `/onchain/networks/solana/pools/${report.pool.address}/ohlcv/${options.timeframe}`,
        origin: 'https://pro-api.coingecko.com',
        params: {
          aggregate: options.aggregate,
          currency: isQuote ? 'token' : 'usd',
          include_empty_intervals: false,
          limit: options.limit,
          token: 'base',
        },
        retrievedAt: generatedAt,
        digest: `synth-ohlcv-${report.id}-${options.timeframe}-${options.aggregate}-${options.currency}`,
        cached: false,
      },
    ],
    attribution: dataAttribution,
    meta: {
      generatedAt,
      coingeckoRequests: 0,
    },
  };
}
