import type { InvestigationEvent, Report, VerifiedTransaction } from '../shared/contract.ts';
import { dataAttribution } from '../shared/contract.ts';
import { exampleIdentifier as encodeSyntheticBase58 } from '../shared/example-identifiers.ts';
import { buildFindings } from '../shared/findings.ts';
import { pumpSwapReport } from './synthetic-pumpswap.ts';

export type SyntheticCase = {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  demonstrates: string;
  report: Report;
  events: InvestigationEvent[];
};

const MINT_A = '1'.repeat(31) + 'A';
const MINT_B = '1'.repeat(31) + 'B';
const MINT_C = '1'.repeat(31) + 'C';
const MINT_D = '1'.repeat(31) + 'D';

const POOL_A = '1'.repeat(31) + 'P';
const POOL_B = '1'.repeat(31) + 'Q';
const POOL_C = '1'.repeat(31) + 'R';

const CREATOR_A = '1'.repeat(31) + 'C';
const CREATOR_B = '1'.repeat(31) + 'D';
const CREATOR_C = '1'.repeat(31) + 'E';

const W = [...'FGHJKLMNPQ'].map(ch => '1'.repeat(31) + ch);
const SIG = [...'ABCDEFGHJKLM'].map(ch => '1'.repeat(63) + ch);

const T0 = '2026-05-12T00:00:00.000Z';
const T1 = '2026-05-12T00:01:15.000Z';
const T2 = '2026-05-12T00:02:00.000Z';
const T3 = '2026-05-12T00:02:40.000Z';
const T4 = '2026-05-12T00:04:10.000Z';
const T_END = '2026-05-13T00:00:00.000Z';
const GEN_AT = '2026-05-15T00:00:00.000Z';

const ATTRIBUTION = dataAttribution;

function makeEventsFromReport(report: Report): InvestigationEvent[] {
  const events: InvestigationEvent[] = [{ type: 'started', id: report.id, mint: report.mint, state: 'running',
    ...(report.meta.profile ? { profile: report.meta.profile } : {}) }];
  for (const step of report.trace) {
    events.push({ type: 'tool_started', id: report.id, step: step.step, tool: step.tool, gap: step.gap, reason: step.reason,
      ...(step.basisEvidenceIds ? { basisEvidenceIds: step.basisEvidenceIds } : {}) });
    events.push({ type: 'step', id: report.id, trace: step });
  }
  events.push({ type: 'report', id: report.id, report });
  return events;
}

const reportA: Report = {
  id: 'synth-h3-pattern',
  contractVersion: '1',
  state: 'completed',
  mint: MINT_A,
  symbol: 'SYNTH',
  pool: { address: POOL_A, dex: 'fictional-dex', liveness: 'inactive', evidenceIds: ['synth-h3-pattern:2'] },
  creator: { address: CREATOR_A, evidenceIds: ['synth-h3-pattern:1', 'synth-h3-pattern:3'] },
  verdict: {
    result: 'pattern_observed',
    pattern: 'H3_coordinated_deposits',
    summary: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
    evidenceIds: [
      'synth-h3-pattern:1',
      'synth-h3-pattern:4',
      'synth-h3-pattern:7',
      'synth-h3-pattern:8',
      'synth-h3-pattern:13',
    ],
  },
  hypotheses: [
    {
      pattern: 'H1_freeze_authority',
      result: 'not_observed',
      reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
      evidenceIds: ['synth-h3-pattern:1'],
    },
    {
      pattern: 'H2_liquidity_withdrawal',
      result: 'not_observed',
      reason: 'The exhausted indexed liquidity feed returned no removals in the declared window.',
      evidenceIds: ['synth-h3-pattern:12'],
    },
    {
      pattern: 'H3_coordinated_deposits',
      result: 'pattern_observed',
      reason: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
      evidenceIds: [
        'synth-h3-pattern:1',
        'synth-h3-pattern:4',
        'synth-h3-pattern:7',
        'synth-h3-pattern:8',
        'synth-h3-pattern:13',
      ],
    },
  ],
  evidence: [
    {
      id: 'synth-h3-pattern:1',
      entity: { mint: MINT_A },
      observationWindow: null,
      scope: 'Provider token identity and current metadata for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Validate returned mint; extract provider creator and authority flags',
      fields: {
        creatorAddress: CREATOR_A,
        freezeAuthority: 'no',
        mintAuthority: 'no',
        creatorHoldingPercentage: '0.0',
        migrationCompleted: false,
        migrationDestinationPool: null,
      },
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_A}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          digest: 'synth-digest-token-info-a1',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:2',
      entity: { mint: MINT_A, pool: POOL_A },
      observationWindow: null,
      scope: 'Earliest dated base-mint match on the returned indexed pools page',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Compare base-token relationship and sort by creation time; assess liveness from recent flow',
      fields: {
        indexedPoolCreatedAt: T0,
        liveness: 'inactive',
        volumeUsd24h: '0.0',
        buys24h: 0,
        sells24h: 0,
        reserveSnapshotUsd: '48900000',
      },
      limitations: ['The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_A}/pools`,
          origin: 'https://pro-api.coingecko.com',
          params: { include_inactive_source: true, page: 1 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-pools-a2',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:3',
      entity: { mint: MINT_A, wallet: CREATOR_A },
      observationWindow: null,
      scope: 'Provider-reported realized and unrealized PnL for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match token_stats by exact network and mint; exclude wallet-wide totals',
      fields: {
        providerRealizedPnlUsd: '0.00861334444461384',
        providerUnrealizedPnlUsd: null,
      },
      limitations: ['The wallet PnL response is ranked and paginated. The provider PnL window is unspecified. An unreturned token has unknown PnL.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/wallets/${CREATOR_A}/pnl`,
          origin: 'https://pro-api.coingecko.com',
          params: { networks: 'solana', per_page: 50 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-pnl-a3',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:4',
      entity: { mint: MINT_A, wallet: CREATOR_A },
      observationWindow: { from: T0, to: T_END },
      scope: 'Provider-indexed inbound transfer candidates to the creator in the pool observation window',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Filter by recipient, direction and exact time window; deduplicate provider rows',
      fields: { candidateSenders: 3, candidateTransactions: 2 },
      limitations: ['Provider rows are candidates until an independent parsed instruction verifies the payment.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/wallets/${CREATOR_A}/transfers`,
          origin: 'https://pro-api.coingecko.com',
          params: { direction: 'in', from: '1778544000', per_page: 300, to: '1778630400' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-transfers-a4',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:5',
      entity: { mint: MINT_A, wallet: CREATOR_A, tx: SIG[0] },
      observationWindow: { from: T0, to: T_END },
      scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
      fields: {
        transactionReturned: true,
        executionSucceeded: true,
        slot: 312000123,
        signerCount: 4,
        creatorSigned: true,
        creatorPaidFee: true,
        verifiedDepositRows: 3,
        verifiedSenders: [W[0], W[1], W[2]],
        verifiedAssets: ['11111111111111111111111111111111'],
        blockTime: T2,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-rpc-a5',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:6',
      entity: { mint: MINT_A, wallet: CREATOR_A, tx: SIG[1] },
      observationWindow: { from: T0, to: T_END },
      scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
      fields: {
        transactionReturned: true,
        executionSucceeded: true,
        slot: 312000123,
        signerCount: 2,
        creatorSigned: true,
        creatorPaidFee: true,
        verifiedDepositRows: 1,
        verifiedSenders: [W[0]],
        verifiedAssets: ['11111111111111111111111111111111'],
        blockTime: T2,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-rpc-a6',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:7',
      entity: { mint: MINT_A, wallet: CREATOR_A },
      observationWindow: { from: T0, to: T_END },
      scope: 'RPC verification of provider-indexed creator deposit candidates',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Aggregate independently matched candidate payments across the finalized transaction set',
      fields: { candidateSignatures: 2, checkedSignatures: 2, verifiedSignatures: 2 },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-rpc-a5',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:8',
      entity: { mint: MINT_A },
      observationWindow: null,
      scope: 'Provider-ranked wallet slice for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Read nested traders array and preserve provider decimal strings',
      fields: { returnedTraderCount: 3 },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_A}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-traders-a8',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:9',
      entity: { mint: MINT_A, wallet: W[0] },
      observationWindow: null,
      scope: 'Positive provider-reported realized PnL in the returned ranked slice',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare the provider-reported mint-specific realized PnL to zero using decimal arithmetic',
      fields: { providerRealizedPnlUsd: '2.00000000000000001' },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_A}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-traders-a8',
          cached: true,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:10',
      entity: { mint: MINT_A, wallet: W[7] },
      observationWindow: null,
      scope: 'Positive provider-reported realized PnL in the returned ranked slice',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare the provider-reported mint-specific realized PnL to zero using decimal arithmetic',
      fields: { providerRealizedPnlUsd: '10' },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_A}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-traders-a8',
          cached: true,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:11',
      entity: { mint: MINT_A, pool: POOL_A, wallet: CREATOR_A },
      observationWindow: { from: T0, to: T_END },
      scope: 'Indexed token trade fills for the selected pool and observation window',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Deduplicate by provider fill ID; filter by pool and mint; compare observed mint prices at distinct times',
      fields: {
        observedFills: 4,
        observedTransactions: 3,
        firstObservedBuyAt: T1,
        firstObservedSellAt: T3,
        priceAt: T4,
        observedPriceUsd: '0.45',
        earlierPriceAt: T1,
        earlierObservedPriceUsd: '1.02',
        observedBuyNotionalUsd: '0.1',
        observedSellNotionalUsd: '0.3',
        observedNetTradingCashFlowUsd: '0.2',
      },
      limitations: ['Indexed fills cover only the queried venue and window. Cash flow uses available USD fill notional and excludes fees, cost basis and other venues.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${POOL_A}/trades/range`,
          origin: 'https://pro-api.coingecko.com',
          params: { from: '1778544000', per_page: 300, to: '1778630400', token: 'base' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-tape-a11',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:12',
      entity: { mint: MINT_A, pool: POOL_A },
      observationWindow: { from: T0, to: T_END },
      scope: 'Removal events within the window in the provider-indexed pool liquidity feed',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'ABSENT',
      method: 'Drain the available indexed event feed within budget and filter removals by timestamp',
      fields: { observedRemovalCount: 0, firstObservedRemovalAt: null },
      limitations: ['Coverage is scoped to the provider-indexed event feed. A removal does not establish creator ownership or migration.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${POOL_A}/liquidity_events`,
          origin: 'https://pro-api.coingecko.com',
          params: { per_page: 300 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-liq-a12',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:13',
      entity: { mint: MINT_A, wallet: CREATOR_A },
      observationWindow: { from: T0, to: T_END },
      scope: 'Verified deposit senders and matched ranked-trader slice',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Count verified addresses and qualifying transactions, then sum exact-decimal realized PnL of matched provider rows',
      fields: {
        verifiedSenders: 3,
        qualifyingTransactions: 2,
        matchedRankedWallets: 2,
        linkedProviderRealizedPnlUsd: '0.00000000000000001',
      },
      limitations: ['The reported PnL is for the provider-ranked slice and has an unspecified time window. It does not measure transfer proceeds.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_A}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-traders-a8',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h3-pattern:14',
      entity: { mint: MINT_A, pool: POOL_A, wallet: W[4] },
      observationWindow: { from: T0, to: T_END },
      scope: 'Observed buy within five minutes of indexed pool creation',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare earliest available buy fill timestamp to the indexed pool creation timestamp',
      fields: { firstObservedBuyAt: T1, earlyWindowMinutes: 5 },
      limitations: ['Indexed fills cover only the queried venue and window.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${POOL_A}/trades/range`,
          origin: 'https://pro-api.coingecko.com',
          params: { from: '1778544000', per_page: 300, to: '1778630400', token: 'base' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-tape-a11',
          cached: false,
          page: 1,
        },
      ],
    },
  ],
  timeline: [
    { at: T0, kind: 'indexed_pool_created', evidenceIds: ['synth-h3-pattern:2'] },
    { at: T1, kind: 'first_observed_buy', evidenceIds: ['synth-h3-pattern:11'] },
    { at: T2, kind: 'verified_creator_deposit', evidenceIds: ['synth-h3-pattern:5'] },
    { at: T2, kind: 'verified_creator_deposit', evidenceIds: ['synth-h3-pattern:6'] },
    { at: T3, kind: 'first_observed_sell', evidenceIds: ['synth-h3-pattern:11'] },
    { at: T4, kind: 'observed_price_drawdown', evidenceIds: ['synth-h3-pattern:11'] },
  ],
  graph: {
    nodes: [
      { address: CREATOR_A, roles: ['creator_address'], evidenceIds: ['synth-h3-pattern:1'] },
      { address: W[0], roles: ['high_pnl_trader', 'creator_linked_deposit_wallet'], evidenceIds: ['synth-h3-pattern:9', 'synth-h3-pattern:5', 'synth-h3-pattern:6'] },
      { address: W[1], roles: ['creator_linked_deposit_wallet'], evidenceIds: ['synth-h3-pattern:5'] },
      { address: W[2], roles: ['creator_linked_deposit_wallet'], evidenceIds: ['synth-h3-pattern:5'] },
      { address: W[4], roles: ['early_buyer'], evidenceIds: ['synth-h3-pattern:14'] },
      { address: W[7], roles: ['high_pnl_trader'], evidenceIds: ['synth-h3-pattern:10'] },
    ],
    edges: [
      { from: W[0], to: CREATOR_A, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[0]], evidenceIds: ['synth-h3-pattern:5'] },
      { from: W[0], to: CREATOR_A, kind: 'cosigned_with_creator', transactionSignatures: [SIG[0]], evidenceIds: ['synth-h3-pattern:5'] },
      { from: W[1], to: CREATOR_A, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[0]], evidenceIds: ['synth-h3-pattern:5'] },
      { from: W[1], to: CREATOR_A, kind: 'cosigned_with_creator', transactionSignatures: [SIG[0]], evidenceIds: ['synth-h3-pattern:5'] },
      { from: W[2], to: CREATOR_A, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[0]], evidenceIds: ['synth-h3-pattern:5'] },
      { from: W[2], to: CREATOR_A, kind: 'cosigned_with_creator', transactionSignatures: [SIG[0]], evidenceIds: ['synth-h3-pattern:5'] },
      { from: W[0], to: CREATOR_A, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[1]], evidenceIds: ['synth-h3-pattern:6'] },
      { from: W[0], to: CREATOR_A, kind: 'cosigned_with_creator', transactionSignatures: [SIG[1]], evidenceIds: ['synth-h3-pattern:6'] },
      { from: W[0], to: CREATOR_A, kind: 'appears_in_multiple_deposit_txs', transactionSignatures: [SIG[0], SIG[1]], evidenceIds: ['synth-h3-pattern:5', 'synth-h3-pattern:6'] },
      { from: W[0], to: W[1], kind: 'same_slot_as', transactionSignatures: [SIG[1], SIG[0]], evidenceIds: ['synth-h3-pattern:6', 'synth-h3-pattern:5'] },
    ],
  },
  trace: [
    {
      step: 1,
      tool: 'token_metadata',
      gap: 'mint identity',
      reason: 'Resolve the provider creator attribution and current authority flags.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:1'],
      revisions: [
        {
          pattern: 'H1_freeze_authority',
          result: 'not_observed',
          reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
          evidenceIds: ['synth-h3-pattern:1'],
        },
      ],
    },
    {
      step: 2,
      tool: 'indexed_pools',
      gap: 'observation window',
      reason: 'Find a dated, indexed pool whose base mint matches the submitted mint.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:2'],
      revisions: [],
    },
    {
      step: 3,
      tool: 'creator_pnl',
      gap: 'mint-specific creator profit',
      reason: 'Check whether the provider reports realized PnL for the creator in this mint.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:3'],
      revisions: [],
    },
    {
      step: 4,
      tool: 'creator_deposits',
      gap: 'inbound transfer candidates',
      reason: 'Mint-specific realized PnL is small or nonpositive. Prioritize independent transfer candidates.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:4'],
      revisions: [],
    },
    {
      step: 5,
      tool: 'transaction_verification',
      gap: 'instruction and signer proof',
      reason: 'CoinGecko candidates lack signer and instruction proof. Check their finalized Solana transactions.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:7'],
      revisions: [],
    },
    {
      step: 6,
      tool: 'ranked_traders',
      gap: 'profit concentration in provider slice',
      reason: 'Check the provider ranking for realized PnL and overlap with verified senders.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:8'],
      revisions: [
        {
          pattern: 'H3_coordinated_deposits',
          result: 'pattern_observed',
          reason: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
          evidenceIds: ['synth-h3-pattern:1', 'synth-h3-pattern:4', 'synth-h3-pattern:7', 'synth-h3-pattern:8'],
        },
      ],
    },
    {
      step: 7,
      tool: 'launch_tape',
      gap: 'indexed trading timeline',
      reason: 'Extract observed trading events in the declared pool window.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:11'],
      revisions: [],
    },
    {
      step: 8,
      tool: 'liquidity_events',
      gap: 'liquidity removals',
      reason: 'Check the indexed liquidity feed for removal events in the window.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h3-pattern:12'],
      revisions: [
        {
          pattern: 'H2_liquidity_withdrawal',
          result: 'not_observed',
          reason: 'The exhausted indexed liquidity feed returned no removals in the declared window.',
          evidenceIds: ['synth-h3-pattern:12'],
        },
      ],
    },
  ],
  limitations: [
    'SYNTHETIC DEMONSTRATION FIXTURE: Identities, amounts, signatures, and timestamps are invented for UI evaluation and do not reflect any real token.',
    'Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
  ],
  attribution: ATTRIBUTION,
  meta: {
    generatedAt: GEN_AT,
    methodVersion: '1.0.0',
    stopReason: 'converged',
    coingeckoRequests: 6,
    rpcRequests: 2,
  },
};

const reportB: Report = {
  id: 'synth-h4-negative',
  contractVersion: '1',
  state: 'completed',
  mint: MINT_B,
  symbol: 'CLEAR',
  pool: { address: POOL_B, dex: 'fictional-amm', liveness: 'active', evidenceIds: ['synth-h4-negative:2'] },
  creator: { address: CREATOR_B, evidenceIds: ['synth-h4-negative:1', 'synth-h4-negative:3'] },
  verdict: {
    result: 'not_observed',
    pattern: 'H4_none_matched',
    summary: 'No defined pattern was observed in the covered scope.',
    evidenceIds: ['synth-h4-negative:1', 'synth-h4-negative:4', 'synth-h4-negative:5', 'synth-h4-negative:7'],
  },
  hypotheses: [
    {
      pattern: 'H1_freeze_authority',
      result: 'not_observed',
      reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
      evidenceIds: ['synth-h4-negative:1'],
    },
    {
      pattern: 'H2_liquidity_withdrawal',
      result: 'not_observed',
      reason: 'The exhausted indexed liquidity feed returned no removals in the declared window.',
      evidenceIds: ['synth-h4-negative:7'],
    },
    {
      pattern: 'H3_coordinated_deposits',
      result: 'not_observed',
      reason: 'Verified transfers in the declared scope did not meet the sender and creator signer conditions.',
      evidenceIds: ['synth-h4-negative:1', 'synth-h4-negative:4', 'synth-h4-negative:5'],
    },
  ],
  evidence: [
    {
      id: 'synth-h4-negative:1',
      entity: { mint: MINT_B },
      observationWindow: null,
      scope: 'Provider token identity and current metadata for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Validate returned mint; extract provider creator and authority flags',
      fields: {
        creatorAddress: CREATOR_B,
        freezeAuthority: 'no',
        mintAuthority: 'no',
        creatorHoldingPercentage: '1.25',
        migrationCompleted: false,
        migrationDestinationPool: null,
      },
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_B}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          digest: 'synth-digest-token-info-b1',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h4-negative:2',
      entity: { mint: MINT_B, pool: POOL_B },
      observationWindow: null,
      scope: 'Earliest dated base-mint match on the returned indexed pools page',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Compare base-token relationship and sort by creation time; assess liveness from recent flow',
      fields: {
        indexedPoolCreatedAt: T0,
        liveness: 'active',
        volumeUsd24h: '184250.45',
        buys24h: 312,
        sells24h: 274,
        reserveSnapshotUsd: '92100.12',
      },
      limitations: ['The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_B}/pools`,
          origin: 'https://pro-api.coingecko.com',
          params: { include_inactive_source: true, page: 1 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-pools-b2',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h4-negative:3',
      entity: { mint: MINT_B, wallet: CREATOR_B },
      observationWindow: null,
      scope: 'Provider-reported realized and unrealized PnL for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match token_stats by exact network and mint; exclude wallet-wide totals',
      fields: { providerRealizedPnlUsd: '45.50', providerUnrealizedPnlUsd: '12.10' },
      limitations: ['The wallet PnL response is ranked and paginated. The provider PnL window is unspecified.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/wallets/${CREATOR_B}/pnl`,
          origin: 'https://pro-api.coingecko.com',
          params: { networks: 'solana', per_page: 50 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-pnl-b3',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h4-negative:4',
      entity: { mint: MINT_B, wallet: CREATOR_B },
      observationWindow: { from: T0, to: T_END },
      scope: 'Provider-indexed inbound transfer candidates to the creator in the pool observation window',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Filter by recipient, direction and exact time window; deduplicate provider rows',
      fields: { candidateSenders: 2, candidateTransactions: 2 },
      limitations: ['Provider rows are candidates until an independent parsed instruction verifies the payment.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/wallets/${CREATOR_B}/transfers`,
          origin: 'https://pro-api.coingecko.com',
          params: { direction: 'in', from: '1778544000', per_page: 300, to: '1778630400' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-transfers-b4',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: 'synth-h4-negative:5',
      entity: { mint: MINT_B, wallet: CREATOR_B },
      observationWindow: { from: T0, to: T_END },
      scope: 'RPC verification of provider-indexed creator deposit candidates',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Aggregate independently matched candidate payments across the finalized transaction set',
      fields: { candidateSignatures: 2, checkedSignatures: 2, verifiedSignatures: 2 },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-rpc-b5',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-h4-negative:6',
      entity: { mint: MINT_B, pool: POOL_B, wallet: CREATOR_B },
      observationWindow: { from: T0, to: T_END },
      scope: 'Indexed token trade fills for the selected pool and observation window',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Deduplicate by provider fill ID; filter by pool and mint; compare observed mint prices at distinct times',
      fields: {
        observedFills: 2,
        observedTransactions: 2,
        firstObservedBuyAt: T1,
        firstObservedSellAt: T3,
        observedBuyNotionalUsd: '25.00',
        observedSellNotionalUsd: '15.00',
        observedNetTradingCashFlowUsd: '-10.00',
      },
      limitations: ['Indexed fills cover only the queried venue and window. Cash flow uses available USD fill notional and excludes fees, cost basis and other venues.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${POOL_B}/trades/range`,
          origin: 'https://pro-api.coingecko.com',
          params: { from: '1778544000', per_page: 300, to: '1778630400', token: 'base' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-tape-b6',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: 'synth-h4-negative:7',
      entity: { mint: MINT_B, pool: POOL_B },
      observationWindow: { from: T0, to: T_END },
      scope: 'Removal events within the window in the provider-indexed pool liquidity feed',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'ABSENT',
      method: 'Drain the available indexed event feed within budget and filter removals by timestamp',
      fields: { observedRemovalCount: 0, firstObservedRemovalAt: null },
      limitations: ['Coverage is scoped to the provider-indexed event feed. A removal does not establish creator ownership or migration.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${POOL_B}/liquidity_events`,
          origin: 'https://pro-api.coingecko.com',
          params: { per_page: 300 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-liq-b7',
          cached: false,
          page: 1,
        },
      ],
    },
  ],
  timeline: [
    { at: T0, kind: 'indexed_pool_created', evidenceIds: ['synth-h4-negative:2'] },
    { at: T1, kind: 'first_observed_buy', evidenceIds: ['synth-h4-negative:6'] },
    { at: T2, kind: 'verified_creator_deposit', evidenceIds: ['synth-h4-negative:5'] },
    { at: T3, kind: 'first_observed_sell', evidenceIds: ['synth-h4-negative:6'] },
  ],
  graph: {
    nodes: [
      { address: CREATOR_B, roles: ['creator_address'], evidenceIds: ['synth-h4-negative:1'] },
      { address: W[5], roles: ['creator_linked_deposit_wallet'], evidenceIds: ['synth-h4-negative:5'] },
      { address: W[6], roles: ['creator_linked_deposit_wallet'], evidenceIds: ['synth-h4-negative:5'] },
    ],
    edges: [
      { from: W[5], to: CREATOR_B, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[2]], evidenceIds: ['synth-h4-negative:5'] },
      { from: W[6], to: CREATOR_B, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[3]], evidenceIds: ['synth-h4-negative:5'] },
    ],
  },
  trace: [
    {
      step: 1,
      tool: 'token_metadata',
      gap: 'mint identity',
      reason: 'Resolve the provider creator attribution and current authority flags.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:1'],
      revisions: [
        {
          pattern: 'H1_freeze_authority',
          result: 'not_observed',
          reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
          evidenceIds: ['synth-h4-negative:1'],
        },
      ],
    },
    {
      step: 2,
      tool: 'indexed_pools',
      gap: 'observation window',
      reason: 'Find a dated, indexed pool whose base mint matches the submitted mint.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:2'],
      revisions: [],
    },
    {
      step: 3,
      tool: 'creator_pnl',
      gap: 'mint-specific creator profit',
      reason: 'Check whether the provider reports realized PnL for the creator in this mint.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:3'],
      revisions: [],
    },
    {
      step: 4,
      tool: 'launch_tape',
      gap: 'observed creator trading',
      reason: 'Reported creator profit warrants inspecting indexed buys and sells first.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:6'],
      revisions: [],
    },
    {
      step: 5,
      tool: 'creator_deposits',
      gap: 'inbound transfer candidates',
      reason: 'Check for independent transfer candidates alongside the reported mint-specific profit.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:4'],
      revisions: [],
    },
    {
      step: 6,
      tool: 'transaction_verification',
      gap: 'instruction and signer proof',
      reason: 'CoinGecko candidates lack signer and instruction proof. Check their finalized Solana transactions.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:5'],
      revisions: [
        {
          pattern: 'H3_coordinated_deposits',
          result: 'not_observed',
          reason: 'Verified transfers in the declared scope did not meet the sender and creator signer conditions.',
          evidenceIds: ['synth-h4-negative:1', 'synth-h4-negative:4', 'synth-h4-negative:5'],
        },
      ],
    },
    {
      step: 7,
      tool: 'liquidity_events',
      gap: 'liquidity removals',
      reason: 'Check the indexed liquidity feed for removal events in the window.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-h4-negative:7'],
      revisions: [
        {
          pattern: 'H2_liquidity_withdrawal',
          result: 'not_observed',
          reason: 'The exhausted indexed liquidity feed returned no removals in the declared window.',
          evidenceIds: ['synth-h4-negative:7'],
        },
      ],
    },
  ],
  limitations: [
    'SYNTHETIC DEMONSTRATION FIXTURE: Identities, amounts, signatures, and timestamps are invented for UI evaluation and do not reflect any real token.',
    'Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
  ],
  attribution: ATTRIBUTION,
  meta: {
    generatedAt: GEN_AT,
    methodVersion: '1.0.0',
    stopReason: 'converged',
    coingeckoRequests: 6,
    rpcRequests: 2,
  },
};

const reportC: Report = {
  id: 'synth-partial-budget',
  contractVersion: '1',
  state: 'partial',
  mint: MINT_C,
  symbol: 'PARTL',
  pool: { address: POOL_C, dex: 'fictional-clmm', liveness: 'unknown', evidenceIds: ['synth-partial-budget:2'] },
  creator: { address: CREATOR_C, evidenceIds: ['synth-partial-budget:1', 'synth-partial-budget:3'] },
  verdict: {
    result: 'insufficient_evidence',
    pattern: null,
    summary: 'Some hypothesis conditions could not be resolved in the available evidence.',
    evidenceIds: ['synth-partial-budget:1', 'synth-partial-budget:4', 'synth-partial-budget:5', 'synth-partial-budget:6'],
  },
  hypotheses: [
    {
      pattern: 'H1_freeze_authority',
      result: 'not_observed',
      reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
      evidenceIds: ['synth-partial-budget:1'],
    },
    {
      pattern: 'H2_liquidity_withdrawal',
      result: 'insufficient_evidence',
      reason: 'The available evidence does not establish a withdrawal from a creator-owned migration destination.',
      evidenceIds: ['synth-partial-budget:6'],
    },
    {
      pattern: 'H3_coordinated_deposits',
      result: 'insufficient_evidence',
      reason: 'Deposit coverage, transaction proof or realized PnL is incomplete for this scope.',
      evidenceIds: ['synth-partial-budget:1', 'synth-partial-budget:4', 'synth-partial-budget:5'],
    },
  ],
  evidence: [
    {
      id: 'synth-partial-budget:1',
      entity: { mint: MINT_C },
      observationWindow: null,
      scope: 'Provider token identity and current metadata for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Validate returned mint; extract provider creator and authority flags',
      fields: {
        creatorAddress: CREATOR_C,
        freezeAuthority: 'no',
        mintAuthority: null,
        creatorHoldingPercentage: null,
        migrationCompleted: null,
        migrationDestinationPool: null,
      },
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_C}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          digest: 'synth-digest-token-info-c1',
          cached: true,
        },
      ],
    },
    {
      id: 'synth-partial-budget:2',
      entity: { mint: MINT_C, pool: POOL_C },
      observationWindow: null,
      scope: 'Earliest dated base-mint match on the returned indexed pools page',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Compare base-token relationship and sort by creation time; assess liveness from recent flow',
      fields: {
        indexedPoolCreatedAt: T0,
        liveness: 'unknown',
        volumeUsd24h: null,
        buys24h: null,
        sells24h: null,
        reserveSnapshotUsd: '14250.00',
      },
      limitations: ['The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_C}/pools`,
          origin: 'https://pro-api.coingecko.com',
          params: { include_inactive_source: true, page: 1 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-pools-c2',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-partial-budget:3',
      entity: { mint: MINT_C, wallet: CREATOR_C },
      observationWindow: null,
      scope: 'Provider-reported realized and unrealized PnL for the submitted mint',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'UNKNOWN',
      method: 'Match token_stats by exact network and mint; exclude wallet-wide totals',
      fields: { providerRealizedPnlUsd: null, providerUnrealizedPnlUsd: null },
      limitations: ['The wallet PnL response is ranked and paginated. The provider PnL window is unspecified. An unreturned token has unknown PnL.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/wallets/${CREATOR_C}/pnl`,
          origin: 'https://pro-api.coingecko.com',
          params: { networks: 'solana', per_page: 50 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-pnl-c3',
          cached: false,
        },
      ],
    },
    {
      id: 'synth-partial-budget:4',
      entity: { mint: MINT_C, wallet: CREATOR_C },
      observationWindow: { from: T0, to: T_END },
      scope: 'Provider-indexed inbound transfer candidates to the creator in the pool observation window',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Filter by recipient, direction and exact time window; deduplicate provider rows',
      fields: { candidateSenders: 4, candidateTransactions: 4 },
      limitations: ['Provider rows are candidates until an independent parsed instruction verifies the payment.', 'The provider cursor remained after the page limit.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/wallets/${CREATOR_C}/transfers`,
          origin: 'https://pro-api.coingecko.com',
          params: { direction: 'in', from: '1778544000', per_page: 300, to: '1778630400' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-transfers-c4',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: 'synth-partial-budget:5',
      entity: { mint: MINT_C, wallet: CREATOR_C },
      observationWindow: { from: T0, to: T_END },
      scope: 'RPC verification of provider-indexed creator deposit candidates',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Aggregate independently matched candidate payments across the finalized transaction set',
      fields: { candidateSignatures: 4, checkedSignatures: 2, verifiedSignatures: 1 },
      limitations: ['Some candidates were unverified or outside the RPC request budget.'],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-rpc-c5',
          cached: false,
        },
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          cached: false,
          error: { code: 'rate_limited', http: 429 },
        },
      ],
    },
    {
      id: 'synth-partial-budget:6',
      entity: { mint: MINT_C, pool: POOL_C },
      observationWindow: { from: T0, to: T_END },
      scope: 'Removal events within the window in the provider-indexed pool liquidity feed',
      scopeComplete: false,
      coverage: 'Unsupported',
      factStatus: 'UNKNOWN',
      method: 'Drain the available indexed event feed within budget and filter removals by timestamp',
      fields: {},
      limitations: ['Coverage is scoped to the provider-indexed event feed. A removal does not establish creator ownership or migration.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${POOL_C}/liquidity_events`,
          origin: 'https://pro-api.coingecko.com',
          params: { per_page: 300 },
          retrievedAt: GEN_AT,
          cached: false,
          page: 1,
          error: { code: 'unsupported', http: 400 },
        },
      ],
    },
  ],
  timeline: [
    { at: T0, kind: 'indexed_pool_created', evidenceIds: ['synth-partial-budget:2'] },
    { at: T2, kind: 'verified_creator_deposit', evidenceIds: ['synth-partial-budget:5'] },
  ],
  graph: {
    nodes: [
      { address: CREATOR_C, roles: ['creator_address'], evidenceIds: ['synth-partial-budget:1'] },
      { address: W[3], roles: ['creator_linked_deposit_wallet'], evidenceIds: ['synth-partial-budget:5'] },
    ],
    edges: [
      { from: W[3], to: CREATOR_C, kind: 'deposited_to_creator_in_tx', transactionSignatures: [SIG[4]], evidenceIds: ['synth-partial-budget:5'] },
    ],
  },
  trace: [
    {
      step: 1,
      tool: 'token_metadata',
      gap: 'mint identity',
      reason: 'Resolve the provider creator attribution and current authority flags.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-partial-budget:1'],
      revisions: [
        {
          pattern: 'H1_freeze_authority',
          result: 'not_observed',
          reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
          evidenceIds: ['synth-partial-budget:1'],
        },
      ],
    },
    {
      step: 2,
      tool: 'indexed_pools',
      gap: 'observation window',
      reason: 'Find a dated, indexed pool whose base mint matches the submitted mint.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-partial-budget:2'],
      revisions: [],
    },
    {
      step: 3,
      tool: 'creator_pnl',
      gap: 'mint-specific creator profit',
      reason: 'Check whether the provider reports realized PnL for the creator in this mint.',
      outcome: 'no_change',
      evidenceIds: ['synth-partial-budget:3'],
      revisions: [],
    },
    {
      step: 4,
      tool: 'creator_deposits',
      gap: 'inbound transfer candidates',
      reason: 'Creator profit is unestablished. Check whether other wallets paid the creator in the indexed pool window.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-partial-budget:4'],
      revisions: [],
    },
    {
      step: 5,
      tool: 'transaction_verification',
      gap: 'instruction and signer proof',
      reason: 'CoinGecko candidates lack signer and instruction proof. Check their finalized Solana transactions.',
      outcome: 'new_evidence',
      evidenceIds: ['synth-partial-budget:5'],
      revisions: [],
    },
    {
      step: 6,
      tool: 'liquidity_events',
      gap: 'liquidity removals',
      reason: 'Check the indexed liquidity feed for removal events in the window.',
      outcome: 'error',
      evidenceIds: ['synth-partial-budget:6'],
      revisions: [],
    },
  ],
  limitations: [
    'SYNTHETIC DEMONSTRATION FIXTURE: Identities, amounts, signatures, and timestamps are invented for UI evaluation and do not reflect any real token.',
    'Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
  ],
  attribution: ATTRIBUTION,
  meta: {
    generatedAt: GEN_AT,
    methodVersion: '1.0.0',
    stopReason: 'request_budget',
    coingeckoRequests: 5,
    rpcRequests: 20,
  },
};

const reportD: Report = {
  id: 'synth-unavailable',
  contractVersion: '1',
  state: 'unavailable',
  mint: MINT_D,
  symbol: null,
  pool: null,
  creator: null,
  verdict: {
    result: 'insufficient_evidence',
    pattern: null,
    summary: 'Some hypothesis conditions could not be resolved in the available evidence.',
    evidenceIds: ['synth-unavailable:1'],
  },
  hypotheses: [
    {
      pattern: 'H1_freeze_authority',
      result: 'insufficient_evidence',
      reason: 'A current flag alone cannot establish a historical account freeze or the cause of a failed sale.',
      evidenceIds: ['synth-unavailable:1'],
    },
    {
      pattern: 'H2_liquidity_withdrawal',
      result: 'insufficient_evidence',
      reason: 'The available evidence does not establish a withdrawal from a creator-owned migration destination.',
      evidenceIds: [],
    },
    {
      pattern: 'H3_coordinated_deposits',
      result: 'insufficient_evidence',
      reason: 'CoinGecko did not resolve a creator address.',
      evidenceIds: ['synth-unavailable:1'],
    },
  ],
  evidence: [
    {
      id: 'synth-unavailable:1',
      entity: { mint: MINT_D },
      observationWindow: null,
      scope: 'Provider token identity and current metadata for the submitted mint',
      scopeComplete: false,
      coverage: 'Failed',
      factStatus: 'UNKNOWN',
      method: 'Validate returned mint; extract provider creator and authority flags',
      fields: {},
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${MINT_D}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          cached: false,
          error: { code: 'credentials_missing' },
        },
      ],
    },
  ],
  timeline: [],
  graph: { nodes: [], edges: [] },
  trace: [
    {
      step: 1,
      tool: 'token_metadata',
      gap: 'mint identity',
      reason: 'Resolve the provider creator attribution and current authority flags.',
      outcome: 'error',
      evidenceIds: ['synth-unavailable:1'],
      revisions: [],
    },
  ],
  limitations: [
    'SYNTHETIC DEMONSTRATION FIXTURE: Identities, amounts, signatures, and timestamps are invented for UI evaluation and do not reflect any real token.',
    'Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
  ],
  attribution: ATTRIBUTION,
  meta: {
    generatedAt: GEN_AT,
    methodVersion: '1.0.0',
    stopReason: 'provider_unavailable',
    coingeckoRequests: 0,
    rpcRequests: 0,
  },
};

export const SYNTHETIC_CASES: SyntheticCase[] = [
  {
    id: 'synth-h3-pattern',
    title: 'Observed H3 Pattern (SYNTH)',
    subtitle: 'Verified multi-signer deposits + positive linked realized PnL',
    badge: 'pattern_observed',
    demonstrates: 'Multi-edge wallet graph, precision-safe PnL ($0.00000000000000001 vs cash flow $0.2), UTC timeline with drawdown, and 8-step decision trace.',
    report: reportA,
    events: makeEventsFromReport(reportA),
  },
  {
    id: 'synth-h4-negative',
    title: 'Scoped Negative H4 (CLEAR)',
    subtitle: 'All hypotheses rejected within exhausted scopes',
    badge: 'not_observed',
    demonstrates: 'ABSENT vs UNKNOWN distinction, active pool liveness, single-signer deposits failing creator co-signer threshold, and H4_none_matched.',
    report: reportB,
    events: makeEventsFromReport(reportB),
  },
  {
    id: 'synth-partial-budget',
    title: 'Partial Coverage & Budget Stop (PARTL)',
    subtitle: 'RPC budget ceiling + unsupported liquidity feed',
    badge: 'partial',
    demonstrates: 'Partial report handling, rate-limited RPC source errors, Unsupported liquidity endpoint, and null PnL rendered strictly as Unknown.',
    report: reportC,
    events: makeEventsFromReport(reportC),
  },
  {
    id: 'synth-unavailable',
    title: 'Provider Unavailable Diagnostic',
    subtitle: 'Missing server CoinGecko credentials',
    badge: 'unavailable',
    demonstrates: 'Graceful unavailable state without misleading empty-result claims, showing source error diagnostics and trace stop reason.',
    report: reportD,
    events: makeEventsFromReport(reportD),
  },
];

function buildDenseStressReport(): Report {
  const id = 'synth-dense-network';
  const mintDense = encodeSyntheticBase58(32, 1, 900);
  const poolDense = encodeSyntheticBase58(32, 2, 901);
  const creatorDense = encodeSyntheticBase58(32, 3, 902);
  const walletsDense = Array.from({ length: 60 }, (_, idx) => encodeSyntheticBase58(32, 10, idx + 1));
  const sigsDense = Array.from({ length: 14 }, (_, idx) => encodeSyntheticBase58(64, 20, idx + 1));

  const evidence: Report['evidence'] = [
    {
      id: `${id}:1`,
      entity: { mint: mintDense },
      observationWindow: null,
      scope: 'Provider token identity and current metadata for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Validate returned mint; extract provider creator and authority flags',
      fields: {
        creatorAddress: creatorDense,
        freezeAuthority: 'no',
        mintAuthority: 'no',
        creatorHoldingPercentage: '0.0',
        migrationCompleted: false,
        migrationDestinationPool: null,
      },
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintDense}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          digest: 'synth-digest-dense-info',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:2`,
      entity: { mint: mintDense, pool: poolDense },
      observationWindow: null,
      scope: 'Earliest dated base-mint match on the returned indexed pools page',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Compare base-token relationship and sort by creation time; assess liveness from recent flow',
      fields: {
        indexedPoolCreatedAt: T0,
        liveness: 'inactive',
        volumeUsd24h: '142.80',
        buys24h: 3,
        sells24h: 4,
        reserveSnapshotUsd: '18400.00',
      },
      limitations: ['The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintDense}/pools`,
          origin: 'https://pro-api.coingecko.com',
          params: { include_inactive_source: true, page: 1 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-dense-pools',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:3`,
      entity: { mint: mintDense, wallet: creatorDense },
      observationWindow: null,
      scope: 'Provider-reported realized and unrealized PnL for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match token_stats by exact network and mint; exclude wallet-wide totals',
      fields: {
        providerRealizedPnlUsd: '0.012450819204',
        providerUnrealizedPnlUsd: null,
      },
      limitations: ['The wallet PnL response is ranked and paginated. The provider PnL window is unspecified.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/wallets/${creatorDense}/pnl`,
          origin: 'https://pro-api.coingecko.com',
          params: { networks: 'solana', per_page: 50 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-dense-pnl',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:4`,
      entity: { mint: mintDense, wallet: creatorDense },
      observationWindow: { from: T0, to: T_END },
      scope: 'Provider-indexed inbound transfer candidates to the creator in the pool observation window',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Filter by recipient, direction and exact time window; deduplicate provider rows',
      fields: { candidateSenders: 50, candidateTransactions: 91 },
      limitations: ['Provider rows are candidates until an independent parsed instruction verifies the payment.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/wallets/${creatorDense}/transfers`,
          origin: 'https://pro-api.coingecko.com',
          params: { direction: 'in', from: '1778544000', per_page: 300, to: '1778630400' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-dense-transfers',
          cached: false,
          page: 1,
        },
      ],
    },
  ];

  // 14 RPC transaction verification evidence records (id :5 .. :18)
  const rpcEvidenceIds: string[] = [];
  const transactions: VerifiedTransaction[] = [];
  for (let txIdx = 0; txIdx < 14; txIdx++) {
    const evId = `${id}:${5 + txIdx}`;
    rpcEvidenceIds.push(evId);
    const txSenders = walletsDense.slice(txIdx * 3, Math.min(50, txIdx * 3 + 6));
    const signers = txIdx < 10 ? [creatorDense, ...txSenders] : txSenders;
    const slot = 312000200 + Math.floor(txIdx / 2);
    const deposits = txSenders.map((sender, index) => ({ instruction: String(index), sender, recipient: creatorDense,
      asset: index === 1 ? mintDense : '11111111111111111111111111111111', rawAmount: index === 1 ? '12005001' : `${index + 1}00000000`,
      decimals: index === 1 ? 6 : 9, rankedTrader: walletsDense.indexOf(sender) < 15, evidenceIds: [evId] }));
    transactions.push({ signature: sigsDense[txIdx], slot, at: T2, feePayer: signers[0], signers, deposits, evidenceIds: [evId] });
    evidence.push({
      id: evId,
      entity: { mint: mintDense, wallet: creatorDense, tx: sigsDense[txIdx] },
      observationWindow: { from: T0, to: T_END },
      scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
      fields: {
        transactionReturned: true,
        executionSucceeded: true,
        slot,
        feePayerAddress: signers[0],
        signerAddresses: signers,
        signerCount: txIdx < 10 ? txSenders.length + 1 : txSenders.length,
        creatorSigned: txIdx < 10,
        creatorPaidFee: txIdx < 10,
        verifiedDepositRows: txSenders.length,
        verifiedSenders: txSenders,
        verifiedAssets: [...new Set(deposits.map(row => row.asset))],
        exampleInstructionAmounts: deposits.map(row => `${row.instruction}: ${row.rawAmount} base units`),
        blockTime: T2,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: `synth-digest-dense-rpc-${txIdx}`,
          cached: false,
        },
      ],
    });
  }

  // :19 RPC aggregate
  evidence.push({
    id: `${id}:19`,
    entity: { mint: mintDense, wallet: creatorDense },
    observationWindow: { from: T0, to: T_END },
    scope: 'RPC verification of provider-indexed creator deposit candidates',
    scopeComplete: false,
    coverage: 'Partial',
    factStatus: 'FOUND',
    method: 'Aggregate independently matched candidate payments across the finalized transaction set',
    fields: {
      candidateSignatures: 91,
      selectedSignatures: 14,
      returnedSignatures: 14,
      checkedSignatures: 14,
      verifiedSignatures: 14,
    },
    limitations: ['A sampled subset of 14 candidate signatures was checked within the per-run RPC budget.'],
    sources: [
      {
        provider: 'solana_rpc',
        endpoint: 'getTransaction',
        origin: 'https://api.mainnet-beta.solana.com',
        params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
        retrievedAt: GEN_AT,
        digest: 'synth-digest-dense-rpc-agg',
        cached: false,
      },
    ],
  });

  // :20 Ranked traders slice
  evidence.push({
    id: `${id}:20`,
    entity: { mint: mintDense },
    observationWindow: null,
    scope: 'Provider-ranked wallet slice for the submitted mint',
    scopeComplete: true,
    coverage: 'Sufficient',
    factStatus: 'FOUND',
    method: 'Read nested traders array and preserve provider decimal strings',
    fields: { returnedTraderCount: 20 },
    limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
    sources: [
      {
        provider: 'coingecko',
        endpoint: `/onchain/networks/solana/tokens/${mintDense}/top_traders`,
        origin: 'https://pro-api.coingecko.com',
        params: { traders: '20' },
        retrievedAt: GEN_AT,
        digest: 'synth-digest-dense-traders',
        cached: false,
      },
    ],
  });

  // :21..:40 Trader PnL evidence for 20 ranked traders (15 verified senders W[0..14] + 5 unlinked W[50..54])
  const traderEvidenceByWallet = new Map<string, string>();
  const rankedIndices = [...Array.from({ length: 15 }, (_, i) => i), 50, 51, 52, 53, 54];
  rankedIndices.forEach((wIdx, rankIdx) => {
    const evId = `${id}:${21 + rankIdx}`;
    const wallet = walletsDense[wIdx];
    traderEvidenceByWallet.set(wallet, evId);
    const pnlValue = wIdx === 0 ? '482.10492000150001' : `${(410 - rankIdx * 17.35).toFixed(4)}`;
    evidence.push({
      id: evId,
      entity: { mint: mintDense, wallet },
      observationWindow: null,
      scope: 'Positive provider-reported realized PnL in the returned ranked slice',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare the provider-reported mint-specific realized PnL to zero using decimal arithmetic',
      fields: { providerRealizedPnlUsd: pnlValue },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintDense}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-dense-traders',
          cached: true,
        },
      ],
    });
  });

  // :41 Deposit summary
  evidence.push({
    id: `${id}:41`,
    entity: { mint: mintDense, wallet: creatorDense },
    observationWindow: { from: T0, to: T_END },
    scope: 'Verified deposit senders and matched ranked-trader slice',
    scopeComplete: false,
    coverage: 'Partial',
    factStatus: 'FOUND',
    method: 'Count verified addresses and qualifying transactions, then sum exact-decimal realized PnL of matched provider rows',
    fields: {
      candidateSenders: 50,
      verifiedSenders: 50,
      qualifyingTransactions: 10,
      returnedRankedWallets: 20,
      matchedRankedWallets: 15,
      matchedRankedWalletsWithRealizedPnl: 15,
      linkedProviderRealizedPnlUsd: '4782.40492000150001',
    },
    limitations: ['The reported PnL is for the provider-ranked slice and has an unspecified time window. It does not measure transfer proceeds.'],
    sources: [
      {
        provider: 'coingecko',
        endpoint: `/onchain/networks/solana/tokens/${mintDense}/top_traders`,
        origin: 'https://pro-api.coingecko.com',
        params: { traders: '20' },
        retrievedAt: GEN_AT,
        digest: 'synth-digest-dense-traders',
        cached: false,
      },
    ],
  });

  // :42 Trade tape
  evidence.push({
    id: `${id}:42`,
    entity: { mint: mintDense, pool: poolDense, wallet: creatorDense },
    observationWindow: { from: T0, to: T_END },
    scope: 'Indexed token trade fills for the selected pool and observation window',
    scopeComplete: true,
    coverage: 'Sufficient',
    factStatus: 'FOUND',
    method: 'Deduplicate by provider fill ID; filter by pool and mint; compare observed mint prices at distinct times',
    fields: {
      observedFills: 18,
      observedTransactions: 14,
      firstObservedBuyAt: T1,
      firstObservedSellAt: T3,
      priceAt: T4,
      observedPriceUsd: '0.012',
      earlierPriceAt: T1,
      earlierObservedPriceUsd: '0.184',
      observedBuyNotionalUsd: '140.25',
      observedSellNotionalUsd: '692.10',
      observedNetTradingCashFlowUsd: '551.85',
    },
    limitations: ['Indexed fills cover only the queried venue and window. Cash flow uses available USD fill notional and excludes fees, cost basis and other venues.'],
    sources: [
      {
        provider: 'coingecko',
        endpoint: `/onchain/networks/solana/pools/${poolDense}/trades/range`,
        origin: 'https://pro-api.coingecko.com',
        params: { from: '1778544000', per_page: 300, to: '1778630400', token: 'base' },
        retrievedAt: GEN_AT,
        digest: 'synth-digest-dense-tape',
        cached: false,
        page: 1,
      },
    ],
  });

  // :43 Liquidity events (unsupported)
  evidence.push({
    id: `${id}:43`,
    entity: { mint: mintDense, pool: poolDense },
    observationWindow: { from: T0, to: T_END },
    scope: 'Removal events within the window in the provider-indexed pool liquidity feed',
    scopeComplete: false,
    coverage: 'Unsupported',
    factStatus: 'UNKNOWN',
    method: 'Drain the available indexed event feed within budget and filter removals by timestamp',
    fields: {},
    limitations: ['Coverage is scoped to the provider-indexed event feed. A removal does not establish creator ownership or migration.'],
    sources: [
      {
        provider: 'coingecko',
        endpoint: `/onchain/networks/solana/pools/${poolDense}/liquidity_events`,
        origin: 'https://pro-api.coingecko.com',
        params: { per_page: 300 },
        retrievedAt: GEN_AT,
        digest: 'synth-digest-dense-liq',
        cached: false,
        page: 1,
        error: { code: 'unsupported', http: 400 },
      },
    ],
  });

  // :44..:53 Early buyer evidence for W[0..4] (also deposit senders) and W[55..59] (unlinked early buyers)
  const earlyBuyerEvidenceByWallet = new Map<string, string>();
  const earlyIndices = [0, 1, 2, 3, 4, 55, 56, 57, 58, 59];
  earlyIndices.forEach((wIdx, idx) => {
    const evId = `${id}:${44 + idx}`;
    const wallet = walletsDense[wIdx];
    earlyBuyerEvidenceByWallet.set(wallet, evId);
    evidence.push({
      id: evId,
      entity: { mint: mintDense, pool: poolDense, wallet },
      observationWindow: { from: T0, to: T_END },
      scope: 'Observed buy within five minutes of indexed pool creation',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare earliest available buy fill timestamp to the indexed pool creation timestamp',
      fields: { firstObservedBuyAt: T1, earlyWindowMinutes: 5 },
      limitations: ['Indexed fills cover only the queried venue and window.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${poolDense}/trades/range`,
          origin: 'https://pro-api.coingecko.com',
          params: { from: '1778544000', per_page: 300, to: '1778630400', token: 'base' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-dense-tape',
          cached: true,
          page: 1,
        },
      ],
    });
  });

  // Build 61 nodes: 1 creator + 50 deposit-linked + 5 unlinked high_pnl_trader + 5 unlinked early_buyer
  const nodes: Report['graph']['nodes'] = [
    { address: creatorDense, roles: ['creator_address'], evidenceIds: [`${id}:1`, `${id}:3`] },
  ];
  for (let i = 0; i < 60; i++) {
    const addr = walletsDense[i];
    const roles: Report['graph']['nodes'][number]['roles'] = [];
    const evIds: string[] = [];
    if (i < 50) {
      roles.push('creator_linked_deposit_wallet');
      evIds.push(rpcEvidenceIds[i % 14]);
    }
    const traderEv = traderEvidenceByWallet.get(addr);
    if (traderEv) {
      roles.push('high_pnl_trader');
      evIds.push(traderEv);
    }
    const earlyEv = earlyBuyerEvidenceByWallet.get(addr);
    if (earlyEv) {
      roles.push('early_buyer');
      evIds.push(earlyEv);
    }
    nodes.push({ address: addr, roles, evidenceIds: evIds });
  }

  // Build exactly 198 evidence-backed edges:
  // 50 primary deposited_to_creator_in_tx (W[0..49] -> creator)
  // 45 cosigned_with_creator (W[0..44] -> creator)
  // 35 secondary deposited_to_creator_in_tx (W[0..34] -> creator)
  // 35 appears_in_multiple_deposit_txs (W[0..34] -> creator)
  // 18 secondary cosigned_with_creator (W[0..17] -> creator)
  // 15 same_slot_as between distinct sender pairs
  const edges: Report['graph']['edges'] = [];
  for (let i = 0; i < 50; i++) {
    const txIdx = i % 14;
    edges.push({
      from: walletsDense[i],
      to: creatorDense,
      kind: 'deposited_to_creator_in_tx',
      transactionSignatures: [sigsDense[txIdx]],
      evidenceIds: [rpcEvidenceIds[txIdx]],
    });
  }
  for (let i = 0; i < 45; i++) {
    const txIdx = i % 10;
    edges.push({
      from: walletsDense[i],
      to: creatorDense,
      kind: 'cosigned_with_creator',
      transactionSignatures: [sigsDense[txIdx]],
      evidenceIds: [rpcEvidenceIds[txIdx]],
    });
  }
  for (let i = 0; i < 35; i++) {
    const txIdx1 = i % 14;
    const txIdx2 = (i + 3) % 14;
    edges.push({
      from: walletsDense[i],
      to: creatorDense,
      kind: 'deposited_to_creator_in_tx',
      transactionSignatures: [sigsDense[txIdx2]],
      evidenceIds: [rpcEvidenceIds[txIdx2]],
    });
    edges.push({
      from: walletsDense[i],
      to: creatorDense,
      kind: 'appears_in_multiple_deposit_txs',
      transactionSignatures: [sigsDense[txIdx1], sigsDense[txIdx2]],
      evidenceIds: [rpcEvidenceIds[txIdx1], rpcEvidenceIds[txIdx2]],
    });
  }
  for (let i = 0; i < 18; i++) {
    const txIdx2 = (i + 2) % 10;
    edges.push({
      from: walletsDense[i],
      to: creatorDense,
      kind: 'cosigned_with_creator',
      transactionSignatures: [sigsDense[txIdx2]],
      evidenceIds: [rpcEvidenceIds[txIdx2]],
    });
  }
  for (let i = 0; i < 15; i++) {
    const fromIdx = i * 2;
    const toIdx = i * 2 + 1;
    const txIdxA = fromIdx % 14;
    const txIdxB = toIdx % 14;
    edges.push({
      from: walletsDense[fromIdx],
      to: walletsDense[toIdx],
      kind: 'same_slot_as',
      transactionSignatures: [sigsDense[txIdxA], sigsDense[txIdxB]],
      evidenceIds: [rpcEvidenceIds[txIdxA], rpcEvidenceIds[txIdxB]],
    });
  }

  const holderEvidenceId = `${id}:100`;
  const distribution = { top_10: '27.410025', '11_20': '11.589975', '21_40': '13', rest: '48' };
  const demoTopHolders = walletsDense.slice(0, 3).map((address, index) => ({ address, rank: index + 1,
    amount: ['12000000.054', '9000000', '3500000'][index], percentage: ['12.000000054', '9', '3.5'][index],
    depositSender: true, rankedTrader: true, evidenceIds: [holderEvidenceId, rpcEvidenceIds[0], `${id}:20`] }));
  evidence.push({ id: holderEvidenceId, entity: { mint: mintDense }, observationWindow: null,
    factStatus: 'FOUND', coverage: 'Partial', scopeComplete: false, scope: 'Synthetic holder distribution example',
    method: 'Invented inputs for testing snapshot and overlap displays', fields: { holderCount: 781,
      top10SupplyPercentage: distribution.top_10, ranks11To20SupplyPercentage: distribution['11_20'],
      ranks21To40SupplyPercentage: distribution['21_40'], restSupplyPercentage: distribution.rest,
      positions: demoTopHolders.map(row => `${row.rank}: ${row.amount} tokens, ${row.percentage}%`) },
    limitations: ['Invented balances and identifiers for interface evaluation.'], sources: evidence[0].sources });

  return {
    id,
    contractVersion: '1',
    state: 'partial',
    mint: mintDense,
    symbol: 'STRESS61',
    pool: { address: poolDense, dex: 'fictional-amm', liveness: 'inactive', evidenceIds: [`${id}:2`] },
    creator: { address: creatorDense, evidenceIds: [`${id}:1`, `${id}:3`] },
    verdict: {
      result: 'pattern_observed',
      pattern: 'H3_coordinated_deposits',
      summary: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
      evidenceIds: [`${id}:1`, `${id}:4`, `${id}:19`, `${id}:20`, `${id}:41`],
    },
    hypotheses: [
      {
        pattern: 'H1_freeze_authority',
        result: 'not_observed',
        reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
        evidenceIds: [`${id}:1`],
      },
      {
        pattern: 'H2_liquidity_withdrawal',
        result: 'insufficient_evidence',
        reason: 'The indexed liquidity feed is unsupported for this pool; withdrawal activity remains unverified.',
        evidenceIds: [`${id}:43`],
      },
      {
        pattern: 'H3_coordinated_deposits',
        result: 'pattern_observed',
        reason: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
        evidenceIds: [`${id}:1`, `${id}:4`, `${id}:19`, `${id}:20`, `${id}:41`],
      },
    ],
    evidence,
    timeline: [
      { at: T0, kind: 'indexed_pool_created', evidenceIds: [`${id}:2`] },
      { at: T1, kind: 'first_observed_buy', evidenceIds: [`${id}:42`] },
      { at: T2, kind: 'verified_creator_deposit', evidenceIds: [rpcEvidenceIds[0]] },
      { at: T2, kind: 'verified_creator_deposit', evidenceIds: [rpcEvidenceIds[1]] },
      { at: T3, kind: 'first_observed_sell', evidenceIds: [`${id}:42`] },
      { at: T4, kind: 'observed_price_drawdown', evidenceIds: [`${id}:42`] },
    ],
    graph: { nodes, edges },
    transactions,
    holders: { snapshot: { count: 781, updatedAt: GEN_AT, distribution, reportedTotal: '100', evidenceIds: [holderEvidenceId] },
      top: { requested: 40, updatedAt: GEN_AT, rows: demoTopHolders, evidenceIds: [holderEvidenceId] },
      topStatus: 'returned', topEvidenceIds: [holderEvidenceId] },
    trace: [
      {
        step: 1,
        tool: 'token_metadata',
        gap: 'mint identity',
        reason: 'Resolve the provider creator attribution and current authority flags.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:1`],
        revisions: [
          {
            pattern: 'H1_freeze_authority',
            result: 'not_observed',
            reason: 'CoinGecko reports no current freeze authority. Historical authority changes remain outside scope.',
            evidenceIds: [`${id}:1`],
          },
        ],
      },
      {
        step: 2,
        tool: 'indexed_pools',
        gap: 'observation window',
        reason: 'Find a dated, indexed pool whose base mint matches the submitted mint.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:2`],
        revisions: [],
      },
      {
        step: 3,
        tool: 'creator_pnl',
        gap: 'mint-specific creator profit',
        reason: 'Check whether the provider reports realized PnL for the creator in this mint.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:3`],
        revisions: [],
      },
      {
        step: 4,
        tool: 'creator_deposits',
        gap: 'inbound transfer candidates',
        reason: 'Mint-specific realized PnL is small or nonpositive. Prioritize independent transfer candidates.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:4`],
        revisions: [],
      },
      {
        step: 5,
        tool: 'transaction_verification',
        gap: 'instruction and signer proof',
        reason: 'CoinGecko candidates lack signer and instruction proof. Check 14 selected finalized Solana transactions.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:19`],
        revisions: [],
      },
      {
        step: 6,
        tool: 'ranked_traders',
        gap: 'profit concentration in provider slice',
        reason: 'Check the provider ranking for realized PnL and overlap with verified senders.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:20`, `${id}:41`],
        revisions: [
          {
            pattern: 'H3_coordinated_deposits',
            result: 'pattern_observed',
            reason: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
            evidenceIds: [`${id}:1`, `${id}:4`, `${id}:19`, `${id}:20`, `${id}:41`],
          },
        ],
      },
      {
        step: 7,
        tool: 'launch_tape',
        gap: 'indexed trading timeline',
        reason: 'Extract observed trading events in the declared pool window.',
        outcome: 'new_evidence',
        evidenceIds: [`${id}:42`],
        revisions: [],
      },
      {
        step: 8,
        tool: 'liquidity_events',
        gap: 'liquidity removals',
        reason: 'Check the indexed liquidity feed for removal events in the window.',
        outcome: 'error',
        evidenceIds: [`${id}:43`],
        revisions: [
          {
            pattern: 'H2_liquidity_withdrawal',
            result: 'insufficient_evidence',
            reason: 'The indexed liquidity feed is unsupported for this pool; withdrawal activity remains unverified.',
            evidenceIds: [`${id}:43`],
          },
        ],
      },
    ],
    limitations: [
      'SYNTHETIC STRESS-TEST FIXTURE: All 61 wallet identities, 198 edges, amounts, signatures, and timestamps are deterministically invented for dense graph UI evaluation.',
      'Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
    ],
    attribution: ATTRIBUTION,
    meta: {
      generatedAt: GEN_AT,
      methodVersion: '1.1.0',
      stopReason: 'request_budget',
      coingeckoRequests: 8,
      rpcRequests: 14,
    },
  };
}

function buildV2DeepToken2022Report(): { report: Report; events: InvestigationEvent[] } {
  const id = 'synth-v2-deep-t2022';
  const mintV2 = '1'.repeat(31) + 'N';
  const poolV2 = '1'.repeat(31) + 'M';
  const creatorV2 = '1'.repeat(31) + 'L';
  const splAssetV2 = '1'.repeat(31) + 'K';
  const senderA = W[0];
  const senderB = W[1];
  const senderC = W[2];
  const earlyBuyer = W[4];
  const sig1 = SIG[5];
  const sig2 = SIG[6];
  const sig3 = SIG[7];
  const sigRemove1 = SIG[8];
  const sigRemove2 = SIG[9];
  const tRemove = '2026-05-12T03:15:00.000Z';
  const tRemove2 = '2026-05-12T03:45:00.000Z';
  const tDep2 = '2026-05-12T04:20:00.000Z';
  const tDrawdown = '2026-05-12T06:00:00.000Z';

  const evidence: Report['evidence'] = [
    {
      id: `${id}:1`,
      entity: { mint: mintV2 },
      observationWindow: null,
      scope: 'Provider token identity and current metadata for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Validate returned mint; extract provider creator and authority flags',
      fields: {
        creatorAddress: creatorV2,
        freezeAuthority: 'yes',
        mintAuthority: 'no',
        creatorHoldingPercentage: '4.25',
        holderCount: 1420,
        top10SupplyPercentage: '38.6',
        holderSnapshotUpdatedAt: GEN_AT,
        migrationCompleted: true,
        migrationDestinationPool: poolV2,
      },
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintV2}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-info',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:2`,
      entity: { mint: mintV2 },
      observationWindow: null,
      scope: 'Finalized Solana mint account state',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'getAccountInfo at finalized commitment; verify program owner, account layout, initialization, optional-authority encodings and extension bounds',
      fields: {
        verificationOutcome: 'verified_mint',
        rpcSlot: 312000400,
        commitment: 'finalized',
        ownerProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
        tokenProgram: 'token_2022',
        accountLayout: 'token_2022_extended',
        mintInitialized: true,
        supplyRaw: '1000000000000000',
        decimals: 6,
        mintAuthorityState: 'active',
        mintAuthority: creatorV2,
        freezeAuthorityState: 'none',
        freezeAuthority: null,
        extensionStatus: 'complete',
        extensionTypes: ['TransferFeeConfig', 'PermanentDelegate'],
        extensionsInterpreted: ['TransferFeeConfig', 'PermanentDelegate'],
        extensionsNotInterpreted: [],
        extensionsUnknown: [],
        activeCapabilities: ['transfer_fee', 'permanent_delegate'],
        'transferFeeConfig.olderBasisPoints': 250,
        'transferFeeConfig.newerBasisPoints': 250,
        'permanentDelegate.delegate': creatorV2,
      },
      limitations: [
        'Finalized account state at the reported slot. Authority and capability values describe configuration then, not historical use or intent.',
        'Supply is minted supply in base units. It does not establish circulating supply.',
      ],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getAccountInfo',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'base64' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-mint-rpc',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:3`,
      entity: { mint: mintV2 },
      observationWindow: null,
      scope: 'Finalized token supply cross-check',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'getTokenSupply at finalized commitment compared with decoded mint supply and decimals',
      fields: {
        accountSlot: 312000400,
        supplySlot: 312000402,
        slotRelation: 'different_slots',
        accountSupplyRaw: '1000000000000000',
        rpcSupplyRaw: '999999999000000',
        accountDecimals: 6,
        rpcDecimals: 6,
        supplyMatchesAccount: false,
        decimalsMatch: true,
        crossCheckOutcome: 'different_slot_difference',
      },
      limitations: [
        'Snapshots at different slots are not simultaneous. Supply can change through minting or burning between slots.',
        'Minted supply does not establish circulating supply.',
      ],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTokenSupply',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-supply-rpc',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:4`,
      entity: { mint: mintV2 },
      observationWindow: null,
      scope: 'Provider-reported versus RPC-verified token controls',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare provider authority flags with decoded finalized RPC authority fields; keep both observation contexts',
      fields: {
        providerMintAuthority: 'no',
        providerFreezeAuthority: 'yes',
        providerRetrievedAt: GEN_AT,
        providerCached: false,
        providerObservationSlot: null,
        observationOrder: 'unknown',
        rpcRetrievedAt: GEN_AT,
        rpcSlot: 312000400,
        rpcMintAuthorityState: 'active',
        rpcFreezeAuthorityState: 'none',
        mintAuthorityComparison: 'contradiction',
        freezeAuthorityComparison: 'possible_timing_difference',
        mintRevocationRequiresOrder: 'rpc_before_provider',
        freezeRevocationRequiresOrder: 'provider_before_rpc',
      },
      limitations: [
        'CoinGecko does not report a chain slot for these flags. Retrieval timestamps do not establish observation order.',
        'For a continuous mint account, an authority can go from active to revoked. The reverse transition is unavailable through SetAuthority.',
      ],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintV2}/info`,
          origin: 'https://pro-api.coingecko.com',
          params: {},
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-info',
          cached: false,
        },
        {
          provider: 'solana_rpc',
          endpoint: 'getAccountInfo',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'base64' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-mint-rpc',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:5`,
      entity: { mint: mintV2, pool: poolV2 },
      observationWindow: null,
      scope: 'Dated base-mint match for the investigation venue',
      scopeComplete: false,
      coverage: 'Partial',
      factStatus: 'FOUND',
      method: 'Verify the base mint and optional audit pool. Prefer an indexed migration destination, then earliest dated match.',
      fields: {
        poolsReturned: 2,
        eligiblePools: 2,
        indexedPoolCreatedAt: T0,
        liveness: 'active',
        volumeUsd24h: '612480.25',
        buys24h: 814,
        sells24h: 932,
        reserveSnapshotUsd: '41820.50',
      },
      limitations: ['The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintV2}/pools`,
          origin: 'https://pro-api.coingecko.com',
          params: { include_inactive_source: true, page: 1 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-pools',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:6`,
      entity: { mint: mintV2, wallet: creatorV2 },
      observationWindow: null,
      scope: 'Provider-reported realized and unrealized PnL for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match token_stats by exact network and mint; exclude wallet-wide totals',
      fields: {
        providerRealizedPnlUsd: '14280.4512',
        providerUnrealizedPnlUsd: '310.15',
      },
      limitations: ['The wallet PnL response is ranked and paginated. The provider PnL window is unspecified.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/wallets/${creatorV2}/pnl`,
          origin: 'https://pro-api.coingecko.com',
          params: { networks: 'solana', per_page: 50 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-pnl',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:7`,
      entity: { mint: mintV2, wallet: creatorV2 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Provider-indexed inbound transfer candidates to the creator on the UTC day of the selected pool',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Filter by recipient, direction and half-open UTC day. Deduplicate provider row IDs.',
      fields: {
        candidateRows: 4,
        candidateSenders: 3,
        candidateTransactions: 3,
      },
      limitations: ['Provider rows are candidates until an independent parsed instruction verifies the payment.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/wallets/${creatorV2}/transfers`,
          origin: 'https://pro-api.coingecko.com',
          params: { direction: 'in', from: '1778544000', per_page: 300, to: '1778630400' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-transfers',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: `${id}:8`,
      entity: { mint: mintV2, wallet: creatorV2, tx: sig1 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
      fields: {
        transactionReturned: true,
        executionSucceeded: true,
        slot: 312000412,
        signerCount: 3,
        creatorSigned: true,
        creatorPaidFee: true,
        verifiedDepositRows: 2,
        verifiedSenders: [senderA, senderB],
        verifiedAssets: ['11111111111111111111111111111111'],
        blockTime: T2,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-tx1',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:9`,
      entity: { mint: mintV2, wallet: creatorV2, tx: sig2 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
      fields: {
        transactionReturned: true,
        executionSucceeded: true,
        slot: 312000550,
        signerCount: 2,
        creatorSigned: true,
        creatorPaidFee: false,
        verifiedDepositRows: 1,
        verifiedSenders: [senderC],
        verifiedAssets: ['11111111111111111111111111111111'],
        blockTime: tDep2,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-tx2',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:10`,
      entity: { mint: mintV2, wallet: creatorV2, tx: sig3 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
      fields: {
        transactionReturned: true,
        executionSucceeded: true,
        slot: 312000555,
        signerCount: 1,
        creatorSigned: false,
        creatorPaidFee: false,
        verifiedDepositRows: 1,
        verifiedSenders: [senderA],
        verifiedAssets: [splAssetV2],
        blockTime: tDep2,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-tx3',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:11`,
      entity: { mint: mintV2, wallet: creatorV2 },
      observationWindow: { from: T0, to: T_END },
      scope: 'RPC verification of provider-indexed creator deposit candidates',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Aggregate independently matched candidate payments across the finalized transaction set',
      fields: {
        candidateSignatures: 3,
        selectedSignatures: 3,
        checkedSignatures: 3,
        returnedSignatures: 3,
        verifiedSignatures: 3,
        fullyMatchedSignatures: 3,
        verifiedDepositRows: 4,
      },
      limitations: [],
      sources: [
        {
          provider: 'solana_rpc',
          endpoint: 'getTransaction',
          origin: 'https://api.mainnet-beta.solana.com',
          params: { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-tx1',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:12`,
      entity: { mint: mintV2 },
      observationWindow: null,
      scope: 'Provider-ranked wallet slice for the submitted mint',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Read nested traders array and preserve provider decimal strings',
      fields: {
        requestedTraderCount: 20,
        returnedTraderCount: 12,
        rankedWalletAddresses: [senderA, senderC],
      },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintV2}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-traders',
          cached: false,
        },
      ],
    },
    {
      id: `${id}:13`,
      entity: { mint: mintV2, wallet: senderA },
      observationWindow: null,
      scope: 'Positive provider-reported realized PnL in the returned ranked slice',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Compare the provider-reported mint-specific realized PnL to zero using decimal arithmetic',
      fields: { providerRealizedPnlUsd: '8420.125' },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintV2}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-traders',
          cached: true,
        },
      ],
    },
    {
      id: `${id}:14`,
      entity: { mint: mintV2, pool: poolV2, wallet: creatorV2 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Indexed token trade fills for the selected pool and observation window',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Deduplicate by provider fill ID; filter by pool and mint; compare observed mint prices at distinct times',
      fields: {
        observedFills: 24,
        observedTransactions: 18,
        firstObservedBuyAt: T1,
        firstObservedSellAt: T3,
        earlierPriceAt: T1,
        earlierObservedPriceUsd: '0.00118',
        priceAt: tDrawdown,
        observedPriceUsd: '0.00049',
        observedBuyNotionalUsd: '1400.00',
        observedSellNotionalUsd: '6820.50',
        observedNetTradingCashFlowUsd: '5420.50',
      },
      limitations: ['Indexed fills cover only the queried venue and window. Cash flow uses available USD fill notional and excludes fees, cost basis and other venues.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${poolV2}/trades/range`,
          origin: 'https://pro-api.coingecko.com',
          params: { from: '1778544000', per_page: 300, to: '1778630400', token: 'base' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-tape',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: `${id}:15`,
      entity: { mint: mintV2, pool: poolV2 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Removal events within the window in the provider-indexed pool liquidity feed',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Drain the available indexed event feed within budget and filter removals by timestamp',
      fields: {
        attemptedPages: 1,
        returnedPages: 1,
        providerRows: 4,
        distinctDecodedEventIds: 4,
        terminalCursor: true,
        observedRemovalCount: 2,
        firstObservedRemovalAt: tRemove,
      },
      limitations: [
        'Coverage is scoped to the provider-indexed event feed. A removal does not establish creator ownership or migration.',
        'Native DEX withdrawal instruction semantics are not independently verified (D2 disabled).',
      ],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/pools/${poolV2}/liquidity_events`,
          origin: 'https://pro-api.coingecko.com',
          params: { per_page: 300 },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-liq',
          cached: false,
          page: 1,
        },
      ],
    },
    {
      id: `${id}:16`,
      entity: { mint: mintV2, wallet: creatorV2 },
      observationWindow: { from: T0, to: T_END },
      scope: 'Verified deposit senders and matched ranked-trader slice',
      scopeComplete: true,
      coverage: 'Sufficient',
      factStatus: 'FOUND',
      method: 'Count verified addresses and qualifying transactions, then sum exact-decimal realized PnL of matched provider rows',
      fields: {
        verifiedSenders: 3,
        qualifyingTransactions: 2,
        matchedRankedWallets: 2,
        returnedRankedWallets: 12,
        linkedProviderRealizedPnlUsd: '8420.125',
      },
      limitations: ['The reported PnL is for the provider-ranked slice and has an unspecified time window. It does not measure transfer proceeds.'],
      sources: [
        {
          provider: 'coingecko',
          endpoint: `/onchain/networks/solana/tokens/${mintV2}/top_traders`,
          origin: 'https://pro-api.coingecko.com',
          params: { traders: '20' },
          retrievedAt: GEN_AT,
          digest: 'synth-digest-v2-traders',
          cached: true,
        },
      ],
    },
  ];

  const hypotheses: Report['hypotheses'] = [
    {
      pattern: 'H1_freeze_authority',
      result: 'not_observed',
      availability: 'supported',
      reason: 'Finalized Solana RPC shows no active freeze authority at slot 312000400. CoinGecko reported yes; observation order is unknown.',
      evidenceIds: [`${id}:1`, `${id}:2`, `${id}:4`],
    },
    {
      pattern: 'H2_liquidity_withdrawal',
      result: 'insufficient_evidence',
      availability: 'supported',
      reason: 'Two liquidity removals were observed in the provider-indexed pool feed, but creator attribution and native DEX semantics remain unverified.',
      evidenceIds: [`${id}:15`],
    },
    {
      pattern: 'H3_coordinated_deposits',
      result: 'pattern_observed',
      availability: 'supported',
      reason: 'Verified multi-signer deposits to the creator co-occur with positive realized PnL among matched ranked traders.',
      evidenceIds: [`${id}:1`, `${id}:7`, `${id}:11`, `${id}:12`, `${id}:16`],
    },
  ];

  const transactions: VerifiedTransaction[] = [
    {
      signature: sig1,
      slot: 312000412,
      at: T2,
      feePayer: creatorV2,
      signers: [creatorV2, senderA, senderB],
      evidenceIds: [`${id}:8`],
      deposits: [
        {
          instruction: '0',
          sender: senderA,
          recipient: creatorV2,
          asset: '11111111111111111111111111111111',
          rawAmount: '12500000000',
          decimals: 9,
          rankedTrader: true,
          evidenceIds: [`${id}:8`, `${id}:12`],
        },
        {
          instruction: '1',
          sender: senderB,
          recipient: creatorV2,
          asset: '11111111111111111111111111111111',
          rawAmount: '4250000000',
          decimals: 9,
          rankedTrader: false,
          evidenceIds: [`${id}:8`],
        },
      ],
    },
    {
      signature: sig2,
      slot: 312000550,
      at: tDep2,
      feePayer: senderC,
      signers: [senderC, creatorV2],
      evidenceIds: [`${id}:9`],
      deposits: [
        {
          instruction: '0',
          sender: senderC,
          recipient: creatorV2,
          asset: '11111111111111111111111111111111',
          rawAmount: '6750000000',
          decimals: 9,
          rankedTrader: true,
          evidenceIds: [`${id}:9`, `${id}:12`],
        },
      ],
    },
    {
      signature: sig3,
      slot: 312000555,
      at: tDep2,
      feePayer: senderA,
      signers: [senderA],
      evidenceIds: [`${id}:10`],
      deposits: [
        {
          instruction: '0',
          sender: senderA,
          recipient: creatorV2,
          asset: splAssetV2,
          rawAmount: '2500000000',
          decimals: 6,
          rankedTrader: true,
          evidenceIds: [`${id}:10`, `${id}:12`],
        },
      ],
    },
  ];

  const findings = buildFindings(evidence, hypotheses, true).findings;

  const trace: Report['trace'] = [
    {
      step: 1,
      tool: 'token_metadata',
      gap: 'mint identity',
      reason: 'Resolve provider creator attribution and current authority flags.',
      basisEvidenceIds: [],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:1`],
      revisions: [],
    },
    {
      step: 2,
      tool: 'mint_verification',
      gap: 'independent token controls',
      reason: 'Verify SPL Token / Token-2022 mint authorities, supply, and extensions on finalized Solana RPC.',
      basisEvidenceIds: [`${id}:1`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:2`, `${id}:3`, `${id}:4`],
      revisions: [hypotheses[0]],
    },
    {
      step: 3,
      tool: 'indexed_pools',
      gap: 'observation window',
      reason: 'Locate the migration destination or earliest dated indexed pool in parallel with RPC mint verification.',
      basisEvidenceIds: [`${id}:1`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:5`],
      revisions: [],
    },
    {
      step: 4,
      tool: 'creator_pnl',
      gap: 'mint-specific creator profit',
      reason: 'Check provider-reported mint PnL to rank trading tape versus deposit forensics.',
      basisEvidenceIds: [`${id}:1`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:6`],
      revisions: [],
    },
    {
      step: 5,
      tool: 'launch_tape',
      gap: 'observed creator trading',
      reason: 'Positive provider realized PnL warrants inspecting pool trading tape first.',
      basisEvidenceIds: [`${id}:5`, `${id}:6`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:14`],
      revisions: [],
    },
    {
      step: 6,
      tool: 'creator_deposits',
      gap: 'inbound transfer candidates',
      reason: 'Scan inbound transfer candidates to the creator on the pool UTC day.',
      basisEvidenceIds: [`${id}:1`, `${id}:5`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:7`],
      revisions: [],
    },
    {
      step: 7,
      tool: 'transaction_verification',
      gap: 'instruction and signer proof',
      reason: 'Verify finalized deposit instructions, exact amounts, and signers via Solana RPC.',
      basisEvidenceIds: [`${id}:7`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:8`, `${id}:9`, `${id}:10`, `${id}:11`],
      revisions: [],
    },
    {
      step: 8,
      tool: 'ranked_traders',
      gap: 'profit concentration in provider slice',
      reason: 'Cross-check verified deposit senders against the provider trader leaderboard.',
      basisEvidenceIds: [`${id}:7`, `${id}:11`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:12`, `${id}:13`, `${id}:16`],
      revisions: [hypotheses[2]],
    },
    {
      step: 9,
      tool: 'liquidity_events',
      gap: 'liquidity removals',
      reason: 'Inspect the provider-indexed liquidity feed for removal events in the declared window.',
      basisEvidenceIds: [`${id}:5`],
      outcome: 'new_evidence',
      evidenceIds: [`${id}:15`],
      revisions: [hypotheses[1]],
    },
  ];

  const report: Report = {
    id,
    contractVersion: '1',
    state: 'completed',
    mint: mintV2,
    symbol: 'T22V2',
    pool: { address: poolV2, dex: 'fictional-amm', liveness: 'active', evidenceIds: [`${id}:5`] },
    creator: { address: creatorV2, evidenceIds: [`${id}:1`, `${id}:6`] },
    verdict: {
      result: 'pattern_observed',
      pattern: 'H3_coordinated_deposits',
      summary: 'Verified deposits and creator signer participation co-occur with positive realized PnL in the returned trader slice.',
      evidenceIds: [`${id}:1`, `${id}:2`, `${id}:4`, `${id}:11`, `${id}:15`, `${id}:16`],
    },
    hypotheses,
    findings,
    evidence,
    timeline: [
      { at: T0, kind: 'indexed_pool_created', evidenceIds: [`${id}:5`] },
      { at: T1, kind: 'first_observed_buy', evidenceIds: [`${id}:14`] },
      { at: T2, kind: 'verified_creator_deposit', evidenceIds: [`${id}:8`] },
      { at: T3, kind: 'first_observed_sell', evidenceIds: [`${id}:14`] },
      {
        at: tRemove,
        kind: 'observed_liquidity_removal',
        evidenceIds: [`${id}:15`],
        reference: { kind: 'liquidity_event', id: 'synth-v2-remove-1' },
      },
      { at: tDep2, kind: 'verified_creator_deposit', evidenceIds: [`${id}:9`] },
      { at: tDep2, kind: 'verified_creator_deposit', evidenceIds: [`${id}:10`] },
      { at: tDrawdown, kind: 'observed_price_drawdown', evidenceIds: [`${id}:14`] },
    ],
    liquidity: {
      network: 'solana',
      pool: poolV2,
      dex: 'fictional-amm',
      window: { from: T0, to: T_END },
      historyFrom: '2026-05-01T00:00:00.000Z',
      coverage: {
        status: 'complete',
        issues: [],
        pagesRead: 1,
        attemptedPages: 1,
        terminalCursor: true,
        returnedRows: 4,
        excludedRows: 0,
      },
      events: [
        {
          id: 'synth-v2-remove-1',
          kind: 'remove',
          pool: poolV2,
          signature: sigRemove1,
          blockNumber: 312000490,
          at: tRemove,
          reportedSender: creatorV2,
          baseMint: mintV2,
          quoteMint: 'So11111111111111111111111111111111111111112',
          baseAmount: '125000.5',
          quoteAmount: '14.25',
          basePriceUsd: '0.00095',
          quotePriceUsd: '160.0',
          volumeUsd: '2398.75',
          page: 1,
          verification: 'provider_reported',
          transactionConfirmation: 'unverified',
          dexOperationVerification: 'unverified',
          evidenceIds: [`${id}:15`],
        },
        {
          id: 'synth-v2-remove-2',
          kind: 'remove',
          pool: poolV2,
          signature: sigRemove2,
          blockNumber: 312000518,
          at: tRemove2,
          reportedSender: null,
          baseMint: mintV2,
          quoteMint: 'So11111111111111111111111111111111111111112',
          baseAmount: '48500.25',
          quoteAmount: '5.5',
          basePriceUsd: null,
          quotePriceUsd: null,
          volumeUsd: null,
          page: 1,
          verification: 'provider_reported',
          transactionConfirmation: 'unverified',
          dexOperationVerification: 'unverified',
          evidenceIds: [`${id}:15`],
        },
      ],
      observedRemovalVolumeUsd: null,
      evidenceIds: [`${id}:15`],
    },
    graph: {
      nodes: [
        { address: creatorV2, roles: ['creator_address'], evidenceIds: [`${id}:1`, `${id}:2`] },
        { address: senderA, roles: ['creator_linked_deposit_wallet', 'high_pnl_trader'], evidenceIds: [`${id}:8`, `${id}:10`, `${id}:13`] },
        { address: senderB, roles: ['creator_linked_deposit_wallet'], evidenceIds: [`${id}:8`] },
        { address: senderC, roles: ['creator_linked_deposit_wallet', 'high_pnl_trader'], evidenceIds: [`${id}:9`, `${id}:12`] },
        { address: earlyBuyer, roles: ['early_buyer'], evidenceIds: [`${id}:14`] },
      ],
      edges: [
        { from: senderA, to: creatorV2, kind: 'deposited_to_creator_in_tx', transactionSignatures: [sig1, sig3], evidenceIds: [`${id}:8`, `${id}:10`] },
        { from: senderA, to: creatorV2, kind: 'cosigned_with_creator', transactionSignatures: [sig1], evidenceIds: [`${id}:8`] },
        { from: senderA, to: creatorV2, kind: 'appears_in_multiple_deposit_txs', transactionSignatures: [sig1, sig3], evidenceIds: [`${id}:8`, `${id}:10`] },
        { from: senderB, to: creatorV2, kind: 'deposited_to_creator_in_tx', transactionSignatures: [sig1], evidenceIds: [`${id}:8`] },
        { from: senderB, to: creatorV2, kind: 'cosigned_with_creator', transactionSignatures: [sig1], evidenceIds: [`${id}:8`] },
        { from: senderC, to: creatorV2, kind: 'deposited_to_creator_in_tx', transactionSignatures: [sig2], evidenceIds: [`${id}:9`] },
        { from: senderC, to: creatorV2, kind: 'cosigned_with_creator', transactionSignatures: [sig2], evidenceIds: [`${id}:9`] },
      ],
    },
    holders: {
      snapshot: {
        count: 1420,
        updatedAt: GEN_AT,
        distribution: { top_10: '38.6', '11_20': '14.2', '21_40': '11.4', rest: '35.8' },
        reportedTotal: '100',
        evidenceIds: [`${id}:1`],
      },
      top: null,
      topStatus: 'skipped',
      topEvidenceIds: [],
    },
    transactions,
    trace,
    limitations: [
      'SYNTHETIC DEMONSTRATION FIXTURE: Identities, amounts, extensions, signatures, and timestamps are invented for V2 Deep interface evaluation.',
      'Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
    ],
    attribution: ATTRIBUTION,
    meta: {
      generatedAt: GEN_AT,
      methodVersion: '1.4.0',
      stopReason: 'converged',
      coingeckoRequests: 7,
      rpcRequests: 5,
      profile: 'deep',
      objectives: [
        { tool: 'token_metadata', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:1`] },
        { tool: 'mint_verification', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:2`, `${id}:3`, `${id}:4`] },
        { tool: 'indexed_pools', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:5`] },
        { tool: 'creator_pnl', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:6`] },
        { tool: 'launch_tape', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:14`] },
        { tool: 'creator_deposits', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:7`] },
        { tool: 'transaction_verification', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:11`] },
        { tool: 'ranked_traders', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:12`] },
        { tool: 'liquidity_events', status: 'resolved', reason: 'scoped_result', evidenceIds: [`${id}:15`] },
      ],
    },
  };

  // Build realistic V2 streaming events including concurrent wave (mint_verification + indexed_pools) & provisional findings
  const provisionalAfterMint = buildFindings(evidence.slice(0, 4), [hypotheses[0]], false);
  const events: InvestigationEvent[] = [
    { type: 'started', id, mint: mintV2, state: 'running', profile: 'deep' },
    { type: 'tool_started', id, step: 1, tool: 'token_metadata', gap: trace[0].gap, reason: trace[0].reason },
    { type: 'step', id, trace: trace[0] },
    // Concurrent wave: Solana RPC mint_verification + CoinGecko indexed_pools
    { type: 'tool_started', id, step: 2, tool: 'mint_verification', gap: trace[1].gap, reason: trace[1].reason, basisEvidenceIds: trace[1].basisEvidenceIds },
    { type: 'tool_started', id, step: 3, tool: 'indexed_pools', gap: trace[2].gap, reason: trace[2].reason, basisEvidenceIds: trace[2].basisEvidenceIds },
    { type: 'step', id, trace: trace[1] },
    { type: 'findings', id, phase: 'provisional', update: provisionalAfterMint },
    { type: 'step', id, trace: trace[2] },
    ...trace.slice(3).flatMap(step => [
      { type: 'tool_started' as const, id, step: step.step, tool: step.tool, gap: step.gap, reason: step.reason, basisEvidenceIds: step.basisEvidenceIds },
      { type: 'step' as const, id, trace: step },
    ]),
    { type: 'report', id, report },
  ];

  return { report, events };
}

const v2DeepFixture = buildV2DeepToken2022Report();

export const SYNTHETIC_V2_DEEP_CASE: SyntheticCase = {
  id: 'synth-v2-deep-t2022',
  title: 'V2 Deep Token-2022 & Multi-Asset Flow (T22V2)',
  subtitle: 'Provider-vs-RPC authority conflict · PermanentDelegate · Positive liquidity removals · SOL + SPL deposits',
  badge: 'pattern_observed',
  demonstrates: 'Deep profile with concurrent two-lane streaming, Token-2022 capability verification, provider/RPC authority contradiction, positive indexed liquidity removals, and multi-asset capital reconstruction.',
  report: v2DeepFixture.report,
  events: v2DeepFixture.events,
};

const reportDenseStress = buildDenseStressReport();

export const SYNTHETIC_STRESS_CASE: SyntheticCase = {
  id: 'synth-dense-network',
  title: 'Dense Network Stress Test (STRESS61)',
  subtitle: '61 wallets · 198 evidence-backed edges · 15 verified ranked trader matches',
  badge: 'pattern_observed',
  demonstrates: 'High-density topology stress test with 61 nodes, 198 multi-type edges, partial liquidity coverage, and 20 ranked traders (15 verified matches).',
  report: reportDenseStress,
  events: makeEventsFromReport(reportDenseStress),
};

export const SYNTHETIC_PUMPSWAP: SyntheticCase = {
  id: pumpSwapReport.id,
  title: 'PumpSwap Withdrawal Proof',
  subtitle: 'Finalized LP burn · Exact vault fractions · Wrapped SOL',
  badge: 'pattern_observed',
  demonstrates: 'Compare an indexed removal with its matched withdrawal instruction, LP burn and both token transfers.',
  report: pumpSwapReport,
  events: makeEventsFromReport(pumpSwapReport),
};

export const ALL_SYNTHETIC_CASES: SyntheticCase[] = [SYNTHETIC_V2_DEEP_CASE, SYNTHETIC_PUMPSWAP, SYNTHETIC_STRESS_CASE, ...SYNTHETIC_CASES];

export function isDemonstrationMint(mint: string): boolean {
  return ALL_SYNTHETIC_CASES.some(demo => demo.report.mint === mint);
}
