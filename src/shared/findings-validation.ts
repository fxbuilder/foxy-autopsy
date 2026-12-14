import { findingKinds, findingVerifications, hypothesisAvailability } from './contract.ts';
import type { EvidenceItem, Finding, FindingsUpdate, Hypothesis } from './contract.ts';
import { isSolanaAddress, isSolanaSignature } from './solana.ts';
import { liquidityPageLimit, maxLiquidityPageSize, removalEventScope } from './forensics.ts';

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value));
const windowValue = (value: unknown) => value === null || (record(value) && date(value.from) && date(value.to));
const member = <T extends string>(values: readonly T[], value: unknown): value is T => values.some(candidate => candidate === value);
const provider = (value: unknown) => value === 'coingecko' || value === 'solana_rpc';

export function validHypothesis(value: unknown): value is Hypothesis {
  return record(value) && member(['H1_freeze_authority', 'H2_liquidity_withdrawal', 'H3_coordinated_deposits'], value.pattern) &&
    member(['pattern_observed', 'not_observed', 'insufficient_evidence'], value.result) && text(value.reason) && strings(value.evidenceIds) &&
    (value.availability === undefined || member(hypothesisAvailability, value.availability)) &&
    ((value.availability !== 'unsupported' && value.availability !== 'not_applicable') || value.result === 'insufficient_evidence');
}

function validEvidence(value: unknown): value is EvidenceItem {
  return record(value) && text(value.id) && record(value.entity) && text(value.entity.mint) && isSolanaAddress(value.entity.mint) &&
    windowValue(value.observationWindow) && text(value.scope) && typeof value.scopeComplete === 'boolean' && text(value.method) &&
    member(['Sufficient', 'Partial', 'Unsupported', 'Failed'], value.coverage) && member(['FOUND', 'ABSENT', 'UNKNOWN'], value.factStatus) &&
    record(value.fields) && Object.values(value.fields).every(field => field === null || typeof field === 'string' ||
      (typeof field === 'number' && Number.isFinite(field)) || typeof field === 'boolean' || strings(field)) && strings(value.limitations) &&
    Array.isArray(value.sources) && value.sources.every(source => record(source) && provider(source.provider) && text(source.endpoint) &&
      date(source.retrievedAt) && record(source.params) && typeof source.cached === 'boolean' &&
      (source.error === undefined || (record(source.error) && text(source.error.code))));
}

function validFinding(value: unknown, evidence: ReadonlyMap<string, Record<string, unknown>>): value is Finding {
  if (!record(value) || !text(value.id) || !member(findingKinds, value.kind) || !member(findingVerifications, value.verification) ||
    !text(value.title) || !text(value.explanation) || !text(value.scope) || !windowValue(value.window) || !strings(value.limitations) ||
    !Array.isArray(value.sources) || !value.sources.every(provider) || !strings(value.evidenceIds) || !value.evidenceIds.length || !record(value.action)) return false;
  const citations = value.evidenceIds.map(id => evidence.get(id));
  if (citations.some(item => !item)) return false;
  switch (value.action.kind) {
    case 'evidence': return text(value.action.id) && value.evidenceIds.includes(value.action.id);
    case 'transaction': {
      const signature = value.action.signature;
      return text(signature) && isSolanaSignature(signature) && citations.some(item => item?.tx === signature);
    }
    case 'holders': return value.kind === 'holder_concentration';
    default: return false;
  }
}

export function validFindings(findings: unknown, evidence: unknown[]): findings is Finding[] {
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of evidence) if (record(item) && text(item.id) && record(item.entity)) byId.set(item.id, item.entity);
  return Array.isArray(findings) && findings.length <= 12 && findings.every(finding => validFinding(finding, byId)) &&
    new Set(findings.map(finding => finding.id)).size === findings.length;
}

const generalEvidenceLimit = 16;
// Reserve separate, bounded space for individual feed receipts. The RPC proof still counts
// towards the ordinary limit. Only receipts tied to this same pool and finding qualify.
function withinReceiptLimit(items: EvidenceItem[], findings: Finding[]) {
  if (items.length <= generalEvidenceLimit) return true;
  const ids = new Set(findings.find(f => f.kind === 'liquidity_removal')?.evidenceIds);
  const feed = items.find(item => ids.has(item.id) && item.scope.startsWith('Removal events within'));
  if (!feed?.entity.pool || !isSolanaAddress(feed.entity.pool)) return false;
  const rows = items.filter(item => item.scope === removalEventScope);
  const counts = new Map<number, number>();
  return items.length - rows.length <= generalEvidenceLimit && rows.length === feed.fields.observedRemovalCount &&
    new Set(rows.map(item => item.fields.eventId)).size === rows.length && rows.every(item => {
      const [source] = item.sources;
      const page = source?.page;
      if (!Number.isSafeInteger(page) || !page || page < 1 || page > liquidityPageLimit) return false;
      const count = (counts.get(page) ?? 0) + 1;
      counts.set(page, count);
      return count <= maxLiquidityPageSize && ids.has(item.id) && item.entity.pool === feed.entity.pool &&
        item.entity.mint === feed.entity.mint && text(item.entity.tx) && isSolanaSignature(item.entity.tx) &&
        item.factStatus === 'FOUND' && item.scopeComplete && item.fields.kind === 'remove' && text(item.fields.eventId) &&
        item.sources.length === 1 && source.provider === 'coingecko' && !source.error &&
        source.endpoint === '/onchain/networks/solana/pools/' + feed.entity.pool + '/liquidity_events';
    });
}

export function validFindingsUpdate(value: unknown): value is FindingsUpdate {
  return record(value) && Array.isArray(value.evidence) &&
    value.evidence.length <= generalEvidenceLimit + liquidityPageLimit * maxLiquidityPageSize && value.evidence.every(validEvidence) &&
    validFindings(value.findings, value.evidence) && new Set(value.evidence.map(item => item.id)).size === value.evidence.length &&
    withinReceiptLimit(value.evidence, value.findings) &&
    value.evidence.every(item => (value.findings as Finding[]).some(finding => finding.evidenceIds.includes(item.id)));
}
