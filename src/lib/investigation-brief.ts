import type { Pattern, Report } from '../shared/contract.ts';

export type BriefAction = { kind: 'transactions'; signature: string } | { kind: 'wallet'; address: string } |
  { kind: 'timeline' } | { kind: 'evidence'; id: string };
type BriefPoint = { heading: string; text: string; evidenceIds: string[]; action?: BriefAction };
const patterns: Record<Pattern, string> = {
  H1_freeze_authority: 'a historical freeze', H2_liquidity_withdrawal: 'a creator-linked liquidity withdrawal',
  H3_coordinated_deposits: 'the deposit and trader pattern',
};

export function investigationBrief(report: Report): BriefPoint[] {
  const { verdict } = report;
  const byId = new Map(report.evidence.map(item => [item.id, item]));
  const citations = (ids: string[]) => [...new Set(ids)].filter(id => byId.has(id));
  const proof = report.transactions?.[0];
  const creator = report.creator;
  const timeline = report.timeline[0];
  const unresolved = report.hypotheses.filter(hypothesis => hypothesis.result === 'insufficient_evidence');
  const limitations = citations(unresolved.flatMap(hypothesis => hypothesis.evidenceIds));
  const verdictIds = citations(verdict.evidenceIds);
  let found: string;
  let meaning: string;
  switch (verdict.result) {
    case 'pattern_observed':
      found = verdict.pattern === 'H3_coordinated_deposits'
        ? 'Wallets made verified deposits to the address attributed to the creator. Creator signer participation and positive reported profit among matched traders were also observed.'
        : verdict.summary;
      meaning = verdict.pattern === 'H3_coordinated_deposits'
        ? 'The transfers and signatures connect specific addresses in the sampled transactions. The trader profit figure measures a separate provider-reported result.'
        : 'The cited observations met the investigation conditions for this pattern within the covered scope.';
      break;
    case 'not_observed':
      found = verdict.summary;
      meaning = 'This result applies to the checks and observation windows linked here. Activity outside them remains unresolved.';
      break;
    case 'insufficient_evidence':
      found = report.state === 'unavailable' ? 'The live investigation could not access the required source data.'
        : 'The available evidence could not settle every check.';
      meaning = 'An unresolved check leaves the pattern open. Use the cited coverage to see which conclusions the sources support.';
      break;
  }
  const next = proof ? { text: 'Open a verified deposit transaction to compare its payment instructions, signers and supporting evidence.',
    evidenceIds: proof.evidenceIds, action: { kind: 'transactions', signature: proof.signature } as const }
    : timeline ? { text: 'Open the timeline to compare the recorded events and the windows covered by their sources.',
      evidenceIds: timeline.evidenceIds, action: { kind: 'timeline' } as const }
    : creator ? { text: 'Inspect the provider-attributed creator wallet and its observed roles.',
      evidenceIds: creator.evidenceIds, action: { kind: 'wallet', address: creator.address } as const }
    : { text: 'Inspect the source coverage and check what data is available for this mint.', evidenceIds: verdictIds.slice(0, 2),
      action: verdictIds[0] ? { kind: 'evidence', id: verdictIds[0] } as const : undefined };
  return [
    { heading: 'What we found', text: found, evidenceIds: verdictIds },
    { heading: 'Why it matters', text: meaning, evidenceIds: verdictIds },
    { heading: 'What remains unknown', text: unresolved.length
      ? `The available sources did not resolve ${new Intl.ListFormat('en', { type: 'conjunction' }).format(unresolved.map(hypothesis => patterns[hypothesis.pattern]))}.`
      : report.state === 'unavailable' ? 'No live evidence was available for this run.' : 'The source windows leave activity outside the sampled scope unknown.',
    evidenceIds: limitations.length ? limitations : verdictIds },
    { heading: 'What to investigate next', ...next, evidenceIds: citations(next.evidenceIds) },
  ];
}
