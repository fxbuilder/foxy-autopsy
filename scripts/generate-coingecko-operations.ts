import { readFileSync, writeFileSync } from 'node:fs';

type Parameter = { name: string; in: string; schema?: { type?: string } };
type OpenApi = { paths: Record<string, { get?: { parameters?: Parameter[] } }> };

const input = process.argv[2];
if (!input) throw new Error('Pass the CoinGecko Pro OpenAPI snapshot path');
const spec = JSON.parse(readFileSync(input, 'utf8')) as OpenApi;
const suffixes = {
  ping: '/ping', tokenInfo: '/tokens/{address}/info', tokenPools: '/tokens/{token_address}/pools',
  poolInfo: '/pools/{pool_address}/info', poolByAddress: '/networks/{network}/pools/{address}',
  walletPnl: '/wallets/{address}/pnl', topTraders: '/tokens/{token_address}/top_traders', topHolders: '/tokens/{address}/top_holders',
  tradeRange: '/tokens/{token_address}/trades/range', poolTradeRange: '/pools/{pool_address}/trades/range',
  transfers: '/wallets/{address}/transfers', liquidity: '/pools/{pool_address}/liquidity_events',
  recentTrades: '/tokens/{token_address}/trades', candles: '/pools/{pool_address}/ohlcv/{timeframe}',
};
const operations = Object.fromEntries(Object.entries(suffixes).map(([key, suffix]) => {
  const matches = Object.entries(spec.paths).filter(([path]) => path.endsWith(suffix));
  if (matches.length !== 1 || !matches[0][1].get) throw new Error(`Expected one GET operation for ${key}`);
  const [path, methods] = matches[0];
  const query = Object.fromEntries((methods.get?.parameters ?? []).filter(parameter => parameter.in === 'query').map(parameter => {
    const type = parameter.schema?.type;
    if (!type || !['string', 'number', 'integer', 'boolean'].includes(type)) throw new Error(`Unsupported query schema for ${key}`);
    return [parameter.name, type];
  }));
  return [key, { path, query }];
}));
writeFileSync(new URL('../src/providers/coingecko-operations.ts', import.meta.url),
  '// Operation paths and query types from the official CoinGecko Pro OpenAPI snapshot.\n' +
  '// https://docs.coingecko.com/openapi-specs/pro-api.json\n' + `export const operations = ${JSON.stringify(operations, null, 2)} as const;\n`);
