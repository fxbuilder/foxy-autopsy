import { CoinGecko, paginate, pageSize, traderLimit } from '../providers/coingecko.ts';
import type { Decoded } from '../providers/coingecko-schemas.ts';
import type { Paged } from '../providers/coingecko.ts';
import type { SolanaRpc, RpcTransaction, RpcTransfer, MintObservation } from '../providers/solana-rpc.ts';
import type { Budget } from '../providers/transport.ts';
import type { Entity, EvidenceItem, Fields, Source, Tool, Window } from '../shared/contract.ts';
import type { LiquidityIntelligence } from '../shared/forensics.ts';
import { removalEventScope } from '../shared/forensics.ts';
import { isSolanaAddress, systemProgram } from '../shared/solana.ts';
import type { EvidenceFactory } from './evidence.ts';
import { checkSupply, compareAuthority, controlScope, mintFields, reconciliationScope, revocationOrder, supplyScope } from './token-control.ts';
import type { AuthorityState, Comparison } from './token-control.ts';
import { depositCandidates, inWindow, liveness, matchDepositInstructions, observedDrawdown, selectPool, summarizeTape, uniqueRows, walletCashFlow } from './extract.ts';
import type { Pool, Trade, Trader, Transfer } from './extract.ts';
import { readLiquidity } from './liquidity-intelligence.ts';
import { reconcileWithdrawal, withdrawalCandidate } from './withdrawal.ts';

export type Verified = { tx: string; rpc: RpcTransaction; deposits: Transfer[]; instructions: RpcTransfer[]; evidence: EvidenceItem };
type Observed = { evidence: EvidenceItem };
export type Observations = {
  token_metadata?: Observed & { token?: Decoded<'tokenInfo'> };
  indexed_pools?: Observed & { pool?: Pool; quoteMint?: string; window?: Window; depositWindow?: Window };
  launch_tape?: Observed & { trades: Trade[]; firstBuy?: Trade; firstSell?: Trade };
  creator_pnl?: Observed & { realized?: string };
  creator_deposits?: Observed & { candidates: Transfer[] };
  ranked_traders?: Observed & { traders: Trader[] };
  transaction_verification?: Observed & { verified: Verified[]; checks: EvidenceItem[] };
  liquidity_events?: Observed & { liquidity: LiquidityIntelligence; checks: EvidenceItem[] };
  withdrawal_verification?: Observed & { eventId: string };
  mint_verification?: Observed & { checks: EvidenceItem[]; control?: MintObservation };
};

type Context = { mint: string; budget: Budget; cg: CoinGecko; rpc: SolanaRpc; evidence: EvidenceFactory; observations: Observations;
  poolHint?: string; onEvidence?: (item: EvidenceItem) => void };
type FactInput = {
  sources: Source[]; scope: string; method: string; fields?: Fields; found: boolean; complete?: boolean;
  window?: Window; entity?: Omit<Entity, 'mint'>; limitations?: string[]; valid?: boolean;
};

function record(ctx: Context, input: FactInput): EvidenceItem {
  const errors = input.sources.filter(source => source.error);
  const complete = input.complete === true && input.valid !== false && input.sources.length > 0 && !errors.length;
  const allFailed = errors.length > 0 && errors.length === input.sources.length;
  const coverage = complete ? 'Sufficient' : allFailed
    ? errors.every(source => source.error?.code === 'unsupported' || source.error?.code === 'forbidden') ? 'Unsupported' : 'Failed'
    : 'Partial';
  const factStatus = input.found && !allFailed && input.valid !== false ? 'FOUND' : complete ? 'ABSENT' : 'UNKNOWN';
  return ctx.evidence({ entity: { mint: ctx.mint, ...input.entity }, observationWindow: input.window ?? null,
    scope: input.scope, scopeComplete: complete, coverage, factStatus, method: input.method,
    fields: allFailed || input.valid === false ? {} : input.fields ?? {}, limitations: input.limitations ?? [], sources: input.sources });
}

const pageLimit = 2;
const pageCoverage = (page: Paged<unknown>) => ({ attemptedPages: page.sources.length, returnedPages: page.pagesRead,
  providerRows: page.rows.length + page.invalidRows, invalidRows: page.invalidRows, terminalCursor: page.terminalCursor });
const pageNotes = (limit: string | undefined, conflict = false) => [
  ...(limit ? [limit] : []), ...(conflict ? ['Conflicting duplicate provider row IDs prevent a complete result.'] : []),
];
const token = (ctx: Context) => ctx.observations.token_metadata?.token;
const pool = (ctx: Context) => ctx.observations.indexed_pools?.pool;
const window = (ctx: Context) => ctx.observations.indexed_pools?.window;
const creator = (ctx: Context) => token(ctx)?.developer_address ?? undefined;

const tools = {
  async token_metadata(ctx: Context) {
    const response = await ctx.cg.call('tokenInfo', ctx.mint, {}, ctx.budget);
    const value = response.value?.address === ctx.mint ? response.value : undefined;
    const evidence = record(ctx, { sources: [response.source], scope: 'Provider token identity and current metadata for the submitted mint',
      method: 'Validate returned mint; extract provider creator and authority flags', found: Boolean(value), complete: Boolean(value),
      fields: value ? { creatorAddress: value.developer_address ?? null, freezeAuthority: value.freeze_authority ?? null,
        mintAuthority: value.mint_authority ?? null, creatorHoldingPercentage: value.developer_holding_percentage ?? null,
        holderCount: value.holders?.count ?? null, top10SupplyPercentage: value.holders?.distribution_percentage?.top_10 ?? null,
        holderSnapshotUpdatedAt: value.holders?.last_updated ?? null,
        migrationCompleted: value.launchpad_details?.completed ?? null,
        migrationDestinationPool: value.launchpad_details?.migrated_destination_pool_address ?? null } : {},
      limitations: ['Creator identity is a provider attribution. Authority and holdings describe the retrieval snapshot.'],
    });
    return { token: value, evidence };
  },

  async mint_verification(ctx: Context) {
    const account = await ctx.rpc.getMintAccount(ctx.mint, ctx.budget);
    const observed = account.value;
    const decoded = observed?.state === 'present' && observed.decode.ok ? observed : undefined;
    // The supply endpoint only adds value as a decoder cross-check for Token-2022 mints that carry extensions.
    const wantsSupply = decoded?.decode.ok && decoded.decode.program === 'token_2022' && decoded.decode.extensions.length > 0 &&
      ctx.budget.remaining('solana_rpc') > 0 && !ctx.budget.expired;
    const supply = wantsSupply ? await ctx.rpc.getTokenSupply(ctx.mint, ctx.budget) : undefined;
    const check = decoded && supply?.value ? checkSupply(decoded, supply.value) : undefined;
    const conflict = check?.outcome === 'conflict';
    const built = observed ? mintFields(observed) : { found: false, fields: {}, limitations: [] };
    const evidence = record(ctx, { sources: [account.source], scope: controlScope,
      method: 'getAccountInfo at finalized commitment; verify program owner, account layout, initialization, optional-authority encodings and extension bounds',
      found: built.found && !conflict, complete: built.found && !conflict,
      fields: conflict ? { verificationOutcome: 'decoder_supply_conflict', rpcSlot: observed!.slot, commitment: 'finalized' } : built.fields,
      limitations: [...built.limitations, ...(conflict ? ['The decoded supply or decimals disagree with getTokenSupply. Control values were withheld.'] : [])] });
    const checks: EvidenceItem[] = [];
    if (evidence.factStatus === 'FOUND') ctx.onEvidence?.(evidence);
    const supplyEvidence = supply ? record(ctx, { sources: [supply.source], scope: supplyScope,
      method: 'getTokenSupply at finalized commitment compared with decoded mint supply and decimals', found: check ? !conflict : false,
      complete: check ? !conflict : false, fields: check?.fields ?? {},
      limitations: ['Snapshots at different slots are not simultaneous. Supply can change through minting or burning between slots.',
        'Minted supply does not establish circulating supply.'] }) : undefined;
    if (supplyEvidence) { checks.push(supplyEvidence); if (supplyEvidence.factStatus === 'FOUND') ctx.onEvidence?.(supplyEvidence); }
    const metadata = ctx.observations.token_metadata;
    if (metadata) {
      const providerSource = metadata.evidence.sources[0];
      const verified = evidence.factStatus === 'FOUND';
      const rpcState = (field: string): AuthorityState => verified && (evidence.fields[field] === 'active' || evidence.fields[field] === 'none')
        ? evidence.fields[field] as AuthorityState : 'unknown';
      const providerKnown = metadata.evidence.factStatus === 'FOUND' && !providerSource?.error;
      const mint = compareAuthority(providerKnown ? metadata.token?.mint_authority : null, rpcState('mintAuthorityState'));
      const freeze = compareAuthority(providerKnown ? metadata.token?.freeze_authority : null, rpcState('freezeAuthorityState'));
      const comparable = (value: Comparison) => value === 'agree' || value === 'contradiction' || value === 'possible_timing_difference';
      const reconciliation = record(ctx, { sources: [...metadata.evidence.sources, account.source], scope: reconciliationScope,
        method: 'Compare provider authority flags with decoded finalized RPC authority fields; keep both observation contexts',
        found: comparable(mint) || comparable(freeze), complete: comparable(mint) && comparable(freeze),
        fields: { providerMintAuthority: providerKnown ? metadata.token?.mint_authority ?? null : null,
          providerFreezeAuthority: providerKnown ? metadata.token?.freeze_authority ?? null : null,
          providerRetrievedAt: providerSource?.retrievedAt ?? null, providerCached: providerSource?.cached ?? null,
          providerObservationSlot: null, observationOrder: 'unknown',
          rpcRetrievedAt: account.source.retrievedAt, rpcSlot: observed?.slot ?? null,
          rpcMintAuthorityState: rpcState('mintAuthorityState'), rpcFreezeAuthorityState: rpcState('freezeAuthorityState'),
          mintAuthorityComparison: mint, freezeAuthorityComparison: freeze,
          mintRevocationRequiresOrder: revocationOrder(mint), freezeRevocationRequiresOrder: revocationOrder(freeze) },
        limitations: ['CoinGecko does not report a chain slot for these flags. Retrieval timestamps do not establish observation order.',
          'For a continuous mint account, an authority can go from active to revoked. The reverse transition is unavailable through SetAuthority.',
          'The comparison does not verify historical mint-account continuity, revocation, or use of an authority.'] });
      checks.push(reconciliation);
      if (reconciliation.factStatus === 'FOUND') ctx.onEvidence?.(reconciliation);
    }
    return { evidence, checks, control: observed };
  },

  async indexed_pools(ctx: Context) {
    const response = await ctx.cg.call('tokenPools', ctx.mint, { page: 1, include_inactive_source: true }, ctx.budget);
    const eligible = (row: Pool) => Date.parse(row.attributes.pool_created_at ?? '') <= ctx.budget.now() &&
      row.relationships.base_token.data.id === `solana_${ctx.mint}`;
    const rows = (response.value ?? []).filter(eligible);
    const earliest = selectPool(rows, ctx.mint);
    const migration = token(ctx)?.launchpad_details?.migrated_destination_pool_address;
    const defaultPool = rows.find(row => row.attributes.address === migration) ?? earliest;
    const requested = ctx.poolHint ? rows.find(row => row.attributes.address === ctx.poolHint) : undefined;
    const lookup = ctx.poolHint && !requested ? await ctx.cg.call('poolByAddress', ctx.poolHint, {}, ctx.budget) : undefined;
    const fetched = lookup?.value;
    const hinted = requested ?? (fetched && fetched.attributes.address === ctx.poolHint && eligible(fetched) ? fetched : undefined);
    const value = ctx.poolHint ? hinted : defaultPool;
    const coin = value?.relationships.quote_token?.data.id;
    const quoteMint = coin?.startsWith('solana_') && isSolanaAddress(coin.slice(7)) ? coin.slice(7) : undefined;
    const createdAt = value?.attributes.pool_created_at;
    const origin = createdAt ? Date.parse(createdAt) : 0;
    const now = ctx.budget.now();
    const to = Math.floor(Math.min(origin + 86_400_000, now) / 1000) * 1000;
    const observation = origin > 0 && to > origin ? { from: createdAt!, to: new Date(to).toISOString() } : undefined;
    const day = origin > 0 ? Math.floor(origin / 86_400_000) * 86_400_000 : 0;
    const dayEnd = Math.min(day + 86_400_000, Math.floor(now / 1000) * 1000);
    const depositWindow = day && dayEnd > day ? { from: new Date(day).toISOString(), to: new Date(dayEnd).toISOString() } : undefined;
    const evidence = record(ctx, { sources: [response.source, ...(lookup ? [lookup.source] : [])], scope: 'Dated base-mint match for the investigation venue',
      method: 'Verify the base mint and optional audit pool. Prefer an indexed migration destination, then earliest dated match.', found: Boolean(value),
      entity: { pool: value?.attributes.address },
      fields: { poolsReturned: response.value?.length ?? null, eligiblePools: rows.length,
        baselineEarliestPool: earliest?.attributes.address ?? null, defaultPool: defaultPool?.attributes.address ?? null,
        requestedAuditPool: ctx.poolHint ?? null, windowSelection: ctx.poolHint ? 'audit_pool' : defaultPool?.attributes.address === migration && migration ? 'migration_destination' : 'earliest_indexed',
        ...(value ? { indexedPoolCreatedAt: createdAt ?? null, indexedQuoteMint: quoteMint ?? null, liveness: liveness(value),
        volumeUsd24h: value.attributes.volume_usd?.h24 ?? null, buys24h: value.attributes.transactions?.h24?.buys ?? null,
        sells24h: value.attributes.transactions?.h24?.sells ?? null, reserveSnapshotUsd: value.attributes.reserve_in_usd ?? null } : {}) },
      limitations: ['The returned pools page is a sample. Pool creation anchors the window and may postdate the token launch.',
        ...(ctx.poolHint && !hinted ? ['The requested pool could not be verified against the submitted mint.'] : []),
        ...(observation && to < origin + 86_400_000 ? ['The initial observation window is still open; results end at the declared cutoff.'] : [])],
    });
    return { pool: value, quoteMint, window: observation, depositWindow, evidence };
  },

  async launch_tape(ctx: Context) {
    const observed = window(ctx)!;
    const address = pool(ctx)!.attributes.address;
    const pages = await paginate((cursor, page) => ctx.cg.call('poolTradeRange', address,
      { ...observed, token: 'base', cursor, per_page: pageSize }, ctx.budget, page), pageLimit);
    const summary = summarizeTape(pages.rows.map(row => ({ ...row, pool_address: row.pool_address ?? address })), ctx.mint, address, observed);
    const outsideScope = pages.rows.some(row => (row.pool_address !== undefined && row.pool_address !== address) ||
      !inWindow(row.block_timestamp, observed) || (row.kind === 'buy' ? row.to_token_address : row.from_token_address) !== ctx.mint);
    const wallet = creator(ctx);
    const drawdown = summary.conflict ? undefined : observedDrawdown(summary.trades);
    const evidence = record(ctx, { sources: pages.sources, window: observed, entity: { pool: address, wallet },
      scope: 'Indexed token trade fills for the selected pool and observation window',
      method: 'Deduplicate by provider fill ID; filter by pool and mint; compare observed mint prices at distinct times',
      found: summary.trades.length > 0, complete: pages.complete && !summary.conflict && !outsideScope, valid: !summary.conflict,
      fields: { ...pageCoverage(pages), distinctDecodedFillIds: uniqueRows(pages.rows).rows.length,
        observedFills: summary.trades.length, observedTransactions: new Set(summary.trades.map(row => row.tx_hash)).size,
        firstObservedBuyAt: summary.firstBuy?.block_timestamp ?? null, firstObservedSellAt: summary.firstSell?.block_timestamp ?? null,
        ...drawdown,
        ...(wallet && !summary.conflict ? walletCashFlow(summary.trades, wallet) : {}) },
      limitations: ['Indexed fills cover only the queried venue and window. Cash flow uses available USD fill notional and excludes fees, cost basis and other venues.',
        ...pageNotes(pages.limitation, summary.conflict), ...(outsideScope ? ['The response included fills outside the requested pool, mint or window.'] : [])],
    });
    return { ...summary, trades: summary.conflict ? [] : summary.trades, evidence };
  },

  async creator_pnl(ctx: Context) {
    const wallet = creator(ctx)!;
    const response = await ctx.cg.call('walletPnl', wallet, { networks: 'solana', per_page: 50 }, ctx.budget);
    const matches = response.value?.wallet_address === wallet
      ? response.value.token_stats.filter(row => row.network === 'solana' && row.address === ctx.mint) : [];
    const value = matches.length === 1 ? matches[0] : undefined;
    const evidence = record(ctx, { sources: [response.source], entity: { wallet }, scope: 'Provider-reported realized and unrealized PnL for the submitted mint',
      method: 'Match token_stats by exact network and mint; exclude wallet-wide totals', found: value?.realized_pnl_usd != null,
      complete: value?.realized_pnl_usd != null,
      fields: { walletTokenRows: response.value?.token_stats.length ?? null, matchingMintRows: matches.length,
        providerRealizedPnlUsd: value?.realized_pnl_usd ?? null, providerUnrealizedPnlUsd: value?.unrealized_pnl_usd ?? null },
      limitations: ['The wallet PnL response is ranked and paginated. The provider PnL window is unspecified. An unreturned token has unknown PnL.'],
    });
    return { realized: value?.realized_pnl_usd ?? undefined, evidence };
  },

  async creator_deposits(ctx: Context) {
    const observed = ctx.observations.indexed_pools!.depositWindow!;
    const wallet = creator(ctx)!;
    const pages = await paginate((cursor, page) => ctx.cg.call('transfers', wallet,
      { ...observed, direction: 'in', cursor, per_page: pageSize }, ctx.budget, page), pageLimit);
    const { candidates, conflict } = depositCandidates(pages.rows, wallet, observed);
    const outsideScope = pages.rows.some(row => row.to_address !== wallet || row.direction !== 'in' ||
      row.block_timestamp < observed.from || row.block_timestamp >= observed.to);
    const evidence = record(ctx, { sources: pages.sources, window: observed, entity: { wallet },
      scope: 'Provider-indexed inbound transfer candidates to the creator on the UTC day of the selected pool',
      method: 'Filter by recipient, direction and half-open UTC day. Deduplicate provider row IDs.',
      found: candidates.length > 0, complete: pages.complete && !conflict && !outsideScope, valid: !conflict,
      fields: { ...pageCoverage(pages), distinctDecodedTransferIds: uniqueRows(pages.rows).rows.length,
        candidateRows: candidates.length, candidateSenders: new Set(candidates.map(row => row.from_address)).size,
        candidateTransactions: new Set(candidates.map(row => row.tx_hash)).size },
      limitations: ['Provider rows are candidates until an independent parsed instruction verifies the payment.', ...pageNotes(pages.limitation, conflict),
        ...(outsideScope ? ['The response included transfers outside the requested recipient, direction or window.'] : [])],
    });
    return { candidates: conflict ? [] : candidates, evidence };
  },

  async ranked_traders(ctx: Context) {
    const response = await ctx.cg.call('topTraders', ctx.mint, { traders: traderLimit }, ctx.budget);
    const traders = response.value ?? [];
    const valid = new Set(traders.map(row => row.address)).size === traders.length;
    const evidence = record(ctx, { sources: [response.source], scope: 'Provider-ranked wallet slice for the submitted mint',
      method: 'Read nested traders array and preserve provider decimal strings', found: traders.length > 0,
      complete: response.value !== undefined && valid, valid,
      fields: { requestedTraderCount: Number(traderLimit), returnedTraderCount: traders.length,
        rankedWalletAddresses: traders.map(row => row.address),
        rankedRowsWithRealizedPnl: traders.filter(row => row.realized_pnl_usd != null).length },
      limitations: ['The leaderboard is a returned slice. Rankings and realized PnL do not establish trading time, identity or relationships.'],
    });
    return { traders: valid ? traders : [], evidence };
  },

  async transaction_verification(ctx: Context) {
    const observed = ctx.observations.indexed_pools!.depositWindow!;
    const wallet = creator(ctx)!;
    const candidates = ctx.observations.creator_deposits!.candidates;
    const grouped = Map.groupBy(candidates, row => row.tx_hash);
    const rankedWallets = new Set(ctx.observations.ranked_traders?.traders.map(row => row.address));
    const ranked = [...grouped].map(([tx, rows]) => {
      const senders = new Set(rows.map(row => row.from_address));
      return { tx, rows, senders: senders.size, overlap: [...senders].filter(sender => rankedWallets.has(sender)).length,
        native: new Set(rows.filter(row => row.token_address === systemProgram).map(row => row.from_address)).size };
    }).sort((a, b) => b.overlap - a.overlap || b.senders - a.senders || b.native - a.native || a.tx.localeCompare(b.tx));
    const selected = ranked.slice(0, Math.min(14, ctx.budget.remaining('solana_rpc')));
    const checks: EvidenceItem[] = [];
    const verified: Verified[] = [];
    let proved = 0;
    for (let index = 0; index < selected.length && !ctx.budget.expired; index += 2) {
      const batch = await Promise.all(selected.slice(index, index + 2).map(async ({ tx, rows }) => {
        const response = await ctx.rpc.getTransaction(tx, ctx.budget);
        const rpc = response.value;
        const matches = rpc ? matchDepositInstructions(rpc, rows, wallet, observed) : [];
        const deposits = matches.map(match => match.candidate);
        const instructions = matches.map(match => match.instruction);
        return { tx, response, deposits, instructions, rpc, candidateRows: rows.length, covered: deposits.length === rows.length };
      }));
      for (const { tx, response, deposits, instructions, rpc, candidateRows, covered } of batch) {
        if (covered) proved++;
        const evidence = record(ctx, { sources: [response.source], window: observed, entity: { wallet, tx },
          scope: 'Candidate signature and transfer direction in a finalized Solana transaction',
          method: 'Match finalized signature, time, parsed payment direction, asset, amount and signing source owner',
          found: deposits.length > 0, complete: covered,
          fields: rpc ? { transactionReturned: true, executionSucceeded: rpc.success, slot: rpc.slot,
            signerCount: rpc.signers.length, creatorSigned: rpc.signers.includes(wallet),
            creatorPaidFee: rpc.feePayer === wallet, feePayerAddress: rpc.feePayer, signerAddresses: rpc.signers, verifiedDepositRows: deposits.length,
            candidateRows,
            verifiedSenders: [...new Set(deposits.map(row => row.from_address))],
            verifiedAssets: [...new Set(deposits.map(row => row.token_address))],
            blockTime: rpc.blockTime == null ? null : new Date(rpc.blockTime * 1000).toISOString() }
            : { transactionReturned: false, candidateRows },
          limitations: covered ? [] : ['Some candidate deposits could not be independently verified for this signature.'],
        });
        checks.push(evidence);
        if (rpc && deposits.length) verified.push({ tx, rpc, deposits, instructions, evidence });
        if (evidence.factStatus === 'FOUND') ctx.onEvidence?.(evidence);
      }
    }
    const returned = checks.filter(item => item.fields.transactionReturned === true);
    const successful = returned.filter(item => item.fields.executionSucceeded === true);
    const evidence = record(ctx, { sources: [...new Set(checks.flatMap(item => item.sources))], window: observed, entity: { wallet },
      scope: 'RPC verification of provider-indexed creator deposit candidates',
      method: 'Aggregate independently matched candidate payments across the finalized transaction set', found: verified.length > 0,
      complete: proved === ranked.length && ranked.length > 0,
      fields: { candidateSignatures: ranked.length, selectedSignatures: selected.length, checkedSignatures: checks.length,
        returnedSignatures: returned.length, successfulSignatures: successful.length,
        successfulSingleSignerSignatures: successful.filter(item => item.fields.signerCount === 1).length,
        rateLimitedLookups: checks.filter(item => item.sources.some(source => source.error?.code === 'rate_limited')).length,
        coalescedLookups: checks.filter(item => item.sources.some(source => source.coalesced)).length,
        verifiedSignatures: verified.length, fullyMatchedSignatures: proved,
        verifiedDepositRows: verified.reduce((count, entry) => count + entry.deposits.length, 0) },
      limitations: ['Lookup ranks signature groups by distinct ranked-slice candidate senders, total distinct senders, then native senders. Rank uses addresses only.',
        ...(proved < ranked.length ? ['Some candidates were unverified or outside the RPC lookup sample.'] : []),
        'Single-signer transactions establish signature structure only.'],
    });
    return { evidence, checks, verified };
  },

  async withdrawal_verification(ctx: Context) {
    const event = withdrawalCandidate(ctx.observations)!;
    const response = await ctx.rpc.getTransaction(event.signature, ctx.budget);
    const tx = response.value;
    const check = reconcileWithdrawal(event, tx);
    const evidence = record(ctx, { sources: [response.source], window: window(ctx), entity: { pool: event.pool, tx: event.signature },
      scope: 'Finalized PumpSwap withdrawal for one indexed removal',
      method: check.fields?.proofMethod === '1.6.0'
        ? 'Match slot, time, signer, LP burn, vault debits, recipient transfers and account lifecycles. Reconcile both amounts by mint in raw units.'
        : 'Match slot, time, signer, withdraw instruction, LP burn, vault and recipient balances, and both indexed amounts in raw units.',
      found: !!check.fields, complete: !!check.fields,
      fields: { eventId: event.id, executionSucceeded: tx?.success ?? null, slot: tx?.slot ?? null,
        blockTime: tx?.blockTime == null ? null : new Date(tx.blockTime * 1000).toISOString(),
        ...(check.fields ?? { operation: 'UNKNOWN' }) },
      limitations: [check.reason ?? 'Fractions refer to each vault immediately before this transaction. They do not measure a share of pool value or LP supply.',
        ...(check.fields?.proofMethod === '1.6.0' ? ['Account closure does not establish net proceeds or a native SOL amount. Fees and rent are excluded.'] : []),
        'A signer is a transaction participant. Ownership, motive and price causation remain unknown.'] });
    return { eventId: event.id, evidence };
  },

  async liquidity_events(ctx: Context) {
    const venue = pool(ctx)!;
    const address = venue.attributes.address;
    const observed = window(ctx)!;
    const dex = venue.relationships.dex.data.id;
    const quoteMint = ctx.observations.indexed_pools?.quoteMint ?? null;
    const { pages, coverage, historyFrom, observedRemovalVolumeUsd, events } = await readLiquidity(ctx.cg,
      { pool: address, dex, baseMint: ctx.mint, quoteMint, window: observed }, ctx.budget);
    const limitations = ['CoinGecko indexed this event. This does not establish creator responsibility, intent, price causation or independently verified DEX semantics.'];
    const checks = events.map(({ event, source }) => record(ctx, { sources: [source], window: observed,
      entity: { pool: address, tx: event.signature }, scope: removalEventScope,
      method: 'Validate the event resource, signature, pool request and observation window', found: true, complete: true,
      fields: { eventId: event.id, kind: event.kind, blockNumber: event.blockNumber, blockTime: event.at,
        reportedSender: event.reportedSender, baseMint: event.baseMint, quoteMint: event.quoteMint, baseAmount: event.baseAmount,
        quoteAmount: event.quoteAmount, basePriceUsd: event.basePriceUsd, quotePriceUsd: event.quotePriceUsd, volumeUsd: event.volumeUsd }, limitations }));
    const evidence = record(ctx, { sources: pages.sources, window: observed, entity: { pool: address },
      scope: 'Removal events within the window in the provider-indexed pool liquidity feed',
      method: 'Page the filtered removal feed within budget and validate event identities, history, pool and window scope',
      found: events.length > 0, complete: coverage.status === 'complete',
      fields: { ...pageCoverage(pages), coverageIssues: coverage.issues, historyFrom, excludedRows: coverage.excludedRows,
        observedRemovalCount: events.length, firstObservedRemovalAt: events[0]?.event.at ?? null, observedRemovalVolumeUsd },
      limitations: [...limitations, ...(coverage.status === 'complete' ? [] : ['Provider coverage of the requested scope is incomplete.']),
        ...pageNotes(pages.limitation, coverage.issues.includes('conflicting_event_ids'))],
    });
    return { evidence, checks, liquidity: { network: 'solana', dex, pool: address, window: observed, historyFrom, coverage,
      observedRemovalVolumeUsd, evidenceIds: [evidence.id], events: events.map(({ event }, index) => ({ ...event, evidenceIds: [checks[index].id] }))
    } satisfies LiquidityIntelligence };
  },
} satisfies { [K in Tool]: (ctx: Context) => Promise<NonNullable<Observations[K]>> };

export async function runTool<K extends Tool>(tool: K, ctx: Context): Promise<NonNullable<Observations[K]>> {
  if (!Object.hasOwn(tools, tool)) throw new Error('Unknown investigation tool');
  return await tools[tool](ctx) as NonNullable<Observations[K]>;
}
