import type { Edge, EvidenceItem, Report, StopReason, TimelineRecord, TraceStep, VerifiedTransaction, WalletNode, WalletRole } from '../shared/contract.ts';
import type { Budget, Result } from '../providers/transport.ts';
import type { Decoded } from '../providers/coingecko-schemas.ts';
import { holderLimit } from '../providers/coingecko.ts';
import type { EvidenceFactory } from './evidence.ts';
import { exact, sum, validateReport } from './evidence.ts';
import { dataAttribution } from '../shared/contract.ts';
import { buildFindings } from '../shared/findings.ts';
import { qualifyingMultiSigner, evaluate, h3Facts } from './hypotheses.ts';
import type { Observations } from './investigation-tools.ts';
import { holderIntelligence } from './holder-intelligence.ts';
import { profiles } from './scheduler.ts';
import type { ProfileId } from './scheduler.ts';
import { resolveVerdict } from './verdict.ts';
import { reconstructCapital } from './capital-reconstruction.ts';

function verifiedTransactions(s: Observations, make: EvidenceFactory, items: EvidenceItem[]): VerifiedTransaction[] {
  const transactions: VerifiedTransaction[] = [];
  const ranked = s.ranked_traders?.evidence.scopeComplete ? s.ranked_traders : undefined;
  const addresses = new Set(ranked?.traders.map(row => row.address));
  for (const entry of s.transaction_verification?.verified ?? []) {
    const { tx, rpc, evidence } = entry;
    const transaction: VerifiedTransaction = { signature: tx, slot: rpc.slot, at: new Date(rpc.blockTime! * 1000).toISOString(),
      feePayer: rpc.feePayer, signers: rpc.signers, evidenceIds: [evidence.id], deposits: [] };
    for (const proof of entry.instructions) {
      const accounts = rpc.tokenAccounts?.[proof.instruction];
      const item = make({ ...evidence, entity: { ...evidence.entity, wallet: proof.source },
        scope: 'Parsed transfer instruction independently matched to a deposit candidate', method: 'Match direction, asset and exact base units to a verified candidate in a finalized signature',
        factStatus: 'FOUND', scopeComplete: true, coverage: 'Sufficient',
        fields: { instructionIndex: proof.instruction, senderAddress: proof.source, recipientAddress: proof.destination,
          ...(accounts ? { sourceTokenAccount: accounts.source, destinationTokenAccount: accounts.destination } : {}),
          assetAddress: proof.asset, exactBaseUnits: proof.amountRaw, assetDecimals: proof.decimals,
          slot: rpc.slot, blockTime: transaction.at },
        limitations: ['This instruction identifies a sampled payment. Purpose and wallet ownership are outside the scope.'] });
      items.push(item);
      const matched = ranked ? addresses.has(proof.source) : null;
      transaction.deposits.push({ instruction: proof.instruction, sender: proof.source, recipient: proof.destination,
        ...(accounts ? { sourceAccount: accounts.source, destinationAccount: accounts.destination } : {}),
        asset: proof.asset, rawAmount: proof.amountRaw, decimals: proof.decimals, rankedTrader: matched,
        evidenceIds: [item.id, ...(matched && ranked ? [ranked.evidence.id] : [])] });
    }
    transactions.push(transaction);
  }
  return transactions.sort((a, b) => a.slot - b.slot || a.signature.localeCompare(b.signature));
}

function graphAndTimeline(s: Observations, makeEvidence: EvidenceFactory, evidence: EvidenceItem[]) {
  const nodes = new Map<string, WalletNode>();
  const edges: Edge[] = [];
  const timeline: TimelineRecord[] = [];
  const addWallet = (address: string, role: WalletRole, id: string) => {
    const node = nodes.get(address) ?? { address, roles: [], evidenceIds: [] };
    if (!node.roles.includes(role)) node.roles.push(role);
    if (!node.evidenceIds.includes(id)) node.evidenceIds.push(id);
    nodes.set(address, node);
  };
  const token = s.token_metadata?.token;
  const creator = token?.developer_address;
  const pools = s.indexed_pools;
  const tape = s.launch_tape;
  const deposits = s.transaction_verification?.verified ?? [];
  const addTimeline = (at: string, kind: TimelineRecord['kind'], id: string) => timeline.push({ at, kind, evidenceIds: [id] });
  if (creator) addWallet(creator, 'creator_address', s.token_metadata!.evidence.id);
  if (pools?.pool?.attributes.pool_created_at) addTimeline(pools.pool.attributes.pool_created_at, 'indexed_pool_created', pools.evidence.id);
  if (tape?.evidence.factStatus === 'FOUND') {
    if (tape.firstBuy) addTimeline(tape.firstBuy.block_timestamp, 'first_observed_buy', tape.evidence.id);
    if (tape.firstSell) addTimeline(tape.firstSell.block_timestamp, 'first_observed_sell', tape.evidence.id);
    const priceAt = tape.evidence.fields.priceAt;
    if (typeof priceAt === 'string') addTimeline(priceAt, 'observed_price_drawdown', tape.evidence.id);
    const cutoff = Date.parse(pools!.window!.from) + 5 * 60_000;
    const early = new Map<string, string>();
    for (const trade of tape.trades) {
      if (trade.kind !== 'buy' || !trade.tx_from_address || Date.parse(trade.block_timestamp) > cutoff || early.has(trade.tx_from_address)) continue;
      early.set(trade.tx_from_address, trade.block_timestamp);
      if (early.size === 8) break;
    }
    for (const [wallet, firstObservedBuyAt] of early) {
      const item = makeEvidence({ ...tape.evidence, entity: { ...tape.evidence.entity, wallet },
        scope: 'Observed buy within five minutes of indexed pool creation',
        method: 'Compare earliest available buy fill timestamp to the indexed pool creation timestamp',
        fields: { firstObservedBuyAt, earlyWindowMinutes: 5 } });
      evidence.push(item);
      addWallet(wallet, 'early_buyer', item.id);
    }
  }
  const ranked = s.ranked_traders;
  if (ranked?.evidence.factStatus === 'FOUND') {
    const profitable = ranked.traders.filter(row => row.realized_pnl_usd != null && exact(row.realized_pnl_usd).gt(0)).slice(0, 5);
    for (const trader of profitable) {
      const item = makeEvidence({ ...ranked.evidence, entity: { ...ranked.evidence.entity, wallet: trader.address },
        scope: 'Positive provider-reported realized PnL in the returned ranked slice',
        method: 'Compare the provider-reported mint-specific realized PnL to zero using decimal arithmetic',
        fields: { providerRealizedPnlUsd: trader.realized_pnl_usd! } });
      evidence.push(item);
      addWallet(trader.address, 'high_pnl_trader', item.id);
    }
  }
  if (creator) {
    const appearances = new Map<string, Map<string, string>>();
    const slots = new Map<number, { wallet: string; tx: string; id: string }[]>();
    for (const entry of deposits) {
      for (const wallet of new Set(entry.deposits.map(row => row.from_address))) {
        addWallet(wallet, 'creator_linked_deposit_wallet', entry.evidence.id);
        const edge = { from: wallet, to: creator, evidenceIds: [entry.evidence.id], transactionSignatures: [entry.tx] };
        edges.push({ ...edge, kind: 'deposited_to_creator_in_tx' });
        if (qualifyingMultiSigner(entry, creator)) edges.push({ ...edge, kind: 'cosigned_with_creator' });
        const landed = appearances.get(wallet) ?? new Map();
        landed.set(entry.tx, entry.evidence.id);
        appearances.set(wallet, landed);
        const slot = slots.get(entry.rpc.slot) ?? [];
        slot.push({ wallet, tx: entry.tx, id: entry.evidence.id });
        slots.set(entry.rpc.slot, slot);
      }
    }
    for (const [wallet, transactions] of appearances) {
      if (transactions.size < 2) continue;
      edges.push({ from: wallet, to: creator, kind: 'appears_in_multiple_deposit_txs',
        transactionSignatures: [...transactions.keys()], evidenceIds: [...transactions.values()] });
    }
    for (const participants of slots.values()) {
      // One representative edge per slot keeps the visualization linear in the number of checked transactions.
      let first = participants[0];
      let second = participants.find(entry => entry.tx !== first.tx && entry.wallet !== first.wallet);
      if (!second) {
        second = participants.find(entry => entry.tx !== first.tx);
        const alternate = second && participants.find(entry => entry.tx !== second!.tx && entry.wallet !== second!.wallet);
        if (!alternate) continue;
        first = alternate;
      }
      if (second) edges.push({ from: first.wallet, to: second.wallet, kind: 'same_slot_as',
        transactionSignatures: [first.tx, second.tx], evidenceIds: [first.id, second.id] });
    }
  }
  return { graph: { nodes: [...nodes.values()], edges }, timeline };
}

export function assembleReport(input: { id: string; mint: string; budget: Budget; observations: Observations;
  makeEvidence: EvidenceFactory; trace: TraceStep[]; stop: StopReason; topHolders?: Result<Decoded<'topHolders'>>; profile?: ProfileId;
  objectives?: Report['meta']['objectives'] }): Report {
  const { id, mint, budget, observations: s, makeEvidence, trace, stop } = input;
  const profile = profiles[input.profile ?? 'standard'];
  const items = Object.values(s).flatMap(value => [value.evidence, ...('checks' in value ? value.checks as EvidenceItem[] : [])]);
  const facts = h3Facts(s);
  const hypotheses = evaluate(s);
  const h3 = hypotheses[2];
  const basis = [s.creator_deposits, s.transaction_verification, s.ranked_traders].flatMap(v => v ? [v.evidence] : []);
  if (s.creator_deposits && s.token_metadata?.token?.developer_address) {
    const candidates = new Set(s.creator_deposits.candidates.map(row => row.from_address));
    const candidateMatches = s.ranked_traders?.traders.filter(row => candidates.has(row.address));
    const candidateScopeKnown = s.creator_deposits.evidence.factStatus !== 'UNKNOWN';
    const verifiedScopeKnown = facts.senders.size > 0 || s.creator_deposits.evidence.factStatus === 'ABSENT' ||
      s.transaction_verification?.evidence.scopeComplete;
    const candidateReportedSum = candidateScopeKnown && candidateMatches?.every(row => row.realized_pnl_usd != null) && s.ranked_traders?.evidence.scopeComplete
      ? sum(candidateMatches.map(row => row.realized_pnl_usd!)) : null;
    const complete = basis.every(item => item.scopeComplete && item.sources.every(source => !source.error)) && (facts.realized !== undefined && basis.length === 3 ||
      candidates.size === 0 && s.creator_deposits.evidence.factStatus === 'ABSENT');
    const summary = makeEvidence({ entity: { mint, wallet: s.token_metadata!.token!.developer_address! },
      observationWindow: s.creator_deposits.evidence.observationWindow, scope: 'Verified deposit senders and matched ranked-trader slice',
      scopeComplete: complete, coverage: complete ? 'Sufficient' : 'Partial',
      factStatus: facts.senders.size > 0 ? 'FOUND' : complete ? 'ABSENT' : 'UNKNOWN',
      fields: { candidateSenders: candidates.size, verifiedSenders: facts.senders.size, qualifyingTransactions: facts.multiSignerCount,
        requiredVerifiedSenders: 3, requiredQualifyingTransactions: 1,
        returnedRankedWallets: s.ranked_traders?.evidence.scopeComplete ? s.ranked_traders.traders.length : null,
        providerCandidateRankedWallets: candidateScopeKnown && s.ranked_traders?.evidence.scopeComplete ? candidateMatches?.length ?? null : null,
        unverifiedCandidateProviderRealizedPnlUsd: candidateReportedSum,
        matchedRankedWallets: verifiedScopeKnown && s.ranked_traders?.evidence.scopeComplete ? facts.linkedCount : null,
        matchedRankedWalletsWithRealizedPnl: verifiedScopeKnown && s.ranked_traders?.evidence.scopeComplete ? facts.linkedWithRealizedPnl : null,
        linkedProviderRealizedPnlUsd: facts.realized ?? null },
      method: 'Count verified addresses and qualifying transactions, then sum exact-decimal realized PnL of matched provider rows',
      limitations: ['The reported PnL is for the provider-ranked slice and has an unspecified time window. It does not measure transfer proceeds.',
        'The provider-only candidate overlap is an unverified comparison. The H3 decision uses the independently verified overlap.'],
      sources: basis.flatMap(item => item.sources),
    });
    items.push(summary);
    h3.evidenceIds.push(summary.id);
  }
  const verdict = resolveVerdict(hypotheses, { metadata: s.token_metadata?.evidence, venue: s.indexed_pools?.evidence,
    deposits: s.creator_deposits?.evidence, stop });
  const { graph, timeline } = graphAndTimeline(s, makeEvidence, items);
  const creator = s.token_metadata?.token?.developer_address;
  const pool = s.indexed_pools?.pool;
  const symbol = s.token_metadata?.token?.symbol;
  const state = stop === 'provider_unavailable' && (profile.id === 'standard' || !items.some(item => item.factStatus === 'FOUND'))
    ? 'unavailable' : stop !== 'converged' ||
      hypotheses.some(item => item.result === 'insufficient_evidence') || items.some(item => item.coverage === 'Failed' || item.coverage === 'Unsupported') ||
      [s.launch_tape, s.creator_deposits, s.transaction_verification, s.liquidity_events, s.withdrawal_verification]
        .some(item => item && !item.evidence.scopeComplete) ? 'partial' : 'completed';
  const holders = holderIntelligence(mint, s, Number(holderLimit), makeEvidence, items, input.topHolders);
  const transactions = verifiedTransactions(s, makeEvidence, items);
  const depositWindow = s.indexed_pools?.depositWindow;
  const ranked = s.ranked_traders?.evidence.scopeComplete ? s.ranked_traders : undefined;
  const capital = creator && depositWindow && s.creator_deposits ? reconstructCapital({ creator, window: depositWindow,
    transactions, candidates: s.creator_deposits.evidence, verification: s.transaction_verification?.evidence,
    ranked: ranked && { addresses: ranked.traders.map(item => item.address), evidenceIds: [ranked.evidence.id] },
    holders: holders?.top ? { addresses: holders.top.rows.map(item => item.address), evidenceIds: holders.top.evidenceIds } : undefined,
  }) : undefined;
  const indexedLiquidity = s.liquidity_events?.liquidity;
  const confirmations = new Map(s.transaction_verification?.checks.filter(item => item.entity.tx && item.fields.executionSucceeded === true &&
    item.sources.some(source => source.provider === 'solana_rpc' && !source.error)).map(item => [item.entity.tx, item.id]));
  const liquidity = indexedLiquidity && { ...indexedLiquidity, events: indexedLiquidity.events.map(event => {
    const check = s.withdrawal_verification;
    const proof = check?.eventId === event.id ? check.evidence : undefined;
    const confirmedBy = confirmations.get(event.signature);
    const markerIds = proof ? [...event.evidenceIds, proof.id] : event.evidenceIds;
    timeline.push({ at: event.at, kind: 'observed_liquidity_removal', reference: { kind: 'liquidity_event', id: event.id }, evidenceIds: markerIds });
    return { ...event, evidenceIds: confirmedBy ? [...markerIds, confirmedBy] : markerIds,
      transactionConfirmation: confirmedBy || proof?.fields.executionSucceeded === true ? 'finalized_success' as const : event.transactionConfirmation,
      dexOperationVerification: proof?.factStatus === 'FOUND' ? 'pumpswap_withdraw' as const : event.dexOperationVerification };
  }) };
  for (const entry of capital?.transactions ?? []) timeline.push({ at: entry.at, kind: 'verified_creator_deposit',
    reference: { kind: 'capital_transaction', id: entry.signature }, evidenceIds: [entry.evidenceIds[0]] });
  timeline.sort((a, b) => a.at.localeCompare(b.at));
  const { findings } = buildFindings(items, hypotheses, true);
  return validateReport({ id, contractVersion: '1', mint, symbol: symbol && /^[\p{L}\p{N} ._$+-]{1,24}$/u.test(symbol) ? symbol : null,
    state, holders, transactions, ...(liquidity ? { liquidity } : {}), ...(capital ? { capital } : {}),
    pool: pool ? { address: pool.attributes.address, dex: pool.relationships.dex.data.id,
      liveness: s.indexed_pools!.evidence.fields.liveness as NonNullable<Report['pool']>['liveness'],
      evidenceIds: [s.indexed_pools!.evidence.id] } : null,
    creator: creator ? { address: creator, evidenceIds: [s.token_metadata!.evidence.id, ...(s.creator_pnl ? [s.creator_pnl.evidence.id] : [])] } : null,
    verdict, hypotheses, findings, evidence: items, graph, timeline, trace,
    limitations: ['Findings describe the observed provider and RPC scope. Addresses do not establish real-world identity or wallet ownership.',
      ...profile.limitations],
    attribution: dataAttribution,
    meta: { generatedAt: new Date(budget.now()).toISOString(), methodVersion: s.withdrawal_verification?.evidence.fields.proofMethod === '1.6.0'
      ? '1.6.0' : s.withdrawal_verification ? '1.5.0' : s.mint_verification ? '1.4.0' : '1.3.0', stopReason: stop,
      coingeckoRequests: budget.count.coingecko, rpcRequests: budget.count.solana_rpc,
      ...(profile.id === 'standard' ? {} : { profile: profile.id, objectives: input.objectives }) },
  });
}
