import type { EvidenceItem, Finding, FindingAction, FindingsUpdate, Hypothesis, Source } from './contract.ts';
import { isSolanaSignature } from './solana.ts';

const tokenScope = 'Provider token identity';
const transactionScope = 'Candidate signature and transfer direction';
const rankedScope = 'Provider-ranked wallet slice';
const holderScope = 'Current provider-reported holder count and supply distribution';
const controlScope = 'Finalized Solana mint account state';
const reconciliationScope = 'Provider-reported versus RPC-verified token controls';
const capabilityText: Record<string, string> = {
  transfer_fee: 'a configured transfer fee', transfer_fee_authority: 'an active transfer-fee or withheld-fee authority',
  mint_close_authority: 'an active mint-close authority', default_account_frozen: 'new token accounts default to frozen',
  non_transferable: 'non-transferable tokens', permanent_delegate: 'a permanent delegate that can transfer or burn from any account',
  transfer_hook_program: 'a transfer hook program invoked on transfers', transfer_hook_authority: 'an active authority over the transfer hook',
  pausable: 'a pause authority or paused state', paused: 'a paused state',
};
const liquidityScope = 'Removal events within the window';
const depositScope = 'Provider-indexed inbound transfer candidates';
const rpcScope = 'RPC verification of provider-indexed';
const range = (item: EvidenceItem) => item.observationWindow ?? null;
const success = (item: EvidenceItem, provider: Source['provider']) => item.sources.some(source => source.provider === provider && !source.error);
const positiveCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function buildFindings(evidence: EvidenceItem[], hypotheses: Hypothesis[] = [], final = false): FindingsUpdate {
  const findings: Finding[] = [];
  const scoped = (prefix: string) => evidence.find(item => item.scope.startsWith(prefix));
  const add = (input: Pick<Finding, 'id' | 'kind' | 'title' | 'explanation' | 'verification'>, items: EvidenceItem[],
    scope: string, limitations: string[], action: FindingAction = { kind: 'evidence', id: items[0].id }) => {
    const evidenceIds = [...new Set(items.map(item => item.id))];
    findings.push({ ...input, scope, limitations, evidenceIds, action, window: range(items[0]),
      sources: [...new Set(items.flatMap(item => item.sources.map(source => source.provider)))] });
  };

  const metadata = scoped(tokenScope);
  const control = scoped(controlScope);
  const reconciliation = scoped(reconciliationScope);
  const verified = control?.factStatus === 'FOUND' && control.fields.verificationOutcome === 'verified_mint' && success(control, 'solana_rpc');
  const providerFound = metadata?.factStatus === 'FOUND' && metadata.scopeComplete && success(metadata, 'coingecko');
  if (providerFound && !verified) {
    if (metadata!.fields.mintAuthority === 'yes') add({ id: 'mint-authority', kind: 'mint_authority', title: 'Active mint authority',
      verification: 'provider_reported', explanation: 'CoinGecko reports that a mint authority was active at retrieval. An active authority can authorize new token issuance.' },
    [metadata!], 'Current token metadata', ['This snapshot does not establish that any new tokens were issued.']);
    if (metadata!.fields.freezeAuthority === 'yes') add({ id: 'freeze-authority', kind: 'freeze_authority', title: 'Active freeze authority',
      verification: 'provider_reported', explanation: 'CoinGecko reports that a freeze authority was active at retrieval. An active authority can freeze token accounts.' },
    [metadata!], 'Current token metadata', ['This snapshot does not establish that any account was frozen.']);
  }
  if (verified) {
    const slot = control.fields.rpcSlot;
    const rpcScoped = 'Finalized mint account at the observed slot';
    const program = control.fields.tokenProgram === 'token_2022' ? 'Token-2022' : 'SPL Token';
    const authorityState = (value: unknown) => value === 'active' ? 'active' : value === 'none' ? 'none' : 'unknown';
    add({ id: 'mint-account', kind: 'token_verification', title: `${program} mint verified`, verification: 'rpc_verified',
      explanation: `Finalized slot ${slot} shows ${control.fields.supplyRaw} base units with ${control.fields.decimals} decimals. Mint authority: ${authorityState(control.fields.mintAuthorityState)}. Freeze authority: ${authorityState(control.fields.freezeAuthorityState)}.` },
    [control], rpcScoped, ['Minted supply does not establish circulating supply.']);
    const agreed = (field: string) => reconciliation?.factStatus === 'FOUND' && reconciliation.fields[field] === 'agree' && providerFound;
    if (control.fields.mintAuthorityState === 'active') add({ id: 'mint-authority', kind: 'mint_authority', title: 'Active mint authority',
      verification: agreed('mintAuthorityComparison') ? 'cross_referenced' : 'rpc_verified',
      explanation: `Finalized Solana state at slot ${slot} shows an active mint authority. An active authority can authorize new token issuance.` },
    agreed('mintAuthorityComparison') ? [control, metadata!] : [control], rpcScoped, ['This configuration does not establish that any new tokens were issued.']);
    if (control.fields.freezeAuthorityState === 'active') add({ id: 'freeze-authority', kind: 'freeze_authority', title: 'Active freeze authority',
      verification: agreed('freezeAuthorityComparison') ? 'cross_referenced' : 'rpc_verified',
      explanation: `Finalized Solana state at slot ${slot} shows an active freeze authority. An active authority can freeze token accounts.` },
    agreed('freezeAuthorityComparison') ? [control, metadata!] : [control], rpcScoped, ['This configuration does not establish that any account was frozen.']);
    const active = Array.isArray(control.fields.activeCapabilities) ? control.fields.activeCapabilities : [];
    if (active.length) add({ id: 'token-capabilities', kind: 'token_capability', title: 'Token-2022 capabilities verified', verification: 'rpc_verified',
      explanation: `Finalized Solana state at slot ${slot} shows: ${active.map(name => capabilityText[name] ?? name).join('; ')}.` },
    [control], rpcScoped, ['Configured capabilities do not establish that any of them were used.',
      ...(control.fields.extensionStatus === 'partial' || control.fields.extensionStatus === 'malformed' ? ['Other extensions were not fully verified.'] : [])]);
  }
  const mintComparison = reconciliation?.fields.mintAuthorityComparison;
  const freezeComparison = reconciliation?.fields.freezeAuthorityComparison;
  const differing = (value: unknown) => value === 'contradiction' || value === 'possible_timing_difference';
  if (reconciliation?.factStatus === 'FOUND' && (differing(mintComparison) || differing(freezeComparison))) {
    const lines = ([['Mint authority', 'providerMintAuthority', 'rpcMintAuthorityState', mintComparison],
      ['Freeze authority', 'providerFreezeAuthority', 'rpcFreezeAuthorityState', freezeComparison]] as const)
      .filter(([, , , comparison]) => differing(comparison))
      .map(([label, provider, rpc, comparison]) => {
        const earlier = comparison === 'contradiction' ? 'RPC' : 'CoinGecko';
        return `${label}: CoinGecko reports ${reconciliation.fields[provider]}, and finalized RPC shows ${reconciliation.fields[rpc]}. A revocation would require ${earlier} to have observed the earlier state.`;
      });
    const conflict = mintComparison === 'contradiction' || freezeComparison === 'contradiction';
    add({ id: 'control-discrepancy', kind: 'source_discrepancy', verification: 'cross_referenced',
      title: conflict ? 'Provider and RPC authority states conflict' : 'Provider and RPC authority states differ',
      explanation: `${lines.join(' ')} The provider observation order is unknown.` },
    [reconciliation, ...(control ? [control] : []), ...(metadata ? [metadata] : [])], 'Provider and RPC snapshots compared',
    reconciliation.limitations);
  }
  if (control && (!verified || control.fields.extensionStatus === 'partial' || control.fields.extensionStatus === 'malformed')) {
    const outcome = control.fields.verificationOutcome;
    const reasons: Record<string, string> = { account_not_found: 'No account exists at this address in finalized state.',
      wrong_program_owner: 'The account is not owned by the SPL Token or Token-2022 program.', not_a_token_mint: 'The account is a token or multisig account, not a mint.',
      uninitialized_mint: 'The mint account is not initialized.', invalid_layout: 'The account data does not match a valid mint layout.',
      decoder_supply_conflict: 'The decoded mint disagrees with the independent supply check.' };
    add({ id: 'control-gap', kind: 'evidence_gap', verification: 'coverage_gap',
      title: verified ? 'Token-2022 extensions not fully verified' : 'Independent token-control verification unavailable',
      explanation: verified ? 'Some extensions are present that this verifier does not interpret, or the extension region failed validation.'
        : typeof outcome === 'string' ? reasons[outcome] ?? 'Verification did not complete.' : 'The RPC request failed or returned an unusable response.' },
    [control], 'Finalized mint account verification', ['The gap cannot establish that a control is absent or that an extension is harmless.']);
  }

  const payments = evidence.filter(item => item.scope.startsWith(transactionScope) && item.factStatus === 'FOUND' &&
    item.fields.executionSucceeded === true && positiveCount(item.fields.verifiedDepositRows) && success(item, 'solana_rpc') &&
    item.entity.tx && isSolanaSignature(item.entity.tx));
  const payment = payments[0];
  const txAction = (item: EvidenceItem): FindingAction => ({ kind: 'transaction', signature: item.entity.tx! });
  if (payment) add({ id: 'verified-deposit', kind: 'verified_deposit', title: 'Verified creator-linked deposit', verification: 'rpc_verified',
    explanation: 'A finalized transfer independently confirms a payment to the address CoinGecko attributes to the token creator.' },
  [payment, ...(metadata ? [metadata] : [])], 'Sampled deposit transactions', ['Recipient attribution comes from CoinGecko. The payment does not identify its purpose.'], txAction(payment));

  const multi = payments.find(item => positiveCount(item.fields.signerCount) && Number(item.fields.signerCount) >= 2);
  if (multi) add({ id: 'multi-signer', kind: 'multi_signer', title: 'Multiple signers verified', verification: 'rpc_verified',
    explanation: multi.fields.creatorSigned === true || multi.fields.creatorPaidFee === true
      ? 'A verified deposit used multiple signers, including the address attributed to the creator.'
      : 'A verified deposit used multiple signers.' },
  [multi], 'One sampled finalized deposit transaction', ['Signers are addresses. Their participation does not establish control or intent.'], txAction(multi));

  const ranked = scoped(rankedScope);
  const rankedAddresses = new Set(Array.isArray(ranked?.fields.rankedWalletAddresses) ? ranked.fields.rankedWalletAddresses : []);
  const matched = payments.find(item => Array.isArray(item.fields.verifiedSenders) &&
    item.fields.verifiedSenders.some(sender => rankedAddresses.has(sender)));
  const overlap = scoped('Verified deposit senders and matched ranked-trader');
  const overlapProof = matched ?? (positiveCount(overlap?.fields.matchedRankedWallets) ? overlap : undefined);
  if (overlapProof && ranked?.factStatus === 'FOUND' && ranked.scopeComplete && success(ranked, 'coingecko')) {
    add({ id: 'ranked-overlap', kind: 'ranked_overlap', title: 'Deposit sender in the returned trader ranking', verification: 'cross_referenced',
      explanation: 'An independently verified deposit sender also appears in CoinGecko’s returned trader ranking for this mint.' },
    [overlapProof, ranked], 'Verified senders compared with the returned ranking slice',
    ['The ranked slice is not the full trader population. A match does not establish when a trade occurred or whether a deposit was funded by profit.'],
    matched ? txAction(matched) : { kind: 'evidence', id: overlapProof.id });
  }

  const holder = scoped(holderScope) ?? metadata;
  const share = holder?.fields.top10SupplyPercentage;
  if (holder?.factStatus === 'FOUND' && success(holder, 'coingecko') && typeof share === 'string' && /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(share)) {
    const zeroShare = !/[1-9]/.test(share.split(/e/i, 1)[0]);
    add({ id: 'holder-concentration', kind: 'holder_concentration', title: 'Reported top-ten supply share', verification: 'provider_reported',
      explanation: `CoinGecko reports that its top-ten holder bucket accounts for ${share}% of total token supply in this snapshot.` },
    [holder], 'Current provider holder distribution', ['The denominator is total supply. This snapshot includes the provider’s wallet types and does not establish shared control.',
      ...(zeroShare && positiveCount(holder.fields.holderCount) ? ['The provider reports holders alongside a zero top-ten share. Treat the concentration reading as unresolved.'] : [])],
    final ? { kind: 'holders' } : { kind: 'evidence', id: holder.id });
  }

  const liquidity = scoped(liquidityScope);
  const liquidityCheck = hypotheses.find(hypothesis => hypothesis.pattern === 'H2_liquidity_withdrawal');
  if (liquidity && liquidityCheck?.result === 'pattern_observed') {
    const citedIds = new Set(liquidityCheck.evidenceIds);
    const removals = evidence.filter(item => citedIds.has(item.id) && item.scope.startsWith('Provider-indexed pool liquidity removal event'));
    const check = evidence.find(item => citedIds.has(item.id) && item.scope.startsWith('Finalized PumpSwap withdrawal'));
    const verified = check?.factStatus === 'FOUND' && check.fields.operation === 'pumpswap_withdraw' && success(check, 'solana_rpc');
    if (removals.length) add({ id: 'liquidity-removal', kind: 'liquidity_removal',
      title: verified ? 'Selected PumpSwap withdrawal verified' : 'Pool liquidity removal reported',
      verification: verified ? 'cross_referenced' : 'provider_reported', explanation: liquidityCheck.reason },
    [...removals, liquidity, ...(check ? [check] : [])], 'Selected pool’s indexed liquidity feed',
    [...liquidity.limitations, ...(check?.limitations ?? [])], check ? { kind: 'evidence', id: check.id } : undefined);
  }
  if (liquidity?.factStatus === 'UNKNOWN') add({ id: 'liquidity-gap', kind: 'evidence_gap', verification: 'coverage_gap',
    title: liquidityCheck?.availability === 'unsupported' ? 'Liquidity-event coverage unavailable' : 'Liquidity removal evidence unresolved',
    explanation: liquidityCheck?.reason ?? 'The source did not establish liquidity removals for the selected pool and window.' },
  [liquidity], 'Selected pool’s indexed liquidity feed', ['The gap cannot establish whether a withdrawal took place.']);

  const depositEvidence = [scoped(depositScope), scoped(rpcScope)].filter(item => item !== undefined);
  const incompleteDeposits = depositEvidence.filter(item => !item.scopeComplete);
  const depositCheck = hypotheses.find(hypothesis => hypothesis.pattern === 'H3_coordinated_deposits');
  if (incompleteDeposits.length) {
    add({ id: 'deposit-gap', kind: 'evidence_gap', verification: 'coverage_gap', title: 'Deposit coverage is incomplete',
      explanation: 'The observed transfer feed or finalized transaction sample leaves some deposit candidates unresolved.' },
    incompleteDeposits, 'Indexed creator deposits and selected signatures', ['The available sample cannot rule out other deposits or signer relationships.']);
  }
  if (final && !depositEvidence.length && depositCheck?.result === 'insufficient_evidence') {
    const item = evidence.find(entry => depositCheck.evidenceIds.includes(entry.id));
    if (item) add({ id: 'deposit-gap', kind: 'evidence_gap', verification: 'coverage_gap', title: 'Creator-deposit check unresolved', explanation: depositCheck.reason },
      [item], 'Available creator and pool inputs', ['Further evidence is needed before a deposit conclusion.']);
  }
  if (metadata?.factStatus === 'UNKNOWN') add({ id: 'metadata-gap', kind: 'evidence_gap', verification: 'coverage_gap', title: 'Token metadata unavailable',
    explanation: 'The provider did not establish token identity or current authority status for this request.' },
  [metadata], 'Current token metadata', ['Authority values remain unknown.']);

  const cited = new Set(findings.flatMap(finding => finding.evidenceIds));
  return { findings, evidence: evidence.filter(item => cited.has(item.id)) };
}
