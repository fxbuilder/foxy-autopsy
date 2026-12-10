import { operations } from './coingecko-operations.ts';
import { maxLiquidityPageSize, schemas, validLiquidityCursor } from './coingecko-schemas.ts';
import type { Decoded } from './coingecko-schemas.ts';
import type { Budget, Result, Transport } from './transport.ts';
import type { Source, SourceError, Window } from '../shared/contract.ts';
import { isSolanaAddress } from '../shared/solana.ts';

export const coingeckoOrigin = 'https://pro-api.coingecko.com/api/v3';
export type Operation = keyof typeof operations;
type QueryValue<T> = T extends 'boolean' ? boolean : T extends 'integer' | 'number' ? number : string;
type Query<K extends Operation> = Partial<{ [P in keyof (typeof operations)[K]['query']]: QueryValue<(typeof operations)[K]['query'][P]> }>;
export const pageSize = 300;
export const liquidityPageSize = maxLiquidityPageSize;
export const traderLimit = '20';
export const holderLimit = '40';
export const validWindow = (window: Window, now: number) => {
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  return Number.isFinite(from) && Number.isFinite(to) && to > from && to <= now && to - from <= 30 * 86_400_000;
};

export class CoinGecko {
  readonly transport: Transport;
  readonly ttls: { live: number; metadata: number };

  constructor(transport: Transport, ttls: CoinGecko['ttls']) { this.transport = transport; this.ttls = ttls; }

  async call<K extends Operation>(key: K, address: string | undefined, query: Query<K>, budget: Budget, page?: number): Promise<Result<Decoded<K>>> {
    const operation = operations[key];
    const endpoint = operation.path.replace(/\{([^}]+)\}/g, (_, field: string) => {
      if (field === 'network' || field === 'network_id') return 'solana';
      if (field === 'timeframe') return 'day';
      if (!address || !isSolanaAddress(address)) throw new Error('Invalid provider address');
      return address;
    });
    const params = new URLSearchParams();
    const publicParams: Source['params'] = {};
    for (const [name, value] of Object.entries(query).sort(([a], [b]) => a.localeCompare(b))) {
      if (value === undefined) continue;
      if (!Object.hasOwn(operation.query, name) || !['string', 'number', 'boolean'].includes(typeof value)) {
        throw new Error('Invalid provider parameter');
      }
      params.set(name, String(value));
      if (name !== 'cursor') publicParams[name] = value as string | number | boolean;
    }
    const source = { provider: 'coingecko' as const, endpoint, params: publicParams, page };
    const reject = (code: SourceError): Result<Decoded<K>> =>
      ({ source: { ...source, retrievedAt: new Date(budget.now()).toISOString(), cached: false, error: { code } } });
    if (key === 'liquidity') {
      const { per_page: size, kind, cursor, volume_in_usd_greater_than: minimum } = query as Query<'liquidity'>;
      if ((size !== undefined && (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > liquidityPageSize)) ||
        (kind !== undefined && kind !== 'add' && kind !== 'remove') ||
        (minimum !== undefined && (typeof minimum !== 'number' || !Number.isFinite(minimum) || minimum <= 0))) return reject('invalid_parameters');
      if (cursor !== undefined && !validLiquidityCursor(cursor)) return reject('invalid_cursor');
    }
    if (key === 'transfers' || key === 'tradeRange' || key === 'poolTradeRange') {
      const window = { from: params.get('from') ?? '', to: params.get('to') ?? '' };
      if (!validWindow(window, budget.now())) {
        return reject('invalid_window');
      }
      // The API documents epoch seconds and minute-precision date strings for these endpoints.
      for (const field of ['from', 'to'] as const) {
        const seconds = String(Math.floor(Date.parse(window[field]) / 1000));
        params.set(field, seconds);
        publicParams[field] = seconds;
      }
    }
    const url = new URL(coingeckoOrigin + endpoint);
    url.search = params.toString();
    const ttlMs = key === 'ping' ? 0 : key === 'tokenInfo' || key === 'poolInfo' ? this.ttls.metadata : this.ttls.live;
    return this.transport.request({ url: url.href, source, ttlMs, ...(key === 'liquidity' ? { classifyFailure: classifyLiquidityFailure } : {}),
      parse: body => schemas[key].parse(body) as Decoded<K> }, budget);
  }
  /** Bounded pool OHLCV request through the registered `candles` operation. Query values are validated, not trusted. */
  ohlcv(pool: string, request: OhlcvRequest, budget: Budget): Promise<Result<Decoded<'candlesExact'>>> {
    const rule = ohlcvTimeframes[request.timeframe];
    if (!isSolanaAddress(pool) || !rule || !(rule.aggregates as readonly number[]).includes(request.aggregate) || !Number.isSafeInteger(request.limit) ||
      request.limit < 1 || request.limit > maxCandles || !Number.isSafeInteger(request.beforeSeconds) || request.beforeSeconds <= 0 ||
      !['usd', 'token'].includes(request.currency)) throw new Error('Invalid OHLCV request');
    const operation = operations.candles;
    const endpoint = operation.path.replace('{network}', 'solana').replace('{pool_address}', pool).replace('{timeframe}', request.timeframe);
    const query = { aggregate: String(request.aggregate), before_timestamp: request.beforeSeconds, currency: request.currency,
      include_empty_intervals: false, limit: request.limit, token: 'base' } satisfies Query<'candles'>;
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query).sort(([a], [b]) => a.localeCompare(b))) params.set(name, String(value));
    const url = new URL(coingeckoOrigin + endpoint);
    url.search = params.toString();
    return this.transport.request({ url: url.href, source: { provider: 'coingecko', endpoint, params: query }, ttlMs: 0,
      exactNumbers: true, parse: body => schemas.candlesExact.parse(body) }, budget);
  }
}

function classifyLiquidityFailure(status: number, body: string): SourceError | undefined {
  if (status !== 400) return;
  if (/not tracked for this network or dex/i.test(body)) return 'unsupported';
  if (/\bcursor\b/i.test(body) && /\b(invalid|expired|malformed)\b/i.test(body)) return 'invalid_cursor';
  if (/\b(per_page|volume_in_usd_greater_than|kind)\b/i.test(body) && /\b(invalid|must be|out of range)\b/i.test(body)) return 'invalid_parameters';
}

export const maxCandles = 500;
export const ohlcvTimeframes = {
  minute: { seconds: 60, aggregates: [1, 5, 15] }, hour: { seconds: 3600, aggregates: [1, 4, 12] }, day: { seconds: 86_400, aggregates: [1] },
} as const;
export type OhlcvRequest = { timeframe: keyof typeof ohlcvTimeframes; aggregate: number; limit: number; beforeSeconds: number; currency: 'usd' | 'token' };

export type Page<Row> = { rows: Row[]; cursor: string | null | undefined; invalidRows: number; invalidCursor?: boolean };
export type Paged<Row> = { rows: Row[]; sources: Source[]; complete: boolean; pagesRead: number; invalidRows: number;
  terminalCursor: boolean; invalidCursor?: boolean; limitation?: string };

export async function paginate<Row>(load: (cursor: string | undefined, page: number) => Promise<Result<Page<Row>>>, maxPages: number): Promise<Paged<Row>> {
  const rows: Row[] = [];
  const sources: Source[] = [];
  const visited = new Set<string>();
  let invalidRows = 0;
  let pagesRead = 0;
  const data = () => ({ rows, sources, invalidRows, pagesRead });
  let cursor: string | undefined;
  for (let page = 1; page <= maxPages; page++) {
    const result = await load(cursor, page);
    sources.push(result.source);
    if (!result.value) return { ...data(), complete: false, terminalCursor: false, limitation: 'A requested page could not be validated.' };
    pagesRead++;
    rows.push(...result.value.rows);
    invalidRows += result.value.invalidRows;
    const next = result.value.cursor;
    if (next === null) return { ...data(), complete: !invalidRows, terminalCursor: true,
      ...(invalidRows ? { limitation: 'Invalid provider rows were excluded.' } : {}) };
    if (!next || visited.has(next)) return { ...data(), complete: false, terminalCursor: false,
      invalidCursor: result.value.invalidCursor || Boolean(next), limitation: 'Pagination termination could not be verified.' };
    visited.add(next);
    cursor = next;
  }
  return { ...data(), complete: false, terminalCursor: false, limitation: 'The provider cursor remained after the page limit.' };
}
