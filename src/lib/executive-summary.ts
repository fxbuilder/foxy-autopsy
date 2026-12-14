import { buildCapitalReconstruction, type AssetCapitalSummary } from './capital-flow.ts';
import { displayedIncidentMetrics } from './lifecycle-client.ts';
import { buildLiquidityIntelligence } from './liquidity.ts';
import type { Finding, Report, SchedulerObjective } from '../shared/contract.ts';
import { buildFindings } from '../shared/findings.ts';
import type { IncidentMetrics } from '../shared/forensics.ts';
import type { Lifecycle } from '../shared/lifecycle.ts';

export type ExecutiveFindingCard = {
  finding: Finding;
  observed: string;
  whyItMatters: string;
  verificationNote: string;
  inspectLabel: string;
};

export type ExecutiveSummaryModel = {
  capital: {
    status: 'verified' | 'none_verified' | 'unavailable';
    assets: AssetCapitalSummary[];
    totalTransactions: number;
    totalTransfers: number;
    evidenceIds: string[];
  };
  holders: {
    top10Percent: string | null;
    holderCount: number | null;
    evidenceIds: string[];
  };
  liquidity: {
    status: 'observed' | 'absent' | 'unsupported' | 'not_applicable' | 'failed' | 'unknown';
    removalCount: number | null;
    verifiedCount: number;
    volumeUsd: string | null;
    evidenceIds: string[];
  };
  lifecycleDrawdown: {
    available: boolean;
    drawdown: IncidentMetrics['drawdown'];
    sample: IncidentMetrics['sample'] | null;
  };
  coverage: {
    sufficientEvidence: number;
    totalEvidence: number;
    unresolvedObjectives: SchedulerObjective[];
    gapCount: number;
  };
  topFindings: ExecutiveFindingCard[];
  allMaterialFindings: Finding[];
  coverageGaps: Finding[];
};

const FINDING_PRIORITY: Record<Finding['kind'], number> = {
  source_discrepancy: 1,
  verified_deposit: 2,
  multi_signer: 3,
  ranked_overlap: 4,
  liquidity_removal: 5,
  token_capability: 6,
  mint_authority: 7,
  freeze_authority: 8,
  holder_concentration: 9,
  token_verification: 10,
  evidence_gap: 99,
};

function whyFindingMatters(finding: Finding): string {
  switch (finding.kind) {
    case 'source_discrepancy':
      return 'Provider metadata and finalized Solana RPC state disagree on token control authorities; both observations are preserved because observation order is unknown.';
    case 'verified_deposit':
      return 'Finalized Solana instructions independently confirm inbound asset transfers to the attributed creator address within the pool window. Outflows and purpose remain unresolved.';
    case 'multi_signer':
      return 'Multiple distinct keys co-signed a finalized deposit transaction with the attributed creator. Co-signing proves transaction participation only, not shared custody or ownership.';
    case 'ranked_overlap':
      return 'Wallets that sent verified creator deposits also appear in the provider-reported positive-PnL trader slice. Provider PnL is kept separate from transfer proceeds and cash flow.';
    case 'liquidity_removal':
      if (finding.verification === 'cross_referenced') return 'The selected withdrawal matches a finalized LP burn and both pool vault debits. Other reported events and creator responsibility remain unverified.';
      return 'Provider-indexed liquidity removals occurred in the declared pool window. Indexed records do not independently verify native DEX semantics, creator attribution, or price causation.';
    case 'token_capability':
      return 'Token-2022 extensions configured on finalized mint state can alter transfer fees, delegation, hooks, or account defaults. Configuration alone does not prove historical exercise.';
    case 'mint_authority':
      return 'An active mint authority allows additional token supply to be issued while retained. Past issuance or authority changes require separate historical evidence.';
    case 'freeze_authority':
      return 'An active freeze authority allows token accounts for this mint to be frozen while retained. Historical freezes or revocations remain outside this snapshot.';
    case 'holder_concentration':
      return 'Current provider-reported supply concentration summarizes distribution across top addresses. Concentration describes individual accounts and never proves common ownership.';
    case 'token_verification':
      return 'Finalized Solana RPC independently verified the mint account program, authorities, and supply state at the recorded slot.';
    case 'evidence_gap':
      return 'An incomplete, unsupported, or failed source leaves this scope open and cannot be treated as proof of absence.';
  }
}

function verificationSummary(finding: Finding): string {
  const sources = finding.sources.map(s => (s === 'coingecko' ? 'CoinGecko' : 'Solana RPC')).join(' + ');
  switch (finding.verification) {
    case 'rpc_verified':
      return `Verified directly from finalized ${sources || 'Solana RPC'} state.`;
    case 'cross_referenced':
      return `Cross-referenced across ${sources || 'CoinGecko + Solana RPC'}.`;
    case 'provider_reported':
      if (finding.kind === 'liquidity_removal') return 'CoinGecko indexed the removal. Independent operation proof remains unresolved.';
      return `Reported by ${sources || 'CoinGecko'} indexing (not independently RPC-verified).`;
    case 'coverage_gap':
      return `Coverage gap from ${sources || 'upstream source'}; unresolved within current scope.`;
  }
}

function inspectActionLabel(finding: Finding): string {
  if (finding.action.kind === 'transaction') return 'Inspect Capital Flow';
  if (finding.action.kind === 'holders') return 'Inspect Holders';
  if (finding.kind === 'liquidity_removal') return 'Inspect Liquidity';
  return 'Inspect Evidence';
}

export function buildExecutiveSummary(
  report: Report,
  isSynthetic: boolean,
  loadedLifecycle: Lifecycle | null,
): ExecutiveSummaryModel {
  const capitalModel = buildCapitalReconstruction(report);
  const liquidityModel = buildLiquidityIntelligence(report);
  const findings = report.findings ?? buildFindings(report.evidence, report.hypotheses, true).findings;
  const material = findings.filter(f => f.verification !== 'coverage_gap');
  const gaps = findings.filter(f => f.verification === 'coverage_gap');

  const tokenEvidence = report.evidence.find(item => item.scope.startsWith('Provider token identity'));
  const top10Percent =
    report.holders?.snapshot?.distribution.top_10 ??
    (typeof tokenEvidence?.fields.top10SupplyPercentage === 'string'
      ? tokenEvidence.fields.top10SupplyPercentage
      : null);
  const holderCount = report.holders?.snapshot?.count ?? null;
  const holderEvidenceIds = report.holders?.snapshot?.evidenceIds ?? (tokenEvidence ? [tokenEvidence.id] : []);

  const capitalStatus: ExecutiveSummaryModel['capital']['status'] =
    capitalModel.assets.length > 0
      ? 'verified'
      : capitalModel.basis === 'unavailable' || capitalModel.inboundCoverage === 'unknown'
        ? 'unavailable'
        : 'none_verified';

  let liquidityStatus: ExecutiveSummaryModel['liquidity']['status'] = 'unknown';
  if (liquidityModel.factStatus === 'FOUND') liquidityStatus = 'observed';
  else if (liquidityModel.factStatus === 'ABSENT') liquidityStatus = 'absent';
  else if (liquidityModel.supportState === 'unsupported') liquidityStatus = 'unsupported';
  else if (liquidityModel.supportState === 'not_applicable') liquidityStatus = 'not_applicable';
  else if (liquidityModel.supportState === 'failed') liquidityStatus = 'failed';

  const lifecycleAuthorized =
    loadedLifecycle !== null &&
    loadedLifecycle.reportId === report.id &&
    loadedLifecycle.mint === report.mint &&
    (loadedLifecycle.state === 'completed' || loadedLifecycle.state === 'partial');
  const lifecycleMetrics = lifecycleAuthorized ? displayedIncidentMetrics(loadedLifecycle, isSynthetic) : null;

  const sortedMaterial = [...material].sort(
    (a, b) => (FINDING_PRIORITY[a.kind] ?? 50) - (FINDING_PRIORITY[b.kind] ?? 50),
  );

  const topFindings: ExecutiveFindingCard[] = sortedMaterial.slice(0, 4).map(finding => ({
    finding,
    observed: finding.explanation,
    whyItMatters: whyFindingMatters(finding),
    verificationNote: verificationSummary(finding),
    inspectLabel: inspectActionLabel(finding),
  }));

  const sufficientEvidence = report.evidence.filter(e => e.coverage === 'Sufficient').length;
  const unresolvedObjectives = report.meta.objectives?.filter(obj => obj.status === 'unresolved') ?? [];

  return {
    capital: {
      status: capitalStatus,
      assets: capitalModel.assets,
      totalTransactions: capitalModel.totalTransactions,
      totalTransfers: capitalModel.totalTransfers,
      evidenceIds: capitalModel.aggregateEvidenceIds.length
        ? capitalModel.aggregateEvidenceIds
        : capitalModel.assets.flatMap(a => a.evidenceIds).slice(0, 4),
    },
    holders: {
      top10Percent,
      holderCount,
      evidenceIds: holderEvidenceIds,
    },
    liquidity: {
      status: liquidityStatus,
      removalCount: liquidityModel.observedRemovalCount,
      verifiedCount: liquidityModel.verifiedCount,
      volumeUsd: liquidityModel.observedRemovalVolumeUsd,
      evidenceIds: [
        ...(liquidityModel.evidenceId ? [liquidityModel.evidenceId] : []),
        ...liquidityModel.poolEvidenceIds,
        ...liquidityModel.events.flatMap(event => event.evidenceIds),
      ],
    },
    lifecycleDrawdown: {
      available: Boolean(lifecycleAuthorized && lifecycleMetrics),
      drawdown: lifecycleMetrics?.drawdown ?? null,
      sample: lifecycleMetrics?.sample ?? null,
    },
    coverage: {
      sufficientEvidence,
      totalEvidence: report.evidence.length,
      unresolvedObjectives,
      gapCount: gaps.length,
    },
    topFindings,
    allMaterialFindings: material,
    coverageGaps: gaps,
  };
}
