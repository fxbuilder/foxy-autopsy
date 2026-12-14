import type { Window } from './contract.ts';

export const liquidityPageLimit = 2;
export const maxLiquidityPageSize = 50;
export const removalEventScope = 'Provider-indexed pool liquidity removal event';

export type LiquidityIssue = 'dex_outside_documentation' | 'history_unavailable' | 'invalid_parameters' | 'invalid_cursor' |
  'unsupported' | 'provider_failure' | 'incomplete_pagination' | 'malformed_rows' | 'conflicting_event_ids' | 'filtered_rows';
export type LiquidityEvent = {
  id: string; kind: 'add' | 'remove'; pool: string; signature: string; blockNumber: number | null; at: string;
  reportedSender: string | null; baseMint: string | null; quoteMint: string | null;
  baseAmount: string | null; quoteAmount: string | null; basePriceUsd: string | null; quotePriceUsd: string | null; volumeUsd: string | null;
  page: number; verification: 'provider_reported'; transactionConfirmation: 'finalized_success' | 'unverified';
  dexOperationVerification: 'unverified' | 'pumpswap_withdraw'; evidenceIds: string[];
};
export type LiquidityIntelligence = {
  network: 'solana'; pool: string; dex: string; window: Window; historyFrom: string;
  coverage: { status: 'complete' | 'partial' | 'unsupported' | 'unavailable'; issues: LiquidityIssue[];
    pagesRead: number; attemptedPages: number; terminalCursor: boolean; returnedRows: number; excludedRows: number };
  events: LiquidityEvent[]; observedRemovalVolumeUsd: string | null; evidenceIds: string[];
};

export type CapitalTransfer = {
  id: string; signature: string; instruction: string; at: string; slot: number;
  sender: string; recipient: string; sourceAccount: string | null; destinationAccount: string | null;
  asset: string; rawAmount: string; decimals: number | null; verification: 'finalized_parsed_transfer'; evidenceIds: string[];
};
export type CapitalTransaction = {
  signature: string; at: string; slot: number; signers: string[]; feePayer: string; transferIds: string[]; evidenceIds: string[];
};
export type CapitalOverlap = { matched: number | null; verifiedSenderCount: number; returnedWalletCount: number | null; evidenceIds: string[] };
export type CapitalReconstruction = {
  creator: string; window: Window; inboundCoverage: 'complete_indexed_candidates' | 'partial' | 'unknown';
  outboundCoverage: 'unknown'; conflictsExcluded: number;
  counts: { verifiedSenders: number; transactions: number; transferInstructions: number; multiSignerTransactions: number };
  assets: { asset: string; kind: 'native_sol' | 'spl_mint'; decimals: number | null; inflowRaw: string;
    outflowRaw: string | null; grossRaw: string; netRaw: string | null;
    wallets: { address: string; contributionRaw: string; transferIds: string[] }[] }[];
  overlap: { rankedTraders: CapitalOverlap; currentHolders: CapitalOverlap };
  transfers: CapitalTransfer[]; transactions: CapitalTransaction[]; evidenceIds: string[];
};

export type IncidentReference = { kind: 'liquidity_event' | 'capital_transaction'; id: string };
export type IncidentMetrics = {
  sample: 'complete' | 'partial'; returnPercent: string | null;
  start: { at: string; price: string } | null; end: { at: string; price: string } | null;
  high: { at: string; price: string } | null; low: { at: string; price: string } | null;
  drawdown: { percent: string; peak: { at: string; price: string }; trough: { at: string; price: string } } | null;
};
