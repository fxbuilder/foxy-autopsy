import { z } from 'zod';
import Decimal from 'decimal.js';
import { isSolanaAddress, isSolanaSignature } from '../shared/solana.ts';
import { ExactNumber } from './transport.ts';
import { maxLiquidityPageSize } from '../shared/forensics.ts';

export const address = z.string().refine(isSolanaAddress);
export const signature = z.string().refine(isSolanaSignature);
export const iso = z.iso.datetime({ offset: true }).transform(value => new Date(value).toISOString());
export const money = z.string().max(120).regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?(?:\d|[1-9]\d|[1-3]\d\d))?$/i);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const nullableValue = <T>(schema: z.ZodType<T>) => z.unknown().optional().transform(value => schema.safeParse(value).data ?? null);
const nonnegative = money.refine(value => new Decimal(value).gte(0));
const percentage = nullableValue(nonnegative.refine(value => new Decimal(value).lte(100)));
const distributions = z.object({ top_10: percentage, '11_20': percentage, '21_40': percentage, rest: percentage });
const holderStats = z.object({ count: nullableValue(count), distribution_percentage: nullableValue(distributions), last_updated: nullableValue(iso) });
const holderRow = z.object({ rank: count.min(1).max(40), address, amount: nullableValue(nonnegative), percentage });
const topHolders = z.object({ data: z.object({ id: z.string().startsWith('solana_'), attributes: z.object({
  last_updated_at: nullableValue(iso), holders: z.array(holderRow).max(40),
}) }) }).transform(({ data }) => ({ mint: address.parse(data.id.slice(7)), ...data.attributes }));
const authority = z.enum(['yes', 'no']).nullish();
const short = z.string().min(1).max(180);
const relationship = z.object({ data: z.object({ id: short }) });
const resource = <T extends z.ZodType>(schema: T) => z.object({ attributes: schema });
const single = <T>(schema: z.ZodType<T>) => z.object({ data: resource(schema) }).transform(r => r.data.attributes);
const collection = <T>(schema: z.ZodType<T>, max: number) => z.object({
  data: z.array(resource(schema)).max(max),
}).transform(r => r.data.map(row => row.attributes));

const tokenFields = z.object({
  address,
  symbol: z.string().max(120).nullish(),
  developer_address: address.nullish(),
  developer_holding_percentage: money.nullish(),
  mint_authority: authority,
  freeze_authority: authority,
  holders: nullableValue(holderStats),
  launchpad_details: z.object({ completed: z.boolean().nullish(), migrated_destination_pool_address: address.nullish() }).nullish(),
});
const pool = resource(z.object({
  address, pool_created_at: iso.nullish(),
  volume_usd: z.object({ h24: money.nullish() }).nullish(),
  transactions: z.object({ h24: z.object({ buys: count.nullish(), sells: count.nullish() }).nullish() }).nullish(),
  reserve_in_usd: money.nullish(),
  price_change_percentage: z.object({ h24: money.nullish() }).nullish(),
})).extend({ relationships: z.object({ base_token: relationship, quote_token: relationship.nullish(), dex: relationship }) });

const trader = z.object({ address, realized_pnl_usd: money.nullish() });
const walletToken = z.object({ network: short, address: short, realized_pnl_usd: money.nullish(), unrealized_pnl_usd: money.nullish() });
const trade = z.object({
  pool_address: address, tx_hash: signature, block_timestamp: iso, tx_from_address: address.nullish(),
  kind: z.enum(['buy', 'sell']), from_token_address: address, to_token_address: address,
  from_token_amount: money, to_token_amount: money, volume_in_usd: money.nullish(), is_anomalous: z.boolean().nullish(),
  price_from_in_usd: money.nullish(), price_to_in_usd: money.nullish(),
});
const transfer = z.object({
  tx_hash: signature, block_timestamp: iso, token_address: address, amount_raw: z.string().regex(/^\d{1,20}$/),
  direction: z.enum(['in', 'out']), from_address: address, to_address: address,
});
export { maxLiquidityPageSize };
export const validLiquidityCursor = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 4096 && /^[!-~]+$/.test(value);
const liquidityAttributes = z.object({
  tx_hash: signature, block_timestamp: iso, kind: z.enum(['add', 'remove']), pool_address: address.nullish(),
  block_number: count.nullish(), tx_from_address: address.nullish(),
  base_token_address: address.nullish(), quote_token_address: address.nullish(),
  base_token_amount: nonnegative.nullish(), quote_token_amount: nonnegative.nullish(),
  base_token_price_in_usd: nonnegative.nullish(), quote_token_price_in_usd: nonnegative.nullish(), volume_in_usd: nonnegative.nullish(),
});
const liquidityResource = resource(liquidityAttributes).extend({
  id: z.string().min(1).max(250).regex(/^[A-Za-z0-9._:-]+$/), type: z.literal('liquidity_event'),
});
const liquidityPage = z.object({
  data: z.array(z.unknown()).max(maxLiquidityPageSize),
  meta: z.object({ next_cursor: z.unknown().optional() }).nullish(),
}).transform(({ data, meta }) => {
  const rows = data.flatMap(raw => {
    const row = liquidityResource.safeParse(raw);
    return row.success ? [{ id: row.data.id, ...row.data.attributes }] : [];
  });
  const next = meta?.next_cursor;
  return { rows, cursor: next === null || validLiquidityCursor(next) ? next : undefined,
    invalidRows: data.length - rows.length, invalidCursor: next !== undefined && next !== null && !validLiquidityCursor(next) };
});

const paged = <T extends object>(schema: z.ZodType<T>, salvageValidRows = false) => z.object({
  data: z.array(z.unknown()).max(300),
  meta: z.object({ next_cursor: z.string().max(4096).nullable().optional() }).optional(),
}).transform(r => {
  const rowSchema = resource(schema).extend({ id: z.string().min(1).max(250) });
  const rows = r.data.flatMap(raw => {
    if (!salvageValidRows) {
      const row = rowSchema.parse(raw);
      return [{ ...row.attributes, id: row.id }];
    }
    const decoded = rowSchema.safeParse(raw);
    return decoded.success ? [{ ...decoded.data.attributes, id: decoded.data.id }] : [];
  });
  if (r.data.length && !rows.length) throw new Error('The page contains no valid rows');
  return { rows, cursor: r.meta?.next_cursor, invalidRows: r.data.length - rows.length };
});

// Prices and volumes arrive as ExactNumber source literals (see Transport exactNumbers). A missing value is JSON null.
const literal = z.instanceof(ExactNumber);
const candleRow = z.tuple([literal, literal.nullable(), literal.nullable(), literal.nullable(), literal.nullable(), literal.nullable()]);
const pairToken = z.object({ address, symbol: z.string().max(120).nullish() });
const ohlcv = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(candleRow).max(1000) }) }),
  meta: z.object({ base: pairToken.nullish(), quote: pairToken.nullish() }).nullish(),
}).transform(r => ({ rows: r.data.attributes.ohlcv_list, base: r.meta?.base ?? null, quote: r.meta?.quote ?? null }));

export const schemas = {
  ping: z.object({ gecko_says: short }).transform(() => true as const),
  tokenInfo: single(tokenFields),
  tokenPools: z.object({ data: z.array(pool).max(25) }).transform(r => r.data),
  poolByAddress: z.object({ data: pool }).transform(r => r.data),
  poolInfo: collection(z.object({ address }), 20),
  walletPnl: single(z.object({ wallet_address: address, total_realized_pnl_usd: money.nullish(),
    token_stats: z.array(walletToken).max(300) })),
  topTraders: single(z.object({ traders: z.array(trader).max(50) })).transform(r => r.traders),
  topHolders,
  tradeRange: paged(trade, true),
  poolTradeRange: paged(trade.partial({ pool_address: true }), true),
  transfers: paged(transfer, true),
  liquidity: liquidityPage,
  recentTrades: paged(trade),
  candles: single(z.object({ ohlcv_list: z.array(z.tuple([count, z.number(), z.number(), z.number(), z.number(), z.number()])).max(1000) }))
    .transform(r => r.ohlcv_list),
  candlesExact: ohlcv,
};

export type Decoded<K extends keyof typeof schemas> = z.output<(typeof schemas)[K]>;
