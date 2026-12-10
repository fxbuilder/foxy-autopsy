import type { Decoded } from '../providers/coingecko-schemas.ts';
import type { Result } from '../providers/transport.ts';
import type { EvidenceItem, HolderIntelligence } from '../shared/contract.ts';
import type { EvidenceFactory } from './evidence.ts';
import { sum } from './evidence.ts';
import type { Observations } from './investigation-tools.ts';

const buckets = ['top_10', '11_20', '21_40', 'rest'] as const;

export function holderIntelligence(mint: string, state: Observations, requested: number, make: EvidenceFactory,
  evidence: EvidenceItem[], result?: Result<Decoded<'topHolders'>>): HolderIntelligence | undefined {
  const metadata = state.token_metadata;
  if (!metadata?.token) return undefined;
  const holders = metadata.token.holders;
  const snapshotDistribution = Object.fromEntries(buckets.map(bucket => [bucket, holders?.distribution_percentage?.[bucket] ?? null])) as
    NonNullable<HolderIntelligence['snapshot']>['distribution'];
  const known = Object.values(snapshotDistribution).filter((value): value is string => value !== null);
  const reportedTotal = known.length === buckets.length ? sum(known) : null;
  const date = holders?.last_updated ?? null;
  const found = holders?.count != null || known.length > 0;
  const complete = found && holders?.count != null && date !== null && reportedTotal !== null;
  const snapshotEvidence = make({ entity: { mint }, observationWindow: null, scope: 'Current provider-reported holder count and supply distribution',
    method: 'Read the Solana holder buckets from Token Info. Add all available bucket percentages using exact decimal arithmetic only when all four exist.',
    fields: { holderCount: holders?.count ?? null, snapshotUpdatedAt: date, top10SupplyPercentage: snapshotDistribution.top_10,
      ranks11To20SupplyPercentage: snapshotDistribution['11_20'], ranks21To40SupplyPercentage: snapshotDistribution['21_40'],
      restSupplyPercentage: snapshotDistribution.rest, reportedBucketSum: reportedTotal },
    sources: metadata.evidence.sources, scopeComplete: complete, coverage: complete ? 'Sufficient' : 'Partial',
    factStatus: found ? 'FOUND' : 'UNKNOWN', limitations: ['Denominator is provider-reported total supply. All provider wallet types are included.',
      'This beta snapshot describes current distribution. Bucket percentages may be rounded. Concentration does not establish common control.'] });
  evidence.push(snapshotEvidence);
  const snapshot = { count: holders?.count ?? null, updatedAt: date, distribution: snapshotDistribution, reportedTotal,
    evidenceIds: [snapshotEvidence.id] };
  if (!result) return { snapshot, top: null, topStatus: 'skipped', topEvidenceIds: [] };

  const slice = result.value;
  const rows = slice?.holders ?? [];
  const valid = slice?.mint === mint && rows.length <= requested && new Set(rows.map(row => row.address)).size === rows.length &&
    new Set(rows.map(row => row.rank)).size === rows.length && rows.every(row => row.rank <= requested);
  const verified = state.transaction_verification?.verified ?? [];
  const depositIds = new Map<string, Set<string>>();
  for (const entry of verified) for (const transfer of entry.instructions) {
    const ids = depositIds.get(transfer.source) ?? new Set<string>();
    ids.add(entry.evidence.id);
    depositIds.set(transfer.source, ids);
  }
  const depositComparison = state.transaction_verification?.evidence;
  const depositsKnown = depositIds.size > 0 || state.creator_deposits?.evidence.factStatus === 'ABSENT';
  const ranked = state.ranked_traders?.evidence.scopeComplete ? state.ranked_traders : undefined;
  const rankedAddresses = new Set(ranked?.traders.map(row => row.address));
  const sliceEvidence = make({ entity: { mint }, observationWindow: null, scope: 'Current CoinGecko top-holder slice and exact-address overlaps',
    method: 'Validate the returned mint and unique ranked rows. Compare addresses to the verified deposit sample and the returned trader slice.',
    fields: { ...(valid ? { returnedHolderRows: rows.length, holderAddresses: rows.map(row => row.address),
      snapshotUpdatedAt: slice?.last_updated_at ?? null, verifiedSenderOverlap: rows.length && depositsKnown ? rows.filter(row => depositIds.has(row.address)).length : null,
      rankedTraderOverlap: rows.length && ranked ? rows.filter(row => rankedAddresses.has(row.address)).length : null } : {}),
      requestedHolderRows: requested }, sources: [result.source, ...(valid && depositsKnown ?
      (depositComparison ?? state.creator_deposits?.evidence)?.sources ?? [] : []), ...(valid && ranked ? ranked.evidence.sources : [])],
    scopeComplete: false, factStatus: valid && rows.length ? 'FOUND' : 'UNKNOWN',
    coverage: result.source.error?.code === 'forbidden' || result.source.error?.code === 'unsupported' ? 'Unsupported' : result.source.error ? 'Failed' : 'Partial',
    limitations: ['The denominator for overlaps is the returned holder slice. The slice does not cover all holders.',
      'Overlaps are address matches with previously sampled evidence. They do not establish ownership or what an address held on the deposit date.',
      ...(!valid && !result.source.error ? ['Returned mint or rank identity could not be verified.'] : [])] });
  evidence.push(sliceEvidence);
  if (!valid || !rows.length) return { snapshot, top: null, topStatus: 'unknown', topEvidenceIds: [sliceEvidence.id] };
  const top = rows.toSorted((a, b) => a.rank - b.rank).map(row => {
    const proof = depositIds.get(row.address);
    const item = make({ entity: { mint, wallet: row.address }, observationWindow: null, scope: 'Provider-reported top-holder position',
      method: 'Preserve the provider rank, decimal token balance and percentage of total supply for this address.',
      fields: { holderRank: row.rank, holderTokenAmount: row.amount, holderSupplyPercentage: row.percentage },
      sources: [result.source], scopeComplete: row.amount !== null && row.percentage !== null,
      coverage: row.amount !== null && row.percentage !== null ? 'Sufficient' : 'Partial', factStatus: 'FOUND',
      limitations: ['This is one address from the provider snapshot. Wallet type and beneficial ownership were not inferred.'] });
    evidence.push(item);
    return { ...row, depositSender: depositsKnown ? Boolean(proof) : null,
      rankedTrader: ranked ? rankedAddresses.has(row.address) : null,
      evidenceIds: [item.id, ...(proof ?? []), ...(rankedAddresses.has(row.address) && ranked ? [ranked.evidence.id] : [])] };
  });
  return { snapshot, topStatus: 'returned', topEvidenceIds: [sliceEvidence.id],
    top: { updatedAt: slice?.last_updated_at ?? null, requested, rows: top, evidenceIds: [sliceEvidence.id] } };
}
