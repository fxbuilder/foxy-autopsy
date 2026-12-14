import type { ProfileId } from './profiles.ts';
import type { CapitalReconstruction, IncidentReference, LiquidityIntelligence } from './forensics.ts';

export type Coverage = 'Sufficient' | 'Partial' | 'Unsupported' | 'Failed';
export type FactStatus = 'FOUND' | 'ABSENT' | 'UNKNOWN';
export type Window = { from: string; to: string };
export type Entity = { mint: string; pool?: string; wallet?: string; tx?: string };
export type Fields = Record<string, string | number | boolean | null | readonly string[]>;
export type SourceError = 'credentials_missing' | 'unauthorized' | 'forbidden' | 'unsupported' |
  'rate_limited' | 'http_error' | 'timeout' | 'network_error' | 'schema_mismatch' |
  'request_budget' | 'daily_budget' | 'quota_exhausted' | 'quota_unavailable' |
  'invalid_window' | 'invalid_parameters' | 'invalid_cursor' | 'rpc_error' | 'body_too_large' | 'access_expired';
export type Source = {
  provider: 'coingecko' | 'solana_rpc';
  endpoint: string;
  origin?: string;
  params: Record<string, string | number | boolean>;
  retrievedAt: string;
  digest?: string;
  cached: boolean;
  coalesced?: boolean;
  page?: number;
  error?: { code: SourceError; http?: number; retryAt?: string };
};
export type EvidenceItem = {
  id: string;
  entity: Entity;
  observationWindow: Window | null;
  scope: string;
  scopeComplete: boolean;
  coverage: Coverage;
  factStatus: FactStatus;
  method: string;
  fields: Fields;
  limitations: string[];
  sources: Source[];
};
export type Pattern = 'H1_freeze_authority' | 'H2_liquidity_withdrawal' | 'H3_coordinated_deposits';
export type Verdict = 'pattern_observed' | 'not_observed' | 'insufficient_evidence';
export const hypothesisAvailability = ['supported', 'unsupported', 'not_applicable', 'unknown'] as const;
export type HypothesisAvailability = typeof hypothesisAvailability[number];
export type Hypothesis = { pattern: Pattern; result: Verdict; availability?: HypothesisAvailability; reason: string; evidenceIds: string[] };
export const findingKinds = ['mint_authority', 'freeze_authority', 'verified_deposit', 'multi_signer', 'ranked_overlap', 'holder_concentration', 'evidence_gap',
  'token_verification', 'token_capability', 'source_discrepancy', 'liquidity_removal'] as const;
export const findingVerifications = ['provider_reported', 'rpc_verified', 'cross_referenced', 'coverage_gap'] as const;
export type FindingAction = { kind: 'evidence'; id: string } | { kind: 'transaction'; signature: string } | { kind: 'holders' };
export type Finding = {
  id: string; kind: typeof findingKinds[number]; title: string; explanation: string;
  scope: string; window: Window | null; sources: Source['provider'][];
  verification: typeof findingVerifications[number]; limitations: string[];
  evidenceIds: string[]; action: FindingAction;
};
export type FindingsUpdate = { findings: Finding[]; evidence: EvidenceItem[] };
export type Tool = 'token_metadata' | 'indexed_pools' | 'launch_tape' | 'creator_pnl' | 'creator_deposits' |
  'ranked_traders' | 'transaction_verification' | 'liquidity_events' | 'mint_verification' | 'withdrawal_verification';
export type TraceStep = {
  step: number; tool: Tool; gap: string; reason: string;
  basisEvidenceIds?: string[];
  outcome: 'new_evidence' | 'no_change' | 'error'; evidenceIds: string[];
  revisions: Hypothesis[];
};
export type SchedulerObjective = {
  tool: Tool;
  status: 'resolved' | 'unresolved';
  reason: 'scoped_result' | 'incomplete_evidence' | 'prerequisite_unresolved' | 'evidence_gate' |
    'provider_unavailable' | 'request_budget' | 'step_budget' | 'deadline';
  evidenceIds: string[];
};
export type Edge = {
  from: string; to: string;
  kind: 'deposited_to_creator_in_tx' | 'cosigned_with_creator' | 'same_slot_as' | 'appears_in_multiple_deposit_txs';
  transactionSignatures: string[]; evidenceIds: string[];
};
export type TimelineRecord = {
  at: string; kind: 'indexed_pool_created' | 'first_observed_buy' | 'first_observed_sell' |
  'verified_creator_deposit' | 'observed_liquidity_removal' | 'observed_price_drawdown'; evidenceIds: string[]; reference?: IncidentReference;
};
export type WalletRole = 'creator_address' | 'early_buyer' | 'high_pnl_trader' | 'creator_linked_deposit_wallet';
export type WalletNode = { address: string; roles: WalletRole[]; evidenceIds: string[] };
export type StopReason = 'converged' | 'no_progress' | 'step_budget' | 'request_budget' | 'deadline' | 'provider_unavailable';
export type InvestigationState = 'running' | 'completed' | 'partial' | 'unavailable';
export const dataAttribution = { label: 'Data provided by CoinGecko', href: 'https://www.coingecko.com/en/api' } as const;
export const onchainAttributionLabel = dataAttribution.label;

export type HolderIntelligence = {
  snapshot: { count: number | null; updatedAt: string | null; distribution: Record<'top_10' | '11_20' | '21_40' | 'rest', string | null>;
    reportedTotal: string | null; evidenceIds: string[] } | null;
  top: { updatedAt: string | null; requested: number; evidenceIds: string[]; rows: { address: string; rank: number;
    amount: string | null; percentage: string | null; depositSender: boolean | null; rankedTrader: boolean | null; evidenceIds: string[] }[] } | null;
  topStatus: 'returned' | 'unknown' | 'skipped';
  topEvidenceIds: string[];
};
export type VerifiedTransaction = {
  signature: string; slot: number; at: string; feePayer: string; signers: string[]; evidenceIds: string[];
  deposits: { instruction: string; sender: string; recipient: string; asset: string; rawAmount: string; decimals: number | null;
    sourceAccount?: string; destinationAccount?: string; rankedTrader: boolean | null; evidenceIds: string[] }[];
};

export type Report = {
  id: string; contractVersion: '1'; state: Exclude<InvestigationState, 'running'>;
  mint: string; symbol: string | null;
  pool: { address: string; dex: string; liveness: 'active' | 'inactive' | 'unknown'; evidenceIds: string[] } | null;
  creator: { address: string; evidenceIds: string[] } | null;
  verdict: { result: Verdict; pattern: Pattern | 'H4_none_matched' | null; summary: string; evidenceIds: string[] };
  hypotheses: Hypothesis[]; evidence: EvidenceItem[]; timeline: TimelineRecord[];
  findings?: Finding[];
  graph: { nodes: WalletNode[]; edges: Edge[] };
  holders?: HolderIntelligence;
  transactions?: VerifiedTransaction[];
  liquidity?: LiquidityIntelligence;
  capital?: CapitalReconstruction;
  trace: TraceStep[]; limitations: string[];
  attribution: typeof dataAttribution;
  meta: { generatedAt: string; methodVersion: string; stopReason: StopReason; coingeckoRequests: number; rpcRequests: number;
    profile?: ProfileId; objectives?: SchedulerObjective[] };
};
export type ApiErrorCode = 'invalid_mint' | 'invalid_request' | 'busy' | 'rate_limited' | 'internal_error' |
  'client_unverified' | 'public_unavailable' | 'agreement_required' | 'legal_not_adopted';
export type ApiError = { code: ApiErrorCode; message: string };
export type InvestigationEvent =
  | { type: 'started'; id: string; mint: string; state: 'running'; profile?: ProfileId }
  | { type: 'tool_started'; id: string; step: number; tool: Tool; gap: string; reason: string; basisEvidenceIds?: string[] }
  | { type: 'step'; id: string; trace: TraceStep }
  | { type: 'findings'; id: string; phase: 'provisional'; update: FindingsUpdate }
  | { type: 'report'; id: string; report: Report }
  | { type: 'error'; error: ApiError };
