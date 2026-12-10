import type { EvidenceItem, VerifiedTransaction, Window } from '../shared/contract.ts';
import type { CapitalOverlap, CapitalReconstruction, CapitalTransfer } from '../shared/forensics.ts';
import { systemProgram } from '../shared/solana.ts';

type Sample = { addresses: string[]; evidenceIds: string[] };
type CapitalInput = {
  creator: string; window: Window; transactions: VerifiedTransaction[];
  candidates?: EvidenceItem; verification?: EvidenceItem; ranked?: Sample; holders?: Sample;
};

export function reconstructCapital({ creator, window, transactions: input, candidates, verification, ranked, holders }: CapitalInput): CapitalReconstruction {
  const transfers: CapitalTransfer[] = [];
  const transactions: CapitalReconstruction['transactions'] = [];
  let conflictsExcluded = 0;

  const compareTransaction = (a: VerifiedTransaction, b: VerifiedTransaction) => a.at.localeCompare(b.at) ||
    a.slot - b.slot || a.signature.localeCompare(b.signature);
  const grouped = [...Map.groupBy(input.toSorted(compareTransaction), item => item.signature).values()];
  for (const reads of grouped) {
    const [tx] = reads;
    const byInstruction = Map.groupBy(reads.flatMap(item => item.deposits), item => item.instruction);
    const sameHeader = reads.every(item => item.at === tx.at && item.slot === tx.slot && item.feePayer === tx.feePayer &&
      item.signers.join(',') === tx.signers.join(','));
    if (!sameHeader) { conflictsExcluded += byInstruction.size; continue; }
    const transferIds: string[] = [];
    const proofIds = new Set(reads.flatMap(item => item.evidenceIds));
    for (const [instruction, rows] of [...byInstruction].sort(([a], [b]) => compareInstruction(a, b))) {
      const [first] = rows;
      const inconsistent = rows.some(item => item.sender !== first.sender || item.recipient !== first.recipient ||
        item.asset !== first.asset || BigInt(item.rawAmount) !== BigInt(first.rawAmount) || item.decimals !== first.decimals ||
        item.sourceAccount !== first.sourceAccount || item.destinationAccount !== first.destinationAccount);
      if (inconsistent) { conflictsExcluded++; continue; }
      if (first.recipient !== creator || tx.at < window.from || tx.at >= window.to) continue;
      const id = tx.signature + ':' + instruction;
      const evidenceIds = [...new Set(rows.map(item => item.evidenceIds[0]).filter(Boolean))];
      if (!evidenceIds.length) continue;
      const native = first.asset === systemProgram;
      transfers.push({ id, signature: tx.signature, instruction, at: tx.at, slot: tx.slot, sender: first.sender, recipient: first.recipient,
        sourceAccount: first.sourceAccount ?? (native ? first.sender : null), destinationAccount: first.destinationAccount ?? (native ? first.recipient : null),
        asset: first.asset, rawAmount: BigInt(first.rawAmount).toString(), decimals: first.decimals,
        verification: 'finalized_parsed_transfer', evidenceIds });
      for (const proof of evidenceIds) proofIds.add(proof);
      transferIds.push(id);
    }
    if (transferIds.length) transactions.push({ signature: tx.signature, at: tx.at, slot: tx.slot,
      feePayer: tx.feePayer, signers: tx.signers, transferIds, evidenceIds: [...proofIds] });
  }

  const senders = new Set(transfers.map(item => item.sender));
  const overlap = (sample?: Sample): CapitalOverlap => {
    const addresses = sample && new Set(sample.addresses);
    return { verifiedSenderCount: senders.size, returnedWalletCount: addresses?.size ?? null,
      matched: addresses ? [...senders].filter(sender => addresses.has(sender)).length : null, evidenceIds: sample?.evidenceIds ?? [] };
  };
  const assets: CapitalReconstruction['assets'] = [...Map.groupBy(transfers, item => item.asset)].sort(([a], [b]) => a.localeCompare(b)).map(([asset, rows]) => {
    const total = (items: CapitalTransfer[]) => items.reduce((amount, item) => amount + BigInt(item.rawAmount), 0n).toString();
    const grossRaw = total(rows);
    const wallets = [...Map.groupBy(rows, item => item.sender)].sort(([a], [b]) => a.localeCompare(b))
      .map(([address, payments]) => ({ address, contributionRaw: total(payments), transferIds: payments.map(item => item.id) }));
    return { asset, kind: asset === systemProgram ? 'native_sol' : 'spl_mint',
      decimals: rows.every(item => item.decimals === rows[0].decimals) ? rows[0].decimals : null,
      inflowRaw: grossRaw, outflowRaw: null, grossRaw, netRaw: null, wallets };
  });

  const complete = !conflictsExcluded && candidates?.scopeComplete && candidates.factStatus !== 'UNKNOWN' &&
    (candidates.factStatus === 'ABSENT' || verification?.scopeComplete);
  const partial = transfers.length > 0 || conflictsExcluded > 0 || candidates?.sources.some(source => !source.error);
  return { creator, window, inboundCoverage: complete ? 'complete_indexed_candidates' : partial ? 'partial' : 'unknown',
    outboundCoverage: 'unknown', conflictsExcluded, assets, transfers, transactions,
    counts: { verifiedSenders: senders.size, transactions: transactions.length, transferInstructions: transfers.length,
      multiSignerTransactions: transactions.filter(tx => tx.signers.length > 1).length },
    overlap: { rankedTraders: overlap(ranked), currentHolders: overlap(holders) },
    evidenceIds: [candidates, verification].flatMap(item => item ? [item.id] : []) };
}

function compareInstruction(a: string, b: string) {
  const [aOuter, aInner = -1] = a.split('.').map(Number);
  const [bOuter, bInner = -1] = b.split('.').map(Number);
  return aOuter - bOuter || aInner - bInner;
}
