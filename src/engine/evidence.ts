import Decimal from 'decimal.js';
import type { EvidenceItem, Fields, Report } from '../shared/contract.ts';
import { validFindings, validHypothesis } from '../shared/findings-validation.ts';

const Exact = Decimal.clone({ precision: 1600, toExpNeg: -1600, toExpPos: 1600 });
export const exact = (value: string) => new Exact(value);

export function sum(values: Iterable<string>): string {
  let total = exact('0');
  for (const amount of values) total = total.plus(amount);
  return total.toFixed();
}

export function evidenceFactory(runId: string) {
  let nextId = 0;
  return (item: Omit<EvidenceItem, 'id'>): EvidenceItem => {
    if (item.factStatus === 'ABSENT' && (item.coverage !== 'Sufficient' || !item.scopeComplete || item.sources.some(source => source.error))) {
      throw new Error('Absence requires complete coverage of its declared scope');
    }
    if (item.factStatus !== 'UNKNOWN' && (item.coverage === 'Failed' || item.coverage === 'Unsupported')) {
      throw new Error('Unavailable sources cannot establish facts');
    }
    if (item.factStatus !== 'UNKNOWN' && !item.sources.some(source => !source.error)) throw new Error('Successful evidence source required');
    return { ...item, id: `${runId}:${++nextId}` };
  };
}

export type EvidenceFactory = ReturnType<typeof evidenceFactory>;

// Narrative templates accept numbers only through named evidence fields.
export function evidenceText(template: string, fields: Fields = {}): string {
  if (/\d/.test(template)) throw new Error('Use evidence placeholders for numerical claims');
  return template.replace(/\{([a-zA-Z_]+)\}/g, (_, field: string) => {
    const value = fields[field];
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value))) {
      throw new Error('Expected a verified numeric field');
    }
    return String(value);
  });
}

export function validateReport(report: Report): Report {
  if (!report.hypotheses.every(validHypothesis) || !report.trace.every(step => step.revisions.every(validHypothesis))) throw new Error('Invalid hypothesis evaluation');
  if (report.findings && !validFindings(report.findings, report.evidence)) throw new Error('Invalid material findings');
  const byId = new Map(report.evidence.map(item => [item.id, item]));
  if (byId.size !== report.evidence.length) throw new Error('Duplicate evidence ID');
  if (report.trace.some(step => step.basisEvidenceIds?.some(id => !byId.has(id))) ||
    report.meta.objectives?.some(objective => objective.evidenceIds.some(id => !byId.has(id)))) throw new Error('Unknown scheduler evidence ID');
  const claims = [report.verdict, ...report.hypotheses, ...report.graph.nodes, ...report.graph.edges,
    ...report.timeline, ...report.trace, ...(report.pool ? [report.pool] : []), ...(report.creator ? [report.creator] : []),
    ...(report.transactions ?? []).flatMap(tx => [tx, ...tx.deposits]),
    ...(report.liquidity ? [report.liquidity, ...report.liquidity.events] : []),
    ...(report.capital ? [report.capital, ...report.capital.transfers, ...report.capital.transactions,
      report.capital.overlap.rankedTraders, report.capital.overlap.currentHolders] : []),
    ...(report.holders ? [{ evidenceIds: report.holders.topEvidenceIds }, ...(report.holders.snapshot ? [report.holders.snapshot] : []),
      ...(report.holders.top ? [report.holders.top, ...report.holders.top.rows] : [])] : [])];
  for (const claim of claims) {
    for (const id of claim.evidenceIds) if (!byId.has(id)) throw new Error('Missing evidence reference');
  }
  for (const event of report.liquidity?.events ?? []) {
    if (event.dexOperationVerification !== 'pumpswap_withdraw') continue;
    const cited = event.evidenceIds.map(id => byId.get(id)!).filter(item => item.entity.tx === event.signature &&
      item.entity.pool === event.pool && item.fields.eventId === event.id && item.factStatus === 'FOUND' && item.scopeComplete);
    const rpc = cited.find(item => item.fields.operation === 'pumpswap_withdraw' && item.fields.executionSucceeded === true &&
      item.sources.some(s => s.provider === 'solana_rpc' && !s.error && s.endpoint === 'getTransaction' &&
        s.params.signature === event.signature && s.params.commitment === 'finalized'));
    if (!rpc || report.liquidity?.dex !== 'pumpswap' || event.transactionConfirmation !== 'finalized_success' ||
        !cited.some(item => item.fields.kind === 'remove' && item.sources.some(s => s.provider === 'coingecko' && !s.error)) ||
        !report.timeline.some(marker => marker.reference?.kind === 'liquidity_event' && marker.reference.id === event.id &&
          marker.evidenceIds.includes(rpc.id))) throw new Error('Missing withdrawal proof');
  }
  for (const marker of report.timeline) {
    const ref = marker.reference;
    if (!ref) continue;
    const target = ref.kind === 'capital_transaction' ? report.capital?.transactions.find(item => item.signature === ref.id) :
      report.liquidity?.events.find(item => item.id === ref.id);
    if (!target || !marker.evidenceIds.every(id => target.evidenceIds.includes(id))) throw new Error('Unlinked incident reference');
  }
  const numberTokens = report.verdict.summary.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  const supported = report.verdict.evidenceIds.flatMap(id => Object.values(byId.get(id)!.fields));
  for (const token of numberTokens) {
    if (!supported.some(field => String(field) === token.replaceAll(',', ''))) throw new Error('Untraceable number');
  }
  return report;
}
