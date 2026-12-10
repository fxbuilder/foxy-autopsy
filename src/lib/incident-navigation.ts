import type { Report } from '../shared/contract.ts';
import type { IncidentReference } from '../shared/forensics.ts';

export function resolveIncidentTarget(report: Pick<Report, 'capital' | 'liquidity'>, reference: IncidentReference) {
  if (reference.kind === 'capital_transaction') {
    const transaction = report.capital?.transactions.find(item => item.signature === reference.id);
    return transaction ? { tab: 'capital' as const, id: transaction.signature, anchor: 'capital-flow-heading' } : null;
  }
  const event = report.liquidity?.events.find(item => item.id === reference.id);
  return event ? { tab: 'liquidity' as const, id: event.id, anchor: 'liquidity-event-' + event.id } : null;
}
