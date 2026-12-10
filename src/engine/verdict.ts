import type { EvidenceItem, Hypothesis, Report, StopReason } from '../shared/contract.ts';

export const excludedCheck = (hypothesis: Hypothesis) => hypothesis.availability === 'unsupported' || hypothesis.availability === 'not_applicable';
const successful = (item: EvidenceItem | undefined) => item?.sources.some(source => !source.error) ?? false;

export function liquidityCheck(metadata?: EvidenceItem, feed?: EvidenceItem, events: readonly EvidenceItem[] = []): Hypothesis {
  const common = { pattern: 'H2_liquidity_withdrawal' as const, result: 'insufficient_evidence' as const };
  const ids = feed ? [feed.id] : [];
  // The liquidity adapter emits unsupported + 400 only for the explicit network/DEX coverage response.
  // A generic 400, 404, forbidden response, or interrupted pagination does not establish capability.
  if (feed?.coverage === 'Unsupported' && feed.factStatus === 'UNKNOWN' && feed.sources.length && feed.sources.every(source =>
    source.provider === 'coingecko' && source.endpoint.endsWith('/liquidity_events') && source.error?.code === 'unsupported' && source.error.http === 400)) {
    return { ...common, availability: 'unsupported', evidenceIds: ids,
      reason: 'The provider explicitly reports no liquidity-event coverage for this pool’s network or DEX. Removal activity in the declared window remains unknown.' };
  }
  if (feed?.factStatus === 'ABSENT' && feed.scopeComplete && feed.coverage === 'Sufficient' && successful(feed) &&
    feed.sources.every(source => !source.error) && feed.observationWindow) {
    return { ...common, availability: 'supported', result: 'not_observed', evidenceIds: ids,
      reason: 'The exhausted indexed liquidity feed returned no removals in the declared window.' };
  }
  const removals = events.filter(item => item.factStatus === 'FOUND' && item.fields.kind === 'remove' &&
    item.entity.pool === feed?.entity.pool && item.sources.some(source => source.provider === 'coingecko' && !source.error));
  if (feed?.factStatus === 'FOUND' && removals.length) return { ...common, availability: 'supported', result: 'pattern_observed',
    evidenceIds: [...new Set([...ids, ...removals.map(item => item.id)])],
    reason: 'CoinGecko indexed liquidity removals for the selected pool in the observed window. Creator responsibility and DEX operation semantics are unverified.' };
  if (!feed && metadata?.factStatus === 'FOUND' && metadata.scopeComplete && successful(metadata) &&
    metadata.fields.migrationCompleted === false && metadata.fields.migrationDestinationPool === null) {
    return { ...common, availability: 'not_applicable', evidenceIds: [metadata.id],
      reason: 'The provider identifies an ungraduated launchpad token with no migration destination at retrieval. The migration-destination check does not apply to that snapshot.' };
  }
  const unconfirmedDex = Array.isArray(feed?.fields.coverageIssues) && feed.fields.coverageIssues.includes('dex_outside_documentation');
  return { ...common, availability: successful(feed) && !unconfirmedDex ? 'supported' : 'unknown', evidenceIds: ids,
    reason: 'The available provider feed does not resolve liquidity removals in the selected pool and window.' };
}

export function resolveVerdict(hypotheses: Hypothesis[], core: {
  metadata?: EvidenceItem; venue?: EvidenceItem; deposits?: EvidenceItem; stop: StopReason;
}): Report['verdict'] {
  const included = hypotheses.filter(hypothesis => !excludedCheck(hypothesis));
  const observed = included.find(hypothesis => hypothesis.pattern === 'H3_coordinated_deposits' && hypothesis.result === 'pattern_observed') ??
    included.find(hypothesis => hypothesis.result === 'pattern_observed');
  if (observed) return { result: observed.result, pattern: observed.pattern, summary: observed.reason, evidenceIds: observed.evidenceIds };

  const { metadata, venue, deposits, stop } = core;
  const eligibleCore = (stop === 'converged' || stop === 'no_progress') &&
    metadata?.factStatus === 'FOUND' && metadata.scopeComplete && successful(metadata) &&
    venue?.factStatus === 'FOUND' && Boolean(venue.entity.pool) && typeof venue.fields.indexedPoolCreatedAt === 'string' && successful(venue) &&
    deposits?.factStatus !== 'UNKNOWN' && deposits?.scopeComplete && deposits.coverage === 'Sufficient' &&
    Boolean(deposits.observationWindow) && deposits.sources.length > 0 && deposits.sources.every(source => !source.error) &&
    deposits.entity.mint === metadata.entity.mint && deposits.entity.mint === venue.entity.mint;
  const negative = eligibleCore && included.some(check => check.pattern === 'H1_freeze_authority') &&
    included.some(check => check.pattern === 'H3_coordinated_deposits') &&
    included.every(check => check.result === 'not_observed' && check.availability === 'supported' && check.evidenceIds.length > 0);
  const evidenceIds = [...new Set(hypotheses.flatMap(check => check.evidenceIds))];
  if (negative) return { result: 'not_observed', pattern: 'H4_none_matched', evidenceIds,
    summary: hypotheses.some(excludedCheck)
      ? 'No defined pattern was observed within the supported checks and declared scope. Excluded checks remain unresolved or do not apply to that scope.'
      : 'No defined pattern was observed in the covered scope.' };
  return { result: 'insufficient_evidence', pattern: null, evidenceIds,
    summary: 'Some applicable hypothesis conditions could not be resolved in the available evidence.' };
}
