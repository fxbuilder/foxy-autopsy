import { liquidityPageSize, paginate } from '../providers/coingecko.ts';
import type { CoinGecko } from '../providers/coingecko.ts';
import type { Decoded } from '../providers/coingecko-schemas.ts';
import type { Budget } from '../providers/transport.ts';
import type { Source, Window } from '../shared/contract.ts';
import type { LiquidityEvent, LiquidityIntelligence, LiquidityIssue } from '../shared/forensics.ts';
import { sum } from './evidence.ts';
import { liquidityPageLimit } from '../shared/forensics.ts';

type Row = Decoded<'liquidity'>['rows'][number];
type Venue = { pool: string; dex: string; baseMint: string; quoteMint: string | null; window: Window };
// Match exact CoinGecko pool relationship IDs confirmed for the removal feed.
const supportedDexes = new Set(['pumpswap', 'meteora-damm-v2']);
const historyFrom = '2026-05-01T00:00:00.000Z';

export async function readLiquidity(cg: CoinGecko, venue: Venue, budget: Budget, pageLimit: 1 | 2 = liquidityPageLimit) {
  const pages = await paginate(async (cursor, page) => {
    const result = await cg.call('liquidity', venue.pool, { kind: 'remove', per_page: liquidityPageSize, cursor }, budget, page);
    if (!result.value) return { source: result.source };
    return { source: result.source, value: { ...result.value, rows: result.value.rows.map(row => ({ row, page, source: result.source })) } };
  }, pageLimit);
  const rows = Map.groupBy(pages.rows, ({ row }) => row.id);
  const issues = new Set<LiquidityIssue>();
  if (!supportedDexes.has(venue.dex)) issues.add('dex_outside_documentation');
  if (venue.window.from < historyFrom) issues.add('history_unavailable');
  if (pages.invalidRows) issues.add('malformed_rows');
  if (pages.invalidCursor) issues.add('invalid_cursor');
  if (!pages.terminalCursor && pages.pagesRead) issues.add('incomplete_pagination');
  for (const source of pages.sources) {
    if (!source.error) continue;
    const { code, http } = source.error;
    if (code === 'unsupported' && http === 400) issues.add('unsupported');
    else if (code === 'invalid_cursor' || code === 'invalid_parameters') issues.add(code);
    else if (code === 'schema_mismatch') issues.add('malformed_rows');
    else issues.add('provider_failure');
  }

  const events: { event: Omit<LiquidityEvent, 'evidenceIds'>; source: Source }[] = [];
  let excludedRows = pages.invalidRows;
  for (const copies of rows.values()) {
    const [first] = copies;
    const { row, page, source } = first;
    if (copies.some(copy => JSON.stringify(row) !== JSON.stringify(copy.row))) {
      issues.add('conflicting_event_ids');
      excludedRows += copies.length;
    } else if (!inScope(row, venue)) {
      issues.add('filtered_rows');
      excludedRows += copies.length;
    } else {
      events.push({ source, event: { id: row.id, kind: row.kind, pool: venue.pool, at: row.block_timestamp,
        signature: row.tx_hash, blockNumber: row.block_number ?? null, reportedSender: row.tx_from_address ?? null,
        baseMint: row.base_token_address ?? null, quoteMint: row.quote_token_address ?? null,
        baseAmount: row.base_token_amount ?? null, quoteAmount: row.quote_token_amount ?? null,
        basePriceUsd: row.base_token_price_in_usd ?? null, quotePriceUsd: row.quote_token_price_in_usd ?? null,
        volumeUsd: row.volume_in_usd ?? null, page, verification: 'provider_reported', transactionConfirmation: 'unverified',
        dexOperationVerification: 'unverified' } });
    }
  }
  events.sort((a, b) => a.event.at.localeCompare(b.event.at) || a.event.id.localeCompare(b.event.id));
  const coverage: LiquidityIntelligence['coverage'] = {
    status: pages.complete && !issues.size ? 'complete' : pages.pagesRead ? 'partial' : issues.has('unsupported') ? 'unsupported' : 'unavailable',
    issues: [...issues], pagesRead: pages.pagesRead, attemptedPages: pages.sources.length,
    terminalCursor: pages.terminalCursor, returnedRows: pages.rows.length + pages.invalidRows, excludedRows,
  };
  const hasKnownAmounts = events.every(({ event }) => event.volumeUsd !== null);
  const observedRemovalVolumeUsd = hasKnownAmounts && (events.length || coverage.status === 'complete')
    ? sum(events.map(({ event }) => event.volumeUsd!)) : null;
  return { events, coverage, historyFrom, observedRemovalVolumeUsd, pages };
}

function inScope(row: Row, venue: Venue) {
  return row.kind === 'remove' && (!row.pool_address || row.pool_address === venue.pool) &&
    (!row.base_token_address || row.base_token_address === venue.baseMint) &&
    (!row.quote_token_address || !venue.quoteMint || row.quote_token_address === venue.quoteMint) &&
    row.block_timestamp >= historyFrom && row.block_timestamp >= venue.window.from && row.block_timestamp < venue.window.to;
}
