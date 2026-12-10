import Decimal from 'decimal.js';
import type { Report } from '../shared/contract.ts';
import type { CapitalOverlap, CapitalReconstruction } from '../shared/forensics.ts';
import { isExampleIdentifier } from '../shared/example-identifiers.ts';
import { isSolanaAddress, isSolanaSignature, systemProgram } from '../shared/solana.ts';
import { depositAmount } from './deposit-amounts.ts';
import { truncateAddress } from './format.ts';

type TransferRow = {
  id: string; signature: string; instruction: string; at: string; slot: number; feePayer: string; signers: string[];
  sender: string; recipient: string; sourceAccount: string | null; destinationAccount: string | null;
  asset: string; rawAmount: string; decimals: number | null; rankedTrader: boolean | null; evidenceIds: string[];
};

export type AssetSenderContribution = {
  sender: string; rawAmount: string; formattedAmount: string; sharePercent: string | null;
  transferCount: number; transactionCount: number; signatures: string[]; rankedTrader: boolean | null; evidenceIds: string[];
};

export type AssetCapitalSummary = {
  asset: string; label: string; isNativeSol: boolean; decimals: number | null;
  totalInflowRaw: string; totalInflowFormatted: string; grossRaw: string; outflowRaw: string | null; netRaw: string | null;
  outflowSupported: boolean; netMovementSupported: boolean; uniqueSenders: number; uniqueRecipients: number;
  verifiedTransactions: number; verifiedTransfers: number; rankedOverlapSenders: number; rankedComparisonAvailable: boolean;
  recipient: string | null; senders: AssetSenderContribution[]; transfers: TransferRow[]; evidenceIds: string[];
};

type CapitalInput = Pick<Report, 'transactions' | 'evidence' | 'capital'> & Partial<Pick<Report, 'mint' | 'creator'>>;
type CapitalModel = {
  assets: AssetCapitalSummary[]; totalTransactions: number; totalTransfers: number; aggregateEvidenceIds: string[];
  totals: CapitalReconstruction['counts'] | null; inboundCoverage: CapitalReconstruction['inboundCoverage'] | null;
  overlap: { rankedTraders: CapitalOverlap; currentHolders: CapitalOverlap } | null;
  conflictsExcluded: number; basis: 'backend' | 'synthetic' | 'unavailable';
};

type Asset = CapitalReconstruction['assets'][number];
const wrappedSol = 'So11111111111111111111111111111111111111112';
const unique = (values: string[]) => [...new Set(values)];

function capitalAssetLabel(asset: string, native: boolean): string {
  if (native) return 'Native SOL';
  return asset === wrappedSol ? 'Wrapped SOL · SPL' : 'SPL · ' + truncateAddress(asset, 5, 4);
}

function describeAsset(asset: Asset, transfers: TransferRow[], evidenceIds: string[]): AssetCapitalSummary {
  const { inflowRaw, grossRaw, outflowRaw, netRaw, decimals } = asset;
  const rows = new Map(transfers.map(row => [row.id, row]));
  const native = asset.kind === 'native_sol';
  const format = (amount: string) => depositAmount(amount, decimals, asset.asset);
  const senders = asset.wallets.map(wallet => {
    const proof = wallet.transferIds.flatMap(id => rows.get(id) ?? []);
    const signatures = unique(proof.map(row => row.signature));
    const ranked = proof.map(row => row.rankedTrader);
    return {
      sender: wallet.address, rawAmount: wallet.contributionRaw, formattedAmount: format(wallet.contributionRaw),
      sharePercent: inflowRaw === '0' ? null : new Decimal(wallet.contributionRaw).div(inflowRaw).mul(100).toFixed(2),
      transferCount: proof.length, transactionCount: signatures.length, signatures,
      rankedTrader: ranked.includes(true) ? true : ranked.includes(false) ? false : null,
      evidenceIds: unique(proof.flatMap(row => row.evidenceIds)),
    };
  }).sort((a, b) => new Decimal(b.rawAmount).cmp(a.rawAmount) || a.sender.localeCompare(b.sender));
  const recipients = unique(transfers.map(row => row.recipient));
  return { asset: asset.asset, label: capitalAssetLabel(asset.asset, native), isNativeSol: native, decimals,
    totalInflowRaw: inflowRaw, totalInflowFormatted: format(inflowRaw), grossRaw, outflowRaw, netRaw,
    outflowSupported: outflowRaw !== null, netMovementSupported: netRaw !== null,
    uniqueSenders: senders.length, uniqueRecipients: recipients.length, recipient: recipients[0] ?? null,
    verifiedTransactions: unique(transfers.map(row => row.signature)).length, verifiedTransfers: transfers.length,
    rankedOverlapSenders: senders.filter(row => row.rankedTrader === true).length,
    rankedComparisonAvailable: senders.some(row => row.rankedTrader !== null),
    transfers, senders, evidenceIds: unique([...evidenceIds, ...transfers.flatMap(row => row.evidenceIds)]) };
}

export function buildCapitalReconstruction(report: CapitalInput): CapitalModel {
  const capital = report.capital;
  if (capital) {
    const evidence = new Map(report.evidence.map(item => [item.id, item]));
    const ranked = new Set(capital.overlap.rankedTraders.evidenceIds.flatMap(id => {
      const addresses = evidence.get(id)?.fields.rankedWalletAddresses;
      return Array.isArray(addresses) ? addresses : [];
    }));
    const rankedKnown = capital.overlap.rankedTraders.returnedWalletCount === ranked.size;
    const txs = new Map(capital.transactions.map(tx => [tx.signature, tx]));
    const transfers: TransferRow[] = capital.transfers.flatMap(row => {
      const tx = txs.get(row.signature);
      if (!tx || !tx.transferIds.includes(row.id)) return [];
      return [{ ...row, feePayer: tx.feePayer, signers: tx.signers, rankedTrader: rankedKnown ? ranked.has(row.sender) : null }];
    });
    const groups = Map.groupBy(transfers, row => row.asset);
    return {
      assets: capital.assets.map(asset => describeAsset(asset, groups.get(asset.asset) ?? [], capital.evidenceIds)),
      totalTransactions: capital.counts.transactions, totalTransfers: capital.counts.transferInstructions,
      aggregateEvidenceIds: capital.evidenceIds, totals: capital.counts, overlap: capital.overlap,
      inboundCoverage: capital.inboundCoverage, conflictsExcluded: capital.conflictsExcluded, basis: 'backend',
    };
  }

  const empty: CapitalModel = { assets: [], totalTransactions: 0, totalTransfers: 0, aggregateEvidenceIds: [],
    totals: null, overlap: null, inboundCoverage: null, conflictsExcluded: 0, basis: 'unavailable' };
  if (!report.mint || !isExampleIdentifier(report.mint) || !report.creator) return empty;
  const proofs = new Set(report.evidence.filter(item => item.factStatus === 'FOUND' &&
    item.sources.some(source => source.provider === 'solana_rpc' && !source.error)).map(item => item.id));
  const candidates: TransferRow[] = [];
  for (const tx of report.transactions ?? []) {
    if (!isSolanaSignature(tx.signature) || !isExampleIdentifier(tx.signature) || !Number.isFinite(Date.parse(tx.at))) continue;
    for (const row of tx.deposits) {
      if (row.recipient !== report.creator.address || !isSolanaAddress(row.sender) || !isSolanaAddress(row.asset) ||
        !/^\d+(?:\.\d+)?$/.test(row.instruction) || !/^[1-9]\d{0,19}$/.test(row.rawAmount) ||
        !row.evidenceIds.some(id => proofs.has(id))) continue;
      candidates.push({ ...row, id: tx.signature + ':' + row.instruction, at: tx.at, slot: tx.slot, signature: tx.signature,
        feePayer: tx.feePayer, signers: tx.signers, sourceAccount: row.sourceAccount ?? null, destinationAccount: row.destinationAccount ?? null });
    }
  }
  const transfers = [...Map.groupBy(candidates, row => row.id).values()].flatMap(copies => {
    const [first] = copies;
    const identity = (row: TransferRow) => JSON.stringify({ ...row, evidenceIds: [] });
    return copies.every(row => identity(row) === identity(first))
      ? [{ ...first, evidenceIds: unique(copies.flatMap(row => row.evidenceIds)) }] : [];
  });
  const sum = (rows: TransferRow[]) => rows.reduce((total, row) => total + BigInt(row.rawAmount), 0n).toString();
  const assets = [...Map.groupBy(transfers, row => row.asset)].map(([asset, rows]) => {
    const inflowRaw = sum(rows);
    return describeAsset({ asset, kind: asset === systemProgram ? 'native_sol' : 'spl_mint',
      decimals: rows.every(row => row.decimals === rows[0].decimals) ? rows[0].decimals : null,
      inflowRaw, grossRaw: inflowRaw, outflowRaw: null, netRaw: null,
      wallets: [...Map.groupBy(rows, row => row.sender)].map(([address, payments]) =>
        ({ address, contributionRaw: sum(payments), transferIds: payments.map(row => row.id) })),
    }, rows, []);
  }).sort((a, b) => Number(b.isNativeSol) - Number(a.isNativeSol) || a.asset.localeCompare(b.asset));
  return { ...empty, assets, totalTransactions: unique(transfers.map(row => row.signature)).length,
    totalTransfers: transfers.length, basis: 'synthetic' };
}
